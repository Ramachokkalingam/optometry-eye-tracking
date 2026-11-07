// The stimulus currently on screen, published by the running task.
// The simulated observer reads it to decide where to look; the webcam source ignores it.
//
// Kinds: 'blank' | 'point' {x, y, anti?, goalX?, goalY?} | 'pursuit' {pos(t)}
//        | 'reading' {words, finish()} | 'search' {items, targetIndex, respond(i)}
//        | 'questions' {questions, answer(indices)}

let seq = 0;

export const bus = {
  current: { kind: 'blank', id: 0, t: 0 },
  set(stimulus) {
    this.current = { ...stimulus, id: ++seq, t: performance.now() };
    return this.current;
  },
  clear() {
    this.set({ kind: 'blank' });
  },
};
