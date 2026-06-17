/**
 * HUSTLEPOLY — Realtime Game Manager
 * ==================================
 * In-Memory-Räume, Lobby-Verwaltung und alle Socket-Handler.
 * Der Server ist autoritativ: Clients senden nur PlayerActions, validiert
 * wird ausschließlich über die Pure-Engine (src/lib/engine).
 *
 * WICHTIG: Wird von tsx ausgeführt — NUR relative Imports, kein `@/`-Alias.
 */
import { randomUUID } from "node:crypto";
import type { Server, Socket } from "socket.io";

import { applyAction, createGame, GameError } from "../lib/engine";
import { decideBotActions, pickBotName } from "./bots";
import { TOKENS } from "../lib/tokens";
import {
  clampStartCash,
  isBotLevel,
  MAX_PLAYERS,
  MIN_PLAYERS,
  type AckResponse,
  type BotLevel,
  type ClientToServerEvents,
  type GameState,
  type HouseRules,
  type LobbyPlayer,
  type RoomSnapshot,
  type ServerToClientEvents,
  type TokenId,
} from "../lib/types";

type IOServer = Server<ClientToServerEvents, ServerToClientEvents>;
type IOSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

interface Room {
  id: string;
  hostId: string;
  lobby: LobbyPlayer[];
  game: GameState | null;
  /** läuft, wenn niemand mehr connected ist — Raum wird nach 10 min gelöscht */
  cleanupTimer: NodeJS.Timeout | null;
  /** playerId → Spielstärke aller KI-Mitspieler im Raum (Lobby + Spiel). */
  bots: Map<string, BotLevel>;
  /** getakteter Timer für den nächsten Bot-Zug (max. einer pro Raum). */
  botTimer: NodeJS.Timeout | null;
}

interface Session {
  roomId: string;
  playerId: string;
}

/** Leere Räume werden nach 10 Minuten abgewickelt. */
const EMPTY_ROOM_TTL_MS = 10 * 60 * 1000;

/** Denk-/Animationspause zwischen zwei Bot-Aktionen (ms). */
const BOT_STEP_MS = 750;

/* Ticker-Style-Codes: 3 Buchstaben + 1 Ziffer, ohne verwechselbare Zeichen. */
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE_DIGITS = "23456789";

function pick(chars: string): string {
  return chars.charAt(Math.floor(Math.random() * chars.length));
}

function isValidToken(token: unknown): token is TokenId {
  return TOKENS.some((t) => t.id === token);
}

function normalizeRoomId(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toUpperCase() : "";
}

function safeAck<T>(ack: unknown, res: AckResponse<T>): void {
  if (typeof ack === "function") {
    (ack as (r: AckResponse<T>) => void)(res);
  }
}

export function attachGameManager(io: IOServer): void {
  const rooms = new Map<string, Room>();
  /** socket.id -> Session */
  const sessions = new Map<string, Session>();
  /** `${roomId}:${playerId}` -> socket.id des aktuell aktiven Sockets */
  const activeSockets = new Map<string, string>();

  const playerKey = (roomId: string, playerId: string) =>
    `${roomId}:${playerId}`;

  function generateRoomCode(): string {
    for (;;) {
      const code =
        pick(CODE_LETTERS) + pick(CODE_LETTERS) + pick(CODE_LETTERS) + pick(CODE_DIGITS);
      if (!rooms.has(code)) return code;
    }
  }

  function snapshotOf(room: Room): RoomSnapshot {
    return {
      roomId: room.id,
      hostId: room.hostId,
      lobby: room.lobby,
      game: room.game,
    };
  }

  function broadcast(room: Room): void {
    io.to(room.id).emit("room:state", snapshotOf(room));
  }

  function setConnected(room: Room, playerId: string, connected: boolean): void {
    const lp = room.lobby.find((p) => p.id === playerId);
    if (lp) lp.connected = connected;
    const gp = room.game?.players.find((p) => p.id === playerId);
    if (gp) gp.connected = connected;
  }

  /**
   * Sitzt noch ein MENSCH (kein Bot) connected im Raum? Bots zählen bewusst
   * nicht: ein Raum, in dem nur noch Bots „spielen", soll trotzdem nach der
   * TTL abgewickelt werden.
   */
  function hasConnectedHuman(room: Room): boolean {
    const human = (p: { id: string; connected: boolean }) =>
      p.connected && !room.bots.has(p.id);
    return (
      room.lobby.some(human) || (room.game?.players.some(human) ?? false)
    );
  }

  function cancelCleanup(room: Room): void {
    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }
  }

  function cancelBotTimer(room: Room): void {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
  }

  function closeRoom(room: Room, reason: string): void {
    cancelCleanup(room);
    cancelBotTimer(room);
    io.to(room.id).emit("room:closed", reason);
    io.in(room.id).socketsLeave(room.id);
    rooms.delete(room.id);
    for (const [key] of activeSockets) {
      if (key.startsWith(`${room.id}:`)) activeSockets.delete(key);
    }
    for (const [socketId, sess] of sessions) {
      if (sess.roomId === room.id) sessions.delete(socketId);
    }
  }

  function scheduleCleanup(room: Room): void {
    cancelCleanup(room);
    room.cleanupTimer = setTimeout(() => {
      const current = rooms.get(room.id);
      if (current && !hasConnectedHuman(current)) {
        closeRoom(current, "Raum wegen Inaktivität abgewickelt — alle offline.");
      }
    }, EMPTY_ROOM_TTL_MS);
  }

  /* ---------------------------------------------------------------- */
  /* Bot-Treiber                                                       */
  /* ---------------------------------------------------------------- */

  /**
   * Welcher Bot ist gerade am Zug? Reihenfolge identisch zu decideBotActions:
   * eingehender Deal → Schulden → Auktion → regulärer Zug. null = es ist ein
   * Mensch dran oder niemand muss handeln.
   */
  function pickBotActor(
    game: GameState,
    bots: Map<string, BotLevel>
  ): { id: string; level: BotLevel } | null {
    if (game.phase === "game-over") return null;
    const as = (id: string | null | undefined) => {
      const level = id ? bots.get(id) : undefined;
      return id && level ? { id, level } : null;
    };

    // 1) Offener Deal an einen Bot adressiert.
    const incoming = game.trades.find((t) => bots.has(t.toId));
    if (incoming) return as(incoming.toId);

    // 2) Schuldner ist ein Bot.
    if (game.phase === "awaiting-debt" && game.debt) {
      const hit = as(game.debt.debtorId);
      if (hit) return hit;
    }

    // 3) Bot ist am Bieten.
    if (game.phase === "auction" && game.auction) {
      const hit = as(game.auction.turnId);
      if (hit) return hit;
    }

    // 4) Bot ist regulär am Zug.
    if (
      game.phase === "awaiting-roll" ||
      game.phase === "awaiting-buy" ||
      game.phase === "awaiting-end"
    ) {
      const hit = as(game.currentPlayerId);
      if (hit) return hit;
    }
    return null;
  }

  /**
   * Plant den nächsten Bot-Zug (genau ein Timer pro Raum). Jeder Tick führt
   * GENAU EINE akzeptierte Aktion aus, broadcastet und plant sich neu, bis ein
   * Mensch dran ist oder das Spiel vorbei ist. Pausiert, sobald kein Mensch
   * mehr connected ist (dann übernimmt die normale Raum-Cleanup-Logik).
   */
  function scheduleBotStep(room: Room): void {
    cancelBotTimer(room);
    if (!room.game || room.game.phase === "game-over") return;
    if (!hasConnectedHuman(room)) return; // niemand schaut zu → pausieren
    if (!pickBotActor(room.game, room.bots)) return; // Mensch ist dran

    room.botTimer = setTimeout(() => {
      const current = rooms.get(room.id);
      if (!current) return;
      current.botTimer = null;
      const game = current.game;
      if (!game || game.phase === "game-over") return;
      if (!hasConnectedHuman(current)) return;

      const actor = pickBotActor(game, current.bots);
      if (!actor) return;

      const candidates = decideBotActions(game, actor.id, actor.level);
      let applied = false;
      for (const action of candidates) {
        try {
          const { state, events } = applyAction(game, actor.id, action);
          current.game = state;
          applied = true;
          broadcast(current);
          io.to(current.id).emit("game:events", events);
          break;
        } catch (err) {
          if (!(err instanceof GameError)) {
            console.error("[hustlepoly] Bot-Aktion crashte:", err);
            break;
          }
          // GameError → nächsten Kandidaten versuchen.
        }
      }
      if (!applied) {
        // Sollte dank garantiert-legaler Fallback-Aktion nie passieren; ohne
        // Reschedule brechen wir lieber ab, statt eine Endlosschleife zu drehen.
        console.warn(
          `[hustlepoly] Bot ${actor.id} fand keine legale Aktion (phase=${game.phase}).`
        );
        return;
      }
      scheduleBotStep(current);
    }, BOT_STEP_MS);
  }

  /** Bindet einen Socket an Raum + Spieler (inkl. Takeover alter Sockets). */
  function bind(socket: IOSocket, room: Room, playerId: string): void {
    const key = playerKey(room.id, playerId);
    const previousSocketId = activeSockets.get(key);
    if (previousSocketId && previousSocketId !== socket.id) {
      // Takeover: alter Tab/Socket verliert die Identität.
      sessions.delete(previousSocketId);
      io.sockets.sockets.get(previousSocketId)?.leave(room.id);
    }
    sessions.set(socket.id, { roomId: room.id, playerId });
    activeSockets.set(key, socket.id);
    void socket.join(room.id);
    cancelCleanup(room);
  }

  /**
   * Löst die aktuelle Bindung eines Sockets (leave & disconnect).
   * Lobby: Spieler fliegt sofort raus. Im Spiel: nur connected=false.
   */
  function detach(socket: IOSocket): void {
    const sess = sessions.get(socket.id);
    if (!sess) return;
    sessions.delete(socket.id);
    socket.leave(sess.roomId);

    const key = playerKey(sess.roomId, sess.playerId);
    if (activeSockets.get(key) !== socket.id) return; // veralteter Socket
    activeSockets.delete(key);

    const room = rooms.get(sess.roomId);
    if (!room) return;

    if (!room.game) {
      // Lobby: Mensch sofort entfernen (Bots haben keine Sockets, lösen also
      // nie detach aus). Bleiben nur noch Bots übrig → Lobby auflösen.
      room.lobby = room.lobby.filter((p) => p.id !== sess.playerId);
      const humans = room.lobby.filter((p) => !room.bots.has(p.id));
      if (humans.length === 0) {
        closeRoom(room, "Lobby aufgelöst — keine menschlichen Player mehr.");
        return;
      }
      // Host muss immer ein Mensch sein.
      if (room.hostId === sess.playerId || room.bots.has(room.hostId)) {
        room.hostId = humans[0].id;
      }
      broadcast(room);
    } else {
      setConnected(room, sess.playerId, false);
      broadcast(room);
      if (!hasConnectedHuman(room)) scheduleCleanup(room);
    }
  }

  /** Validiert Name + Token; gibt deutsche Fehlermeldung oder null zurück. */
  function validatePlayer(
    name: string,
    token: unknown,
    room: Room | null
  ): string | null {
    if (name.length < 1 || name.length > 20) {
      return "Dein Name braucht 1–20 Zeichen. Personal Brand, aber kompakt.";
    }
    if (!isValidToken(token)) {
      return "Ungültige Spielfigur. Nice try.";
    }
    if (room) {
      if (
        room.lobby.some((p) => p.name.toLowerCase() === name.toLowerCase())
      ) {
        return "Der Name ist hier schon vergeben — bau dir eine eigene Personal Brand.";
      }
      if (room.lobby.some((p) => p.token === token)) {
        return "Die Spielfigur hat sich schon jemand gesichert. First come, first serve.";
      }
    }
    return null;
  }

  io.on("connection", (socket: IOSocket) => {
    /* ---------------------------------------------------------------- */
    /* Lobby                                                             */
    /* ---------------------------------------------------------------- */

    socket.on("room:create", (payload, ack) => {
      const name =
        typeof payload?.name === "string" ? payload.name.trim() : "";
      const error = validatePlayer(name, payload?.token, null);
      if (error) return safeAck(ack, { ok: false, error });

      detach(socket); // falls der Socket schon irgendwo drinhängt

      const roomId = generateRoomCode();
      const playerId = randomUUID();
      const room: Room = {
        id: roomId,
        hostId: playerId,
        lobby: [{ id: playerId, name, token: payload.token, connected: true }],
        game: null,
        cleanupTimer: null,
        bots: new Map(),
        botTimer: null,
      };
      rooms.set(roomId, room);
      bind(socket, room, playerId);

      safeAck(ack, { ok: true, data: { roomId, playerId } });
      broadcast(room);
    });

    socket.on("room:join", (payload, ack) => {
      const roomId = normalizeRoomId(payload?.roomId);
      const room = rooms.get(roomId);
      if (!room) {
        return safeAck(ack, {
          ok: false,
          error: "Room nicht gefunden — falscher Ticker?",
        });
      }
      if (room.game) {
        return safeAck(ack, {
          ok: false,
          error:
            "Das Game läuft schon. Reinkommen geht nur per Rejoin mit gespeicherter Identität.",
        });
      }
      if (room.lobby.length >= MAX_PLAYERS) {
        return safeAck(ack, {
          ok: false,
          error: "Room ist voll — max. 6 Player, wie im Founders-Chat.",
        });
      }
      const name =
        typeof payload?.name === "string" ? payload.name.trim() : "";
      const error = validatePlayer(name, payload?.token, room);
      if (error) return safeAck(ack, { ok: false, error });

      detach(socket);

      const playerId = randomUUID();
      room.lobby.push({ id: playerId, name, token: payload.token, connected: true });
      bind(socket, room, playerId);

      safeAck(ack, { ok: true, data: { roomId: room.id, playerId } });
      broadcast(room);
    });

    socket.on("room:rejoin", (payload, ack) => {
      const roomId = normalizeRoomId(payload?.roomId);
      const playerId =
        typeof payload?.playerId === "string" ? payload.playerId : "";
      const room = rooms.get(roomId);
      if (!room) {
        return safeAck(ack, {
          ok: false,
          error: "Room existiert nicht mehr — Position wurde liquidiert.",
        });
      }
      const known =
        room.lobby.some((p) => p.id === playerId) ||
        (room.game?.players.some((p) => p.id === playerId) ?? false);
      if (!known) {
        return safeAck(ack, {
          ok: false,
          error: "Unbekannte Identität — du stehst nicht auf der Gästeliste.",
        });
      }

      // Falls der Socket woanders (oder als jemand anderes) hängt: lösen.
      const sess = sessions.get(socket.id);
      if (sess && (sess.roomId !== room.id || sess.playerId !== playerId)) {
        detach(socket);
      }

      bind(socket, room, playerId);
      setConnected(room, playerId, true);

      safeAck(ack, { ok: true, data: { roomId: room.id, playerId } });
      broadcast(room);
      // Mensch wieder da → ein evtl. pausiertes Bot-Spiel fortsetzen.
      scheduleBotStep(room);
    });

    socket.on("room:leave", () => {
      detach(socket);
    });

    /* ---------------------------------------------------------------- */
    /* Bots (Lobby, host-only)                                           */
    /* ---------------------------------------------------------------- */

    socket.on("lobby:add-bot", (payload, ack) => {
      const sess = sessions.get(socket.id);
      const room = sess ? rooms.get(sess.roomId) : undefined;
      if (!sess || !room) {
        return safeAck(ack, { ok: false, error: "Du bist in keinem Room, Bro." });
      }
      if (room.game) {
        return safeAck(ack, {
          ok: false,
          error: "Das Game läuft schon — Bots setzt du nur in der Lobby ein.",
        });
      }
      if (room.hostId !== sess.playerId) {
        return safeAck(ack, { ok: false, error: "Nur der Host holt Bots an Bord." });
      }
      if (room.lobby.length >= MAX_PLAYERS) {
        return safeAck(ack, {
          ok: false,
          error: "Room ist voll — max. 6 Player, Bots inklusive.",
        });
      }
      if (!isBotLevel(payload?.level)) {
        return safeAck(ack, { ok: false, error: "Unbekannte Bot-Stufe." });
      }

      const takenTokens = new Set(room.lobby.map((p) => p.token));
      const token = TOKENS.find((t) => !takenTokens.has(t.id))?.id;
      if (!token) {
        return safeAck(ack, {
          ok: false,
          error: "Keine freie Spielfigur mehr für einen Bot.",
        });
      }

      const botId = randomUUID();
      const name = pickBotName(room.lobby.map((p) => p.name));
      room.lobby.push({
        id: botId,
        name,
        token,
        connected: true,
        isBot: true,
        botLevel: payload.level,
      });
      room.bots.set(botId, payload.level);

      safeAck(ack, { ok: true, data: { botId } });
      broadcast(room);
    });

    socket.on("lobby:remove-bot", (payload, ack) => {
      const sess = sessions.get(socket.id);
      const room = sess ? rooms.get(sess.roomId) : undefined;
      if (!sess || !room) {
        return safeAck(ack, { ok: false, error: "Du bist in keinem Room, Bro." });
      }
      if (room.game) {
        return safeAck(ack, {
          ok: false,
          error: "Das Game läuft schon — Bots fliegen nur in der Lobby raus.",
        });
      }
      if (room.hostId !== sess.playerId) {
        return safeAck(ack, { ok: false, error: "Nur der Host verwaltet die Bots." });
      }
      const botId = typeof payload?.botId === "string" ? payload.botId : "";
      if (!room.bots.has(botId)) {
        return safeAck(ack, { ok: false, error: "Das ist kein Bot aus diesem Room." });
      }

      room.lobby = room.lobby.filter((p) => p.id !== botId);
      room.bots.delete(botId);

      safeAck(ack, { ok: true, data: null });
      broadcast(room);
    });

    /* ---------------------------------------------------------------- */
    /* Game                                                              */
    /* ---------------------------------------------------------------- */

    socket.on("game:start", (payload, ack) => {
      const sess = sessions.get(socket.id);
      const room = sess ? rooms.get(sess.roomId) : undefined;
      if (!sess || !room) {
        return safeAck(ack, {
          ok: false,
          error: "Du bist in keinem Room, Bro.",
        });
      }
      if (room.game) {
        return safeAck(ack, {
          ok: false,
          error: "Das Game läuft schon — der Markt wartet auf niemanden.",
        });
      }
      if (room.hostId !== sess.playerId) {
        return safeAck(ack, {
          ok: false,
          error: "Nur der Host darf das IPO starten.",
        });
      }
      if (room.lobby.length < MIN_PLAYERS) {
        return safeAck(ack, {
          ok: false,
          error: "Mindestens 2 Player nötig — gegen dich selbst traden kannst du an der Börse.",
        });
      }

      // Zufällige Zugreihenfolge (Fisher-Yates) + Seed für die Engine-RNG.
      const order = [...room.lobby];
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      const seed = (Math.random() * 0x100000000) >>> 0;

      // Hausregeln defensiv aus dem Client-Payload normalisieren.
      const houseRules: HouseRules = {
        mayDecline: Boolean(payload?.houseRules?.mayDecline),
        startCash: clampStartCash(payload?.houseRules?.startCash),
        freeParkingJackpot: Boolean(payload?.houseRules?.freeParkingJackpot),
      };

      let game: GameState;
      try {
        game = createGame(
          room.id,
          order.map((p) => ({
            id: p.id,
            name: p.name,
            token: p.token,
            ...(room.bots.has(p.id)
              ? { isBot: true, botLevel: room.bots.get(p.id) }
              : {}),
          })),
          seed,
          houseRules
        );
      } catch (err) {
        if (err instanceof GameError) {
          return safeAck(ack, { ok: false, error: err.message });
        }
        console.error("[hustlepoly] createGame crashed:", err);
        return safeAck(ack, {
          ok: false,
          error: "Interner Fehler beim Spielstart — das Backend braucht einen Espresso.",
        });
      }
      room.game = game;

      safeAck(ack, { ok: true, data: null });
      broadcast(room);
      io.to(room.id).emit("game:events", game.log.slice());
      // Falls direkt ein Bot startet (oder einer dran ist): Treiber anwerfen.
      scheduleBotStep(room);
    });

    socket.on("game:action", (action, ack) => {
      const sess = sessions.get(socket.id);
      const room = sess ? rooms.get(sess.roomId) : undefined;
      if (!sess || !room) {
        return safeAck(ack, {
          ok: false,
          error: "Du bist in keinem Room, Bro.",
        });
      }
      if (!room.game) {
        return safeAck(ack, {
          ok: false,
          error: "Hier läuft noch kein Game — der Host muss erst starten.",
        });
      }

      try {
        const { state, events } = applyAction(room.game, sess.playerId, action);
        room.game = state;
        safeAck(ack, { ok: true, data: null });
        broadcast(room);
        io.to(room.id).emit("game:events", events);
        // Nach jeder Menschen-Aktion: Bots reagieren lassen (Zug, Auktion,
        // Deal-Antwort …).
        scheduleBotStep(room);
      } catch (err) {
        if (err instanceof GameError) {
          return safeAck(ack, { ok: false, error: err.message });
        }
        console.error("[hustlepoly] applyAction crashed:", err);
        return safeAck(ack, {
          ok: false,
          error: "Interner Fehler — das Backend hat sich verschluckt.",
        });
      }
    });

    /* ---------------------------------------------------------------- */
    /* Disconnect                                                        */
    /* ---------------------------------------------------------------- */

    socket.on("disconnect", () => {
      detach(socket);
    });
  });
}
