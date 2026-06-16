# HUSTLEPOLY — Build Contracts

Das deutsche Finance-Bro-Monopoly. Multiplayer, Next.js 16, Socket.IO.
This document is the single source of truth for all implementation agents.
**Read `src/lib/types.ts`, `src/lib/board.ts`, `src/lib/cards.ts`, `src/lib/tokens.ts`,
`src/lib/format.ts` and `src/app/globals.css` before writing any code. They exist and are final** —
extend only additively if you must, never change existing exported signatures.

## Tech stack (already installed — do NOT npm install anything)

- Next.js 16 (App Router, `src/` dir, path alias `@/* -> src/*`), React 19, TypeScript strict
- Tailwind CSS v4 (via `@tailwindcss/postcss`, theme tokens in `src/app/globals.css`)
- framer-motion 12 for animation
- socket.io / socket.io-client 4.8 for realtime
- vitest for engine tests, tsx as the server runtime
- Money unit: **k€** — `200` = 200.000 €. Format via `formatMoney()` from `src/lib/format.ts`.

## Architecture

```
server.ts                      custom server: Next handler + Socket.IO on PORT (default 3000)
src/server/gameManager.ts      rooms, lobby, socket handlers; calls the pure engine
src/lib/types.ts               ✅ exists — the whole shared contract (read it!)
src/lib/board.ts               ✅ exists — 40 tiles + helpers
src/lib/cards.ts               ✅ exists — Hustle/LinkedIn decks
src/lib/tokens.ts              ✅ exists — player tokens
src/lib/format.ts              ✅ exists — money formatting
src/lib/engine.ts              pure, deterministic game rules (no IO, no Date.now in logic)
src/lib/engine.test.ts         vitest suite for the engine
src/lib/useGame.ts             'use client' hook implementing GameClient (types.ts)
src/components/board/*         board rendering
src/components/hud/*           panels, action bar, log
src/components/dialogs/*       modals: auction, trade, property mgmt, cards, game over
src/app/layout.tsx             fonts + metadata + shell
src/app/page.tsx               landing: hero, create/join room
src/app/game/[roomId]/page.tsx lobby + game view
scripts/smoke.ts               end-to-end bot game over real sockets
```

Server-authoritative: clients only send `PlayerAction`s; the server validates via the
engine and broadcasts the full `RoomSnapshot` after every change plus the new
`GameEvent[]` on `game:events`.

**Imports:** files executed by tsx (`server.ts`, `src/server/**`, `scripts/**`) must use
**relative imports only** (no `@/` alias). Client/Next code should use `@/`.

## Engine contract (`src/lib/engine.ts`)

```ts
export class GameError extends Error {}           // thrown on illegal actions (German message)
export function createGame(roomId: string, players: {id, name, token}[], seed: number): GameState
export function applyAction(state: GameState, playerId: string, action: PlayerAction):
  { state: GameState; events: GameEvent[] }       // pure: never mutates input state
```

Helper exports (used by UI — keep these exact names):

```ts
export function getOwnership(state, tileId): TileOwnership | null
export function countOwnedInGroup(state, ownerId, group): number
export function ownsFullGroup(state, ownerId, group): boolean
export function canBuildHouse(state, playerId, tileId): boolean
export function canSellHouse(state, playerId, tileId): boolean
export function canMortgage(state, playerId, tileId): boolean
export function canUnmortgage(state, playerId, tileId): boolean
export function computeRent(state, tileId, diceSum: number): number   // 0 if mortgaged/unowned
export function netWorth(state, playerId): number   // cash + unmortgaged value/2 rule for display
```

### Rules (classic Monopoly, themed)

- 2–6 players, START_CASH 1500, GO salary 200 (also when landing exactly on GO — only once).
- Turn: phase `awaiting-roll` → roll 2d6 (deterministic via `rngSeed`, mulberry32; advance seed
  every draw) → move → resolve tile → `awaiting-buy` | `awaiting-end` | `auction` | `awaiting-debt`.
- Doubles: roll again after resolving (phase back to `awaiting-roll`), 3 doubles in a row → U-Haft
  (position 10, `inJail=true`, doubles reset, phase `awaiting-end`).
- Tile resolution:
  - unowned ownable: if `cash >= price` → phase `awaiting-buy` (buy or decline→auction);
    if cash < price → auction immediately.
  - owned & not mortgaged & not own: pay rent. Street: rent table; full group & 0 houses → ×2.
    Station: 25/50/100/200 by count owned. Utility: dice sum ×4 / ×10 (use the movement roll).
  - tax: pay amount. card: draw from deck (top, reinsert at bottom; `jail-free` is held by the
    player and only reinserted when used). GO-TO-JAIL (30): to U-Haft, no salary.
    Jail tile (10) & SYLT-URLAUB (20): nothing (free parking pays nothing — classic rules).
- Card effects: see `CardEffect` in types.ts. `move-rel` backwards never collects salary.
  `nearest` moves forward (may pass GO → salary); if owned, pay multiplied rent
  (utility: fresh dice roll for the rent). `money-from-each` may push other players into debt!
- U-Haft: on your turn choose `jail-roll` (doubles → move out with that roll, no extra roll after),
  `jail-pay` (50k, then `roll` normally), `jail-card`. After 3rd failed `jail-roll` you MUST pay
  50k and move with the 3rd roll (auto-resolve; may trigger debt). An owner in jail (`inJail`)
  collects NO rent (house rule) — neither on landing nor card-driven special rent; "just visiting"
  (position 10, `inJail=false`) is unaffected.
- Building: only with full group, even-build rule (max diff 1 across group), no building on/with
  mortgaged street in the group, supply limits 32 Offices / 12 Unicorn-HQs (hotel returns 4 houses
  to supply, requires 4 houses on the street + supply). Sell at half `houseCost` (hotel sells to
  4 houses, requires house supply ≥ 4 — classic). Building allowed in `awaiting-end` AND
  `awaiting-roll` (own turn), and during `awaiting-debt` only selling/mortgaging.
- Mortgage: value = price/2; unmortgage = ×1.1 rounded up (`unmortgageCost` in board.ts).
  No rent on mortgaged tiles. Streets only mortgageable with 0 houses in the whole group.
- Auction (on `decline-buy` or insufficient cash): all non-bankrupt players participate, bidding
  order starts at the next player after current. `auction-bid` (≥ highest + 10, ≤ own cash) or
  `auction-pass` (drops out). One active player left & at least one bid → they win at highest bid.
  All pass without bid → stays with the bank. After auction → `awaiting-end` of the original player.
- Debt (`awaiting-debt`): any time a payment exceeds cash. Debtor may sell-house / mortgage /
  trade-respond; as soon as cash ≥ amount the debt auto-settles (transfer to creditor or bank)
  and play resumes where it left off (store enough context, e.g. continue to `awaiting-end`).
  `bankrupt` action: assets transfer to creditor (cash, properties — mortgaged stay mortgaged,
  houses are sold to bank at half price first, jail cards transfer); bank as creditor → properties
  return to the bank unowned & unmortgaged. Bankrupt player is out (`bankrupt=true`); if only one
  non-bankrupt player remains → `game-over`, `winnerId` set, `win` event.
- Trades: `trade-propose` valid in any phase from any non-bankrupt player (also outside own turn,
  classic-friendly simplification); only cash/properties-without-buildings/jail-cards.
  `trade-respond` by `toId` (validate everything again at accept time — decline if invalid),
  `trade-cancel` by `fromId`. Max 3 open trades per player.
- `end-turn`: only in `awaiting-end`; if last roll was doubles (and not in jail/bankrupt) → same
  player `awaiting-roll`, else next non-bankrupt player. Disconnected players are NOT skipped
  (they can rejoin) — the room just waits.
- Every state change emits descriptive German `GameEvent`s (memey, kurz). Cap log at
  MAX_LOG_EVENTS. Events drive UI animations: `roll` carries `dice`, `card` carries `card`.

## Realtime contract (`server.ts`, `src/server/gameManager.ts`, `src/lib/useGame.ts`)

- `server.ts`: `next({ dev })` custom server + `new Server(httpServer)` (same port, default 3000,
  `process.env.PORT` respected). Socket.IO path default. CORS same-origin ok.
- Rooms: in-memory `Map<roomId, Room>`; roomId = 4 chars A-Z0-9 (ticker-style, e.g. "DAX4");
  host = creator. Lobby: join with name+token (reject duplicate tokens/names, max 6, name 1-20
  chars trimmed). `game:start` host-only, min 2 players. Random-ish turn order is fine (use seed).
- Identity: server generates `playerId` (crypto.randomUUID). Client stores
  `{playerId, roomId}` in localStorage (`hustlepoly:<roomId>`) and `room:rejoin`s on reload —
  socket joins the room again, `connected` flag updates (lobby & game state both).
- On every accepted action: broadcast `room:state` to the room + `game:events` with the new events.
  On rejected action: ack `{ok:false, error}` (German message from GameError).
- Disconnect: mark player `connected=false`, broadcast. Empty rooms are deleted after 10 min.
  Lobby players who disconnect before start are removed immediately.
- `src/lib/useGame.ts`: `'use client'`; module-level singleton socket (connect lazily);
  implements `GameClient` exactly (types.ts). Auto-rejoin from localStorage when mounted with a
  roomId it knows. `lastError` from acks/error:msg, auto-clear after ~4s.
- `scripts/smoke.ts`: standalone tsx script — connects N=3 socket.io-clients to localhost:PORT,
  creates room, joins, starts, then bots play randomly-legal actions (roll → buy if possible →
  end-turn; handle auctions by random small bids/passes, pay jail, never trade) until game-over
  or 300 turns; logs progress, exits 0 on clean finish, non-zero on stall (no state change for
  15s) or error. This is the e2e gate.

## UI contract

All game view components accept `GameViewProps { state, meId, send }` (types.ts) unless noted.

`src/components/board/`:
- `Board.tsx` — exports `Board(props: GameViewProps)`. Renders the full 11×11 CSS-grid board
  (corners span 2×2 visually or sized larger; classic monopoly layout: GO bottom-right, U-Haft
  bottom-left, Sylt top-left, Cum-Ex top-right, i.e. tiles 0-10 bottom edge right→left, 10-20 left
  edge bottom→top, 20-30 top edge left→right, 30-39 right edge top→bottom). Group color bars,
  tile icon, name, price; ownership indicator (owner token emoji + colored dot), buildings
  (Seed-Office dots ▪ / Unicorn 🦄), mortgage overlay ("BELIEHEN" stamp). Tokens of all players
  with framer-motion layout animation when moving. Highlight current player's tile. Center of the
  board: HUSTLEPOLY logo, animated dice (from `state.dice` + latest `roll` event), turn indicator,
  and the latest event as a toast line. Clicking a tile opens a property detail popover
  (rent table, taglines — selbstironisch). Must look INCREDIBLE: this is the centerpiece.
- May add private subcomponents (TileView, TokenLayer, DiceView, PropertyPopover) in the folder.

`src/components/hud/`:
- `PlayerPanel.tsx` — exports `PlayerPanel(props: GameViewProps)`: all players in turn order:
  token, name, cash (animated counting), net worth, owned group dots, jail/bankrupt status,
  connected indicator, current-turn highlight. "Du" badge for meId.
- `ActionBar.tsx` — exports `ActionBar(props: GameViewProps)`: context-sensitive primary actions
  for ME only: roll (only my turn & awaiting-roll), buy/decline (awaiting-buy with tile info),
  jail options, end-turn, debt banner (amount missing, sell/mortgage hint, bankrupt button with
  confirm), plus buttons to open TradeDialog & PropertyManager. When not my turn: subtle
  "X ist dran …" status. Mobile-tolerant but desktop-first.
- `EventLog.tsx` — exports `EventLog(props: { state: GameState })`: scrolling feed of state.log,
  icons per event type, money amounts colored (bull green in, bear red out).

`src/components/dialogs/`:
- `AuctionPanel.tsx` — exports `AuctionPanel(props: GameViewProps)`: visible to all while
  state.auction; tile card, highest bid/bidder, whose turn, bid stepper (+10/+50/+100) and pass
  for me when it's my bidding turn. Auktionator-Sprüche ("Zum Ersten …").
- `TradeDialog.tsx` — exports `TradeDialog(props: GameViewProps & { open: boolean; onClose(): void })`:
  build an offer (partner select, both sides: cash slider/input, property multi-select of
  tradeable properties, jail cards), send. Incoming offers list with accept/decline; outgoing
  with cancel. Validate client-side too (disable invalid).
- `PropertyManager.tsx` — exports `PropertyManager(props: GameViewProps & { open: boolean; onClose(): void })`:
  my portfolio grouped by color; per street: build/sell (Seed-Office → UNICORN-HQ ladder),
  mortgage/unmortgage with values; uses engine helper predicates for enablement.
- `CardModal.tsx` — exports `CardModal(props: { state: GameState })`: watches state.log for new
  `card` events and presents the drawn card big & dramatic (flip-in animation), auto-dismiss ~5s
  or click. Styled per deck (Hustle ⚡ neon, LinkedIn 💼 corporate blue).
- `GameOver.tsx` — exports `GameOver(props: GameViewProps)`: when phase game-over: winner
  celebration (confetti via framer-motion particles, "EXIT! 🦄"), final ranking by net worth,
  "Zurück zur Lobby" → leave() + router push home.

`src/app/`:
- `layout.tsx`: next/font/google — Space Grotesk (`--font-space-grotesk`), Inter (`--font-inter`),
  JetBrains Mono (`--font-jetbrains-mono`) as CSS variables on <html> (German lang="de");
  metadata: title "HUSTLEPOLY — Das Finance-Bro-Monopoly", description memey. Imports globals.css.
- `page.tsx`: Landing. Big hero (HUSTLEPOLY, Claim: "Vom Praktikum zum Portfolio."), animated
  ticker tape of fake headlines (component inline ok), create-room card (name + token picker
  showing TOKENS with flavor tooltips) and join-room card (code input). Uses useGame();
  on success router.push(`/game/${roomId}`). Show how-to-play teaser (3 Schritte) & footer joke
  ("Keine Anlageberatung."). Token picker: taken tokens disabled when joining.
- `game/[roomId]/page.tsx`: `'use client'`. useGame() + auto-rejoin; if I'm not in the room:
  join form (name + free token). Lobby state: room code XXL (click-to-copy), player list with
  tokens, host badge, start button (host, ≥2 players). Game state: layout — Board center-left
  (max size), right column: PlayerPanel, ActionBar, EventLog; AuctionPanel/CardModal/GameOver
  overlay; TradeDialog & PropertyManager openable from ActionBar. Handle `room:closed` → home.
- `README.md` (repo root): project intro (Deutsch, memey but informative), screenshots-placeholder,
  how to run (`npm install`, `npm run dev` → localhost:3000), rules summary, tech stack.

## Design language

- Vibe: "Bloomberg-Terminal trifft Memes" — dark navy (`night-*` tokens), bull-green `#00ffa3`
  accents, gold for money, glassmorphism panels (`.glass`), neon edges for highlights
  (`.neon-edge`/`.gold-edge`), `.display` for headlines, `.money` for figures.
- Use the Tailwind theme tokens (`bg-night-900`, `text-bull`, `text-gold`, `border-night-600`,
  group colors `bg-grp-fintech` etc.) — they're defined in globals.css.
- Copy is GERMAN with Finance-Bro-Denglisch sprinkled in ("Cash", "Assets", "Du bist dran, CEO").
  Du-Form überall. Witzig, nie cringe-erklärend.
- framer-motion: token movement (layout animations), dice tumble, card flips, cash count-up,
  panel slide-ins. Subtle, fast (≤400ms), no jank.
- Desktop-first (≥1280px ideal), but don't break at 1024px. The board stays square via
  aspect-square and scales to viewport height.

## Quality gates

- `npm run typecheck` → 0 errors. `npm run test` → engine suite green.
- `npm run build` → succeeds. `npm run dev` → server boots, page renders.
- `npm run smoke` (with dev server running) → bots finish a game.

## Hard constraints for ALL agents

- Do NOT modify package.json, do NOT install packages, do NOT run `npm install`.
- Do NOT change existing exported signatures in src/lib/{types,board,cards,tokens,format}.ts.
- Touch ONLY the files assigned to you in your prompt.
- No external assets (images/sounds) — emoji + CSS only.
- No `Date.now()`/`Math.random()` inside engine logic (determinism) — fine elsewhere (UI/server).
- German UI copy throughout.
