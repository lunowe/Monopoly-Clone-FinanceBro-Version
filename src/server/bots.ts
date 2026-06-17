/**
 * HUSTLEPOLY — Bot-Hirn (KI-Mitspieler)
 * =====================================
 * Reine Entscheidungslogik für server-gesteuerte Mitspieler. Bekommt den
 * (server-autoritativen) GameState und liefert legale PlayerActions zurück —
 * der Server wendet sie über dieselbe Pure-Engine an wie menschliche Aktionen.
 *
 * Drei Stufen (schwach → stark):
 *   - praktikant         : kauft drauflos, baut/handelt nie. Beatable.
 *   - analyst            : ROI-Käufe, Cash-Puffer, baut Monopole aus,
 *                          bietet Auktionen nach Wert, schlauer Knast/Schulden.
 *   - portfolio-manager  : wie Analyst + proaktive Trade-Pitches (nur an
 *                          Menschen), Denial-Bidding, aggressiverer Ausbau.
 *
 * WICHTIG: Wird von tsx ausgeführt — NUR relative Imports. Math.random() ist
 * hier erlaubt (Server, nicht die deterministische Engine).
 *
 * Architektur wie im Smoke-Test: jede Entscheidung liefert eine PRIORISIERTE
 * Liste von Kandidaten-Aktionen; der Treiber versucht sie der Reihe nach. Die
 * LETZTE Aktion ist immer garantiert legal (end-turn / auction-pass / bankrupt
 * / roll), damit das Spiel nie hängenbleibt.
 */
import {
  BOARD,
  GROUPS,
  getStreetsOfGroup,
  getTile,
  unmortgageCost,
} from "../lib/board";
import {
  canBuildHouse,
  canMortgage,
  canUnmortgage,
  countOwnedInGroup,
  ownsFullGroup,
} from "../lib/engine";
import {
  JAIL_FINE,
  MIN_BID_INCREMENT,
  type BotLevel,
  type ColorGroup,
  type GameState,
  type PlayerAction,
  type PlayerState,
  type TradeOffer,
} from "../lib/types";

/* ------------------------------------------------------------------ */
/* Namens-Pool für neue Bots                                           */
/* ------------------------------------------------------------------ */

export const BOT_NAMES: string[] = [
  "Wolf von Mainhattan",
  "Chad Kapital",
  "Lina Leverage",
  "Hedge-Hilde",
  "Crypto-Kevin",
  "Bonus-Bernd",
  "Yield-Yannick",
  "Margin-Marie",
  "Dividenden-Dirk",
  "Ponzi-Paula",
];

/* ------------------------------------------------------------------ */
/* Tuning pro Stufe                                                    */
/* ------------------------------------------------------------------ */

/** Cash-Puffer (k€), den der Bot beim freiwilligen Ausgeben hält. */
function cashReserve(level: BotLevel): number {
  if (level === "praktikant") return 0;
  if (level === "analyst") return 150;
  return 220; // portfolio-manager
}

/** Maximale Ausbaustufe (Häuserzahl) je nach freiem Cash. */
function buildCap(level: BotLevel, spare: number): number {
  if (level === "analyst") return spare > 450 ? 4 : 3;
  // portfolio-manager: skaliert bis zum UNICORN-HQ, wenn dick Cash da ist.
  if (spare > 350) return 5;
  if (spare > 180) return 4;
  return 3;
}

/* ------------------------------------------------------------------ */
/* Kleine Helfer                                                       */
/* ------------------------------------------------------------------ */

function me(g: GameState, id: string): PlayerState | undefined {
  return g.players.find((p) => p.id === id);
}

function priceOf(tileId: number): number {
  const t = getTile(tileId);
  return "price" in t ? t.price : 0;
}

/** Würde der Kauf/Erwerb dieses Felds dem Spieler ein Monopol vervollständigen? */
function completesMonopoly(g: GameState, ownerId: string, tileId: number): boolean {
  const t = getTile(tileId);
  if (t.type !== "street") return false;
  return countOwnedInGroup(g, ownerId, t.group) === GROUPS[t.group].size - 1;
}

/** Besitzt der Spieler schon mind. ein weiteres Feld dieser Gruppe? */
function hasSynergy(g: GameState, ownerId: string, tileId: number): boolean {
  const t = getTile(tileId);
  if (t.type !== "street") return false;
  return countOwnedInGroup(g, ownerId, t.group) >= 1;
}

/**
 * Strategischer Wert eines Felds AUS SICHT von ownerId (k€): Grundpreis plus
 * Aufschlag, wenn es ein Monopol vervollständigt bzw. eine Gruppe ergänzt.
 * Wird sowohl fürs Annehmen/Geben in Trades als auch für Auktionen genutzt.
 */
function strategicValue(g: GameState, ownerId: string, tileId: number): number {
  const base = priceOf(tileId);
  const t = getTile(tileId);
  if (t.type !== "street") return base; // Bahnhof/Werk: schlicht Grundwert
  const owned = countOwnedInGroup(g, ownerId, t.group);
  const size = GROUPS[t.group].size;
  if (owned >= size - 1) return base * 2.0; // vollendet (fast) ein Monopol
  if (owned >= 1) return base * 1.3; // baut eine Gruppe auf
  return base;
}

/** Wie „heiß" ist das Brett? Viele gegnerische Häuser ⇒ Knast wird attraktiv. */
function boardIsDangerous(g: GameState, myId: string): boolean {
  let opponentHouses = 0;
  let opponentHotels = 0;
  for (const t of BOARD) {
    if (t.type !== "street") continue;
    const own = g.properties[t.id];
    if (!own || !own.ownerId || own.ownerId === myId) continue;
    if (own.houses === 5) opponentHotels += 1;
    else opponentHouses += own.houses;
  }
  return opponentHotels > 0 || opponentHouses >= 8 || g.turn > 45;
}

/* ------------------------------------------------------------------ */
/* Hauptentscheidung                                                   */
/* ------------------------------------------------------------------ */

/**
 * Liefert die priorisierten Kandidaten-Aktionen für `botId`. Leeres Array =
 * der Bot ist gerade nicht am Zug bzw. hat nichts zu entscheiden.
 *
 * Prioritäts-Reihenfolge (deckt sich mit pickBotActor im gameManager):
 *   1. eingehender Trade an mich  2. Schulden  3. Auktion  4. mein Zug
 */
export function decideBotActions(
  g: GameState,
  botId: string,
  level: BotLevel
): PlayerAction[] {
  const my = me(g, botId);
  if (!my || my.bankrupt || g.phase === "game-over") return [];

  // 1) Eingehenden Deal beantworten (egal in welcher Phase).
  const incoming = g.trades.find((t) => t.toId === botId);
  if (incoming) return [respondToTrade(g, botId, level, incoming)];

  // 2) Schulden — nur der Schuldner liquidiert.
  if (g.phase === "awaiting-debt" && g.debt?.debtorId === botId) {
    return debtActions(g, botId);
  }

  // 3) Auktion — nur wer am Bieten ist.
  if (g.phase === "auction" && g.auction?.turnId === botId) {
    return auctionActions(g, botId, level);
  }

  // 4) Alles Weitere nur im eigenen Zug.
  if (g.currentPlayerId !== botId) return [];

  switch (g.phase) {
    case "awaiting-roll":
      return my.inJail ? jailActions(g, botId, level) : [{ type: "roll" }];
    case "awaiting-buy":
      return buyActions(g, botId, level);
    case "awaiting-end":
      return endTurnActions(g, botId, level);
    default:
      return [];
  }
}

/* ------------------------------------------------------------------ */
/* Knast                                                               */
/* ------------------------------------------------------------------ */

function jailActions(g: GameState, botId: string, level: BotLevel): PlayerAction[] {
  const my = me(g, botId)!;

  if (level === "praktikant") {
    // Will einfach raus: Kaution zahlen, sonst Joker, sonst würfeln.
    const out: PlayerAction[] = [];
    if (my.cash >= JAIL_FINE) out.push({ type: "jail-pay" });
    if (my.getOutOfJailCards > 0) out.push({ type: "jail-card" });
    out.push({ type: "jail-roll" });
    return out;
  }

  // Analyst / Portfolio-Manager: bei heißem Brett lieber sitzenbleiben
  // (nur würfeln, nicht zahlen), sonst raus um weiter zu shoppen.
  if (boardIsDangerous(g, botId)) {
    return [{ type: "jail-roll" }];
  }
  const out: PlayerAction[] = [];
  if (my.getOutOfJailCards > 0) out.push({ type: "jail-card" }); // gratis
  else if (my.cash >= JAIL_FINE) out.push({ type: "jail-pay" });
  out.push({ type: "jail-roll" });
  return out;
}

/* ------------------------------------------------------------------ */
/* Kaufen                                                              */
/* ------------------------------------------------------------------ */

function buyActions(g: GameState, botId: string, level: BotLevel): PlayerAction[] {
  const my = me(g, botId)!;
  const tileId = my.position;
  const price = priceOf(tileId);
  const canAfford = my.cash >= price;

  // Kein Direktkauf möglich (nur bei Hausregel mayDecline erreichbar):
  // ablehnen bzw. in die Auktion schicken.
  if (!canAfford) {
    return g.houseRules.mayDecline
      ? [{ type: "pass-buy" }, { type: "decline-buy" }]
      : [{ type: "decline-buy" }];
  }

  if (wantsToBuy(g, botId, level, tileId, price)) {
    return [{ type: "buy" }, { type: "decline-buy" }];
  }

  // Will es zum Nennwert nicht: liegenlassen (mayDecline) bzw. in die
  // Auktion (dort bietet der Bot dann nur bis zu seinem Wert mit).
  return g.houseRules.mayDecline
    ? [{ type: "pass-buy" }, { type: "decline-buy" }]
    : [{ type: "decline-buy" }];
}

function wantsToBuy(
  g: GameState,
  botId: string,
  level: BotLevel,
  tileId: number,
  price: number
): boolean {
  if (level === "praktikant") return true; // schnappt alles, was bezahlbar ist

  const my = me(g, botId)!;
  const after = my.cash - price;
  // Monopol-Vollender immer mitnehmen (auch wenn der Puffer mal leidet).
  if (completesMonopoly(g, botId, tileId)) return true;
  const reserve = cashReserve(level);
  if (after < reserve) return false; // Puffer schützen
  // Synergie/eigenständig wertvoll (Bahnhof/Werk) → kaufen.
  if (hasSynergy(g, botId, tileId)) return true;
  const t = getTile(tileId);
  if (t.type === "station" || t.type === "utility") return true;
  // Isolierte Straße: nur wenn locker Cash da ist.
  return after >= reserve + price * 0.5;
}

/* ------------------------------------------------------------------ */
/* Auktion                                                             */
/* ------------------------------------------------------------------ */

function auctionActions(g: GameState, botId: string, level: BotLevel): PlayerAction[] {
  const a = g.auction!;
  const my = me(g, botId)!;
  const next = a.highestBid + MIN_BID_INCREMENT;
  const price = priceOf(a.tileId);

  if (level === "praktikant") {
    // Selten klein mitbieten, sonst passen (wie der Smoke-Bot).
    if (Math.random() < 0.3 && next <= my.cash && next <= price) {
      return [{ type: "auction-bid", amount: next }, { type: "auction-pass" }];
    }
    return [{ type: "auction-pass" }];
  }

  const maxBid = auctionCeiling(g, botId, level, a.tileId);
  if (next <= my.cash && next <= maxBid) {
    return [{ type: "auction-bid", amount: next }, { type: "auction-pass" }];
  }
  return [{ type: "auction-pass" }];
}

/** Höchstgebot, das der Bot für ein Auktionsfeld zu zahlen bereit ist. */
function auctionCeiling(
  g: GameState,
  botId: string,
  level: BotLevel,
  tileId: number
): number {
  const my = me(g, botId)!;
  const price = priceOf(tileId);
  let ceil = strategicValue(g, botId, tileId); // schon inkl. Monopol-Aufschlag

  if (level === "portfolio-manager") {
    // Denial-Bidding: würde ein GEGNER damit sein Monopol vollenden, treiben
    // wir den Preis bis ~Nennwert hoch (Schaden begrenzen / verteuern).
    for (const p of g.players) {
      if (p.id === botId || p.bankrupt) continue;
      if (completesMonopoly(g, p.id, tileId)) {
        ceil = Math.max(ceil, price * 1.2);
        break;
      }
    }
    // darf für Monopole tief in die Tasche greifen
    return Math.min(my.cash, Math.round(ceil));
  }

  // Analyst: Wert respektieren, aber Cash-Puffer behalten.
  return Math.min(my.cash - cashReserve(level) * 0.5, Math.round(ceil));
}

/* ------------------------------------------------------------------ */
/* Zugende: ausbauen, entschulden-rückgängig, traden, beenden          */
/* ------------------------------------------------------------------ */

function endTurnActions(g: GameState, botId: string, level: BotLevel): PlayerAction[] {
  if (level === "praktikant") return [{ type: "end-turn" }];

  // 1) Hypothek in einer komplett besessenen Gruppe ablösen (um bauen zu können).
  const unm = pickUnmortgage(g, botId, level);
  if (unm !== null) {
    return [{ type: "unmortgage", tileId: unm }, { type: "end-turn" }];
  }

  // 2) Genau EIN Office/HQ hochziehen (der Treiber ruft uns danach erneut auf).
  const build = pickBuild(g, botId, level);
  if (build !== null) {
    return [{ type: "build-house", tileId: build }, { type: "end-turn" }];
  }

  // 3) Portfolio-Manager: einen Deal an einen MENSCHEN pitchen (max. 1 offen).
  if (level === "portfolio-manager") {
    const proposal = pickTradeProposal(g, botId);
    if (proposal) return [proposal, { type: "end-turn" }];
  }

  return [{ type: "end-turn" }];
}

/** Wählt die nächste Hypothek zum Ablösen (nur in komplett besessenen Gruppen). */
function pickUnmortgage(g: GameState, botId: string, level: BotLevel): number | null {
  const my = me(g, botId)!;
  const reserve = cashReserve(level) + 250; // nur bei klar überschüssigem Cash
  for (const t of BOARD) {
    if (t.type !== "street") continue;
    const own = g.properties[t.id];
    if (!own || own.ownerId !== botId || !own.mortgaged) continue;
    if (!ownsFullGroup(g, botId, t.group)) continue; // erst Monopole reaktivieren
    if (my.cash - unmortgageCost(t.price) < reserve) continue;
    if (canUnmortgage(g, botId, t.id)) return t.id;
  }
  return null;
}

/** Wählt das nächste zu bauende Office (even-build, ROI-orientiert, mit Puffer). */
function pickBuild(g: GameState, botId: string, level: BotLevel): number | null {
  const my = me(g, botId)!;
  const reserve = cashReserve(level);
  const spare = my.cash - reserve;
  const cap = buildCap(level, spare);

  let best: { tileId: number; houses: number; devRent: number } | null = null;
  for (const t of BOARD) {
    if (t.type !== "street") continue;
    const own = g.properties[t.id];
    if (!own || own.ownerId !== botId) continue;
    if (own.houses >= cap) continue;
    if (my.cash - t.houseCost < reserve) continue; // Puffer halten
    if (!canBuildHouse(g, botId, t.id)) continue; // even-build etc. prüft die Engine
    // Bevorzuge die am wenigsten bebaute Straße (even-build), Tie-Break:
    // höhere voll ausgebaute Miete = wertvollere Gruppe zuerst.
    const devRent = t.rent[3];
    if (
      !best ||
      own.houses < best.houses ||
      (own.houses === best.houses && devRent > best.devRent)
    ) {
      best = { tileId: t.id, houses: own.houses, devRent };
    }
  }
  return best ? best.tileId : null;
}

/* ------------------------------------------------------------------ */
/* Schulden liquidieren                                                */
/* ------------------------------------------------------------------ */

function debtActions(g: GameState, botId: string): PlayerAction[] {
  const candidates: PlayerAction[] = [];

  // 1) Häuser verkaufen — nur von den am höchsten bebauten Straßen (even-build).
  for (const t of BOARD) {
    if (t.type !== "street") continue;
    const own = g.properties[t.id];
    if (!own || own.ownerId !== botId || own.houses === 0) continue;
    const groupMax = Math.max(
      ...getStreetsOfGroup(t.group).map((s) => g.properties[s.id]?.houses ?? 0)
    );
    if (own.houses >= groupMax) candidates.push({ type: "sell-house", tileId: t.id });
  }

  // 2) Beleihen — Einzelstücke zuerst, Monopole möglichst lange halten.
  const mortgageable = BOARD.filter(
    (t) => "price" in t && canMortgage(g, botId, t.id)
  ).sort((a, b) => {
    // niedrige Priorität zum Behalten = zuerst beleihen.
    const ka = keepPriority(g, botId, a.id);
    const kb = keepPriority(g, botId, b.id);
    if (ka !== kb) return ka - kb;
    return priceOf(a.id) - priceOf(b.id); // billige zuerst
  });
  for (const t of mortgageable) candidates.push({ type: "mortgage", tileId: t.id });

  // 3) Letzter Ausweg.
  candidates.push({ type: "bankrupt" });
  return candidates;
}

/** Wie sehr will der Bot ein Feld behalten? (höher = wertvoller, später beleihen) */
function keepPriority(g: GameState, botId: string, tileId: number): number {
  const t = getTile(tileId);
  if (t.type !== "street") return 1; // Bahnhof/Werk: mittel
  return ownsFullGroup(g, botId, t.group) ? 3 : countOwnedInGroup(g, botId, t.group) >= 1 ? 2 : 0;
}

/* ------------------------------------------------------------------ */
/* Trades: pitchen (nur Portfolio-Manager, nur an Menschen)            */
/* ------------------------------------------------------------------ */

function pickTradeProposal(g: GameState, botId: string): PlayerAction | null {
  const my = me(g, botId)!;
  // Höchstens einen eigenen offenen Deal gleichzeitig — kein Spam.
  if (g.trades.some((t) => t.fromId === botId)) return null;
  const reserve = cashReserve("portfolio-manager");

  // Gruppen suchen, in denen mir genau EIN Feld zum Monopol fehlt.
  const groups = Object.keys(GROUPS) as ColorGroup[];
  for (const group of groups) {
    const size = GROUPS[group].size;
    if (countOwnedInGroup(g, botId, group) !== size - 1) continue;

    const missing = getStreetsOfGroup(group).find(
      (s) => g.properties[s.id]?.ownerId && g.properties[s.id]?.ownerId !== botId
    );
    if (!missing) continue;

    const ownerId = g.properties[missing.id]!.ownerId!;
    const owner = g.players.find((p) => p.id === ownerId);
    // NUR Menschen anpitchen — Bot-zu-Bot-Trades vermeiden Endlosschleifen.
    if (!owner || owner.bankrupt || owner.isBot) continue;

    // Großzügiges Angebot, aber Puffer halten.
    const offerCash = Math.min(my.cash - reserve, Math.round(missing.price * 1.4));
    if (offerCash < missing.price) continue; // zu klamm für ein überzeugendes Pitch

    const proposal: Omit<TradeOffer, "id"> = {
      fromId: botId,
      toId: ownerId,
      offer: { cash: offerCash, properties: [], jailCards: 0 },
      request: { cash: 0, properties: [missing.id], jailCards: 0 },
    };
    return { type: "trade-propose", offer: proposal };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Trades: auf eingehende Deals reagieren                              */
/* ------------------------------------------------------------------ */

function respondToTrade(
  g: GameState,
  botId: string,
  level: BotLevel,
  trade: TradeOffer
): PlayerAction {
  const decline: PlayerAction = { type: "trade-respond", tradeId: trade.id, accept: false };
  const accept: PlayerAction = { type: "trade-respond", tradeId: trade.id, accept: true };

  if (level === "praktikant") return decline; // tradet grundsätzlich nicht
  // In der Schuldenphase nicht ablenken lassen.
  if (g.phase === "awaiting-debt" && g.debt?.debtorId === botId) return decline;

  const my = me(g, botId)!;
  // Muss ich bedienen können? (die Engine prüft das auch, aber sauber ablehnen.)
  if (trade.request.cash > my.cash) return decline;
  if (trade.request.jailCards > my.getOutOfJailCards) return decline;

  // Wert, den ICH bekomme, vs. Wert, den ich abgebe — beides aus meiner Sicht.
  const valueIn =
    trade.offer.cash +
    trade.offer.jailCards * 50 +
    trade.offer.properties.reduce((s, id) => s + strategicValue(g, botId, id), 0);
  const valueOut =
    trade.request.cash +
    trade.request.jailCards * 50 +
    trade.request.properties.reduce((s, id) => s + strategicValue(g, botId, id), 0);

  // Cash-Abfluss darf den Puffer nicht sprengen.
  if (my.cash - (trade.request.cash - trade.offer.cash) < cashReserve(level)) {
    // Ausnahme: Wenn der Deal mir ein Monopol bringt, ist mir der Puffer egal.
    const completes = trade.offer.properties.some((id) => completesMonopoly(g, botId, id));
    if (!completes) return decline;
  }

  const threshold = level === "portfolio-manager" ? 1.05 : 1.15;
  return valueIn >= valueOut * threshold ? accept : decline;
}

/* ------------------------------------------------------------------ */
/* Lobby-Helfer: freier Name / freies Token                            */
/* ------------------------------------------------------------------ */

/** Erster Bot-Name, der (case-insensitiv) noch nicht im Raum vergeben ist. */
export function pickBotName(taken: Iterable<string>): string {
  const used = new Set(Array.from(taken, (n) => n.toLowerCase()));
  for (const name of BOT_NAMES) {
    if (!used.has(name.toLowerCase())) return name;
  }
  // Pool erschöpft (max. 6 Spieler ⇒ praktisch nie): durchnummerieren.
  for (let i = 2; ; i++) {
    for (const name of BOT_NAMES) {
      const candidate = `${name} ${i}`;
      if (!used.has(candidate.toLowerCase())) return candidate;
    }
  }
}
