// Account state behind the Swiggy Food stub: saved addresses, cart, payments and order history.
import { CAMPUS, STUDENT } from './campus.js';

const past = (n, orderId, restaurantId, restaurantName, items, total, when) => ({
  orderId,
  restaurantId,
  restaurantName,
  restaurantAreaName: 'Campus belt',
  orderTotal: total,
  orderStatus: 'Delivered',
  orderDeliveryStatus: 'DELIVERED',
  orderType: 'DELIVERY',
  orderedItems: items,
  orderedTime: when,
  isActiveOrder: false,
  actions: [{ type: 'REORDER', priority: 1, title: 'Reorder', isEnabled: true }],
  _n: n,
});

export function newFoodState() {
  return {
    addresses: [
      {
        id: STUDENT.addressId,
        addressLine: `Hostel ${STUDENT.hostel}, room ${STUDENT.room}, ${CAMPUS.name}`,
        phoneNumber: STUDENT.phone,
        addressCategory: 'HOME',
        addressTag: 'Hostel',
      },
    ],
    cart: null,
    seq: 100,
    payments: {},
    // The student's real habits: rajma rice bowl three nights out of five.
    orders: [
      past(1, 'ord_h1', 'rest_rajma', 'Rajma House', 'Rajma rice bowl x1', '₹168', 'Fri 19 Dec, 10:41 pm'),
      past(2, 'ord_h2', 'rest_rajma', 'Rajma House', 'Rajma rice bowl x1', '₹168', 'Wed 17 Dec, 10:12 pm'),
      past(3, 'ord_h3', 'rest_tiffin', 'Tiffin Lane', 'Masala dosa x1', '₹167', 'Tue 16 Dec, 9:58 pm'),
      past(4, 'ord_h4', 'rest_rajma', 'Rajma House', 'Rajma rice bowl x1', '₹168', 'Sun 14 Dec, 10:30 pm'),
      past(5, 'ord_h5', 'rest_roll', 'Roll Corner', 'Egg roll x1', '₹157', 'Sat 13 Dec, 11:05 pm'),
    ],
  };
}
