// Single source of truth for the fee and unit-economics maths.
// Every constant mirrors the Inputs sheet of the Excel workbook
// ("Streak Drops - Swiggy Food for Thought 2.0 calculations.xlsx"); scripts/test-core.mjs
// asserts the same results the workbook prints (21.67, 14.07, 35.1%, 38.58, 37.5).
import { round2 } from './format.js';

export const FEES = {
  deliveryFee: 30, //      [A] standard delivery fee shown to the student, gross of 5% GST
  platformFee: 17.58, //  [P] platform fee per order, gross of 18% GST
  dropFee: 9, //          drop fee, all-in, replaces both fees inside a drop
  gstPlatform: 0.18,
  gstDelivery: 0.05,
};

export const MODEL = {
  // standard small order (non-member)
  stdFood: 160,
  stdCommission: 0.22,
  stdDeliveryCost: 50, //  [A] rider cost per single-order trip
  stdPayments: 7,
  // drop order
  dropFood: 150,
  dropCommission: 0.18, // [A] commission conceded inside a drop
  tripCost: 100, //        [A] paid per pooled trip
  ordersPerTrip: 8,
  dropPayments: 6,
  captain: 2,
  failures: 1,
  // rider pay check
  minutesPerTrip: 45,
  benchmarkPerHour: 102, // [A] benchmark quoted by Swiggy leadership
};

export const standardFees = () => FEES.deliveryFee + FEES.platformFee; // 47.58

/** What the student pays for the same meal, normal delivery vs inside a drop. */
export function mealPrice(meal) {
  const standard = meal + standardFees();
  const drop = meal + FEES.dropFee;
  return {
    meal,
    standard: round2(standard),
    drop: round2(drop),
    saving: round2(standard - drop),
    standardFees: round2(standardFees()),
    dropFee: FEES.dropFee,
  };
}

export const feeSaving = () => round2(standardFees() - FEES.dropFee); // 38.58

/** Swiggy contribution per standard small order. */
export function standardContribution(m = MODEL) {
  const commission = m.stdFood * m.stdCommission;
  const platformNet = FEES.platformFee / (1 + FEES.gstPlatform);
  const deliveryNet = FEES.deliveryFee / (1 + FEES.gstDelivery);
  return commission + platformNet + deliveryNet - m.stdDeliveryCost - m.stdPayments;
}

/** Swiggy contribution per drop order. tripCostPerOrder defaults to the model's 100 / 8. */
export function dropContribution({ tripCostPerOrder } = {}, m = MODEL) {
  const perOrder = tripCostPerOrder ?? m.tripCost / m.ordersPerTrip;
  const commission = m.dropFood * m.dropCommission;
  const dropFeeNet = FEES.dropFee / (1 + FEES.gstDelivery);
  return commission + dropFeeNet - perOrder - m.dropPayments - m.captain - m.failures;
}

/** Break-even incrementality i* = 1 - d / s. */
export const breakEven = (d, s) => 1 - d / s;

/** Net contribution per drop order when a share i of drop orders is new demand. */
export const netPerDropOrder = (i, d, s) => d - (1 - i) * s;

/** Heat-map cell from the workbook: i* for a trip cost and orders per trip. */
export function breakEvenFor(tripCost, ordersPerTrip, m = MODEL) {
  const s = standardContribution(m);
  const d = dropContribution({ tripCostPerOrder: tripCost / ordersPerTrip }, m);
  return breakEven(d, s);
}

/** Rider pay per hour for one pooled trip. */
export const riderPayPerHour = (m = MODEL) => (m.tripCost / m.minutesPerTrip) * 60;

/** Economics of one real or simulated drop. */
export function dropEconomics({ orders, trips }, m = MODEL) {
  if (!orders || !trips) return null;
  const costPerOrder = (m.tripCost * trips) / orders;
  const s = standardContribution(m);
  const d = dropContribution({ tripCostPerOrder: costPerOrder }, m);
  return {
    orders,
    trips,
    mealsPerTrip: orders / trips,
    costPerOrder,
    feesWaived: orders * feeSaving(),
    deliverySaved: orders * (m.stdDeliveryCost - costPerOrder),
    standardContribution: s,
    dropContribution: d,
    breakEven: breakEven(d, s),
    riderPayPerHour: riderPayPerHour(m),
  };
}
