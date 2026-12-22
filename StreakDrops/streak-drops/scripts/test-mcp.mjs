// Protocol tests: the two servers speak real MCP over HTTP, and the web app's relay goes through them.
// Run with: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { start } from '../server/index.js';
import { DROP_ID } from '../core/index.js';

let srv;
let food;
let drops;
const api = async (method, path, body) => {
  const res = await fetch(srv.url + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return res.json();
};
const connect = async (path) => {
  const c = new Client({ name: 'test-client', version: '0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(path, srv.url)));
  return c;
};

before(async () => {
  srv = await start({ port: 0 });
  food = await connect('/mcp/swiggy-food');
  drops = await connect('/mcp/drops');
});
after(async () => {
  await food.close();
  await drops.close();
  await srv.close();
});

test('tools/list: 20 Swiggy Food tools and 2 drop tools', async () => {
  const f = await food.listTools();
  const d = await drops.listTools();
  assert.equal(f.tools.length, 20);
  assert.deepEqual(d.tools.map((t) => t.name).sort(), ['get_campus_drops', 'join_drop']);
  const place = f.tools.find((t) => t.name === 'place_food_order');
  assert.deepEqual(place.inputSchema.required, ['addressId']);
  assert.equal(place.annotations.idempotentHint, false);
  assert.equal(f.tools.find((t) => t.name === 'get_addresses').annotations.readOnlyHint, true);
});

test('raw JSON-RPC works, and GET is refused (stateless server)', async () => {
  const res = await fetch(srv.url + '/mcp/drops', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  const body = await res.json();
  assert.equal(body.jsonrpc, '2.0');
  assert.equal(body.result.tools.length, 2);
  const get = await fetch(srv.url + '/mcp/drops');
  assert.equal(get.status, 405);
});

test('tool results carry the Swiggy envelope, errors set isError', async () => {
  const r = await drops.callTool({ name: 'get_campus_drops', arguments: {} });
  assert.ok(!r.isError);
  assert.equal(r.structuredContent.success, true);
  assert.equal(r.structuredContent.data.drops[0].drop_id, DROP_ID);
  assert.match(r.content[0].text, /joined/);
  const e = await food.callTool({ name: 'search_restaurants', arguments: {} });
  assert.equal(e.isError, true);
  assert.equal(e.structuredContent.success, false);
  assert.match(e.structuredContent.error.message, /^Missing required parameter: query/);
});

test('web relay: join through /api/tool, clock and reset through the API', async () => {
  await api('POST', '/api/reset', { scenario: 'fills' });
  let s = await api('GET', '/api/state');
  assert.equal(s.drop.joined, 22);
  assert.equal(s.calls.length, 0);

  const j = await api('POST', '/api/tool', { server: 'drops', name: 'join_drop', arguments: { drop_id: DROP_ID, items: [{ menu_item_id: 'mi_rajma_bowl', quantity: 1 }] } });
  assert.equal(j.ok, true);
  assert.equal(j.result.structuredContent.data.threshold.joined, 23);
  s = await api('GET', '/api/state?since=0');
  assert.equal(s.drop.joined, 23);
  assert.equal(s.calls.at(-1).tool, 'join_drop');
  assert.equal(s.calls.at(-1).server, 'drops');
  assert.equal(s.you.intent.status, 'joined');
  const seq = s.callSeq;
  assert.equal((await api('GET', `/api/state?since=${seq}`)).calls.length, 0, 'incremental log');

  await api('POST', '/api/clock', { jumpTo: 21 * 60 + 30 });
  s = await api('GET', '/api/state');
  assert.equal(s.sim.pausedFor, 'cutoff');
  assert.equal(s.you.intent.status, 'awaiting_confirm');

  const bad = await api('POST', '/api/tool', { server: 'food', name: 'get_food_cart', arguments: { addressId: 'nope' } });
  assert.equal(bad.result.isError, true);
  assert.equal((await api('POST', '/api/tool', { server: 'nope', name: 'x' })).ok, false);

  const epoch = s.epoch;
  await api('POST', '/api/reset', { scenario: 'short' });
  s = await api('GET', '/api/state');
  assert.equal(s.sim.scenario, 'short');
  assert.equal(s.epoch, epoch + 1);
  assert.equal(s.calls.length, 0);
  assert.equal(s.you.intent, null);
});

test('calls made directly over MCP also reach the inspector log', async () => {
  await api('POST', '/api/reset', { scenario: 'fills' });
  await food.callTool({ name: 'get_addresses', arguments: {} });
  const s = await api('GET', '/api/state');
  assert.equal(s.calls.at(-1).tool, 'get_addresses');
  assert.equal(s.calls.at(-1).server, 'food');
  assert.equal(s.calls.at(-1).isError, false);
});

test('sim endpoints: UPI approval and gate scan', async () => {
  await api('POST', '/api/reset', { scenario: 'fills' });
  await drops.callTool({ name: 'join_drop', arguments: { drop_id: DROP_ID, items: [{ menu_item_id: 'mi_rajma_bowl', quantity: 1 }] } });
  await api('POST', '/api/clock', { jumpTo: 21 * 60 + 30 });
  const dp = (await drops.callTool({ name: 'get_campus_drops', arguments: {} })).structuredContent.data.drop_point;
  const gate = (await food.callTool({ name: 'create_address', arguments: { ...dp, userName: 'Aarav', userPhone: '9000000010' } })).structuredContent.data.addressId;
  await food.callTool({ name: 'update_food_cart', arguments: { restaurantId: 'rest_rajma', addressId: gate, cartItems: [{ menu_item_id: 'mi_rajma_bowl', quantity: 1 }] } });
  await food.callTool({ name: 'apply_food_coupon', arguments: { couponCode: 'STREAKDROP2230', addressId: gate } });
  const placed = (await food.callTool({ name: 'place_food_order', arguments: { addressId: gate, paymentMethod: 'UPI' } })).structuredContent.data;
  assert.equal(placed.status, 'PENDING_PAYMENT');
  assert.deepEqual(await api('POST', '/api/sim/upi', { paasId: placed.paasId }), { ok: true });
  const conf = (await food.callTool({ name: 'confirm_order', arguments: { orderId: placed.orderId, addressId: gate, lat: 20, lng: 78 } })).structuredContent.data;
  assert.equal(conf.result, 'success');
  let s = await api('GET', '/api/state');
  const otp = s.you.order.otp;
  assert.equal((await api('POST', '/api/sim/collect', { otp })).ok, false, 'rider has not arrived yet');
  await api('POST', '/api/clock', { jumpTo: 22 * 60 + 40 });
  assert.equal((await api('POST', '/api/sim/collect', { otp: '0000' })).ok, false);
  assert.deepEqual(await api('POST', '/api/sim/collect', { otp }), { ok: true });
  s = await api('GET', '/api/state');
  assert.equal(s.you.order.status, 'collected');
  assert.equal(s.you.streakNights, 5);
});
