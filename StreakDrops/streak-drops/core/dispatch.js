// Turns confirmed orders into pooled rider trips and derives a rider's stage at any time.
import { DROP } from './campus.js';
import { kitchenById } from './catalog.js';

const T = DROP.times;

/** Minutes a rider needs from a kitchen to the gate (about 11 km/h through campus traffic). */
export const travelMinutes = (km) => Math.ceil(km * 5.5);

/**
 * meals: [{ orderId, kitchenId, who: 'sim' | 'you' }]
 * Splits them into the fewest trips that carry at most DROP.maxMealsPerTrip meals each.
 * Meals are sorted by kitchen so every rider makes as few pickups as possible.
 */
export function planTrips(meals) {
  const sorted = meals
    .slice()
    .sort((a, b) => a.kitchenId.localeCompare(b.kitchenId) || a.orderId.localeCompare(b.orderId));
  const n = sorted.length;
  const kitchenMeals = {};
  for (const m of sorted) kitchenMeals[m.kitchenId] = (kitchenMeals[m.kitchenId] || 0) + 1;
  if (!n) return { riders: [], kitchenMeals, meals: 0 };

  const trips = Math.max(1, Math.ceil(n / DROP.maxMealsPerTrip));
  const base = Math.floor(n / trips);
  const extra = n % trips;
  const riders = [];
  let cursor = 0;
  for (let r = 0; r < trips; r++) {
    const size = base + (r < extra ? 1 : 0);
    const bag = sorted.slice(cursor, cursor + size);
    cursor += size;
    const kitchens = [...new Set(bag.map((m) => m.kitchenId))];
    const travel = Math.max(...kitchens.map((k) => travelMinutes(kitchenById(k).distanceKm)));
    riders.push({
      id: `R${r + 1}`,
      meals: size,
      orders: bag.map((m) => m.orderId),
      kitchens,
      travelMin: travel,
      arriveAt: T.depart + travel,
      pay: DROP.tripPay,
    });
  }
  return { riders, kitchenMeals, meals: n };
}

/** Stage of one rider at time t. */
export function riderStage(r, t, doneAt = T.closeout) {
  if (t < T.cook) return { stage: 'assigned', progress: 0 };
  if (t < T.depart) return { stage: 'at_kitchen', progress: 0 };
  if (t < r.arriveAt) return { stage: 'en_route', progress: (t - T.depart) / (r.arriveAt - T.depart) };
  if (t < doneAt) return { stage: 'at_gate', progress: 1 };
  return { stage: 'done', progress: 1 };
}

/** When each order in a rider's bag is handed over at the gate (sim students collect spread out). */
export function handoverTimes(r) {
  const start = Math.max(T.gateOpen, r.arriveAt) + 1;
  const end = T.closeout - 4;
  const out = {};
  r.orders.forEach((id, j) => {
    out[id] = start + (r.orders.length === 1 ? 0 : (j / (r.orders.length - 1)) * (end - start));
  });
  return out;
}
