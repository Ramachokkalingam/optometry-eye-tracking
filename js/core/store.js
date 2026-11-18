// Settings (localStorage) and recorded sessions (IndexedDB, in this browser only).

import { DEFAULT_ANALYSIS } from '../analysis/session.js';

const SETTINGS_KEY = 'aet.settings.v1';

export const DEFAULT_SETTINGS = {
  display: { pxPerMm: null, distanceCm: 60 },
  calibration: { points: 9, goodDeg: 2, fairDeg: 3.5 },
  driftCorrect: true,
  driftMaxDeg: 4,
  tasks: {
    fixation: { enabled: true, durationS: 10 },
    saccade: { enabled: true, amplitudeDeg: 10, proTrials: 16, antiTrials: 12, targetMs: 1100 },
    pursuit: { enabled: true, amplitudeDeg: 10, conditions: ['h-slow', 'h-fast', 'v-slow'], distractors: false },
    reading: { enabled: true, passages: ['moderate'], fontDeg: 0.6, questions: true },
    search: { enabled: true, setSizes: [6, 12, 18], reps: 3, timeoutMs: 15000 },
  },
  sus: true,
  analysis: { ...DEFAULT_ANALYSIS },
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

export function merge(base, over) {
  if (!isObj(over)) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : v;
  return out;
}

export function loadSettings() {
  try {
    return merge(structuredClone(DEFAULT_SETTINGS), JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'));
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(s) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

// ---- Sessions ---------------------------------------------------------------

const DB_NAME = 'accessible-eye-tracker';
const STORE = 'sessions';
const memory = new Map(); // fallback when IndexedDB is unavailable (e.g. some private windows)
let dbPromise = null;
export const storage = { persistent: true };

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => {
        const db = req.result;
        // Let another tab (or a deletion) proceed instead of blocking it; reopen on next use.
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
      setTimeout(() => reject(new Error('IndexedDB did not open within 8 s')), 8000);
    }).catch((e) => {
      storage.persistent = false;
      console.warn('IndexedDB unavailable; sessions are kept in memory only', e);
      return null;
    });
  }
  return dbPromise;
}

async function run(mode, fn, fallback) {
  const db = await openDb();
  if (!db) return fallback();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
  });
}

export const saveSession = (s) => run('readwrite', (st) => st.put(s), () => memory.set(s.id, s));
export const getSession = (id) => run('readonly', (st) => st.get(id), () => memory.get(id));
export const deleteSession = (id) => run('readwrite', (st) => st.delete(id), () => memory.delete(id));
export const listSessions = () => run('readonly', (st) => st.getAll(), () => [...memory.values()]);

export function newId() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `${stamp}-${Math.random().toString(36).slice(2, 6)}`;
}

export function download(filename, text, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
