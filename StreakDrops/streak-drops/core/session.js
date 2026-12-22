// One demo session: the world (Engine), the two tool servers, and the call log the MCP inspector reads.
// The Node server and the single-file browser build both drive this same class.
import { Engine } from './engine.js';
import { foodTools, approveUpi } from './food-tools.js';
import { dropsTools } from './drops-tools.js';
import { runTool, toolList } from './registry.js';
import { clock } from './format.js';
import { ToolError } from './errors.js';

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export const SERVERS = {
  food: { id: 'food', label: 'Swiggy Food', kind: 'stub', path: '/mcp/swiggy-food', mcpName: 'swiggy-food-stub', tools: foodTools },
  drops: { id: 'drops', label: 'Streak Drops', kind: 'local', path: '/mcp/drops', mcpName: 'streak-drops', tools: dropsTools },
};

export const serverInfo = () =>
  Object.values(SERVERS).map((s) => ({ id: s.id, label: s.label, kind: s.kind, path: s.path, tools: toolList(s.tools).map((t) => ({ name: t.name, description: t.description })) }));

export class Session {
  constructor(opts = {}) {
    this.engine = new Engine(opts);
    this.calls = [];
    this.seq = 0;
    this.epoch = 1;
  }

  /** Runs one MCP tool call against a server and records it for the inspector. */
  async callTool(server, name, args) {
    const s = SERVERS[server];
    if (!s) throw new Error(`Unknown server: ${server}`);
    const started = now();
    const simT = this.engine.t;
    const result = await runTool(s.tools, name, args, { engine: this.engine });
    this.calls.push({
      seq: ++this.seq,
      server,
      tool: name,
      args: args ?? {},
      isError: !!result.isError,
      text: result.content?.[0]?.text ?? '',
      data: result.structuredContent,
      ms: Math.max(1, Math.round(now() - started)),
      simT,
      simClock: clock(simT),
    });
    if (this.calls.length > 300) this.calls.shift();
    return result;
  }

  state(since = 0) {
    return { ...this.engine.snapshot(), epoch: this.epoch, calls: this.calls.filter((c) => c.seq > since), callSeq: this.seq };
  }

  tick(dtMs) {
    this.engine.tick(dtMs);
  }

  clock(cmd) {
    this.engine.clockCmd(cmd ?? {});
  }

  reset(scenario) {
    this.engine.reset(scenario ? { scenario } : {});
    this.calls = [];
    this.epoch += 1;
  }

  upi(paasId, approve = true) {
    return guard(() => approveUpi(this.engine, paasId, approve));
  }

  collect(otp) {
    return guard(() => this.engine.collect(otp));
  }

  rate(input) {
    return guard(() => this.engine.rate(input));
  }
}

function guard(fn) {
  try {
    fn();
    return { ok: true };
  } catch (err) {
    if (err instanceof ToolError) return { ok: false, error: err.message };
    throw err;
  }
}
