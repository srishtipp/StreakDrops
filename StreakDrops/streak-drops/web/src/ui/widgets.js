// Small shared pieces: icons, the tally board, bars.
import { useRef } from 'preact/hooks';
import { html } from '../util.js';

const ICONS = {
  moon: html`<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" />`,
  agent: html`<path d="M4 5.5h16v10.5h-9.5L6 19.5V16H4z" /><path d="M8 10.7h8" />`,
  ticket: html`<path d="M3 7.5h18v3a1.8 1.8 0 0 0 0 3.6v3.4H3v-3.4a1.8 1.8 0 0 0 0-3.6z" /><path d="M14.5 7.5v10" stroke-dasharray="1.6 2.2" />`,
  tally: html`<path d="M6 5v14M10 5v14M14 5v14M18 5v14M3.5 16.5l17-9" />`,
  play: html`<path d="M8 5.5l11 6.5-11 6.5z" fill="currentColor" stroke="none" />`,
  pause: html`<path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z" fill="currentColor" stroke="none" />`,
  check: html`<path d="M5 12.5l4.5 4.5L19 7.5" />`,
  close: html`<path d="M6 6l12 12M18 6L6 18" />`,
  chevron: html`<path d="M8 10l4 4 4-4" />`,
  search: html`<circle cx="11" cy="11" r="6" /><path d="M16 16l4.5 4.5" />`,
  bolt: html`<path d="M13 3L5 13.5h6L10 21l8-10.5h-6z" />`,
  gate: html`<path d="M4 20V9l8-5 8 5v11" /><path d="M9 20v-6h6v6" />`,
  star: html`<path d="M12 3.4l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="currentColor" stroke="none" />`,
};

export function Icon({ name, size = 22 }) {
  return html`<svg class="icon" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

/** Brand mark: five tally strokes with the strike. */
export function Mark({ size = 26 }) {
  return html`<svg class="logo" width=${size} height=${size} viewBox="0 0 28 28" fill="none" stroke-linecap="round" aria-hidden="true">
    <path d="M6 5v18M11.5 5v18M17 5v18M22.5 5v18" stroke="currentColor" stroke-width="2.6" />
    <path d="M2.5 19.5L26 8.5" stroke="var(--marigold)" stroke-width="2.6" />
  </svg>`;
}

/** The chalk board: one stroke per student who joined, four verticals and a strike per group of five. */
export function Tally({ joined, threshold, you }) {
  const mounted = useRef(null);
  if (mounted.current === null) mounted.current = joined;
  const groups = Math.max(Math.ceil(threshold / 5), Math.ceil(joined / 5));
  const cols = 3;
  const gw = 112;
  const gh = 68;
  const rows = Math.ceil(groups / cols);
  const els = [];
  for (let g = 0; g < groups; g++) {
    const gx = (g % cols) * gw + 15;
    const gy = Math.floor(g / cols) * gh + 8;
    for (let k = 0; k < 5; k++) {
      const i = g * 5 + k;
      const on = i < joined;
      const over = i >= threshold;
      if (!on && (over || k === 4)) continue;
      const mine = you && i === you - 1;
      const cls = `tl ${on ? 'on' : 'off'}${over ? ' over' : ''}${mine ? ' mine' : ''}`;
      const delay = on && i < mounted.current ? (i * 0.022).toFixed(2) : '0';
      const j = (((i * 37) % 7) - 3) * 0.45;
      if (k < 4) {
        els.push(html`<line key=${i} class=${cls} style=${`--d:${delay}s`} pathLength="60" x1=${gx + k * 17 + j} y1=${gy + (j > 0 ? 1 : 0)} x2=${gx + k * 17 - j * 0.6} y2=${gy + 50 + (j < 0 ? 2 : 0)} />`);
      } else {
        els.push(html`<line key=${i} class=${cls} style=${`--d:${delay}s`} pathLength="60" x1=${gx - 8} y1=${gy + 43} x2=${gx + 4 * 17 + 8} y2=${gy + 7} />`);
      }
    }
  }
  return html`<svg class="tally" viewBox=${`0 0 ${cols * gw} ${rows * gh}`} role="img" aria-label=${`${joined} of ${threshold} students have joined`}>${els}</svg>`;
}

/** A horizontal bar with an optional marker, value 0..max. */
export function Bar({ value, max, tone = 'chalk', marker, label }) {
  const w = Math.max(0, Math.min(1, value / max)) * 100;
  return html`<div class=${`bar ${tone}`} role="img" aria-label=${label}>
    <i style=${`width:${w}%`}></i>
    ${marker !== undefined && html`<u style=${`left:${Math.min(1, marker / max) * 100}%`}></u>`}
  </div>`;
}
