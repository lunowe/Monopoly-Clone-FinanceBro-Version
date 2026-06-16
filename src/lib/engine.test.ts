/**
 * HUSTLEPOLY engine test suite.
 *
 * Determinismus-Trick: Wir replizieren mulberry32 aus engine.ts und suchen
 * per Brute-Force Seeds, die exakt die gewünschten Würfel liefern. Damit
 * lassen sich Landungen, Pasche und Kartenzüge punktgenau erzwingen
 * (state.rngSeed und state.decks werden direkt gesetzt).
 */

import { describe, expect, it } from "vitest";
import {
  GameError,
  applyAction,
  canBuildHouse,
  canMortgage,
  canSellHouse,
  canUnmortgage,
  computeRent,
  countOwnedInGroup,
  createGame,
  getOwnership,
  netWorth,
  ownsFullGroup,
} from "./engine";
import type { GameEvent, GameState, HouseRules, PlayerAction, TokenId } from "./types";
import { JAIL_FINE, MAX_LOG_EVENTS, isOwnable } from "./types";
import { getTile, unmortgageCost } from "./board";
import { HUSTLE_CARDS, LINKEDIN_CARDS } from "./cards";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const TOKEN_POOL: TokenId[] = ["weste", "porsche", "rolex", "shaker", "scooter", "bitcoin"];

function makeGame(n = 3, seed = 42, houseRules?: HouseRules): GameState {
  return createGame(
    "TEST",
    Array.from({ length: n }, (_, i) => ({
      id: `p${i + 1}`,
      name: `Bro${i + 1}`,
      token: TOKEN_POOL[i],
    })),
    seed,
    houseRules
  );
}

function pl(state: GameState, id: string) {
  return state.players.find((p) => p.id === id)!;
}

function cur(state: GameState) {
  return pl(state, state.currentPlayerId);
}

function setOwner(
  state: GameState,
  tileId: number,
  ownerId: string | null,
  opts: Partial<{ houses: number; mortgaged: boolean }> = {}
) {
  state.properties[tileId] = {
    ownerId,
    houses: opts.houses ?? 0,
    mortgaged: opts.mortgaged ?? false,
  };
}

function act(state: GameState, playerId: string, action: PlayerAction) {
  return applyAction(state, playerId, action);
}

/* --- RNG-Replik (muss exakt zu rand() in engine.ts passen) --------- */

function diceFor(seed: number): [number, number] {
  let s = seed;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return [Math.floor(next() * 6) + 1, Math.floor(next() * 6) + 1];
}

const seedCache = new Map<string, number>();

function seedWhere(key: string, pred: (d: [number, number]) => boolean): number {
  const hit = seedCache.get(key);
  if (hit !== undefined) return hit;
  for (let s = 1; s < 3_000_000; s++) {
    if (pred(diceFor(s))) {
      seedCache.set(key, s);
      return s;
    }
  }
  throw new Error(`Kein Seed für ${key} gefunden.`);
}

/** Seed, dessen nächste 2 Würfel die Summe `sum` haben — OHNE Pasch. */
const seedSum = (sum: number) => seedWhere(`sum${sum}`, ([a, b]) => a + b === sum && a !== b);
/** Seed, dessen nächste 2 Würfel ein Pasch aus `v` sind. */
const seedDouble = (v: number) => seedWhere(`dbl${v}`, ([a, b]) => a === v && b === v);

/** Lässt den aktuellen Spieler exakt auf `target` landen (kein Pasch). */
function landOn(state: GameState, target: number, sum = Math.min(Math.max(target, 3), 11)) {
  const p = cur(state);
  p.position = (target - sum + 40) % 40;
  state.rngSeed = seedSum(sum);
  return act(state, state.currentPlayerId, { type: "roll" });
}

const hi = (id: string) => HUSTLE_CARDS.findIndex((c) => c.id === id);
const li = (id: string) => LINKEDIN_CARDS.findIndex((c) => c.id === id);

/* ------------------------------------------------------------------ */
/* createGame                                                          */
/* ------------------------------------------------------------------ */

describe("createGame", () => {
  it("startet mit 1500k Pre-Seed, Position 0 und awaiting-roll", () => {
    const s = makeGame(4, 7);
    expect(s.players).toHaveLength(4);
    for (const p of s.players) {
      expect(p.cash).toBe(1500);
      expect(p.position).toBe(0);
      expect(p.bankrupt).toBe(false);
    }
    expect(s.phase).toBe("awaiting-roll");
    expect(s.currentPlayerId).toBe("p1");
    expect(s.housesRemaining).toBe(32);
    expect(s.hotelsRemaining).toBe(12);
    expect(getOwnership(s, 1)).toEqual({ ownerId: null, houses: 0, mortgaged: false });
    expect(getOwnership(s, 0)).toBeNull(); // GO ist nicht kaufbar
  });

  it("nutzt das konfigurierte Startkapital aus den Hausregeln", () => {
    const s = makeGame(3, 7, { mayDecline: false, startCash: 2500 });
    for (const p of s.players) expect(p.cash).toBe(2500);
    expect(s.houseRules.startCash).toBe(2500);
    expect(s.log[0].text).toContain("2.500"); // Opening Bell zeigt den echten Betrag
  });

  it("begrenzt & rundet ein ungültiges Startkapital, undefined => Standard", () => {
    // Default (kein startCash) => START_CASH
    expect(makeGame(2, 1).players[0].cash).toBe(1500);
    // über dem Maximum => geklemmt
    expect(makeGame(2, 1, { mayDecline: false, startCash: 999999 }).players[0].cash).toBe(5000);
    // unter dem Minimum => geklemmt
    expect(makeGame(2, 1, { mayDecline: false, startCash: 1 }).players[0].cash).toBe(500);
    // auf die Schrittweite gerundet
    expect(makeGame(2, 1, { mayDecline: false, startCash: 1733 }).players[0].cash).toBe(1700);
  });

  it("mischt beide Decks deterministisch und vollständig", () => {
    const a = makeGame(3, 99);
    const b = makeGame(3, 99);
    expect(a.decks).toEqual(b.decks);
    expect([...a.decks.hustle].sort((x, y) => x - y)).toEqual(
      HUSTLE_CARDS.map((_, i) => i)
    );
    expect([...a.decks.linkedin].sort((x, y) => x - y)).toEqual(
      LINKEDIN_CARDS.map((_, i) => i)
    );
  });

  it("wirft bei weniger als 2 oder mehr als 6 Spielern", () => {
    expect(() => makeGame(1)).toThrow(GameError);
    expect(() =>
      createGame(
        "X",
        Array.from({ length: 7 }, (_, i) => ({ id: `p${i}`, name: `B${i}`, token: "weste" as TokenId })),
        1
      )
    ).toThrow(GameError);
  });
});

/* ------------------------------------------------------------------ */
/* Bewegung & GO                                                       */
/* ------------------------------------------------------------------ */

describe("Bewegung & GO", () => {
  it("zahlt Gehalt beim Passieren von GO", () => {
    const s = makeGame();
    pl(s, "p1").position = 36;
    s.rngSeed = seedSum(5);
    const r = act(s, "p1", { type: "roll" });
    expect(pl(r.state, "p1").position).toBe(1);
    expect(pl(r.state, "p1").cash).toBe(1700);
    expect(r.events.some((e) => e.type === "salary")).toBe(true);
  });

  it("Punktlandung auf GO: doppeltes Gehalt, aber genau ein Event", () => {
    const s = makeGame();
    pl(s, "p1").position = 35;
    s.rngSeed = seedSum(5);
    const r = act(s, "p1", { type: "roll" });
    expect(pl(r.state, "p1").position).toBe(0);
    expect(pl(r.state, "p1").cash).toBe(1900); // 1500 + 2×200
    const salaries = r.events.filter((e) => e.type === "salary");
    expect(salaries).toHaveLength(1);
    expect(salaries[0].amount).toBe(400);
    expect(r.state.phase).toBe("awaiting-end");
  });

  it("roll-Event trägt die Würfel und bewegt um die Summe", () => {
    const s = makeGame();
    s.rngSeed = seedSum(9);
    const r = act(s, "p1", { type: "roll" });
    const rollEv = r.events.find((e) => e.type === "roll")!;
    expect(rollEv.dice).toBeDefined();
    expect(rollEv.dice![0] + rollEv.dice![1]).toBe(9);
    expect(pl(r.state, "p1").position).toBe(9);
    expect(r.state.dice).toEqual(rollEv.dice);
  });
});

/* ------------------------------------------------------------------ */
/* Miete                                                               */
/* ------------------------------------------------------------------ */

describe("Miete", () => {
  it("Straße: Basis-Miete ohne komplette Gruppe", () => {
    const s = makeGame();
    setOwner(s, 6, "p2");
    const r = landOn(s, 6);
    expect(pl(r.state, "p1").cash).toBe(1494);
    expect(pl(r.state, "p2").cash).toBe(1506);
    expect(r.events.find((e) => e.type === "rent")!.amount).toBe(6);
  });

  it("Straße: doppelte Basis-Miete bei kompletter unbebauter Gruppe", () => {
    const s = makeGame();
    setOwner(s, 6, "p2");
    setOwner(s, 8, "p2");
    setOwner(s, 9, "p2");
    expect(ownsFullGroup(s, "p2", "delivery")).toBe(true);
    const r = landOn(s, 6);
    expect(pl(r.state, "p1").cash).toBe(1488); // 2 × 6
  });

  it("Straße: Miete laut Tabelle bei 3 Offices", () => {
    const s = makeGame();
    setOwner(s, 6, "p2", { houses: 3 });
    setOwner(s, 8, "p2");
    setOwner(s, 9, "p2");
    const r = landOn(s, 6);
    expect(pl(r.state, "p1").cash).toBe(1500 - 270);
  });

  it("Bahnhof: 50 bei zwei, 200 bei vier Bahnhöfen", () => {
    const s1 = makeGame();
    setOwner(s1, 5, "p2");
    setOwner(s1, 15, "p2");
    expect(pl(landOn(s1, 5).state, "p1").cash).toBe(1450);

    const s2 = makeGame();
    for (const id of [5, 15, 25, 35]) setOwner(s2, id, "p2");
    expect(pl(landOn(s2, 5).state, "p1").cash).toBe(1300);
  });

  it("Versorger: Würfelsumme ×4 bei einem, ×10 bei beiden", () => {
    const s1 = makeGame();
    setOwner(s1, 12, "p2");
    expect(pl(landOn(s1, 12, 11).state, "p1").cash).toBe(1500 - 44);
    expect(computeRent(s1, 12, 7)).toBe(28);

    const s2 = makeGame();
    setOwner(s2, 12, "p2");
    setOwner(s2, 28, "p2");
    expect(pl(landOn(s2, 12, 11).state, "p1").cash).toBe(1500 - 110);
  });

  it("beliehen oder eigenes Feld: keine Miete; unbesessen: computeRent 0", () => {
    const s1 = makeGame();
    setOwner(s1, 6, "p2", { mortgaged: true });
    const r1 = landOn(s1, 6);
    expect(pl(r1.state, "p1").cash).toBe(1500);
    expect(r1.events.some((e) => e.type === "rent")).toBe(false);
    expect(r1.state.phase).toBe("awaiting-end");

    const s2 = makeGame();
    setOwner(s2, 6, "p1");
    const r2 = landOn(s2, 6);
    expect(pl(r2.state, "p1").cash).toBe(1500);
    expect(r2.state.phase).toBe("awaiting-end");

    expect(computeRent(makeGame(), 6, 7)).toBe(0);
  });

  it("Besitzer in U-Haft kassiert keine Miete (Hausregel)", () => {
    const s = makeGame();
    setOwner(s, 6, "p2");
    pl(s, "p2").inJail = true;
    const r = landOn(s, 6);
    expect(pl(r.state, "p1").cash).toBe(1500);
    expect(pl(r.state, "p2").cash).toBe(1500);
    expect(r.events.some((e) => e.type === "rent")).toBe(false);
    expect(r.state.phase).toBe("awaiting-end");
  });
});

/* ------------------------------------------------------------------ */
/* Kaufen                                                              */
/* ------------------------------------------------------------------ */

describe("Kaufen", () => {
  it("buy zieht Cash ab, setzt Besitz und Phase awaiting-end", () => {
    let s = landOn(makeGame(), 6).state;
    expect(s.phase).toBe("awaiting-buy");
    const r = act(s, "p1", { type: "buy" });
    expect(pl(r.state, "p1").cash).toBe(1400);
    expect(getOwnership(r.state, 6)!.ownerId).toBe("p1");
    expect(r.state.phase).toBe("awaiting-end");
    expect(r.events.some((e) => e.type === "buy")).toBe(true);
  });

  it("Standard (ohne Hausregel): zu wenig Cash → sofort Zwangsauktion", () => {
    const s = makeGame();
    pl(s, "p1").cash = 90;
    const r = landOn(s, 6);
    expect(r.state.phase).toBe("auction");
    expect(r.state.auction!.tileId).toBe(6);
    expect(r.state.auction!.activeIds).toEqual(["p2", "p3", "p1"]);
    expect(r.state.auction!.turnId).toBe("p2");
  });

  it("Standard (ohne Hausregel): pass-buy/ablehnen ist nicht erlaubt", () => {
    const s = landOn(makeGame(), 6).state;
    expect(s.phase).toBe("awaiting-buy");
    expect(() => act(s, "p1", { type: "pass-buy" })).toThrow(/nicht erlaubt/i);
  });

  it("wirft GameError bei Aktionen außerhalb des eigenen Zugs / falscher Phase", () => {
    const s = makeGame();
    expect(() => act(s, "p2", { type: "roll" })).toThrow(/nicht dein Zug/i);
    expect(() => act(s, "p1", { type: "end-turn" })).toThrow(GameError);
    expect(() => act(s, "p1", { type: "buy" })).toThrow(GameError);
  });
});

/* ------------------------------------------------------------------ */
/* Hausregel: Freie Kaufentscheidung                                   */
/* ------------------------------------------------------------------ */

describe("Hausregel: Freie Kaufentscheidung", () => {
  const houseGame = () => makeGame(3, 42, { mayDecline: true });

  it("pass-buy lehnt ab: Feld bleibt bei der Bank, Phase awaiting-end, keine Auktion", () => {
    const s = landOn(houseGame(), 6).state;
    expect(s.phase).toBe("awaiting-buy");
    const r = act(s, "p1", { type: "pass-buy" });
    expect(getOwnership(r.state, 6)!.ownerId).toBeNull();
    expect(r.state.auction).toBeNull();
    expect(r.state.phase).toBe("awaiting-end");
  });

  it("auch ohne ausreichend Cash bleibt die Wahl (Direktkauf gesperrt, Auktion/Ablehnen möglich)", () => {
    const s = houseGame();
    pl(s, "p1").cash = 90;
    const r = landOn(s, 6);
    // Keine automatische Zwangsauktion — der Landende entscheidet.
    expect(r.state.phase).toBe("awaiting-buy");
    expect(() => act(r.state, "p1", { type: "buy" })).toThrow(/Cash/);
    // Ablehnen bleibt möglich:
    const passed = act(r.state, "p1", { type: "pass-buy" });
    expect(passed.state.phase).toBe("awaiting-end");
    expect(getOwnership(passed.state, 6)!.ownerId).toBeNull();
    // ... und Auktion ebenso:
    const auction = act(r.state, "p1", { type: "decline-buy" });
    expect(auction.state.phase).toBe("auction");
    expect(auction.state.auction!.tileId).toBe(6);
    expect(auction.state.auction!.activeIds).toEqual(["p2", "p3", "p1"]);
  });
});

/* ------------------------------------------------------------------ */
/* Auktion                                                             */
/* ------------------------------------------------------------------ */

describe("Auktion", () => {
  function auctionState(): GameState {
    let s = landOn(makeGame(), 6).state;
    return act(s, "p1", { type: "decline-buy" }).state;
  }

  it("decline-buy startet die Auktion beim nächsten Spieler", () => {
    const s = auctionState();
    expect(s.phase).toBe("auction");
    expect(s.auction).toMatchObject({
      tileId: 6,
      highestBid: 0,
      highestBidderId: null,
      activeIds: ["p2", "p3", "p1"],
      turnId: "p2",
    });
  });

  it("validiert Gebote: Mindestinkrement, Cash-Limit, Reihenfolge", () => {
    const s = auctionState();
    expect(() => act(s, "p3", { type: "auction-bid", amount: 50 })).toThrow(GameError);
    expect(() => act(s, "p2", { type: "auction-bid", amount: 5 })).toThrow(/Mindestens/);
    pl(s, "p2").cash = 15;
    expect(() => act(s, "p2", { type: "auction-bid", amount: 20 })).toThrow(/Cash/);
  });

  it("Bieten & Passen: letzter Aktiver mit Gebot gewinnt und zahlt", () => {
    let s = auctionState();
    s = act(s, "p2", { type: "auction-bid", amount: 10 }).state;
    expect(s.auction!.turnId).toBe("p3");
    s = act(s, "p3", { type: "auction-bid", amount: 20 }).state;
    s = act(s, "p1", { type: "auction-pass" }).state;
    expect(s.auction!.turnId).toBe("p2");
    const r = act(s, "p2", { type: "auction-pass" });
    expect(r.state.auction).toBeNull();
    expect(getOwnership(r.state, 6)!.ownerId).toBe("p3");
    expect(pl(r.state, "p3").cash).toBe(1480);
    expect(r.state.phase).toBe("awaiting-end");
    expect(r.state.currentPlayerId).toBe("p1");
    expect(r.events.some((e) => e.type === "auction-won")).toBe(true);
  });

  it("alle passen ohne Gebot → Feld bleibt bei der Bank", () => {
    let s = auctionState();
    s = act(s, "p2", { type: "auction-pass" }).state;
    s = act(s, "p3", { type: "auction-pass" }).state;
    const r = act(s, "p1", { type: "auction-pass" });
    expect(r.state.auction).toBeNull();
    expect(getOwnership(r.state, 6)!.ownerId).toBeNull();
    expect(r.state.phase).toBe("awaiting-end");
  });
});

/* ------------------------------------------------------------------ */
/* Pasch & U-Haft-Einlieferung                                         */
/* ------------------------------------------------------------------ */

describe("Pasch & U-Haft", () => {
  it("Pasch: end-turn lässt denselben Spieler nochmal würfeln", () => {
    let s = makeGame();
    s.rngSeed = seedDouble(5);
    s = act(s, "p1", { type: "roll" }).state; // 0 → 10 (nur zu Besuch)
    expect(s.doublesCount).toBe(1);
    expect(s.phase).toBe("awaiting-end");
    s = act(s, "p1", { type: "end-turn" }).state;
    expect(s.currentPlayerId).toBe("p1");
    expect(s.phase).toBe("awaiting-roll");
  });

  it("drei Pasche in Folge → U-Haft ohne Bewegung", () => {
    let s = makeGame();
    s.rngSeed = seedDouble(5);
    s = act(s, "p1", { type: "roll" }).state; // → 10
    s = act(s, "p1", { type: "end-turn" }).state;
    s.rngSeed = seedDouble(5);
    s = act(s, "p1", { type: "roll" }).state; // → 20
    expect(s.doublesCount).toBe(2);
    s = act(s, "p1", { type: "end-turn" }).state;
    s.rngSeed = seedDouble(2);
    s = act(s, "p1", { type: "roll" }).state; // 3. Pasch → Knast
    expect(pl(s, "p1").inJail).toBe(true);
    expect(pl(s, "p1").position).toBe(10);
    expect(s.doublesCount).toBe(0);
    expect(s.phase).toBe("awaiting-end");
    s = act(s, "p1", { type: "end-turn" }).state; // kein Extra-Wurf aus dem Knast
    expect(s.currentPlayerId).toBe("p2");
  });

  it("CUM-EX-Feld (30) schickt ohne Gehalt in die U-Haft", () => {
    const r = landOn(makeGame(), 30);
    expect(pl(r.state, "p1").inJail).toBe(true);
    expect(pl(r.state, "p1").position).toBe(10);
    expect(pl(r.state, "p1").cash).toBe(1500);
    expect(r.state.phase).toBe("awaiting-end");
  });
});

/* ------------------------------------------------------------------ */
/* U-Haft-Ausgänge                                                     */
/* ------------------------------------------------------------------ */

describe("U-Haft-Ausgänge", () => {
  function jailed(): GameState {
    const s = makeGame();
    const p = pl(s, "p1");
    p.inJail = true;
    p.position = 10;
    return s;
  }

  it("normales roll ist im Knast verboten", () => {
    expect(() => act(jailed(), "p1", { type: "roll" })).toThrow(/U-Haft/);
  });

  it("jail-roll mit Pasch: raus + ziehen, aber KEIN Extra-Wurf", () => {
    let s = jailed();
    s.rngSeed = seedDouble(5);
    s = act(s, "p1", { type: "jail-roll" }).state;
    expect(pl(s, "p1").inJail).toBe(false);
    expect(pl(s, "p1").position).toBe(20);
    expect(s.phase).toBe("awaiting-end");
    s = act(s, "p1", { type: "end-turn" }).state;
    expect(s.currentPlayerId).toBe("p2"); // kein Re-Roll trotz Pasch
  });

  it("jail-roll ohne Pasch: sitzen bleiben, Versuch zählt", () => {
    const s = jailed();
    s.rngSeed = seedSum(7);
    const r = act(s, "p1", { type: "jail-roll" });
    expect(pl(r.state, "p1").inJail).toBe(true);
    expect(pl(r.state, "p1").jailTurns).toBe(1);
    expect(pl(r.state, "p1").position).toBe(10);
    expect(r.state.phase).toBe("awaiting-end");
  });

  it("jail-pay: 50k Kaution, danach normal würfeln", () => {
    let s = jailed();
    s = act(s, "p1", { type: "jail-pay" }).state;
    expect(pl(s, "p1").cash).toBe(1450);
    expect(pl(s, "p1").inJail).toBe(false);
    expect(s.phase).toBe("awaiting-roll");
    s.rngSeed = seedSum(9);
    s = act(s, "p1", { type: "roll" }).state;
    expect(pl(s, "p1").position).toBe(19);

    const broke = jailed();
    pl(broke, "p1").cash = 30;
    expect(() => act(broke, "p1", { type: "jail-pay" })).toThrow(GameError);
  });

  it("jail-card: Joker einsetzen legt ihn unten zurück ins Deck", () => {
    const s = jailed();
    pl(s, "p1").getOutOfJailCards = 1;
    s.decks.hustle = s.decks.hustle.filter((i) => i !== hi("h-joker"));
    const r = act(s, "p1", { type: "jail-card" });
    expect(pl(r.state, "p1").getOutOfJailCards).toBe(0);
    expect(pl(r.state, "p1").inJail).toBe(false);
    expect(r.state.decks.hustle[r.state.decks.hustle.length - 1]).toBe(hi("h-joker"));
    expect(r.state.phase).toBe("awaiting-roll");

    expect(() => act(jailed(), "p1", { type: "jail-card" })).toThrow(/Joker/);
  });

  it("3. Fehlversuch: Zwangskaution + ziehen mit dem 3. Wurf", () => {
    const s = jailed();
    pl(s, "p1").jailTurns = 2;
    s.rngSeed = seedSum(10);
    const r = act(s, "p1", { type: "jail-roll" });
    expect(pl(r.state, "p1").inJail).toBe(false);
    expect(pl(r.state, "p1").position).toBe(20);
    expect(pl(r.state, "p1").cash).toBe(1450); // Standard: Kaution an die Bank, Frei Parken neutral
    expect(r.state.phase).toBe("awaiting-end");
  });

  it("3. Fehlversuch ohne Cash → Schulden bei der Bank", () => {
    const s = jailed();
    pl(s, "p1").jailTurns = 2;
    pl(s, "p1").cash = 0;
    s.rngSeed = seedSum(10);
    const r = act(s, "p1", { type: "jail-roll" });
    expect(r.state.phase).toBe("awaiting-debt");
    expect(r.state.debt).toMatchObject({ debtorId: "p1", creditorId: null, amount: 50 });
    expect(pl(r.state, "p1").position).toBe(20);
  });
});

/* ------------------------------------------------------------------ */
/* Bauen                                                               */
/* ------------------------------------------------------------------ */

describe("Bauen", () => {
  function builder(): GameState {
    const s = makeGame();
    setOwner(s, 1, "p1");
    setOwner(s, 3, "p1");
    s.phase = "awaiting-end";
    return s;
  }

  it("braucht die komplette Gruppe und keine Hypothek in der Gruppe", () => {
    const s1 = makeGame();
    setOwner(s1, 1, "p1");
    s1.phase = "awaiting-end";
    expect(canBuildHouse(s1, "p1", 1)).toBe(false);
    expect(() => act(s1, "p1", { type: "build-house", tileId: 1 })).toThrow(/Gruppe/);

    const s2 = builder();
    s2.properties[3].mortgaged = true;
    expect(() => act(s2, "p1", { type: "build-house", tileId: 1 })).toThrow(/Hypothek/);
  });

  it("Even-Build: erst gleichmäßig hochziehen", () => {
    let s = builder();
    s = act(s, "p1", { type: "build-house", tileId: 1 }).state;
    expect(s.properties[1].houses).toBe(1);
    expect(pl(s, "p1").cash).toBe(1450);
    expect(s.housesRemaining).toBe(31);
    expect(() => act(s, "p1", { type: "build-house", tileId: 1 })).toThrow(/Even-Build/);
    s = act(s, "p1", { type: "build-house", tileId: 3 }).state;
    s = act(s, "p1", { type: "build-house", tileId: 1 }).state;
    expect(s.properties[1].houses).toBe(2);
  });

  it("UNICORN-HQ: braucht 4 Offices + HQ-Supply, gibt 4 Offices zurück", () => {
    const s = builder();
    s.properties[1].houses = 4;
    s.properties[3].houses = 4;
    const r = act(s, "p1", { type: "build-house", tileId: 1 });
    expect(r.state.properties[1].houses).toBe(5);
    expect(r.state.hotelsRemaining).toBe(11);
    expect(r.state.housesRemaining).toBe(36);

    const noHq = builder();
    noHq.properties[1].houses = 4;
    noHq.properties[3].houses = 4;
    noHq.hotelsRemaining = 0;
    expect(() => act(noHq, "p1", { type: "build-house", tileId: 1 })).toThrow(/Supply/);
  });

  it("Office-Supply 0 blockiert den Bau", () => {
    const s = builder();
    s.housesRemaining = 0;
    expect(canBuildHouse(s, "p1", 1)).toBe(false);
    expect(() => act(s, "p1", { type: "build-house", tileId: 1 })).toThrow(/Supply/);
  });

  it("Verkaufen: Even-Build rückwärts, halber Preis, Hotel braucht 4 Offices im Supply", () => {
    const s = builder();
    s.properties[1].houses = 2;
    s.properties[3].houses = 1;
    expect(canSellHouse(s, "p1", 3)).toBe(false);
    expect(() => act(s, "p1", { type: "sell-house", tileId: 3 })).toThrow(/Even-Build/);
    const r = act(s, "p1", { type: "sell-house", tileId: 1 });
    expect(r.state.properties[1].houses).toBe(1);
    expect(pl(r.state, "p1").cash).toBe(1525);
    expect(r.state.housesRemaining).toBe(33);

    const hotel = builder();
    hotel.properties[1].houses = 5;
    hotel.properties[3].houses = 4;
    hotel.housesRemaining = 2;
    expect(() => act(hotel, "p1", { type: "sell-house", tileId: 1 })).toThrow(/4 Offices/);
    hotel.housesRemaining = 4;
    const r2 = act(hotel, "p1", { type: "sell-house", tileId: 1 });
    expect(r2.state.properties[1].houses).toBe(4);
    expect(r2.state.hotelsRemaining).toBe(13);
    expect(r2.state.housesRemaining).toBe(0);
  });

  it("Bauen geht in awaiting-roll (eigener Zug), aber nicht in awaiting-buy", () => {
    const s = builder();
    s.phase = "awaiting-roll";
    expect(canBuildHouse(s, "p1", 1)).toBe(true);
    const r = act(s, "p1", { type: "build-house", tileId: 1 });
    expect(r.state.properties[1].houses).toBe(1);

    let s2 = makeGame();
    setOwner(s2, 1, "p1");
    setOwner(s2, 3, "p1");
    s2 = landOn(s2, 6).state; // awaiting-buy
    expect(canBuildHouse(s2, "p1", 1)).toBe(false);
    expect(() => act(s2, "p1", { type: "build-house", tileId: 1 })).toThrow(GameError);
  });
});

/* ------------------------------------------------------------------ */
/* Hypothek                                                            */
/* ------------------------------------------------------------------ */

describe("Hypothek", () => {
  it("beleihen bringt den halben Preis; Gebäude in der Gruppe blockieren", () => {
    const s = makeGame();
    setOwner(s, 1, "p1");
    s.phase = "awaiting-end";
    expect(canMortgage(s, "p1", 1)).toBe(true);
    const r = act(s, "p1", { type: "mortgage", tileId: 1 });
    expect(pl(r.state, "p1").cash).toBe(1530);
    expect(getOwnership(r.state, 1)!.mortgaged).toBe(true);
    expect(computeRent(r.state, 1, 7)).toBe(0);

    const s2 = makeGame();
    setOwner(s2, 1, "p1");
    setOwner(s2, 3, "p1", { houses: 1 });
    s2.phase = "awaiting-end";
    expect(canMortgage(s2, "p1", 1)).toBe(false);
    expect(() => act(s2, "p1", { type: "mortgage", tileId: 1 })).toThrow(/Gebäude/);
  });

  it("Ablöse kostet Hypothek ×1,1 aufgerundet; ohne Cash keine Ablöse", () => {
    const s = makeGame();
    setOwner(s, 1, "p1", { mortgaged: true });
    s.phase = "awaiting-end";
    expect(unmortgageCost(60)).toBe(33);
    const r = act(s, "p1", { type: "unmortgage", tileId: 1 });
    expect(pl(r.state, "p1").cash).toBe(1467);
    expect(getOwnership(r.state, 1)!.mortgaged).toBe(false);

    const broke = makeGame();
    setOwner(broke, 1, "p1", { mortgaged: true });
    broke.phase = "awaiting-end";
    pl(broke, "p1").cash = 10;
    expect(canUnmortgage(broke, "p1", 1)).toBe(false);
    expect(() => act(broke, "p1", { type: "unmortgage", tileId: 1 })).toThrow(GameError);
  });
});

/* ------------------------------------------------------------------ */
/* Karten — alle 8 Effekt-Arten                                        */
/* ------------------------------------------------------------------ */

describe("Karten", () => {
  /** Legt die Karte oben aufs Hustle-Deck und landet mit p1 auf Feld 7. */
  function draw(s: GameState, cardId: string) {
    s.decks.hustle = [hi(cardId)];
    return landOn(s, 7);
  }

  it("money (+): Cash rauf, Karte rotiert unten ins Deck", () => {
    const s = makeGame();
    s.decks.hustle = [hi("h-dhdl-maschmeyer"), hi("h-ledger-fund")];
    const r = landOn(s, 7);
    expect(pl(r.state, "p1").cash).toBe(1650);
    const cardEv = r.events.find((e) => e.type === "card")!;
    expect(cardEv.card).toMatchObject({ deck: "hustle" });
    expect(cardEv.amount).toBe(150);
    expect(r.state.decks.hustle).toEqual([hi("h-ledger-fund"), hi("h-dhdl-maschmeyer")]);
    expect(r.state.phase).toBe("awaiting-end");
  });

  it("money (−): zahlt an die Bank", () => {
    const r = draw(makeGame(), "h-thelen-raus");
    expect(pl(r.state, "p1").cash).toBe(1400);
  });

  it("move-to: vor bis GEHALTSEINGANG inkl. doppeltem Gehalt (Punktlandung)", () => {
    const r = draw(makeGame(), "h-merz-jet");
    expect(pl(r.state, "p1").position).toBe(0);
    expect(pl(r.state, "p1").cash).toBe(1900); // 1500 + 2×200 (exakt auf GO)
    expect(r.state.phase).toBe("awaiting-end");
  });

  it("move-rel rückwärts: kein Gehalt, neues Feld wird aufgelöst (Steuer)", () => {
    const r = draw(makeGame(), "h-db-zugende"); // 7 − 3 = 4 (Steuer 200)
    expect(pl(r.state, "p1").position).toBe(4);
    expect(pl(r.state, "p1").cash).toBe(1300);
    expect(r.events.some((e) => e.type === "salary")).toBe(false);
  });

  it("goto-jail: direkt in die U-Haft", () => {
    const r = draw(makeGame(), "h-cumex-leak");
    expect(pl(r.state, "p1").inJail).toBe(true);
    expect(pl(r.state, "p1").position).toBe(10);
    expect(pl(r.state, "p1").cash).toBe(1500);
    expect(r.state.phase).toBe("awaiting-end");
  });

  it("jail-free: Joker wird gehalten und NICHT zurückgelegt", () => {
    const r = draw(makeGame(), "h-joker");
    expect(pl(r.state, "p1").getOutOfJailCards).toBe(1);
    expect(r.state.decks.hustle).toHaveLength(0);
  });

  it("repairs: 25k pro Office, 100k pro UNICORN-HQ", () => {
    const s = makeGame();
    setOwner(s, 6, "p1", { houses: 3 });
    setOwner(s, 8, "p1", { houses: 5 });
    setOwner(s, 9, "p1");
    const r = draw(s, "h-sanierung"); // 3×25 + 1×100 = 175
    expect(pl(r.state, "p1").cash).toBe(1325);
  });

  it("money-from-each: kassiert von allen Mitspielern", () => {
    const r = draw(makeGame(), "h-top-voice"); // 50 von jedem
    expect(pl(r.state, "p1").cash).toBe(1600);
    expect(pl(r.state, "p2").cash).toBe(1450);
    expect(pl(r.state, "p3").cash).toBe(1450);
  });

  it("money-from-each kann Mitspieler in die Schulden-Phase drücken", () => {
    const s = makeGame();
    pl(s, "p2").cash = 20;
    setOwner(s, 39, "p2");
    let r = draw(s, "h-top-voice");
    expect(r.state.phase).toBe("awaiting-debt");
    expect(r.state.debt).toMatchObject({ debtorId: "p2", creditorId: "p1", amount: 50 });
    expect(pl(r.state, "p3").cash).toBe(1450); // p3 hat trotzdem gezahlt
    expect(pl(r.state, "p1").cash).toBe(1550);
    // p2 beleiht den EZB-Tower → Schuld settelt automatisch, Spiel läuft weiter
    r = act(r.state, "p2", { type: "mortgage", tileId: 39 });
    expect(r.state.debt).toBeNull();
    expect(pl(r.state, "p2").cash).toBe(170); // 20 + 200 − 50
    expect(pl(r.state, "p1").cash).toBe(1600);
    expect(r.state.phase).toBe("awaiting-end");
    expect(r.state.currentPlayerId).toBe("p1");
  });

  it("nearest station: vor zum nächsten Bahnhof, doppelte Miete", () => {
    const s = makeGame();
    setOwner(s, 15, "p2");
    setOwner(s, 25, "p2");
    const r = draw(s, "h-nearest-station"); // von 7 → 15, Miete 50 × 2
    expect(pl(r.state, "p1").position).toBe(15);
    expect(pl(r.state, "p1").cash).toBe(1400);
    expect(pl(r.state, "p2").cash).toBe(1600);
  });

  it("nearest station: Besitzer in U-Haft → keine Sondermiete", () => {
    const s = makeGame();
    setOwner(s, 15, "p2");
    setOwner(s, 25, "p2");
    pl(s, "p2").inJail = true;
    const r = draw(s, "h-nearest-station"); // von 7 → 15, aber Besitzer sitzt
    expect(pl(r.state, "p1").position).toBe(15);
    expect(pl(r.state, "p1").cash).toBe(1500);
    expect(pl(r.state, "p2").cash).toBe(1500);
    expect(r.events.some((e) => e.type === "rent")).toBe(false);
  });

  it("nearest utility: frisch würfeln, Summe ×10", () => {
    const s = makeGame();
    setOwner(s, 12, "p2");
    const r = draw(s, "h-energiekrise"); // von 7 → 12
    expect(pl(r.state, "p1").position).toBe(12);
    const rolls = r.events.filter((e) => e.type === "roll");
    expect(rolls).toHaveLength(2); // Bewegungswurf + frischer Wurf
    const fresh = rolls[1].dice!;
    expect(pl(r.state, "p1").cash).toBe(1500 - (fresh[0] + fresh[1]) * 10);
    expect(r.state.dice).toEqual(fresh);
  });

  it("LinkedIn-Deck wird auf LinkedIn-Feldern gezogen", () => {
    const s = makeGame();
    s.decks.linkedin = [li("l-bonus-saison")];
    const r = landOn(s, 17);
    expect(pl(r.state, "p1").cash).toBe(1600);
    expect(r.events.find((e) => e.type === "card")!.card!.deck).toBe("linkedin");
  });
});

/* ------------------------------------------------------------------ */
/* Schulden                                                            */
/* ------------------------------------------------------------------ */

describe("Schulden", () => {
  it("Miet-Schuld settelt automatisch, sobald genug Cash da ist", () => {
    const s = makeGame();
    setOwner(s, 39, "p2");
    setOwner(s, 1, "p1");
    pl(s, "p1").cash = 30;
    let r = landOn(s, 39); // Miete 50 > 30
    expect(r.state.phase).toBe("awaiting-debt");
    expect(r.state.debt).toMatchObject({ debtorId: "p1", creditorId: "p2", amount: 50 });
    // In der Schulden-Phase: kein end-turn, keine Ablöse — nur liquidieren
    expect(() => act(r.state, "p1", { type: "end-turn" })).toThrow(GameError);
    expect(() => act(r.state, "p1", { type: "unmortgage", tileId: 1 })).toThrow(GameError);
    r = act(r.state, "p1", { type: "mortgage", tileId: 1 }); // +30 → 60 ≥ 50
    expect(r.state.debt).toBeNull();
    expect(r.state.phase).toBe("awaiting-end");
    expect(pl(r.state, "p1").cash).toBe(10);
    expect(pl(r.state, "p2").cash).toBe(1550);
  });
});

/* ------------------------------------------------------------------ */
/* Insolvenz                                                           */
/* ------------------------------------------------------------------ */

describe("Insolvenz", () => {
  it("an einen Spieler: Gebäude halbiert verkauft, Assets & Joker wandern", () => {
    const s = makeGame();
    setOwner(s, 39, "p2");
    setOwner(s, 6, "p1", { houses: 2 });
    setOwner(s, 8, "p1", { houses: 2 });
    setOwner(s, 9, "p1", { houses: 2 });
    setOwner(s, 1, "p1", { mortgaged: true });
    pl(s, "p1").cash = 0;
    pl(s, "p1").getOutOfJailCards = 1;
    let r = landOn(s, 39); // Miete 50, kein Cash → Schulden bei p2
    expect(r.state.phase).toBe("awaiting-debt");
    r = act(r.state, "p1", { type: "bankrupt" });
    const st = r.state;
    expect(pl(st, "p1").bankrupt).toBe(true);
    expect(pl(st, "p1").cash).toBe(0);
    // 6 Offices × 25k = 150k Liquidation gehen mit dem Cash an p2
    expect(pl(st, "p2").cash).toBe(1650);
    expect(pl(st, "p2").getOutOfJailCards).toBe(1);
    expect(st.housesRemaining).toBe(38);
    for (const id of [6, 8, 9]) {
      expect(getOwnership(st, id)).toMatchObject({ ownerId: "p2", houses: 0 });
    }
    expect(getOwnership(st, 1)).toMatchObject({ ownerId: "p2", mortgaged: true });
    expect(st.currentPlayerId).toBe("p2");
    expect(st.phase).toBe("awaiting-roll");
  });

  it("an die Bank: Grundstücke werden frei und unbeliehen", () => {
    const s = makeGame();
    setOwner(s, 6, "p1", { mortgaged: true });
    pl(s, "p1").cash = 100;
    let r = landOn(s, 4); // Steuer 200 > 100 → Schulden bei der Bank
    expect(r.state.debt).toMatchObject({ debtorId: "p1", creditorId: null, amount: 200 });
    r = act(r.state, "p1", { type: "bankrupt" });
    expect(getOwnership(r.state, 6)).toEqual({ ownerId: null, houses: 0, mortgaged: false });
    expect(pl(r.state, "p2").cash).toBe(1500);
    expect(r.state.currentPlayerId).toBe("p2");
  });

  it("letzter Solventer gewinnt: game-over + win-Event", () => {
    const s = makeGame(2);
    setOwner(s, 39, "p2");
    pl(s, "p1").cash = 0;
    let r = landOn(s, 39);
    r = act(r.state, "p1", { type: "bankrupt" });
    expect(r.state.phase).toBe("game-over");
    expect(r.state.winnerId).toBe("p2");
    expect(r.events.some((e) => e.type === "win")).toBe(true);
    expect(() => act(r.state, "p2", { type: "roll" })).toThrow(/vorbei/);
  });
});

/* ------------------------------------------------------------------ */
/* Trades                                                              */
/* ------------------------------------------------------------------ */

describe("Trades", () => {
  function offer(over: Partial<{ cash: number; properties: number[]; jailCards: number }> = {}) {
    return { cash: 0, properties: [], jailCards: 0, ...over };
  }

  it("Accept tauscht Cash, Grundstücke und Joker komplett", () => {
    const s = makeGame();
    setOwner(s, 1, "p1");
    setOwner(s, 6, "p2");
    pl(s, "p2").getOutOfJailCards = 1;
    let r = act(s, "p1", {
      type: "trade-propose",
      offer: {
        fromId: "p1",
        toId: "p2",
        offer: offer({ cash: 100, properties: [1] }),
        request: offer({ properties: [6], jailCards: 1 }),
      },
    });
    expect(r.state.trades).toHaveLength(1);
    expect(r.events.some((e) => e.type === "trade-proposed")).toBe(true);
    r = act(r.state, "p2", { type: "trade-respond", tradeId: r.state.trades[0].id, accept: true });
    expect(r.state.trades).toHaveLength(0);
    expect(getOwnership(r.state, 1)!.ownerId).toBe("p2");
    expect(getOwnership(r.state, 6)!.ownerId).toBe("p1");
    expect(pl(r.state, "p1").cash).toBe(1400);
    expect(pl(r.state, "p2").cash).toBe(1600);
    expect(pl(r.state, "p1").getOutOfJailCards).toBe(1);
    expect(pl(r.state, "p2").getOutOfJailCards).toBe(0);
    expect(r.events.some((e) => e.type === "trade-accepted")).toBe(true);
  });

  it("Propose-Validierung: fremde Deals, bebaute Gruppen, fehlende Joker, max 3", () => {
    const s = makeGame();
    setOwner(s, 1, "p1");
    setOwner(s, 3, "p1", { houses: 1 });
    expect(() =>
      act(s, "p1", {
        type: "trade-propose",
        offer: { fromId: "p2", toId: "p1", offer: offer(), request: offer() },
      })
    ).toThrow(/eigene/);
    expect(() =>
      act(s, "p1", {
        type: "trade-propose",
        offer: { fromId: "p1", toId: "p2", offer: offer({ properties: [1] }), request: offer() },
      })
    ).toThrow(/Gebäude/);
    expect(() =>
      act(s, "p1", {
        type: "trade-propose",
        offer: { fromId: "p1", toId: "p2", offer: offer(), request: offer({ jailCards: 1 }) },
      })
    ).toThrow(/Joker/);

    let st = makeGame();
    for (let i = 0; i < 3; i++) {
      st = act(st, "p1", {
        type: "trade-propose",
        offer: { fromId: "p1", toId: "p2", offer: offer({ cash: 10 }), request: offer() },
      }).state;
    }
    expect(() =>
      act(st, "p1", {
        type: "trade-propose",
        offer: { fromId: "p1", toId: "p2", offer: offer({ cash: 10 }), request: offer() },
      })
    ).toThrow(/3 offene/);
  });

  it("Decline & Cancel: nur die richtigen Parteien, Deal verschwindet", () => {
    const s = makeGame();
    let r = act(s, "p1", {
      type: "trade-propose",
      offer: { fromId: "p1", toId: "p2", offer: offer({ cash: 50 }), request: offer() },
    });
    const tradeId = r.state.trades[0].id;
    expect(() => act(r.state, "p3", { type: "trade-respond", tradeId, accept: true })).toThrow(GameError);
    expect(() => act(r.state, "p2", { type: "trade-cancel", tradeId })).toThrow(/Anbieter/);
    const declined = act(r.state, "p2", { type: "trade-respond", tradeId, accept: false });
    expect(declined.state.trades).toHaveLength(0);
    expect(pl(declined.state, "p1").cash).toBe(1500);
    expect(declined.events.some((e) => e.type === "trade-declined")).toBe(true);

    const r2 = act(r.state, "p1", { type: "trade-cancel", tradeId });
    expect(r2.state.trades).toHaveLength(0);
    expect(r2.events.some((e) => e.type === "trade-cancelled")).toBe(true);
  });

  it("Accept revalidiert: geplatzte Deals werden automatisch abgelehnt", () => {
    const s = makeGame();
    let r = act(s, "p1", {
      type: "trade-propose",
      offer: { fromId: "p1", toId: "p2", offer: offer({ cash: 100 }), request: offer() },
    });
    const st = r.state;
    pl(st, "p1").cash = 50; // p1 verprasst das Cash zwischendurch
    r = act(st, "p2", { type: "trade-respond", tradeId: st.trades[0].id, accept: true });
    expect(r.state.trades).toHaveLength(0);
    expect(pl(r.state, "p1").cash).toBe(50);
    expect(pl(r.state, "p2").cash).toBe(1500);
    expect(r.events.some((e) => e.type === "trade-declined")).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Zugfolge, Determinismus, Purity, Log                                */
/* ------------------------------------------------------------------ */

describe("Zugfolge & Meta", () => {
  it("end-turn überspringt insolvente Spieler", () => {
    const s = makeGame();
    pl(s, "p2").bankrupt = true;
    s.phase = "awaiting-end";
    const r = act(s, "p1", { type: "end-turn" });
    expect(r.state.currentPlayerId).toBe("p3");
    expect(r.state.phase).toBe("awaiting-roll");
  });

  it("netWorth & Gruppen-Helper rechnen korrekt", () => {
    const s = makeGame();
    pl(s, "p1").cash = 1000;
    setOwner(s, 1, "p1", { houses: 2 });
    setOwner(s, 3, "p1", { mortgaged: true });
    // 1000 + 60 (Preis) + 2×50 (Offices) + 30 (Hypothekenwert) = 1190
    expect(netWorth(s, "p1")).toBe(1190);
    expect(countOwnedInGroup(s, "p1", "sidehustle")).toBe(2);
    expect(ownsFullGroup(s, "p1", "sidehustle")).toBe(true);
    expect(ownsFullGroup(s, "p2", "sidehustle")).toBe(false);
  });

  it("Determinismus: gleicher Seed + gleiche Aktionen ⇒ identische States", () => {
    function autoStep(state: GameState): GameState {
      switch (state.phase) {
        case "awaiting-roll": {
          const p = cur(state);
          return act(state, p.id, { type: p.inJail ? "jail-roll" : "roll" }).state;
        }
        case "awaiting-buy": {
          const p = cur(state);
          const tile = getTile(p.position);
          const canBuy = isOwnable(tile) && p.cash >= tile.price;
          return act(state, p.id, canBuy ? { type: "buy" } : { type: "decline-buy" }).state;
        }
        case "awaiting-end":
          return act(state, state.currentPlayerId, { type: "end-turn" }).state;
        case "auction":
          return act(state, state.auction!.turnId, { type: "auction-pass" }).state;
        case "awaiting-debt":
          return act(state, state.debt!.debtorId, { type: "bankrupt" }).state;
        case "game-over":
          return state;
      }
    }
    let a = makeGame(3, 1234);
    let b = makeGame(3, 1234);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    for (let i = 0; i < 80; i++) {
      a = autoStep(a);
      b = autoStep(b);
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    }
  });

  it("applyAction mutiert den Input-State nicht", () => {
    const s = makeGame();
    s.rngSeed = seedSum(9);
    const snapshot = structuredClone(s);
    act(s, "p1", { type: "roll" });
    expect(s).toEqual(snapshot);
  });

  it("Log bleibt bei MAX_LOG_EVENTS gedeckelt, Neuestes zuletzt", () => {
    const s = makeGame();
    s.log = Array.from({ length: MAX_LOG_EVENTS }, (_, i): GameEvent => ({
      id: i,
      type: "info",
      text: `alt-${i}`,
    }));
    s.nextEventId = MAX_LOG_EVENTS;
    s.rngSeed = seedSum(9);
    const r = act(s, "p1", { type: "roll" });
    expect(r.state.log.length).toBeLessThanOrEqual(MAX_LOG_EVENTS);
    expect(r.state.log[r.state.log.length - 1]).toEqual(r.events[r.events.length - 1]);
    expect(r.state.log[0].text).not.toBe("alt-0"); // Älteste sind rausgerollt
  });
});

/* ------------------------------------------------------------------ */
/* Hausregel: Sylt-Urlaub (Free-Parking-Topf)                          */
/* ------------------------------------------------------------------ */

describe("Hausregel Sylt-Urlaub", () => {
  /** Spiel mit aktiver Sylt-Jackpot-Regel (Default wäre aus). */
  function ruleGame(n = 3, seed = 42): GameState {
    const s = makeGame(n, seed);
    s.houseRules.freeParkingJackpot = true;
    return s;
  }

  /** Legt die Karte oben aufs Hustle-Deck und landet mit p1 auf Feld 7. */
  function drawCard(s: GameState, cardId: string) {
    s.decks.hustle = [hi(cardId)];
    return landOn(s, 7);
  }

  it("Steuer fließt in den Topf statt zur Bank", () => {
    const r = landOn(ruleGame(), 4); // STEUERNACHZAHLUNG 200
    expect(pl(r.state, "p1").cash).toBe(1300);
    expect(r.state.syltPot).toBe(200);
    expect(r.events.some((e) => e.type === "tax")).toBe(true);
  });

  it("Regel aus (Default): Steuer verschwindet bei der Bank, Topf bleibt leer", () => {
    const r = landOn(makeGame(), 4);
    expect(pl(r.state, "p1").cash).toBe(1300);
    expect(r.state.syltPot).toBe(0);
  });

  it("Karten-Strafe fließt in den Topf", () => {
    const r = drawCard(ruleGame(), "h-thelen-raus"); // money (−) 100
    expect(pl(r.state, "p1").cash).toBe(1400);
    expect(r.state.syltPot).toBe(100);
  });

  it("Sanierungskosten fließen in den Topf", () => {
    const s = ruleGame();
    setOwner(s, 6, "p1", { houses: 3 });
    setOwner(s, 8, "p1", { houses: 5 });
    setOwner(s, 9, "p1");
    const r = drawCard(s, "h-sanierung"); // 3×25 + 1×100 = 175
    expect(r.state.syltPot).toBe(175);
  });

  it("Kaution (jail-pay) fließt in den Topf", () => {
    const s = ruleGame();
    const p = pl(s, "p1");
    p.inJail = true;
    p.position = 10;
    const r = act(s, "p1", { type: "jail-pay" });
    expect(r.state.syltPot).toBe(JAIL_FINE);
    expect(pl(r.state, "p1").cash).toBe(1500 - JAIL_FINE);
  });

  it("Wer auf Sylt landet, kassiert den ganzen Topf — danach ist er leer", () => {
    const s = ruleGame();
    s.syltPot = 250;
    const r = landOn(s, 20); // SYLT-URLAUB
    expect(pl(r.state, "p1").cash).toBe(1750);
    expect(r.state.syltPot).toBe(0);
    const ev = r.events.find((e) => e.type === "free-parking");
    expect(ev?.amount).toBe(250);
  });

  it("Leerer Topf: Landen auf Sylt zahlt nichts aus", () => {
    const r = landOn(ruleGame(), 20);
    expect(pl(r.state, "p1").cash).toBe(1500);
    expect(r.state.syltPot).toBe(0);
    expect(r.events.some((e) => e.type === "free-parking")).toBe(false);
  });

  it("Auktions-Kaufpreis geht an die Bank, NICHT in den Topf", () => {
    const s = ruleGame(2);
    let r = landOn(s, 1); // Dropshipping GmbH (60), unbesessen → kaufbar
    expect(r.state.phase).toBe("awaiting-buy");
    r = act(r.state, "p1", { type: "decline-buy" }); // → Auktion
    r = act(r.state, "p2", { type: "auction-bid", amount: 60 });
    r = act(r.state, "p1", { type: "auction-pass" }); // p2 gewinnt für 60
    expect(getOwnership(r.state, 1)?.ownerId).toBe("p2");
    expect(r.state.syltPot).toBe(0);
  });

  it("Geparkte Bank-Schuld füllt den Topf erst beim Tilgen", () => {
    const s = ruleGame();
    setOwner(s, 39, "p1"); // EZB-Tower (400) zum Beleihen
    pl(s, "p1").cash = 100;
    let r = landOn(s, 4); // Steuer 200 > 100 → Schuld bei der Bank
    expect(r.state.debt).toMatchObject({ creditorId: null, amount: 200, toPot: true });
    expect(r.state.syltPot).toBe(0); // noch nicht gezahlt
    r = act(r.state, "p1", { type: "mortgage", tileId: 39 }); // +200 → Schuld settelt
    expect(r.state.debt).toBeNull();
    expect(r.state.syltPot).toBe(200);
    expect(pl(r.state, "p1").cash).toBe(100); // 100 + 200 − 200
  });
});
