// Small helpers shared by the UI.
import { h } from 'preact';
import htm from 'htm';

export const html = htm.bind(h);
export { inr, clock, hms, pct, round2 } from '../../core/format.js';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** ?fast in the address bar removes the pacing delays (used by the tests). */
export const FAST = typeof location !== 'undefined' && /[?&]fast(=|&|$)/.test(location.search);
export const pace = (ms = 420) => sleep(FAST ? 3 : ms);

/** "in 1 h 42 min", "in 18 min", "in 40 s" from a number of simulated minutes. */
export function inMinutes(min) {
  if (min <= 0) return 'now';
  if (min >= 60) {
    const h = Math.floor(min / 60);
    const m = Math.round(min - h * 60);
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  if (min >= 2) return `${Math.round(min)} min`;
  return `${Math.max(1, Math.round(min * 60))} s`;
}

/** Index of a minute in the drop evening (5:00 pm to 10:45 pm) as a 0..1 fraction. */
export const evening = (min, from = 17 * 60, to = 22 * 60 + 45) => Math.max(0, Math.min(1, (min - from) / (to - from)));

export const POLLING = new Set(['track_food_order', 'check_payment_status', 'get_food_delivery_status']);
