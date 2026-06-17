"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { ColorGroup, GameState, GameViewProps, PlayerState } from "@/lib/types";
import { BOT_LEVELS } from "@/lib/types";
import { GROUPS } from "@/lib/board";
import { getToken } from "@/lib/tokens";
import { formatMoney } from "@/lib/format";
import { countOwnedInGroup, netWorth, ownsFullGroup } from "@/lib/engine";

/* ------------------------------------------------------------------ */
/* Animated count-up for cash figures                                  */
/* ------------------------------------------------------------------ */

function useCountUp(target: number, duration = 600): number {
  const [display, setDisplay] = useState(target);
  const currentRef = useRef(target);
  const frameRef = useRef(0);

  useEffect(() => {
    const from = currentRef.current;
    if (from === target) return;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic
      const value = Math.round(from + (target - from) * eased);
      currentRef.current = value;
      setDisplay(value);
      if (t < 1) frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameRef.current);
  }, [target, duration]);

  return display;
}

/** Beobachtet Cash-Änderungen: kurzer Farb-Tint + schwebender Delta-Chip. */
function useCashDelta(cash: number): { id: number; delta: number } | null {
  const prevRef = useRef(cash);
  const idRef = useRef(0);
  const [flash, setFlash] = useState<{ id: number; delta: number } | null>(null);

  useEffect(() => {
    const delta = cash - prevRef.current;
    prevRef.current = cash;
    if (delta === 0) return;
    idRef.current += 1;
    setFlash({ id: idRef.current, delta });
    const t = setTimeout(() => setFlash(null), 1400);
    return () => clearTimeout(t);
  }, [cash]);

  return flash;
}

/* ------------------------------------------------------------------ */
/* Group ownership dots                                                */
/* ------------------------------------------------------------------ */

const GROUP_KEYS = Object.keys(GROUPS) as ColorGroup[];

function GroupDots({ state, playerId }: { state: GameState; playerId: string }) {
  const dots = GROUP_KEYS.map((g) => {
    const owned = countOwnedInGroup(state, playerId, g);
    if (owned === 0) return null;
    const full = ownsFullGroup(state, playerId, g);
    const meta = GROUPS[g];
    return (
      <span
        key={g}
        title={`${meta.name}: ${owned}/${meta.size}${full ? " — KOMPLETT" : ""}`}
        className={`inline-block h-2.5 w-2.5 rounded-full ${
          full ? "ring-2 ring-white/60" : "opacity-75"
        }`}
        style={{
          backgroundColor: meta.color,
          boxShadow: full ? `0 0 8px ${meta.color}` : undefined,
        }}
      />
    );
  }).filter(Boolean);

  if (dots.length === 0) {
    return <span className="text-[10px] text-ice/50">Keine Assets — noch.</span>;
  }
  return <span className="flex items-center gap-1">{dots}</span>;
}

/* ------------------------------------------------------------------ */
/* Single player row                                                   */
/* ------------------------------------------------------------------ */

function PlayerRow({
  state,
  player,
  isMe,
  isCurrent,
}: {
  state: GameState;
  player: PlayerState;
  isMe: boolean;
  isCurrent: boolean;
}) {
  const cash = useCountUp(player.cash);
  const flash = useCashDelta(player.cash);
  const worth = netWorth(state, player.id);
  const token = getToken(player.token);

  const cashTint =
    flash === null ? "text-gold" : flash.delta > 0 ? "text-bull" : "text-bear";

  return (
    <li
      className={`relative rounded-xl border px-3 py-2 transition-colors duration-300 ${
        isCurrent && !player.bankrupt
          ? "neon-edge animate-pulse-bull bg-night-700/80"
          : "border-night-600/60 bg-night-800/60"
      } ${player.bankrupt ? "opacity-45 grayscale" : ""}`}
    >
      <div className="flex items-center gap-2.5">
        <span
          className="text-2xl leading-none drop-shadow"
          title={`${token.label} — ${token.flavor}`}
        >
          {token.emoji}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="display truncate text-sm font-semibold text-white">
              {player.name}
            </span>
            {isMe && (
              <span className="rounded-full bg-bull px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-night-950">
                Du
              </span>
            )}
            {player.isBot && (
              <span
                className="rounded-full border border-night-600 bg-night-700/70 px-1.5 py-px text-[9px] font-bold text-ice"
                title={`KI-Mitspieler — ${
                  BOT_LEVELS.find((b) => b.id === player.botLevel)?.label ?? "Bot"
                }`}
              >
                🤖{BOT_LEVELS.find((b) => b.id === player.botLevel)?.emoji ?? ""}
              </span>
            )}
            {player.inJail && !player.bankrupt && (
              <span
                className="rounded-full border border-bear/50 bg-bear/15 px-1.5 py-px text-[9px] font-bold text-bear"
                title="Sitzt in U-Haft. Der Anwalt ist informiert."
              >
                ⛓️ U-HAFT
              </span>
            )}
            {player.bankrupt && (
              <span className="rounded-full border border-bear/50 bg-bear/15 px-1.5 py-px text-[9px] font-bold text-bear">
                💀 INSOLVENT
              </span>
            )}
            {player.getOutOfJailCards > 0 && !player.bankrupt && (
              <span
                className="text-[10px]"
                title={`${player.getOutOfJailCards}× Strafverteidiger-Joker`}
              >
                ⚖️{player.getOutOfJailCards > 1 ? `×${player.getOutOfJailCards}` : ""}
              </span>
            )}
            <span
              className={`ml-auto inline-block h-2 w-2 shrink-0 rounded-full ${
                player.connected ? "bg-bull" : "animate-pulse bg-bear/70"
              }`}
              title={player.connected ? "Online" : "Offline — Meeting läuft wohl noch"}
            />
          </div>

          <div className="relative mt-0.5 flex items-baseline gap-2">
            <span
              className={`money text-sm font-semibold transition-colors duration-500 ${cashTint}`}
            >
              {formatMoney(cash)}
            </span>
            <span
              className="money text-[10px] text-ice/70"
              title="Net Worth: Cash + Asset-Bewertung"
            >
              NW {formatMoney(worth)}
            </span>
            {/* Schwebender Delta-Chip: +grün / −rot */}
            <AnimatePresence>
              {flash && (
                <motion.span
                  key={flash.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: [0, 1, 1, 0], y: -12 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 1.2, times: [0, 0.15, 0.7, 1], ease: "easeOut" }}
                  className={`money pointer-events-none absolute -top-2 right-0 text-[11px] font-bold ${
                    flash.delta > 0 ? "text-bull" : "text-bear"
                  }`}
                >
                  {flash.delta > 0 ? "+" : "−"}
                  {formatMoney(Math.abs(flash.delta))}
                </motion.span>
              )}
            </AnimatePresence>
          </div>

          <div className="mt-1">
            <GroupDots state={state} playerId={player.id} />
          </div>
        </div>
      </div>

      {isCurrent && !player.bankrupt && (
        <span className="absolute -left-1 top-1/2 h-6 w-1 -translate-y-1/2 rounded-full bg-bull shadow-[0_0_8px_rgba(0,255,163,0.8)]" />
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Panel                                                               */
/* ------------------------------------------------------------------ */

export function PlayerPanel({ state, meId }: GameViewProps) {
  return (
    <section className="glass p-3">
      <h2 className="display mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-widest text-ice/80">
        <span>📊 Cap Table</span>
        <span className="money text-[10px] normal-case text-ice/50">
          Runde {state.turn}
        </span>
      </h2>
      <ul className="flex flex-col gap-2">
        {state.players.map((p) => (
          <PlayerRow
            key={p.id}
            state={state}
            player={p}
            isMe={p.id === meId}
            isCurrent={p.id === state.currentPlayerId}
          />
        ))}
      </ul>
    </section>
  );
}

export default PlayerPanel;
