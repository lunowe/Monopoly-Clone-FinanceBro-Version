"use client";

/**
 * HUSTLEPOLY — useGame()
 * ======================
 * Client-Transport: lazy Singleton-Socket.IO-Verbindung, Identität pro Room
 * in localStorage (`hustlepoly:<roomId>`), Auto-Rejoin, Snapshot-State.
 * Implementiert das GameClient-Interface aus ./types exakt.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";

import type {
  BotLevel,
  GameClient,
  HouseRules,
  PlayerAction,
  RoomSnapshot,
  ServerToClientEvents,
  ClientToServerEvents,
  TokenId,
} from "./types";

type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const ACK_TIMEOUT_MS = 8000;
const ERROR_CLEAR_MS = 4000;

/* ------------------------------------------------------------------ */
/* Singleton socket (lazy — erst beim ersten Zugriff verbinden)        */
/* ------------------------------------------------------------------ */

let singletonSocket: AppSocket | null = null;

function getSocket(): AppSocket {
  if (typeof window === "undefined") {
    throw new Error("useGame ist client-only — kein Socket im SSR.");
  }
  if (!singletonSocket) {
    singletonSocket = io(window.location.origin);
  }
  return singletonSocket;
}

/* ------------------------------------------------------------------ */
/* Identity in localStorage                                            */
/* ------------------------------------------------------------------ */

interface StoredIdentity {
  playerId: string;
  roomId: string;
}

const storageKey = (roomId: string) => `hustlepoly:${roomId.toUpperCase()}`;

function loadIdentity(roomId: string): StoredIdentity | null {
  try {
    const raw = window.localStorage.getItem(storageKey(roomId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredIdentity>;
    if (typeof parsed.playerId === "string" && typeof parsed.roomId === "string") {
      return { playerId: parsed.playerId, roomId: parsed.roomId };
    }
  } catch {
    /* kaputter Eintrag — ignorieren */
  }
  return null;
}

function saveIdentity(roomId: string, playerId: string): void {
  try {
    window.localStorage.setItem(
      storageKey(roomId),
      JSON.stringify({ playerId, roomId } satisfies StoredIdentity)
    );
  } catch {
    /* Storage voll/blockiert — Pech, dann kein Rejoin */
  }
}

function clearIdentity(roomId: string): void {
  try {
    window.localStorage.removeItem(storageKey(roomId));
  } catch {
    /* egal */
  }
}

/* ------------------------------------------------------------------ */
/* Hook                                                                */
/* ------------------------------------------------------------------ */

/**
 * @param initialRoomId optional — z.B. aus der URL (/game/[roomId]).
 *   Wenn gesetzt und localStorage eine Identität für diesen Room kennt,
 *   wird beim Mount automatisch rejoint.
 */
export function useGame(initialRoomId?: string): GameClient {
  const [connected, setConnected] = useState(false);
  const [roomId, setRoomIdState] = useState<string | null>(null);
  const [playerId, setPlayerIdState] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [lastError, setLastErrorState] = useState<string | null>(null);

  const roomIdRef = useRef<string | null>(null);
  const playerIdRef = useRef<string | null>(null);
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setIdentity = useCallback(
    (rid: string | null, pid: string | null) => {
      roomIdRef.current = rid;
      playerIdRef.current = pid;
      setRoomIdState(rid);
      setPlayerIdState(pid);
    },
    []
  );

  const setError = useCallback((message: string) => {
    setLastErrorState(message);
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    errorTimerRef.current = setTimeout(() => {
      setLastErrorState(null);
      errorTimerRef.current = null;
    }, ERROR_CLEAR_MS);
  }, []);

  /* ----------------------------- listeners ------------------------- */

  useEffect(() => {
    const socket = getSocket();
    setConnected(socket.connected);

    const onConnect = () => {
      setConnected(true);
      // Nach einem Reconnect kennt der Server unsere Session nicht mehr —
      // mit bekannter Identität still rejoinen.
      const rid = roomIdRef.current;
      const pid = playerIdRef.current;
      if (rid && pid) {
        socket.emit("room:rejoin", { roomId: rid, playerId: pid }, (res) => {
          if (res.ok) return; // room:state kommt per Broadcast
          // Rejoin abgelehnt (Room weg / Identität unbekannt): Identität und
          // Snapshot resetten, sonst rendert die UI eingefroren alten State.
          clearIdentity(rid);
          setIdentity(null, null);
          setSnapshot(null);
          setError(res.error);
        });
      }
    };
    const onDisconnect = () => setConnected(false);
    const onState = (snap: RoomSnapshot) => setSnapshot(snap);
    const onClosed = (reason: string) => {
      const rid = roomIdRef.current;
      if (rid) clearIdentity(rid);
      setIdentity(null, null);
      setSnapshot(null);
      setError(reason);
    };
    const onErrorMsg = (message: string) => setError(message);

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("room:state", onState);
    socket.on("room:closed", onClosed);
    socket.on("error:msg", onErrorMsg);

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("room:state", onState);
      socket.off("room:closed", onClosed);
      socket.off("error:msg", onErrorMsg);
      if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    };
  }, [setError, setIdentity]);

  /* ----------------------------- auto-rejoin ----------------------- */

  useEffect(() => {
    if (!initialRoomId) return;
    const ident = loadIdentity(initialRoomId);
    if (!ident) return;
    if (
      roomIdRef.current === ident.roomId &&
      playerIdRef.current === ident.playerId
    ) {
      return; // bereits drin
    }
    const socket = getSocket();
    // Socket.IO buffert Emits bis zur Verbindung — direkt feuern ist ok.
    socket.emit(
      "room:rejoin",
      { roomId: ident.roomId, playerId: ident.playerId },
      (res) => {
        if (res.ok) {
          setIdentity(res.data.roomId, res.data.playerId);
        } else {
          clearIdentity(ident.roomId);
          setError(res.error);
        }
      }
    );
  }, [initialRoomId, setError, setIdentity]);

  /* ----------------------------- api ------------------------------- */

  const createRoom = useCallback(
    async (name: string, token: TokenId): Promise<{ roomId: string }> => {
      let res;
      try {
        res = await getSocket()
          .timeout(ACK_TIMEOUT_MS)
          .emitWithAck("room:create", { name, token });
      } catch {
        const msg = "Server antwortet nicht — bist du noch online?";
        setError(msg);
        throw new Error(msg);
      }
      if (!res.ok) {
        setError(res.error);
        throw new Error(res.error);
      }
      saveIdentity(res.data.roomId, res.data.playerId);
      setIdentity(res.data.roomId, res.data.playerId);
      return { roomId: res.data.roomId };
    },
    [setError, setIdentity]
  );

  const joinRoom = useCallback(
    async (rid: string, name: string, token: TokenId): Promise<void> => {
      const normalized = rid.trim().toUpperCase();
      let res;
      try {
        res = await getSocket()
          .timeout(ACK_TIMEOUT_MS)
          .emitWithAck("room:join", { roomId: normalized, name, token });
      } catch {
        const msg = "Server antwortet nicht — bist du noch online?";
        setError(msg);
        throw new Error(msg);
      }
      if (!res.ok) {
        setError(res.error);
        throw new Error(res.error);
      }
      saveIdentity(res.data.roomId, res.data.playerId);
      setIdentity(res.data.roomId, res.data.playerId);
    },
    [setError, setIdentity]
  );

  const startGame = useCallback(
    (houseRules: HouseRules): void => {
      void getSocket()
        .timeout(ACK_TIMEOUT_MS)
        .emitWithAck("game:start", { houseRules })
        .then((res) => {
          if (!res.ok) setError(res.error);
        })
        .catch(() => setError("Keine Antwort vom Server — Start nicht durchgegangen."));
    },
    [setError]
  );

  const send = useCallback(
    (action: PlayerAction): void => {
      void getSocket()
        .timeout(ACK_TIMEOUT_MS)
        .emitWithAck("game:action", action)
        .then((res) => {
          if (!res.ok) setError(res.error);
        })
        .catch(() => setError("Keine Antwort vom Server — Action verloren."));
    },
    [setError]
  );

  const addBot = useCallback(
    (level: BotLevel): void => {
      void getSocket()
        .timeout(ACK_TIMEOUT_MS)
        .emitWithAck("lobby:add-bot", { level })
        .then((res) => {
          if (!res.ok) setError(res.error);
        })
        .catch(() => setError("Keine Antwort vom Server — Bot nicht gesetzt."));
    },
    [setError]
  );

  const removeBot = useCallback(
    (botId: string): void => {
      void getSocket()
        .timeout(ACK_TIMEOUT_MS)
        .emitWithAck("lobby:remove-bot", { botId })
        .then((res) => {
          if (!res.ok) setError(res.error);
        })
        .catch(() => setError("Keine Antwort vom Server — Bot bleibt vorerst."));
    },
    [setError]
  );

  const leave = useCallback((): void => {
    const rid = roomIdRef.current;
    getSocket().emit("room:leave");
    if (rid) clearIdentity(rid);
    setIdentity(null, null);
    setSnapshot(null);
  }, [setIdentity]);

  return {
    connected,
    roomId,
    playerId,
    snapshot,
    lastError,
    createRoom,
    joinRoom,
    startGame,
    send,
    leave,
    addBot,
    removeBot,
  };
}
