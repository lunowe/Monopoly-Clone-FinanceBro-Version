"use client";

import { useMemo } from "react";
import { motion } from "framer-motion";
import type { GameViewProps, PlayerState } from "@/lib/types";
import { getToken } from "@/lib/tokens";
import { formatMoney } from "@/lib/format";
import { netWorth } from "@/lib/engine";

const CONFETTI_COLORS = [
  "#00ffa3",
  "#ffd24d",
  "#ff5ca8",
  "#4fc3f7",
  "#ff9f43",
  "#536dfe",
  "#ffd600",
  "#ff5252",
];

interface Particle {
  left: number;
  delay: number;
  duration: number;
  size: number;
  color: string;
  spin: number;
  drift: number;
}

function Confetti() {
  const particles = useMemo<Particle[]>(
    () =>
      Array.from({ length: 40 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 4,
        duration: 3.5 + Math.random() * 3.5,
        size: 6 + Math.random() * 8,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        spin: Math.random() > 0.5 ? 360 : -360,
        drift: (Math.random() - 0.5) * 120,
      })),
    []
  );

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {particles.map((p, i) => (
        <motion.span
          key={i}
          className="absolute top-0 block rounded-[2px]"
          style={{
            left: `${p.left}%`,
            width: p.size,
            height: p.size * 0.6,
            backgroundColor: p.color,
          }}
          initial={{ y: "-8vh", opacity: 0 }}
          animate={{
            y: "108vh",
            x: [0, p.drift, 0],
            rotate: [0, p.spin, p.spin * 2],
            opacity: [0, 1, 1, 0.8],
          }}
          transition={{
            duration: p.duration,
            delay: p.delay,
            repeat: Infinity,
            ease: "linear",
          }}
        />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* GameOver                                                            */
/* ------------------------------------------------------------------ */

export function GameOver({
  state,
  onLeave,
}: GameViewProps & {
  /** "Zurück zur Lobby": leave() + router.push("/") — kommt von der Game-Page. */
  onLeave?: () => void;
}) {
  if (state.phase !== "game-over") return null;

  const winner = state.players.find((p) => p.id === state.winnerId);

  const ranking: PlayerState[] = [...state.players].sort((a, b) => {
    if (a.bankrupt !== b.bankrupt) return a.bankrupt ? 1 : -1;
    return netWorth(state, b.id) - netWorth(state, a.id);
  });

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-night-950/85 p-4 backdrop-blur-md">
      <Confetti />

      <motion.div
        initial={{ scale: 0.85, y: 30, opacity: 0 }}
        animate={{ scale: 1, y: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 220, damping: 22 }}
        className="glass gold-edge relative w-[min(94vw,32rem)] p-6 text-center"
      >
        <motion.p
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ delay: 0.25, type: "spring", stiffness: 260, damping: 14 }}
          className="animate-float text-7xl"
        >
          {winner ? getToken(winner.token).emoji : "🏆"}
        </motion.p>

        <h1 className="display mt-3 text-4xl font-bold text-gold drop-shadow-[0_0_24px_rgba(255,210,77,0.45)]">
          EXIT! 🦄
        </h1>
        {winner && (
          <p className="mt-2 text-lg text-white">
            <strong>{winner.name}</strong> hat den Markt leergekauft — alle anderen sind
            raus aus dem Cap Table.
          </p>
        )}

        {/* Finales Ranking */}
        <table className="mt-5 w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-night-600 text-[10px] uppercase tracking-widest text-ice/60">
              <th className="py-1.5 pr-2">#</th>
              <th className="py-1.5 pr-2">Hustler</th>
              <th className="py-1.5 text-right">Net Worth</th>
            </tr>
          </thead>
          <tbody>
            {ranking.map((p, i) => {
              const isWinner = p.id === state.winnerId;
              return (
                <tr
                  key={p.id}
                  className={`border-b border-night-600/40 ${
                    isWinner ? "text-gold" : p.bankrupt ? "text-ice/40" : "text-ice/90"
                  }`}
                >
                  <td className="py-1.5 pr-2 font-bold">
                    {isWinner ? "👑" : `${i + 1}.`}
                  </td>
                  <td className="py-1.5 pr-2">
                    {getToken(p.token).emoji} {p.name}
                    {p.bankrupt && (
                      <span className="ml-1.5 text-[10px] uppercase">💀 insolvent</span>
                    )}
                  </td>
                  <td className="money py-1.5 text-right font-semibold">
                    {formatMoney(netWorth(state, p.id))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <motion.button
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.97 }}
          className="mt-6 w-full rounded-xl bg-bull py-3 text-base font-bold text-night-950 shadow-[0_0_24px_rgba(0,255,163,0.35)] transition hover:brightness-110"
          onClick={() => {
            // leave() räumt Identität & localStorage auf — sonst versucht der
            // nächste Besuch einen Rejoin in die längst liquidierte Runde.
            if (onLeave) onLeave();
            else window.location.assign("/");
          }}
        >
          🏠 Zurück zur Lobby
        </motion.button>
        <p className="mt-2 text-[10px] text-ice/40">Keine Anlageberatung.</p>
      </motion.div>
    </div>
  );
}

export default GameOver;
