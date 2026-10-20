// Reading passages of graded difficulty, each followed by three comprehension questions.
// Written for this project; readability is computed (Flesch Reading Ease) rather than asserted.

export const PASSAGES = [
  {
    id: 'easy',
    title: 'The Morning Market',
    level: 'Easy',
    text:
      'Every Saturday, the small town holds a market in the main square. Farmers arrive early with boxes of fresh fruit, green vegetables and warm bread. ' +
      'Children help their parents set up the tables while the sun comes up. By eight o’clock, the square is full of people. ' +
      'Some come to buy food for the week, and others just come to meet their friends. An old man plays the violin near the fountain, and people drop coins into his hat. ' +
      'The best stall sells honey from bees that live on the hills outside the town. When the market closes at noon, the farmers pack their empty boxes and drive home, ' +
      'already planning what they will bring next week.',
    questions: [
      { q: 'When is the market held?', options: ['Every Saturday', 'Every Sunday', 'Every evening', 'Once a month'], answer: 0 },
      { q: 'What does the old man do near the fountain?', options: ['Sells bread', 'Plays the violin', 'Sweeps the square', 'Feeds the birds'], answer: 1 },
      { q: 'Where does the honey come from?', options: ['A shop in the city', 'The farmers’ gardens', 'Bees on the hills outside the town', 'Another country'], answer: 2 },
    ],
  },
  {
    id: 'moderate',
    title: 'How Honeybees Share Directions',
    level: 'Moderate',
    text:
      'When a honeybee finds a rich patch of flowers, she returns to the hive and performs a pattern of movements known as the waggle dance. ' +
      'The dancer runs forward in a straight line while shaking her body, then circles back and repeats the run. ' +
      'The angle of the straight run, measured against the vertical surface of the comb, tells other bees the direction of the food relative to the sun. ' +
      'The length of each waggle run signals distance: the longer the run, the farther away the flowers are. ' +
      'Remarkably, bees adjust the angle throughout the day to account for the movement of the sun across the sky. ' +
      'Researchers have confirmed this code by moving feeding stations and observing how the dances change in response.',
    questions: [
      { q: 'What does the length of the waggle run tell other bees?', options: ['The type of flower', 'The distance to the food', 'The time of day', 'The number of flowers'], answer: 1 },
      {
        q: 'The angle of the run gives the direction of the food relative to…',
        options: ['the hive entrance', 'the nearest tree', 'the sun', 'the wind'],
        answer: 2,
      },
      {
        q: 'Why do bees change the angle of the dance during the day?',
        options: ['The flowers close at night', 'The sun moves across the sky', 'Other bees get tired', 'The comb changes shape'],
        answer: 1,
      },
    ],
  },
  {
    id: 'difficult',
    title: 'Plasticity in the Oculomotor System',
    level: 'Difficult',
    text:
      'The oculomotor system continuously recalibrates itself to preserve accurate gaze. When saccades repeatedly overshoot or undershoot their targets, ' +
      'cerebellar circuits gradually modify the motor commands so that subsequent movements land closer to the intended location, a process termed saccadic adaptation. ' +
      'Experimental paradigms exploit this mechanism by displacing the target during the saccade itself, when visual sensitivity is suppressed; ' +
      'participants seldom notice the displacement, yet their saccade amplitudes change within a few dozen trials. ' +
      'Comparable adaptive mechanisms maintain the gain of smooth pursuit, ensuring that eye velocity remains matched to target velocity despite fatigue, ageing or neurological injury. ' +
      'Clinically, the failure of these recalibration processes may manifest as persistent dysmetria, which can provide diagnostic information about cerebellar integrity.',
    questions: [
      {
        q: 'Which structure is described as modifying the motor commands?',
        options: ['The retina', 'Cerebellar circuits', 'The optic nerve', 'The visual cortex'],
        answer: 1,
      },
      {
        q: 'Why do participants seldom notice the target being moved?',
        options: ['It moves very slowly', 'Their eyes are closed', 'Visual sensitivity is suppressed during the saccade', 'The target is too small'],
        answer: 2,
      },
      {
        q: 'Persistent dysmetria may give information about…',
        options: ['reading speed', 'colour vision', 'cerebellar integrity', 'visual acuity'],
        answer: 2,
      },
    ],
  },
];

export function words(text) {
  return text.split(/\s+/).filter(Boolean);
}

function syllables(word) {
  let w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const m = w.match(/[aeiouy]{1,2}/g);
  return Math.max(1, m ? m.length : 1);
}

/** Flesch Reading Ease: higher is easier (90+ very easy, 30− very difficult). */
export function fleschReadingEase(text) {
  const ws = words(text);
  const sentences = Math.max(1, (text.match(/[.!?]+(\s|$)/g) || []).length);
  const syl = ws.reduce((s, w) => s + syllables(w), 0);
  return 206.835 - 1.015 * (ws.length / sentences) - 84.6 * (syl / ws.length);
}
