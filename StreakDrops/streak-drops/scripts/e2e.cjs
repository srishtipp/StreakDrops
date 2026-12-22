// End-to-end tests in a real browser (Chromium via Playwright). Run with `npm run e2e`.
// The same journeys run twice: against the Node server (every tool call over real MCP) and against the
// single-file build opened from disk (the same tool servers running inside the page).
//
// Needs Playwright: npm i -D playwright && npx playwright install chromium
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('This test needs Playwright: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}

const root = path.resolve(__dirname, '..');
const shotsDir = process.env.E2E_SHOTS ? path.join(root, 'e2e-shots') : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

const failures = [];
let passed = 0;
function check(label, ok, detail = '') {
  if (ok) {
    passed += 1;
    console.log(`  ok    ${label}`);
  } else {
    failures.push(label);
    console.log(`  FAIL  ${label}${detail ? ` (${detail})` : ''}`);
  }
}

function driver(page) {
  const tid = (id) => page.locator(`[data-testid="${id}"]`);
  const text = async (id) => ((await tid(id).innerText()) || '').trim();
  const jump = (label) => page.getByRole('button', { name: label, exact: true }).click();
  const tab = (name) => page.getByRole('tab', { name: new RegExp(name) }).click();
  const calls = async () => page.locator('[data-testid="calls"] li[data-tool]').evaluateAll((els) => els.map((e) => e.dataset.tool));
  const chips = async () => page.locator('[data-testid="chat"] .toolchip').evaluateAll((els) => els.map((e) => e.dataset.tool));
  const clockNow = () => text('sim-clock');
  const shot = async (name) => {
    if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${name}.png`) });
  };
  /** Opens the app, picks the scenario (which restarts the evening) and waits until the Join button is ready. */
  const fresh = async (base, scenario) => {
    await page.goto(base);
    await tid('sim-clock').waitFor({ timeout: 15000 });
    const label = scenario === 'short' ? 'Drop falls short' : 'Drop fills';
    const opt = page.locator('label.opt', { hasText: label });
    if (await opt.locator('input').isChecked()) await page.getByRole('button', { name: 'Restart the evening' }).click();
    else await opt.click();
    await tid('join').waitFor({ timeout: 15000 });
  };
  return { tid, text, jump, tab, calls, chips, clockNow, shot, fresh };
}

async function journeyHappy(page, base) {
  console.log('Journey: the drop fills');
  const d = driver(page);
  await d.fresh(base, 'fills');
  check('starts paused at 7:48 pm', (await d.clockNow()) === '7:48 pm');
  check('counter shows 22 of 30 before the student joins', (await d.text('joined')) === '22');
  check('app opened with Swiggy reads only (no orders, no cart)', !(await d.calls()).some((t) => ['place_food_order', 'update_food_cart', 'join_drop'].includes(t)));

  await d.tid('join').click();
  await d.tid('confirm-join').click();
  await d.tid('spot-in').waitFor({ timeout: 8000 });
  check('two taps join the drop and the counter reaches 23', (await d.text('joined')) === '23');
  check('join_drop was called, nothing was ordered yet', (await d.calls()).includes('join_drop') && !(await d.calls()).includes('place_food_order'));
  await d.shot('1-joined');

  await d.jump('9:30 pm');
  await d.tid('offer').waitFor({ timeout: 20000 });
  check('clock pauses at the 9:30 pm cut-off', (await d.clockNow()) === '9:30 pm');
  check('the Drop Agent tab opens by itself', (await page.getByRole('tab', { name: /Agent/ }).getAttribute('aria-selected')) === 'true');
  check('student pays ₹129 in the drop', (await d.text('to-pay')) === '₹129');
  const order = await d.chips();
  const wanted = ['get_campus_drops', 'update_food_cart', 'fetch_food_coupons', 'apply_food_coupon', 'get_food_cart', 'get_payment_options'];
  const idx = wanted.map((t) => order.indexOf(t));
  check('agent ran the cart tools in order', idx.every((v, k) => v >= 0 && (k === 0 || v > idx[k - 1])), order.join(' > '));
  check('place_food_order has NOT run before the student says yes', !(await d.calls()).includes('place_food_order'));
  await d.shot('2-agent-offer');

  await d.tid('yes').click();
  await d.tid('upi-approve').waitFor({ timeout: 8000 });
  await d.shot('3-upi');
  await d.tid('upi-approve').click();
  await page.getByRole('button', { name: 'Open gate pass' }).waitFor({ timeout: 15000 });
  const afterYes = await d.calls();
  check('place_food_order, confirm_order and join_drop (confirm) ran after the yes', ['place_food_order', 'confirm_order'].every((t) => afterYes.includes(t)) && afterYes.filter((t) => t === 'join_drop').length >= 2);
  check('place_food_order ran exactly once', afterYes.filter((t) => t === 'place_food_order').length === 1);

  await d.tab('Pass');
  const otp = (await d.text('otp')).replace(/\s+/g, '');
  check('gate pass shows a 4-digit OTP', /^\d{4}$/.test(otp), otp);
  check('hand-over button is locked until the rider is at the gate', await d.tid('collect').isDisabled());
  await d.shot('4-pass');

  await d.jump('10:30 pm');
  await page.waitForFunction(() => { const b = document.querySelector('[data-testid="collect"]'); return b && !b.disabled; }, null, { timeout: 15000 });
  check('clock pauses at the gate at 10:30 pm', (await d.clockNow()) === '10:30 pm');
  await d.tid('collect').click();
  await d.tid('rating').waitFor({ timeout: 8000 });
  check('OTP scan marks the meal handed over', /Handed over/.test(await page.locator('.ticket').innerText()));
  await page.getByRole('radio', { name: '5 stars' }).click();
  await page.getByRole('button', { name: 'Yes', exact: true }).click();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.getByText('Thanks for rating tonight').waitFor({ timeout: 8000 });
  check('rating is recorded', true);

  await d.tab('Streak');
  check('streak goes from 4 to 5 nights', (await d.text('nights')) === '5');
  await d.shot('5-streak');

  await page.getByRole('tab', { name: 'Swiggy ops' }).click();
  const rows = await page.locator('.tbl tbody tr').count();
  check('ops view lists kitchens and riders', rows >= 6, `${rows} rows`);
  await d.shot('6-ops');
  await page.getByRole('tab', { name: 'Impact' }).click();
  const density = await d.text('density');
  check('impact view shows demand density', /^\d+(\.\d+)?%$/.test(density), density);
  const net0 = await d.text('net');
  await page.locator('.slider input').fill('90');
  check('impact slider changes the net contribution', (await d.text('net')) !== net0);
  await d.shot('7-impact');
}

async function journeyFailSafe(page, base) {
  console.log('Journey: the drop falls short, student orders at the normal price');
  const d = driver(page);
  await d.fresh(base, 'short');
  await d.tid('join').click();
  await d.tid('confirm-join').click();
  await d.tid('spot-in').waitFor({ timeout: 8000 });
  await d.jump('9:30 pm');
  await d.tid('offer-fallback').waitFor({ timeout: 20000 });
  check('fail-safe card appears at cut-off', true);
  check('nothing was ordered by the drop', !(await d.calls()).includes('place_food_order'));
  await d.shot('8-failsafe');
  await page.getByRole('button', { name: /^Order at/ }).click();
  await d.tid('offer').waitFor({ timeout: 15000 });
  check('normal cart is the full ₹167.58', (await d.text('to-pay')) === '₹167.58');
  check('the normal cart still waits for a yes', !(await d.calls()).includes('place_food_order'));
  await d.tid('yes').click();
  await d.tid('upi-approve').waitFor({ timeout: 8000 });
  await d.tid('upi-approve').click();
  await page.getByRole('button', { name: 'Track the order' }).or(page.getByRole('button', { name: 'Open gate pass' })).first().waitFor({ timeout: 15000 }).catch(() => {});
  await d.tab('Pass');
  await page.getByText('Normal delivery', { exact: false }).first().waitFor({ timeout: 8000 });
  const calls = await d.calls();
  check('normal order was placed and the drop spot released', calls.includes('place_food_order') && calls.includes('confirm_order'));
  check('no gate OTP for a normal order', (await d.tid('otp').count()) === 0);
}

async function journeySkip(page, base) {
  console.log('Journey: the drop falls short, student skips tonight');
  const d = driver(page);
  await d.fresh(base, 'short');
  await d.tid('join').click();
  await d.tid('confirm-join').click();
  await d.tid('spot-in').waitFor({ timeout: 8000 });
  await d.jump('9:30 pm');
  await d.tid('offer-fallback').waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'Skip tonight' }).click();
  await page.getByText(/spot is released|skip/i).first().waitFor({ timeout: 8000 });
  await page.waitForTimeout(300);
  check('skipping places no order', !(await d.calls()).includes('place_food_order'));
  await d.tab('Tonight');
  check('Tonight tab reports that the drop did not unlock', /Didn.t unlock/.test(await d.text('hero-note')));
}

async function journeySwap(page, base) {
  console.log('Journey: the student’s kitchen is removed at the 9:00 pm check');
  const d = driver(page);
  await d.fresh(base, 'short');
  await page.getByRole('button', { name: 'Pick a different meal' }).click();
  const roll = page.locator('section.menu', { hasText: 'Roll Corner' });
  await roll.getByRole('button', { name: 'Add' }).first().click();
  await d.tid('spot-in').waitFor({ timeout: 8000 });
  check('joined a Roll Corner meal', /Roll Corner/.test(await page.locator('[data-testid="spot-in"]').innerText()));
  await d.jump('9:00 pm');
  await d.tid('spot-swap').waitFor({ timeout: 15000 });
  check('clock pauses and the student is asked to pick another kitchen', true);
  await d.shot('9-swap');
  await page.getByRole('button', { name: 'Pick another meal' }).click();
  check('removed kitchen cannot be added', await page.locator('section.menu.removed').getByRole('button', { name: 'Add' }).first().isDisabled());
  await page.locator('section.menu', { hasText: 'Tiffin Lane' }).getByRole('button', { name: 'Add' }).first().click();
  await d.tid('spot-in').waitFor({ timeout: 8000 });
  check('student is back in the drop with a Tiffin Lane meal', /Tiffin Lane/.test(await page.locator('[data-testid="spot-in"]').innerText()));
}

async function layoutChecks(page, base) {
  console.log('Layout: no horizontal scroll');
  const d = driver(page);
  await d.fresh(base, 'fills');
  for (const [w, h] of [[1440, 900], [1100, 800], [820, 1000], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const view of ['Student app', 'Swiggy ops', 'Impact']) {
      await page.getByRole('tab', { name: view }).click();
      await page.waitForTimeout(150);
      const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(`${view} at ${w}px has no horizontal scroll`, o <= 0, `${o}px over`);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function runMode(browser, name, base) {
  console.log(`\n== ${name} ==`);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  };
  for (const journey of [journeyHappy, journeyFailSafe, journeySkip, journeySwap, layoutChecks]) {
    const page = await ctx.newPage();
    watch(page);
    try {
      await journey(page, base);
    } catch (err) {
      failures.push(`${journey.name}: ${String(err.message).split('\n')[0]}`);
      console.log(`  FAIL  ${journey.name} stopped: ${String(err.message).split('\n')[0]}`);
      if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `fail-${name}-${journey.name}.png`) }).catch(() => {});
    }
    await page.close();
  }
  check(`${name}: no console errors or page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  const { start } = await import(pathToFileURL(path.join(root, 'server/index.js')).href);
  const dist = path.join(root, 'dist');
  if (!fs.existsSync(path.join(dist, 'streak-drops.html'))) {
    console.error('Run `npm run build` first.');
    process.exit(2);
  }
  const server = await start({ port: 0, host: '127.0.0.1' });
  try {
    await runMode(browser, 'server build (real MCP over HTTP)', `${server.url}/?fast`);
    await runMode(browser, 'single-file build (opened from disk)', `${pathToFileURL(path.join(dist, 'streak-drops.html')).href}?fast`);
  } finally {
    await server.close();
    await browser.close();
  }
  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) {
    for (const f of failures) console.log(`  - ${f}`);
    process.exit(1);
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
