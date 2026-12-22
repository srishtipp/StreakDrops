// Swiggy Food stub, part 2: payment, placing, orders and tracking.
// Names and parameters follow the Swiggy MCP Builders reference. Payloads are simplified.
import { ToolError } from './errors.js';
import { CAMPUS } from './campus.js';
import { FEES } from './pricing.js';
import { inr, simEpoch, clock } from './format.js';
import { addressById, cartTotals, cartView, placeNow, publicOrder, findOrder, passStatus } from './food-helpers.js';

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const str = { type: 'string' };
const num = { type: 'number' };

const paymentFor = (engine, { paasId, orderId }) => {
  const all = Object.values(engine.food.payments);
  return (paasId && engine.food.payments[paasId]) || (orderId && all.find((p) => p.orderId === orderId)) || null;
};

/** Stand-in for the UPI app: the student approves (or declines) the pending payment. */
export function approveUpi(engine, paasId, approve = true) {
  const p = engine.food.payments[paasId];
  if (!p) throw new ToolError(`Invalid paasId: no payment with id ${paasId}`);
  if (p.status !== 'PENDING') return p;
  p.status = approve ? 'SUCCESS' : 'FAILED';
  engine.addLog(approve ? `UPI payment of ${inr(p.amount)} approved` : 'UPI payment declined', approve ? 'ok' : 'warn');
  return p;
}

/** Finishes a paid order: records it, and if it carries the drop pass, hands it to the drop. */
function finishOrder(engine, p) {
  const rec = placeNow(engine, p.cart, p.method, p.orderId);
  if (p.note) rec.note = p.note;
  p.confirmed = true;
  if (rec.type === 'drop') engine.attachOrder(rec); // Swiggy's side sees the pass on the order, so the drop is told here
  return rec;
}

export const foodToolsB = [
  {
    name: 'get_payment_options',
    description: 'Show how the current cart can be paid. Use the id of a method as paymentMethod in place_food_order.',
    inputSchema: { type: 'object', properties: { addressId: str } },
    annotations: readOnly,
    run({ addressId }, { engine }) {
      if (addressId) addressById(engine, addressId);
      const cart = engine.food.cart;
      const t = cart ? cartTotals(cart) : null;
      const prepaid = !!cart?.coupon;
      return {
        data: {
          paymentAmount: t ? t.toPay : 0,
          cod: { available: !prepaid, id: 'Cash', displayName: 'Pay on delivery', ...(prepaid ? { reason: 'Drop orders are prepaid, riders carry no cash' } : {}) },
          swiggyMoney: { available: false, id: 'SwiggyPay', displayName: 'Swiggy Money', balance: 0 },
          reservePay: { available: false },
          platforms: {
            mobile: { groupName: 'UPI', methods: [{ id: 'UPI', displayName: 'Pay with any UPI app', enabled: true }] },
            desktop: { groupName: 'UPI', methods: [{ id: 'UPI', displayName: 'UPI QR code', enabled: true }] },
          },
          agenticPaymentEligible: true,
          allMethods: prepaid ? ['UPI'] : ['UPI', 'Cash'],
          placeOrderToolName: 'place_food_order',
        },
        text: prepaid ? `Pay ${inr(t.toPay)} by UPI (drop orders are prepaid).` : `Pay ${inr(t?.toPay ?? 0)} by UPI or on delivery.`,
      };
    },
  },
  {
    name: 'place_food_order',
    description:
      "Place the order for the current cart. Call it only after get_food_cart and an explicit yes from the user for the items and the total. It is not idempotent: if a call times out, check get_food_orders before trying again. paymentMethod is 'Cash' (pay on delivery, placed at once), 'UPI' (returns PENDING_PAYMENT: then poll check_payment_status and call confirm_order) or 'SwiggyPay'. Defaults to 'Cash'.",
    inputSchema: {
      type: 'object',
      required: ['addressId'],
      properties: {
        addressId: { type: 'string', minLength: 1 },
        paymentMethod: { type: 'string', enum: ['Cash', 'UPI', 'SwiggyPay'] },
        intentApp: str,
        generateUPIQR: { type: 'boolean' },
        noteToRestaurant: str,
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    run({ addressId, paymentMethod = 'Cash', intentApp, generateUPIQR, noteToRestaurant }, { engine }) {
      addressById(engine, addressId);
      const food = engine.food;
      const cart = food.cart;
      if (!cart) throw new ToolError('The cart is empty, so there is nothing to place. If an earlier call timed out, check get_food_orders before ordering again.');
      if (cart.addressId && cart.addressId !== addressId) throw new ToolError('Invalid addressId: the cart was built for a different address');
      cart.addressId = addressId;
      if (cart.coupon) {
        const ps = passStatus(engine, cart);
        if (!ps.ok) {
          cart.coupon = null;
          throw new ToolError(`The Streak Drop pass no longer applies (${ps.reason}). The total is now ${inr(cartTotals(cart).toPay)}. Call get_food_cart and ask the user again.`);
        }
      }
      const t = cartTotals(cart);
      if (t.itemTotal > 1000) throw new ToolError('Cart value is above the ₹1,000 limit');
      if (paymentMethod === 'SwiggyPay') throw new ToolError('Invalid paymentMethod: SwiggyPay is not available (no Swiggy Money balance)');
      if (paymentMethod === 'Cash' && cart.coupon) throw new ToolError('Invalid paymentMethod: Streak Drop orders are prepaid. Use UPI.');

      if (paymentMethod === 'Cash') {
        const rec = placeNow(engine, cart, 'Cash');
        if (noteToRestaurant) rec.note = noteToRestaurant;
        return {
          data: { orderId: rec.orderId, status: 'PLACED', normalizedStatus: 'success', paymentMethod: 'Cash', amount: rec.total, message: 'Order placed. Pay on delivery.' },
          text: `Order ${rec.orderId} placed for ${inr(rec.total)}. Pay on delivery.`,
        };
      }

      // UPI: reserve an order id, wait for the student to approve in their UPI app.
      const orderId = `ord_${food.seq++}`;
      const paasId = `paas_${food.seq++}`;
      food.payments[paasId] = {
        paasId,
        orderId,
        method: 'UPI',
        amount: t.toPay,
        status: 'PENDING',
        confirmed: false,
        createdAt: engine.t,
        note: noteToRestaurant,
        cart: JSON.parse(JSON.stringify(cart)),
      };
      const pa = `pa=swiggy.demo@upi&pn=Swiggy&am=${t.toPay.toFixed(2)}&cu=INR&tn=${orderId}`;
      return {
        data: {
          orderId,
          paasId,
          status: 'PENDING_PAYMENT',
          normalizedStatus: 'pending',
          paymentMethod: 'UPI',
          amount: t.toPay,
          upi: { intentApp: intentApp ?? null, deeplink: `upi://pay?${pa}`, ...(generateUPIQR ? { qrPayload: `upi://pay?${pa}` } : {}) },
          message: `Approve ${inr(t.toPay)} in your UPI app, then call check_payment_status with this paasId.`,
        },
        text: `Waiting for the UPI payment of ${inr(t.toPay)} (paasId ${paasId}). Poll check_payment_status, then call confirm_order.`,
      };
    },
  },
  {
    name: 'check_payment_status',
    description: 'Check a UPI payment started by place_food_order. When isTerminalSuccess is true, call confirm_order to finish the order. Poll every few seconds.',
    inputSchema: {
      type: 'object',
      required: ['paasId'],
      properties: { paasId: { type: 'string', minLength: 1 }, orderId: str, addressId: str, cartId: str, lat: num, lng: num },
    },
    annotations: readOnly,
    run({ paasId, orderId }, { engine }) {
      const p = paymentFor(engine, { paasId, orderId });
      if (!p) throw new ToolError(`Invalid paasId: no payment with id ${paasId}`);
      const terminal = p.status !== 'PENDING';
      return {
        data: {
          paasId: p.paasId,
          status: p.status,
          terminal,
          isTerminalSuccess: p.status === 'SUCCESS',
          isTerminalFailure: p.status === 'FAILED' || p.status === 'REFUNDED',
          confirmed: p.confirmed,
          orderStatus: p.confirmed ? 'PLACED' : p.status === 'SUCCESS' ? 'AWAITING_CONFIRMATION' : 'PAYMENT_PENDING',
          cartTotal: p.amount,
          orderId: p.orderId,
        },
        text: p.status === 'SUCCESS' && !p.confirmed ? 'Payment received. Call confirm_order to finish placing the order.' : `Payment status: ${p.status}`,
      };
    },
  },
  {
    name: 'confirm_order',
    description: 'Finish an order after its UPI payment succeeded. Returns result success, failed or pending.',
    inputSchema: {
      type: 'object',
      required: ['orderId', 'addressId', 'lat', 'lng'],
      properties: { orderId: { type: 'string', minLength: 1 }, addressId: { type: 'string', minLength: 1 }, lat: num, lng: num, cartId: str },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run({ orderId, addressId }, { engine }) {
      addressById(engine, addressId);
      const p = paymentFor(engine, { orderId });
      if (!p) {
        findOrder(engine, orderId);
        return { data: { orderId, result: 'success' }, text: `Order ${orderId} is already confirmed.` };
      }
      if (p.confirmed) return { data: { orderId, result: 'success' }, text: `Order ${orderId} is already confirmed.` };
      if (p.status === 'PENDING') return { data: { orderId, result: 'pending' }, text: 'The payment is still pending.' };
      if (p.status !== 'SUCCESS') return { data: { orderId, result: 'failed' }, text: `The payment ${p.status.toLowerCase()}, so the order was not placed.` };
      if (p.cart.coupon && !passStatus(engine, p.cart).ok) {
        p.status = 'REFUNDED';
        engine.addLog(`Drop spot lapsed before payment cleared: ${inr(p.amount)} refunded`, 'warn');
        return { data: { orderId, result: 'failed', refund: { amount: p.amount, status: 'INITIATED' } }, text: `The drop closed before the payment cleared. ${inr(p.amount)} will be refunded.` };
      }
      const rec = finishOrder(engine, p);
      return { data: { orderId, result: 'success' }, text: `Order ${rec.orderId} confirmed for ${inr(rec.total)}.` };
    },
  },
  {
    name: 'get_food_orders',
    description: 'List recent food orders, newest first. Use activeOnly to see just the orders still on their way.',
    inputSchema: {
      type: 'object',
      required: ['addressId'],
      properties: { addressId: { type: 'string', minLength: 1 }, activeOnly: { type: 'boolean' }, orderCount: { type: 'integer', minimum: 1, maximum: 15 } },
    },
    annotations: readOnly,
    run({ addressId, activeOnly = false, orderCount = 5 }, { engine }) {
      addressById(engine, addressId);
      let orders = engine.food.orders.map((o) => publicOrder(engine, o));
      if (activeOnly) orders = orders.filter((o) => o.isActiveOrder);
      orders = orders.slice(0, orderCount);
      return { data: { orders }, text: orders.length ? orders.map((o) => `${o.orderId}: ${o.restaurantName}, ${o.orderedItems}, ${o.orderTotal}, ${o.orderStatus}`).join('\n') : 'No orders found.' };
    },
  },
  {
    name: 'get_food_order_details',
    description: 'Full bill and status of one order.',
    inputSchema: { type: 'object', required: ['orderId'], properties: { orderId: { type: 'string', minLength: 1 } } },
    annotations: readOnly,
    run({ orderId }, { engine }) {
      const rec = findOrder(engine, orderId);
      const pub = publicOrder(engine, rec);
      let items;
      let itemTotal;
      let discount = 0;
      let delivery = 0;
      let platform = 0;
      let total;
      if (rec.lines) {
        items = rec.lines.map((l) => ({ name: l.name, quantity: l.qty, price: l.price * l.qty, menu_item_id: l.id }));
        itemTotal = rec.itemTotal;
        discount = rec.discount;
        delivery = FEES.deliveryFee;
        platform = FEES.platformFee;
        total = rec.total;
      } else {
        total = Number(String(rec.orderTotal).replace(/[^\d.]/g, ''));
        items = rec.orderedItems.split(', ').map((s) => {
          const m = s.match(/^(.*) x(\d+)$/);
          return { name: m ? m[1] : s, quantity: m ? Number(m[2]) : 1, price: 0 };
        });
        delivery = FEES.deliveryFee;
        platform = FEES.platformFee;
        itemTotal = Math.round((total - delivery - platform) * 100) / 100;
        if (items.length === 1) items[0].price = itemTotal;
      }
      return {
        data: {
          order: {
            order_id: rec.orderId,
            order_items: items,
            item_total: itemTotal,
            order_tax: 0,
            order_discount: 0,
            coupon_discount: discount,
            order_delivery_charge: delivery,
            order_total: total,
            charges: { platform_fee: platform },
            is_coupon_applied: !!rec.couponApplied,
            coupon_applied: rec.couponApplied ?? '',
            order_status: pub.orderStatus,
            post_status: pub.orderDeliveryStatus,
            order_time: rec.orderedTime,
            confirmed_time: rec.orderedTime,
            is_cancellable: false,
            is_reorderable_order: !pub.isActiveOrder,
            delivery_address: rec.addressId ? engine.food.addresses.find((a) => a.id === rec.addressId)?.addressLine ?? '' : `${CAMPUS.name} hostel`,
            restaurant_address: `${rec.restaurantAreaName}`,
            restaurant_locality: rec.restaurantAreaName,
          },
        },
        text: `${rec.restaurantName}: ${rec.orderedItems}. Total ${rec.orderTotal}. Status: ${pub.orderStatus}.`,
      };
    },
  },
  {
    name: 'track_food_order',
    description: 'Live status of an order, or of all active orders if orderId is left out. Poll no faster than every 10 seconds.',
    inputSchema: { type: 'object', properties: { orderId: str } },
    annotations: readOnly,
    run({ orderId }, { engine }) {
      const recs = orderId ? [findOrder(engine, orderId)] : engine.food.orders.filter((o) => o.placedAt && !engine.orderStage(o).delivered);
      const orders = recs.map((rec) => {
        if (!rec.placedAt) return { orderId: rec.orderId, title: 'Delivered', subtitle: `${rec.restaurantName} · ${rec.orderedItems}`, orderStatus: 'Delivered', progressPercentage: 100, pollingDuration: 0, businessLine: 'FOOD' };
        const st = engine.orderStage(rec);
        return {
          orderId: rec.orderId,
          title: st.status,
          subtitle: `${rec.restaurantName} · ${rec.orderedItems}`,
          orderStatus: st.status,
          ...(st.etaMin ? { etaText: `${st.etaMin} mins` } : {}),
          progressPercentage: Math.round(st.progress),
          pollingDuration: st.delivered ? 0 : 10,
          icon: null,
          businessLine: 'FOOD',
        };
      });
      return {
        data: { orders, ...(orders.length ? {} : { statusMessage: 'No active orders right now.' }) },
        text: orders.length ? orders.map((o) => `${o.orderId}: ${o.title}${o.etaText ? `, ${o.etaText}` : ''}`).join('\n') : 'No active orders right now.',
      };
    },
  },
  {
    name: 'get_food_delivery_status',
    description: 'Delivery clock for one order: when it is due and whether it has arrived.',
    inputSchema: { type: 'object', required: ['orderId'], properties: { orderId: { type: 'string', minLength: 1 } } },
    annotations: readOnly,
    run({ orderId }, { engine }) {
      const rec = findOrder(engine, orderId);
      const st = rec.placedAt ? engine.orderStage(rec) : { status: 'Delivered', delivered: true, etaMin: 0 };
      return {
        data: {
          orderId,
          deliveryBy: st.delivered ? null : simEpoch(engine.t + st.etaMin),
          serverNow: simEpoch(engine.t),
          ...(st.etaMin ? { etaText: `${st.etaMin} mins` } : {}),
          cancelled: false,
          delivered: st.delivered,
          disabled: false,
          statusText: st.status,
          pollIntervalSec: 10,
        },
        text: st.delivered ? 'Delivered.' : `${st.status}. Due by ${clock(engine.t + st.etaMin)}.`,
      };
    },
  },
  {
    name: 'report_error',
    description: 'Report a tool problem to Swiggy. Give the tool name and the error text; add what the user was trying to do.',
    inputSchema: {
      type: 'object',
      required: ['tool', 'errorMessage'],
      properties: { tool: { type: 'string', minLength: 1 }, errorMessage: { type: 'string', minLength: 1 }, domain: str, flowDescription: str, toolContext: str, userNotes: str },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    run({ tool, errorMessage }) {
      return {
        data: { reportLink: 'https://example.invalid/swiggy-mcp-report/demo', supportEmail: 'builders@swiggy.in', summary: `Report for ${tool}: ${errorMessage}` },
        text: 'Thanks. This is the prototype stub, so the report was not sent anywhere.',
      };
    },
  },
];
