import { render } from 'preact';
import { html } from './util.js';
import './agent.js'; // registers the Drop Agent with the store
import { boot } from './store.js';
import { App } from './ui/shell.js';

render(html`<${App} />`, document.getElementById('app'));
boot();
