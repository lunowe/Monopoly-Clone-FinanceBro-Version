"use client";

import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type {
  ColorGroup,
  GameViewProps,
  StationTile,
  StreetTile,
  UtilityTile,
} from "@/lib/types";
import { BUILDING_LABELS } from "@/lib/types";
import {
  BOARD,
  GROUPS,
  getStreetsOfGroup,
  mortgageValue,
  unmortgageCost,
} from "@/lib/board";
import { formatMoney } from "@/lib/format";
import {
  canBuildHouse,
  canMortgage,
  canSellHouse,
  canUnmortgage,
  ownsFullGroup,
} from "@/lib/engine";

export type PropertyManagerProps = GameViewProps & {
  open: boolean;
  onClose: () => void;
};

const GROUP_KEYS = Object.keys(GROUPS) as ColorGroup[];

const BTN =
  "rounded-md border border-night-600 bg-night-700/80 px-2 py-1 text-[11px] font-semibold text-ice transition hover:border-bull/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-30";

/* ------------------------------------------------------------------ */
/* Bausteine                                                           */
/* ------------------------------------------------------------------ */

/** Funding-Leiter: 4 Office-Pips + Unicorn-Slot. */
function BuildingLadder({ houses }: { houses: number }) {
  return (
    <span className="flex items-center gap-1" title={BUILDING_LABELS[houses]}>
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          className={`inline-block h-2 w-2 rounded-[2px] ${
            houses >= i + 1 && houses < 5 ? "bg-bull" : "bg-night-600"
          }`}
        />
      ))}
      <span className={`text-sm leading-none ${houses === 5 ? "" : "opacity-25 grayscale"}`}>
        🦄
      </span>
    </span>
  );
}

function MortgageButtons({
  state,
  meId,
  send,
  tileId,
  price,
}: GameViewProps & { tileId: number; price: number }) {
  const mortgaged = state.properties[tileId]?.mortgaged ?? false;
  return mortgaged ? (
    <button
      className={BTN}
      disabled={!canUnmortgage(state, meId, tileId)}
      title={`Hypothek zurückzahlen: ${formatMoney(unmortgageCost(price))}`}
      onClick={() => send({ type: "unmortgage", tileId })}
    >
      🔓 Auslösen <span className="money text-bear">−{formatMoney(unmortgageCost(price))}</span>
    </button>
  ) : (
    <button
      className={BTN}
      disabled={!canMortgage(state, meId, tileId)}
      title={`Beleihen bringt ${formatMoney(mortgageValue(price))} — aber keine Miete mehr.`}
      onClick={() => send({ type: "mortgage", tileId })}
    >
      🏦 Beleihen <span className="money text-bull">+{formatMoney(mortgageValue(price))}</span>
    </button>
  );
}

function StreetRow(props: GameViewProps & { tile: StreetTile }) {
  const { state, meId, send, tile } = props;
  const own = state.properties[tile.id];
  const houses = own?.houses ?? 0;
  const mortgaged = own?.mortgaged ?? false;
  const sellRefund = Math.floor(tile.houseCost / 2);

  return (
    <li className="rounded-lg border border-night-600/50 bg-night-800/60 p-2.5">
      <div className="flex items-center gap-2">
        <span
          className="h-7 w-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: GROUPS[tile.group].color }}
        />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 truncate text-xs font-semibold text-white">
            {tile.icon} {tile.name}
            {mortgaged && (
              <span className="rounded border border-bear/50 px-1 text-[9px] font-bold uppercase tracking-wider text-bear">
                Beliehen
              </span>
            )}
          </p>
          <p className="mt-0.5 flex items-center gap-2 text-[10px] text-ice/60">
            <BuildingLadder houses={houses} />
            <span>{BUILDING_LABELS[houses]}</span>
          </p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <button
          className={BTN}
          disabled={!canBuildHouse(state, meId, tile.id)}
          title={
            houses === 4
              ? `Upgrade zum UNICORN-HQ: ${formatMoney(tile.houseCost)}`
              : `Nächstes Office bauen: ${formatMoney(tile.houseCost)}`
          }
          onClick={() => send({ type: "build-house", tileId: tile.id })}
        >
          🏗️ Bauen <span className="money text-bear">−{formatMoney(tile.houseCost)}</span>
        </button>
        <button
          className={BTN}
          disabled={!canSellHouse(state, meId, tile.id)}
          title={`Verkauf bringt ${formatMoney(sellRefund)} (halber Baupreis).`}
          onClick={() => send({ type: "sell-house", tileId: tile.id })}
        >
          📉 Verkaufen <span className="money text-bull">+{formatMoney(sellRefund)}</span>
        </button>
        <MortgageButtons
          state={state}
          meId={meId}
          send={send}
          tileId={tile.id}
          price={tile.price}
        />
      </div>
    </li>
  );
}

function SimpleRow(props: GameViewProps & { tile: StationTile | UtilityTile }) {
  const { state, meId, send, tile } = props;
  const mortgaged = state.properties[tile.id]?.mortgaged ?? false;
  return (
    <li className="flex items-center justify-between gap-2 rounded-lg border border-night-600/50 bg-night-800/60 p-2.5">
      <p className="flex min-w-0 items-center gap-1.5 truncate text-xs font-semibold text-white">
        {tile.icon} {tile.name}
        {mortgaged && (
          <span className="rounded border border-bear/50 px-1 text-[9px] font-bold uppercase tracking-wider text-bear">
            Beliehen
          </span>
        )}
      </p>
      <MortgageButtons
        state={state}
        meId={meId}
        send={send}
        tileId={tile.id}
        price={tile.price}
      />
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* PropertyManager                                                     */
/* ------------------------------------------------------------------ */

export function PropertyManager({ state, meId, send, open, onClose }: PropertyManagerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const ownedBy = (tileId: number) => state.properties[tileId]?.ownerId === meId;

  const myGroups = GROUP_KEYS.map((g) => ({
    group: g,
    streets: getStreetsOfGroup(g).filter((s) => ownedBy(s.id)),
  })).filter((x) => x.streets.length > 0);

  const myStations = BOARD.filter(
    (t): t is StationTile => t.type === "station" && ownedBy(t.id)
  );
  const myUtilities = BOARD.filter(
    (t): t is UtilityTile => t.type === "utility" && ownedBy(t.id)
  );

  const hasAnything =
    myGroups.length > 0 || myStations.length > 0 || myUtilities.length > 0;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="portfolio-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-night-950/60 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ scale: 0.94, y: 14 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className="glass flex max-h-[88vh] w-[min(94vw,38rem)] flex-col p-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="display text-base font-bold text-white">💼 Dein Portfolio</h2>
              <button
                className="rounded-lg border border-night-600 px-2 py-1 text-xs text-ice transition hover:text-white"
                onClick={onClose}
              >
                ✕ Schließen
              </button>
            </div>

            <div className="mt-3 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
              {!hasAnything && (
                <p className="rounded-xl border border-dashed border-night-600 p-6 text-center text-sm text-ice/50">
                  Noch keine Assets. Buy the dip, Bro. 📉➡️📈
                </p>
              )}

              {myGroups.map(({ group, streets }) => {
                const meta = GROUPS[group];
                const full = ownsFullGroup(state, meId, group);
                return (
                  <section key={group}>
                    <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-ice/80">
                      <span
                        className="inline-block h-3 w-3 rounded-sm"
                        style={{ backgroundColor: meta.color }}
                      />
                      {meta.name}
                      <span className="font-normal normal-case text-ice/50">
                        {streets.length}/{meta.size}
                      </span>
                      {full && (
                        <span
                          className="rounded-full border border-bull/50 bg-bull/10 px-1.5 py-px text-[9px] font-bold text-bull"
                          title="Gruppe komplett — Monopol! Jetzt darfst du bauen."
                        >
                          🔥 KOMPLETT
                        </span>
                      )}
                    </h3>
                    <ul className="mt-1.5 space-y-1.5">
                      {streets.map((tile) => (
                        <StreetRow
                          key={tile.id}
                          state={state}
                          meId={meId}
                          send={send}
                          tile={tile}
                        />
                      ))}
                    </ul>
                  </section>
                );
              })}

              {myStations.length > 0 && (
                <section>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-ice/80">
                    🚄 Bahnhöfe{" "}
                    <span className="font-normal normal-case text-ice/50">
                      {myStations.length}/4 — nur beleihbar
                    </span>
                  </h3>
                  <ul className="mt-1.5 space-y-1.5">
                    {myStations.map((tile) => (
                      <SimpleRow
                        key={tile.id}
                        state={state}
                        meId={meId}
                        send={send}
                        tile={tile}
                      />
                    ))}
                  </ul>
                </section>
              )}

              {myUtilities.length > 0 && (
                <section>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-ice/80">
                    ⚡ Versorger{" "}
                    <span className="font-normal normal-case text-ice/50">
                      {myUtilities.length}/2 — nur beleihbar
                    </span>
                  </h3>
                  <ul className="mt-1.5 space-y-1.5">
                    {myUtilities.map((tile) => (
                      <SimpleRow
                        key={tile.id}
                        state={state}
                        meId={meId}
                        send={send}
                        tile={tile}
                      />
                    ))}
                  </ul>
                </section>
              )}
            </div>

            <p className="money mt-3 shrink-0 border-t border-night-600/50 pt-2 text-center text-[10px] text-ice/50">
              Bank-Bestand: {state.housesRemaining} Offices · {state.hotelsRemaining}{" "}
              Unicorn-HQs
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default PropertyManager;
