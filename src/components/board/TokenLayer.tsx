"use client";

import { motion } from "framer-motion";
import type { PlayerState } from "@/lib/types";
import { getToken } from "@/lib/tokens";
import { playerColor, tileCenter } from "./geometry";

interface TokenLayerProps {
  players: PlayerState[];
  currentPlayerId: string;
}

/**
 * Cluster-Slots pro Anzahl Tokens auf demselben Feld (Einheiten: halbe Feldbreite).
 * So überlappen sich Tokens nie komplett.
 */
const CLUSTERS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[0, 0]],
  [
    [-0.55, -0.45],
    [0.55, 0.45],
  ],
  [
    [-0.6, -0.55],
    [0.6, -0.2],
    [-0.05, 0.55],
  ],
  [
    [-0.55, -0.55],
    [0.55, -0.55],
    [-0.55, 0.55],
    [0.55, 0.55],
  ],
  [
    [-0.62, -0.62],
    [0.62, -0.62],
    [0, 0],
    [-0.62, 0.62],
    [0.62, 0.62],
  ],
  [
    [-0.62, -0.66],
    [0.62, -0.66],
    [-0.62, 0],
    [0.62, 0],
    [-0.62, 0.66],
    [0.62, 0.66],
  ],
];

/**
 * Alle Spielfiguren als absolut positionierte Ebene über dem Brett.
 * Bewegung animiert via framer-motion (Spring auf left/top), kleiner Bounce bei Ankunft.
 * Bankrotte Spieler werden ausgeblendet.
 */
export function TokenLayer({ players, currentPlayerId }: TokenLayerProps) {
  const byPosition = new Map<number, string[]>();
  for (const p of players) {
    if (p.bankrupt) continue;
    const ids = byPosition.get(p.position) ?? [];
    ids.push(p.id);
    byPosition.set(p.position, ids);
  }

  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      {players.map((player, index) => {
        if (player.bankrupt) return null;

        const onTile = byPosition.get(player.position) ?? [player.id];
        const slots = CLUSTERS[Math.min(onTile.length, CLUSTERS.length) - 1];
        const slot = slots[Math.min(onTile.indexOf(player.id), slots.length - 1)];
        const center = tileCenter(player.position);
        const x = center.x + slot[0] * 2.0;
        const y = center.y + slot[1] * 2.2;
        const color = playerColor(index);
        const isCurrent = player.id === currentPlayerId;
        const token = getToken(player.token);

        return (
          <motion.div
            key={player.id}
            className="absolute"
            initial={false}
            animate={{ left: `${x}%`, top: `${y}%` }}
            transition={{ type: "spring", stiffness: 170, damping: 21, mass: 0.9 }}
            style={{ x: "-50%", y: "-50%", zIndex: isCurrent ? 20 : 10 + index }}
          >
            {/* Bounce bei Ankunft: remountet bei Positionswechsel, leicht verzögert */}
            <motion.div
              key={player.position}
              animate={{ scale: [1, 1.22, 1], y: [0, -5, 0] }}
              transition={{ delay: 0.32, duration: 0.34, ease: "easeOut" }}
              className={`flex items-center justify-center rounded-full bg-night-900/95 ${
                isCurrent ? "animate-pulse-bull" : ""
              }`}
              style={{
                width: "4.2cqw",
                height: "4.2cqw",
                fontSize: "2.3cqw",
                border: `0.22cqw solid ${color}`,
                boxShadow: `0 0 10px ${color}55, 0 3px 8px rgb(0 0 0 / 0.55)`,
              }}
            >
              <span className="leading-none">{token.emoji}</span>
            </motion.div>
          </motion.div>
        );
      })}
    </div>
  );
}
