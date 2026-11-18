// Camera check: loads the face tracker, shows the mirrored camera image with the eye
// landmarks, and coaches position, distance and lighting before calibration.

import { LM } from '../gaze/features.js';
import { esc, setView } from './dom.js';

const EYE_POINTS = [LM.rightEye, LM.leftEye].flatMap((e) => [e.a, e.b, e.up, e.low]);

function checkItem(key, label) {
  return `<li class="check" data-check="${key}"><span class="check-icon" aria-hidden="true">…</span><span><b>${esc(label)}</b> <span class="check-detail"></span></span></li>`;
}

/** Resolves true when the examiner starts calibration, false on cancel. */
export function renderCameraCheck(view, source, settings) {
  setView(
    view,
    `<section class="panel camera">
      <header class="panel-head">
        <h1>Camera check</h1>
        <p class="lede status" aria-live="polite">Preparing…</p>
      </header>
      <div class="camera-layout">
        <div class="camera-preview"><canvas width="640" height="360" aria-label="Camera preview with eye landmarks"></canvas></div>
        <div>
          <ul class="checklist">
            ${checkItem('face', 'Face detected')}
            ${checkItem('centre', 'Face centred')}
            ${checkItem('distance', 'Distance')}
            ${checkItem('light', 'Lighting')}
            ${checkItem('fps', 'Frame rate')}
          </ul>
          <ul class="tips">
            <li>Camera at eye level, centred above or below the screen.</li>
            <li>Light the face from the front; avoid a bright window behind the participant.</li>
            <li>Glasses are fine if the screen is not reflected over the pupils.</li>
          </ul>
        </div>
      </div>
      <div class="form-actions">
        <button class="btn" data-act="cancel">Cancel</button>
        <button class="btn btn-primary btn-lg" data-act="go" disabled>Start calibration (fullscreen)</button>
      </div>
    </section>`,
  );

  const status = view.querySelector('.status');
  const canvas = view.querySelector('canvas');
  const g = canvas.getContext('2d');
  const go = view.querySelector('[data-act=go]');
  const lumCanvas = document.createElement('canvas');
  lumCanvas.width = 64;
  lumCanvas.height = 36;
  const lumCtx = lumCanvas.getContext('2d', { willReadFrequently: true });
  let unsub = null;
  let lastUi = 0;
  let luminance = NaN;
  let lastLum = 0;

  const set = (key, state, detail) => {
    const li = view.querySelector(`[data-check=${key}]`);
    if (!li) return;
    li.dataset.state = state;
    li.querySelector('.check-icon').textContent = state === 'ok' ? '✓' : state === 'warn' ? '!' : '✕';
    li.querySelector('.check-detail').textContent = detail;
  };

  const draw = (frame) => {
    const v = source.video;
    if (!v?.videoWidth) return;
    const w = canvas.width;
    const h = Math.round((w * v.videoHeight) / v.videoWidth);
    if (canvas.height !== h) canvas.height = h;
    g.save();
    g.translate(w, 0);
    g.scale(-1, 1);
    g.drawImage(v, 0, 0, w, h);
    g.restore();
    // Face guide oval
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    g.setLineDash([6, 6]);
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(w / 2, h * 0.47, w * 0.16, h * 0.36, 0, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    if (frame.face) {
      const P = (i) => ({ x: w - frame.landmarks[i].x * w, y: frame.landmarks[i].y * h });
      g.fillStyle = '#9ec5f4';
      for (const i of EYE_POINTS) {
        const p = P(i);
        g.beginPath();
        g.arc(p.x, p.y, 2, 0, Math.PI * 2);
        g.fill();
      }
      g.strokeStyle = '#eb6834';
      g.lineWidth = 2;
      for (const e of [LM.rightEye, LM.leftEye]) {
        const c = P(e.iris);
        const r = Math.hypot(P(e.ring[0]).x - P(e.ring[1]).x, P(e.ring[0]).y - P(e.ring[1]).y) / 2;
        g.beginPath();
        g.arc(c.x, c.y, r, 0, Math.PI * 2);
        g.stroke();
      }
    }

    const now = performance.now();
    if (now - lastLum > 500) {
      lastLum = now;
      lumCtx.drawImage(v, 0, 0, 64, 36);
      const d = lumCtx.getImageData(0, 0, 64, 36).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      luminance = sum / (d.length / 4);
    }
    if (now - lastUi < 250) return;
    lastUi = now;

    if (!frame.face) {
      set('face', 'bad', 'No face found — sit in front of the camera.');
      ['centre', 'distance'].forEach((k) => set(k, 'bad', ''));
    } else {
      set('face', 'ok', frame.feat.blink ? '(blink)' : '');
      const fx = frame.feat.faceX / v.videoWidth;
      const fy = frame.feat.faceY / v.videoHeight;
      const centred = fx > 0.35 && fx < 0.65 && fy > 0.25 && fy < 0.6;
      set('centre', centred ? 'ok' : 'warn', centred ? '' : fx < 0.35 ? 'Move to your left.' : fx > 0.65 ? 'Move to your right.' : fy < 0.25 ? 'Sit a little lower or tilt the camera up.' : 'Sit a little higher or tilt the camera down.');
      const d = source.distanceEstimateCm();
      const want = settings.display.distanceCm;
      const okD = Math.abs(d - want) / want < 0.2;
      set('distance', okD ? 'ok' : 'warn', `≈ ${Number.isFinite(d) ? d.toFixed(0) : '?'} cm (rough estimate; target ${want} cm${okD ? '' : d < want ? ' — move back' : ' — move closer'})`);
    }
    if (Number.isFinite(luminance)) {
      set('light', luminance < 60 ? 'warn' : luminance > 215 ? 'warn' : 'ok', luminance < 60 ? 'Too dark — add light in front of the face.' : luminance > 215 ? 'Very bright — reduce glare.' : '');
    }
    const fps = source.fps;
    set('fps', fps >= 24 ? 'ok' : 'warn', `${Number.isFinite(fps) ? fps.toFixed(0) : '?'} fps${fps < 24 ? ' — close other apps or improve lighting' : ''}`);
    go.disabled = !frame.face;
  };

  return new Promise((resolve) => {
    const finish = (ok) => {
      unsub?.();
      resolve(ok);
    };
    view.querySelector('[data-act=cancel]').addEventListener('click', () => finish(false));
    go.addEventListener('click', () => finish(true));
    source
      .init({ onStatus: (m) => (status.textContent = m) })
      .then(() => {
        status.textContent = `Camera ready (${source.camera.width}×${source.camera.height}, ${source.delegate}). Check the items below, then start calibration.`;
        unsub = source.subscribeFrames(draw);
      })
      .catch((e) => {
        const denied = e?.name === 'NotAllowedError';
        status.innerHTML = `<span class="error-text">${
          denied
            ? 'Camera permission was denied. Allow camera access for this page in the browser’s address bar, then reload.'
            : `Could not start eye tracking: ${esc(e?.message || e)}`
        }</span>`;
      });
  });
}
