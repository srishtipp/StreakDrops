// Talks to the Node server: tool calls travel over real MCP (Streamable HTTP), the rest are small simulation endpoints.
export const mode = 'http';

const post = async (path, body) => {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  return res.json();
};

export async function init() {
  const res = await fetch('/api/config');
  return res.json();
}
export async function getState(since) {
  const res = await fetch(`/api/state?since=${since}`);
  return res.json();
}
export async function callTool(server, name, args) {
  const out = await post('/api/tool', { server, name, arguments: args ?? {} });
  if (!out.ok) throw new Error(out.error || 'Tool call failed');
  return out.result;
}
export const clock = (cmd) => post('/api/clock', cmd);
export const reset = (scenario) => post('/api/reset', { scenario });
export const upi = (paasId, approve) => post('/api/sim/upi', { paasId, approve });
export const collect = (otp) => post('/api/sim/collect', { otp });
export const rate = (input) => post('/api/sim/rate', input);
