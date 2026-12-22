# Streak Drops: working prototype

Concept prototype for **Swiggy Food for Thought 2.0** ("What should Swiggy build next for India's college students?").
It plays out one late-night campus drop from three sides: the student's phone, Swiggy ops, and the numbers from the Excel workbook.

> Concept prototype. Simulated data. Not a Swiggy product, and not tested against Swiggy's live servers.

## The idea in one paragraph

Students order dinner for a shared 10:30 pm hand-off at one gate lane. A live counter ("23 of 30") unlocks ₹0 delivery and no platform fee.
If the drop unlocks, one pooled rider trip per kitchen cluster brings the meals to the gate, and the student pays ₹129 instead of ₹168 for the same ₹120 meal.
If it falls short, nobody is charged and the Drop Agent offers the normal order. The Drop Agent places the order through Swiggy's MCP only after an explicit yes.

## Run it

Needs Node 20 or newer.

```bash
npm install
npm run build
npm start            # http://127.0.0.1:3000   (PORT and HOST can be set)
```

Or open `dist/streak-drops.html` directly. It is one self-contained file (fonts, styles and script inline) and needs no server: the same two MCP tool servers run inside the page.

## What you are looking at

| View | What it shows |
|---|---|
| Student app | A phone with four tabs: Tonight (counter, price, join), Agent (the Drop Agent's cart, tool calls and yes/no card), Pass (gate OTP and order progress), Streak. |
| Swiggy ops | Evening timeline, kitchens against the 8-meal minimum, pooled rider trips on a route map, gate hand-off, event log. |
| Impact | The workbook's maths, live: demand density, rider pay per hour, fees waived, break-even new demand with a slider, and a fragility grid. |

The left panel controls the evening: two scenarios (**Drop fills** and **Drop falls short**), jump-to times, play/pause and speed.
The clock stops by itself where the student has to decide (9:30 pm cut-off, a removed kitchen, the rider at the gate).
The right panel is an **MCP inspector**: every action in the app is a tool call, with its request and response.

### A 3-minute walkthrough (matches the deck's video script)

1. **Join in two taps.** Tonight tab: "Join the 10:30 pm drop", then "Confirm and join". The counter goes from 22 to 23 and nothing is charged.
2. **Cut-off.** Jump to 9:30 pm. The clock pauses, the Agent tab opens and the Drop Agent runs `get_campus_drops`, `update_food_cart`, `fetch_food_coupons`, `apply_food_coupon`, `get_food_cart`, `get_payment_options`, then asks "Place this order in tonight's drop?" (₹129).
3. **Yes.** `place_food_order` runs only now. Approve the simulated UPI payment. `confirm_order` and `join_drop` (confirm) return the gate pass.
4. **Gate.** Jump to 10:30 pm. Pass tab: hand the OTP to security, then the streak goes from 4 to 5 nights.
5. **Fail-safe.** Choose "Drop falls short", join, jump to 9:30 pm: the drop has 22 of 30, nothing is charged, and the Agent offers the normal order (₹167.58) or skipping tonight.
6. **Ops and Impact.** Swiggy ops shows kitchens, riders and the gate. Impact shows the break-even maths.

## How it is built

```
core/      the world and the tools (plain ES modules, run in Node and in the browser)
           engine.js        the drop: window, counter, kitchen check, cut-off decision, rider plan, gate
           pricing.js       the workbook's maths (ties to the Excel file)
           food-tools-*.js  stub of Swiggy's Food MCP: the 20 documented tools
           drops-tools.js   two proposed tools: get_campus_drops, join_drop
server/    Express + the official MCP SDK; Streamable HTTP, JSON-RPC, stateless
web/       Preact + htm, bundled with esbuild; talks to MCP only through /api/tool
scripts/   build, unit tests, MCP protocol tests, browser end-to-end tests
```

- `POST /mcp/swiggy-food` (20 tools) and `POST /mcp/drops` (2 tools) are real MCP endpoints. Any MCP client can call them while `npm start` is running.
- Results use Swiggy's documented envelope: `structuredContent` is `{ success, data }`, failures are `{ success: false, error: { message } }` with `isError: true`.
- Rules from Swiggy's MCP v1 are enforced by the stub: cart up to ₹1,000, one restaurant per cart, no scheduled delivery, no cancellation tool, and `place_food_order` is not idempotent (the Agent calls it once).
- The two new tools are part of the proposal: `get_campus_drops` lists tonight's drop and the student's status; `join_drop` joins, confirms (returns the OTP) or leaves.
- The student never sees an MCP call. The phone calls them for the student, and the inspector makes that visible.

## Assumptions to know about

- **Drop price** is modelled as a coupon (`STREAKDROP2230`) on the existing cart tools: ₹120 + ₹30 delivery + ₹17.58 platform fee − ₹38.58 = ₹129. Whether Swiggy would build it that way is an assumption.
- **Attaching an order to a drop** happens when `confirm_order` succeeds on a cart that carries the drop pass. That is also an assumption.
- **Drop orders are prepaid UPI only.** Riders carry no cash. Normal orders in the fail-safe allow UPI or cash.
- **The Drop Agent is plain code**, not a language model. It follows a fixed sequence of tool calls and always waits for the yes. A model could replace the sequence without changing the tools.
- **UPI approval, the gate OTP scan and the rating** are simulation buttons, not MCP tools.
- **Everything is simulated**: the 800 residents, the other students joining, kitchens, riders and the clock. The numbers are the deck's planning assumptions, not measurements.
- One student, no accounts, no database, nothing stored. Real student data would be personal data under the DPDP Act.

## Using Swiggy's real MCP servers (not done)

Swiggy's builder documentation allows building against a local stub without approval, which is what this is.
Calling the real servers (`https://mcp.swiggy.com/food` and staging at `https://mcp-staging.swiggy.com/food`) needs builder access (`builders@swiggy.in`) and OAuth 2.1 with PKCE.
The place to start is `server/index.js`: `/api/tool` relays through an MCP SDK client, and `clientFor('food')` points at the local stub. Pointing that client at Swiggy's URL with a Bearer token would send the Food calls to Swiggy.
That has **not** been written or tested here. The drop-specific parts (`get_campus_drops`, `join_drop`, the drop coupon and order attachment) have no real counterpart yet.

## Tests

```bash
npm test             # 18 tests: pricing ties to the workbook, the engine, the tools, the MCP protocol
npm run e2e          # 92 browser checks in both builds (needs: npm i -D playwright && npx playwright install chromium)
```

## Keep it private

Swiggy's rules do not allow publishing submitted material on a public platform without prior approval (`swiggyforstudents@swiggy.in`).
Keep this repository, the built file and any demo video private or unlisted until you have that approval.
