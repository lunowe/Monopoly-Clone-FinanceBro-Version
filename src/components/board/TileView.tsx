"use client";

import type { CSSProperties } from "react";
import {
  FREE_PARKING_POSITION,
  GO_SALARY,
  type Tile,
  type TileOwnership,
} from "@/lib/types";
import { GROUPS } from "@/lib/board";
import { formatMoney } from "@/lib/format";
import { edgeOf, isCorner, tileToGrid, type Edge } from "./geometry";

interface TileViewProps {
  tile: Tile;
  ownership: TileOwnership | null;
  ownerEmoji: string | null;
  ownerColor: string | null;
  /** Steht der aktuelle Spieler hier? -> Pulse-Highlight */
  highlight: boolean;
  /** Sylt-Topf (Hausregel) — nur für das Free-Parking-Eckfeld gesetzt. */
  pot?: number;
  onClick: () => void;
}

/** Flex-Richtung pro Kante, damit der Gruppen-Farbbalken (erstes Kind) immer zur Brettmitte zeigt. */
const BAR_DIR: Record<Edge, string> = {
  bottom: "flex-col", // Balken oben
  top: "flex-col-reverse", // Balken unten
  left: "flex-row-reverse", // Balken rechts
  right: "flex-row", // Balken links
};

/** Position des Besitz-Markers: immer an der Außenkante des Feldes. Kinder: [Emoji, Strich]. */
const BADGE_POS: Record<Edge, string> = {
  bottom: "bottom-[2.5%] left-1/2 -translate-x-1/2 flex-col",
  top: "top-[2.5%] left-1/2 -translate-x-1/2 flex-col-reverse",
  left: "left-[2.5%] top-1/2 -translate-y-1/2 flex-row-reverse",
  right: "right-[2.5%] top-1/2 -translate-y-1/2 flex-row",
};

const CORNER_TINT: Record<string, string> = {
  go: "radial-gradient(120% 120% at 80% 80%, rgb(255 210 77 / 0.18), transparent 70%)",
  jail: "radial-gradient(120% 120% at 20% 80%, rgb(255 77 109 / 0.16), transparent 70%)",
  "free-parking": "radial-gradient(120% 120% at 20% 20%, rgb(79 195 247 / 0.16), transparent 70%)",
  "go-to-jail": "radial-gradient(120% 120% at 80% 20%, rgb(255 82 82 / 0.18), transparent 70%)",
};

/** Bebauung: 1-4 Office-Dots, 5 = UNICORN-HQ 🦄. Liegt im Gruppen-Farbbalken. */
function Buildings({ houses }: { houses: number }) {
  if (houses <= 0) return null;
  if (houses >= 5) {
    return (
      <span
        className="leading-none drop-shadow-[0_0_4px_rgba(0,0,0,0.8)]"
        style={{ fontSize: "1.5cqw" }}
      >
        🦄
      </span>
    );
  }
  return (
    <>
      {Array.from({ length: houses }, (_, i) => (
        <span
          key={i}
          className="shrink-0 rounded-[0.15cqw] bg-night-950/90 ring-1 ring-white/40"
          style={{ width: "0.7cqw", height: "0.7cqw" }}
        />
      ))}
    </>
  );
}

export function TileView({
  tile,
  ownership,
  ownerEmoji,
  ownerColor,
  highlight,
  pot,
  onClick,
}: TileViewProps) {
  const { row, col } = tileToGrid(tile.id);
  const edge = edgeOf(tile.id);
  const gridStyle: CSSProperties = { gridRow: row, gridColumn: col };
  const mortgaged = ownership?.mortgaged === true;
  const dimmed = mortgaged ? "opacity-50 saturate-50" : "";

  const base =
    "group relative flex overflow-hidden bg-night-800/95 text-left outline-none transition-colors duration-150 hover:bg-night-700 focus-visible:ring-2 focus-visible:ring-bull/70" +
    (highlight ? " z-10 bg-night-700 ring-1 ring-bull/60 animate-pulse-bull" : "");

  /* ----- Ecken: größer, fetter, mit eigenem Glow ----- */
  if (isCorner(tile.id)) {
    return (
      <button
        type="button"
        aria-label={tile.name}
        title={`${tile.name} — ${tile.tagline}`}
        onClick={onClick}
        style={gridStyle}
        className={`${base} items-center justify-center`}
      >
        <span
          className="pointer-events-none absolute inset-0"
          style={{ background: CORNER_TINT[tile.type] }}
        />
        <span className="relative flex flex-col items-center justify-center gap-[0.4cqw] p-[0.5cqw] text-center">
          <span
            className="leading-none drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)]"
            style={{ fontSize: "3.4cqw" }}
          >
            {tile.icon}
          </span>
          <span
            className="display w-full font-bold uppercase text-ice"
            style={{ fontSize: "1.1cqw", lineHeight: 1.15, letterSpacing: "0.06em" }}
          >
            {tile.name}
          </span>
          {tile.id === 0 && (
            <span className="money font-bold text-gold" style={{ fontSize: "1.05cqw" }}>
              +{formatMoney(GO_SALARY)}
            </span>
          )}
          {tile.id === FREE_PARKING_POSITION && pot !== undefined && pot > 0 && (
            <span
              className="money font-bold text-bull animate-pulse-bull"
              style={{ fontSize: "1.05cqw" }}
              title="Sylt-Topf: Steuern, Strafen & Kautionen. Wer hier landet, kassiert."
            >
              💰 {formatMoney(pot)}
            </span>
          )}
        </span>
      </button>
    );
  }

  /* ----- Kantenfelder ----- */
  const street = tile.type === "street" ? tile : null;
  const horizontal = edge === "bottom" || edge === "top";

  return (
    <button
      type="button"
      aria-label={tile.name}
      title={`${tile.name} — ${tile.tagline}`}
      onClick={onClick}
      style={gridStyle}
      className={`${base} ${BAR_DIR[edge]}`}
    >
      {/* Gruppen-Farbbalken inkl. Bebauung */}
      {street && (
        <span
          className={`flex shrink-0 items-center justify-center ${
            horizontal ? "h-[13%] w-full flex-row gap-[0.35cqw]" : "h-full w-[13%] flex-col gap-[0.35cqw]"
          } ${dimmed}`}
          style={{
            background: GROUPS[street.group].color,
            boxShadow: "inset 0 0 6px rgb(0 0 0 / 0.35)",
          }}
        >
          <Buildings houses={ownership?.houses ?? 0} />
        </span>
      )}

      {/* Inhalt: Icon, Name, Preis */}
      <span
        className={`relative flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-[0.25cqw] p-[0.45cqw] text-center ${dimmed}`}
      >
        <span className="leading-none" style={{ fontSize: "2.1cqw" }}>
          {tile.icon}
        </span>
        <span
          className="w-full truncate font-semibold uppercase text-ice"
          style={{ fontSize: "0.95cqw", letterSpacing: "0.04em", lineHeight: 1.2 }}
        >
          {tile.name}
        </span>
        {"price" in tile ? (
          <span className="money text-gold/90" style={{ fontSize: "1.05cqw" }}>
            {formatMoney(tile.price)}
          </span>
        ) : tile.type === "tax" ? (
          <span className="money text-bear/90" style={{ fontSize: "1.05cqw" }}>
            {formatMoney(tile.amount)}
          </span>
        ) : null}
      </span>

      {/* Besitz: farbiger Strich + Mini-Token des Owners an der Außenkante */}
      {ownerColor && ownerEmoji && (
        <span
          className={`pointer-events-none absolute z-10 flex items-center gap-[0.25cqw] ${BADGE_POS[edge]}`}
        >
          <span
            className="leading-none drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]"
            style={{ fontSize: "1.3cqw" }}
          >
            {ownerEmoji}
          </span>
          <span
            className={`rounded-full ${horizontal ? "h-[0.35cqw] w-[3cqw]" : "h-[3cqw] w-[0.35cqw]"}`}
            style={{ background: ownerColor, boxShadow: `0 0 6px ${ownerColor}` }}
          />
        </span>
      )}

      {/* BELIEHEN-Stempel */}
      {mortgaged && (
        <span className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-night-950/50">
          <span
            className="-rotate-12 rounded-[0.3cqw] border border-bear/80 bg-night-950/85 font-mono font-bold text-bear"
            style={{
              fontSize: "0.95cqw",
              letterSpacing: "0.18em",
              padding: "0.1cqw 0.6cqw",
            }}
          >
            BELIEHEN
          </span>
        </span>
      )}
    </button>
  );
}
