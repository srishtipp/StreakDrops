// The demo campus. Edit this file to put your own campus on screen.
// All values here are placeholders, not measurements.

export const CAMPUS = {
  id: 'demo-campus',
  name: 'Demo Campus',
  city: 'Demo City',
  postalCode: '100000',
  residents: 800, //         hostel residents (the density bar is 4% of this, about 30 a night)
  hostels: ['A', 'B', 'C'],
  gate: {
    label: 'Gate 2, lane 2',
    line: 'Gate 2, lane 2 (Streak Drop point)',
    lat: 20.0,
    lng: 78.0,
  },
};

/** The demo student. */
export const STUDENT = {
  name: 'Aarav',
  phone: '9000000010',
  hostel: 'B',
  room: '214',
  addressId: 'addr_hostel_b',
  streakNights: 4, //        drop nights joined before tonight
  campusWeek: { done: 1, needed: 2 }, // campus streak: drop nights done this week
};

/** Standing facts about the drop (times are minutes since midnight). */
export const DROP = {
  label: '10:30 pm hostel drop',
  threshold: 30, //          orders that unlock the drop price
  minUnitsPerKitchen: 8,
  maxMealsPerTrip: 10,
  tripPay: 100, //           rupees per pooled trip
  times: {
    opens: 17 * 60,
    kitchenCheck: 21 * 60,
    cutoff: 21 * 60 + 30,
    confirmBy: 21 * 60 + 45,
    cook: 22 * 60,
    depart: 22 * 60 + 15,
    gateOpen: 22 * 60 + 30,
    closeout: 22 * 60 + 45,
  },
};
