"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { GameEvent, GameState } from "@/lib/types";
import { formatMoney } from "@/lib/format";

/**
 * Dramatisiert Geld-Momente für MICH:
 * - Miete/Steuer/Margin Call zahlen -> roter Vignette-Flash + fallender Betrag
 * - Gehaltseingang / Miete kassieren -> grüner Puls + steigender Betrag
 * Rein dekorativ (pointer-events-none), getriggert über neue log-Events.
 */

interface Moment {
  id: number;
  kind: "in" | "out";
  label: string;
  amount: number;
}

function classify(event: GameEvent, state: GameState, meId: string): Moment | null {
  const amount = event.amount ?? 0;
  if (amount <= 0) return null;

  switch (event.type) {
    case "salary":
      return event.playerId === meId
        ? { id: event.id, kind: "in", label: "💶 Gehaltseingang!", amount }
        : null;
    case "free-parking":
      return event.playerId === meId
        ? { id: event.id, kind: "in", label: "🏖️ Sylt-Jackpot!", amount }
        : null;
    case "rent": {
      if (event.playerId === meId) {
        return { id: event.id, kind: "out", label: "💸 Miete fällig", amount };
      }
      // Bin ich der Vermieter? Passive income, Baby.
      const ownerId =
        event.tileId !== undefined ? state.properties[event.tileId]?.ownerId : null;
      return ownerId === meId
        ? { id: event.id, kind: "in", label: "💸 Miete eingegangen", amount }
        : null;
    }
    case "tax":
      return event.playerId === meId
        ? { id: event.id, kind: "out", label: "🧾 Ans Finanzamt", amount }
        : null;
    case "debt":
      // Nur der Margin Call selbst flasht — die Tilgung ("wieder liquide") nicht.
      return event.playerId === meId && state.debt?.debtorId === meId
        ? { id: event.id, kind: "out", label: "🚨 MARGIN CALL", amount }
        : null;
    default:
      return null;
  }
}

export function MoneyFX({ state, meId }: { state: GameState; meId: string }) {
  const lastSeenId = useRef<number | null>(null);
  const [moment, setMoment] = useState<Moment | null>(null);

  useEffect(() => {
    const latestId = state.log.length > 0 ? state.log[state.log.length - 1].id : -1;
    if (lastSeenId.current === null) {
      // Erster Render (z. B. Rejoin): alte Dramen nicht nachspielen.
      lastSeenId.current = latestId;
      return;
    }
    const fresh = state.log.filter((e) => e.id > (lastSeenId.current ?? -1));
    lastSeenId.current = Math.max(lastSeenId.current, latestId);

    let next: Moment | null = null;
    for (const e of fresh) {
      const m = classify(e, state, meId);
      if (m) next = m; // das jüngste relevante Event gewinnt
    }
    if (next) setMoment(next);
  }, [state, meId]);

  useEffect(() => {
    if (!moment) return;
    const t = setTimeout(() => setMoment(null), 1700);
    return () => clearTimeout(t);
  }, [moment]);

  const isOut = moment?.kind === "out";

  return (
    <div className="pointer-events-none fixed inset-0 z-[45]" aria-hidden>
      <AnimatePresence>
        {moment && (
          <motion.div
            key={`vignette-${moment.id}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 0.55, 0] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.5, times: [0, 0.12, 0.45, 1], ease: "easeOut" }}
            className="absolute inset-0"
            style={{
              boxShadow: isOut
                ? "inset 0 0 140px 30px rgb(255 77 109 / 0.45)"
                : "inset 0 0 140px 30px rgb(0 255 163 / 0.32)",
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {moment && (
          <motion.div
            key={`amount-${moment.id}`}
            initial={{ opacity: 0, y: isOut ? -10 : 14, scale: 0.85 }}
            animate={{ opacity: [0, 1, 1, 0], y: isOut ? 26 : -26, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.5, times: [0, 0.15, 0.7, 1], ease: "easeOut" }}
            className="absolute left-1/2 top-[22%] -translate-x-1/2"
          >
            <div
              className={`glass flex flex-col items-center gap-0.5 px-6 py-3 text-center ${
                isOut ? "border-bear/60" : "neon-edge"
              }`}
              style={
                isOut
                  ? { boxShadow: "0 0 28px rgb(255 77 109 / 0.35)" }
                  : undefined
              }
            >
              <span
                className={`display text-xs font-bold uppercase tracking-[0.22em] ${
                  isOut ? "text-bear" : "text-bull"
                }`}
              >
                {moment.label}
              </span>
              <span
                className={`money text-3xl font-bold ${isOut ? "text-bear" : "text-bull"}`}
                style={{
                  textShadow: isOut
                    ? "0 0 18px rgb(255 77 109 / 0.6)"
                    : "0 0 18px rgb(0 255 163 / 0.6)",
                }}
              >
                {isOut ? "−" : "+"}
                {formatMoney(moment.amount)}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default MoneyFX;
