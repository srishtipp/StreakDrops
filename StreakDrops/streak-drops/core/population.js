// Simulated classmates: who joins tonight's drop, from which kitchen, and when.
// Fully deterministic (seeded) so the live counter reads the same on every run.
import { mulberry32 } from './rng.js';

export const SCENARIOS = {
  fills: {
    id: 'fills',
    label: 'Drop fills',
    blurb: '35 classmates join. The drop unlocks around 8:36 pm.',
    kitchens: { rest_rajma: 14, rest_tiffin: 11, rest_roll: 10 },
    // cumulative joins by minute since midnight, linear between points
    curve: [[1020, 0], [1080, 6], [1140, 13], [1188, 22], [1230, 28], [1260, 33], [1290, 35]],
    skips: 3, //   classmates who do not confirm at cut-off
    noShows: 2, // classmates who miss the gate hand-off (the drop captain collects)
  },
  short: {
    id: 'short',
    label: 'Drop falls short',
    blurb: '21 classmates join. The drop is 8 short at cut-off, so the fail-safe runs.',
    kitchens: { rest_rajma: 12, rest_tiffin: 9, rest_roll: 0 },
    curve: [[1020, 0], [1080, 3], [1140, 8], [1188, 12], [1230, 16], [1260, 19], [1290, 21]],
    skips: 0,
    noShows: 0,
  },
};

export const scenarioList = () => Object.values(SCENARIOS).map(({ id, label, blurb }) => ({ id, label, blurb }));

export function buildPopulation(scenarioId, seed = 7) {
  const sc = SCENARIOS[scenarioId] ?? SCENARIOS.fills;
  const rnd = mulberry32(seed + scenarioId.length * 101);
  const total = sc.curve[sc.curve.length - 1][1];

  const times = [];
  for (let n = 1; n <= total; n++) {
    let seg = 1;
    while (seg < sc.curve.length - 1 && sc.curve[seg][1] < n) seg++;
    const [t0, c0] = sc.curve[seg - 1];
    const [t1, c1] = sc.curve[seg];
    times.push(t0 + ((n - c0) / (c1 - c0)) * (t1 - t0));
  }

  // Kitchens fill in proportion to their quota, so each one grows steadily through the evening
  // (a kitchen cannot sit at 7 of 8 at the 9 pm check just because of a lucky shuffle).
  const quota = sc.kitchens;
  const given = Object.fromEntries(Object.keys(quota).map((k) => [k, 0]));
  const kitchens = [];
  for (let i = 1; i <= total; i++) {
    let best = null;
    let bestScore = -Infinity;
    for (const k of Object.keys(quota)) {
      if (given[k] >= quota[k]) continue;
      const score = (quota[k] * i) / total - given[k] + rnd() * 0.01;
      if (score > bestScore) {
        best = k;
        bestScore = score;
      }
    }
    given[best]++;
    kitchens.push(best);
  }
  const hostels = ['A', 'B', 'C'];

  const pop = times.map((t, i) => ({
    id: `s${i + 1}`,
    t,
    kitchenId: kitchens[i],
    hostel: hostels[Math.floor(rnd() * hostels.length)],
    confirms: true,
    noShow: false,
    lost: false,
  }));

  // Some classmates never confirm at cut-off; spread them out, never from the smallest kitchen.
  let skips = sc.skips;
  for (let i = 4, tries = 0; skips > 0 && tries < pop.length; i = (i + 9) % pop.length, tries++) {
    if (pop[i].confirms && pop[i].kitchenId !== 'rest_roll') {
      pop[i].confirms = false;
      skips--;
    }
  }
  let noShows = sc.noShows;
  for (let i = pop.length - 3, tries = 0; noShows > 0 && tries < pop.length; i = (i - 7 + pop.length) % pop.length, tries++) {
    if (pop[i].confirms && !pop[i].noShow) {
      pop[i].noShow = true;
      noShows--;
    }
  }
  return pop;
}
