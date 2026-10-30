// Webcam gaze source: camera → MediaPipe Face Landmarker (iris landmarks, blendshapes,
// head pose) → feature vector → calibrated GazeModel → screen coordinates.
// All processing happens in the browser; video frames never leave the device.

import { estimateDistanceCm, extractFeatures } from './features.js';
import { GazeSourceBase } from './source.js';

export const MEDIAPIPE_VERSION = '1.0.0';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}`;
export const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

export class WebcamSource extends GazeSourceBase {
  constructor() {
    super('webcam');
    this.needsCalibration = true;
    this.frameSubs = new Set();
    this.model = null;
    this.reference = null;
    this.lastTs = 0;
    this.lastSampleT = 0;
    this.frameTimes = [];
    this.lastFrame = null;
    this.useRaf = false;
  }

  async init({ deviceId, onStatus = () => {} } = {}) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('This browser cannot access a camera here. Open the app from http://localhost (or https) in a recent Chrome, Edge or Firefox.');
    }
    onStatus('Loading the face-tracking model (the first run downloads about 15 MB)…');
    const vision = await import(`${MP_BASE}/vision_bundle.mjs`);
    const fileset = await vision.FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`);
    const options = (delegate) => ({
      baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
    try {
      this.landmarker = await vision.FaceLandmarker.createFromOptions(fileset, options('GPU'));
      this.delegate = 'GPU';
    } catch {
      this.landmarker = await vision.FaceLandmarker.createFromOptions(fileset, options('CPU'));
      this.delegate = 'CPU';
    }

    onStatus('Starting the camera…');
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }),
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 60 },
      },
    });
    if (this.stopped) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.landmarker.close();
      throw new Error('Camera start cancelled');
    }
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.srcObject = this.stream;
    video.className = 'camera-feed';
    document.body.appendChild(video);
    await video.play();
    this.video = video;
    const track = this.stream.getVideoTracks()[0];
    const st = track.getSettings();
    this.camera = { label: track.label, width: st.width, height: st.height, frameRate: st.frameRate, delegate: this.delegate };
    // The first detection compiles GPU shaders and can take several seconds; do it now,
    // not inside the frame loop, so the loop starts at full rate.
    onStatus('Preparing the face tracker…');
    this.lastTs = Math.round(performance.now());
    try {
      this.landmarker.detectForVideo(video, this.lastTs);
    } catch {
      // a failed warm-up only means the first real frame is slower
    }
    this.running = true;
    this.lastProcessed = performance.now();
    this.startLoop();
  }

  startLoop() {
    const v = this.video;
    if (typeof v.requestVideoFrameCallback === 'function') {
      const cb = (now, meta) => {
        if (!this.running || this.useRaf) return;
        this.process(now, meta);
        v.requestVideoFrameCallback(cb);
      };
      v.requestVideoFrameCallback(cb);
      // Some browsers stop video-frame callbacks for a video that is not composited; fall back to polling.
      this.watchdog = setInterval(() => {
        if (this.running && !this.useRaf && performance.now() - this.lastProcessed > 1000) {
          this.useRaf = true;
          this.rafLoop();
        }
      }, 500);
    } else {
      this.useRaf = true;
      this.rafLoop();
    }
  }

  rafLoop() {
    const tick = () => {
      if (!this.running) return;
      const v = this.video;
      if (v.readyState >= 2 && v.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = v.currentTime;
        this.process(performance.now(), null);
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  process(now, meta) {
    this.lastProcessed = performance.now();
    const ts = Math.max(Math.round(now), this.lastTs + 1); // MediaPipe needs increasing timestamps
    this.lastTs = ts;
    let res;
    try {
      res = this.landmarker.detectForVideo(this.video, ts);
    } catch (e) {
      console.warn('Face landmarker failed on a frame', e);
      return;
    } finally {
      this.lastProcessed = performance.now(); // a slow frame is not a stalled loop
    }
    // Prefer the camera's capture time: it removes most of the processing delay from sample timing.
    let t = now;
    const ct = meta?.captureTime;
    if (ct > 0 && ct <= now && now - ct < 500) t = ct;
    if (t <= this.lastSampleT) t = this.lastSampleT + 0.1;
    this.lastSampleT = t;
    this.frameTimes.push(t);
    if (this.frameTimes.length > 60) this.frameTimes.shift();

    const frame = { t, face: false };
    const lm = res?.faceLandmarks?.[0];
    if (lm) {
      frame.face = true;
      frame.landmarks = lm;
      frame.feat = extractFeatures(
        lm,
        res.faceBlendshapes?.[0]?.categories,
        res.facialTransformationMatrixes?.[0]?.data,
        this.video.videoWidth,
        this.video.videoHeight,
      );
    }
    this.lastFrame = frame;
    for (const fn of this.frameSubs) fn(frame);
    this.emit(this.toSample(frame));
  }

  toSample(frame) {
    const s = { t: frame.t, x: NaN, y: NaN, valid: false, h: NaN };
    if (!frame.face) return s;
    const ft = frame.feat;
    if (this.reference) s.h = Math.hypot(ft.faceX - this.reference.faceX, ft.faceY - this.reference.faceY) / this.reference.iod;
    if (this.model && !ft.blink) {
      const p = this.model.predict(ft.f);
      s.x = p.x + this.offset.x;
      s.y = p.y + this.offset.y;
      s.valid = Number.isFinite(s.x) && Number.isFinite(s.y);
    }
    return s;
  }

  subscribeFrames(fn) {
    this.frameSubs.add(fn);
    return () => this.frameSubs.delete(fn);
  }

  setModel(model) {
    this.model = model;
  }

  setReference(ref) {
    this.reference = ref;
  }

  /** Frames processed per second over the last two seconds. */
  get fps() {
    const ft = this.frameTimes;
    if (ft.length < 2) return NaN;
    const last = ft[ft.length - 1];
    const recent = ft.filter((t) => last - t <= 2000);
    return recent.length > 1 ? ((recent.length - 1) * 1000) / (last - recent[0]) : NaN;
  }

  distanceEstimateCm() {
    const f = this.lastFrame;
    return f?.face ? estimateDistanceCm(f.feat.irisPx, this.video.videoWidth) : NaN;
  }

  stop() {
    this.stopped = true;
    this.running = false;
    clearInterval(this.watchdog);
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.video?.remove();
    try {
      this.landmarker?.close();
    } catch {
      // already closed
    }
  }
}
