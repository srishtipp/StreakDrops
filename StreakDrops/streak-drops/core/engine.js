// The Streak Drops world: one campus, one drop, one evening.
// Deterministic and event-driven, so jumping the clock gives the same state as playing it.
// Used by the Node server (behind the MCP tools) and by the single-file browser build.
import { CAMPUS, STUDENT, DROP } from './campus.js';
import { DROP_KITCHENS, kitchenById } from './catalog.js';
import { buildPopulation, SCENARIOS, scenarioList } from './population.js';
import { planTrips, riderStage, handoverTimes, travelMinutes } from './dispatch.js';
import { mealPrice, feeSaving, dropEconomics } from './pricing.js';
import { newFoodState } from './food-state.js';
import { ToolError } from './errors.js';
import { clock, round2, SIM_DATE } from './format.js';

const T = DROP.times;
export const START_MIN = 19 * 60 + 48; // 7:48 pm, where the deck's phone mock-up sits
export const DROP_ID = `drop_${SIM_DATE}_2230_gate2`;
const ACTIVE = new Set(['joined', 'awaiting_confirm', 'ordered']);
const EVENTS = [
  ['open', T.opens],
  ['kitchens', T.kitchenCheck],
  ['cutoff', T.cutoff],
  ['confirmBy', T.confirmBy],
  ['cook', T.cook],
  ['depart', T.depart],
  ['gate', T.gateOpen],
  ['closeout', T.closeout],
];

const hash = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
export const otpFor = (orderId) => String(1000 + (hash(orderId) % 9000));

export class Engine {
  constructor(opts = {}) {
    this.scenarioId = 'fills';
    this.reset(opts);
  }

  // ---------------------------------------------------------------- lifecycle
  reset({ scenario, startMin = START_MIN, seed = 7 } = {}) {
    if (scenario && SCENARIOS[scenario]) this.scenarioId = scenario;
    this.seed = seed;
    this.t = 0;
    this.running = false;
    this.speed = this.speed ?? 120;
    this.autoPause = this.autoPause ?? true;
    this.pausedFor = null;
    this._wasRunning = false;
    this._justPaused = false;
    this.pop = buildPopulation(this.scenarioId, seed);
    this.popById = new Map(this.pop.map((p) => [`sim_${p.id}`, p]));
    this.kitchens = Object.fromEntries(DROP_KITCHENS.map((k) => [k.id, { removed: false, locked: false, target: null }]));
    this.decision = null;
    this.plan = null;
    this.handover = {};
    this.log = [];
    this.you = {
      intent: null,
      order: null,
      collectedAt: null,
      rating: null,
      wouldOrderAnyway: null,
      streakNights: STUDENT.streakNights,
      campusWeek: { ...STUDENT.campusWeek },
      savedFees: round2(STUDENT.streakNights * feeSaving()),
    };
    this.food = newFoodState();
    this.done = new Set();
    this.advanceTo(startMin);
    this.t = startMin;
  }

  addLog(text, kind = 'info') {
    this.log.push({ t: this.t, text, kind });
    if (this.log.length > 120) this.log.shift();
  }

  // ---------------------------------------------------------------- clock
  tick(dtMs) {
    if (!this.running) return;
    this.advanceTo(this.t + (dtMs / 60000) * this.speed);
  }

  advanceTo(target) {
    for (const [id, at] of EVENTS) {
      if (this.done.has(id)) continue;
      if (at > target) break;
      this.t = Math.max(this.t, at);
      this.done.add(id);
      this[`on_${id}`]();
      if (this._justPaused) {
        this._justPaused = false;
        return; // stop where the student has a decision to make
      }
    }
    this.t = Math.max(this.t, target);
  }

  pause(reason) {
    if (!this.autoPause) return;
    this._wasRunning = this.running;
    this.running = false;
    this.pausedFor = reason;
    this._justPaused = true;
  }

  resumeAfter(reason) {
    if (this.pausedFor === reason) {
      this.running = this._wasRunning;
      this.pausedFor = null;
    }
  }

  clockCmd({ running, speed, jumpTo, stepMin, autoPause } = {}) {
    if (speed !== undefined) this.speed = Math.max(1, Math.min(3600, Number(speed) || 60));
    if (autoPause !== undefined) this.autoPause = !!autoPause;
    if (jumpTo !== undefined) {
      if (jumpTo < this.t) this.reset({ startMin: jumpTo }); // going back replays the evening from there
      else {
        this.pausedFor = null;
        this.advanceTo(jumpTo);
      }
    }
    if (stepMin) {
      this.pausedFor = null;
      this.advanceTo(this.t + stepMin);
    }
    if (running !== undefined) {
      this.running = !!running;
      if (running) this.pausedFor = null;
    }
  }

  // ---------------------------------------------------------------- derived counts
  kitchenOf(p) {
    return this.kitchens[p.kitchenId]?.target ?? p.kitchenId;
  }
  youActive() {
    const i = this.you.intent;
    return !!i && ACTIVE.has(i.status);
  }
  simJoined() {
    let n = 0;
    for (const p of this.pop) if (p.t <= this.t && !p.lost) n++;
    return n;
  }
  joinedNow() {
    return this.simJoined() + (this.youActive() ? 1 : 0);
  }
  unitsFor(kid) {
    let u = 0;
    for (const p of this.pop) if (p.t <= this.t && !p.lost && this.kitchenOf(p) === kid) u++;
    const i = this.you.intent;
    if (i && ACTIVE.has(i.status) && i.kitchenId === kid) u += i.units;
    return u;
  }

  dropStatus() {
    const t = this.t;
    if (t < T.opens) return 'scheduled';
    if (!this.decision) return 'open';
    if (!this.decision.go) return 'no_go';
    if (t < T.cook) return 'go';
    if (t < T.depart) return 'cooking';
    if (t < T.gateOpen) return 'en_route';
    if (t < T.closeout) return 'at_gate';
    return 'closed';
  }

  // ---------------------------------------------------------------- timed events
  on_open() {
    this.addLog(`Window open: students can join until ${clock(T.cutoff)}`, 'info');
  }

  on_kitchens() {
    const min = DROP.minUnitsPerKitchen;
    const locked = [];
    const removed = [];
    for (const k of DROP_KITCHENS) {
      const units = this.unitsFor(k.id);
      if (units >= min) {
        this.kitchens[k.id].locked = true;
        locked.push([k, units]);
        this.addLog(`${k.name} locked at ${units} meals (needs ${min})`, 'ok');
      } else removed.push([k, units]);
    }
    for (const [k, units] of removed) {
      const st = this.kitchens[k.id];
      st.removed = true;
      locked.sort((a, b) => b[1] - a[1]);
      if (locked[0]) st.target = locked[0][0].id; // classmates move to the biggest locked kitchen
      else for (const p of this.pop) if (p.kitchenId === k.id) p.lost = true;
      this.addLog(`${k.name} removed: ${units} of ${min} meals, its items leave the menu before cut-off`, 'warn');
      const i = this.you.intent;
      if (i && ACTIVE.has(i.status) && i.kitchenId === k.id) {
        i.status = 'needs_swap';
        this.addLog(`${STUDENT.name}'s kitchen was removed: swap needed before cut-off`, 'warn');
        this.pause('swap');
      }
    }
  }

  on_cutoff() {
    const joined = this.joinedNow();
    const go = joined >= DROP.threshold;
    this.decision = { t: this.t, joined, go, threshold: DROP.threshold, short: Math.max(0, DROP.threshold - joined) };
    const i = this.you.intent;
    if (go) {
      this.addLog(`Cut-off: ${joined} joined, ${DROP.threshold} needed. GO`, 'ok');
      if (i?.status === 'joined') {
        i.status = 'awaiting_confirm';
        this.pause('cutoff');
      } else if (i?.status === 'needs_swap') i.status = 'expired';
    } else {
      this.addLog(`Cut-off: ${joined} joined, ${DROP.threshold} needed. NO-GO, students see the normal price`, 'bad');
      if (i && (i.status === 'joined' || i.status === 'needs_swap')) {
        i.status = 'fallback';
        this.pause('cutoff');
      }
    }
  }

  on_confirmBy() {
    const i = this.you.intent;
    if (i?.status === 'awaiting_confirm') {
      i.status = 'expired';
      this.addLog('No confirmation received: spot released, nothing charged', 'warn');
    }
    if (i?.status === 'fallback') i.status = 'expired';
  }

  on_cook() {
    if (!this.decision?.go) {
      this.addLog('No kitchens or riders booked: the drop did not unlock', 'bad');
      return;
    }
    const meals = [];
    for (const p of this.pop) {
      if (p.lost || !p.confirms) continue;
      meals.push({ orderId: `sim_${p.id}`, kitchenId: this.kitchenOf(p), who: 'sim' });
    }
    const o = this.you.order;
    if (o) meals.push({ orderId: o.id, kitchenId: o.kitchenId, who: 'you' });
    this.plan = planTrips(meals);
    for (const r of this.plan.riders) {
      const times = handoverTimes(r);
      for (const id of r.orders) {
        const p = this.popById.get(id);
        this.handover[id] = p?.noShow ? T.closeout - 1 : times[id];
      }
      if (o && r.orders.includes(o.id)) o.riderId = r.id;
    }
    const sizes = this.plan.riders.map((r) => r.meals).join(', ');
    this.addLog(`Kitchens start cooking ${this.plan.meals} meals; ${this.plan.riders.length} riders booked (${sizes} meals)`, 'ok');
  }

  on_depart() {
    if (!this.plan) return;
    this.addLog(`Riders leave the kitchens with one pooled trip each (₹${DROP.tripPay} a trip)`, 'info');
  }

  on_gate() {
    if (!this.plan) return;
    this.addLog(`${CAMPUS.gate.label} is open: security scans OTPs as riders arrive`, 'info');
    if (this.you.order && !this.you.collectedAt) this.pause('gate');
  }

  on_closeout() {
    if (!this.plan) {
      this.addLog('Drop closed: no trips ran', 'bad');
      return;
    }
    const o = this.you.order;
    if (o && !this.you.collectedAt) {
      o.status = 'with_captain';
      this.addLog('Your meal went to the drop captain because it was not collected', 'warn');
    }
    const viaCaptain = [...this.popById.values()].filter((p) => p.noShow).length;
    this.addLog(`Drop closed: ${this.plan.meals} meals, ${this.plan.riders.length} trips, ${viaCaptain} collected by the captain`, 'ok');
  }

  // ---------------------------------------------------------------- student actions
  join({ kitchenId, lines, hostel }) {
    if (this.t < T.opens) throw new ToolError(`The drop window opens at ${clock(T.opens)}`);
    if (this.t >= T.cutoff) throw new ToolError(`Tonight's drop closed for joins at ${clock(T.cutoff)}`);
    const k = kitchenById(kitchenId);
    if (!k || !k.inDrop) throw new ToolError(`${k?.name ?? kitchenId} is not part of tonight's drop`);
    if (this.kitchens[kitchenId].removed) {
      throw new ToolError(`${k.name} could not reach ${DROP.minUnitsPerKitchen} meals and was removed from tonight's menu`);
    }
    if (this.you.intent?.status === 'ordered') throw new ToolError("You already have an order in tonight's drop");
    const foodTotal = lines.reduce((a, l) => a + l.price * l.qty, 0);
    if (foodTotal > 1000) throw new ToolError('Cart value exceeds the ₹1,000 limit for one order');
    const units = lines.reduce((a, l) => a + l.qty, 0);
    this.you.intent = {
      id: `int_${hash(`${kitchenId}${this.t}${foodTotal}`).toString(36)}`,
      kitchenId,
      kitchenName: k.name,
      lines,
      units,
      foodTotal,
      hostel: hostel ?? STUDENT.hostel,
      joinedAt: this.t,
      position: this.simJoined() + 1,
      status: 'joined',
      quote: mealPrice(foodTotal),
    };
    this.resumeAfter('swap');
    this.addLog(`${STUDENT.name} joined: ${lines.map((l) => `${l.name} x${l.qty}`).join(', ')} from ${k.name}`, 'info');
    return this.you.intent;
  }

  leave(reason = 'left') {
    const i = this.you.intent;
    if (!i || !(ACTIVE.has(i.status) || i.status === 'needs_swap' || i.status === 'fallback')) {
      throw new ToolError("You have not joined tonight's drop");
    }
    if (i.status === 'ordered') throw new ToolError('Your order is already placed and cannot be cancelled here');
    i.status = 'left';
    i.leftReason = reason;
    this.addLog(`${STUDENT.name} left the drop (${reason}); nothing was charged`, 'info');
    this.resumeAfter('cutoff');
    this.resumeAfter('swap');
    return i;
  }

  attachOrder(foodOrder) {
    const i = this.you.intent;
    if (!i || i.status !== 'awaiting_confirm') {
      throw new ToolError(`There is no drop spot waiting for confirmation (confirm by ${clock(T.confirmBy)})`);
    }
    this.you.order = {
      id: foodOrder.orderId,
      kitchenId: i.kitchenId,
      kitchenName: i.kitchenName,
      lines: i.lines,
      total: foodOrder.total,
      payment: foodOrder.payment,
      placedAt: this.t,
      otp: otpFor(foodOrder.orderId),
      riderId: null,
      status: 'placed',
    };
    i.status = 'ordered';
    this.addLog(`${STUDENT.name} confirmed: order ${foodOrder.orderId} placed for the drop`, 'ok');
    this.resumeAfter('cutoff');
    return this.you.order;
  }

  /** The student chose normal delivery instead of the drop (fail-safe path). */
  switchedToNormal(orderId) {
    const i = this.you.intent;
    if (i) {
      i.status = 'normal_ordered';
      i.normalOrderId = orderId;
    }
    this.addLog(`${STUDENT.name} switched to normal delivery (order ${orderId})`, 'info');
    this.resumeAfter('cutoff');
  }

  collect(otp) {
    const o = this.you.order;
    if (!o) throw new ToolError('There is no drop order to collect');
    if (this.you.collectedAt) throw new ToolError('This order is already collected');
    const r = this.plan?.riders.find((x) => x.id === o.riderId);
    if (!r || this.t < Math.max(T.gateOpen, r.arriveAt)) throw new ToolError(`The rider reaches ${CAMPUS.gate.label} at ${clock(Math.max(T.gateOpen, r?.arriveAt ?? T.gateOpen))}`);
    if (String(otp) !== o.otp) throw new ToolError('That OTP does not match this order');
    this.you.collectedAt = this.t;
    o.status = 'collected';
    this.you.streakNights += 1;
    this.you.campusWeek.done = Math.min(this.you.campusWeek.needed, this.you.campusWeek.done + 1);
    this.you.savedFees = round2(this.you.savedFees + feeSaving());
    this.addLog(`${CAMPUS.gate.label}: OTP scanned, meal handed to ${STUDENT.name}`, 'ok');
    this.resumeAfter('gate');
    return o;
  }

  rate({ stars, wouldOrderAnyway }) {
    this.you.rating = stars;
    this.you.wouldOrderAnyway = wouldOrderAnyway ?? null;
  }

  // ---------------------------------------------------------------- order stage (for track tools)
  orderStage(o) {
    const t = this.t;
    if (o.type === 'normal') {
      const dt = t - o.placedAt;
      if (dt < 15) return { status: 'Being prepared', progress: 15 + (dt / 15) * 25, delivered: false, etaMin: Math.ceil(35 - dt) };
      if (dt < 35) return { status: 'Out for delivery', progress: 40 + ((dt - 15) / 20) * 50, delivered: false, etaMin: Math.ceil(35 - dt) };
      return { status: 'Delivered', progress: 100, delivered: true, etaMin: 0 };
    }
    const mine = this.you.order && o.orderId === this.you.order.id ? this.you.order : null;
    const r = mine && this.plan?.riders.find((x) => x.id === mine.riderId);
    if (mine?.status === 'collected') return { status: 'Delivered', progress: 100, delivered: true, etaMin: 0 };
    if (t < T.cook) return { status: 'Confirmed, waiting for the drop', progress: 10, delivered: false, etaMin: Math.ceil(T.gateOpen - t) };
    if (t < T.depart) return { status: 'Being prepared', progress: 35, delivered: false, etaMin: Math.ceil(T.gateOpen - t) };
    const at = Math.max(T.gateOpen, r ? r.arriveAt : T.gateOpen); // the hand-off starts once the rider is there and the gate is open
    if (t < at) return { status: 'Out for delivery', progress: 55 + ((t - T.depart) / (at - T.depart)) * 30, delivered: false, etaMin: Math.ceil(at - t) };
    if (t < T.closeout) return { status: 'Arrived at the drop point', progress: 92, delivered: false, etaMin: 0 };
    return { status: mine?.status === 'with_captain' ? 'With the drop captain' : 'Delivered', progress: 100, delivered: true, etaMin: 0 };
  }

  // ---------------------------------------------------------------- views
  handoverDone(id) {
    if (this.you.order && id === this.you.order.id) return !!this.you.collectedAt;
    const at = this.handover[id];
    return at !== undefined && this.t >= at;
  }

  dropState() {
    const t = this.t;
    const status = this.dropStatus();
    const joined = this.decision ? this.decision.joined : this.joinedNow();
    const kitchens = DROP_KITCHENS.map((k) => {
      const st = this.kitchens[k.id];
      const units = this.plan ? this.plan.kitchenMeals[k.id] || 0 : this.unitsFor(k.id);
      return {
        id: k.id,
        name: k.name,
        area: k.area,
        distanceKm: k.distanceKm,
        travelMin: travelMinutes(k.distanceKm),
        veg: k.veg,
        cuisines: k.cuisines,
        units,
        minUnits: DROP.minUnitsPerKitchen,
        state: st.removed ? 'removed' : st.locked ? 'locked' : 'building',
      };
    });
    const riders = (this.plan?.riders ?? []).map((r) => {
      const allDone = r.orders.every((id) => this.handoverDone(id));
      const s = riderStage(r, t, allDone ? t : Infinity);
      return {
        id: r.id,
        meals: r.meals,
        kitchens: r.kitchens,
        arriveAt: r.arriveAt,
        pay: r.pay,
        stage: s.stage,
        progress: s.progress,
        handed: r.orders.filter((id) => this.handoverDone(id)).length,
      };
    });
    const collected = this.plan ? this.plan.riders.flatMap((r) => r.orders).filter((id) => this.handoverDone(id)).length : 0;
    return {
      id: DROP_ID,
      label: DROP.label,
      gate: CAMPUS.gate.label,
      hostels: CAMPUS.hostels,
      residents: CAMPUS.residents,
      times: T,
      status,
      threshold: DROP.threshold,
      joined,
      remaining: Math.max(0, DROP.threshold - joined),
      unlocked: joined >= DROP.threshold,
      decision: this.decision,
      kitchens,
      riders,
      confirmed: this.plan?.meals ?? null,
      collected,
      collectedViaCaptain: this.plan ? [...this.popById.values()].filter((p) => p.noShow && this.handoverDone(`sim_${p.id}`)).length : 0,
      streak: { campusWeek: this.you.campusWeek },
      pricing: { example: mealPrice(120), saving: feeSaving() },
    };
  }

  kpi() {
    if (!this.decision) return null;
    const joined = this.decision.joined;
    const out = {
      joined,
      go: this.decision.go,
      density: joined / CAMPUS.residents,
      densityBar: 0.04,
      killBar: 0.02,
      threshold: DROP.threshold,
    };
    if (!this.plan?.riders.length) return out;
    const trips = this.plan.riders.length;
    const e = dropEconomics({ orders: this.plan.meals, trips });
    const onTime = this.plan.riders.reduce((a, r) => a + (r.arriveAt <= T.gateOpen + 5 ? r.meals : 0), 0) / this.plan.meals;
    const rating = this.you.rating ? (4.4 * (this.plan.meals - 1) + this.you.rating) / this.plan.meals : 4.4;
    return { ...out, confirmed: this.plan.meals, trips, economics: e, onTime, rating };
  }

  snapshot() {
    const o = this.you.order;
    const stage = o ? this.orderStage({ orderId: o.id, type: 'drop' }) : null;
    return {
      sim: {
        t: this.t,
        clock: clock(this.t),
        running: this.running,
        speed: this.speed,
        autoPause: this.autoPause,
        pausedFor: this.pausedFor,
        scenario: this.scenarioId,
        scenarios: scenarioList(),
        date: SIM_DATE,
      },
      campus: CAMPUS,
      student: STUDENT,
      drop: this.dropState(),
      you: {
        // The raw intent plus the same field names the MCP tools use (restaurant_id, restaurant_name, items), so the app reads one shape.
        intent: this.you.intent
          ? {
              ...this.you.intent,
              restaurant_id: this.you.intent.kitchenId,
              restaurant_name: this.you.intent.kitchenName,
              items: this.you.intent.lines.map((l) => ({ menu_item_id: l.id, name: l.name, quantity: l.qty, price: l.price })),
            }
          : null,
        order: o ? { ...o, stage } : null,
        collectedAt: this.you.collectedAt,
        rating: this.you.rating,
        streakNights: this.you.streakNights,
        campusWeek: this.you.campusWeek,
        savedFees: this.you.savedFees,
      },
      kpi: this.kpi(),
      log: this.log.slice(-60),
    };
  }
}
