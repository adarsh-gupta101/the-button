# The Button

One shared countdown. Every valid press adds 10 seconds, up to a maximum of 24 hours. The game launches with a full 24 hours and ends for good if the clock reaches zero. A React + Vite client connects to a Cloudflare Worker and a single SQLite-backed Durable Object named global.

## Deploy from Git

Extract the ZIP and commit its contents at the repository root. Include package-lock.json, public, .node-version and wrangler.jsonc.

1. In Cloudflare Workers & Pages, create a **Worker** from your Git repository. Select the production branch.
2. Use the Worker name `the-button`, matching wrangler.jsonc. Use the repository root as the root directory. Set Node.js to 24 (NODE_VERSION=24 if your build environment ignores .node-version).
3. Set the build command to `npm run build` and the deploy command to `npx wrangler deploy`. Cloudflare installs dependencies from the lockfile.
4. Deploy and open the workers.dev URL. The first WebSocket connection starts a new game. The ROOM binding and v1 migration in wrangler.jsonc provision the storage. No D1 ID, secrets or external map services are required.
5. To use button.alttab.live on an active Cloudflare zone, select the deployed Worker, Settings → Domains & Routes → Add → Custom Domain. Resolve any existing conflicting CNAME at button before switching. The previous ChatGPT Sites DNS instructions apply only to the separately hosted preview.

The first visit starts the countdown, including your own smoke test. Keep the Worker name, binding and Durable Object class stable on later deployments to keep the data. A new deployment in a separate account has fresh statistics. Earlier D1 preview data is separate.

## Starting a fresh game

Change `GAME` in wrangler.jsonc (for example from `global` to `launch`) and deploy. The site then serves a new, empty game, and the first visit starts its clock. The previous game's data is kept but not shown; switch the name back to restore it. Don't change the Worker name, binding or class name to reset: change `GAME`.

## Sponsors and paid time (Dodo Payments)

Visitors can pay to put a title, link and short description on the Sponsors board, ranked by amount paid, or buy time: $5 per hour, up to 3 hours per purchase, never past 24:00:00. Bought time is added as soon as the payment clears. Every listing waits for approval at `/#admin` and then shows for 7 days. Rejecting a sponsor spot refunds it automatically; rejecting bought time hides the listing and keeps the time. A save paid after the clock hit zero is refunded automatically. The board stays hidden until payments are configured.

1. In the Dodo Payments dashboard (start in test mode), create two **one-time** products in **USD** with **Pay What You Want** on and a **$5 minimum**: one for sponsor spots, one for buying time. Put their product IDs in `DODO_SPONSOR_PRODUCT` and `DODO_SAVE_PRODUCT` in wrangler.jsonc.
2. Create an API key. Add a webhook endpoint for `https://<your-site>/api/dodo/webhook` with the `payment.succeeded` event and copy its signing secret (`whsec_…`).
3. Set three secrets on the Worker, either in Cloudflare (Worker → Settings → Variables and Secrets, type Secret) or with `npx wrangler secret put NAME`: `DODO_API_KEY`, `DODO_WEBHOOK_SECRET`, and `ADMIN_TOKEN` (a long random password for `/#admin`).
4. Deploy, buy a spot with a Dodo test card, approve it at `/#admin`.
5. To take real money: complete Dodo's business verification, create the same products, key and webhook in live mode, set `DODO_MODE` to `live`, update the product IDs and the two Dodo secrets.

Each listing shows its site's logo, fetched by the Worker from the sponsor's own site (apple-touch-icon, then icon links, then /favicon.ico), cached for a week and served from `/api/logo/<id>` so visitors never contact the sponsor's site; only paid or approved listings have one, and sites without an icon show the title's first letter. Amounts are whole dollars from $5. Buyers can enter a Dodo discount code in the form (Dodo's own code box is turned off, so every order records its code). The board shows and ranks by what each buyer actually paid after any code, before tax (keep Dodo prices tax-exclusive so this matches the amount chosen); for equal amounts, whoever paid first ranks higher. A 100%-off code pays $0 and ranks last. Bought hours use the amount chosen when a code was used, otherwise what was paid. Create codes in Dodo under Discounts.

The server never trusts the webhook body: after checking the signature it fetches the payment from Dodo and matches it to the checkout it created. Webhook retries are harmless. Orders live in the current `GAME`, so changing `GAME` also starts a fresh sponsor board.

## Human check (Cloudflare Turnstile)

Each browser can press once every 5 seconds. To stop one script from posing as many browsers, presses can require Cloudflare Turnstile, which is invisible for most people:

1. In the Cloudflare dashboard, open **Turnstile**, add a widget for your hostname (Managed or Invisible mode) and copy its keys.
2. Put the site key in `TURNSTILE_SITE_KEY` in `wrangler.jsonc`.
3. Add the secret key as a Secret named `TURNSTILE_SECRET` (Worker → Settings → Variables and Secrets, or `npx wrangler secret put TURNSTILE_SECRET`).

The check turns on once both are set. A solved check is good for 24 hours per browser. The site key is also in `index.html` (`turnstile-site-key`) so the check can start as the page opens; `npm test` fails if the two differ.

## Local development

Use Node.js 24. Run `npm ci` then `npm run dev`. Open the printed local URL in two different browser profiles. Rebuild after frontend edits. Local country metadata may differ from production. Use `npm test` to build, run the Wrangler deployment dry run, and exercise WebSockets, presence, voting, the event archive, names, the time bonus and the forecast in isolated storage. Manual deployment after `npx wrangler login` is available via `npm run deploy`.

## Behaviour

- Databases from the earlier reset-to-24-hours version upgrade automatically on first load: the time left at each old press is 24 hours minus its gap.
- Browser-local random IDs determine playful aliases. Aliases can repeat. Clearing site storage resets identity. The Worker obtains the country from Cloudflare's request metadata. Flags use local SVGs. Unknown regions show a fallback. Watchers count unique connected browser IDs on visible tabs.
- Rate limits per IP address (wrangler.jsonc `ratelimits`): 30 new live connections and 30 history requests a minute, and 60 presses every 10 seconds. Over-limit presses are skipped and requests get 429. The IP is held only on the open connection and never stored. Limits are counted per Cloudflare location.
- The server serializes presses and ignores repeats from the same browser within 500 ms. Each accepted press adds 10 seconds (`bonus` in shared.ts) to the deadline, capped at 24 hours from now. When the timer hits zero the game ends. The map shows cumulative presses and highlights the latest mapped country.
- Closest saves ranks the five presses made with the least time left. A new closest save opens reactions for 60 seconds or until another record. Each browser ID gets one vote per record.
- Each press stores a timestamp, the time left just before it, the gap since the previous press, country, alias and sequence number. The historical chart plots time left and shows up to 80 presses at once. Older and Newer move through the entire archive. Select a press in the dropdown to inspect overlapping points. Dates use the viewer's timezone.
- The forecast projects when the clock reaches zero at the press rate of the last 15 minutes. The clock drains 1 second per second and each press adds 10, so holding steady takes 6 presses a minute. With p presses in that window, time to zero is remaining / (1 − 10p/900). At or above that rate it shows Holding steady. It ignores the 24-hour cap and changes quickly with traffic.
- This is a single global room. Each accepted press broadcasts a snapshot to connected viewers. The test suite checks behaviour, not viral-scale capacity. The event log grows with each accepted press.

## Credits

Map paths from [@svg-maps/world](https://github.com/VictorCazanave/svg-maps/tree/master/packages/world), adapted from [MapSVG](https://mapsvg.com/maps/world) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Interactive coloring and selection added. Flags from [flag-icons](https://github.com/lipis/flag-icons), MIT license in public/flags/LICENSE.txt.
