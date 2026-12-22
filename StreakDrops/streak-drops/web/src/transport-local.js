// Single-file build: the same world and the same tool servers run inside the page, with no network.
// Tool calls still go through the JSON-schema checks and return the same { content, structuredContent, isError } results.
import { Session, serverInfo, scenarioList } from '../../core/index.js';

export const mode = 'local';

const session = new Session();
let last = performance.now();
setInterval(() => {
  const now = performance.now();
  session.tick(Math.min(now - last, 1000));
  last = now;
}, 250);

export const init = async () => ({ mode, servers: serverInfo(), scenarios: scenarioList() });
export const getState = async (since) => session.state(since);
export const callTool = (server, name, args) => session.callTool(server, name, args ?? {});
export const clock = async (cmd) => (session.clock(cmd), { ok: true });
export const reset = async (scenario) => (session.reset(scenario), { ok: true });
export const upi = async (paasId, approve) => session.upi(paasId, approve);
export const collect = async (otp) => session.collect(otp);
export const rate = async (input) => session.rate(input);
