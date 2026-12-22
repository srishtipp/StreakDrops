// Formatting helpers shared by the server and the browser bundle.

export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/** 129 -> "₹129", 38.58 -> "₹38.58" (Indian digit grouping). */
export function inr(n, decimals) {
  const v = Number(n);
  const d = decimals ?? (Number.isInteger(v) ? 0 : 2);
  return '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
}

/** minutes since midnight -> "7:48 pm" */
export function clock(min) {
  const m = ((Math.floor(min) % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const h = h24 % 12 || 12;
  return `${h}:${String(m % 60).padStart(2, '0')} ${h24 >= 12 ? 'pm' : 'am'}`;
}

/** seconds -> "01:42:10" */
export function hms(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  const parts = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60];
  return parts.map((v) => String(v).padStart(2, '0')).join(':');
}

export const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;

/** The demo evening is fixed so tool responses are reproducible. */
export const SIM_DATE = '2026-12-20';
export const simEpoch = (min) => Date.parse(`${SIM_DATE}T00:00:00+05:30`) + Math.round(min * 60000);
export const simIso = (min) => new Date(simEpoch(min)).toISOString();
