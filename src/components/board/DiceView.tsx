"use client";

import { motion } from "framer-motion";

/** Pip-Positionen im 3x3-Raster (Zellen 0..8) pro Würfelwert. */
const PIP_CELLS: Record<number, ReadonlyArray<number>> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

function Die({
  value,
  spinFrom,
  delay,
}: {
  value: number | null;
  spinFrom: number;
  delay: number;
}) {
  return (
    <motion.div
      initial={{ rotate: spinFrom, scale: 0.35, opacity: 0 }}
      animate={{ rotate: 0, scale: 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 230, damping: 14, delay }}
      className="grid grid-cols-3 grid-rows-3 place-items-center rounded-[18%] border border-bull/25 bg-gradient-to-br from-night-600 to-night-800 shadow-[0_6px_18px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.08)]"
      style={{ width: "7.2cqw", height: "7.2cqw", padding: "12%" }}
    >
      {value === null ? (
        <span
          className="col-span-3 row-span-3 font-mono font-bold text-ice/40"
          style={{ fontSize: "3cqw" }}
        >
          ?
        </span>
      ) : (
        Array.from({ length: 9 }, (_, cell) => (
          <span
            key={cell}
            className={
              PIP_CELLS[value]?.includes(cell)
                ? "rounded-full bg-bull shadow-[0_0_6px_rgba(0,255,163,0.9)]"
                : ""
            }
            style={{ width: "1.15cqw", height: "1.15cqw" }}
          />
        ))
      )}
    </motion.div>
  );
}

interface DiceViewProps {
  dice: [number, number] | null;
  /** ID des letzten roll-Events — bei Änderung tumbeln die Würfel neu. */
  rollKey: number;
}

export function DiceView({ dice, rollKey }: DiceViewProps) {
  const isDouble = dice !== null && dice[0] === dice[1];

  return (
    <div className="flex flex-col items-center" style={{ gap: "0.9cqw" }}>
      {/* key=rollKey -> Remount + Tumble bei jedem neuen Wurf */}
      <div key={rollKey} className="relative flex" style={{ gap: "1.8cqw" }}>
        <Die value={dice ? dice[0] : null} spinFrom={-200} delay={0} />
        <Die value={dice ? dice[1] : null} spinFrom={160} delay={0.07} />
        {isDouble && (
          <motion.span
            initial={{ scale: 0, rotate: 4 }}
            animate={{ scale: 1, rotate: -8 }}
            transition={{ delay: 0.5, type: "spring", stiffness: 320, damping: 12 }}
            className="gold-edge absolute rounded-md bg-night-900/95 font-mono font-bold text-gold"
            style={{
              right: "-3.4cqw",
              top: "-1.6cqw",
              padding: "0.2cqw 0.7cqw",
              fontSize: "1.05cqw",
              letterSpacing: "0.14em",
            }}
          >
            PASCH!
          </motion.span>
        )}
      </div>
      <div className="money text-ice/70" style={{ fontSize: "1.35cqw" }}>
        {dice ? `Σ ${dice[0] + dice[1]}` : "Noch nicht gewürfelt"}
      </div>
    </div>
  );
}
