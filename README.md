# Accessible Eye Tracker

Webcam eye tracking in the browser for the M.Optom study *“Validation of an accessible eye-tracking
system to objectively measure visuomotor and perceptual skills”* (Amity University Haryana).

It records saccades, smooth pursuit, fixation stability, reading and visual search with an ordinary
webcam. It then computes the metrics named in the proposal and exports them for statistical
analysis. No installation is needed beyond Node.js, and video never leaves the computer.

| Proposal objective | Where it is measured |
|---|---|
| Saccadic dynamics | **Saccades** task: prosaccade & antisaccade latency, primary gain, peak velocity, directional errors |
| Smooth pursuit gain | **Smooth pursuit** task: velocity gain (desaccaded), position gain and phase lag (sine fit), catch-up saccades |
| Fixation stability | **Fixation** task: BCEA 68 % / 95 %, SD, % within 1°/2°, intrusions |
| Reading efficiency | **Reading** task: fixation count & duration, regression rate, words/min, skipping, comprehension |
| Visual attention | **Visual search** task: RT × set-size slope, time to first target fixation, fixations before target |
| Efficacy: accuracy, reliability, usability | Validation accuracy & RMS/SD precision (degrees), data loss, time to calibrate, SUS questionnaire, per-session CSV for test–retest ICC |

## Quick start

Requirements: Node.js 18+, a recent Chrome or Edge, a webcam, and internet the first time you load
the face-tracking model (about 15 MB, then cached by the browser).

```bash
npm start
```

Open **http://localhost:8642**. The camera only works on `localhost` or `https`, so open the app
through this server rather than double-clicking `index.html`.

1. **Settings → Screen size:** hold a bank card against the screen and match the outline. Without
   this, pixels-to-degrees conversion assumes 96 dpi and every degree value is approximate.
2. **Settings → Viewing distance:** measure eye-to-screen with a tape (default 60 cm). A chin rest
   improves everything.
3. **New session:** enter a participant code (never a name), choose tasks, confirm consent.
4. **Camera check:** the checklist confirms the face is detected, centred, at the right distance
   and well lit.
5. Calibration (9 points) and validation (5 points) run fullscreen. Accept if accuracy is good;
   press **R** to recalibrate, or **L** to see live gaze.
6. The tasks run in order; **Esc** stops at any time and keeps completed tasks.
7. The **report** opens at the end. *Print / PDF* gives the participant report.

To see everything working without a camera, click **Run simulated demo** on the Sessions page. A
synthetic participant runs every task (about 7 minutes) and produces a full report.

## How it works

```
camera ─► MediaPipe Face Landmarker ─► features ─► calibration model ─► gaze (px) ─► session log
          (478 landmarks incl. irises,  (iris position in   (ridge regression,          │
           blendshapes, head pose)       eye, head pose,     λ by leave-one-point-out    ▼
                                         eyelid opening)     cross-validation)     task analyses ─► report / CSV
```

- **Calibration:** 5, 9 or 13 points. Each point is a shrinking ABC target (Thaler et al., 2013), and
  frames with blinks or outlying iris positions are dropped. The model is a second-order polynomial
  in iris position plus linear head-pose terms, i.e. the proposal's "polynomial regression from
  calibration points".
- **Validation:** 5 unseen points give accuracy (median-gaze error) and precision (RMS
  sample-to-sample and SD), all in degrees.
- **Drift check:** a 1-second central fixation before each task removes slow offsets (≤ 4°).
- **Saccades:** I-VT with an adaptive threshold (Nyström & Holmqvist, 2010) floored at 30 °/s.
  At webcam rates a saccade spans only 1–2 frames, so onset is estimated below the frame period
  from the displacement fraction and main-sequence duration. On synthetic 30 Hz data, onset error is
  about 2 ± 5 ms and amplitude error under 2 %.
- **Fixations:** I-DT (dispersion 2°, minimum 100 ms).
- **Reading:** fixations are assigned to lines by counting return sweeps, because webcam vertical
  error is larger than the line spacing. Regressions are leftward saccades > 1° that are not return
  sweeps.
- **Pursuit:** the target follows θ(t) = A·cos(2πft). The first half cycle is discarded, and
  catch-up saccades are detected on retinal slip.

All thresholds are in **Settings → Analysis**. Each session stores the settings it used, and
**Re-analyse** on a report recomputes everything from the raw gaze with the current settings.

## Data and privacy

- Video is processed frame by frame in the browser and is **never stored or uploaded**. Only gaze
  coordinates are kept.
- Sessions are saved in this browser's IndexedDB on this computer. Export them (JSON) for backup or
  to move them to another machine (**Import JSON** on the Sessions page).
- Participants are identified by code only. Keep the code-to-name key separately, as the ethics
  section of the proposal requires. Store exports on an encrypted drive.

## Exports

| File | Contents | Use |
|---|---|---|
| `metrics-all-sessions-*.csv` (Sessions page) | One row per session, ~100 columns | Main study dataset for SPSS / R / Excel |
| `metrics_*.csv` | The same row for one session | |
| `trials_*.csv` | Per-trial saccade and search results | Trial-level / mixed models |
| `gaze_*.csv` | Every gaze sample: time, px, degrees, validity, head movement, task | Re-analysis, plotting |
| `session_*.json` | Everything: settings, calibration model, events, raw gaze | Archive, re-import |

**Test–retest reliability:** record each participant twice with *Session 1 (test)* and *Session 2
(retest)* and the same participant code. The **Validation** page pairs the sessions and gives
ICC(2,1) for every metric: two-way random effects, absolute agreement, single measures (Shrout &
Fleiss, 1979). It also gives the McGraw & Wong 95 % CI (the interval SPSS reports) and an F test.
The table sorts by any column and exports as CSV.

**Concurrent validity:** run the same tasks while a reference tracker (e.g. Tobii) records, or in
matched trials. Put the reference results in a CSV with `participant_code` and metric columns
named as in the metrics CSV (**Template CSV** on the Validation page has them all), then import it
there. For every shared metric you get Pearson r (95 % CI), bias (app − reference) with its CI, the
95 % limits of agreement and a Bland–Altman plot. The exported CSV adds the CIs of both limits. A
systematic saccade-latency difference (camera and display delay) can then be entered under
**Settings → Analysis → System latency correction**.

## Limitations to state in the thesis

- Webcams sample at 25–60 Hz, versus 60–1200 Hz for research trackers. Latency and gain are
  well-resolved, but **peak velocity and duration are under-resolved** and should be treated as
  indicative. The report says so.
- **Latency has fixed offsets that need calibrating.** Stimulus onset is logged as the start of
  the display frame that draws it, and the image reaches the screen about one refresh later
  (~17 ms at 60 Hz) plus monitor lag. Gaze samples carry the camera's capture time where the
  browser provides it. Measure the net offset once against a reference tracker and enter it as
  the latency correction. (Each saccade trial also stores `drawn`, the time the stimulus was
  handed to the display, for checking frame timing on a given machine.)
- Typical webcam accuracy is 1.5–3°. Tasks use large targets (±10° saccades and pursuit, wide line
  spacing) for this reason. Word-level reading measures (skipping) are approximate.
- Head movement degrades accuracy: use a chin rest or headrest, keep the distance fixed, and use even
  frontal lighting. Glasses that reflect the screen can hide the iris.
- This is a research instrument under validation, not a diagnostic device. No normative cut-offs
  are applied.

## Development

```bash
npm test
```

The tests (Node's built-in runner, no dependencies) check every analysis routine against synthetic
gaze with known ground truth: BCEA vs. the analytic value, saccade onset/amplitude at 30 Hz,
pursuit gain and lag, antisaccade error rate, reading regressions and return sweeps, search slope,
calibration-model accuracy on unseen points, and CSV output. The validation statistics are
checked against published worked examples: the Shrout & Fleiss (1979) ICC data and the Bland &
Altman (1986) peak-flow data.

```
index.html, css/app.css      app shell and styles (light/dark, print)
serve.mjs                    static server for localhost
js/main.js                   routing and the recording flow
js/gaze/                     webcam (MediaPipe), features, calibration model, mouse & simulated sources
js/stage/                    fullscreen stimulus stage, stimulus bus
js/tasks/                    calibration, fixation, saccade, pursuit, reading, search
js/analysis/                 signal processing and per-task metrics, session summary,
                             validation statistics (ICC, Bland–Altman)
js/ui/                       screens, report, SVG charts
js/content/passages.js       reading passages and comprehension questions
tests/                       unit tests on synthetic data
```

The face model and MediaPipe runtime load from `cdn.jsdelivr.net` and `storage.googleapis.com`
(pinned to `@mediapipe/tasks-vision@1.0.0`). For fully offline use, download those files into the
project and point `MP_BASE` and `FACE_MODEL_URL` in `js/gaze/webcam.js` at the local copies.
