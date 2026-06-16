"use client";

import { useEffect, type ReactNode } from "react";
import { motion } from "framer-motion";
import {
  BUILDING_LABELS,
  GO_SALARY,
  JAIL_FINE,
  STATION_RENTS,
  isOwnable,
  type GameState,
  type Tile,
} from "@/lib/types";
import {
  GROUPS,
  STATION_IDS,
  UTILITY_IDS,
  getTile,
  mortgageValue,
  unmortgageCost,
} from "@/lib/board";
import { formatMoney } from "@/lib/format";
import { getToken } from "@/lib/tokens";
import { playerColor } from "./geometry";

interface PropertyPopoverProps {
  tileId: number;
  state: GameState;
  onClose: () => void;
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h4 className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-ice/50">
      {children}
    </h4>
  );
}

function RentRow({
  label,
  value,
  active,
  zebra,
}: {
  label: string;
  value: string;
  active: boolean;
  zebra: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between px-3 py-1.5 text-xs ${
        zebra ? "bg-night-800/70" : "bg-night-900/50"
      } ${active ? "text-bull" : "text-ice"}`}
    >
      <span className="flex items-center gap-1">
        {active && <span aria-hidden>▸</span>}
        {label}
      </span>
      <span className="money font-semibold">{value}</span>
    </div>
  );
}

function InfoCell({
  label,
  value,
  className,
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <div className="rounded-lg border border-night-600/60 bg-night-800/60 px-2.5 py-1.5">
      <div className="text-[10px] uppercase tracking-wider text-ice/50">{label}</div>
      <div className={`money text-sm font-semibold ${className ?? ""}`}>{value}</div>
    </div>
  );
}

/** Regel-Blurb für nicht kaufbare Felder. */
function tileBlurb(tile: Tile, jackpotRule: boolean): string | null {
  switch (tile.type) {
    case "go":
      return `Jede Runde ${formatMoney(GO_SALARY)} Gehalt — der einzige garantierte Cashflow deines Lebens.`;
    case "jail":
      return `Nur zu Besuch? Glück gehabt. Sonst: Pasch würfeln, ${formatMoney(JAIL_FINE)} Kaution zahlen oder den Strafverteidiger-Joker ziehen.`;
    case "free-parking":
      return jackpotRule
        ? "Hausregel Sylt-Urlaub: Steuern, Strafen & Kautionen landen hier statt bei der Bank. Wer auf Sylt einläuft, kassiert den kompletten Topf."
        : "Hier passiert: nichts. Einfach mal den Reichtum sacken lassen.";
    case "go-to-jail":
      return "Direkt in die U-Haft. Kein Gehalt, kein Vergleich, kein Mitleid.";
    case "card":
      return tile.deck === "hustle"
        ? "Hustle-Karte ziehen: Bewegung, Risiko, Grind. Kann teuer werden."
        : "LinkedIn-Karte ziehen: dein Netzwerk ist dein Net Worth.";
    case "tax":
      return "Geht direkt an die Bank. Einspruch zwecklos, Abschreibung unmöglich.";
    default:
      return null;
  }
}

/**
 * Detail-Modal für ein Feld: Mieten-Tabelle, Preise, Beleihung, Owner.
 * Schließt bei Klick außerhalb und per Escape.
 */
export function PropertyPopover({ tileId, state, onClose }: PropertyPopoverProps) {
  const tile = getTile(tileId);
  const ownership = state.properties[tileId] ?? null;
  const ownerIndex = ownership?.ownerId
    ? state.players.findIndex((p) => p.id === ownership.ownerId)
    : -1;
  const owner = ownerIndex >= 0 ? state.players[ownerIndex] : null;
  const groupMeta = tile.type === "street" ? GROUPS[tile.group] : null;
  const blurb = tileBlurb(tile, !!state.houseRules.freeParkingJackpot);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const countOwnedOf = (ids: number[]): number =>
    owner === null
      ? 0
      : ids.filter((id) => state.properties[id]?.ownerId === owner.id).length;

  const typeChip =
    tile.type === "station"
      ? "Bahnhof"
      : tile.type === "utility"
        ? "Versorger"
        : tile.type === "tax"
          ? "Steuer"
          : tile.type === "card"
            ? tile.deck === "hustle"
              ? "⚡ Hustle"
              : "💼 LinkedIn"
            : null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="absolute inset-0 z-50 flex items-center justify-center rounded-xl bg-night-950/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={tile.name}
        initial={{ opacity: 0, scale: 0.92, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 8 }}
        transition={{ type: "spring", stiffness: 380, damping: 30 }}
        className="glass relative max-h-full w-[min(92%,21rem)] overflow-y-auto"
        style={groupMeta ? { boxShadow: `0 0 36px ${groupMeta.color}33` } : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="relative px-4 pb-3 pt-4"
          style={
            groupMeta
              ? { background: `linear-gradient(180deg, ${groupMeta.color}2e, transparent)` }
              : undefined
          }
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full border border-night-600 bg-night-800/80 text-xs text-ice transition-colors hover:border-bear/60 hover:text-bear"
          >
            ✕
          </button>
          {groupMeta ? (
            <div
              className="mb-2 inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-night-950"
              style={{ background: groupMeta.color }}
            >
              {groupMeta.name}
            </div>
          ) : typeChip ? (
            <div className="mb-2 inline-flex items-center rounded-full border border-night-600 bg-night-800/80 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-ice">
              {typeChip}
            </div>
          ) : null}
          <div className="flex items-center gap-3 pr-8">
            <span className="text-4xl leading-none drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)]">
              {tile.icon}
            </span>
            <div className="min-w-0">
              <h3 className="display text-lg font-bold leading-tight">{tile.name}</h3>
              <p className="mt-0.5 text-xs italic leading-snug text-ice/70">{tile.tagline}</p>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="flex flex-col gap-3 px-4 pb-4">
          {tile.type === "street" && (
            <div>
              <SectionTitle>Miete</SectionTitle>
              <div className="overflow-hidden rounded-lg border border-night-600/60">
                {tile.rent.map((rentValue, level) => (
                  <RentRow
                    key={level}
                    label={level === 5 ? `${BUILDING_LABELS[5]} 🦄` : BUILDING_LABELS[level]}
                    value={formatMoney(rentValue)}
                    active={owner !== null && ownership !== null && ownership.houses === level}
                    zebra={level % 2 === 1}
                  />
                ))}
              </div>
              <p className="mt-1.5 text-[11px] leading-snug text-ice/50">
                Kompletter Kiez ohne Ausbau: doppelte Grundmiete. Ausbau:{" "}
                {formatMoney(tile.houseCost)} je Stufe.
              </p>
            </div>
          )}

          {tile.type === "station" && (
            <div>
              <SectionTitle>Miete</SectionTitle>
              <div className="overflow-hidden rounded-lg border border-night-600/60">
                {STATION_RENTS.map((rentValue, i) => (
                  <RentRow
                    key={i}
                    label={`${i + 1} ${i === 0 ? "Bahnhof" : "Bahnhöfe"} im Portfolio`}
                    value={formatMoney(rentValue)}
                    active={countOwnedOf(STATION_IDS) === i + 1}
                    zebra={i % 2 === 1}
                  />
                ))}
              </div>
            </div>
          )}

          {tile.type === "utility" && (
            <div>
              <SectionTitle>Miete</SectionTitle>
              <div className="overflow-hidden rounded-lg border border-night-600/60">
                <RentRow
                  label="1 Versorger im Portfolio"
                  value="Würfelsumme × 4"
                  active={countOwnedOf(UTILITY_IDS) === 1}
                  zebra={false}
                />
                <RentRow
                  label="2 Versorger im Portfolio"
                  value="Würfelsumme × 10"
                  active={countOwnedOf(UTILITY_IDS) === 2}
                  zebra
                />
              </div>
            </div>
          )}

          {!isOwnable(tile) && blurb && (
            <p className="text-xs leading-relaxed text-ice/70">{blurb}</p>
          )}

          {tile.type === "tax" && (
            <div className="rounded-lg border border-bear/40 bg-bear/10 px-3 py-2 text-center">
              <span className="money text-base font-bold text-bear">
                -{formatMoney(tile.amount)}
              </span>
            </div>
          )}

          {tile.type === "free-parking" && state.houseRules.freeParkingJackpot && (
            <div className="rounded-lg border border-bull/40 bg-bull/10 px-3 py-2 text-center">
              <div className="text-[10px] uppercase tracking-wider text-ice/50">
                Sylt-Topf 🏖️
              </div>
              <span className="money text-lg font-bold text-bull">
                {state.syltPot > 0
                  ? `+${formatMoney(state.syltPot)}`
                  : "Leer — noch kein Cashflow"}
              </span>
            </div>
          )}

          {isOwnable(tile) && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <InfoCell label="Kaufpreis" value={formatMoney(tile.price)} className="text-gold" />
                <InfoCell
                  label="Beleihungswert"
                  value={formatMoney(mortgageValue(tile.price))}
                  className="text-ice"
                />
                {ownership?.mortgaged && (
                  <InfoCell
                    label="Rückkauf"
                    value={formatMoney(unmortgageCost(tile.price))}
                    className="text-bear"
                  />
                )}
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-night-600/60 bg-night-800/60 px-3 py-2 text-xs">
                {owner !== null && ownership !== null ? (
                  <>
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="text-base leading-none">{getToken(owner.token).emoji}</span>
                      <span
                        className="truncate font-semibold"
                        style={{ color: playerColor(ownerIndex) }}
                      >
                        {owner.name}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2 text-ice/70">
                      {tile.type === "street" && <span>{BUILDING_LABELS[ownership.houses]}</span>}
                      {ownership.mortgaged && (
                        <span className="rounded border border-bear/70 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-widest text-bear">
                          BELIEHEN
                        </span>
                      )}
                    </span>
                  </>
                ) : (
                  <span className="text-ice/70">
                    Noch zu haben — die Bank nimmt auch Cash. 💼
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
