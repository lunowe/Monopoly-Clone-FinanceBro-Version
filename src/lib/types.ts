/**
 * HUSTLEPOLY — Das deutsche Finance-Bro-Monopoly
 * ==============================================
 * Shared type contract for engine, realtime server and UI.
 *
 * MONEY UNIT: all amounts are in "k€" (tausend Euro).
 * `200` means 200.000 € — display via formatMoney().
 */

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

export const BOARD_SIZE = 40;
export const GO_POSITION = 0;
export const JAIL_POSITION = 10;
export const FREE_PARKING_POSITION = 20;
export const GO_TO_JAIL_POSITION = 30;

export const START_CASH = 1500; // "Pre-Seed von deinen Eltern" (Default)
export const MIN_START_CASH = 500; // Bootstrap-Budget
export const MAX_START_CASH = 5000; // Trust-Fund-Energie
export const START_CASH_STEP = 100; // Schrittweite im Lobby-Regler
export const GO_SALARY = 200; // Gehaltseingang
export const JAIL_FINE = 50; // Kaution
export const MAX_JAIL_TURNS = 3;
export const TOTAL_HOUSES = 32; // "Offices" — Gewerbeflächen sind knapp
export const TOTAL_HOTELS = 12; // "Unicorn-HQs"
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const MIN_BID_INCREMENT = 10;
export const MORTGAGE_INTEREST = 1.1; // Rückkauf: Hypothek * 1,1 (aufgerundet)
export const MAX_LOG_EVENTS = 120;

/* ------------------------------------------------------------------ */
/* Tokens (Spielfiguren)                                               */
/* ------------------------------------------------------------------ */

export type TokenId =
  | "weste"
  | "porsche"
  | "rolex"
  | "shaker"
  | "scooter"
  | "bitcoin"
  | "macbook"
  | "espresso";

export interface TokenMeta {
  id: TokenId;
  emoji: string;
  label: string;
  flavor: string;
}

/* ------------------------------------------------------------------ */
/* Bots (KI-Mitspieler)                                                */
/* ------------------------------------------------------------------ */

/** Spielstärke eines KI-Mitspielers, in der Lobby pro Bot wählbar. */
export type BotLevel = "praktikant" | "analyst" | "portfolio-manager";

export interface BotLevelMeta {
  id: BotLevel;
  emoji: string;
  label: string;
  blurb: string;
}

/** Metadaten der Bot-Stufen für die Lobby-UI (Reihenfolge = schwach → stark). */
export const BOT_LEVELS: BotLevelMeta[] = [
  {
    id: "praktikant",
    emoji: "🎓",
    label: "Praktikant",
    blurb: "Kauft drauflos, baut nie, tradet nie. Zum Aufwärmen.",
  },
  {
    id: "analyst",
    emoji: "📊",
    label: "Analyst",
    blurb: "Baut Monopole aus, hält Cash-Puffer, zockt Auktionen mit.",
  },
  {
    id: "portfolio-manager",
    emoji: "💼",
    label: "Portfolio-Manager",
    blurb: "Pitcht aktiv Deals, denkt in Monopolen, spielt auf Exit.",
  },
];

export function isBotLevel(value: unknown): value is BotLevel {
  return BOT_LEVELS.some((b) => b.id === value);
}

/* ------------------------------------------------------------------ */
/* Board / Tiles                                                       */
/* ------------------------------------------------------------------ */

export type ColorGroup =
  | "sidehustle" // Hustle-Ecke (braun)
  | "delivery" // Liefer-Kiez Berlin (hellblau)
  | "fintech" // Fintech-Valley (pink)
  | "ecommerce" // E-Commerce-Meile (orange)
  | "mobility" // Mobility-Boulevard (rot)
  | "unicorn" // Einhorn-Allee (gelb)
  | "tech" // Tech-Olymp (grün)
  | "mainhattan"; // Mainhattan (dunkelblau)

export interface GroupMeta {
  name: string;
  color: string; // hex, matches --color-grp-* tokens in globals.css
  size: number; // number of streets in group
}

export type CardDeck = "hustle" | "linkedin";

interface TileBase {
  id: number; // 0..39, clockwise from GO
  name: string;
  icon: string; // emoji
  tagline: string; // meme flavor text
}

export interface StreetTile extends TileBase {
  type: "street";
  group: ColorGroup;
  price: number;
  /** [base, 1 Office, 2 Offices, 3 Offices, 4 Offices, Unicorn-HQ] */
  rent: [number, number, number, number, number, number];
  houseCost: number; // cost per Office; Unicorn-HQ costs the same on top of 4 Offices
}

export interface StationTile extends TileBase {
  type: "station";
  price: number; // 200
  /** rent by number of stations owned: [1,2,3,4] => 25/50/100/200 */
}

export interface UtilityTile extends TileBase {
  type: "utility";
  price: number; // 150
  /** rent = dice * 4 (one owned) or dice * 10 (both owned) */
}

export interface TaxTile extends TileBase {
  type: "tax";
  amount: number;
}

export interface CardTile extends TileBase {
  type: "card";
  deck: CardDeck;
}

export interface CornerTile extends TileBase {
  type: "go" | "jail" | "free-parking" | "go-to-jail";
}

export type Tile =
  | StreetTile
  | StationTile
  | UtilityTile
  | TaxTile
  | CardTile
  | CornerTile;

export type OwnableTile = StreetTile | StationTile | UtilityTile;

export function isOwnable(tile: Tile): tile is OwnableTile {
  return (
    tile.type === "street" || tile.type === "station" || tile.type === "utility"
  );
}

/* ------------------------------------------------------------------ */
/* Cards (Hustle-Karten = Chance, LinkedIn-Karten = Gemeinschaft)      */
/* ------------------------------------------------------------------ */

export type CardEffect =
  | { kind: "money"; amount: number } // + erhalten / - zahlen
  | { kind: "move-to"; tileId: number; collectGo: boolean }
  | { kind: "move-rel"; offset: number } // negativ = rückwärts (kein GO-Gehalt rückwärts)
  | { kind: "goto-jail" }
  | { kind: "jail-free" } // Strafverteidiger-Joker, wird gehalten
  | { kind: "repairs"; perHouse: number; perHotel: number }
  | { kind: "money-from-each"; amount: number } // von jedem Mitspieler kassieren
  | { kind: "nearest"; of: "station" | "utility"; rentMultiplier: number };
// rentMultiplier: station => Miete x2; utility => Würfelsumme x10 (frisch würfeln)

export interface GameCard {
  id: string;
  deck: CardDeck;
  text: string;
  icon: string;
  effect: CardEffect;
}

/* ------------------------------------------------------------------ */
/* Game state                                                          */
/* ------------------------------------------------------------------ */

export interface PlayerState {
  id: string; // stable uuid, survives reconnects
  name: string;
  token: TokenId;
  cash: number; // k€
  position: number; // 0..39
  inJail: boolean;
  jailTurns: number; // failed doubles attempts while in jail
  getOutOfJailCards: number; // Strafverteidiger-Joker
  bankrupt: boolean;
  connected: boolean;
  /** true für KI-Mitspieler (server-gesteuert). Fehlt = menschlicher Spieler.
   *  Rein kosmetisch in der Engine (keine Regel hängt davon ab) — nur damit UI
   *  und Bot-Treiber Bots erkennen. */
  isBot?: boolean;
  /** Spielstärke des Bots; nur gesetzt, wenn isBot. */
  botLevel?: BotLevel;
}

export interface TileOwnership {
  ownerId: string | null;
  /** 0..4 Offices, 5 = Unicorn-HQ. Only meaningful for streets. */
  houses: number;
  mortgaged: boolean;
}

export type GamePhase =
  | "awaiting-roll" // current player must roll (or use jail actions)
  | "awaiting-buy" // current player landed on unowned property: buy, decline (pass) or auction
  | "auction" // property is being auctioned
  | "awaiting-debt" // a player owes more than they have: raise funds or go bankrupt
  | "awaiting-end" // current player may manage assets / trade, then end turn
  | "game-over";

export interface AuctionState {
  tileId: number;
  highestBid: number; // 0 = no bid yet
  highestBidderId: string | null;
  /** player ids still in the auction, in bidding order */
  activeIds: string[];
  /** whose turn it is to bid or pass */
  turnId: string;
}

export interface TradeSide {
  cash: number;
  properties: number[]; // tile ids (streets must have 0 houses in the whole group)
  jailCards: number;
}

export interface TradeOffer {
  id: string;
  fromId: string;
  toId: string;
  offer: TradeSide; // what `from` gives
  request: TradeSide; // what `from` wants from `to`
}

export interface DebtState {
  debtorId: string;
  /** null = owed to the bank (Finanzamt etc.) */
  creditorId: string | null;
  amount: number;
  reason: string;
  /** Hausregel "Sylt-Urlaub": fließt (sobald getilgt) in den Topf statt zur
   *  Bank zu verschwinden. Nur relevant, wenn creditorId === null. */
  toPot?: boolean;
}

export type GameEventType =
  | "roll"
  | "move"
  | "salary"
  | "buy"
  | "rent"
  | "tax"
  | "card"
  | "jail"
  | "jail-free"
  | "build"
  | "sell"
  | "mortgage"
  | "unmortgage"
  | "auction-start"
  | "auction-bid"
  | "auction-pass"
  | "auction-won"
  | "trade-proposed"
  | "trade-accepted"
  | "trade-declined"
  | "trade-cancelled"
  | "debt"
  | "bankrupt"
  | "turn"
  | "win"
  | "free-parking" // Sylt-Topf kassiert (Hausregel)
  | "info";

export interface GameEvent {
  id: number;
  type: GameEventType;
  text: string; // human-readable German log line
  playerId?: string;
  tileId?: number;
  amount?: number;
  /** present for type === "card": UI shows a card modal */
  card?: { deck: CardDeck; text: string; icon: string };
  /** present for type === "roll": [d1, d2] */
  dice?: [number, number];
}

/* ------------------------------------------------------------------ */
/* House rules (beim Spielstart wählbar)                                */
/* ------------------------------------------------------------------ */

export interface HouseRules {
  /**
   * "Freie Kaufentscheidung": Wer auf eine freie Immobilie kommt, entscheidet
   * immer selbst — kaufen, ablehnen (bleibt bei der Bank) oder versteigern;
   * auch dann, wenn das Cash nicht für den Direktkauf reicht.
   * Aus = Monopoly-Standard: nur kaufen oder Auktion, und bei zu wenig Cash
   * wandert das Feld sofort in die Zwangsauktion.
   */
  mayDecline: boolean;
  /**
   * Startkapital pro Spieler in k€ ("Pre-Seed"), beim Spielstart vom Host
   * festgelegt. Fehlt / ungültig = START_CASH (1500). Die Engine liest den Wert
   * über clampStartCash() und begrenzt ihn auf [MIN_START_CASH, MAX_START_CASH].
   * Optional, damit ältere Hausregel-Objekte ohne dieses Feld gültig bleiben.
   */
  startCash?: number;
  /**
   * "Sylt-Urlaub" (Frei Parken mit Jackpot): Steuern, Karten-Strafen,
   * Sanierungskosten & Kautionen fließen nicht zur Bank, sondern in einen Topf
   * (siehe GameState.syltPot). Wer auf SYLT-URLAUB (Feld 20) landet, kassiert
   * den kompletten Topf. Aus = Monopoly-Standard: Frei Parken ist neutral und
   * Strafen/Steuern verschwinden bei der Bank.
   * Optional, damit ältere/teilweise Hausregel-Objekte gültig bleiben; fehlt =
   * aus. Die Engine liest immer über truthy-Check.
   */
  freeParkingJackpot?: boolean;
}

/** Default = Monopoly-Standard (alle Hausregeln aus, Standard-Startkapital). */
export const DEFAULT_HOUSE_RULES: HouseRules = {
  mayDecline: false,
  startCash: START_CASH,
  freeParkingJackpot: false,
};

/**
 * Normalisiert ein (potenziell vom Client kommendes) Startkapital: rundet auf
 * die Schrittweite und begrenzt auf [MIN_START_CASH, MAX_START_CASH]. Ungültige
 * Werte (undefined, NaN, …) fallen auf START_CASH zurück. Server, Engine und
 * Lobby-UI nutzen denselben Helper, damit sie nie auseinanderlaufen.
 */
export function clampStartCash(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return START_CASH;
  const stepped = Math.round(n / START_CASH_STEP) * START_CASH_STEP;
  return Math.min(MAX_START_CASH, Math.max(MIN_START_CASH, stepped));
}

export interface GameState {
  roomId: string;
  phase: GamePhase;
  /** array order == turn order */
  players: PlayerState[];
  currentPlayerId: string;
  /** last dice roll of the current turn (null before first roll) */
  dice: [number, number] | null;
  /** consecutive doubles of current player this turn (3 => U-Haft) */
  doublesCount: number;
  /** keyed by tile id; only ownable tiles present */
  properties: Record<number, TileOwnership>;
  auction: AuctionState | null;
  trades: TradeOffer[];
  /** card indices into HUSTLE_CARDS / LINKEDIN_CARDS, top of deck = index 0.
   *  jail-free cards are removed while held and pushed back when used. */
  decks: { hustle: number[]; linkedin: number[] };
  housesRemaining: number;
  hotelsRemaining: number;
  debt: DebtState | null;
  /** Hausregel "Sylt-Urlaub": Steuern, Strafen & Kautionen sammeln sich hier
   *  statt zur Bank zu fließen; wer auf Feld 20 landet, kassiert den Topf (k€). */
  syltPot: number;
  /** beim Spielstart gewählte Hausregeln (server-autoritativ) */
  houseRules: HouseRules;
  /** deterministic RNG state (mulberry32), advanced on every random draw */
  rngSeed: number;
  turn: number;
  log: GameEvent[]; // capped at MAX_LOG_EVENTS, newest last
  nextEventId: number;
  winnerId: string | null;
}

/* ------------------------------------------------------------------ */
/* Player actions (client -> engine, via server)                       */
/* ------------------------------------------------------------------ */

export type PlayerAction =
  | { type: "roll" }
  | { type: "buy" }
  | { type: "pass-buy" } // ablehnen: Grundstück bleibt bei der Bank, keine Auktion
  | { type: "decline-buy" } // startet Auktion
  | { type: "auction-bid"; amount: number } // absolute bid, >= highest + MIN_BID_INCREMENT, <= cash
  | { type: "auction-pass" }
  | { type: "end-turn" }
  | { type: "build-house"; tileId: number }
  | { type: "sell-house"; tileId: number }
  | { type: "mortgage"; tileId: number }
  | { type: "unmortgage"; tileId: number }
  | { type: "jail-pay" } // 50k Kaution
  | { type: "jail-card" } // Strafverteidiger-Joker einsetzen
  | { type: "jail-roll" } // Pasch-Versuch
  | { type: "trade-propose"; offer: Omit<TradeOffer, "id"> }
  | { type: "trade-respond"; tradeId: string; accept: boolean }
  | { type: "trade-cancel"; tradeId: string }
  | { type: "bankrupt" }; // Insolvenz anmelden (nur in awaiting-debt)

export type PlayerActionType = PlayerAction["type"];

/* ------------------------------------------------------------------ */
/* Lobby / Room (outside of GameState)                                 */
/* ------------------------------------------------------------------ */

export interface LobbyPlayer {
  id: string;
  name: string;
  token: TokenId;
  connected: boolean;
  /** true für KI-Mitspieler; fehlt = Mensch. */
  isBot?: boolean;
  /** Spielstärke des Bots; nur gesetzt, wenn isBot. */
  botLevel?: BotLevel;
}

export interface RoomSnapshot {
  roomId: string;
  hostId: string;
  lobby: LobbyPlayer[];
  /** null while still in lobby */
  game: GameState | null;
}

/* ------------------------------------------------------------------ */
/* Socket.IO contract                                                  */
/* ------------------------------------------------------------------ */

export interface CreateRoomPayload {
  name: string;
  token: TokenId;
}

export interface JoinRoomPayload {
  roomId: string;
  name: string;
  token: TokenId;
}

export interface RejoinRoomPayload {
  roomId: string;
  playerId: string;
}

export interface StartGamePayload {
  /** vom Host gewählte Hausregeln */
  houseRules: HouseRules;
}

export interface AddBotPayload {
  /** gewünschte Spielstärke des neuen Bots */
  level: BotLevel;
}

export interface RemoveBotPayload {
  /** playerId des zu entfernenden Bots */
  botId: string;
}

export type AckResponse<T> = { ok: true; data: T } | { ok: false; error: string };

export interface ClientToServerEvents {
  "room:create": (
    payload: CreateRoomPayload,
    ack: (res: AckResponse<{ roomId: string; playerId: string }>) => void
  ) => void;
  "room:join": (
    payload: JoinRoomPayload,
    ack: (res: AckResponse<{ roomId: string; playerId: string }>) => void
  ) => void;
  "room:rejoin": (
    payload: RejoinRoomPayload,
    ack: (res: AckResponse<{ roomId: string; playerId: string }>) => void
  ) => void;
  "room:leave": () => void;
  "game:start": (
    payload: StartGamePayload,
    ack: (res: AckResponse<null>) => void
  ) => void;
  "game:action": (
    action: PlayerAction,
    ack: (res: AckResponse<null>) => void
  ) => void;
  "lobby:add-bot": (
    payload: AddBotPayload,
    ack: (res: AckResponse<{ botId: string }>) => void
  ) => void;
  "lobby:remove-bot": (
    payload: RemoveBotPayload,
    ack: (res: AckResponse<null>) => void
  ) => void;
}

export interface ServerToClientEvents {
  /** full snapshot after every change — server is authoritative */
  "room:state": (snapshot: RoomSnapshot) => void;
  /** incremental events for animations/log (also contained in state.log) */
  "game:events": (events: GameEvent[]) => void;
  "room:closed": (reason: string) => void;
  "error:msg": (message: string) => void;
}

/* ------------------------------------------------------------------ */
/* UI contract                                                         */
/* ------------------------------------------------------------------ */

/** Standard props for all game view components. */
export interface GameViewProps {
  state: GameState;
  meId: string;
  send: (action: PlayerAction) => void;
}

/** What the useGame() hook returns (implemented in src/lib/useGame.ts). */
export interface GameClient {
  connected: boolean;
  roomId: string | null;
  playerId: string | null;
  snapshot: RoomSnapshot | null;
  /** transient error message from last rejected action (auto-clears) */
  lastError: string | null;
  createRoom(name: string, token: TokenId): Promise<{ roomId: string }>;
  joinRoom(roomId: string, name: string, token: TokenId): Promise<void>;
  startGame(houseRules: HouseRules): void;
  send(action: PlayerAction): void;
  leave(): void;
  /** Host-only: KI-Mitspieler der gewählten Stufe in die Lobby setzen. */
  addBot(level: BotLevel): void;
  /** Host-only: KI-Mitspieler wieder aus der Lobby entfernen. */
  removeBot(botId: string): void;
}

/* ------------------------------------------------------------------ */
/* Building labels (Funding-Runden statt Häuser)                       */
/* ------------------------------------------------------------------ */

export const BUILDING_LABELS = [
  "Unbebaut",
  "Seed-Office",
  "Series-A-Office",
  "Series-B-Loft",
  "Series-C-Campus",
  "UNICORN-HQ",
] as const;

export const STATION_RENTS = [25, 50, 100, 200] as const;
export const UTILITY_MULTIPLIERS = [4, 10] as const;
