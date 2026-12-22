// Swiggy Food stub, part 1: addresses, discovery, cart and coupons.
// Tool names and parameters follow the Swiggy MCP Builders reference (mcp.swiggy.com/builders/docs/reference/food).
// Response payloads are simplified. Prices are in rupees.
import { KITCHENS, kitchenById, findItem } from './catalog.js';
import { CAMPUS } from './campus.js';
import { FEES, feeSaving } from './pricing.js';
import { ToolError } from './errors.js';
import { inr } from './format.js';
import { addressById, etaRange, passStatus, cartView, cartTotals, CART_LIMIT, DROP_PASS } from './food-helpers.js';

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const mutating = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const str = { type: 'string' };
const num = { type: 'number' };

export function restaurantCard(k) {
  const closed = k.id === 'rest_sweets';
  return {
    id: k.id,
    name: k.name,
    cuisines: k.cuisines,
    avgRating: k.rating,
    totalRatings: k.ratings,
    costForTwo: k.costForTwo,
    areaName: k.area,
    distanceKm: k.distanceKm,
    deliveryTimeMinutes: Number(etaRange(k).split('-')[0]) + 3,
    deliveryTimeRange: `${etaRange(k)} mins`,
    veg: k.veg,
    offer: null,
    imageUrl: null,
    availabilityStatus: closed ? 'CLOSED' : 'OPEN',
    nextOpenTime: closed ? '8:00 am' : null,
  };
}

const matches = (query, haystack) =>
  query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((tok) => haystack.toLowerCase().includes(tok));

const menuItemSummary = (k, m) => ({
  name: m.name,
  price: m.price,
  isVeg: m.veg,
  menu_item_id: m.id,
  inStock: true,
  restaurant_id: k.id,
  restaurant_name: k.name,
  imageUrl: null,
  rating: k.rating,
  totalRatings: k.ratings,
  hasVariants: false,
  hasAddons: false,
  isBestseller: m.bestseller,
});

export const foodToolsA = [
  {
    name: 'get_addresses',
    description: "List the user's saved delivery addresses, 10 per page. Call this first. Use resolution.defaultAddressId unless the user names another address.",
    inputSchema: {
      type: 'object',
      properties: {
        page: { type: 'integer', minimum: 1 },
        pageSize: { type: 'integer', minimum: 1, maximum: 10 },
        explicitAddressId: str,
        selectedAddressId: str,
        latitude: num,
        longitude: num,
      },
    },
    annotations: readOnly,
    run(args, { engine }) {
      const all = engine.food.addresses;
      const page = args.page ?? 1;
      const pageSize = args.pageSize ?? 10;
      const slice = all.slice((page - 1) * pageSize, page * pageSize);
      const explicit = args.explicitAddressId && all.find((a) => a.id === args.explicitAddressId);
      const home = all.find((a) => a.addressCategory === 'HOME') ?? all[0];
      const totalPages = Math.max(1, Math.ceil(all.length / pageSize));
      return {
        data: {
          addresses: slice.map(({ id, addressLine, phoneNumber, addressCategory, addressTag }) => ({ id, addressLine, phoneNumber, addressCategory, addressTag })),
          pagination: { page, pageSize, total: all.length, totalPages, hasMore: page < totalPages },
          resolution: {
            defaultAddressId: (explicit || home)?.id,
            resolutionSource: explicit ? 'explicit_user_address' : 'ranked_saved_address',
            needsUserClarification: false,
            candidateAddressIds: all.map((a) => a.id),
          },
        },
        text: `Found ${all.length} saved addresses (page ${page} of ${totalPages}): ${slice.map((a) => `${a.addressTag ?? a.addressCategory}: ${a.addressLine}`).join('; ')}`,
      };
    },
  },
  {
    name: 'create_address',
    description: 'Save a new delivery address for the user and return its addressId.',
    inputSchema: {
      type: 'object',
      required: ['fullAddress', 'addressLine', 'addressLine2', 'city', 'postalCode', 'addressCategory', 'userName', 'userPhone'],
      properties: {
        fullAddress: { type: 'string', minLength: 1 },
        addressLine: { type: 'string', minLength: 1 },
        addressLine2: str,
        locality: str,
        city: { type: 'string', minLength: 1 },
        postalCode: { type: 'string', minLength: 1 },
        latitude: num,
        longitude: num,
        addressCategory: { type: 'string', enum: ['HOME', 'WORK', 'OFFICE', 'FRIENDS_AND_FAMILY', 'OTHER'] },
        addressTag: str,
        userName: { type: 'string', minLength: 1 },
        userPhone: { type: 'string', minLength: 1 },
        receiverName: str,
        receiverPhone: str,
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    run(a, { engine }) {
      const id = `addr_${engine.food.seq++}`;
      engine.food.addresses.push({
        id,
        addressLine: a.fullAddress,
        phoneNumber: a.userPhone,
        addressCategory: a.addressCategory,
        addressTag: a.addressTag,
        latitude: a.latitude,
        longitude: a.longitude,
      });
      return { data: { addressId: id }, text: `Saved address ${id}: ${a.fullAddress}` };
    },
  },
  {
    name: 'delete_address',
    description: 'Delete a saved delivery address by addressId.',
    inputSchema: { type: 'object', required: ['addressId'], properties: { addressId: { type: 'string', minLength: 1 } } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    run({ addressId }, { engine }) {
      addressById(engine, addressId);
      engine.food.addresses = engine.food.addresses.filter((a) => a.id !== addressId);
      return { data: { statusCode: 0, statusMessage: 'Address deleted' }, text: `Deleted address ${addressId}` };
    },
  },
  {
    name: 'search_restaurants',
    description: 'Search restaurants by name or cuisine for delivery. Only recommend results whose availabilityStatus is OPEN.',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string', minLength: 1 },
        addressId: str,
        latitude: num,
        longitude: num,
        offset: { type: 'integer', minimum: 0 },
        filters: { type: 'array', items: str },
        sortKey: str,
      },
    },
    annotations: readOnly,
    run({ query, addressId }, { engine }) {
      if (addressId) addressById(engine, addressId);
      const restaurants = [];
      const dishes = [];
      for (const k of KITCHENS) {
        const dishHits = k.menu.filter((m) => matches(query, `${m.name} ${m.desc} ${m.category}`));
        if (matches(query, `${k.name} ${k.cuisines.join(' ')}`) || dishHits.length) restaurants.push(k);
        for (const m of dishHits) dishes.push({ id: m.id, name: m.name, price: m.price, isVeg: m.veg, description: m.desc, imageUrl: null, category: m.category, inStock: true, restaurantId: k.id, restaurantName: k.name, restaurantRating: k.rating, restaurantAreaName: k.area, deliveryTimeMinutes: restaurantCard(k).deliveryTimeMinutes });
      }
      restaurants.sort((x, y) => x.distanceKm - y.distanceKm);
      return {
        data: { restaurants: restaurants.map(restaurantCard), dishes: dishes.slice(0, 10), nextOffset: null, query, totalRestaurants: restaurants.length, hasMore: false },
        text: `Found ${restaurants.length} restaurants for "${query}": ${restaurants.map((k) => `${k.name} (${k.distanceKm} km)`).join(', ') || 'none'}`,
      };
    },
  },
  {
    name: 'search_menu',
    description: 'Search dishes across restaurants, or inside one restaurant, and return the menu_item_id needed for update_food_cart.',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: { query: { type: 'string', minLength: 1 }, addressId: str, latitude: num, longitude: num, restaurantIdOfAddedItem: str, vegFilter: { type: 'integer', enum: [0, 1] }, offset: { type: 'integer', minimum: 0 } },
    },
    annotations: readOnly,
    run({ query, vegFilter }) {
      const items = [];
      for (const k of KITCHENS) {
        for (const m of k.menu) {
          if (vegFilter === 1 && !m.veg) continue;
          if (matches(query, `${m.name} ${m.desc} ${m.category} ${k.name}`)) items.push(menuItemSummary(k, m));
        }
      }
      return { data: { items, query, totalItems: items.length, hasMore: false }, text: `Found ${items.length} dishes for "${query}"` };
    },
  },
  {
    name: 'get_restaurant_menu',
    description: "Browse a restaurant's menu as a paginated list of categories and dishes. Use search_menu for customisations.",
    inputSchema: {
      type: 'object',
      required: ['restaurantId'],
      properties: { restaurantId: { type: 'string', minLength: 1 }, addressId: str, latitude: num, longitude: num, page: { type: 'integer', minimum: 1 }, pageSize: { type: 'integer', minimum: 1, maximum: 8 } },
    },
    annotations: readOnly,
    run({ restaurantId, addressId, latitude, longitude, page = 1, pageSize = 5 }, { engine }) {
      const k = kitchenById(restaurantId);
      if (!k) throw new ToolError(`Invalid restaurantId: ${restaurantId}`);
      if (!addressId && (latitude === undefined || longitude === undefined)) throw new ToolError('Missing required parameter: addressId (or latitude and longitude)');
      if (addressId) addressById(engine, addressId);
      const groups = [...new Set(k.menu.map((m) => m.category))];
      const categories = groups.slice((page - 1) * pageSize, page * pageSize).map((title) => {
        const items = k.menu.filter((m) => m.category === title);
        return {
          title,
          categoryId: `${k.id}_${title.toLowerCase().replace(/\W+/g, '_')}`,
          totalItems: items.length,
          hasMoreItems: false,
          items: items.map((m) => ({ id: m.id, name: m.name, description: m.desc, price: m.price, inStock: true, isVeg: m.veg, isBestseller: m.bestseller, rating: k.rating, imageUrl: null, hasVariants: false, hasAddons: false })),
        };
      });
      return {
        data: {
          restaurant: { id: k.id, name: k.name, location: k.area, cuisine: k.cuisines.join(', '), rating: k.rating, costForTwo: k.costForTwo, open: true, deliveryTime: `${etaRange(k)} mins`, imageUrl: null },
          categories,
          totalCategories: groups.length,
          page,
          pageSize,
          hasMore: page * pageSize < groups.length,
        },
        text: `${k.name} menu, page ${page}: ${categories.map((c) => `${c.title} (${c.totalItems})`).join(', ')}`,
      };
    },
  },
  {
    name: 'update_food_cart',
    description: 'Set the items in the food cart for one restaurant. A cart holds one restaurant: a different restaurantId replaces it. Always call get_food_cart afterwards and show the user the bill. Carts above ₹1,000 are rejected.',
    inputSchema: {
      type: 'object',
      required: ['restaurantId', 'cartItems'],
      properties: {
        restaurantId: { type: 'string', minLength: 1 },
        cartItems: { type: 'array', items: { type: 'object', required: ['menu_item_id', 'quantity'], properties: { menu_item_id: { type: 'string', minLength: 1 }, quantity: { type: 'integer', minimum: 1, maximum: 10 } } } },
        addressId: str,
        latitude: num,
        longitude: num,
        restaurantName: str,
        cutleryOptIn: { type: 'boolean' },
      },
    },
    annotations: mutating,
    run({ restaurantId, cartItems, addressId, restaurantName }, { engine }) {
      const k = kitchenById(restaurantId);
      if (!k) throw new ToolError(`Invalid restaurantId: ${restaurantId}`);
      if (addressId) addressById(engine, addressId);
      const food = engine.food;
      if (!cartItems.length) return { data: cartView(engine, food.cart), text: 'No items given; cart unchanged' };
      const merged = new Map();
      for (const ci of cartItems) {
        const f = findItem(ci.menu_item_id);
        if (!f || f.kitchen.id !== k.id) throw new ToolError(`Invalid menu_item_id: ${ci.menu_item_id} is not on the ${k.name} menu`);
        merged.set(ci.menu_item_id, (merged.get(ci.menu_item_id) ?? 0) + ci.quantity);
      }
      const lines = [...merged].map(([menu_item_id, quantity]) => ({ menu_item_id, quantity }));
      const itemTotal = lines.reduce((a, l) => a + findItem(l.menu_item_id).item.price * l.quantity, 0);
      if (itemTotal > CART_LIMIT) throw new ToolError(`Cart value ${inr(itemTotal)} is above the ₹1,000 limit. Remove items and try again.`);
      const same = food.cart && food.cart.restaurantId === k.id;
      food.cart = {
        id: same ? food.cart.id : `cart_${food.seq++}`,
        restaurantId: k.id,
        restaurantName: restaurantName ?? k.name,
        addressId: addressId ?? (same ? food.cart.addressId : null),
        lines,
        coupon: same ? food.cart.coupon : null,
      };
      const view = cartView(engine, food.cart);
      return { data: view, text: `Cart updated: ${view.items.map((i) => `${i.name} x${i.quantity}`).join(', ')} from ${k.name}. To pay ${inr(view.pricing.to_pay)}.` };
    },
  },
  {
    name: 'get_food_cart',
    description: 'Show the current food cart with items, fees, applied coupon and the amount to pay. Call it before place_food_order and show the bill to the user.',
    inputSchema: { type: 'object', required: ['addressId'], properties: { addressId: { type: 'string', minLength: 1 }, restaurantName: str } },
    annotations: readOnly,
    run({ addressId }, { engine }) {
      addressById(engine, addressId);
      const view = cartView(engine, engine.food.cart);
      return { data: view, text: view.item_count ? `Cart: ${view.items.map((i) => `${i.name} x${i.quantity}`).join(', ')}. To pay ${inr(view.pricing.to_pay)}.` : 'The cart is empty.' };
    },
  },
  {
    name: 'flush_food_cart',
    description: 'Remove everything from the food cart.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    run(_args, { engine }) {
      engine.food.cart = null;
      return { data: { statusCode: 0, statusMessage: 'Cart cleared', success: true, message: 'Your cart is now empty' }, text: 'Cart cleared.' };
    },
  },
  {
    name: 'fetch_food_coupons',
    description: 'List coupons and offers for a restaurant and address. Only coupons with applicable=true can be applied with apply_food_coupon.',
    inputSchema: { type: 'object', required: ['restaurantId', 'addressId'], properties: { restaurantId: { type: 'string', minLength: 1 }, addressId: { type: 'string', minLength: 1 }, couponCode: str } },
    annotations: readOnly,
    run({ restaurantId, addressId, couponCode }, { engine }) {
      addressById(engine, addressId);
      if (!kitchenById(restaurantId)) throw new ToolError(`Invalid restaurantId: ${restaurantId}`);
      const ps = passStatus(engine, { restaurantId, addressId });
      const pass = {
        id: DROP_PASS,
        applicable: ps.ok,
        title: 'Streak Drop pass',
        subtitle: `${inr(FEES.dropFee)} all-in: no delivery fee, no platform fee`,
        description: ps.ok ? `Saves ${inr(feeSaving())} on fees for tonight's 10:30 pm drop at ${CAMPUS.gate.label}` : `Not available: ${ps.reason}`,
        ribbon_text: 'DROP',
        terms_and_conditions: { title: 'Terms', bullet_texts: ["One order in tonight's drop", `Delivery to ${CAMPUS.gate.label} only`, 'Collect with your OTP between 10:30 and 10:45 pm'] },
      };
      const decoy = {
        id: 'LATE15',
        applicable: false,
        title: '₹15 off',
        subtitle: 'On orders above ₹299',
        description: 'Minimum order value not met',
        ribbon_text: 'OFFER',
        terms_and_conditions: null,
      };
      let sections = [
        { title: 'Campus', type: 'campus', coupons: [pass] },
        { title: 'More offers', type: 'offers', coupons: [decoy] },
      ];
      if (couponCode) sections = sections.map((s) => ({ ...s, coupons: s.coupons.filter((c) => c.id === couponCode) })).filter((s) => s.coupons.length);
      const all = sections.flatMap((s) => s.coupons);
      return {
        data: { status_message: 'Coupons fetched', coupon_sections: sections, summary: { total_coupons: all.length, applicable_coupons: all.filter((c) => c.applicable).length, sections_count: sections.length } },
        text: `${all.filter((c) => c.applicable).length} of ${all.length} coupons apply. ${ps.ok ? `Use ${DROP_PASS}.` : ps.reason}`,
      };
    },
  },
  {
    name: 'apply_food_coupon',
    description: 'Apply a coupon (use the coupon id from fetch_food_coupons as couponCode) to the current cart. Report it as applied only if coupon_discount is above 0.',
    inputSchema: { type: 'object', required: ['couponCode', 'addressId'], properties: { couponCode: { type: 'string', minLength: 1 }, addressId: { type: 'string', minLength: 1 }, cartId: str } },
    annotations: mutating,
    run({ couponCode, addressId }, { engine }) {
      addressById(engine, addressId);
      const cart = engine.food.cart;
      if (!cart) throw new ToolError('The cart is empty: add items with update_food_cart first');
      if (couponCode !== DROP_PASS) throw new ToolError(`Coupon ${couponCode} is not valid for this cart`);
      cart.addressId = addressId;
      const ps = passStatus(engine, cart);
      if (!ps.ok) throw new ToolError(`Coupon ${couponCode} cannot be applied: ${ps.reason}`);
      cart.coupon = DROP_PASS;
      const t = cartTotals(cart);
      return {
        data: {
          cart_id: cart.id,
          result: 'success',
          pricing: { item_total: t.itemTotal, delivery_fee: t.delivery, packaging_fee: 0, taxes: t.platform, coupon_discount: t.discount, to_pay: t.toPay },
          offers: { coupon_applied: DROP_PASS, coupon_discount: t.discount },
          item_count: t.lines.reduce((a, l) => a + l.quantity, 0),
          x_streak_drops: { pass: DROP_PASS, drop_fee: FEES.dropFee, you_save: t.discount },
        },
        text: `Coupon ${DROP_PASS} applied. You save ${inr(t.discount)}. To pay ${inr(t.toPay)}.`,
      };
    },
  },
];
