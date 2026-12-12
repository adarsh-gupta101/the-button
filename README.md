# The Button

One shared countdown. Every valid press adds 10 seconds, up to a maximum of 24 hours. The game launches with a full 24 hours and ends for good if the clock reaches zero. A React + Vite client connects to a Cloudflare Worker and a single SQLite-backed Durable Object named global.

## Deploy from Git

Extract the ZIP and commit its contents at the repository root. Include package-lock.json, public, .node-version and wrangler.jsonc.

1. In Cloudflare Workers & Pages, create a **Worker** from your Git repository. Select the production branch.
2. Use the Worker name `alttab-button`, matching wrangler.jsonc. Use the repository root as the root directory. Set Node.js to 24 (NODE_VERSION=24 if your build environment ignores .node-version).
3. Set the build command to `npm run build` and the deploy command to `npx wrangler deploy`. Cloudflare installs dependencies from the lockfile.
4. Deploy and open the workers.dev URL. The first WebSocket connection starts a new game. The ROOM binding and v1 migration in wrangler.jsonc provision the storage. No D1 ID, secrets or external map services are required.
5. To use button.alttab.live on an active Cloudflare zone, select the deployed Worker, Settings → Domains & Routes → Add → Custom Domain. Resolve any existing conflicting CNAME at button before switching. The previous ChatGPT Sites DNS instructions apply only to the separately hosted preview.

The first visit starts the countdown, including your own smoke test. Keep the Worker name, binding and Durable Object class stable on later deployments to keep the data. A new deployment in a separate account has fresh statistics. Earlier D1 preview data is separate.

## Starting a fresh game

Change `GAME` in wrangler.jsonc (for example from `global` to `launch`) and deploy. The site then serves a new, empty game, and the first visit starts its clock. The previous game's data is kept but not shown; switch the name back to restore it. Don't change the Worker name, binding or class name to reset: change `GAME`.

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
