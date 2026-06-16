/**
 * HUSTLEPOLY — Smoke-Test (E2E)
 * =============================
 * 3 Bots verbinden sich per Socket.IO mit einem laufenden Dev-Server,
 * erstellen einen Room, joinen, starten und spielen ein komplettes Game —
 * rein Snapshot-getrieben über `room:state`-Broadcasts.
 *
 * Erfolg (exit 0): phase === "game-over" ODER 300 Turns erreicht.
 * Fehler (exit 1): 15 s ohne State-Änderung (Stall) oder harter Fehler.
 *
 * Läuft via tsx (`npm run smoke`) — NUR relative Imports.
 */
import { io, type Socket } from "socket.io-client";

import { BOARD, getStreetsOfGroup } from "../src/lib/board";
import { formatMoney } from "../src/lib/format";
import type {
    ClientToServerEvents,
    GameState,
    PlayerAction,
    RoomSnapshot,
    ServerToClientEvents,
    TokenId,
} from "../src/lib/types";
import { JAIL_FINE, MIN_BID_INCREMENT, DEFAULT_HOUSE_RULES } from "../src/lib/types";

type BotSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const PORT = Number.parseInt(process.env.PORT ?? "3001", 10);
const URL = `http://localhost:${PORT}`;
const MAX_TURNS = 300;
const STALL_MS = 15_000;
const ACK_TIMEOUT_MS = 10_000;

const BOT_SPECS: { name: string; token: TokenId }[] = [
    { name: "Wolf von Mainhattan", token: "weste" },
    { name: "Chad Kapital", token: "porsche" },
    { name: "Lina Leverage", token: "rolex" },
];

interface Bot {
    index: number;
    name: string;
    socket: BotSocket;
    playerId: string;
    latest: RoomSnapshot | null;
    lastFp: string;
    acting: boolean;
}

const bots: Bot[] = [];
let finished = false;
let lastProgressAt = Date.now();
let maxSeenEventId = -1;
let lastLoggedTurn = -1;
let stallTimer: ReturnType<typeof setInterval> | null = null;

function shutdown(code: number, message: string): void {
    if (finished) return;
    finished = true;
    console.log(message);
    if (stallTimer) clearInterval(stallTimer);
    for (const bot of bots) bot.socket.disconnect();
    process.exit(code);
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ------------------------------------------------------------------ */
/* Bot-Hirn: Kandidaten-Aktionen in Prioritätsreihenfolge               */
/* ------------------------------------------------------------------ */

function decide(g: GameState, me: string): PlayerAction[] {
    const my = g.players.find((p) => p.id === me);
    if (!my || my.bankrupt || g.phase === "game-over") return [];

    // 1) Schulden — nur der Schuldner handelt: verkaufen/beleihen, sonst Insolvenz.
    if (g.phase === "awaiting-debt" && g.debt && g.debt.debtorId === me) {
        const candidates: PlayerAction[] = [];
        for (const [tidStr, own] of Object.entries(g.properties)) {
            if (own.ownerId !== me) continue;
            const tid = Number(tidStr);
            const tile = BOARD[tid];
            if (tile.type === "street" && own.houses > 0) {
                // Even-Build-Regel: nur von Straßen mit Maximalbestand verkaufen.
                const groupMax = Math.max(...getStreetsOfGroup(tile.group).map((s) => g.properties[s.id]?.houses ?? 0));
                if (own.houses >= groupMax) {
                    candidates.push({ type: "sell-house", tileId: tid });
                }
            }
        }
        for (const [tidStr, own] of Object.entries(g.properties)) {
            if (own.ownerId !== me || own.mortgaged) continue;
            const tid = Number(tidStr);
            const tile = BOARD[tid];
            if (tile.type === "street") {
                const groupHouses = getStreetsOfGroup(tile.group).reduce(
                    (sum, s) => sum + (g.properties[s.id]?.houses ?? 0),
                    0,
                );
                if (groupHouses === 0) candidates.push({ type: "mortgage", tileId: tid });
            } else if (tile.type === "station" || tile.type === "utility") {
                candidates.push({ type: "mortgage", tileId: tid });
            }
        }
        candidates.push({ type: "bankrupt" });
        return candidates;
    }

    // 2) Auktion — nur wer am Bieten ist: selten klein bieten, meistens passen.
    if (g.phase === "auction" && g.auction) {
        if (g.auction.turnId !== me) return [];
        const candidates: PlayerAction[] = [];
        const tile = BOARD[g.auction.tileId];
        const price = "price" in tile ? tile.price : 0;
        const bid = g.auction.highestBid + MIN_BID_INCREMENT;
        if (Math.random() < 0.3 && bid <= my.cash && bid <= price) {
            candidates.push({ type: "auction-bid", amount: bid });
        }
        candidates.push({ type: "auction-pass" });
        return candidates;
    }

    // 3) Alles weitere nur, wenn ich dran bin.
    if (g.currentPlayerId !== me) return [];

    switch (g.phase) {
        case "awaiting-roll": {
            if (my.inJail) {
                const candidates: PlayerAction[] = [];
                if (my.cash >= JAIL_FINE) candidates.push({ type: "jail-pay" });
                if (my.getOutOfJailCards > 0) candidates.push({ type: "jail-card" });
                candidates.push({ type: "jail-roll" });
                return candidates;
            }
            return [{ type: "roll" }];
        }
        case "awaiting-buy": {
            const tile = BOARD[my.position];
            const price = "price" in tile ? tile.price : 0;
            return my.cash >= price ? [{ type: "buy" }, { type: "decline-buy" }] : [{ type: "decline-buy" }];
        }
        case "awaiting-end":
            return [{ type: "end-turn" }];
        default:
            return [];
    }
}

/* ------------------------------------------------------------------ */
/* Snapshot-Pumpe pro Bot                                              */
/* ------------------------------------------------------------------ */

function fingerprint(g: GameState): string {
    return [
        g.nextEventId,
        g.phase,
        g.currentPlayerId,
        g.auction?.turnId ?? "",
        g.auction?.highestBid ?? "",
        g.debt?.debtorId ?? "",
        g.debt?.amount ?? "",
    ].join("|");
}

async function sendAction(
    socket: BotSocket,
    action: PlayerAction,
): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
        const res = await socket.timeout(ACK_TIMEOUT_MS).emitWithAck("game:action", action);
        return res.ok ? { ok: true } : { ok: false, error: res.error };
    } catch {
        return { ok: false, error: "Ack-Timeout" };
    }
}

async function pump(bot: Bot): Promise<void> {
    if (bot.acting || finished) return;
    bot.acting = true;
    try {
        for (;;) {
            if (finished) return;
            const g = bot.latest?.game;
            if (!g) return;
            if (g.phase === "game-over") {
                const winner = g.players.find((p) => p.id === g.winnerId);
                shutdown(
                    0,
                    `🏆 GAME OVER nach ${g.turn} Turns — Winner: ${winner?.name ?? "?"} mit ${formatMoney(winner?.cash ?? 0)} Cash. Exit erfolgreich.`,
                );
                return;
            }
            if (g.turn >= MAX_TURNS) {
                shutdown(
                    0,
                    `⏱️ ${MAX_TURNS} Turns erreicht ohne Game-Over — zählt trotzdem als Erfolg. Markt bleibt halt volatil.`,
                );
                return;
            }
            const fp = fingerprint(g);
            if (bot.lastFp === fp) return;
            bot.lastFp = fp;

            const candidates = decide(g, bot.playerId);
            if (candidates.length === 0) continue; // ggf. neuen latest checken

            await delay(15); // kurz settlen lassen
            let acted = false;
            for (const action of candidates) {
                const res = await sendAction(bot.socket, action);
                if (res.ok) {
                    acted = true;
                    break;
                }
                console.log(`   … ${bot.name}: ${action.type} abgelehnt (${res.error})`);
            }
            if (!acted) {
                console.warn(`!! ${bot.name} hat für phase=${g.phase} keine akzeptierte Aktion gefunden`);
            }
        }
    } finally {
        bot.acting = false;
    }
}

function onState(bot: Bot, snap: RoomSnapshot): void {
    bot.latest = snap;
    const g = snap.game;
    if (g) {
        if (g.nextEventId > maxSeenEventId) {
            maxSeenEventId = g.nextEventId;
            lastProgressAt = Date.now();
        }
        if (bot.index === 0 && g.turn !== lastLoggedTurn && g.turn % 10 === 0) {
            lastLoggedTurn = g.turn;
            const current = g.players.find((p) => p.id === g.currentPlayerId);
            const cashLine = g.players
                .map((p) => `${p.name.split(" ")[0]}: ${formatMoney(p.cash)}${p.bankrupt ? " ☠️" : ""}`)
                .join(" | ");
            console.log(`[Turn ${g.turn}] phase=${g.phase}, dran: ${current?.name ?? "?"} — ${cashLine}`);
        }
    }
    void pump(bot);
}

/* ------------------------------------------------------------------ */
/* Setup                                                               */
/* ------------------------------------------------------------------ */

function connectSocket(): Promise<BotSocket> {
    return new Promise((resolve, reject) => {
        const socket: BotSocket = io(URL, {
            forceNew: true,
            reconnection: true,
            timeout: ACK_TIMEOUT_MS,
        });
        const timer = setTimeout(
            () => reject(new Error(`Keine Verbindung zu ${URL} — läuft der Server?`)),
            ACK_TIMEOUT_MS,
        );
        socket.once("connect", () => {
            clearTimeout(timer);
            resolve(socket);
        });
        socket.once("connect_error", (err) => {
            clearTimeout(timer);
            reject(new Error(`connect_error: ${err.message}`));
        });
    });
}

async function main(): Promise<void> {
    console.log(`🤖 HUSTLEPOLY Smoke-Test — 3 Bots gegen ${URL}`);

    const sockets: BotSocket[] = [];
    for (const _spec of BOT_SPECS) {
        sockets.push(await connectSocket());
    }

    // Room erstellen (Bot 0 = Host) und joinen.
    const host = sockets[0];
    const created = await host.timeout(ACK_TIMEOUT_MS).emitWithAck("room:create", {
        name: BOT_SPECS[0].name,
        token: BOT_SPECS[0].token,
    });
    if (!created.ok) throw new Error(`room:create fehlgeschlagen: ${created.error}`);
    const roomId = created.data.roomId;
    console.log(`📈 Room erstellt: ${roomId}`);

    const playerIds: string[] = [created.data.playerId];
    for (let i = 1; i < BOT_SPECS.length; i++) {
        const joined = await sockets[i].timeout(ACK_TIMEOUT_MS).emitWithAck("room:join", {
            roomId,
            name: BOT_SPECS[i].name,
            token: BOT_SPECS[i].token,
        });
        if (!joined.ok) throw new Error(`room:join fehlgeschlagen: ${joined.error}`);
        playerIds.push(joined.data.playerId);
        console.log(`🤝 ${BOT_SPECS[i].name} ist drin.`);
    }

    // Bots verdrahten, bevor das Spiel startet.
    for (let i = 0; i < BOT_SPECS.length; i++) {
        const bot: Bot = {
            index: i,
            name: BOT_SPECS[i].name,
            socket: sockets[i],
            playerId: playerIds[i],
            latest: null,
            lastFp: "",
            acting: false,
        };
        bots.push(bot);
        bot.socket.on("room:state", (snap) => onState(bot, snap));
        bot.socket.on("room:closed", (reason) => {
            shutdown(1, `❌ Room wurde geschlossen: ${reason}`);
        });
    }

    // Stall-Detektor: 15 s ohne State-Änderung => Fehler.
    lastProgressAt = Date.now();
    stallTimer = setInterval(() => {
        if (Date.now() - lastProgressAt > STALL_MS) {
            const g = bots[0]?.latest?.game;
            shutdown(
                1,
                `❌ STALL: ${STALL_MS / 1000}s ohne State-Änderung (turn=${g?.turn ?? "?"}, phase=${g?.phase ?? "?"}, dran=${g?.currentPlayerId ?? "?"}).`,
            );
        }
    }, 1000);

    const started = await host
        .timeout(ACK_TIMEOUT_MS)
        .emitWithAck("game:start", { houseRules: DEFAULT_HOUSE_RULES });
    if (!started.ok) throw new Error(`game:start fehlgeschlagen: ${started.error}`);
    console.log("🔔 IPO durch — das Game läuft. Bots traden jetzt unbeaufsichtigt.");
}

process.on("unhandledRejection", (err) => {
    shutdown(1, `❌ Unhandled Rejection: ${String(err)}`);
});

main().catch((err: unknown) => {
    shutdown(1, `❌ Smoke-Test-Fehler: ${err instanceof Error ? err.message : String(err)}`);
});
