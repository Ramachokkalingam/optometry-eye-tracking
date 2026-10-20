// System Usability Scale (Brooke, 1996). Ten items, 5-point agreement scale.

export const SUS_ITEMS = [
  'I think that I would like to use this system frequently.',
  'I found the system unnecessarily complex.',
  'I thought the system was easy to use.',
  'I think that I would need the support of a technical person to be able to use this system.',
  'I found the various functions in this system were well integrated.',
  'I thought there was too much inconsistency in this system.',
  'I would imagine that most people would learn to use this system very quickly.',
  'I found the system very cumbersome to use.',
  'I felt very confident using the system.',
  'I needed to learn a lot of things before I could get going with this system.',
];

/** 0–100 score; odd items contribute (r − 1), even items (5 − r). */
export function susScore(responses) {
  if (!Array.isArray(responses) || responses.length !== 10 || responses.some((r) => !(r >= 1 && r <= 5))) return NaN;
  return responses.reduce((s, r, i) => s + (i % 2 === 0 ? r - 1 : 5 - r), 0) * 2.5;
}
