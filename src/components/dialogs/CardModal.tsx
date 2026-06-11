"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { GameEvent, GameState } from "@/lib/types";
import { getToken } from "@/lib/tokens";

const AUTO_DISMISS_MS = 5000;

/**
 * Beobachtet state.log auf neue "card"-Events und zeigt die gezogene Karte
 * groß & dramatisch (Flip-in). Auto-dismiss nach ~5s oder per Klick.
 */
export function CardModal({ state }: { state: GameState }) {
  const lastSeenId = useRef<number | null>(null);
  const [active, setActive] = useState<GameEvent | null>(null);

  useEffect(() => {
    const latestId = state.log.length > 0 ? state.log[state.log.length - 1].id : -1;
    if (lastSeenId.current === null) {
      // Erster Render (z. B. nach Rejoin): alte Karten nicht nachspielen.
      lastSeenId.current = latestId;
      return;
    }
    const fresh = state.log.filter(
      (e) => e.type === "card" && e.card !== undefined && e.id > (lastSeenId.current ?? -1)
    );
    lastSeenId.current = Math.max(lastSeenId.current, latestId);
    if (fresh.length > 0) setActive(fresh[fresh.length - 1]);
  }, [state.log]);

  // Auto-dismiss.
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => setActive(null), AUTO_DISMISS_MS);
    return () => clearTimeout(t);
  }, [active]);

  const card = active?.card;
  const drawer = state.players.find((p) => p.id === active?.playerId);
  const isHustle = card?.deck === "hustle";

  return (
    <AnimatePresence>
      {active && card && (
        <motion.div
          key={active.id}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex cursor-pointer items-center justify-center bg-night-950/55 p-4 backdrop-blur-sm"
          onClick={() => setActive(null)}
          style={{ perspective: 1200 }}
        >
          <motion.div
            initial={{ rotateY: -95, scale: 0.8, opacity: 0 }}
            animate={{ rotateY: 0, scale: 1, opacity: 1 }}
            exit={{ rotateY: 25, scale: 0.9, opacity: 0 }}
            transition={{ type: "spring", stiffness: 260, damping: 22 }}
            className={`glass w-[min(90vw,24rem)] p-6 text-center ${
              isHustle ? "neon-edge" : ""
            }`}
            style={
              isHustle
                ? undefined
                : {
                    border: "1px solid rgb(10 102 194 / 0.65)",
                    boxShadow:
                      "0 0 22px rgb(10 102 194 / 0.3), inset 0 0 18px rgb(10 102 194 / 0.08)",
                    background:
                      "linear-gradient(160deg, rgb(10 102 194 / 0.18), rgb(16 22 39 / 0.85))",
                  }
            }
          >
            <p
              className={`display text-xs font-bold uppercase tracking-[0.3em] ${
                isHustle ? "text-bull" : "text-[#6cb2f5]"
              }`}
            >
              {isHustle ? "⚡ Hustle-Karte" : "💼 LinkedIn-Karte"}
            </p>

            <motion.div
              initial={{ scale: 0.5 }}
              animate={{ scale: 1 }}
              transition={{ delay: 0.15, type: "spring", stiffness: 300, damping: 15 }}
              className="my-5 text-6xl drop-shadow-[0_0_18px_rgba(255,255,255,0.25)]"
            >
              {card.icon}
            </motion.div>

            <p className="text-sm leading-relaxed text-white">{card.text}</p>

            {drawer && (
              <p className="mt-4 text-[11px] text-ice/60">
                gezogen von {getToken(drawer.token).emoji} {drawer.name}
              </p>
            )}
            <p className="mt-1 text-[10px] text-ice/40">Klicken zum Schließen</p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default CardModal;
