// Demo kitchens and menus. Names are invented; prices sit in the 99-179 rupee band from the deck.

const item = (id, name, price, veg, desc, category, extra = {}) => ({
  id,
  name,
  price,
  veg,
  desc,
  category,
  bestseller: false,
  ...extra,
});

export const KITCHENS = [
  {
    id: 'rest_rajma',
    name: 'Rajma House',
    area: 'Station Road',
    distanceKm: 2.1,
    cuisines: ['North Indian', 'Tiffin'],
    veg: true,
    rating: 4.3,
    ratings: 1840,
    costForTwo: 260,
    inDrop: true,
    menu: [
      item('mi_rajma_bowl', 'Rajma rice bowl', 120, true, 'Slow-cooked rajma, jeera rice, onion salad', 'Rice bowls', { bestseller: true }),
      item('mi_dal_tadka', 'Dal tadka rice', 99, true, 'Yellow dal, smoked tadka, steamed rice', 'Rice bowls'),
      item('mi_chole_kulcha', 'Chole kulcha (2)', 129, true, 'Amritsari chole with two butter kulchas', 'Combos'),
      item('mi_paneer_roti', 'Paneer butter masala + 2 roti', 159, true, 'Creamy paneer, two tandoori rotis', 'Combos'),
      item('mi_veg_thali', 'Mini veg thali', 179, true, 'Dal, sabzi, rice, 2 roti, sweet', 'Thalis'),
    ],
  },
  {
    id: 'rest_tiffin',
    name: 'Tiffin Lane',
    area: 'College Road',
    distanceKm: 1.8,
    cuisines: ['South Indian', 'Tiffin'],
    veg: true,
    rating: 4.2,
    ratings: 960,
    costForTwo: 240,
    inDrop: true,
    menu: [
      item('mi_idli', 'Idli sambar (4 pc)', 99, true, 'Soft idlis, sambar, two chutneys', 'Tiffins', { bestseller: true }),
      item('mi_curd_rice', 'Curd rice + pickle', 99, true, 'Tempered curd rice, mango pickle', 'Rice bowls'),
      item('mi_dosa', 'Masala dosa', 119, true, 'Crisp dosa, potato masala, chutneys', 'Tiffins'),
      item('mi_veg_biryani', 'Veg biryani + raita', 149, true, 'Dum biryani with cucumber raita', 'Rice bowls'),
      item('mi_mini_meals', 'Mini meals', 169, true, 'Rice, sambar, rasam, poriyal, curd', 'Thalis'),
    ],
  },
  {
    id: 'rest_roll',
    name: 'Roll Corner',
    area: 'Market Gate',
    distanceKm: 2.6,
    cuisines: ['Rolls', 'Wraps'],
    veg: false,
    rating: 4.1,
    ratings: 2210,
    costForTwo: 280,
    inDrop: true,
    menu: [
      item('mi_egg_roll', 'Egg roll', 109, false, 'Paratha, double egg, onions, green chutney', 'Rolls', { bestseller: true }),
      item('mi_paneer_roll', 'Paneer tikka roll', 129, true, 'Tandoori paneer, mint mayo, onions', 'Rolls'),
      item('mi_veg_wrap', 'Veg wrap + fries', 139, true, 'Crunchy veg wrap with masala fries', 'Combos'),
      item('mi_chicken_roll', 'Chicken kathi roll', 149, false, 'Chicken tikka, onions, chutney', 'Rolls'),
      item('mi_double_roll', 'Double chicken roll', 179, false, 'Two fillings, extra sauce', 'Rolls'),
    ],
  },
  // Not part of the drop network: shows how the agent filters Swiggy search results.
  {
    id: 'rest_night',
    name: 'Night Bite Cafe',
    area: 'Ring Road',
    distanceKm: 4.8,
    cuisines: ['Cafe', 'Burgers'],
    veg: false,
    rating: 4.0,
    ratings: 3100,
    costForTwo: 420,
    inDrop: false,
    menu: [
      item('mi_nb_burger', 'Classic burger', 189, false, 'Grilled patty, cheese, lettuce', 'Burgers'),
      item('mi_nb_fries', 'Peri peri fries', 129, true, 'Large fries, peri peri mix', 'Sides'),
    ],
  },
  {
    id: 'rest_sweets',
    name: 'Gupta Sweets',
    area: 'Old Market',
    distanceKm: 5.5,
    cuisines: ['Sweets', 'Snacks'],
    veg: true,
    rating: 4.4,
    ratings: 5200,
    costForTwo: 200,
    inDrop: false,
    menu: [
      item('mi_gs_samosa', 'Samosa (2)', 40, true, 'Crisp samosas with chutney', 'Snacks'),
      item('mi_gs_jalebi', 'Jalebi 250 g', 110, true, 'Hot jalebi', 'Sweets'),
    ],
  },
];

export const kitchenById = (id) => KITCHENS.find((k) => k.id === id);
export const DROP_KITCHENS = KITCHENS.filter((k) => k.inDrop);

export function findItem(menuItemId) {
  for (const k of KITCHENS) {
    const it = k.menu.find((m) => m.id === menuItemId);
    if (it) return { kitchen: k, item: it };
  }
  return null;
}
