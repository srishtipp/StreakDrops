// The Drop Agent. It is deterministic code, not a language model: it runs the order flow as a fixed sequence of
// MCP tool calls, shows each call in the chat, and always waits for the student's explicit yes before place_food_order.
import { S, call, dataOf, errorOf, notify, hooks, setUi, toast, transport as T, simAction } from './store.js';
import { pace, sleep, FAST } from './util.js';
import { inr, clock } from '../../core/format.js';
import { DROP } from '../../core/campus.js';

let uid = 0;
const ABORT = new Error('agent aborted');

export const newAgent = () => ({ messages: [], offer: null, upi: null, handled: new Set(), busy: false });
const alive = (me) => {
  if (S.agent !== me) throw ABORT;
};
const push = (me, m) => {
  const msg = { id: ++uid, ...m };
  me.messages.push(msg);
  notify();
  return msg;
};
const say = (me, text, extra = {}) => push(me, { kind: 'text', from: 'agent', text, ...extra });
const youSay = (me, text) => push(me, { kind: 'text', from: 'you', text });

/** One visible MCP call: a chip in the chat that goes from running to done. */
async function step(me, server, tool, args, summarize) {
  alive(me);
  const chip = push(me, { kind: 'tool', server, tool, status: 'run', summary: '' });
  await pace(320);
  alive(me);
  const result = await call(server, tool, args);
  alive(me);
  chip.status = result.isError ? 'err' : 'ok';
  chip.summary = result.isError ? errorOf(result) : summarize ? summarize(dataOf(result)) : '';
  notify();
  await pace(160);
  return result;
}

async function run(me, fn) {
  me.busy = true;
  notify();
  try {
    await fn(me);
  } catch (err) {
    if (err !== ABORT) {
      console.error(err);
      say(me, `Something went wrong: ${err.message}. Nothing was ordered.`);
    }
  } finally {
    if (S.agent === me) {
      me.busy = false;
      notify();
    }
  }
}

const stop = (me, text) => say(me, `I couldn't finish setting this up: ${text}. Nothing was charged.`);
const itemsText = (items) => items.map((i) => `${i.name} ×${i.quantity}`).join(', ');

function greet(me) {
  const name = S.state?.student?.name ?? 'there';
  say(me, `Hi ${name}, I'm your Drop Agent. Join tonight's drop and I'll take it from there: at ${clock(DROP.times.cutoff)} I check whether it unlocked, build the cart with Swiggy, and ask for your yes. Nothing is charged before that.`);
}

// ------------------------------------------------------------------ reacting to the world
let lastTrack = 0;
let lastStage = '';
let tracking = false;

export function agentReact(st, newWorld) {
  if (newWorld || !S.agent) {
    S.agent = newAgent();
    lastStage = '';
    greet(S.agent);
  }
  const me = S.agent;
  const i = st.you.intent;

  const p = st.sim.pausedFor;
  if (p !== S.ui.paused) {
    S.ui.paused = p;
    if (p === 'cutoff' && i && (i.status === 'awaiting_confirm' || i.status === 'fallback')) S.ui.tab = 'agent';
    if (p === 'gate') S.ui.tab = 'pass';
    if (p === 'swap') S.ui.tab = 'tonight';
  }

  trackReact(st);
  if (!i) return;
  const key = `${i.id}:${i.status}`;
  if (me.handled.has(key)) return;
  if (i.status === 'awaiting_confirm') {
    me.handled.add(key);
    run(me, offerDrop);
  } else if (i.status === 'fallback') {
    me.handled.add(key);
    run(me, offerFallback);
  } else if (i.status === 'needs_swap') {
    me.handled.add(key);
    say(me, `${i.kitchenName} didn't reach ${DROP.minUnitsPerKitchen} meals, so its items left tonight's menu before cut-off. Pick another kitchen on the Tonight tab to stay in the drop.`);
  } else if (i.status === 'expired') {
    me.handled.add(key);
    if (me.offer && (me.offer.state === 'open' || me.offer.state === 'error')) {
      me.offer.state = 'expired';
      say(me, `The window closed at ${clock(DROP.times.confirmBy)} and I released your spot. Nothing was charged.`);
    }
  }
}
hooks.push(agentReact);

// ------------------------------------------------------------------ tracking through MCP
function trackReact(st) {
  const o = st.you.order;
  const i = st.you.intent;
  const orderId = o?.id ?? i?.normalOrderId;
  if (!orderId || tracking) return;
  const tr = S.data.track;
  if (tr && tr.orderId === orderId && tr.delivered) return;
  const stage = o?.stage?.status ?? '';
  const now = Date.now();
  if (stage !== lastStage || now - lastTrack > 4000) {
    lastStage = stage;
    lastTrack = now;
    tracking = true;
    call('food', 'track_food_order', { orderId })
      .then((r) => {
        const d = dataOf(r)?.orders?.[0];
        if (d) S.data.track = { ...d, delivered: d.progressPercentage === 100 };
        notify();
      })
      .finally(() => {
        tracking = false;
      });
  }
}

// ------------------------------------------------------------------ flow 1: the drop unlocked
async function offerDrop(me) {
  setUi({ tab: 'agent' });
  const st = S.state;
  const intent = st.you.intent;
  say(me, `The drop unlocked: ${st.drop.decision.joined} of ${st.drop.threshold} joined. I'll set up your order now. Nothing is charged until you say yes.`);

  const dr = await step(me, 'drops', 'get_campus_drops', {}, (d) => `${d.drops[0].threshold.joined} of ${d.drops[0].threshold.orders} joined`);
  if (dr.isError) return stop(me, errorOf(dr));
  const drop = dataOf(dr);
  const info = drop.drops[0];

  const ar = await step(me, 'food', 'get_addresses', {}, (d) => `${d.addresses.length} saved address${d.addresses.length === 1 ? '' : 'es'}`);
  if (ar.isError) return stop(me, errorOf(ar));
  const { existing_address_id: _unused, ...gateAddress } = drop.drop_point;
  let gate = dataOf(ar).addresses.find((a) => a.addressTag === gateAddress.addressTag)?.id;
  if (!gate) {
    const cr = await step(me, 'food', 'create_address', { ...gateAddress, userName: st.student.name, userPhone: st.student.phone }, (d) => `${gateAddress.addressLine} saved`);
    if (cr.isError) return stop(me, errorOf(cr));
    gate = dataOf(cr).addressId;
  }

  const cartItems = intent.items.map((i) => ({ menu_item_id: i.menu_item_id, quantity: i.quantity }));
  const uc = await step(me, 'food', 'update_food_cart', { restaurantId: intent.restaurant_id, addressId: gate, cartItems }, (d) => `${d.item_count} item${d.item_count === 1 ? '' : 's'} from ${d.restaurant.name}`);
  if (uc.isError) return stop(me, errorOf(uc));

  const fc = await step(me, 'food', 'fetch_food_coupons', { restaurantId: intent.restaurant_id, addressId: gate }, (d) => `${d.summary.applicable_coupons} of ${d.summary.total_coupons} apply`);
  if (fc.isError) return stop(me, errorOf(fc));
  const pass = dataOf(fc).coupon_sections.flatMap((s) => s.coupons).find((c) => c.id === info.pricing.pass_code);
  if (!pass?.applicable) return stop(me, pass?.description ?? 'the drop pass is not available');

  const ap = await step(me, 'food', 'apply_food_coupon', { couponCode: pass.id, addressId: gate }, (d) => `${pass.id} saves ${inr(d.pricing.coupon_discount)}`);
  if (ap.isError) return stop(me, errorOf(ap));

  const gc = await step(me, 'food', 'get_food_cart', { addressId: gate }, (d) => `to pay ${inr(d.pricing.to_pay)}`);
  if (gc.isError) return stop(me, errorOf(gc));
  const po = await step(me, 'food', 'get_payment_options', { addressId: gate }, (d) => `pay by ${d.allMethods.join(' or ')}`);
  if (po.isError) return stop(me, errorOf(po));

  me.offer = {
    id: ++uid,
    kind: 'drop',
    state: 'open',
    addressId: gate,
    lat: gateAddress.latitude,
    lng: gateAddress.longitude,
    cart: dataOf(gc),
    methods: dataOf(po).allMethods,
    gateLabel: info.gate.label,
    from: clock(DROP.times.gateOpen),
    until: clock(DROP.times.closeout),
  };
  push(me, { kind: 'offer', offer: me.offer });
}

// ------------------------------------------------------------------ flow 2: the drop did not unlock
async function offerFallback(me) {
  setUi({ tab: 'agent' });
  const st = S.state;
  const d = st.drop.decision;
  say(me, `Tonight's drop didn't unlock: ${d.joined} of ${d.threshold} joined, ${d.short} short. Your spot is released and nothing was charged. Here is what I can do instead.`);
  const dr = await step(me, 'drops', 'get_campus_drops', {}, (x) => `${x.drops[0].status}, ${x.drops[0].threshold.joined} of ${x.drops[0].threshold.orders}`);
  if (dr.isError) return stop(me, errorOf(dr));
  const q = st.you.intent.quote;
  me.offer = { id: ++uid, kind: 'fallback', state: 'open', quote: q, kitchen: st.you.intent.kitchenName, intent: st.you.intent };
  push(me, { kind: 'offer', offer: me.offer });
}

/** The student picks normal delivery after a no-go. Builds the normal cart and asks for a yes. */
export async function agentNormal() {
  const me = S.agent;
  const o = me?.offer;
  if (!o || o.kind !== 'fallback' || o.state !== 'open' || me.busy) return;
  o.state = 'chosen';
  youSay(me, `Order it at the normal price, ${inr(Math.round(o.quote.standard))}.`);
  run(me, async (m) => {
    const intent = o.intent;
    const home = S.data.defaultAddress;
    const cartItems = intent.items.map((i) => ({ menu_item_id: i.menu_item_id, quantity: i.quantity }));
    const uc = await step(m, 'food', 'update_food_cart', { restaurantId: intent.restaurant_id, addressId: home, cartItems }, (d) => `${d.item_count} item from ${d.restaurant.name}`);
    if (uc.isError) return stop(m, errorOf(uc));
    const fc = await step(m, 'food', 'fetch_food_coupons', { restaurantId: intent.restaurant_id, addressId: home }, (d) => `${d.summary.applicable_coupons} of ${d.summary.total_coupons} apply`);
    if (fc.isError) return stop(m, errorOf(fc));
    const gc = await step(m, 'food', 'get_food_cart', { addressId: home }, (d) => `to pay ${inr(d.pricing.to_pay)}`);
    if (gc.isError) return stop(m, errorOf(gc));
    const po = await step(m, 'food', 'get_payment_options', { addressId: home }, (d) => `pay by ${d.allMethods.join(' or ')}`);
    if (po.isError) return stop(m, errorOf(po));
    const home1 = S.data.addresses.find((a) => a.id === home);
    m.offer = {
      id: ++uid,
      kind: 'normal',
      state: 'open',
      addressId: home,
      lat: S.state.campus.gate.lat,
      lng: S.state.campus.gate.lng,
      cart: dataOf(gc),
      methods: dataOf(po).allMethods,
      to: home1?.addressLine ?? 'your hostel',
    };
    push(m, { kind: 'offer', offer: m.offer });
  });
}

// ------------------------------------------------------------------ the explicit yes
export function agentYes() {
  const me = S.agent;
  const o = me?.offer;
  if (!o || o.state !== 'open' || me.busy || o.kind === 'fallback') return;
  o.state = 'placing';
  youSay(me, o.kind === 'drop' ? 'Yes, place it.' : 'Yes, order it.');
  run(me, (m) => placeAndPay(m, o));
}

export function agentNo() {
  const me = S.agent;
  const o = me?.offer;
  if (!o || o.state !== 'open' || me.busy) return;
  o.state = 'declined';
  youSay(me, o.kind === 'fallback' ? 'Skip tonight.' : 'No, release my spot.');
  run(me, async (m) => {
    if (o.kind !== 'fallback') await step(m, 'food', 'flush_food_cart', {}, () => 'cart cleared');
    const lr = await step(m, 'drops', 'join_drop', { drop_id: S.state.drop.id, action: 'leave', reason: 'declined' }, (d) => `spot ${d.status}`);
    if (lr.isError) return stop(m, errorOf(lr));
    say(m, 'Okay. I released your spot and cleared the cart. Nothing was charged.');
  });
}

async function placeAndPay(me, o) {
  const pr = await step(me, 'food', 'place_food_order', { addressId: o.addressId, paymentMethod: 'UPI' }, (d) => (d.status === 'PENDING_PAYMENT' ? `waiting for UPI, ${inr(d.amount)}` : d.status));
  if (pr.isError) {
    o.state = 'error';
    return say(me, `I couldn't place it: ${errorOf(pr)}. Nothing was charged.`);
  }
  const p = dataOf(pr);
  me.upi = { paasId: p.paasId, orderId: p.orderId, amount: p.amount, state: 'pending' };
  say(me, `Approve ${inr(p.amount)} in your UPI app. I'll finish the order as soon as it clears.`);
  const chip = push(me, { kind: 'tool', server: 'food', tool: 'check_payment_status', status: 'run', summary: 'waiting for your UPI approval' });
  const started = Date.now();
  for (;;) {
    await sleep(FAST ? 80 : 1100);
    alive(me);
    const sr = await call('food', 'check_payment_status', { paasId: p.paasId });
    alive(me);
    const d = dataOf(sr);
    if (d?.isTerminalSuccess) {
      chip.status = 'ok';
      chip.summary = 'payment received';
      break;
    }
    if (d?.isTerminalFailure || Date.now() - started > 240000) {
      chip.status = 'err';
      chip.summary = d?.isTerminalFailure ? 'payment declined' : 'timed out';
      me.upi.state = 'failed';
      o.state = 'open';
      notify();
      return say(me, `The payment didn't go through, so nothing was ordered. Your spot is held until ${clock(DROP.times.confirmBy)}. Say yes again to retry.`);
    }
  }
  me.upi.state = 'paid';
  notify();
  const cf = await step(me, 'food', 'confirm_order', { orderId: p.orderId, addressId: o.addressId, lat: o.lat, lng: o.lng }, (d) => d.result);
  if (cf.isError || dataOf(cf)?.result !== 'success') {
    o.state = 'error';
    return say(me, `The order could not be confirmed: ${cf.isError ? errorOf(cf) : dataOf(cf).result}. If ${inr(p.amount)} was taken, it is refunded.`);
  }
  const dropId = S.state.drop.id;
  if (o.kind === 'drop') {
    const jr = await step(me, 'drops', 'join_drop', { drop_id: dropId, action: 'confirm', order_id: p.orderId }, (d) => `gate pass ready`);
    o.state = 'done';
    const otp = dataOf(jr)?.pass?.otp ?? S.state.you.order?.otp;
    say(me, `Done. ${itemsText(o.cart.items)} is in tonight's drop and ${inr(p.amount)} is paid. At ${o.gateLabel} between ${o.from} and ${o.until}, show OTP ${otp} to security.`);
    push(me, { kind: 'cta', label: 'Open gate pass', tab: 'pass' });
  } else {
    await step(me, 'drops', 'join_drop', { drop_id: dropId, action: 'leave', order_id: p.orderId }, (d) => `drop released, order ${d.order_id}`);
    o.state = 'done';
    say(me, `Done. ${itemsText(o.cart.items)} is on its way to your hostel at the normal price, ${inr(p.amount)}. I released your drop spot.`);
    push(me, { kind: 'cta', label: 'Track the order', tab: 'pass' });
  }
}

// ------------------------------------------------------------------ actions on the Tonight tab
export async function joinMeal(items, label) {
  const r = await call('drops', 'join_drop', { drop_id: S.state.drop.id, items });
  if (r.isError) {
    toast(errorOf(r), 'bad');
    return false;
  }
  const t = dataOf(r).threshold;
  toast(`You're in. ${t.joined} of ${t.orders}`, 'ok');
  if (S.agent) say(S.agent, `You're in with ${label}. I'll check the count at ${clock(DROP.times.cutoff)} and come back for your yes.`);
  return true;
}

export async function leaveDrop() {
  const r = await call('drops', 'join_drop', { drop_id: S.state.drop.id, action: 'leave', reason: 'changed_mind' });
  if (r.isError) return toast(errorOf(r), 'bad');
  toast('You left the drop. Nothing was charged.');
  if (S.agent) say(S.agent, 'You left tonight\'s drop. Nothing was charged.');
}

export async function searchKitchens(query) {
  const q = query.trim();
  if (!q) {
    S.data.search = null;
    return notify();
  }
  const r = await call('food', 'search_restaurants', { query: q, addressId: S.data.defaultAddress });
  if (r.isError) return toast(errorOf(r), 'bad');
  const inDrop = new Set((S.data.drop?.drops[0]?.kitchens ?? []).map((k) => k.restaurant_id));
  S.data.search = { q, results: dataOf(r).restaurants.map((x) => ({ ...x, inDrop: inDrop.has(x.id) })) };
  notify();
}

// ------------------------------------------------------------------ simulated actions
export const approveUpi = (approve = true) => simAction(() => T.upi(S.agent?.upi?.paasId, approve)).then(() => {
  if (S.agent?.upi) S.agent.upi.state = approve ? 'approved' : 'declined';
  notify();
});

export async function collectAtGate() {
  const otp = S.state.you.order?.otp;
  const out = await simAction(() => T.collect(otp));
  if (!out.ok) toast(out.error, 'bad');
  else toast('Handed over at the gate. Streak +1', 'ok');
}

export const rateDrop = (stars, wouldOrderAnyway) => simAction(() => T.rate({ stars, wouldOrderAnyway }));
