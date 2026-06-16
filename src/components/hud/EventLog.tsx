"use client";

import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import type { GameEvent, GameEventType, GameState } from "@/lib/types";
import { formatMoney } from "@/lib/format";

/* ------------------------------------------------------------------ */
/* Emoji & Geldfluss-Richtung pro Event-Typ                            */
/* ------------------------------------------------------------------ */

const EVENT_EMOJI: Record<GameEventType, string> = {
  roll: "🎲",
  move: "👣",
  salary: "💶",
  buy: "🏷️",
  rent: "💸",
  tax: "🧾",
  card: "🃏",
  jail: "⛓️",
  "jail-free": "⚖️",
  build: "🏗️",
  sell: "📉",
  mortgage: "🏦",
  unmortgage: "🔓",
  "auction-start": "🔨",
  "auction-bid": "💰",
  "auction-pass": "🙅",
  "auction-won": "🏆",
  "trade-proposed": "🤝",
  "trade-accepted": "✅",
  "trade-declined": "❌",
  "trade-cancelled": "🗑️",
  debt: "🚨",
  bankrupt: "💀",
  turn: "▶️",
  win: "🦄",
  "free-parking": "🏖️",
  info: "ℹ️",
};

/** Event-Typen, bei denen der Betrag den handelnden Spieler verlässt. */
const MONEY_OUT = new Set<GameEventType>([
  "buy",
  "rent",
  "tax",
  "build",
  "unmortgage",
  "auction-won",
  "debt",
  "jail",
]);
/** Event-Typen, bei denen Geld reinkommt. */
const MONEY_IN = new Set<GameEventType>(["salary", "sell", "mortgage", "free-parking"]);

function AmountBadge({ event }: { event: GameEvent }) {
  if (event.amount === undefined) return null;
  const isOut = MONEY_OUT.has(event.type)
    ? true
    : MONEY_IN.has(event.type)
      ? false
      : event.amount < 0; // unklare Typen (z. B. Karten): Vorzeichen entscheidet
  const value = Math.abs(event.amount);
  return (
    <span
      className={`money ml-auto shrink-0 pl-2 text-[11px] font-semibold ${
        isOut ? "text-bear" : "text-bull"
      }`}
    >
      {isOut ? "−" : "+"}
      {formatMoney(value)}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* EventLog                                                            */
/* ------------------------------------------------------------------ */

export function EventLog({ state }: { state: GameState }) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastId = state.log.length > 0 ? state.log[state.log.length - 1].id : -1;

  // Neueste Events unten — bei neuen Einträgen ans Ende scrollen.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [lastId]);

  return (
    <section className="glass flex h-full min-h-44 flex-col p-3">
      <h2 className="display mb-2 text-xs font-bold uppercase tracking-widest text-ice/80">
        📡 Live-Ticker
      </h2>
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1"
        style={{ maxHeight: "min(100%, 60vh)" }}
      >
        {state.log.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            <span className="animate-float text-3xl" aria-hidden>
              📉
            </span>
            <p className="text-xs text-ice/50">
              Noch nichts passiert. Die Märkte sind ruhig — zu ruhig.
            </p>
          </div>
        )}
        {state.log.map((event) => (
          <motion.div
            key={event.id}
            initial={{
              opacity: 0,
              y: 5,
              backgroundColor: "rgba(0, 255, 163, 0.14)",
            }}
            animate={{
              opacity: 1,
              y: 0,
              backgroundColor: "rgba(0, 255, 163, 0)",
            }}
            transition={{
              duration: 0.25,
              ease: "easeOut",
              backgroundColor: { duration: 1.4, ease: "easeOut" },
            }}
            className="flex items-start gap-1.5 rounded-md px-1.5 py-1 text-xs leading-snug text-ice/90 hover:bg-night-700/50"
          >
            <span className="shrink-0">{EVENT_EMOJI[event.type] ?? "ℹ️"}</span>
            <span className="min-w-0 break-words">{event.text}</span>
            <AmountBadge event={event} />
          </motion.div>
        ))}
      </div>
    </section>
  );
}

export default EventLog;
