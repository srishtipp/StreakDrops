// Streak Drops server: two MCP endpoints (Swiggy Food stub, Streak Drops) plus the small API the web app uses.
// The web app never touches the engine directly: every student action is an MCP tool call, relayed here over real MCP.
import express from 'express';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Session, SERVERS, serverInfo, scenarioList } from '../core/index.js';
import { mcpEndpoint, notAllowed } from './mcp-http.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(here, '..', 'dist');

export function createApp(session = new Session()) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  // --- the two MCP servers
  for (const s of Object.values(SERVERS)) {
    app.post(s.path, mcpEndpoint({ name: s.mcpName, tools: s.tools, call: (name, args) => session.callTool(s.id, name, args) }));
    app.get(s.path, notAllowed);
    app.delete(s.path, notAllowed);
  }

  // --- the web app's relay: it talks to the MCP servers like any other MCP client
  const clients = new Map();
  const clientFor = async (id) => {
    if (!clients.has(id)) {
      const c = new Client({ name: 'streak-drops-web', version: '0.1.0' });
      await c.connect(new StreamableHTTPClientTransport(new URL(SERVERS[id].path, app.locals.baseUrl)));
      clients.set(id, c);
    }
    return clients.get(id);
  };

  const wrap = (fn) => async (req, res) => {
    try {
      res.json(await fn(req));
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err?.message ?? err) });
    }
  };

  app.get('/api/config', (_req, res) => res.json({ mode: 'http', servers: serverInfo(), scenarios: scenarioList() }));
  app.get('/api/state', (req, res) => res.json(session.state(Number(req.query.since) || 0)));
  app.post('/api/tool', wrap(async (req) => {
    const { server, name, arguments: args } = req.body ?? {};
    if (!SERVERS[server]) return { ok: false, error: `Unknown server: ${server}` };
    const client = await clientFor(server);
    const result = await client.callTool({ name, arguments: args ?? {} });
    return { ok: true, result };
  }));
  app.post('/api/clock', wrap((req) => (session.clock(req.body), { ok: true })));
  app.post('/api/reset', wrap((req) => (session.reset(req.body?.scenario), { ok: true })));
  app.post('/api/sim/upi', wrap((req) => session.upi(req.body?.paasId, req.body?.approve !== false)));
  app.post('/api/sim/collect', wrap((req) => session.collect(req.body?.otp)));
  app.post('/api/sim/rate', wrap((req) => session.rate(req.body ?? {})));

  // --- the web app
  if (existsSync(DIST)) {
    app.use(express.static(DIST));
  } else {
    app.get('/', (_req, res) => res.status(503).type('text').send('The web app is not built yet. Run: npm run build'));
  }
  return app;
}

export async function start({ port = Number(process.env.PORT ?? 3000), host = process.env.HOST ?? '127.0.0.1', session = new Session() } = {}) {
  const app = createApp(session);
  const server = await new Promise((resolve) => {
    const s = app.listen(port, host, () => resolve(s));
  });
  const { port: actual } = server.address();
  app.locals.baseUrl = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${actual}`;
  let last = performance.now();
  const timer = setInterval(() => {
    const t = performance.now();
    session.tick(Math.min(t - last, 1000));
    last = t;
  }, 250);
  timer.unref();
  const close = () => new Promise((resolve) => {
    clearInterval(timer);
    server.closeAllConnections?.();
    server.close(() => resolve());
  });
  return { app, server, session, url: app.locals.baseUrl, close };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url } = await start();
  console.log(`Streak Drops is running at ${url}`);
  console.log(`  Swiggy Food stub (20 tools)  POST ${url}${SERVERS.food.path}`);
  console.log(`  Streak Drops (2 tools)       POST ${url}${SERVERS.drops.path}`);
  console.log('Concept prototype with simulated data. Not a Swiggy product.');
}
