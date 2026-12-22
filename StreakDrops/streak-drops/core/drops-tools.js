// The two tools Streak Drops proposes to add to the Swiggy MCP: get_campus_drops and join_drop.
// Everything else the student does goes through the 20 existing Swiggy Food tools.
import { ToolError } from './errors.js';
import { CAMPUS, DROP } from './campus.js';
import { findItem, kitchenById } from './catalog.js';
import { DROP_ID } from './engine.js';
import { FEES, mealPrice } from './pricing.js';
import { clock, simIso } from './format.js';
import { DROP_PASS, dropPointAddress, findOrder } from './food-helpers.js';

const T = DROP.times;
const str = { type: 'string' };

function intentView(i) {
  if (!i) return null;
  return {
    intent_id: i.id,
    status: i.status,
    restaurant_id: i.kitchenId,
    restaurant_name: i.kitchenName,
    items: i.lines.map((l) => ({ menu_item_id: l.id, name: l.name, quantity: l.qty, price: l.price })),
    hostel: i.hostel,
    quote: { meal: i.quote.meal, standard_price: i.quote.standard, drop_price: i.quote.drop, saving: i.quote.saving },
  };
}

function passView(engine) {
  const o = engine.you.order;
  if (!o) return null;
  const r = engine.plan?.riders.find((x) => x.id === o.riderId);
  return {
    order_id: o.id,
    otp: o.otp,
    gate: CAMPUS.gate.label,
    hand_over_from: simIso(T.gateOpen),
    hand_over_until: simIso(T.closeout),
    ...(r ? { rider: r.id, rider_arrives_at: simIso(Math.max(T.gateOpen, r.arriveAt)) } : {}),
    status: o.status,
  };
}

function dropView(engine) {
  const s = engine.dropState();
  return {
    drop_id: s.id,
    label: s.label,
    status: s.status,
    window: {
      opens_at: simIso(T.opens),
      kitchen_check_at: simIso(T.kitchenCheck),
      cutoff_at: simIso(T.cutoff),
      confirm_by: simIso(T.confirmBy),
      cook_at: simIso(T.cook),
      riders_leave_at: simIso(T.depart),
      gate_open_at: simIso(T.gateOpen),
      closes_at: simIso(T.closeout),
    },
    gate: { label: CAMPUS.gate.label, address: CAMPUS.gate.line },
    hostels: CAMPUS.hostels,
    threshold: { orders: s.threshold, joined: s.joined, remaining: s.remaining, unlocked: s.unlocked },
    decision: s.decision ? { go: s.decision.go, joined: s.decision.joined, decided_at: simIso(s.decision.t) } : null,
    pricing: {
      drop_fee: FEES.dropFee,
      replaces: { delivery_fee: FEES.deliveryFee, platform_fee: FEES.platformFee },
      pass_code: DROP_PASS,
      example: mealPrice(120),
    },
    kitchens: s.kitchens.map((k) => ({ restaurant_id: k.id, name: k.name, distance_km: k.distanceKm, min_units: k.minUnits, units: k.units, state: k.state })),
    rules: [
      `The drop unlocks if ${DROP.threshold} students have joined at ${clock(T.cutoff)}.`,
      `A kitchen stays on the menu only with ${DROP.minUnitsPerKitchen} meals by ${clock(T.kitchenCheck)}. It never drops out after cut-off.`,
      `One order per student, up to ₹1,000, from one kitchen. Delivery is to ${CAMPUS.gate.label} only.`,
      `Confirm by ${clock(T.confirmBy)} or the spot is released. Nothing is charged until the student says yes.`,
    ],
  };
}

export const dropsTools = [
  {
    name: 'get_campus_drops',
    description:
      "List tonight's Streak Drops for the student's campus: the hostel drop with its live order count against the unlock threshold, the kitchens in it and how close each is to its minimum, the gate it is delivered to, the times, the pass code and the student's own place in it. Call this before join_drop. The result includes drop_point, the address to save with create_address so the Swiggy Food tools can deliver to the gate.",
    inputSchema: {
      type: 'object',
      properties: {
        campus_id: { type: 'string', description: 'Campus id. Defaults to the student campus.' },
        include_closed: { type: 'boolean', description: 'Also list drops that have already closed.' },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run({ campus_id, include_closed }, { engine }) {
      if (campus_id && campus_id !== CAMPUS.id) throw new ToolError(`Invalid campus_id: ${campus_id}`);
      const drop = dropView(engine);
      const drops = drop.status === 'closed' && !include_closed ? [] : [drop];
      const existing = dropPointAddress(engine);
      return {
        data: {
          campus: { id: CAMPUS.id, name: CAMPUS.name, city: CAMPUS.city },
          server_time: simIso(engine.t),
          drops,
          drop_point: {
            fullAddress: `${CAMPUS.gate.line}, ${CAMPUS.name}, ${CAMPUS.city} ${CAMPUS.postalCode}`,
            addressLine: CAMPUS.gate.line,
            addressLine2: CAMPUS.name,
            city: CAMPUS.city,
            postalCode: CAMPUS.postalCode,
            latitude: CAMPUS.gate.lat,
            longitude: CAMPUS.gate.lng,
            addressCategory: 'OTHER',
            addressTag: 'Streak Drop',
            existing_address_id: existing?.id ?? null,
          },
          you: {
            intent: intentView(engine.you.intent),
            pass: passView(engine),
            streak: { nights: engine.you.streakNights, campus_week: engine.you.campusWeek },
          },
        },
        text: drops.length
          ? `${drop.label}: ${drop.threshold.joined} of ${drop.threshold.orders} joined (${drop.status}). Delivered to ${CAMPUS.gate.label}.`
          : 'No drops to show.',
      };
    },
  },
  {
    name: 'join_drop',
    description:
      "Join, confirm or leave a Streak Drop. action 'join' (the default) records what the student wants, from one kitchen in the drop. It charges nothing and places no order. At cut-off the drop either unlocks or it does not. If it unlocks, build the cart with the Swiggy Food tools: update_food_cart to the drop point address, then fetch_food_coupons and apply_food_coupon with the pass code, then get_food_cart, then an explicit yes from the student, then place_food_order. action 'confirm' with order_id returns the gate pass (OTP) for that order. action 'leave' releases the spot. If the student ordered at the normal price instead, pass that order_id with 'leave'.",
    inputSchema: {
      type: 'object',
      required: ['drop_id'],
      properties: {
        drop_id: { type: 'string', minLength: 1, description: 'The drop_id from get_campus_drops.' },
        action: { type: 'string', enum: ['join', 'confirm', 'leave'], description: "Defaults to 'join'." },
        items: {
          type: 'array',
          description: "For 'join': the meal, as menu items from ONE kitchen in the drop.",
          items: {
            type: 'object',
            required: ['menu_item_id', 'quantity'],
            properties: {
              restaurant_id: { type: 'string' },
              menu_item_id: { type: 'string', minLength: 1 },
              quantity: { type: 'integer', minimum: 1, maximum: 5 },
            },
          },
        },
        hostel: { type: 'string', description: 'Hostel block for the hand-off count. Defaults to the saved one.' },
        order_id: str,
        reason: str,
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    run({ drop_id, action = 'join', items, hostel, order_id, reason }, { engine }) {
      if (drop_id !== DROP_ID) throw new ToolError(`Invalid drop_id: ${drop_id}. Call get_campus_drops for the current drop.`);
      const thr = () => {
        const s = engine.dropState();
        return { orders: s.threshold, joined: s.joined, remaining: s.remaining, unlocked: s.unlocked };
      };

      if (action === 'join') {
        if (!items?.length) throw new ToolError("Missing required parameter: items (for action 'join')");
        if (hostel && !CAMPUS.hostels.includes(hostel)) throw new ToolError(`Invalid hostel: must be one of ${CAMPUS.hostels.join(', ')}`);
        const found = items.map((it) => {
          const f = findItem(it.menu_item_id);
          if (!f) throw new ToolError(`Invalid menu_item_id: ${it.menu_item_id}`);
          if (it.restaurant_id && it.restaurant_id !== f.kitchen.id) throw new ToolError(`Invalid restaurant_id: ${it.menu_item_id} is sold by ${f.kitchen.id}`);
          return { f, qty: it.quantity };
        });
        const kid = found[0].f.kitchen.id;
        if (found.some((x) => x.f.kitchen.id !== kid)) throw new ToolError('Invalid items: a drop order comes from one kitchen');
        const merged = new Map();
        for (const { f, qty } of found) merged.set(f.item.id, { id: f.item.id, name: f.item.name, price: f.item.price, qty: (merged.get(f.item.id)?.qty ?? 0) + qty });
        const intent = engine.join({ kitchenId: kid, lines: [...merged.values()], hostel });
        return {
          data: {
            drop_id,
            action: 'joined',
            intent: intentView(intent),
            threshold: thr(),
            next_step: `Nothing is charged now. At ${clock(T.cutoff)} the drop unlocks or it does not. If it unlocks, confirm by ${clock(T.confirmBy)}.`,
          },
          text: `Joined ${kitchenById(kid).name}: ${[...merged.values()].map((l) => `${l.name} x${l.qty}`).join(', ')}. ${engine.dropState().joined} of ${DROP.threshold} joined.`,
        };
      }

      if (action === 'confirm') {
        if (!order_id) throw new ToolError("Missing required parameter: order_id (for action 'confirm')");
        const rec = findOrder(engine, order_id);
        if (rec.type !== 'drop') throw new ToolError(`Invalid order_id: ${order_id} was not placed with the drop pass`);
        if (engine.you.order?.id !== order_id) engine.attachOrder(rec);
        return {
          data: {
            drop_id,
            action: 'confirmed',
            pass: passView(engine),
            next_step: `Show the OTP to security at ${CAMPUS.gate.label} when the rider arrives, between ${clock(T.gateOpen)} and ${clock(T.closeout)}.`,
          },
          text: `Order ${order_id} is in the drop. Gate pass OTP ${engine.you.order.otp}.`,
        };
      }

      // leave
      const i = engine.you.intent;
      if (order_id) {
        const rec = findOrder(engine, order_id);
        if (rec.type !== 'normal') throw new ToolError(`Invalid order_id: ${order_id} is a drop order and cannot be swapped for normal delivery`);
        if (!i || i.status === 'ordered') throw new ToolError("There is no open drop spot to swap for order " + order_id);
        engine.switchedToNormal(order_id);
        return {
          data: { drop_id, action: 'left', status: 'normal_ordered', order_id, charged_for_drop: false, threshold: thr() },
          text: `Left the drop. Order ${order_id} is delivered normally.`,
        };
      }
      const left = engine.leave(reason ?? 'left');
      return {
        data: { drop_id, action: 'left', status: left.status, charged_for_drop: false, threshold: thr() },
        text: 'Left the drop. Nothing was charged.',
      };
    },
  },
];
