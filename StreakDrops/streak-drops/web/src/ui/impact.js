// Impact view: the same numbers as the Excel workbook, live for tonight's drop.
import { useState } from 'preact/hooks';
import { html, inr, pct } from '../util.js';
import { S } from '../store.js';
import { Bar } from './widgets.js';
import { CAMPUS, DROP } from '../../../core/campus.js';
import { MODEL, FEES, feeSaving, standardContribution, dropContribution, breakEven, breakEvenFor, netPerDropOrder, riderPayPerHour } from '../../../core/pricing.js';

const TRIP_COSTS = [80, 100, 120, 150];
const PER_TRIP = [6, 8, 10];

export function ImpactView() {
  const { drop: d, kpi } = S.state;
  const eco = kpi?.economics;
  const s = standardContribution();
  const dc = eco ? eco.dropContribution : dropContribution();
  const istar = breakEven(dc, s);
  return html`
    <div class="wide impact">
      <section class="view-head">
        <div>
          <h1>Impact</h1>
          <p class="muted">The workbook's maths, live for tonight. ${eco ? 'Figures use tonight\'s confirmed orders and trips.' : `Trip figures appear once riders are booked at 10:00 pm; until then they use the plan: ${MODEL.ordersPerTrip} meals a trip.`}</p>
        </div>
      </section>
      <div class="grid2">
        <section class="card"><${Density} d=${d} /></section>
        <section class="card"><${Riders} eco=${eco} /></section>
        <section class="card"><${Contribution} s=${s} dc=${dc} istar=${istar} /></section>
        <div class="stack">
          <section class="card"><${Fees} eco=${eco} d=${d} /></section>
          <section class="card"><${Fragility} /></section>
        </div>
      </div>
    </div>
  `;
}

function Density({ d }) {
  const density = d.joined / CAMPUS.residents;
  const verdict = density >= 0.04 ? 'Above the 4% bar' : density >= 0.02 ? 'Between the bars' : 'Below the 2% stop bar';
  return html`
    <h2>Is there enough demand?</h2>
    <div class="big-number"><b data-testid="density">${pct(density)}</b><span>${d.joined} of ${CAMPUS.residents} residents joined</span></div>
    <${Bar} value=${density} max=${0.08} marker=${0.04} tone=${density >= 0.04 ? 'mint' : density >= 0.02 ? 'marigold' : 'alert'} label=${`Density ${pct(density)}`} />
    <p class="muted">${verdict}. Target 4% of residents, about ${Math.round(CAMPUS.residents * 0.04)} students a night. Stop below 2%.</p>
  `;
}

function Riders({ eco }) {
  const pay = riderPayPerHour();
  return html`
    <h2>Do riders earn enough?</h2>
    <div class="big-number"><b>${inr(Math.round(pay))}</b><span>an hour on a pooled trip</span></div>
    <div class="cmp">
      <div><span>Pooled trip</span><${Bar} value=${pay} max=${160} tone="mint" label=${`Pooled trip ${inr(Math.round(pay))} an hour`} /><b>${inr(Math.round(pay))}</b></div>
      <div><span>Benchmark</span><${Bar} value=${MODEL.benchmarkPerHour} max=${160} tone="chalk" label=${`Benchmark ${inr(MODEL.benchmarkPerHour)} an hour`} /><b>${inr(MODEL.benchmarkPerHour)}</b></div>
    </div>
    <p class="muted">${inr(DROP.tripPay)} a trip, ${MODEL.minutesPerTrip} minutes door to door.${eco ? ` Tonight: ${eco.mealsPerTrip.toFixed(1)} meals a trip over ${eco.trips} trips.` : ` Plan: ${MODEL.ordersPerTrip} meals a trip.`}</p>
  `;
}

function Fees({ eco, d }) {
  const n = eco?.orders ?? d.joined;
  const waived = eco ? eco.feesWaived : n * feeSaving();
  const saved = eco ? eco.deliverySaved : n * (MODEL.stdDeliveryCost - MODEL.tripCost / MODEL.ordersPerTrip);
  return html`
    <h2>What does the drop give up and save?</h2>
    <div class="two">
      <div><b>${inr(Math.round(waived))}</b><span>fees waived for students, ${inr(feeSaving())} an order</span></div>
      <div><b>${inr(Math.round(saved))}</b><span>delivery cost saved, ${inr(MODEL.stdDeliveryCost)} a single trip against ${inr(MODEL.tripCost / (eco ? eco.mealsPerTrip : MODEL.ordersPerTrip))} an order pooled</span></div>
    </div>
    <p class="muted">${eco ? `Counted on ${n} confirmed orders.` : `Counted on ${n} joined so far.`} A normal order pays ${inr(FEES.deliveryFee)} delivery and ${inr(FEES.platformFee)} platform fee. A drop order pays ${inr(FEES.dropFee)}.</p>
  `;
}

function Contribution({ s, dc, istar }) {
  const [i, setI] = useState(0.5);
  const net = netPerDropOrder(i, dc, s);
  const W = 300;
  const H = 120;
  const y = (v) => H - 10 - ((v + 10) / 30) * (H - 20);
  const pts = Array.from({ length: 21 }, (_, k) => [(k / 20) * W, y(netPerDropOrder(k / 20, dc, s))]);
  return html`
    <h2>Does each order still pay?</h2>
    <div class="two">
      <div><b>${inr(s, 2)}</b><span>a normal small order earns Swiggy</span></div>
      <div><b>${inr(dc, 2)}</b><span>a drop order earns Swiggy</span></div>
    </div>
    <p class="callout"><b>Break-even: ${pct(istar)} new demand.</b> If more than that share of drop orders would not have happened otherwise, the drop earns more than it costs.</p>
    <label class="slider">
      <span>Share of drop orders that are new demand</span>
      <input type="range" min="0" max="100" step="1" value=${Math.round(i * 100)} onInput=${(e) => setI(e.target.value / 100)} aria-label="Share of new demand" />
      <b data-testid="i-value">${Math.round(i * 100)}%</b>
    </label>
    <p class=${'net ' + (net >= 0 ? 'pos' : 'neg')} data-testid="net">${net >= 0 ? 'Adds' : 'Costs'} <b>${inr(Math.abs(net), 2)}</b> per drop order at ${Math.round(i * 100)}% new demand.</p>
    <div class="curve-wrap">
      <svg class="curve" viewBox=${`0 0 ${W} ${H}`} role="img" aria-label="Net contribution per drop order against share of new demand">
        <line x1="0" x2=${W} y1=${y(0)} y2=${y(0)} class="zero" />
        <polyline points=${pts.map((p) => p.join(',')).join(' ')} class="line" />
        <line x1=${istar * W} x2=${istar * W} y1="6" y2=${H - 6} class="istar" />
        <circle cx=${i * W} cy=${y(net)} r="5" class=${net >= 0 ? 'dot pos' : 'dot neg'} />
      </svg>
      <span class="cl zero-l" style=${`top:${(y(0) / H) * 100}%`}>${inr(0)}</span>
      <span class="cl be-l" style=${`left:${istar * 100}%`}>Break-even ${pct(istar)}</span>
      <span class="cl xl">0% new demand</span>
      <span class="cl xr">100%</span>
    </div>
  `;
}

function Fragility() {
  const cell = (tc, n) => breakEvenFor(tc, n);
  const tone = (v) => (v < 0.34 ? 'good' : v < 0.4 ? 'mid' : 'bad');
  return html`
    <h2>How fragile is the break-even?</h2>
    <p class="muted">Break-even new demand for each trip cost and meals per trip. The planned case is ${inr(MODEL.tripCost)} a trip with ${MODEL.ordersPerTrip} meals.</p>
    <table class="heat">
      <thead><tr><th>Trip cost</th>${PER_TRIP.map((n) => html`<th key=${n}>${n} meals a trip</th>`)}</tr></thead>
      <tbody>
        ${TRIP_COSTS.map((tc) => html`<tr key=${tc}><th>${inr(tc)}</th>${PER_TRIP.map((n) => html`<td key=${n} class=${tone(cell(tc, n)) + (tc === MODEL.tripCost && n === MODEL.ordersPerTrip ? ' base' : '')}>${pct(cell(tc, n))}</td>`)}</tr>`)}
      </tbody>
    </table>
  `;
}
