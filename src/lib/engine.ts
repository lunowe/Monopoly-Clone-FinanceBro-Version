/**
 * HUSTLEPOLY — Pure, deterministic game engine.
 *
 * - Keine IO, kein Date.now(), kein Math.random(): alle Zufälle laufen über
 *   mulberry32 auf `state.rngSeed` (der Seed wird bei JEDEM Draw weitergedreht).
 * - `applyAction` ist pur: der Input-State wird per structuredClone kopiert
 *   und niemals mutiert.
 * - Geldeinheit ist k€ (siehe types.ts), Anzeige via formatMoney().
 */

import {
  BOARD_SIZE,
  GO_POSITION,
  JAIL_POSITION,
  GO_SALARY,
  JAIL_FINE,
  MAX_JAIL_TURNS,
  TOTAL_HOUSES,
  TOTAL_HOTELS,
  MIN_PLAYERS,
  MAX_PLAYERS,
  MIN_BID_INCREMENT,
  MAX_LOG_EVENTS,
  BUILDING_LABELS,
  STATION_RENTS,
  UTILITY_MULTIPLIERS,
  DEFAULT_HOUSE_RULES,
  clampStartCash,
  isOwnable,
} from "./types";
import type {
  AuctionState,
  BotLevel,
  CardDeck,
  CardEffect,
  ColorGroup,
  DebtState,
  GameEvent,
  GamePhase,
  GameState,
  HouseRules,
  PlayerAction,
  PlayerState,
  Tile,
  TileOwnership,
  TokenId,
  TradeOffer,
  TradeSide,
} from "./types";
import {
  BOARD,
  GROUPS,
  STATION_IDS,
  UTILITY_IDS,
  getStreetsOfGroup,
  getTile,
  mortgageValue,
  unmortgageCost,
} from "./board";
import { DECKS, HUSTLE_CARDS, LINKEDIN_CARDS } from "./cards";
import { formatMoney } from "./format";

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

/** Wird bei illegalen Aktionen geworfen — Message ist deutsch & UI-tauglich. */
export class GameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GameError";
  }
}

/* ------------------------------------------------------------------ */
/* Internal state extension                                            */
/* ------------------------------------------------------------------ */

/**
 * Rein additiv: Wenn mehrere Zahlungen gleichzeitig offen sind (z. B. eine
 * "money-from-each"-Karte trifft zwei klamme Spieler, oder die erzwungene
 * Kaution nach dem 3. Fehlversuch kollidiert mit einer Miete), parken wir
 * die überzähligen Schulden hier und aktivieren sie nacheinander, sobald
 * die Phase wieder frei (awaiting-end) ist.
 */
interface EngineState extends GameState {
  pendingDebts?: DebtState[];
}

/* ------------------------------------------------------------------ */
/* Deterministic RNG (mulberry32)                                      */
/* ------------------------------------------------------------------ */

function rand(state: GameState): number {
  state.rngSeed = (state.rngSeed + 0x6d2b79f5) | 0;
  let t = state.rngSeed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function rollDie(state: GameState): number {
  return Math.floor(rand(state) * 6) + 1;
}

function shuffledIndices(count: number, state: GameState): number[] {
  const arr = Array.from({ length: count }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand(state) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/* ------------------------------------------------------------------ */
/* Event log                                                           */
/* ------------------------------------------------------------------ */

type EventInput = Omit<GameEvent, "id">;

function emit(clone: EngineState, events: GameEvent[], e: EventInput): void {
  const ev: GameEvent = { id: clone.nextEventId++, ...e };
  events.push(ev);
  clone.log.push(ev);
  if (clone.log.length > MAX_LOG_EVENTS) {
    clone.log.splice(0, clone.log.length - MAX_LOG_EVENTS);
  }
}

/* ------------------------------------------------------------------ */
/* Small player utils                                                  */
/* ------------------------------------------------------------------ */

function playerOf(state: GameState, id: string | null | undefined): PlayerState | undefined {
  return state.players.find((p) => p.id === id);
}

function mustPlayer(state: GameState, id: string): PlayerState {
  const p = playerOf(state, id);
  if (!p) throw new GameError("Spieler nicht gefunden — bist du überhaupt im Cap Table?");
  return p;
}

function requireCurrent(state: GameState, playerId: string): void {
  if (state.currentPlayerId !== playerId) {
    throw new GameError("Easy, Bro — nicht dein Zug.");
  }
}

/* ------------------------------------------------------------------ */
/* createGame                                                          */
/* ------------------------------------------------------------------ */

export function createGame(
  roomId: string,
  players: {
    id: string;
    name: string;
    token: TokenId;
    isBot?: boolean;
    botLevel?: BotLevel;
  }[],
  seed: number,
  houseRules: HouseRules = DEFAULT_HOUSE_RULES
): GameState {
  if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
    throw new GameError(`HUSTLEPOLY läuft mit ${MIN_PLAYERS} bis ${MAX_PLAYERS} Spielern.`);
  }
  if (new Set(players.map((p) => p.id)).size !== players.length) {
    throw new GameError("Doppelte Spieler-IDs — nice try.");
  }

  // Startkapital aus den Hausregeln normalisieren (Default = START_CASH).
  const startCash = clampStartCash(houseRules.startCash);

  const state: EngineState = {
    roomId,
    phase: "awaiting-roll",
    players: players.map((p) => ({
      id: p.id,
      name: p.name,
      token: p.token,
      cash: startCash,
      position: GO_POSITION,
      inJail: false,
      jailTurns: 0,
      getOutOfJailCards: 0,
      bankrupt: false,
      connected: true,
      ...(p.isBot ? { isBot: true, botLevel: p.botLevel } : {}),
    })),
    currentPlayerId: players[0].id,
    dice: null,
    doublesCount: 0,
    properties: Object.fromEntries(
      BOARD.filter(isOwnable).map((t) => [
        t.id,
        { ownerId: null, houses: 0, mortgaged: false } satisfies TileOwnership,
      ])
    ),
    auction: null,
    trades: [],
    decks: { hustle: [], linkedin: [] },
    housesRemaining: TOTAL_HOUSES,
    hotelsRemaining: TOTAL_HOTELS,
    debt: null,
    syltPot: 0,
    houseRules: { ...houseRules, startCash },
    rngSeed: seed | 0,
    turn: 1,
    log: [],
    nextEventId: 0,
    winnerId: null,
  };

  // Decks mischen — deterministisch über den Seed (erst Hustle, dann LinkedIn).
  state.decks.hustle = shuffledIndices(HUSTLE_CARDS.length, state);
  state.decks.linkedin = shuffledIndices(LINKEDIN_CARDS.length, state);

  const events: GameEvent[] = [];
  emit(state, events, {
    type: "info",
    text: `🔔 Opening Bell! ${formatMoney(startCash)} Pre-Seed für alle — LFG.`,
  });
  emit(state, events, {
    type: "turn",
    playerId: state.currentPlayerId,
    text: `👉 ${state.players[0].name} ist dran. Lock in, CEO.`,
  });
  return state;
}

/* ------------------------------------------------------------------ */
/* Helper exports (UI predicates & math)                               */
/* ------------------------------------------------------------------ */

export function getOwnership(state: GameState, tileId: number): TileOwnership | null {
  return state.properties[tileId] ?? null;
}

export function countOwnedInGroup(state: GameState, ownerId: string, group: ColorGroup): number {
  return getStreetsOfGroup(group).filter((s) => state.properties[s.id]?.ownerId === ownerId).length;
}

export function ownsFullGroup(state: GameState, ownerId: string, group: ColorGroup): boolean {
  return countOwnedInGroup(state, ownerId, group) === GROUPS[group].size;
}

/**
 * Darf `playerId` gerade Assets managen?
 * Bauen/Hypothek ablösen: nur awaiting-roll/awaiting-end im eigenen Zug.
 * Verkaufen/Beleihen: zusätzlich in awaiting-debt — aber nur der Schuldner.
 */
function manageError(state: GameState, playerId: string, allowDuringDebt: boolean): string | null {
  const p = playerOf(state, playerId);
  if (!p || p.bankrupt) return "Insolvente Spieler sind raus aus dem Game.";
  if (state.phase === "awaiting-roll" || state.phase === "awaiting-end") {
    return state.currentPlayerId === playerId ? null : "Nicht dein Zug.";
  }
  if (allowDuringDebt && state.phase === "awaiting-debt") {
    return state.debt?.debtorId === playerId ? null : "Gerade liquidiert nur der Schuldner.";
  }
  return "In dieser Phase nicht möglich.";
}

function groupHasHouses(state: GameState, group: ColorGroup): boolean {
  return getStreetsOfGroup(group).some((s) => (state.properties[s.id]?.houses ?? 0) > 0);
}

/**
 * Tile-Lookup mit Validierung: Client-Aktionen liefern rohe JSON-Werte,
 * `getTile(1.5)` o. ä. würde sonst undefined zurückgeben und crashen.
 */
function tileOrNull(tileId: number): Tile | null {
  if (!Number.isInteger(tileId) || tileId < 0 || tileId >= BOARD_SIZE) return null;
  return getTile(tileId);
}

const INVALID_TILE_MSG = "Ungültige Feld-ID — das Brett hat nur 40 Felder, Bro.";

function buildError(state: GameState, playerId: string, tileId: number): string | null {
  const phaseErr = manageError(state, playerId, false);
  if (phaseErr) return phaseErr;
  const tile = tileOrNull(tileId);
  if (!tile) return INVALID_TILE_MSG;
  if (tile.type !== "street") return "Offices baust du nur auf Straßen.";
  const own = state.properties[tileId];
  if (!own || own.ownerId !== playerId) return "Gehört dir nicht.";
  if (!ownsFullGroup(state, playerId, tile.group)) return "Dir fehlt die komplette Gruppe — erst Monopol, dann Skalierung.";
  const streets = getStreetsOfGroup(tile.group);
  if (streets.some((s) => state.properties[s.id]?.mortgaged)) {
    return "Beliehene Straße in der Gruppe — erst die Hypothek ablösen.";
  }
  if (own.houses >= 5) return "Mehr als UNICORN-HQ geht nicht. Das ist der Exit.";
  const minHouses = Math.min(...streets.map((s) => state.properties[s.id]?.houses ?? 0));
  if (own.houses > minHouses) return "Even-Build: erst die anderen Straßen der Gruppe hochziehen.";
  if (own.houses === 4) {
    if (state.hotelsRemaining < 1) return "Keine UNICORN-HQs mehr im Supply.";
  } else if (state.housesRemaining < 1) {
    return "Keine Offices mehr im Supply — Gewerbeflächen sind knapp.";
  }
  const player = mustPlayer(state, playerId);
  if (player.cash < tile.houseCost) return "Zu wenig Cash für den Ausbau.";
  return null;
}

export function canBuildHouse(state: GameState, playerId: string, tileId: number): boolean {
  return buildError(state, playerId, tileId) === null;
}

function sellError(state: GameState, playerId: string, tileId: number): string | null {
  const phaseErr = manageError(state, playerId, true);
  if (phaseErr) return phaseErr;
  const tile = tileOrNull(tileId);
  if (!tile) return INVALID_TILE_MSG;
  if (tile.type !== "street") return "Hier steht nichts zum Verkaufen.";
  const own = state.properties[tileId];
  if (!own || own.ownerId !== playerId) return "Gehört dir nicht.";
  if (own.houses === 0) return "Unbebaut — da ist nichts zu holen.";
  const streets = getStreetsOfGroup(tile.group);
  const maxHouses = Math.max(...streets.map((s) => state.properties[s.id]?.houses ?? 0));
  if (own.houses < maxHouses) return "Even-Build: erst die höher bebauten Straßen abbauen.";
  if (own.houses === 5 && state.housesRemaining < 4) {
    return "Die Bank hat keine 4 Offices für den HQ-Rücktausch.";
  }
  return null;
}

export function canSellHouse(state: GameState, playerId: string, tileId: number): boolean {
  return sellError(state, playerId, tileId) === null;
}

function mortgageErrorOf(state: GameState, playerId: string, tileId: number): string | null {
  const phaseErr = manageError(state, playerId, true);
  if (phaseErr) return phaseErr;
  const tile = tileOrNull(tileId);
  if (!tile) return INVALID_TILE_MSG;
  if (!isOwnable(tile)) return "Das Feld kann man nicht beleihen.";
  const own = state.properties[tileId];
  if (!own || own.ownerId !== playerId) return "Gehört dir nicht.";
  if (own.mortgaged) return "Schon beliehen — doppelt geht nicht mal in Mainhattan.";
  if (tile.type === "street" && groupHasHouses(state, tile.group)) {
    return "Erst alle Gebäude in der Gruppe verkaufen, dann beleihen.";
  }
  return null;
}

export function canMortgage(state: GameState, playerId: string, tileId: number): boolean {
  return mortgageErrorOf(state, playerId, tileId) === null;
}

function unmortgageErrorOf(state: GameState, playerId: string, tileId: number): string | null {
  const phaseErr = manageError(state, playerId, false);
  if (phaseErr) return phaseErr;
  const tile = tileOrNull(tileId);
  if (!tile) return INVALID_TILE_MSG;
  if (!isOwnable(tile)) return "Das Feld kann man nicht beleihen.";
  const own = state.properties[tileId];
  if (!own || own.ownerId !== playerId) return "Gehört dir nicht.";
  if (!own.mortgaged) return "Da liegt gar keine Hypothek drauf.";
  const player = mustPlayer(state, playerId);
  if (player.cash < unmortgageCost(tile.price)) return "Zu wenig Cash für die Ablöse.";
  return null;
}

export function canUnmortgage(state: GameState, playerId: string, tileId: number): boolean {
  return unmortgageErrorOf(state, playerId, tileId) === null;
}

/** Miete für ein Feld. 0 wenn unbesessen oder beliehen. */
export function computeRent(state: GameState, tileId: number, diceSum: number): number {
  const own = state.properties[tileId];
  if (!own || !own.ownerId || own.mortgaged) return 0;
  const tile = getTile(tileId);
  switch (tile.type) {
    case "street": {
      if (own.houses > 0) return tile.rent[own.houses] ?? tile.rent[5];
      const base = tile.rent[0];
      return ownsFullGroup(state, own.ownerId, tile.group) ? base * 2 : base;
    }
    case "station": {
      const count = STATION_IDS.filter((id) => state.properties[id]?.ownerId === own.ownerId).length;
      return STATION_RENTS[Math.min(count, 4) - 1] ?? 0;
    }
    case "utility": {
      const count = UTILITY_IDS.filter((id) => state.properties[id]?.ownerId === own.ownerId).length;
      return diceSum * UTILITY_MULTIPLIERS[count === 2 ? 1 : 0];
    }
    default:
      return 0;
  }
}

/**
 * Net Worth fürs Display/Ranking: Cash + unbeliehene Grundstücke zum vollen
 * Preis, beliehene zur halben (Hypothekenwert), Gebäude zum vollen Baupreis.
 */
export function netWorth(state: GameState, playerId: string): number {
  const player = playerOf(state, playerId);
  if (!player) return 0;
  let total = player.cash;
  for (const tile of BOARD) {
    if (!isOwnable(tile)) continue;
    const own = state.properties[tile.id];
    if (!own || own.ownerId !== playerId) continue;
    total += own.mortgaged ? mortgageValue(tile.price) : tile.price;
    if (tile.type === "street" && own.houses > 0) {
      total += (own.houses === 5 ? 5 : own.houses) * tile.houseCost;
    }
  }
  return total;
}

/* ------------------------------------------------------------------ */
/* Payments & debt                                                     */
/* ------------------------------------------------------------------ */

/**
 * Versucht eine Zahlung. Reicht der Cash nicht, entsteht eine Schuld:
 * sofort aktiv (Phase awaiting-debt), oder geparkt, falls schon eine
 * Schuld aktiv ist bzw. die Phase gerade gebunden ist (Auktion, awaiting-buy).
 * @returns true wenn sofort gezahlt wurde.
 */
function chargePlayer(
  clone: EngineState,
  events: GameEvent[],
  debtor: PlayerState,
  creditorId: string | null,
  amount: number,
  reason: string,
  toPot = false
): boolean {
  if (amount <= 0) return true;
  if (debtor.cash >= amount) {
    debtor.cash -= amount;
    if (creditorId) mustPlayer(clone, creditorId).cash += amount;
    else if (toPot && clone.houseRules.freeParkingJackpot) clone.syltPot += amount; // sonst: an die Bank
    return true;
  }
  const debtRecord: DebtState = { debtorId: debtor.id, creditorId, amount, reason, toPot };
  emit(clone, events, {
    type: "debt",
    playerId: debtor.id,
    amount,
    text: `🚨 Margin Call! ${debtor.name} schuldet ${formatMoney(amount)} (${reason}) — liquidieren oder Insolvenz.`,
  });
  if (!clone.debt && clone.phase === "awaiting-end") {
    clone.debt = debtRecord;
    clone.phase = "awaiting-debt";
  } else {
    (clone.pendingDebts ??= []).push(debtRecord);
  }
  return false;
}

/**
 * Zentrale Nachverarbeitung nach jeder Aktion:
 * aktive Schulden auto-settlen sobald Cash reicht, danach geparkte Schulden
 * aktivieren, sobald die Phase wieder frei (awaiting-end) ist.
 */
function processDebts(clone: EngineState, events: GameEvent[]): void {
  for (let guard = 0; guard < 64; guard++) {
    if (clone.debt) {
      const debtor = mustPlayer(clone, clone.debt.debtorId);
      if (debtor.cash < clone.debt.amount) {
        clone.phase = "awaiting-debt";
        return;
      }
      const { creditorId, amount, toPot } = clone.debt;
      const intoPot = toPot && clone.houseRules.freeParkingJackpot;
      debtor.cash -= amount;
      const creditor = creditorId ? mustPlayer(clone, creditorId) : null;
      if (creditor) creditor.cash += amount;
      else if (intoPot) clone.syltPot += amount; // sonst: an die Bank
      emit(clone, events, {
        type: "debt",
        playerId: debtor.id,
        amount,
        text: `✅ ${debtor.name} zahlt ${formatMoney(amount)} ${
          creditor ? `an ${creditor.name}` : intoPot ? "in die Sylt-Kasse 🏖️" : "an die Bank"
        } — wieder liquide.`,
      });
      clone.debt = null;
      clone.phase = "awaiting-end";
    } else if (clone.pendingDebts?.length && clone.phase === "awaiting-end") {
      clone.debt = clone.pendingDebts.shift()!;
    } else {
      return;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Movement                                                            */
/* ------------------------------------------------------------------ */

function grantSalary(
  clone: EngineState,
  events: GameEvent[],
  player: PlayerState,
  multiplier = 1
): void {
  const amount = GO_SALARY * multiplier;
  player.cash += amount;
  const doubled = multiplier > 1;
  emit(clone, events, {
    type: "salary",
    playerId: player.id,
    amount,
    text: doubled
      ? `💶💶 Punktlandung auf GO! ${player.name} sackt doppeltes Gehalt ein: ${formatMoney(amount)}.`
      : `💶 Cha-Ching! ${player.name} kassiert ${formatMoney(amount)} Gehalt.`,
  });
}

function emitMove(clone: EngineState, events: GameEvent[], player: PlayerState): void {
  const tile = getTile(player.position);
  emit(clone, events, {
    type: "move",
    playerId: player.id,
    tileId: tile.id,
    text: `📍 ${player.name} landet auf ${tile.icon} ${tile.name}.`,
  });
}

/** Würfel-Bewegung vorwärts; GO-Gehalt beim Passieren, doppeltes Gehalt beim exakten Landen auf GO. */
function moveBy(clone: EngineState, events: GameEvent[], player: PlayerState, steps: number): void {
  const dest = (player.position + steps) % BOARD_SIZE;
  if (dest === GO_POSITION) {
    grantSalary(clone, events, player, 2); // Punktlandung auf GO → doppeltes Gehalt
  } else if (player.position + steps >= BOARD_SIZE) {
    grantSalary(clone, events, player); // GO nur passiert
  }
  player.position = dest;
  emitMove(clone, events, player);
}

/** Teleport vorwärts zu einem Ziel-Feld (Karten); Gehalt nur wenn GO passiert/getroffen. */
function teleportForward(
  clone: EngineState,
  events: GameEvent[],
  player: PlayerState,
  dest: number,
  collectGo: boolean
): void {
  if (collectGo) {
    if (dest === GO_POSITION) {
      grantSalary(clone, events, player, 2); // Punktlandung auf GO → doppeltes Gehalt
    } else if (dest < player.position) {
      grantSalary(clone, events, player); // GO nur passiert
    }
  }
  player.position = dest;
  emitMove(clone, events, player);
}

function sendToJail(clone: EngineState, events: GameEvent[], player: PlayerState, text: string): void {
  player.position = JAIL_POSITION;
  player.inJail = true;
  player.jailTurns = 0;
  clone.doublesCount = 0;
  clone.phase = "awaiting-end";
  emit(clone, events, { type: "jail", playerId: player.id, tileId: JAIL_POSITION, text });
}

/* ------------------------------------------------------------------ */
/* Tile resolution                                                     */
/* ------------------------------------------------------------------ */

/**
 * Ein Spieler steht auf einer freien, kaufbaren Immobilie.
 *
 * Hausregel "Freie Kaufentscheidung" (mayDecline): Der Landende entscheidet
 * immer selbst — kaufen, ablehnen oder Auktion — auch wenn das Cash nicht für
 * den Direktkauf reicht.
 *
 * Standard (mayDecline aus): nur kaufen oder Auktion; wer den Direktkauf nicht
 * bezahlen kann, landet sofort in der Zwangsauktion.
 */
function offerUnownedProperty(
  clone: EngineState,
  events: GameEvent[],
  player: PlayerState,
  tileId: number
): void {
  const tile = getTile(tileId);
  if (!isOwnable(tile)) return; // defensive, kann nicht passieren
  const canAfford = player.cash >= tile.price;

  if (clone.houseRules.mayDecline) {
    clone.phase = "awaiting-buy";
    emit(clone, events, {
      type: "info",
      playerId: player.id,
      tileId,
      text: canAfford
        ? `💡 ${tile.name} ist zu haben — ${formatMoney(tile.price)}. Kaufen, ablehnen oder Auktion?`
        : `💡 ${tile.name} ist zu haben — ${formatMoney(tile.price)}. Cash reicht nicht für den Direktkauf: ablehnen oder Auktion.`,
    });
    return;
  }

  if (canAfford) {
    clone.phase = "awaiting-buy";
    emit(clone, events, {
      type: "info",
      playerId: player.id,
      tileId,
      text: `💡 ${tile.name} ist zu haben — ${formatMoney(tile.price)}. Kaufen oder Auktion?`,
    });
  } else {
    emit(clone, events, {
      type: "info",
      playerId: player.id,
      tileId,
      text: `🫥 ${player.name} kann sich ${tile.name} nicht leisten — ab in die Auktion.`,
    });
    startAuction(clone, events, tileId);
  }
}

function resolveTile(clone: EngineState, events: GameEvent[], player: PlayerState, diceSum: number): void {
  clone.phase = "awaiting-end"; // Default; Branches überschreiben bei Bedarf.
  const tile = getTile(player.position);

  if (isOwnable(tile)) {
    const own = clone.properties[tile.id];
    if (!own.ownerId) {
      offerUnownedProperty(clone, events, player, tile.id);
    } else if (own.ownerId !== player.id && !own.mortgaged) {
      const owner = mustPlayer(clone, own.ownerId);
      if (owner.inJail) {
        // Wer in U-Haft sitzt, kassiert keine Miete (Hausregel).
        emit(clone, events, {
          type: "info",
          playerId: player.id,
          tileId: tile.id,
          text: `🚔 ${owner.name} sitzt in U-Haft — kein Mieteinzug. ${player.name} wohnt gratis.`,
        });
      } else {
        const rent = computeRent(clone, tile.id, diceSum);
        if (rent > 0 && chargePlayer(clone, events, player, owner.id, rent, `Miete für ${tile.name}`)) {
          emit(clone, events, {
            type: "rent",
            playerId: player.id,
            tileId: tile.id,
            amount: rent,
            text: `🏠 ${player.name} überweist ${formatMoney(rent)} Miete an ${owner.name}. Passive income, Baby.`,
          });
        }
      }
    }
    return;
  }

  switch (tile.type) {
    case "tax":
      if (chargePlayer(clone, events, player, null, tile.amount, tile.name, true)) {
        emit(clone, events, {
          type: "tax",
          playerId: player.id,
          tileId: tile.id,
          amount: tile.amount,
          text: clone.houseRules.freeParkingJackpot
            ? `🧾 ${tile.name}: ${player.name} zahlt ${formatMoney(tile.amount)} — ab in die Sylt-Kasse. 🏖️`
            : `🧾 ${tile.name}: ${player.name} zahlt ${formatMoney(tile.amount)}. Das Finanzamt dankt.`,
        });
      }
      break;
    case "card":
      drawCard(clone, events, player, tile.deck, diceSum);
      break;
    case "go-to-jail":
      sendToJail(clone, events, player, `🚔 Cum-Ex aufgeflogen! ${player.name} geht in U-Haft. Kein Gehalt, kein Mitleid.`);
      break;
    case "free-parking":
      // Hausregel: Wer auf Sylt landet, räumt den gesamten Topf ab.
      if (clone.houseRules.freeParkingJackpot && clone.syltPot > 0) {
        const winnings = clone.syltPot;
        clone.syltPot = 0;
        player.cash += winnings;
        emit(clone, events, {
          type: "free-parking",
          playerId: player.id,
          tileId: tile.id,
          amount: winnings,
          text: `🏖️ Sylt-Jackpot! ${player.name} räumt die Urlaubskasse ab: ${formatMoney(winnings)}. Champagner-Frühstück geht aufs Haus.`,
        });
      }
      break;
    default:
      // go / jail (nur zu Besuch): nichts (klassische Regeln).
      break;
  }
}

/* ------------------------------------------------------------------ */
/* Cards                                                               */
/* ------------------------------------------------------------------ */

const JOKER_INDEX: Record<CardDeck, number> = {
  hustle: HUSTLE_CARDS.findIndex((c) => c.effect.kind === "jail-free"),
  linkedin: LINKEDIN_CARDS.findIndex((c) => c.effect.kind === "jail-free"),
};

/** Joker zurück in ein Deck legen (unten), wenn er benutzt/abgegeben wurde. */
function reinsertJoker(clone: EngineState): void {
  if (!clone.decks.hustle.includes(JOKER_INDEX.hustle)) {
    clone.decks.hustle.push(JOKER_INDEX.hustle);
  } else if (!clone.decks.linkedin.includes(JOKER_INDEX.linkedin)) {
    clone.decks.linkedin.push(JOKER_INDEX.linkedin);
  }
}

function repairBill(state: GameState, playerId: string, perHouse: number, perHotel: number): number {
  let houses = 0;
  let hotels = 0;
  for (const tile of BOARD) {
    if (tile.type !== "street") continue;
    const own = state.properties[tile.id];
    if (!own || own.ownerId !== playerId) continue;
    if (own.houses === 5) hotels += 1;
    else houses += own.houses;
  }
  return houses * perHouse + hotels * perHotel;
}

function drawCard(
  clone: EngineState,
  events: GameEvent[],
  player: PlayerState,
  deck: CardDeck,
  diceSum: number
): void {
  const pile = clone.decks[deck];
  if (pile.length === 0) {
    emit(clone, events, { type: "info", text: "🃏 Deck leer — der Praktikant mischt nach." });
    return;
  }
  const idx = pile.shift()!;
  const card = DECKS[deck][idx];

  let amount: number | undefined;
  if (card.effect.kind === "money") amount = card.effect.amount;
  if (card.effect.kind === "repairs") {
    amount = -repairBill(clone, player.id, card.effect.perHouse, card.effect.perHotel);
  }
  if (card.effect.kind === "money-from-each") {
    const others = clone.players.filter((p) => p.id !== player.id && !p.bankrupt).length;
    amount = card.effect.amount * others;
  }

  emit(clone, events, {
    type: "card",
    playerId: player.id,
    tileId: player.position,
    amount,
    card: { deck: card.deck, text: card.text, icon: card.icon },
    text: `${card.icon} ${player.name} zieht: ${card.text}`,
  });

  if (card.effect.kind === "jail-free") {
    // Wird gehalten und erst beim Einsatz wieder unten ins Deck gelegt.
    player.getOutOfJailCards += 1;
  } else {
    pile.push(idx);
  }

  applyCardEffect(clone, events, player, card.effect, diceSum);
}

function applyCardEffect(
  clone: EngineState,
  events: GameEvent[],
  player: PlayerState,
  effect: CardEffect,
  diceSum: number
): void {
  switch (effect.kind) {
    case "money":
      if (effect.amount >= 0) player.cash += effect.amount;
      else chargePlayer(clone, events, player, null, -effect.amount, "Karten-Pech", true);
      break;

    case "move-to":
      teleportForward(clone, events, player, effect.tileId, effect.collectGo);
      resolveTile(clone, events, player, diceSum);
      break;

    case "move-rel": {
      const dest = (((player.position + effect.offset) % BOARD_SIZE) + BOARD_SIZE) % BOARD_SIZE;
      // Rückwärts gibt es NIE Gehalt; vorwärts nur beim Passieren/Landen auf GO.
      if (effect.offset > 0 && player.position + effect.offset >= BOARD_SIZE) {
        grantSalary(clone, events, player);
      }
      player.position = dest;
      emitMove(clone, events, player);
      resolveTile(clone, events, player, diceSum);
      break;
    }

    case "goto-jail":
      sendToJail(clone, events, player, `🚔 ${player.name} geht direkt in die U-Haft. Ohne Gehalt. Ohne Gnade.`);
      break;

    case "jail-free":
      // Bereits in drawCard gehalten.
      break;

    case "repairs": {
      const bill = repairBill(clone, player.id, effect.perHouse, effect.perHotel);
      if (bill > 0 && chargePlayer(clone, events, player, null, bill, "Sanierungskosten", true)) {
        emit(clone, events, {
          type: "info",
          playerId: player.id,
          amount: -bill,
          text: `🏗️ Handwerker-Rechnung: ${player.name} zahlt ${formatMoney(bill)}.`,
        });
      }
      break;
    }

    case "money-from-each": {
      for (const other of clone.players) {
        if (other.id === player.id || other.bankrupt) continue;
        if (effect.amount >= 0) {
          if (chargePlayer(clone, events, other, player.id, effect.amount, `Tribut an ${player.name}`)) {
            emit(clone, events, {
              type: "info",
              playerId: other.id,
              amount: effect.amount,
              text: `💸 ${other.name} überweist ${formatMoney(effect.amount)} an ${player.name}.`,
            });
          }
        } else if (chargePlayer(clone, events, player, other.id, -effect.amount, `Auszahlung an ${other.name}`)) {
          emit(clone, events, {
            type: "info",
            playerId: player.id,
            amount: effect.amount,
            text: `💸 ${player.name} überweist ${formatMoney(-effect.amount)} an ${other.name}.`,
          });
        }
      }
      break;
    }

    case "nearest": {
      const ids = effect.of === "station" ? STATION_IDS : UTILITY_IDS;
      const dest = ids.find((id) => id > player.position) ?? ids[0];
      teleportForward(clone, events, player, dest, true);
      const tile = getTile(dest);
      if (!isOwnable(tile)) break; // defensive, kann nicht passieren
      const own = clone.properties[dest];
      if (!own.ownerId) {
        offerUnownedProperty(clone, events, player, dest);
      } else if (own.ownerId !== player.id && !own.mortgaged) {
        const owner = mustPlayer(clone, own.ownerId);
        if (owner.inJail) {
          // Wer in U-Haft sitzt, kassiert keine (Sonder-)Miete (Hausregel).
          emit(clone, events, {
            type: "info",
            playerId: player.id,
            tileId: dest,
            text: `🚔 ${owner.name} sitzt in U-Haft — keine Sondermiete. ${player.name} kommt gratis davon.`,
          });
          break;
        }
        let rent: number;
        if (effect.of === "station") {
          rent = computeRent(clone, dest, 0) * effect.rentMultiplier;
        } else {
          const fresh: [number, number] = [rollDie(clone), rollDie(clone)];
          clone.dice = fresh;
          emit(clone, events, {
            type: "roll",
            playerId: player.id,
            dice: fresh,
            text: `🎲 ${player.name} würfelt für die Rechnung: ${fresh[0]} + ${fresh[1]}.`,
          });
          rent = (fresh[0] + fresh[1]) * effect.rentMultiplier;
        }
        if (chargePlayer(clone, events, player, owner.id, rent, `Miete für ${tile.name}`)) {
          emit(clone, events, {
            type: "rent",
            playerId: player.id,
            tileId: dest,
            amount: rent,
            text: `🏠 ${player.name} zahlt ${formatMoney(rent)} Sondermiete an ${owner.name}. Autsch.`,
          });
        }
      }
      break;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Auction                                                             */
/* ------------------------------------------------------------------ */

function startAuction(clone: EngineState, events: GameEvent[], tileId: number): void {
  const idx = clone.players.findIndex((p) => p.id === clone.currentPlayerId);
  const order: string[] = [];
  for (let i = 1; i <= clone.players.length; i++) {
    const p = clone.players[(idx + i) % clone.players.length];
    if (!p.bankrupt) order.push(p.id);
  }
  const tile = getTile(tileId);
  clone.auction = {
    tileId,
    highestBid: 0,
    highestBidderId: null,
    activeIds: order,
    turnId: order[0],
  } satisfies AuctionState;
  clone.phase = "auction";
  emit(clone, events, {
    type: "auction-start",
    tileId,
    text: `🔨 ${tile.name} kommt unter den Hammer! Mindestgebot: ${formatMoney(MIN_BID_INCREMENT)}.`,
  });
}

function nextBidder(a: AuctionState, afterId: string): string {
  const i = a.activeIds.indexOf(afterId);
  return a.activeIds[(i + 1) % a.activeIds.length];
}

function finishAuction(clone: EngineState, events: GameEvent[], winnerId: string | null): void {
  const a = clone.auction;
  if (!a) return;
  clone.auction = null;
  clone.phase = "awaiting-end";
  const tile = getTile(a.tileId);
  if (winnerId) {
    const winner = mustPlayer(clone, winnerId);
    clone.properties[a.tileId].ownerId = winnerId;
    emit(clone, events, {
      type: "auction-won",
      playerId: winnerId,
      tileId: a.tileId,
      amount: a.highestBid,
      text: `🔨 Zum Ersten, zum Zweiten — VERKAUFT! ${winner.name} schnappt sich ${tile.name} für ${formatMoney(a.highestBid)}.`,
    });
    chargePlayer(clone, events, winner, null, a.highestBid, `Auktion: ${tile.name}`);
  } else {
    emit(clone, events, {
      type: "info",
      tileId: a.tileId,
      text: `🥱 Keine Gebote — ${tile.name} bleibt bei der Bank. Null Risk-Appetite hier.`,
    });
  }
}

/* ------------------------------------------------------------------ */
/* Turn flow                                                           */
/* ------------------------------------------------------------------ */

function advanceTurn(clone: EngineState, events: GameEvent[]): void {
  const idx = clone.players.findIndex((p) => p.id === clone.currentPlayerId);
  for (let i = 1; i <= clone.players.length; i++) {
    const cand = clone.players[(idx + i) % clone.players.length];
    if (!cand.bankrupt) {
      clone.currentPlayerId = cand.id;
      break;
    }
  }
  clone.dice = null;
  clone.doublesCount = 0;
  clone.turn += 1;
  clone.phase = "awaiting-roll";
  const next = mustPlayer(clone, clone.currentPlayerId);
  emit(clone, events, {
    type: "turn",
    playerId: next.id,
    text: next.inJail
      ? `👉 ${next.name} ist dran — aus der U-Haft heraus. Awkward.`
      : `👉 ${next.name} ist dran. Let's get this Brot.`,
  });
}

/* ------------------------------------------------------------------ */
/* Trades                                                              */
/* ------------------------------------------------------------------ */

function tradeSideError(state: GameState, side: TradeSide, owner: PlayerState): string | null {
  if (!Number.isInteger(side.cash) || side.cash < 0) return "Krummer Cash-Betrag im Deal.";
  if (side.cash > owner.cash) return `${owner.name} hat nicht genug Cash für den Deal.`;
  if (!Number.isInteger(side.jailCards) || side.jailCards < 0 || side.jailCards > owner.getOutOfJailCards) {
    return `${owner.name} hat nicht so viele Joker.`;
  }
  if (!Array.isArray(side.properties)) return "Ungültige Asset-Liste.";
  if (new Set(side.properties).size !== side.properties.length) return "Doppelte Assets im Deal.";
  for (const tileId of side.properties) {
    const tile = tileOrNull(tileId);
    if (!tile || !isOwnable(tile)) return "Ungültiges Asset im Deal.";
    const own = state.properties[tileId];
    if (!own || own.ownerId !== owner.id) return `${tile.name} gehört nicht ${owner.name}.`;
    if (tile.type === "street" && groupHasHouses(state, tile.group)) {
      return `${tile.name}: erst alle Gebäude in der Gruppe verkaufen.`;
    }
  }
  return null;
}

function tradeError(state: GameState, trade: Omit<TradeOffer, "id">): string | null {
  const from = playerOf(state, trade.fromId);
  const to = playerOf(state, trade.toId);
  if (!from || !to) return "Deal-Partner nicht gefunden.";
  if (from.id === to.id) return "Mit dir selbst dealen? Cringe.";
  if (from.bankrupt || to.bankrupt) return "Insolvente Parteien dealen nicht mehr.";
  return tradeSideError(state, trade.offer, from) ?? tradeSideError(state, trade.request, to);
}

function executeTrade(clone: EngineState, events: GameEvent[], trade: TradeOffer): void {
  const from = mustPlayer(clone, trade.fromId);
  const to = mustPlayer(clone, trade.toId);
  from.cash += trade.request.cash - trade.offer.cash;
  to.cash += trade.offer.cash - trade.request.cash;
  for (const tileId of trade.offer.properties) clone.properties[tileId].ownerId = to.id;
  for (const tileId of trade.request.properties) clone.properties[tileId].ownerId = from.id;
  from.getOutOfJailCards += trade.request.jailCards - trade.offer.jailCards;
  to.getOutOfJailCards += trade.offer.jailCards - trade.request.jailCards;
  emit(clone, events, {
    type: "trade-accepted",
    playerId: to.id,
    text: `✅ Deal closed! ${from.name} ↔ ${to.name}. Win-win (sagt zumindest einer).`,
  });
}

/* ------------------------------------------------------------------ */
/* Bankruptcy                                                          */
/* ------------------------------------------------------------------ */

function liquidateBuildings(clone: EngineState, player: PlayerState): number {
  let proceeds = 0;
  for (const tile of BOARD) {
    if (tile.type !== "street") continue;
    const own = clone.properties[tile.id];
    if (!own || own.ownerId !== player.id || own.houses === 0) continue;
    const units = own.houses === 5 ? 5 : own.houses;
    proceeds += (units * tile.houseCost) / 2;
    if (own.houses === 5) clone.hotelsRemaining += 1;
    else clone.housesRemaining += own.houses;
    own.houses = 0;
  }
  player.cash += proceeds;
  return proceeds;
}

function doBankruptcy(clone: EngineState, events: GameEvent[], player: PlayerState): void {
  const debt = clone.debt!;
  const creditor = debt.creditorId ? mustPlayer(clone, debt.creditorId) : null;

  // 1) Gebäude an die Bank verkaufen (halber Preis) — Erlös fließt mit.
  liquidateBuildings(clone, player);

  // 2) Assets übertragen bzw. an die Bank zurückgeben.
  if (creditor) {
    creditor.cash += player.cash;
    creditor.getOutOfJailCards += player.getOutOfJailCards;
    for (const tile of BOARD) {
      if (!isOwnable(tile)) continue;
      const own = clone.properties[tile.id];
      if (own?.ownerId === player.id) own.ownerId = creditor.id; // beliehen bleibt beliehen
    }
  } else {
    for (const tile of BOARD) {
      if (!isOwnable(tile)) continue;
      const own = clone.properties[tile.id];
      if (own?.ownerId === player.id) {
        own.ownerId = null;
        own.mortgaged = false;
        own.houses = 0;
      }
    }
    for (let i = 0; i < player.getOutOfJailCards; i++) reinsertJoker(clone);
  }

  player.cash = 0;
  player.getOutOfJailCards = 0;
  player.bankrupt = true;
  player.inJail = false;
  player.jailTurns = 0;
  clone.debt = null;

  // Offene Deals und geparkte Schulden des Pleitiers aufräumen.
  clone.trades = clone.trades.filter((t) => t.fromId !== player.id && t.toId !== player.id);
  if (clone.pendingDebts?.length) {
    clone.pendingDebts = clone.pendingDebts
      .filter((d) => d.debtorId !== player.id)
      .map((d) => (d.creditorId === player.id ? { ...d, creditorId: debt.creditorId } : d));
  }

  emit(clone, events, {
    type: "bankrupt",
    playerId: player.id,
    text: creditor
      ? `💀 ${player.name} ist insolvent. Das gesamte Portfolio geht an ${creditor.name}. Brutal.`
      : `💀 ${player.name} ist insolvent. Die Bank zieht alles ein. RIP Portfolio.`,
  });

  const alive = clone.players.filter((p) => !p.bankrupt);
  if (alive.length === 1) {
    clone.phase = "game-over";
    clone.winnerId = alive[0].id;
    clone.auction = null;
    clone.pendingDebts = [];
    emit(clone, events, {
      type: "win",
      playerId: alive[0].id,
      text: `🏆 EXIT! ${alive[0].name} gewinnt HUSTLEPOLY. Generational Wealth unlocked. 🦄`,
    });
    return;
  }

  if (clone.currentPlayerId === player.id) {
    advanceTurn(clone, events);
  } else {
    clone.phase = "awaiting-end";
  }
}

/* ------------------------------------------------------------------ */
/* applyAction                                                         */
/* ------------------------------------------------------------------ */

export function applyAction(
  state: GameState,
  playerId: string,
  action: PlayerAction
): { state: GameState; events: GameEvent[] } {
  const clone = structuredClone(state) as EngineState;
  const events: GameEvent[] = [];

  const player = playerOf(clone, playerId);
  if (!player) throw new GameError("Du bist nicht in diesem Spiel, Bro.");
  if (clone.phase === "game-over") throw new GameError("Das Spiel ist vorbei — der Exit ist durch.");
  if (player.bankrupt) throw new GameError("Du bist insolvent — nur noch Zuschauer-Modus.");

  switch (action.type) {
    /* ------------------------------ roll ------------------------------ */
    case "roll": {
      requireCurrent(clone, playerId);
      if (clone.phase !== "awaiting-roll") throw new GameError("Gewürfelt wird nur am Zuganfang.");
      if (player.inJail) {
        throw new GameError("Du sitzt in U-Haft — Kaution zahlen, Joker ziehen oder den Pasch versuchen.");
      }
      const d1 = rollDie(clone);
      const d2 = rollDie(clone);
      clone.dice = [d1, d2];
      const isDouble = d1 === d2;
      emit(clone, events, {
        type: "roll",
        playerId,
        dice: [d1, d2],
        text: `🎲 ${player.name} würfelt ${d1} + ${d2}${isDouble ? " — PASCH!" : ""}.`,
      });
      if (isDouble) {
        clone.doublesCount += 1;
        if (clone.doublesCount >= 3) {
          emit(clone, events, {
            type: "jail",
            playerId,
            text: `🚨 Dreimal Pasch — das war zu greedy. Die BaFin schaut genauer hin …`,
          });
          sendToJail(clone, events, player, `🚔 ${player.name} wandert in die U-Haft. Kein Gehalt, kein Mitleid.`);
          break;
        }
      } else {
        clone.doublesCount = 0;
      }
      moveBy(clone, events, player, d1 + d2);
      resolveTile(clone, events, player, d1 + d2);
      break;
    }

    /* ------------------------------ buy ------------------------------- */
    case "buy": {
      requireCurrent(clone, playerId);
      if (clone.phase !== "awaiting-buy") throw new GameError("Gerade steht nichts zum Kauf.");
      const tile = getTile(player.position);
      if (!isOwnable(tile)) throw new GameError("Das Feld kann man nicht kaufen.");
      const own = clone.properties[tile.id];
      if (own.ownerId) throw new GameError("Schon vergeben — der Markt ist effizient.");
      if (player.cash < tile.price) throw new GameError("Zu wenig Cash, Bro.");
      player.cash -= tile.price;
      own.ownerId = playerId;
      clone.phase = "awaiting-end";
      emit(clone, events, {
        type: "buy",
        playerId,
        tileId: tile.id,
        amount: tile.price,
        text: `🤝 ${player.name} kauft ${tile.name} für ${formatMoney(tile.price)}. Assets, Bro!`,
      });
      break;
    }

    /* ---------------------------- pass-buy ---------------------------- */
    case "pass-buy": {
      requireCurrent(clone, playerId);
      if (clone.phase !== "awaiting-buy") throw new GameError("Gerade steht nichts zum Kauf.");
      if (!clone.houseRules.mayDecline) {
        throw new GameError("Ablehnen ist in dieser Runde nicht erlaubt — kaufen oder Auktion.");
      }
      const tile = getTile(player.position);
      clone.phase = "awaiting-end";
      emit(clone, events, {
        type: "info",
        playerId,
        tileId: tile.id,
        text: `🙅 ${player.name} lehnt ${tile.name} ab — bleibt bei der Bank.`,
      });
      break;
    }

    /* --------------------------- decline-buy -------------------------- */
    case "decline-buy": {
      requireCurrent(clone, playerId);
      if (clone.phase !== "awaiting-buy") throw new GameError("Gerade steht nichts zum Kauf.");
      const tile = getTile(player.position);
      emit(clone, events, {
        type: "info",
        playerId,
        tileId: tile.id,
        text: `🔨 ${player.name} schickt ${tile.name} in die Auktion.`,
      });
      startAuction(clone, events, tile.id);
      break;
    }

    /* --------------------------- auction-bid -------------------------- */
    case "auction-bid": {
      const a = clone.auction;
      if (clone.phase !== "auction" || !a) throw new GameError("Keine Auktion am Laufen.");
      if (a.turnId !== playerId) throw new GameError("Der Auktionator schaut gerade jemand anderen an.");
      if (!Number.isInteger(action.amount)) throw new GameError("Krumme Beträge nimmt der Auktionator nicht.");
      if (action.amount < a.highestBid + MIN_BID_INCREMENT) {
        throw new GameError(`Mindestens ${formatMoney(a.highestBid + MIN_BID_INCREMENT)} bieten.`);
      }
      if (action.amount > player.cash) throw new GameError("Mehr bieten als Cash? Nicht bei dieser Auktion.");
      a.highestBid = action.amount;
      a.highestBidderId = playerId;
      emit(clone, events, {
        type: "auction-bid",
        playerId,
        tileId: a.tileId,
        amount: action.amount,
        text: `💰 ${player.name} bietet ${formatMoney(action.amount)}.`,
      });
      if (a.activeIds.length === 1) finishAuction(clone, events, playerId);
      else a.turnId = nextBidder(a, playerId);
      break;
    }

    /* --------------------------- auction-pass ------------------------- */
    case "auction-pass": {
      const a = clone.auction;
      if (clone.phase !== "auction" || !a) throw new GameError("Keine Auktion am Laufen.");
      if (a.turnId !== playerId) throw new GameError("Der Auktionator schaut gerade jemand anderen an.");
      const successor = nextBidder(a, playerId);
      a.activeIds = a.activeIds.filter((id) => id !== playerId);
      emit(clone, events, {
        type: "auction-pass",
        playerId,
        tileId: a.tileId,
        text: `🙅 ${player.name} ist raus aus der Auktion.`,
      });
      if (a.activeIds.length === 0) {
        finishAuction(clone, events, null);
      } else if (a.activeIds.length === 1 && a.highestBid > 0) {
        finishAuction(clone, events, a.highestBidderId ?? a.activeIds[0]);
      } else {
        a.turnId = successor;
      }
      break;
    }

    /* ----------------------------- end-turn --------------------------- */
    case "end-turn": {
      requireCurrent(clone, playerId);
      if (clone.phase !== "awaiting-end") throw new GameError("Der Zug ist noch nicht durch.");
      if (clone.doublesCount > 0 && !player.inJail && !player.bankrupt) {
        clone.phase = "awaiting-roll";
        emit(clone, events, {
          type: "turn",
          playerId,
          text: `🔁 Pasch! ${player.name} legt direkt nach.`,
        });
      } else {
        advanceTurn(clone, events);
      }
      break;
    }

    /* ---------------------------- build-house ------------------------- */
    case "build-house": {
      const err = buildError(clone, playerId, action.tileId);
      if (err) throw new GameError(err);
      const tile = getTile(action.tileId);
      if (tile.type !== "street") throw new GameError("Offices baust du nur auf Straßen.");
      const own = clone.properties[action.tileId];
      own.houses += 1;
      player.cash -= tile.houseCost;
      if (own.houses === 5) {
        clone.hotelsRemaining -= 1;
        clone.housesRemaining += 4;
      } else {
        clone.housesRemaining -= 1;
      }
      emit(clone, events, {
        type: "build",
        playerId,
        tileId: tile.id,
        amount: tile.houseCost,
        text: `🏗️ ${player.name} zieht ein ${BUILDING_LABELS[own.houses]} auf ${tile.name} hoch.`,
      });
      break;
    }

    /* ---------------------------- sell-house -------------------------- */
    case "sell-house": {
      const err = sellError(clone, playerId, action.tileId);
      if (err) throw new GameError(err);
      const tile = getTile(action.tileId);
      if (tile.type !== "street") throw new GameError("Hier steht nichts zum Verkaufen.");
      const own = clone.properties[action.tileId];
      const refund = Math.floor(tile.houseCost / 2);
      if (own.houses === 5) {
        clone.hotelsRemaining += 1;
        clone.housesRemaining -= 4;
      } else {
        clone.housesRemaining += 1;
      }
      own.houses -= 1;
      player.cash += refund;
      emit(clone, events, {
        type: "sell",
        playerId,
        tileId: tile.id,
        amount: refund,
        text: `📉 ${player.name} verkauft Bausubstanz auf ${tile.name} für ${formatMoney(refund)}. Downsizing.`,
      });
      break;
    }

    /* ----------------------------- mortgage --------------------------- */
    case "mortgage": {
      const err = mortgageErrorOf(clone, playerId, action.tileId);
      if (err) throw new GameError(err);
      const tile = getTile(action.tileId);
      if (!isOwnable(tile)) throw new GameError("Das Feld kann man nicht beleihen.");
      const value = mortgageValue(tile.price);
      clone.properties[action.tileId].mortgaged = true;
      player.cash += value;
      emit(clone, events, {
        type: "mortgage",
        playerId,
        tileId: tile.id,
        amount: value,
        text: `🏦 ${player.name} beleiht ${tile.name} für ${formatMoney(value)}. Leverage!`,
      });
      break;
    }

    /* ---------------------------- unmortgage -------------------------- */
    case "unmortgage": {
      const err = unmortgageErrorOf(clone, playerId, action.tileId);
      if (err) throw new GameError(err);
      const tile = getTile(action.tileId);
      if (!isOwnable(tile)) throw new GameError("Das Feld kann man nicht beleihen.");
      const cost = unmortgageCost(tile.price);
      clone.properties[action.tileId].mortgaged = false;
      player.cash -= cost;
      emit(clone, events, {
        type: "unmortgage",
        playerId,
        tileId: tile.id,
        amount: cost,
        text: `💳 ${player.name} löst die Hypothek auf ${tile.name} ab (${formatMoney(cost)}). Deleveraging.`,
      });
      break;
    }

    /* ----------------------------- jail-pay --------------------------- */
    case "jail-pay": {
      requireCurrent(clone, playerId);
      if (clone.phase !== "awaiting-roll" || !player.inJail) {
        throw new GameError("Kaution zahlt man nur in U-Haft, am Zuganfang.");
      }
      if (player.cash < JAIL_FINE) {
        throw new GameError(`Keine ${formatMoney(JAIL_FINE)} flüssig — verkauf was oder versuch den Pasch.`);
      }
      player.cash -= JAIL_FINE;
      if (clone.houseRules.freeParkingJackpot) clone.syltPot += JAIL_FINE; // sonst: an die Bank
      player.inJail = false;
      player.jailTurns = 0;
      emit(clone, events, {
        type: "jail",
        playerId,
        amount: JAIL_FINE,
        text: clone.houseRules.freeParkingJackpot
          ? `💸 ${player.name} zahlt ${formatMoney(JAIL_FINE)} Kaution — direkt in die Sylt-Kasse. Money talks, Bro.`
          : `💸 ${player.name} zahlt ${formatMoney(JAIL_FINE)} Kaution. Money talks, Bro.`,
      });
      // Danach ganz normal würfeln (Phase bleibt awaiting-roll).
      break;
    }

    /* ---------------------------- jail-card ---------------------------- */
    case "jail-card": {
      requireCurrent(clone, playerId);
      if (clone.phase !== "awaiting-roll" || !player.inJail) {
        throw new GameError("Den Joker spielst du nur in U-Haft, am Zuganfang.");
      }
      if (player.getOutOfJailCards < 1) throw new GameError("Kein Strafverteidiger-Joker im Portfolio.");
      player.getOutOfJailCards -= 1;
      reinsertJoker(clone);
      player.inJail = false;
      player.jailTurns = 0;
      emit(clone, events, {
        type: "jail-free",
        playerId,
        text: `⚖️ ${player.name} spielt den Strafverteidiger-Joker. Verfahren eingestellt.`,
      });
      break;
    }

    /* ---------------------------- jail-roll ---------------------------- */
    case "jail-roll": {
      requireCurrent(clone, playerId);
      if (clone.phase !== "awaiting-roll" || !player.inJail) {
        throw new GameError("Den Pasch versuchst du nur in U-Haft, am Zuganfang.");
      }
      const d1 = rollDie(clone);
      const d2 = rollDie(clone);
      clone.dice = [d1, d2];
      emit(clone, events, {
        type: "roll",
        playerId,
        dice: [d1, d2],
        text: `🎲 ${player.name} würfelt in der Zelle: ${d1} + ${d2}.`,
      });
      if (d1 === d2) {
        player.inJail = false;
        player.jailTurns = 0;
        // Pasch zum Rauskommen zählt NICHT als Pasch für einen Extra-Wurf.
        emit(clone, events, {
          type: "jail",
          playerId,
          text: `🔓 PASCH! ${player.name} ist frei. Der Anwalt postet es direkt auf LinkedIn.`,
        });
        moveBy(clone, events, player, d1 + d2);
        resolveTile(clone, events, player, d1 + d2);
      } else {
        player.jailTurns += 1;
        if (player.jailTurns >= MAX_JAIL_TURNS) {
          player.inJail = false;
          player.jailTurns = 0;
          emit(clone, events, {
            type: "jail",
            playerId,
            amount: JAIL_FINE,
            text: `🔓 Dritter Fehlversuch: ${player.name} MUSS ${formatMoney(JAIL_FINE)} Kaution zahlen und zieht.`,
          });
          // Kaution VOR der Feld-Auflösung einziehen — sonst entscheidet
          // awaiting-buy vs. Auktion mit Cash, der schon verplant ist.
          // Reicht der Cash nicht, parkt chargePlayer die Schuld (Phase ist
          // noch awaiting-roll) und die Schulden-Maschine aktiviert sie später.
          if (chargePlayer(clone, events, player, null, JAIL_FINE, "Kaution", true)) {
            emit(clone, events, {
              type: "jail",
              playerId,
              amount: JAIL_FINE,
              text: `💸 Kaution (${formatMoney(JAIL_FINE)}) ist raus. Teurer Ausflug.`,
            });
          }
          moveBy(clone, events, player, d1 + d2);
          resolveTile(clone, events, player, d1 + d2);
        } else {
          clone.phase = "awaiting-end";
          emit(clone, events, {
            type: "jail",
            playerId,
            text: `🔒 Kein Pasch — ${player.name} bleibt sitzen (${player.jailTurns}/${MAX_JAIL_TURNS}).`,
          });
        }
      }
      break;
    }

    /* --------------------------- trade-propose ------------------------- */
    case "trade-propose": {
      const draft = structuredClone(action.offer);
      if (draft.fromId !== playerId) throw new GameError("Du kannst nur eigene Deals pitchen.");
      const openCount = clone.trades.filter((t) => t.fromId === playerId).length;
      if (openCount >= 3) throw new GameError("Max. 3 offene Deals pro Bro — erst die Pipeline aufräumen.");
      const err = tradeError(clone, draft);
      if (err) throw new GameError(err);
      // Trade EXPLIZIT zusammenbauen: ein gespreadetes `draft` könnte zur
      // Laufzeit eine geschmuggelte `id` mitbringen und damit fremde Deals
      // kollidieren lassen — die ID vergibt immer die Engine.
      const trade: TradeOffer = {
        id: `deal-${clone.nextEventId}`,
        fromId: draft.fromId,
        toId: draft.toId,
        offer: {
          cash: draft.offer.cash,
          properties: [...draft.offer.properties],
          jailCards: draft.offer.jailCards,
        },
        request: {
          cash: draft.request.cash,
          properties: [...draft.request.properties],
          jailCards: draft.request.jailCards,
        },
      };
      clone.trades.push(trade);
      const to = mustPlayer(clone, trade.toId);
      emit(clone, events, {
        type: "trade-proposed",
        playerId,
        text: `📬 ${player.name} pitcht ${to.name} einen Deal. „Lass uns synergien heben.“`,
      });
      break;
    }

    /* --------------------------- trade-respond ------------------------- */
    case "trade-respond": {
      const trade = clone.trades.find((t) => t.id === action.tradeId);
      if (!trade) throw new GameError("Den Deal gibt es nicht (mehr).");
      if (trade.toId !== playerId) throw new GameError("Der Deal liegt nicht auf deinem Tisch.");
      clone.trades = clone.trades.filter((t) => t.id !== trade.id);
      const from = mustPlayer(clone, trade.fromId);
      if (!action.accept) {
        emit(clone, events, {
          type: "trade-declined",
          playerId,
          text: `❌ ${player.name} lehnt ${from.name}s Deal ab. „Passt nicht zur Strategie.“`,
        });
        break;
      }
      // Beim Accept ALLES neu validieren — die Welt hat sich evtl. gedreht.
      const err = tradeError(clone, trade);
      if (err) {
        emit(clone, events, {
          type: "trade-declined",
          playerId,
          text: `❌ Deal geplatzt: ${err}`,
        });
        break;
      }
      executeTrade(clone, events, trade);
      break;
    }

    /* ---------------------------- trade-cancel ------------------------- */
    case "trade-cancel": {
      const trade = clone.trades.find((t) => t.id === action.tradeId);
      if (!trade) throw new GameError("Den Deal gibt es nicht (mehr).");
      if (trade.fromId !== playerId) throw new GameError("Nur der Anbieter zieht den Deal zurück.");
      clone.trades = clone.trades.filter((t) => t.id !== trade.id);
      emit(clone, events, {
        type: "trade-cancelled",
        playerId,
        text: `🗑️ ${player.name} zieht den Deal zurück. „Marktlage hat sich geändert.“`,
      });
      break;
    }

    /* ----------------------------- bankrupt ---------------------------- */
    case "bankrupt": {
      if (clone.phase !== "awaiting-debt" || !clone.debt) {
        throw new GameError("Insolvenz meldest du nur in der Schulden-Phase an.");
      }
      if (clone.debt.debtorId !== playerId) throw new GameError("Du bist hier nicht der Schuldner.");
      doBankruptcy(clone, events, player);
      break;
    }

    default: {
      // Exhaustiveness-Check — TypeScript meckert, wenn ein Action-Typ fehlt.
      const _exhaustive: never = action;
      throw new GameError(`Unbekannte Aktion: ${JSON.stringify(_exhaustive)}`);
    }
  }

  // Zentrale Schulden-Maschine: auto-settle + geparkte Schulden aktivieren.
  // (Cast: TS sieht die Phase-Mutation in doBankruptcy nicht und narrowt sonst falsch.)
  if ((clone.phase as GamePhase) !== "game-over") processDebts(clone, events);

  return { state: clone, events };
}
