"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { GameViewProps, StreetTile } from "@/lib/types";
import { JAIL_FINE, MAX_JAIL_TURNS, isOwnable } from "@/lib/types";
import { GROUPS, getTile } from "@/lib/board";
import { getToken } from "@/lib/tokens";
import { formatMoney } from "@/lib/format";

export interface ActionBarProps extends GameViewProps {
  /** Öffnet den TradeDialog (wird von der Game-Page gereicht). */
  onOpenTrade?: () => void;
  /** Öffnet den PropertyManager. */
  onOpenPortfolio?: () => void;
}

/* ------------------------------------------------------------------ */
/* Button styles                                                       */
/* ------------------------------------------------------------------ */

const BTN_PRIMARY =
  "btn-shine w-full rounded-xl bg-bull py-3 text-lg font-bold text-night-950 shadow-[0_0_24px_rgba(0,255,163,0.35)] transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none";
const BTN_SOLID =
  "rounded-lg bg-bull/90 px-3 py-2 text-sm font-bold text-night-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40";
const BTN_GHOST =
  "rounded-lg border border-night-600 bg-night-800/80 px-3 py-2 text-sm font-semibold text-ice transition hover:border-bull/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-40";
const BTN_DANGER =
  "rounded-lg border border-bear/60 bg-bear/15 px-3 py-2 text-sm font-bold text-bear transition hover:bg-bear/25 disabled:cursor-not-allowed disabled:opacity-40";

function StatusLine({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-center gap-2 rounded-xl border border-night-600/50 bg-night-800/50 px-3 py-2.5 text-sm text-ice/80">
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* ActionBar                                                           */
/* ------------------------------------------------------------------ */

export function ActionBar({ state, meId, send, onOpenTrade, onOpenPortfolio }: ActionBarProps) {
  const [confirmBankrupt, setConfirmBankrupt] = useState(false);

  const me = state.players.find((p) => p.id === meId);
  const current = state.players.find((p) => p.id === state.currentPlayerId);
  const isMyTurn = state.currentPlayerId === meId;
  const debt = state.debt;
  const iAmDebtor = debt?.debtorId === meId;
  const incomingTrades = state.trades.filter((t) => t.toId === meId).length;

  // Confirm-Status zurücksetzen, sobald die Schuld erledigt ist.
  useEffect(() => {
    if (!iAmDebtor) setConfirmBankrupt(false);
  }, [iAmDebtor]);

  if (!me || state.phase === "game-over") return null;

  const renderMainAction = () => {
    /* ---- Insolvenz droht: rotes Banner -------------------------- */
    if (state.phase === "awaiting-debt" && debt) {
      if (!iAmDebtor) {
        const debtor = state.players.find((p) => p.id === debt.debtorId);
        return (
          <StatusLine>
            🚨 {debtor ? `${getToken(debtor.token).emoji} ${debtor.name}` : "Jemand"} kämpft
            gerade gegen den Margin Call …
          </StatusLine>
        );
      }
      const missing = Math.max(0, debt.amount - me.cash);
      return (
        <div className="rounded-xl border border-bear/60 bg-bear/10 p-3 shadow-[0_0_24px_rgba(255,77,109,0.2)]">
          <p className="display text-sm font-bold text-bear">
            🚨 MARGIN CALL — dir fehlen{" "}
            <span className="money">{formatMoney(missing)}</span>
          </p>
          <p className="mt-1 text-xs text-ice/80">
            {debt.reason} ({formatMoney(debt.amount)} fällig). Verkauf Offices oder beleih
            deine Assets im Portfolio — sobald das Cash reicht, wird automatisch abgebucht.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button className={BTN_SOLID} onClick={() => onOpenPortfolio?.()}>
              💼 Portfolio öffnen
            </button>
            {confirmBankrupt ? (
              <>
                <button className={BTN_DANGER} onClick={() => send({ type: "bankrupt" })}>
                  💀 Ja, alles weg. Endgültig.
                </button>
                <button className={BTN_GHOST} onClick={() => setConfirmBankrupt(false)}>
                  Doch nicht
                </button>
              </>
            ) : (
              <button className={BTN_DANGER} onClick={() => setConfirmBankrupt(true)}>
                Insolvenz anmelden
              </button>
            )}
          </div>
        </div>
      );
    }

    /* ---- Auktion läuft (Bieten passiert im AuctionPanel) --------- */
    if (state.phase === "auction" && state.auction) {
      const tile = getTile(state.auction.tileId);
      return (
        <StatusLine>
          🔨 Auktion läuft: {tile.icon} {tile.name} — biete im Auktionsfenster!
        </StatusLine>
      );
    }

    /* ---- Nicht mein Zug ------------------------------------------ */
    if (!isMyTurn) {
      return (
        <StatusLine>
          <span className="animate-pulse">⏳</span>
          {current ? (
            <span>
              {getToken(current.token).emoji} <strong>{current.name}</strong> ist dran …
            </span>
          ) : (
            <span>Warte auf den Markt …</span>
          )}
        </StatusLine>
      );
    }

    /* ---- Mein Zug ------------------------------------------------ */
    if (state.phase === "awaiting-roll") {
      if (me.inJail) {
        const remaining = Math.max(0, MAX_JAIL_TURNS - me.jailTurns);
        return (
          <div className="rounded-xl border border-night-600/60 bg-night-800/70 p-3">
            <p className="display text-sm font-bold text-white">
              ⛓️ Du sitzt in U-Haft, CEO.
            </p>
            <p className="mt-0.5 text-xs text-ice/70">
              Drei Wege nach draußen — wähle weise.
            </p>
            <div className="mt-2.5 grid grid-cols-1 gap-2">
              <button
                className={BTN_SOLID}
                disabled={me.cash < JAIL_FINE}
                onClick={() => send({ type: "jail-pay" })}
                title={me.cash < JAIL_FINE ? "Zu wenig Cash für die Kaution." : undefined}
              >
                💶 Kaution zahlen ({formatMoney(JAIL_FINE)})
              </button>
              <button
                className={BTN_GHOST}
                disabled={me.getOutOfJailCards === 0}
                onClick={() => send({ type: "jail-card" })}
              >
                ⚖️ Strafverteidiger-Joker einsetzen ({me.getOutOfJailCards} auf der Hand)
              </button>
              <button className={BTN_GHOST} onClick={() => send({ type: "jail-roll" })}>
                🎲 Pasch-Versuch ({remaining} {remaining === 1 ? "Versuch" : "Versuche"}{" "}
                übrig)
              </button>
            </div>
          </div>
        );
      }
      return (
        <motion.button
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.97 }}
          className={`${BTN_PRIMARY} animate-pulse-bull display`}
          onClick={() => send({ type: "roll" })}
        >
          🎲 Würfeln — du bist dran, CEO
        </motion.button>
      );
    }

    if (state.phase === "awaiting-buy") {
      const tile = getTile(me.position);
      if (!isOwnable(tile)) return null;
      const groupColor =
        tile.type === "street" ? GROUPS[(tile as StreetTile).group].color : undefined;
      return (
        <div className="rounded-xl border border-night-600/60 bg-night-800/70 p-3">
          <p className="flex items-center gap-2 text-sm text-ice/90">
            {groupColor && (
              <span
                className="inline-block h-3 w-3 rounded-sm"
                style={{ backgroundColor: groupColor }}
              />
            )}
            <span>
              {tile.icon} <strong className="text-white">{tile.name}</strong> steht zum
              Verkauf — <span className="money text-gold">{formatMoney(tile.price)}</span>
            </span>
          </p>
          <div
            className={`mt-2.5 grid gap-2 ${
              state.houseRules.mayDecline ? "grid-cols-3" : "grid-cols-2"
            }`}
          >
            <motion.button
              whileTap={{ scale: 0.96 }}
              className={BTN_SOLID}
              disabled={me.cash < tile.price}
              onClick={() => send({ type: "buy" })}
            >
              ✍️ Kaufen
            </motion.button>
            {state.houseRules.mayDecline && (
              <button className={BTN_GHOST} onClick={() => send({ type: "pass-buy" })}>
                🙅 Ablehnen
              </button>
            )}
            <button className={BTN_GHOST} onClick={() => send({ type: "decline-buy" })}>
              🔨 Auktion
            </button>
          </div>
        </div>
      );
    }

    if (state.phase === "awaiting-end") {
      const rolledDoubles =
        state.dice !== null && state.dice[0] === state.dice[1] && !me.inJail;
      return (
        <div className="flex flex-col gap-1.5">
          <motion.button
            whileTap={{ scale: 0.97 }}
            className={BTN_PRIMARY}
            onClick={() => send({ type: "end-turn" })}
          >
            ✅ Zug beenden
          </motion.button>
          {rolledDoubles && (
            <p className="text-center text-xs text-bull/90">
              🎲 Pasch! Nach dem Zug bist du direkt nochmal dran.
            </p>
          )}
        </div>
      );
    }

    return null;
  };

  return (
    <section className="glass flex flex-col gap-2.5 p-3">
      {me.bankrupt ? (
        <StatusLine>💀 Du bist insolvent. Genieß die Aussicht aus der Loge.</StatusLine>
      ) : (
        <>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${state.phase}-${isMyTurn}-${state.currentPlayerId}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
            >
              {renderMainAction()}
            </motion.div>
          </AnimatePresence>

          <div className="grid grid-cols-2 gap-2">
            <button className={`${BTN_GHOST} relative`} onClick={() => onOpenTrade?.()}>
              🤝 Handeln
              {incomingTrades > 0 && (
                <span className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-gold text-[10px] font-bold text-night-950 shadow">
                  {incomingTrades}
                </span>
              )}
            </button>
            <button className={BTN_GHOST} onClick={() => onOpenPortfolio?.()}>
              💼 Portfolio
            </button>
          </div>
        </>
      )}
    </section>
  );
}

export default ActionBar;
