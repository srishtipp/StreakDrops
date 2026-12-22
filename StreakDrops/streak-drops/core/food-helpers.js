// Cart, pricing and order helpers behind the Swiggy Food stub.
import { DROP, CAMPUS } from './campus.js';
import { kitchenById, findItem } from './catalog.js';
import { FEES } from './pricing.js';
import { ToolError } from './errors.js';
import { clock, inr, round2 } from './format.js';

export const DROP_PASS = 'STREAKDROP2230';
export const CART_LIMIT = 1000;

export function addressById(engine, id) {
  const a = engine.food.addresses.find((x) => x.id === id);
  if (!a) throw new ToolError(`Invalid addressId: no saved address with id ${id}`);
  return a;
}

export const dropPointAddress = (engine) => engine.food.addresses.find((a) => a.addressTag === 'Streak Drop') ?? null;

export const etaRange = (k) => `${25 + Math.round(k.distanceKm * 5)}-${30 + Math.round(k.distanceKm * 5)}`;

/** Can the Streak Drop pass be used on this cart right now? (This is the rule Swiggy's side would own.) */
export function passStatus(engine, cart) {
  const i = engine.you.intent;
  if (!cart) return { ok: false, reason: 'The cart is empty' };
  const dp = dropPointAddress(engine);
  if (!dp || cart.addressId !== dp.id) return { ok: false, reason: `Deliver to ${CAMPUS.gate.label} to use the drop pass` };
  if (!engine.decision) return { ok: false, reason: `The go / no-go call is made at ${clock(DROP.times.cutoff)}` };
  if (!engine.decision.go) {
    return { ok: false, reason: `Tonight's drop did not unlock (${engine.decision.joined} of ${DROP.threshold} joined)` };
  }
  if (!i || i.status !== 'awaiting_confirm') return { ok: false, reason: 'There is no drop spot waiting for confirmation' };
  if (cart.restaurantId !== i.kitchenId) return { ok: false, reason: `The drop spot is for ${i.kitchenName}` };
  return { ok: true, reason: null };
}

export function cartTotals(cart) {
  const lines = cart.lines.map((l) => ({ ...l, item: findItem(l.menu_item_id).item }));
  const itemTotal = lines.reduce((a, l) => a + l.item.price * l.quantity, 0);
  const discount = cart.coupon === DROP_PASS ? round2(FEES.deliveryFee + FEES.platformFee - FEES.dropFee) : 0;
  const toPay = round2(itemTotal + FEES.deliveryFee + FEES.platformFee - discount);
  return { lines, itemTotal, delivery: FEES.deliveryFee, platform: FEES.platformFee, discount, toPay };
}

export const emptyCartView = () => ({
  cart_id: null,
  result: 'empty',
  restaurant: null,
  items: [],
  item_count: 0,
  pricing: { item_total: 0, delivery_charge: 0, delivery_charge_strikeoff: null, taxes_and_charges: 0, to_pay: 0 },
  offers: { coupon_applied: '', coupon_discount: 0, free_delivery_applied: false },
  modifier_issue: null,
});

/** Shape of data returned by update_food_cart and get_food_cart. */
export function cartView(engine, cart) {
  if (!cart) return emptyCartView();
  if (cart.coupon && !passStatus(engine, cart).ok) cart.coupon = null; // pass lapsed since it was applied
  const t = cartTotals(cart);
  const k = kitchenById(cart.restaurantId);
  const view = {
    cart_id: cart.id,
    result: 'success',
    restaurant: { id: k.id, name: k.name, area: k.area, deliverySubtitle: `${etaRange(k)} mins` },
    items: t.lines.map((l) => ({
      menu_item_id: l.menu_item_id,
      name: l.item.name,
      imageUrl: null,
      quantity: l.quantity,
      is_veg: l.item.veg,
      subtotal: l.item.price * l.quantity,
      total: l.item.price * l.quantity,
      final_price: l.item.price * l.quantity,
      in_stock: true,
      variants: [],
      addons: [],
      valid_addons: [],
    })),
    item_count: t.lines.reduce((a, l) => a + l.quantity, 0),
    pricing: {
      item_total: t.itemTotal,
      delivery_charge: t.delivery,
      delivery_charge_strikeoff: null,
      taxes_and_charges: t.platform,
      to_pay: t.toPay,
    },
    offers: { coupon_applied: cart.coupon ?? '', coupon_discount: t.discount, free_delivery_applied: false },
    modifier_issue: null,
  };
  // Extension fields of this stub (not part of Swiggy's schema): what the pass changed on the bill.
  if (cart.coupon) {
    view.x_streak_drops = {
      pass: DROP_PASS,
      drop_fee: FEES.dropFee,
      delivery_fee_waived: FEES.deliveryFee,
      platform_fee_waived: FEES.platformFee,
      you_save: t.discount,
    };
  }
  return view;
}

/** Turns a cart into a placed order record. A UPI order reserves its id earlier, so it can be passed in. */
export function placeNow(engine, cart, payment, reservedId) {
  if (cart.coupon && !passStatus(engine, cart).ok) cart.coupon = null;
  const t = cartTotals(cart);
  const k = kitchenById(cart.restaurantId);
  const orderId = reservedId ?? `ord_${engine.food.seq++}`;
  const rec = {
    orderId,
    restaurantId: k.id,
    restaurantName: k.name,
    restaurantAreaName: k.area,
    orderTotal: inr(t.toPay),
    orderStatus: 'Order placed',
    orderDeliveryStatus: 'PLACED',
    orderType: 'DELIVERY',
    orderedItems: t.lines.map((l) => `${l.item.name} x${l.quantity}`).join(', '),
    orderedTime: clock(engine.t),
    isActiveOrder: true,
    actions: [],
    // internal fields
    type: cart.coupon === DROP_PASS ? 'drop' : 'normal',
    placedAt: engine.t,
    total: t.toPay,
    itemTotal: t.itemTotal,
    discount: t.discount,
    payment,
    addressId: cart.addressId,
    couponApplied: cart.coupon,
    lines: t.lines.map((l) => ({ id: l.menu_item_id, name: l.item.name, price: l.item.price, qty: l.quantity })),
  };
  engine.food.orders.unshift(rec);
  engine.food.cart = null;
  return rec;
}

/** Order as the Swiggy tools show it: live status from the simulation, internals stripped. */
export function publicOrder(engine, rec) {
  if (!rec.placedAt) {
    const { _n, ...rest } = rec;
    return rest;
  }
  const st = engine.orderStage(rec);
  return {
    orderId: rec.orderId,
    restaurantId: rec.restaurantId,
    restaurantName: rec.restaurantName,
    restaurantAreaName: rec.restaurantAreaName,
    orderTotal: rec.orderTotal,
    orderStatus: st.status,
    orderDeliveryStatus: st.delivered ? 'DELIVERED' : 'IN_PROGRESS',
    orderType: rec.orderType,
    orderedItems: rec.orderedItems,
    orderedTime: rec.orderedTime,
    isActiveOrder: !st.delivered,
    actions: st.delivered ? [{ type: 'REORDER', priority: 1, title: 'Reorder', isEnabled: true }] : [],
  };
}

export const findOrder = (engine, orderId) => {
  const rec = engine.food.orders.find((o) => o.orderId === orderId);
  if (!rec) throw new ToolError(`Invalid orderId: no order with id ${orderId}`);
  return rec;
};
