// The MCP inspector: every tool call the app makes, with its request and response.
import { html, POLLING } from '../util.js';
import { S, setUi } from '../store.js';

const SERVER_NOTE = { food: (n) => `${n} documented tools, stubbed here`, drops: (n) => `${n} new tools we propose` };
const json = (v) => {
  const s = JSON.stringify(v, null, 2) ?? '';
  return s.length > 6000 ? s.slice(0, 6000) + '\n… (shortened)' : s;
};

export function Inspector() {
  const servers = S.config?.servers ?? [];
  const hide = S.ui.hidePolling;
  const list = (hide ? S.calls.filter((c) => !POLLING.has(c.tool)) : S.calls).slice().reverse();
  const open = S.ui.openCall ?? list[0]?.seq;
  const used = new Set(S.calls.map((c) => `${c.server}:${c.tool}`));
  return html`
    <div class="panel mcp-panel">
      <h2>MCP calls</h2>
      <p class="muted">Every action in the app is a tool call. ${S.mode === 'http' ? 'They travel over real MCP (Streamable HTTP, JSON-RPC).' : 'In this single-file build the same tools run inside the page.'}</p>
      <ul class="servers">
        ${servers.map((s) => html`<li key=${s.id}><i class=${'srv ' + s.id}></i><b>${s.label}</b><span>${SERVER_NOTE[s.id](s.tools.length)}</span></li>`)}
      </ul>
      <label class="switch">
        <input type="checkbox" checked=${hide} onChange=${(e) => setUi({ hidePolling: e.target.checked })} />
        <span>Hide status polling</span>
      </label>
      <ol class="calls" data-testid="calls" aria-live="off">
        ${list.length === 0 && html`<li class="muted">No calls yet.</li>`}
        ${list.map(
          (c) => html`<li key=${c.seq} class=${'call ' + (c.isError ? 'err' : 'ok') + (open === c.seq ? ' open' : '')} data-tool=${c.tool}>
            <button class="call-head" aria-expanded=${open === c.seq} onClick=${() => setUi({ openCall: open === c.seq ? -1 : c.seq })}>
              <i class=${'srv ' + c.server}></i>
              <code>${c.tool}</code>
              <time>${c.simClock}</time>
              <span class="ms">${c.ms} ms</span>
            </button>
            ${open === c.seq &&
            html`<div class="call-body">
              <h4>Request</h4>
              <pre>${json({ tool: c.tool, arguments: c.args })}</pre>
              <h4>${c.isError ? 'Error' : 'Response'}</h4>
              <pre>${json(c.data)}</pre>
            </div>`}
          </li>`,
        )}
      </ol>
      <details class="tools">
        <summary>All ${servers.reduce((n, s) => n + s.tools.length, 0)} tools</summary>
        ${servers.map(
          (s) => html`<section key=${s.id}>
            <h4><i class=${'srv ' + s.id}></i>${s.label}</h4>
            <ul>${s.tools.map((t) => html`<li key=${t.name} class=${used.has(`${s.id}:${t.name}`) ? 'used' : ''} title=${t.description}><code>${t.name}</code></li>`)}</ul>
          </section>`,
        )}
      </details>
    </div>
  `;
}
