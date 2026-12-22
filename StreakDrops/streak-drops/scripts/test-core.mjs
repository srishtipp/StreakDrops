// Core tests: maths tie to the Excel workbook, the drop engine behaves, and the tools follow the documented flow.
// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Engine, DROP_ID, DROP, CAMPUS, STUDENT, DROP_PASS, foodTools, dropsTools, runTool, toolList, approveUpi,
  standardContribution, dropContribution, breakEven, breakEvenFor, mealPrice, feeSaving, riderPayPerHour, dropEconomics, netPerDropOrder, FEES,
} from '../core/index.js';

const tools = [...foodTools, ...dropsTools];
const call = (e, name, args) => runTool(tools, name, args, { engine: e });
const ok = async (e, name, args) => {
  const r = await call(e, name, args);
  assert.ok(!r.isError, `${name} failed: ${r.content[0].text}`);
  assert.equal(r.structuredContent.success, true);
  return r.structuredContent.data;
};
const bad = async (e, name, args, pattern) => {
  const r = await call(e, name, args);
  assert.equal(r.isError, true, `${name} should fail`);
  assert.equal(r.structuredContent.success, false);
  assert.match(r.structuredContent.error.message, pattern);
  return r.structuredContent.error.message;
};
const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} is not within ${eps} of ${b}`);

const M = (h, m = 0) => h * 60 + m;

// ------------------------------------------------------------------ maths tie to the workbook
test('pricing matches the Excel workbook', () => {
  near(standardContribution(), 21.6697, 1e-3);
  near(dropContribution(), 14.0714, 1e-3);
  near(breakEven(dropContribution(), standardContribution()), 0.3506, 5e-4);
  near(breakEvenFor(100, 8), 0.351, 1e-3);
  near(breakEvenFor(80, 6), 0.389, 1e-3);
  assert.equal(feeSaving(), 38.58);
  assert.deepEqual(
    [mealPrice(120).standard, mealPrice(120).drop, mealPrice(120).saving],
    [167.58, 129, 38.58],
  );
  near(riderPayPerHour(), 133.33, 0.01);
  const e = dropEconomics({ orders: 8, trips: 1 });
  near(e.deliverySaved / 8, 37.5, 1e-9);
  near(netPerDropOrder(0.5, dropContribution(), standardContribution()), 14.0714 - 0.5 * 21.6697, 1e-3);
});

// ------------------------------------------------------------------ engine and scenarios
test('fills scenario: counts, unlock time, kitchens and trips', () => {
  const e = new Engine({ scenario: 'fills' });
  assert.equal(e.t, M(19, 48));
  assert.equal(e.simJoined(), 22, 'the deck shows 23 of 30 once the student joins');
  e.clockCmd({ jumpTo: M(20, 34) });
  assert.ok(e.joinedNow() < DROP.threshold, 'not unlocked at 8:34 pm');
  e.clockCmd({ jumpTo: M(20, 45) });
  assert.ok(e.joinedNow() >= DROP.threshold, 'unlocked by 8:45 pm even without the student');
  // With the student in (23 of 30 at 7:48 pm), the counter reaches 30 at about 8:36 pm
  const withYou = new Engine({ scenario: 'fills' });
  withYou.join({ kitchenId: 'rest_rajma', lines: [{ id: 'mi_rajma_bowl', name: 'Rajma rice bowl', price: 120, qty: 1 }] });
  assert.equal(withYou.joinedNow(), 23);
  withYou.clockCmd({ jumpTo: M(20, 34) });
  assert.ok(withYou.joinedNow() < DROP.threshold, 'still short at 8:34 pm');
  withYou.clockCmd({ jumpTo: M(20, 38) });
  assert.ok(withYou.joinedNow() >= DROP.threshold, 'unlocked by 8:38 pm');
  e.clockCmd({ jumpTo: M(21, 0) });
  for (const k of e.dropState().kitchens) {
    assert.equal(k.state, 'locked', `${k.name} should be locked`);
    assert.ok(k.units >= DROP.minUnitsPerKitchen, `${k.name} has ${k.units}`);
  }
  e.clockCmd({ jumpTo: M(22, 0) });
  assert.equal(e.decision.go, true);
  const sizes = e.plan.riders.map((r) => r.meals);
  assert.ok(sizes.every((n) => n >= 8 && n <= 10), `trip sizes ${sizes}`);
  assert.ok(e.plan.riders.length >= 3 && e.plan.riders.length <= 4);
});

test('short scenario: no go, roll corner removed', () => {
  const e = new Engine({ scenario: 'short' });
  e.clockCmd({ jumpTo: M(21, 0) });
  const roll = e.dropState().kitchens.find((k) => k.id === 'rest_roll');
  assert.equal(roll.state, 'removed');
  e.clockCmd({ jumpTo: M(21, 30) });
  assert.equal(e.decision.go, false);
  assert.ok(e.decision.short > 0);
  assert.equal(e.dropStatus(), 'no_go');
});

test('the engine is deterministic', () => {
  const a = new Engine({ scenario: 'fills' });
  const b = new Engine({ scenario: 'fills' });
  a.clockCmd({ jumpTo: M(22, 50) });
  b.clockCmd({ jumpTo: M(22, 50) });
  assert.equal(JSON.stringify(a.snapshot()), JSON.stringify(b.snapshot()));
});

// ------------------------------------------------------------------ tools: list and errors
test('tool lists: 20 Swiggy Food tools with documented names, plus 2 drop tools', () => {
  const names = foodTools.map((t) => t.name);
  assert.equal(names.length, 20);
  assert.deepEqual(names, [
    'apply_food_coupon', 'check_payment_status', 'confirm_order', 'create_address', 'delete_address', 'fetch_food_coupons',
    'flush_food_cart', 'get_addresses', 'get_food_cart', 'get_food_delivery_status', 'get_food_order_details', 'get_food_orders',
    'get_payment_options', 'get_restaurant_menu', 'place_food_order', 'report_error', 'search_menu', 'search_restaurants',
    'track_food_order', 'update_food_cart',
  ]);
  assert.deepEqual(dropsTools.map((t) => t.name), ['get_campus_drops', 'join_drop']);
  for (const t of toolList(tools)) {
    assert.ok(t.description.length > 20, t.name);
    assert.equal(t.inputSchema.type, 'object');
  }
});

test('bad input gets Swiggy-style errors', async () => {
  const e = new Engine();
  await bad(e, 'search_restaurants', {}, /^Missing required parameter: query/);
  await bad(e, 'search_restaurants', { query: '  ' }, /^Invalid query/);
  await bad(e, 'get_restaurant_menu', { restaurantId: 'rest_rajma', addressId: 'addr_hostel_b', pageSize: 20 }, /^Invalid pageSize/);
  await bad(e, 'get_restaurant_menu', { restaurantId: 'nope', addressId: 'addr_hostel_b' }, /^Invalid restaurantId/);
  await bad(e, 'get_food_cart', { addressId: 'addr_missing' }, /^Invalid addressId/);
  await bad(e, 'place_food_order', { addressId: 'addr_hostel_b' }, /cart is empty/);
  await bad(e, 'join_drop', { drop_id: 'drop_x' }, /^Invalid drop_id/);
  await bad(e, 'no_such_tool', {}, /^Unknown tool/);
});

// ------------------------------------------------------------------ tools: discovery and cart
test('discovery and cart rules', async () => {
  const e = new Engine();
  const a = await ok(e, 'get_addresses', {});
  assert.equal(a.resolution.defaultAddressId, STUDENT.addressId);
  const s = await ok(e, 'search_restaurants', { query: 'rajma', addressId: STUDENT.addressId });
  assert.equal(s.restaurants[0].id, 'rest_rajma');
  assert.equal(s.restaurants[0].availabilityStatus, 'OPEN');
  const sweets = (await ok(e, 'search_restaurants', { query: 'sweets', addressId: STUDENT.addressId })).restaurants[0];
  assert.equal(sweets.availabilityStatus, 'CLOSED');
  const menu = await ok(e, 'get_restaurant_menu', { restaurantId: 'rest_rajma', addressId: STUDENT.addressId, pageSize: 8 });
  assert.ok(menu.categories.flatMap((c) => c.items).some((i) => i.id === 'mi_rajma_bowl' && i.price === 120));

  let cart = await ok(e, 'update_food_cart', { restaurantId: 'rest_rajma', addressId: STUDENT.addressId, cartItems: [{ menu_item_id: 'mi_rajma_bowl', quantity: 1 }] });
  assert.equal(cart.pricing.to_pay, 167.58);
  // a different restaurant replaces the cart
  cart = await ok(e, 'update_food_cart', { restaurantId: 'rest_tiffin', addressId: STUDENT.addressId, cartItems: [{ menu_item_id: 'mi_dosa', quantity: 2 }] });
  assert.equal(cart.restaurant.id, 'rest_tiffin');
  assert.equal(cart.item_count, 2);
  await bad(e, 'update_food_cart', { restaurantId: 'rest_tiffin', cartItems: [{ menu_item_id: 'mi_rajma_bowl', quantity: 1 }] }, /^Invalid menu_item_id/);
  // over the 1,000 rupee cart limit
  await bad(e, 'update_food_cart', { restaurantId: 'rest_roll', addressId: STUDENT.addressId, cartItems: [{ menu_item_id: 'mi_double_roll', quantity: 6 }] }, /1,000 limit/);
  await ok(e, 'flush_food_cart', {});
  assert.equal((await ok(e, 'get_food_cart', { addressId: STUDENT.addressId })).item_count, 0);
});

// ------------------------------------------------------------------ the whole evening, through the tools
test('happy path: join, cut-off, agent orders with UPI, gate hand-off', async () => {
  const e = new Engine({ scenario: 'fills' });

  // Bootstrap, as the Drop Agent does
  const addr = await ok(e, 'get_addresses', {});
  const orders = await ok(e, 'get_food_orders', { addressId: addr.resolution.defaultAddressId });
  const rajma = orders.orders.filter((o) => o.restaurantId === 'rest_rajma').length;
  assert.equal(rajma, 3, 'usual dinner: rajma rice bowl three nights out of five');
  let drops = await ok(e, 'get_campus_drops', {});
  assert.equal(drops.drops[0].drop_id, DROP_ID);
  assert.equal(drops.drops[0].threshold.joined, 22);

  const joined = await ok(e, 'join_drop', { drop_id: DROP_ID, items: [{ menu_item_id: 'mi_rajma_bowl', quantity: 1 }] });
  assert.equal(joined.threshold.joined, 23, '23 of 30, as in the deck');
  assert.equal(joined.intent.quote.drop_price, 129);
  assert.equal(joined.intent.quote.standard_price, 167.58);

  // The pass is not usable before the cut-off
  const early = await ok(e, 'fetch_food_coupons', { restaurantId: 'rest_rajma', addressId: addr.resolution.defaultAddressId });
  assert.equal(early.coupon_sections[0].coupons[0].applicable, false);

  e.clockCmd({ jumpTo: M(21, 30) });
  assert.equal(e.pausedFor, 'cutoff', 'the clock stops where the student has a decision to make');
  assert.equal(e.you.intent.status, 'awaiting_confirm');
  assert.ok(e.decision.go);

  // Agent: save the gate as an address, build the cart, apply the pass
  drops = await ok(e, 'get_campus_drops', {});
  const dp = drops.drop_point;
  assert.equal(dp.existing_address_id, null);
  const created = await ok(e, 'create_address', { ...dp, userName: STUDENT.name, userPhone: STUDENT.phone });
  const gate = created.addressId;
  const cart = await ok(e, 'update_food_cart', { restaurantId: 'rest_rajma', addressId: gate, cartItems: [{ menu_item_id: 'mi_rajma_bowl', quantity: 1 }] });
  assert.equal(cart.pricing.to_pay, 167.58);
  const coupons = await ok(e, 'fetch_food_coupons', { restaurantId: 'rest_rajma', addressId: gate });
  const pass = coupons.coupon_sections.flatMap((s) => s.coupons).find((c) => c.id === DROP_PASS);
  assert.equal(pass.applicable, true);
  const applied = await ok(e, 'apply_food_coupon', { couponCode: DROP_PASS, addressId: gate });
  assert.equal(applied.pricing.coupon_discount, 38.58);
  assert.equal(applied.pricing.to_pay, 129);
  const bill = await ok(e, 'get_food_cart', { addressId: gate });
  assert.equal(bill.pricing.to_pay, 129);
  assert.equal(bill.x_streak_drops.you_save, 38.58);
  const pay = await ok(e, 'get_payment_options', { addressId: gate });
  assert.deepEqual(pay.allMethods, ['UPI']);
  assert.equal(pay.cod.available, false);
  await bad(e, 'place_food_order', { addressId: gate, paymentMethod: 'Cash' }, /prepaid/);

  // Explicit yes, then UPI
  const placed = await ok(e, 'place_food_order', { addressId: gate, paymentMethod: 'UPI' });
  assert.equal(placed.status, 'PENDING_PAYMENT');
  assert.equal(placed.amount, 129);
  assert.equal((await ok(e, 'check_payment_status', { paasId: placed.paasId })).status, 'PENDING');
  assert.equal((await ok(e, 'confirm_order', { orderId: placed.orderId, addressId: gate, lat: 20, lng: 78 })).result, 'pending');
  approveUpi(e, placed.paasId);
  const paid = await ok(e, 'check_payment_status', { paasId: placed.paasId });
  assert.equal(paid.isTerminalSuccess, true);
  assert.equal((await ok(e, 'confirm_order', { orderId: placed.orderId, addressId: gate, lat: 20, lng: 78 })).result, 'success');
  assert.equal(e.you.intent.status, 'ordered');
  assert.equal(e.pausedFor, null, 'the clock is free to run again');

  const pass2 = await ok(e, 'join_drop', { drop_id: DROP_ID, action: 'confirm', order_id: placed.orderId });
  assert.match(pass2.pass.otp, /^\d{4}$/);
  const detail = (await ok(e, 'get_food_order_details', { orderId: placed.orderId })).order;
  assert.equal(detail.order_total, 129);
  assert.equal(detail.coupon_applied, DROP_PASS);

  // Evening plays out
  e.clockCmd({ jumpTo: M(22, 5) });
  assert.equal((await ok(e, 'track_food_order', { orderId: placed.orderId })).orders[0].orderStatus, 'Being prepared');
  e.clockCmd({ jumpTo: M(22, 30) });
  assert.equal(e.pausedFor, 'gate');
  const rider = e.plan.riders.find((r) => r.id === e.you.order.riderId);
  assert.ok(rider, 'the order is on a rider');
  e.clockCmd({ jumpTo: Math.max(M(22, 30), rider.arriveAt) });
  assert.throws(() => e.collect('0000'), /OTP does not match/);
  const streakBefore = e.you.streakNights;
  e.collect(pass2.pass.otp);
  assert.equal(e.you.streakNights, streakBefore + 1);
  const delivered = await ok(e, 'get_food_orders', { addressId: gate, orderCount: 1 });
  assert.equal(delivered.orders[0].orderStatus, 'Delivered');
  e.clockCmd({ jumpTo: M(22, 50) });
  assert.ok(e.kpi().economics.dropContribution < e.kpi().economics.standardContribution);
});

// ------------------------------------------------------------------ the fail-safe
test('fail-safe: drop misses the threshold, pass refused, student can order normally or leave', async () => {
  for (const choice of ['normal', 'leave']) {
    const e = new Engine({ scenario: 'short' });
    await ok(e, 'join_drop', { drop_id: DROP_ID, items: [{ menu_item_id: 'mi_rajma_bowl', quantity: 1 }] });
    e.clockCmd({ jumpTo: M(21, 30) });
    assert.equal(e.decision.go, false);
    assert.equal(e.you.intent.status, 'fallback');
    assert.equal(e.pausedFor, 'cutoff');

    const created = await ok(e, 'create_address', {
      fullAddress: 'Gate 2', addressLine: 'Gate 2', addressLine2: 'Demo Campus', city: 'Demo City', postalCode: '100000',
      addressCategory: 'OTHER', addressTag: 'Streak Drop', userName: 'Aarav', userPhone: '9000000010',
    });
    await ok(e, 'update_food_cart', { restaurantId: 'rest_rajma', addressId: created.addressId, cartItems: [{ menu_item_id: 'mi_rajma_bowl', quantity: 1 }] });
    const coupons = await ok(e, 'fetch_food_coupons', { restaurantId: 'rest_rajma', addressId: created.addressId });
    const pass = coupons.coupon_sections.flatMap((s) => s.coupons).find((c) => c.id === DROP_PASS);
    assert.equal(pass.applicable, false);
    assert.match(pass.description, /did not unlock/);
    await bad(e, 'apply_food_coupon', { couponCode: DROP_PASS, addressId: created.addressId }, /did not unlock/);

    if (choice === 'normal') {
      const hostel = STUDENT.addressId;
      await ok(e, 'update_food_cart', { restaurantId: 'rest_rajma', addressId: hostel, cartItems: [{ menu_item_id: 'mi_rajma_bowl', quantity: 1 }] });
      const bill = await ok(e, 'get_food_cart', { addressId: hostel });
      assert.equal(bill.pricing.to_pay, 167.58);
      const opts = await ok(e, 'get_payment_options', { addressId: hostel });
      assert.equal(opts.cod.available, true);
      const placed = await ok(e, 'place_food_order', { addressId: hostel, paymentMethod: 'Cash' });
      assert.equal(placed.status, 'PLACED');
      const left = await ok(e, 'join_drop', { drop_id: DROP_ID, action: 'leave', order_id: placed.orderId });
      assert.equal(left.status, 'normal_ordered');
      assert.equal(e.pausedFor, null);
      e.clockCmd({ jumpTo: e.t + 40 });
      assert.equal((await ok(e, 'track_food_order', { orderId: placed.orderId })).orders[0].orderStatus, 'Delivered');
      assert.equal((await ok(e, 'track_food_order', {})).orders.length, 0, 'delivered, so no longer active');
    } else {
      const left = await ok(e, 'join_drop', { drop_id: DROP_ID, action: 'leave' });
      assert.equal(left.status, 'left');
      assert.equal(left.charged_for_drop, false);
    }
  }
});

test('joining rules', async () => {
  const e = new Engine({ scenario: 'fills' });
  await bad(e, 'join_drop', { drop_id: DROP_ID, items: [] }, /Missing required parameter: items/);
  await bad(e, 'join_drop', { drop_id: DROP_ID, items: [{ menu_item_id: 'mi_nb_burger', quantity: 1 }] }, /not part of tonight's drop/);
  await bad(e, 'join_drop', { drop_id: DROP_ID, items: [{ menu_item_id: 'mi_rajma_bowl', quantity: 1 }, { menu_item_id: 'mi_dosa', quantity: 1 }] }, /one kitchen/);
  await bad(e, 'join_drop', { drop_id: DROP_ID, items: [{ menu_item_id: 'mi_rajma_bowl', quantity: 9 }] }, /^Invalid items\[0\]\.quantity/);
  await bad(e, 'join_drop', { drop_id: DROP_ID, action: 'leave' }, /have not joined/);
  e.clockCmd({ jumpTo: M(21, 31) });
  await bad(e, 'join_drop', { drop_id: DROP_ID, items: [{ menu_item_id: 'mi_rajma_bowl', quantity: 1 }] }, /closed for joins/);
});

test('a student whose kitchen is removed must swap before cut-off', async () => {
  const e = new Engine({ scenario: 'short' });
  await ok(e, 'join_drop', { drop_id: DROP_ID, items: [{ menu_item_id: 'mi_egg_roll', quantity: 1 }] });
  e.clockCmd({ jumpTo: M(21, 0) });
  assert.equal(e.you.intent.status, 'needs_swap');
  assert.equal(e.pausedFor, 'swap');
  await bad(e, 'join_drop', { drop_id: DROP_ID, items: [{ menu_item_id: 'mi_egg_roll', quantity: 1 }] }, /removed from tonight's menu/);
  await ok(e, 'join_drop', { drop_id: DROP_ID, items: [{ menu_item_id: 'mi_idli', quantity: 1 }] });
  assert.equal(e.you.intent.status, 'joined');
});

test('constants are the deck constants', () => {
  assert.equal(DROP.threshold, 30);
  assert.equal(DROP.minUnitsPerKitchen, 8);
  assert.equal(FEES.dropFee, 9);
  assert.equal(CAMPUS.residents, 800);
});
