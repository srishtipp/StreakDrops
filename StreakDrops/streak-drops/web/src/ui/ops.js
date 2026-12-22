// Swiggy ops view: what the platform sees while the drop runs. Kitchens and riders are simulated.
import { html, inr, clock, evening } from '../util.js';
import { S } from '../store.js';
import { Bar } from './widgets.js';
import { DROP } from '../../../core/campus.js';

const T = DROP.times;
const STATUS = {
  scheduled: 'Not open yet',
  open: 'Taking orders',
  go: 'Unlocked, confirming',
  no_go: 'Did not unlock',
  cooking: 'Kitchens cooking',
  en_route: 'Riders on the way',
  at_gate: 'Hand-off at the gate',
  closed: 'Closed',
};
const STAGE = { assigned: 'Booked', at_kitchen: 'At the kitchen', en_route: 'On the way', at_gate: 'At the gate', done: 'Done' };
const MARKS = [
  [T.opens, 'Window opens'],
  [T.kitchenCheck, 'Kitchen check'],
  [T.cutoff, 'Cut-off call'],
  [T.cook, 'Cooking'],
  [T.depart, 'Riders leave'],
  [T.gateOpen, 'Gate opens'],
  [T.closeout, 'Close-out'],
];

export function OpsView() {
  const { drop: d, sim } = S.state;
  const dec = d.decision;
  const call = dec ? `${dec.go ? 'GO' : 'NO-GO'}: ${dec.joined} joined, ${dec.threshold} needed` : `Pending: ${d.joined} joined, ${d.threshold} needed`;
  return html`
    <div class="wide ops">
      <section class="view-head">
        <div>
          <h1>Swiggy ops</h1>
          <p class="muted">What Swiggy sees for the ${d.label} at ${d.gate}. Kitchens and riders are simulated.</p>
        </div>
        <p class=${'status-chip ' + d.status} data-testid="drop-status">${STATUS[d.status]}</p>
      </section>
      <section class="card timeline-card" aria-label="Timeline">
        <${Timeline} t=${sim.t} />
        <p class="callout"><b>Cut-off call at ${clock(T.cutoff)}.</b> ${call}.</p>
      </section>
      <div class="grid2">
        <section class="card"><${KitchensCard} /></section>
        <section class="card"><${RidersCard} /></section>
        <section class="card"><${GateCard} /></section>
        <section class="card"><${EventsCard} /></section>
      </div>
    </div>
  `;
}

function Timeline({ t }) {
  const now = evening(t);
  const next = MARKS.map(([m]) => m).find((m) => t < m);
  return html`
    <div class="timeline">
      <div class="rail"><i style=${`width:${now * 100}%`}></i></div>
      ${MARKS.map(([m, label], k) => html`<div key=${m} class=${'mark ' + (k % 2 ? 'up' : 'down') + (t >= m ? ' past' : '')} style=${`left:${evening(m) * 100}%`}><i></i><b>${clock(m)}</b><span>${label}</span></div>`)}
      <div class="tnow" style=${`left:${now * 100}%`}><span>${clock(t)}</span><u></u><i></i></div>
    </div>
    <ol class="steps-v" aria-label="Evening timeline">
      ${MARKS.map(([m, label]) => html`<li key=${m} class=${(t >= m ? 'past' : '') + (m === next ? ' next' : '')}><i></i><b>${clock(m)}</b><span>${label}</span></li>`)}
    </ol>
  `;
}

function KitchensCard() {
  const d = S.state.drop;
  const KS = { locked: 'Locked in', building: 'Building', removed: 'Removed' };
  return html`
    <h2>Kitchens</h2>
    <p class="muted">Each kitchen needs ${DROP.minUnitsPerKitchen} meals. Items leave the menu before cut-off if a kitchen is short, never after.</p>
    <table class="tbl">
      <thead><tr><th>Kitchen</th><th>Meals</th><th>Status</th></tr></thead>
      <tbody>
        ${d.kitchens.map(
          (k) => html`<tr key=${k.id} class=${k.state}>
            <td><b>${k.name}</b><small>${k.distanceKm} km from the gate, ${k.travelMin} min</small></td>
            <td class="meter"><${Bar} value=${k.units} max=${16} marker=${k.minUnits} tone=${k.state === 'removed' ? 'alert' : k.units >= k.minUnits ? 'mint' : 'chalk'} label=${`${k.name}: ${k.units} meals`} /><span>${k.units}</span></td>
            <td><span class=${'pill ' + k.state}>${KS[k.state]}</span></td>
          </tr>`,
        )}
      </tbody>
    </table>
  `;
}

const KPOS = { rest_rajma: [70, 52], rest_tiffin: [70, 130], rest_roll: [70, 208] };
const JUNCTION = [330, 130];
const GATE = [500, 130];

function along(points, p) {
  const segs = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const len = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    segs.push(len);
    total += len;
  }
  let want = Math.max(0, Math.min(1, p)) * total;
  for (let i = 0; i < segs.length; i++) {
    if (want <= segs[i] || i === segs.length - 1) {
      const f = segs[i] ? want / segs[i] : 0;
      return [points[i][0] + (points[i + 1][0] - points[i][0]) * f, points[i][1] + (points[i + 1][1] - points[i][1]) * f];
    }
    want -= segs[i];
  }
  return points[points.length - 1];
}

function RidersCard() {
  const d = S.state.drop;
  const names = Object.fromEntries(d.kitchens.map((k) => [k.id, k.name]));
  const hasPlan = d.riders.length > 0;
  return html`
    <h2>Riders</h2>
    <p class="muted">${hasPlan ? `${d.riders.length} pooled trips, ${inr(DROP.tripPay)} each, one stop at the gate.` : `Trips are planned at ${clock(T.cook)} from the confirmed orders.`}</p>
    <svg class="route" viewBox="0 0 620 260" role="img" aria-label="Rider routes from kitchens to the gate">
      ${Object.entries(KPOS).map(([id, [x, y]]) => html`<g key=${id}><path d=${`M${x} ${y}L${JUNCTION[0]} ${JUNCTION[1]}`} class="road" /><circle cx=${x} cy=${y} r="6" class="kn" /><text x=${x + 14} y=${y + 4} class="lbl">${names[id] ?? id}</text></g>`)}
      <path d=${`M${JUNCTION[0]} ${JUNCTION[1]}L${GATE[0]} ${GATE[1]}`} class="road main" />
      <rect x=${GATE[0] - 7} y=${GATE[1] - 24} width="14" height="48" rx="3" class="gate" />
      <text x=${GATE[0]} y=${GATE[1] + 44} text-anchor="middle" class="lbl">Gate 2, lane 2</text>
      ${['A', 'B', 'C'].map((h, k) => html`<g key=${h}><rect x="566" y=${70 + k * 60 - 14} width="28" height="28" rx="6" class="hostel" /><text x="580" y=${70 + k * 60 + 5} text-anchor="middle" class="lbl hs">${h}</text></g>`)}
      ${d.riders.map((r, idx) => {
        const pts = [...r.kitchens.map((k) => KPOS[k] ?? KPOS.rest_rajma), JUNCTION, GATE];
        let [x, y] = along(pts, r.stage === 'en_route' ? r.progress : r.stage === 'at_gate' || r.stage === 'done' ? 1 : 0);
        if (r.stage === 'at_gate' || r.stage === 'done') {
          x -= 22 + (idx % 2) * 22;
          y += (idx - (d.riders.length - 1) / 2) * 17;
        } else if (r.stage === 'assigned' || r.stage === 'at_kitchen') {
          y += idx * 3;
          x += 24 + idx * 3;
        }
        return html`<g key=${r.id} class=${'rider ' + r.stage}><circle cx=${x} cy=${y} r="10" /><text x=${x} y=${y + 4} text-anchor="middle">${r.id}</text></g>`;
      })}
    </svg>
    ${hasPlan &&
    html`<table class="tbl">
      <thead><tr><th>Rider</th><th>Meals</th><th>From</th><th>Status</th><th>Handed over</th></tr></thead>
      <tbody>
        ${d.riders.map((r) => html`<tr key=${r.id}><td><b>${r.id}</b></td><td>${r.meals}</td><td>${r.kitchens.map((k) => names[k]).join(', ')}</td><td>${STAGE[r.stage]}</td><td>${r.handed} of ${r.meals}</td></tr>`)}
      </tbody>
    </table>`}
  `;
}

function GateCard() {
  const d = S.state.drop;
  const total = d.confirmed ?? 0;
  return html`
    <h2>Gate hand-off</h2>
    <p class="muted">Security scans each student's OTP at ${d.gate}.</p>
    ${total
      ? html`<div class="big-number"><b data-testid="collected">${d.collected}</b><span>of ${total} meals handed over</span></div>
          <${Bar} value=${d.collected} max=${total} tone="mint" label=${`${d.collected} of ${total} handed over`} />
          <p class="muted">${d.collectedViaCaptain} collected by the drop captain after a missed hand-off.</p>`
      : html`<p class="empty-note">No meals yet. Orders are confirmed by ${clock(T.confirmBy)} and the gate opens at ${clock(T.gateOpen)}.</p>`}
  `;
}

function EventsCard() {
  const log = S.state.log;
  return html`
    <h2>Event log</h2>
    <ol class="log">${[...log].reverse().map((l, i) => html`<li key=${log.length - i} class=${l.kind}><time>${clock(l.t)}</time><span>${l.text}</span></li>`)}</ol>
  `;
}
