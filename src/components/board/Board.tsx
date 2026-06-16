"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { GameEvent, GameViewProps } from "@/lib/types";
import { BOARD } from "@/lib/board";
import { getToken } from "@/lib/tokens";
import { CORNER_FR, playerColor } from "./geometry";
import { TileView } from "./TileView";
import { TokenLayer } from "./TokenLayer";
import { DiceView } from "./DiceView";
import { PropertyPopover } from "./PropertyPopover";

/** 11 Spuren: große Ecken, 9 normale Felder dazwischen. */
const GRID_TRACKS = `${CORNER_FR}fr repeat(9, minmax(0, 1fr)) ${CORNER_FR}fr`;

/**
 * Das Spielbrett — Herzstück von HUSTLEPOLY.
 * 11x11-CSS-Grid (GO unten rechts, im Uhrzeigersinn), Token-Ebene mit
 * animierter Bewegung, Würfel + Ticker in der Mitte, Klick auf ein Feld
 * öffnet die Detail-Ansicht.
 */
export function Board({ state, meId }: GameViewProps) {
  const [selectedTile, setSelectedTile] = useState<number | null>(null);

  const currentPlayer =
    state.players.find((p) => p.id === state.currentPlayerId) ?? null;
  const winner = state.winnerId
    ? (state.players.find((p) => p.id === state.winnerId) ?? null)
    : null;

  /** Letztes roll-Event — dessen ID keyed die Würfel-Tumble-Animation. */
  const lastRoll = useMemo<GameEvent | null>(() => {
    for (let i = state.log.length - 1; i >= 0; i--) {
      if (state.log[i].type === "roll") return state.log[i];
    }
    return null;
  }, [state.log]);

  const latestEvent =
    state.log.length > 0 ? state.log[state.log.length - 1] : null;

  let turnLine: { emoji: string; text: string; gold: boolean; me: boolean } | null =
    null;
  if (state.phase === "game-over" && winner) {
    turnLine = {
      emoji: "🏆",
      text: `${winner.name} hat den Exit geschafft!`,
      gold: true,
      me: false,
    };
  } else if (currentPlayer) {
    const isMe = currentPlayer.id === meId;
    turnLine = {
      emoji: getToken(currentPlayer.token).emoji,
      text: isMe ? "Du bist dran, CEO." : `${currentPlayer.name} ist dran`,
      gold: false,
      me: isMe,
    };
  }

  return (
    <div
      className="relative mx-auto aspect-square w-full max-w-[min(100%,calc(100dvh-2rem))] select-none"
      style={{ containerType: "inline-size" }}
    >
      <div className="glass h-full w-full p-[0.7cqw] shadow-[0_24px_80px_rgba(0,0,0,0.55)]">
        <div className="relative h-full w-full">
          {/* ---------- Das 11x11-Raster ---------- */}
          <div
            className="grid h-full w-full overflow-hidden rounded-xl"
            style={{
              gridTemplateColumns: GRID_TRACKS,
              gridTemplateRows: GRID_TRACKS,
              gap: "0.16cqw",
              background: "rgb(35 46 77 / 0.5)",
            }}
          >
            {BOARD.map((tile) => {
              const ownership = state.properties[tile.id] ?? null;
              const ownerIndex = ownership?.ownerId
                ? state.players.findIndex((p) => p.id === ownership.ownerId)
                : -1;
              const owner = ownerIndex >= 0 ? state.players[ownerIndex] : null;
              return (
                <TileView
                  key={tile.id}
                  tile={tile}
                  ownership={ownership}
                  ownerEmoji={owner ? getToken(owner.token).emoji : null}
                  ownerColor={owner ? playerColor(ownerIndex) : null}
                  highlight={
                    state.phase !== "game-over" &&
                    currentPlayer?.position === tile.id
                  }
                  pot={
                    tile.type === "free-parking" && state.houseRules.freeParkingJackpot
                      ? state.syltPot
                      : undefined
                  }
                  onClick={() => setSelectedTile(tile.id)}
                />
              );
            })}

            {/* ---------- Brettmitte ---------- */}
            <div
              style={{ gridRow: "2 / 11", gridColumn: "2 / 11" }}
              className="relative flex flex-col items-center justify-center overflow-hidden bg-night-900/85"
            >
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    "radial-gradient(55% 45% at 50% 32%, rgb(0 255 163 / 0.08), transparent), radial-gradient(50% 40% at 50% 105%, rgb(83 109 254 / 0.10), transparent)",
                }}
              />
              <span
                className="pointer-events-none absolute select-none"
                style={{
                  fontSize: "15cqw",
                  left: "-2cqw",
                  bottom: "-3cqw",
                  opacity: 0.05,
                }}
                aria-hidden
              >
                📈
              </span>

              {/* Wordmark */}
              <h2
                className="display gradient-text relative font-bold leading-none tracking-tight"
                style={{
                  fontSize: "5.4cqw",
                  filter: "drop-shadow(0 0 16px rgb(0 255 163 / 0.35))",
                }}
              >
                HUSTLEPOLY
              </h2>
              <p
                className="relative uppercase text-ice/60"
                style={{
                  fontSize: "1.15cqw",
                  letterSpacing: "0.42em",
                  marginTop: "0.8cqw",
                }}
              >
                Vom Praktikum zum Portfolio
              </p>

              {/* Würfel */}
              <div className="relative" style={{ marginTop: "3cqw" }}>
                <DiceView dice={state.dice} rollKey={lastRoll?.id ?? -1} />
              </div>

              {/* Wer ist dran? */}
              {turnLine && (
                <div
                  className="relative flex items-center"
                  style={{ marginTop: "2.6cqw", gap: "0.9cqw" }}
                >
                  {!turnLine.gold && (
                    <span
                      className="relative inline-flex"
                      style={{ width: "0.85cqw", height: "0.85cqw" }}
                    >
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-bull opacity-60" />
                      <span className="relative inline-flex h-full w-full rounded-full bg-bull" />
                    </span>
                  )}
                  <span className="leading-none" style={{ fontSize: "2.1cqw" }}>
                    {turnLine.emoji}
                  </span>
                  <span
                    className={`display font-semibold ${
                      turnLine.gold
                        ? "text-gold"
                        : turnLine.me
                          ? "text-bull"
                          : "text-white"
                    }`}
                    style={
                      turnLine.me
                        ? {
                            fontSize: "1.9cqw",
                            textShadow: "0 0 14px rgb(0 255 163 / 0.55)",
                          }
                        : { fontSize: "1.9cqw" }
                    }
                  >
                    {turnLine.text}
                  </span>
                </div>
              )}

              {/* Ticker: das letzte Event als One-Liner */}
              <div
                className="absolute flex items-center justify-center overflow-hidden"
                style={{ left: "5%", right: "5%", bottom: "3.5%", height: "3.6cqw" }}
              >
                <AnimatePresence mode="popLayout">
                  {latestEvent && (
                    <motion.div
                      key={latestEvent.id}
                      initial={{ opacity: 0, y: "70%" }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: "-70%" }}
                      transition={{ duration: 0.25, ease: "easeOut" }}
                      className="w-full truncate rounded-full border border-night-600/70 bg-night-800/80 text-center text-ice"
                      style={{ fontSize: "1.2cqw", padding: "0.5cqw 1.6cqw" }}
                    >
                      <span className="font-mono text-bull">› </span>
                      {latestEvent.text}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>

          {/* ---------- Spielfiguren ---------- */}
          <TokenLayer
            players={state.players}
            currentPlayerId={state.currentPlayerId}
          />

          {/* ---------- Feld-Details ---------- */}
          <AnimatePresence>
            {selectedTile !== null && (
              <PropertyPopover
                key={selectedTile}
                tileId={selectedTile}
                state={state}
                onClose={() => setSelectedTile(null)}
              />
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
