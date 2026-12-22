// The page frame: top bar with the evening's clock, the three views, and the simulation panel.
import { html, clock } from '../util.js';
import { S, useStore, clockCmd, resetWorld, setUi } from '../store.js';
import { Icon, Mark } from './widgets.js';
import { Phone } from './phone.js';
import { Inspector } from './inspector.js';
import { OpsView } from './ops.js';
import { ImpactView } from './impact.js';

const VIEWS = [
  ['student', 'Student app'],
  ['ops', 'Swiggy ops'],
  ['impact', 'Impact'],
];
const PAUSE_TEXT = {
  cutoff: 'Paused at cut-off: waiting for the student',
  swap: "Paused: the student's kitchen was removed",
  gate: 'Paused: the rider is at the gate',
};

export function App() {
  useStore();
  if (!S.state) {
    return html`<div class="boot" role="status">${S.error ? `Cannot reach the server: ${S.error}` : 'Starting the evening'}</div>`;
  }
  const view = S.ui.view;
  return html`
    <div class="app" data-view=${view}>
      <${TopBar} />
      <main class="stage">
        ${view === 'student' && html`<${StudentView} />`}
        ${view === 'ops' && html`<${OpsView} />`}
        ${view === 'impact' && html`<${ImpactView} />`}
      </main>
      <footer class="legal">Concept prototype for Swiggy Food for Thought 2.0. Simulated data, not a Swiggy product.</footer>
    </div>
  `;
}

function TopBar() {
  return html`
    <header class="top">
      <div class="brand"><${Mark} /><span>Streak Drops</span></div>
      <nav class="views" role="tablist" aria-label="Views">
        ${VIEWS.map(([id, label]) => html`<button role="tab" aria-selected=${S.ui.view === id} class=${'vtab' + (S.ui.view === id ? ' on' : '')} onClick=${() => setUi({ view: id })}>${label}</button>`)}
      </nav>
      <${ClockBar} />
    </header>
  `;
}

function ClockBar() {
  const { sim } = S.state;
  const note = sim.pausedFor ? PAUSE_TEXT[sim.pausedFor] : sim.running ? 'Running' : 'Paused';
  return html`
    <div class="clockbar">
      <div class="now">
        <span class="now-time" data-testid="sim-clock">${sim.clock}</span>
        <span class=${'now-note' + (sim.pausedFor ? ' hold' : '')}>${note}</span>
      </div>
      <button class="play" aria-label=${sim.running ? 'Pause the evening' : 'Play the evening'} onClick=${() => clockCmd({ running: !sim.running })}>
        <${Icon} name=${sim.running ? 'pause' : 'play'} size=${20} />
      </button>
      <div class="speeds" role="group" aria-label="Clock speed">
        ${[1, 30, 120, 600].map((s) => html`<button class=${'sp' + (sim.speed === s ? ' on' : '')} aria-pressed=${sim.speed === s} onClick=${() => clockCmd({ speed: s })}>${s}×</button>`)}
      </div>
    </div>
  `;
}

function StudentView() {
  return html`
    <div class="student">
      <aside class="side sim" aria-label="Simulation"><${SimPanel} /></aside>
      <section class="phone-col" aria-label="Student phone"><${Phone} /></section>
      <aside class="side mcp" aria-label="MCP calls"><${Inspector} /></aside>
    </div>
  `;
}

const JUMPS = [
  [17 * 60, '5:00 pm'],
  [19 * 60 + 48, '7:48 pm'],
  [21 * 60, '9:00 pm'],
  [21 * 60 + 30, '9:30 pm'],
  [22 * 60, '10:00 pm'],
  [22 * 60 + 30, '10:30 pm'],
  [22 * 60 + 45, '10:45 pm'],
];

export function SimPanel() {
  const { sim, log } = S.state;
  return html`
    <div class="panel sim-panel">
      <h2>The evening</h2>
      <p class="muted">One campus, one drop. Press play, or jump to a moment.</p>
      <fieldset class="scn">
        <legend>What the campus does tonight</legend>
        ${sim.scenarios.map(
          (s) => html`<label class=${'opt' + (sim.scenario === s.id ? ' on' : '')}>
            <input type="radio" name="scenario" checked=${sim.scenario === s.id} onChange=${() => resetWorld(s.id)} />
            <span><b>${s.label}</b><small>${s.blurb}</small></span>
          </label>`,
        )}
      </fieldset>
      <h3>Jump to</h3>
      <div class="chips">
        ${JUMPS.map(([m, label]) => html`<button class=${'chip' + (Math.abs(sim.t - m) < 0.5 ? ' on' : '')} onClick=${() => clockCmd({ jumpTo: m })}>${label}</button>`)}
      </div>
      <label class="switch">
        <input type="checkbox" checked=${sim.autoPause} onChange=${(e) => clockCmd({ autoPause: e.target.checked })} />
        <span>Pause where the student must decide</span>
      </label>
      <button class="btn ghost" onClick=${() => resetWorld()}>Restart the evening</button>
      <h3>Evening log</h3>
      <ol class="log" data-testid="evening-log">
        ${[...log].reverse().map((l, i) => html`<li key=${log.length - i} class=${l.kind}><time>${clock(l.t)}</time><span>${l.text}</span></li>`)}
      </ol>
    </div>
  `;
}
