// The student's phone: Tonight, Drop Agent, Gate pass and Streak.
import { useEffect, useState } from 'preact/hooks';
import { html, inr, clock, inMinutes } from '../util.js';
import { S, setUi } from '../store.js';
import { Icon, Tally, Bar } from './widgets.js';
import { joinMeal, leaveDrop, searchKitchens, agentYes, agentNo, agentNormal, approveUpi, collectAtGate, rateDrop } from '../agent.js';
import { DROP } from '../../../core/campus.js';
import { FEES, mealPrice } from '../../../core/pricing.js';

const T = DROP.times;
const ACTIVE = ['joined', 'awaiting_confirm', 'ordered'];
const stop = (e) => e.stopPropagation();

/** The window is open and the student has no active spot. */
function canJoinNow(st) {
  const i = st.you.intent;
  return st.sim.t >= T.opens && st.sim.t < T.cutoff && (!i || i.status === 'left' || i.status === 'expired');
}

export function Phone() {
  const st = S.state;
  const tab = S.ui.tab;
  const offerOpen = S.agent?.offer?.state === 'open';
  const atGate = st.you.order && !st.you.collectedAt && st.you.order.stage?.status === 'Arrived at the drop point';
  const tabs = [
    ['tonight', 'Tonight', 'moon', false],
    ['agent', 'Agent', 'agent', offerOpen],
    ['pass', 'Pass', 'ticket', !!atGate],
    ['streak', 'Streak', 'tally', false],
  ];
  return html`
    <div class="phone" data-tab=${tab}>
      <div class="statusbar"><span class="sb-time">${st.sim.clock}</span><span class="sb-where">${st.campus.name}, hostel ${st.student.hostel}</span></div>
      ${S.ui.toast && html`<div key=${S.ui.toast.id} class=${'toast ' + S.ui.toast.tone} role="status">${S.ui.toast.text}</div>`}
      <div class="screen" id="screen">
        ${tab === 'tonight' && html`<${Tonight} />`}
        ${tab === 'agent' && html`<${AgentTab} />`}
        ${tab === 'pass' && html`<${PassTab} />`}
        ${tab === 'streak' && html`<${StreakTab} />`}
      </div>
      ${tab === 'tonight' && canJoinNow(st) && S.data.usual && html`<div class="dock"><button class="btn primary big" data-testid="join" onClick=${() => setUi({ sheet: 'join' })}>Join the ${clock(T.gateOpen)} drop</button></div>`}
      <nav class="tabbar" role="tablist" aria-label="Student app">
        ${tabs.map(
          ([id, label, icon, badge]) => html`<button role="tab" aria-selected=${tab === id} class=${'tb' + (tab === id ? ' on' : '')} onClick=${() => setUi({ tab: id })}>
            <${Icon} name=${icon} size=${22} /><span>${label}</span>${badge && html`<i class="badge" aria-label="needs you"></i>`}
          </button>`,
        )}
      </nav>
      ${S.ui.sheet === 'join' && html`<${JoinSheet} />`}
      ${S.ui.sheet === 'meals' && html`<${MealSheet} />`}
      ${S.agent?.upi?.state === 'pending' && html`<${UpiSheet} />`}
    </div>
  `;
}

// ------------------------------------------------------------------ Tonight
function Tonight() {
  return html`<div class="tonight"><${Hero} /><${PriceBlock} /><${SpotCard} /><${KitchenList} /></div>`;
}

function Hero() {
  const { sim, drop: d, you } = S.state;
  const i = you.intent;
  const decided = ['go', 'cooking', 'en_route', 'at_gate', 'closed'].includes(d.status);
  let tone = '';
  let note;
  if (d.status === 'scheduled') note = `Opens at ${clock(T.opens)}.`;
  else if (d.status === 'no_go') {
    tone = 'bad';
    note = `Didn't unlock: ${d.decision.joined} of ${d.threshold} at cut-off, ${d.decision.short} short. Nobody is charged.`;
  } else if (decided) {
    tone = 'ok';
    note = `Unlocked at cut-off. Kitchens are cooking for ${d.confirmed ?? d.joined} confirmed students.`;
    if (d.status === 'go') note = `Unlocked at cut-off with ${d.decision.joined} joined. Students confirm by ${clock(T.confirmBy)}.`;
    if (d.status === 'closed') note = `Drop closed. ${d.confirmed} meals went out in ${d.riders.length} trips.`;
  } else if (d.unlocked) {
    tone = 'ok';
    note = 'Unlocked. ₹0 delivery and no platform fee. More can still join.';
  } else note = `${d.remaining} more unlock ₹0 delivery and no platform fee.`;
  const closes = sim.t < T.cutoff ? `Orders close at ${clock(T.cutoff)}, in ${inMinutes(T.cutoff - sim.t)}` : `Orders closed at ${clock(T.cutoff)}`;
  const mine = i && ACTIVE.includes(i.status) ? i.position : null;
  return html`
    <section class=${'hero ' + tone} aria-label="Tonight's drop">
      <div class="hero-head">
        <div><h1>${d.label}</h1><p>Delivered to ${d.gate}</p></div>
      </div>
      <div class="count" aria-live="polite"><b data-testid="joined">${d.joined}</b><span>of ${d.threshold}</span></div>
      <p class="closes" data-testid="closes">${d.status === 'scheduled' ? '' : closes}</p>
      <${Tally} joined=${d.joined} threshold=${d.threshold} you=${mine} />
      <p class="hero-note" data-testid="hero-note">${note}</p>
    </section>
  `;
}

function PriceBlock() {
  const i = S.state.you.intent;
  const q = i?.quote ?? S.state.drop.pricing.example;
  const name = i ? i.items.map((x) => x.name).join(', ') : S.data.usual?.name ?? 'meal';
  return html`
    <section class="price" aria-label="Price">
      <p class="price-for">Same ${name.toLowerCase()}, two ways</p>
      <div class="pr-grid">
        <div class="pr normal"><span>Normal delivery</span><s>${inr(Math.round(q.standard))}</s></div>
        <div class="pr drop"><span>In the drop</span><b>${inr(Math.round(q.drop))}</b></div>
      </div>
      <p class="price-note">Meal ${inr(q.meal)} plus a ${inr(FEES.dropFee)} drop fee. Normal delivery adds ${inr(FEES.deliveryFee)} delivery and ${inr(FEES.platformFee)} platform fee. You save ${inr(q.saving)}.</p>
    </section>
  `;
}

function SpotCard() {
  const { sim, you } = S.state;
  const i = you.intent;
  const u = S.data.usual;
  const canJoin = canJoinNow(S.state);
  const status = i?.status;
  const joinCard = () => html`
    <section class="spot">
      ${u
        ? html`<h2>${u.name}</h2><p class="spot-sub">${u.restaurantName}. You ordered it ${u.count} of your last ${u.of} nights.</p>
            <button class="link" onClick=${() => setUi({ sheet: 'meals' })}>Pick a different meal</button>`
        : html`<h2>Pick tonight's meal</h2><button class="btn primary big" onClick=${() => setUi({ sheet: 'meals' })}>Choose a meal</button>`}
    </section>`;
  if (!i || status === 'left' || status === 'expired') {
    if (sim.t < T.opens) return html`<section class="spot quiet"><h2>The window opens at ${clock(T.opens)}</h2><p class="spot-sub">Orders for the ${clock(T.gateOpen)} drop are taken until ${clock(T.cutoff)}.</p></section>`;
    if (!canJoin) return html`<section class="spot quiet"><h2>Orders are closed for tonight</h2><p class="spot-sub">The next drop opens tomorrow at ${clock(T.opens)}.</p></section>`;
    return joinCard();
  }
  const meal = i.items.map((x) => `${x.name} ×${x.quantity}`).join(', ');
  if (status === 'joined')
    return html`<section class="spot in" data-testid="spot-in">
      <p class="spot-k"><${Icon} name="check" size=${16} /> You're in</p>
      <h2>${meal}</h2>
      <p class="spot-sub">${i.restaurant_name}. Nothing is charged now. Your Drop Agent checks the count at ${clock(T.cutoff)}.</p>
      <div class="row">
        <button class="btn ghost" onClick=${() => setUi({ sheet: 'meals' })}>Change meal</button>
        <button class="btn ghost" onClick=${leaveDrop}>Leave the drop</button>
      </div>
    </section>`;
  if (status === 'needs_swap')
    return html`<section class="spot warn" data-testid="spot-swap">
      <h2>${i.restaurant_name} left the menu</h2>
      <p class="spot-sub">It didn't reach ${DROP.minUnitsPerKitchen} meals by ${clock(T.kitchenCheck)}. Pick another kitchen to stay in the drop.</p>
      <button class="btn primary big" onClick=${() => setUi({ sheet: 'meals' })}>Pick another meal</button>
    </section>`;
  if (status === 'awaiting_confirm')
    return html`<section class="spot go" data-testid="spot-confirm">
      <h2>Unlocked. Your agent needs a yes</h2>
      <p class="spot-sub">${meal} from ${i.restaurant_name}. Confirm by ${clock(T.confirmBy)} or the spot is released.</p>
      <button class="btn primary big" onClick=${() => setUi({ tab: 'agent' })}>Open the Drop Agent</button>
    </section>`;
  if (status === 'fallback')
    return html`<section class="spot warn">
      <h2>The drop didn't unlock</h2>
      <p class="spot-sub">Nothing is charged. Your agent can order the same meal at the normal price, or you can skip tonight.</p>
      <button class="btn primary big" onClick=${() => setUi({ tab: 'agent' })}>Open the Drop Agent</button>
    </section>`;
  if (status === 'ordered')
    return html`<section class="spot go">
      <h2>${you.collectedAt ? 'Collected. Streak +1' : 'Order placed. Gate pass ready'}</h2>
      <p class="spot-sub">${meal} from ${i.restaurant_name}.</p>
      <button class="btn primary big" onClick=${() => setUi({ tab: 'pass' })}>Open the gate pass</button>
    </section>`;
  if (status === 'normal_ordered')
    return html`<section class="spot">
      <h2>Ordered at the normal price</h2>
      <p class="spot-sub">${meal} from ${i.restaurant_name}, delivered to your hostel.</p>
      <button class="btn primary big" onClick=${() => setUi({ tab: 'pass' })}>Track the order</button>
    </section>`;
  return joinCard();
}

const KSTATE = { locked: 'Locked in', building: 'Building', removed: 'Removed' };
function KitchenList() {
  const d = S.state.drop;
  return html`
    <section class="kitchens">
      <h3>Kitchens in tonight's drop</h3>
      <p class="muted">A kitchen stays on the menu only if it reaches ${DROP.minUnitsPerKitchen} meals by ${clock(T.kitchenCheck)}.</p>
      <ul>
        ${d.kitchens.map(
          (k) => html`<li key=${k.id} class=${k.state}>
            <div class="k-name"><b>${k.name}</b><small>${k.distanceKm} km, ${k.travelMin} min to the gate</small></div>
            <div class="k-meter"><${Bar} value=${k.units} max=${16} marker=${k.minUnits} tone=${k.state === 'removed' ? 'alert' : k.units >= k.minUnits ? 'mint' : 'chalk'} label=${`${k.name}: ${k.units} meals, needs ${k.minUnits}`} /><span>${k.units} meals</span></div>
            <span class="k-state">${KSTATE[k.state]}</span>
          </li>`,
        )}
      </ul>
    </section>
  `;
}

// ------------------------------------------------------------------ sheets
function JoinSheet() {
  const u = S.data.usual;
  const [busy, setBusy] = useState(false);
  const close = () => setUi({ sheet: null });
  if (!u) return null;
  const q = mealPrice(u.price);
  const go = async () => {
    setBusy(true);
    const ok = await joinMeal([{ restaurant_id: u.restaurantId, menu_item_id: u.itemId, quantity: 1 }], u.name);
    setBusy(false);
    if (ok) close();
  };
  return html`
    <div class="sheet-wrap" onClick=${close}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Join the drop" onClick=${stop}>
        <h2>Join the ${clock(T.gateOpen)} drop</h2>
        <div class="sheet-meal"><b>${u.name} ×1</b><span>${u.restaurantName}</span></div>
        <dl class="bill">
          <div><dt>Meal</dt><dd>${inr(u.price)}</dd></div>
          <div><dt>Drop fee</dt><dd>${inr(FEES.dropFee)}</dd></div>
          <div class="tot"><dt>If the drop unlocks</dt><dd>${inr(q.drop)}</dd></div>
        </dl>
        <p class="muted">Nothing is charged now. At ${clock(T.cutoff)} you confirm, or the spot is released.</p>
        <button class="btn primary big" data-testid="confirm-join" disabled=${busy} onClick=${go}>Confirm and join</button>
        <button class="link" onClick=${close}>Not now</button>
      </div>
    </div>
  `;
}

function MealSheet() {
  const [q, setQ] = useState('');
  const d = S.state.drop;
  const close = () => setUi({ sheet: null });
  const add = async (k, item) => {
    const ok = await joinMeal([{ restaurant_id: k.id, menu_item_id: item.id, quantity: 1 }], item.name);
    if (ok) close();
  };
  const search = S.data.search;
  return html`
    <div class="sheet-wrap" onClick=${close}>
      <div class="sheet tall" role="dialog" aria-modal="true" aria-label="Pick your meal" onClick=${stop}>
        <div class="sheet-head"><h2>Pick your meal</h2><button class="x" aria-label="Close" onClick=${close}><${Icon} name="close" size=${18} /></button></div>
        <form class="find" onSubmit=${(e) => (e.preventDefault(), searchKitchens(q))}>
          <${Icon} name="search" size=${18} />
          <input type="search" placeholder="Search Swiggy, for example dosa" value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Search restaurants" />
        </form>
        ${search && html`<ul class="found" aria-label="Search results">
          ${search.results.length === 0 && html`<li class="muted">No restaurants match "${search.q}".</li>`}
          ${search.results.map((r) => html`<li key=${r.id} class=${r.inDrop && r.availabilityStatus === 'OPEN' ? '' : 'off'}>
            <b>${r.name}</b>
            <span>${r.inDrop ? (r.availabilityStatus === 'OPEN' ? 'In tonight\'s drop' : 'Closed') : r.availabilityStatus === 'OPEN' ? 'Not in tonight\'s drop' : 'Closed'}</span>
          </li>`)}
        </ul>`}
        ${d.kitchens.map((k) => {
          const menu = S.data.menus[k.id];
          return html`<section key=${k.id} class=${'menu ' + k.state}>
            <h3>${k.name} <small>${k.state === 'removed' ? 'Removed from tonight' : `${k.units} meals, ${k.distanceKm} km`}</small></h3>
            <ul>
              ${(menu?.items ?? []).map(
                (item) => html`<li key=${item.id}>
                  <div><b>${item.name}</b><small>${item.description}</small></div>
                  <span class="mprice">${inr(item.price)}</span>
                  <button class="btn small" disabled=${k.state === 'removed'} onClick=${() => add(k, item)}>Add</button>
                </li>`,
              )}
            </ul>
          </section>`;
        })}
      </div>
    </div>
  `;
}

function UpiSheet() {
  const u = S.agent.upi;
  return html`
    <div class="sheet-wrap upi">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="UPI approval">
        <p class="sim-tag">Simulated UPI app</p>
        <h2>Approve payment</h2>
        <p class="upi-amount">${inr(u.amount)}</p>
        <p class="muted">To Swiggy (demo) for order ${u.orderId}</p>
        <button class="btn primary big" data-testid="upi-approve" onClick=${() => approveUpi(true)}>Approve ${inr(u.amount)}</button>
        <button class="link" onClick=${() => approveUpi(false)}>Decline</button>
      </div>
    </div>
  `;
}

// ------------------------------------------------------------------ Drop Agent
function AgentTab() {
  const me = S.agent;
  const count = me.messages.length;
  useEffect(() => {
    const el = document.getElementById('screen');
    el?.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [count, me.busy, me.offer?.state, me.upi?.state]);
  return html`
    <div class="agent">
      <header class="agent-head">
        <div><h2>Drop Agent</h2><p>Powered by Swiggy</p></div>
        <span class=${'live' + (me.busy ? ' on' : '')}>${me.busy ? 'Working' : 'Ready'}</span>
      </header>
      <div class="chat" data-testid="chat">${me.messages.map((m) => html`<${Message} key=${m.id} m=${m} />`)}</div>
    </div>
  `;
}

function Message({ m }) {
  if (m.kind === 'text') return html`<div class=${'bubble ' + m.from}>${m.text}</div>`;
  if (m.kind === 'tool') {
    return html`<div class=${'toolchip ' + m.status} data-tool=${m.tool}>
      <i class=${'srv ' + m.server} title=${m.server === 'food' ? 'Swiggy Food' : 'Streak Drops'}></i>
      <code>${m.tool}</code>
      <span>${m.status === 'run' ? 'running' : m.summary}</span>
    </div>`;
  }
  if (m.kind === 'offer') return html`<${Offer} o=${m.offer} />`;
  if (m.kind === 'cta') return html`<button class="btn primary cta" onClick=${() => setUi({ tab: m.tab })}>${m.label}</button>`;
  return null;
}

const OFFER_STATE = { placing: 'Placing the order', done: 'Placed', declined: 'You said no', expired: 'The window closed', error: 'Not placed' };

function Offer({ o }) {
  const open = o.state === 'open';
  if (o.kind === 'fallback') {
    return html`<article class=${'offer fallback ' + o.state} data-testid="offer-fallback">
      <h4>Two ways to eat tonight</h4>
      <div class="choice"><b>Order at the normal price</b><span>${o.kitchen}, delivered to your hostel in about 35 min</span><strong>${inr(Math.round(o.quote.standard))}</strong></div>
      <div class="choice"><b>Skip tonight</b><span>Nothing is charged. Tomorrow's drop opens at ${clock(T.opens)}.</span></div>
      ${open
        ? html`<div class="o-actions"><button class="btn primary big" disabled=${S.agent.busy} onClick=${agentNormal}>Order at ${inr(Math.round(o.quote.standard))}</button><button class="btn ghost" disabled=${S.agent.busy} onClick=${agentNo}>Skip tonight</button></div>`
        : html`<p class="o-state">${o.state === 'chosen' ? 'Normal delivery chosen' : OFFER_STATE[o.state]}</p>`}
    </article>`;
  }
  const c = o.cart;
  const isDrop = o.kind === 'drop';
  const dropFee = c.pricing.to_pay - c.pricing.item_total;
  return html`<article class=${'offer ' + o.kind + ' ' + o.state} data-testid="offer">
    <h4>${isDrop ? "Place this order in tonight's drop?" : 'Place this order at the normal price?'}</h4>
    <p class="o-rest">${c.restaurant.name}</p>
    <ul class="o-items">${c.items.map((i) => html`<li><span>${i.name} ×${i.quantity}</span><span>${inr(i.final_price)}</span></li>`)}</ul>
    <dl class="bill">
      <div><dt>Items</dt><dd>${inr(c.pricing.item_total)}</dd></div>
      ${isDrop
        ? html`<div class="struck"><dt>Delivery fee</dt><dd><s>${inr(c.pricing.delivery_charge)}</s></dd></div>
            <div class="struck"><dt>Platform fee</dt><dd><s>${inr(c.pricing.taxes_and_charges)}</s></dd></div>
            <div><dt>Drop fee</dt><dd>${inr(dropFee)}</dd></div>`
        : html`<div><dt>Delivery fee</dt><dd>${inr(c.pricing.delivery_charge)}</dd></div>
            <div><dt>Platform fee</dt><dd>${inr(c.pricing.taxes_and_charges)}</dd></div>`}
      <div class="tot"><dt>To pay</dt><dd data-testid="to-pay">${inr(c.pricing.to_pay)}</dd></div>
    </dl>
    <p class="o-where">${isDrop ? `Collect at ${o.gateLabel} between ${o.from} and ${o.until} with your OTP.` : `Delivered to ${o.to} in about 35 min.`}</p>
    <p class="o-pay">Pay by UPI.${isDrop ? ' Drop orders are prepaid, so riders carry no cash.' : ''}</p>
    ${open
      ? html`<div class="o-actions"><button class="btn primary big" data-testid="yes" disabled=${S.agent.busy} onClick=${agentYes}>${isDrop ? 'Yes, place it' : 'Yes, order it'}</button><button class="btn ghost" data-testid="no" disabled=${S.agent.busy} onClick=${agentNo}>${isDrop ? 'No, release my spot' : 'No thanks'}</button></div>`
      : html`<p class="o-state">${OFFER_STATE[o.state] ?? ''}</p>`}
  </article>`;
}

// ------------------------------------------------------------------ Gate pass
const STAGES = ['Confirmed', 'Cooking', 'On the way', 'At the gate', 'Collected'];
const STAGE_AT = { 'Confirmed, waiting for the drop': 0, 'Being prepared': 1, 'Out for delivery': 2, 'Arrived at the drop point': 3, Delivered: 4, 'With the drop captain': 4 };

function PassTab() {
  const { you } = S.state;
  const o = you.order;
  const i = you.intent;
  if (o) return html`<${Ticket} />`;
  if (i?.status === 'normal_ordered') return html`<${NormalTrack} />`;
  return html`<div class="empty"><h2>No gate pass yet</h2><p>Join tonight's drop. If it unlocks and you say yes at ${clock(T.cutoff)}, your pass shows up here.</p><button class="btn primary" onClick=${() => setUi({ tab: 'tonight' })}>Back to tonight</button></div>`;
}

function Ticket() {
  const { you, sim } = S.state;
  const o = you.order;
  const stage = STAGE_AT[o.stage.status] ?? 0;
  const collected = !!you.collectedAt;
  const arrived = o.stage.status === 'Arrived at the drop point';
  const tr = S.data.track;
  const meal = o.lines.map((l) => `${l.name} ×${l.qty}`).join(', ');
  return html`
    <div class="pass">
      <article class=${'ticket' + (collected ? ' used' : '')} aria-label="Gate pass">
        <div class="tk-top">
          <p class="tk-k">Gate pass</p>
          <h2>${S.state.drop.gate}</h2>
          <p>Tonight, ${clock(T.gateOpen)} to ${clock(T.closeout)}</p>
        </div>
        <div class="perf" aria-hidden="true"></div>
        <div class="tk-mid">
          <p class="tk-k">${collected ? 'Handed over' : 'Show this OTP to security'}</p>
          <p class="otp" data-testid="otp" aria-label=${`OTP ${o.otp}`}>${[...o.otp].map((c, k) => html`<span key=${k}>${c}</span>`)}</p>
        </div>
        <div class="perf" aria-hidden="true"></div>
        <div class="tk-bot"><b>${meal}</b><span>${o.kitchenName}. Paid ${inr(o.total)} by UPI.</span></div>
      </article>
      <ol class="stages" aria-label="Order progress">
        ${STAGES.map((s, k) => html`<li class=${k < stage ? 'done' : k === stage ? 'now' : ''}><i></i><span>${s}</span></li>`)}
      </ol>
      ${tr && tr.orderId === o.id && html`<p class="track">${tr.title}${tr.etaText ? `, due in ${tr.etaText}` : ''}. <small>From track_food_order</small></p>`}
      ${!collected && html`<div class="gate-act">
        <button class="btn primary big" data-testid="collect" disabled=${!arrived} onClick=${collectAtGate}>Hand the OTP to security</button>
        <p class="muted">${arrived ? 'The rider is at the gate. Security scans the OTP (simulated).' : `The rider reaches the gate between ${clock(T.gateOpen)} and ${clock(T.closeout)}.`}</p>
      </div>`}
      ${collected && html`<${Rating} />`}
      ${!collected && o.stage.status === 'With the drop captain' && html`<p class="notice">You missed the hand-off. The drop captain collected your meal.</p>`}
    </div>
  `;
}

function Rating() {
  const you = S.state.you;
  const [stars, setStars] = useState(you.rating ?? 0);
  const [anyway, setAnyway] = useState(null);
  const done = you.rating != null;
  return html`
    <section class="rating" data-testid="rating">
      <h3>${done ? 'Thanks for rating tonight' : 'How was tonight?'}</h3>
      <div class="stars" role="radiogroup" aria-label="Rating">
        ${[1, 2, 3, 4, 5].map((n) => html`<button role="radio" aria-checked=${stars >= n} aria-label=${`${n} star${n > 1 ? 's' : ''}`} class=${stars >= n ? 'on' : ''} disabled=${done} onClick=${() => setStars(n)}><${Icon} name="star" size=${28} /></button>`)}
      </div>
      <p class="muted">Would you have ordered tonight without the drop?</p>
      <div class="row">
        <button class=${'btn ghost' + (anyway === true ? ' on' : '')} disabled=${done} onClick=${() => setAnyway(true)}>Yes</button>
        <button class=${'btn ghost' + (anyway === false ? ' on' : '')} disabled=${done} onClick=${() => setAnyway(false)}>No</button>
      </div>
      ${!done && html`<button class="btn primary" disabled=${!stars} onClick=${() => rateDrop(stars, anyway)}>Send</button>`}
    </section>
  `;
}

function NormalTrack() {
  const { you } = S.state;
  const i = you.intent;
  const tr = S.data.track;
  const pct = tr?.progressPercentage ?? 0;
  return html`
    <div class="pass">
      <article class="ticket plain">
        <div class="tk-top"><p class="tk-k">Normal delivery</p><h2>${tr?.title ?? 'Order placed'}</h2><p>${tr?.etaText ? `Due in ${tr.etaText}` : ''}</p></div>
        <div class="tk-bot"><b>${i.items.map((x) => `${x.name} ×${x.quantity}`).join(', ')}</b><span>${i.restaurant_name}, to your hostel at the normal price</span></div>
      </article>
      <${Bar} value=${pct} max=${100} tone="mint" label=${`Delivery ${pct}% done`} />
      <p class="track"><small>From track_food_order</small></p>
    </div>
  `;
}

// ------------------------------------------------------------------ Streak
function StreakTab() {
  const { you, drop: d } = S.state;
  const nights = you.streakNights;
  const w = you.campusWeek;
  const groups = Math.max(5, Math.ceil(nights / 5) * 5);
  return html`
    <div class="streak">
      <h2>Your streak</h2>
      <div class="nights"><b data-testid="nights">${nights}</b><span>drop nights</span></div>
      <${Tally} joined=${nights} threshold=${groups} you=${you.collectedAt ? nights : null} />
      <p class="muted">${you.collectedAt ? 'Tonight added a stroke.' : 'Collect tonight\'s order at the gate to add the next stroke.'}</p>
      <section class="week">
        <h3>This week</h3>
        <p><b>${w.done} of ${w.needed}</b> drop nights done</p>
        <${Bar} value=${w.done} max=${w.needed} tone=${w.done >= w.needed ? 'mint' : 'marigold'} label=${`${w.done} of ${w.needed} drop nights this week`} />
      </section>
      <section class="saved">
        <h3>Fees you skipped</h3>
        <p><b>${inr(you.savedFees)}</b> across ${nights} drop nights</p>
        <p class="muted">Each drop night swaps ${inr(FEES.deliveryFee + FEES.platformFee)} of delivery and platform fees for a ${inr(FEES.dropFee)} drop fee.</p>
      </section>
    </div>
  `;
}
