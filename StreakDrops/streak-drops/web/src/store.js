// App state: the latest world snapshot, the MCP call log, what the phone shows, and the Drop Agent's chat.
// Every student action goes through call(), which is one MCP tool call.
import { useEffect, useReducer } from 'preact/hooks';
import * as T from 'transport';

export const transport = T;
const subs = new Set();
export const hooks = []; // functions run after every state update (the Drop Agent registers here)

export const emptyData = () => ({ addresses: null, defaultAddress: null, orders: null, drop: null, menus: {}, usual: null, search: null });
export const S = {
  mode: T.mode,
  config: null,
  state: null,
  epoch: null,
  calls: [],
  since: 0,
  error: null,
  ui: { view: 'student', tab: 'tonight', sheet: null, toast: null, hidePolling: true, openCall: null, paused: null },
  data: emptyData(),
  agent: null,
};

export const notify = () => subs.forEach((f) => f());
export const setUi = (patch) => {
  Object.assign(S.ui, patch);
  notify();
};
export function useStore() {
  const [, force] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    subs.add(force);
    return () => subs.delete(force);
  }, []);
  return S;
}

let toastTimer;
export function toast(text, tone = 'info') {
  S.ui.toast = { text, tone, id: Date.now() };
  notify();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    S.ui.toast = null;
    notify();
  }, 3200);
}

// ------------------------------------------------------------------ state sync
let refreshing = false;
let again = false;
export async function refresh() {
  if (refreshing) {
    again = true;
    return;
  }
  refreshing = true;
  try {
    do {
      again = false;
      const st = await T.getState(S.since);
      const newWorld = S.epoch !== null && st.epoch !== S.epoch;
      S.epoch = st.epoch;
      if (newWorld) {
        S.calls = [];
        S.data = emptyData();
        S.ui.tab = 'tonight';
        S.ui.sheet = null;
        S.ui.paused = null;
        S.ui.openCall = null;
      }
      if (st.calls.length) S.calls = S.calls.concat(st.calls).slice(-300);
      S.since = st.callSeq;
      S.state = st;
      S.error = null;
      for (const f of hooks) f(st, newWorld);
      notify();
      if (newWorld) setTimeout(bootstrap, 0); // a new evening: ask Swiggy for addresses, orders, tonight's drop and menus again
    } while (again);
  } catch (err) {
    S.error = String(err?.message ?? err);
    notify();
  } finally {
    refreshing = false;
  }
}

export async function call(server, name, args = {}) {
  const result = await T.callTool(server, name, args);
  refresh();
  return result;
}
export const dataOf = (result) => result?.structuredContent?.data;
export const errorOf = (result) => result?.structuredContent?.error?.message ?? result?.content?.[0]?.text ?? 'Something went wrong';

// ------------------------------------------------------------------ simulation controls
export const clockCmd = async (cmd) => {
  await T.clock(cmd);
  await refresh();
};
export const resetWorld = async (scenario) => {
  await T.reset(scenario);
  await refresh();
};
export const simAction = async (fn) => {
  const out = await fn();
  await refresh();
  return out;
};

// ------------------------------------------------------------------ first load
export async function boot() {
  S.config = await T.init();
  await refresh();
  setInterval(refresh, 250);
  bootstrap();
}

/** What the app asks Swiggy when it opens: addresses, past orders, tonight's drop, the three kitchens' menus. */
export async function bootstrap() {
  const epoch = S.epoch;
  const live = () => S.epoch === epoch;
  try {
    const a = dataOf(await call('food', 'get_addresses', {}));
    if (!live()) return;
    S.data.addresses = a.addresses;
    S.data.defaultAddress = a.resolution.defaultAddressId;
    const o = dataOf(await call('food', 'get_food_orders', { addressId: S.data.defaultAddress }));
    if (!live()) return;
    S.data.orders = o.orders;
    const d = dataOf(await call('drops', 'get_campus_drops', {}));
    if (!live()) return;
    S.data.drop = d;
    notify();
    for (const k of d.drops[0]?.kitchens ?? []) {
      const m = dataOf(await call('food', 'get_restaurant_menu', { restaurantId: k.restaurant_id, addressId: S.data.defaultAddress, pageSize: 8 }));
      if (!live()) return;
      S.data.menus[k.restaurant_id] = { restaurant: m.restaurant, items: m.categories.flatMap((c) => c.items.map((i) => ({ ...i, category: c.title }))) };
    }
    S.data.usual = usualDinner(S.data.orders, S.data.menus);
    notify();
  } catch (err) {
    S.error = String(err?.message ?? err);
    notify();
  }
}

/** The dish the student orders most, if it is on a drop kitchen's menu. */
export function usualDinner(orders, menus) {
  const counts = new Map();
  for (const o of orders ?? []) {
    const name = String(o.orderedItems).replace(/ x\d+$/, '');
    const key = `${o.restaurantId}|${name}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const [best] = [...counts].sort((x, y) => y[1] - x[1]);
  if (!best || best[1] < 2) return null;
  const [restaurantId, name] = best[0].split('|');
  const menu = menus[restaurantId];
  const item = menu?.items.find((i) => i.name === name);
  if (!item) return null;
  return { restaurantId, restaurantName: menu.restaurant.name, itemId: item.id, name: item.name, price: item.price, count: best[1], of: orders.length };
}
