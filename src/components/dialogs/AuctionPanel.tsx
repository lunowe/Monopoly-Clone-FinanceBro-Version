"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { AuctionState, GameViewProps } from "@/lib/types";
import { MIN_BID_INCREMENT, isOwnable } from "@/lib/types";
import { GROUPS, getTile } from "@/lib/board";
import { getToken } from "@/lib/tokens";
import { formatMoney } from "@/lib/format";

/* ------------------------------------------------------------------ */
/* Auktionator-Sprüche                                                 */
/* ------------------------------------------------------------------ */

function auctioneerLine(auction: AuctionState): string {
  if (auction.highestBid === 0) {
    return "„Meine Damen und Herren — wer eröffnet? Cash regiert!“";
  }
  if (auction.activeIds.length <= 2) {
    return `„${formatMoney(auction.highestBid)} zum Ersten … zum Zweiten …“ — gleich fällt der Hammer!`;
  }
  return `„${formatMoney(auction.highestBid)} zum Ersten …“ — wer überbietet?`;
}

/* ------------------------------------------------------------------ */
/* AuctionPanel                                                        */
/* ------------------------------------------------------------------ */

export function AuctionPanel({ state, meId, send }: GameViewProps) {
  const auction = state.auction;
  const me = state.players.find((p) => p.id === meId);
  const minBid = (auction?.highestBid ?? 0) + MIN_BID_INCREMENT;
  const [bid, setBid] = useState(minBid);

  // Bei jedem neuen Höchstgebot (oder neuer Auktion) das eigene Gebot zurücksetzen.
  useEffect(() => {
    setBid(minBid);
  }, [minBid, auction?.tileId]);

  return (
    <AnimatePresence>
      {auction && (
        <motion.div
          key="auction-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-40 flex items-center justify-center bg-night-950/60 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ scale: 0.92, y: 16 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 28 }}
            className="glass gold-edge w-[min(92vw,30rem)] p-5"
          >
            {(() => {
              const tile = getTile(auction.tileId);
              const ownable = isOwnable(tile);
              const groupColor =
                tile.type === "street" ? GROUPS[tile.group].color : undefined;
              const highestBidder = state.players.find(
                (p) => p.id === auction.highestBidderId
              );
              const turnPlayer = state.players.find((p) => p.id === auction.turnId);
              const myBidTurn = auction.turnId === meId;
              const amActive = auction.activeIds.includes(meId);
              const canAffordMin = !!me && me.cash >= minBid;

              return (
                <>
                  <h2 className="display text-center text-lg font-bold uppercase tracking-widest text-gold">
                    🔨 Zwangsauktion
                  </h2>

                  {/* Das Objekt der Begierde */}
                  <div className="mt-3 overflow-hidden rounded-xl border border-night-600 bg-night-800/80">
                    {groupColor && (
                      <div className="h-2.5" style={{ backgroundColor: groupColor }} />
                    )}
                    <div className="flex items-center gap-3 p-3">
                      <span className="text-4xl">{tile.icon}</span>
                      <div className="min-w-0">
                        <p className="display truncate font-bold text-white">{tile.name}</p>
                        {tile.type === "street" && (
                          <p className="text-[11px] text-ice/70">{GROUPS[tile.group].name}</p>
                        )}
                        {ownable && (
                          <p className="money text-xs text-ice/60">
                            Listenpreis: {formatMoney(tile.price)}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Höchstgebot */}
                  <div className="mt-3 flex items-center justify-between rounded-lg border border-night-600/60 bg-night-800/60 px-3 py-2">
                    <span className="text-xs text-ice/70">Höchstgebot</span>
                    {auction.highestBid > 0 && highestBidder ? (
                      <span className="flex items-center gap-1.5 text-sm">
                        <span className="money font-bold text-gold">
                          {formatMoney(auction.highestBid)}
                        </span>
                        <span className="text-ice/80">
                          von {getToken(highestBidder.token).emoji} {highestBidder.name}
                        </span>
                      </span>
                    ) : (
                      <span className="text-sm text-ice/50">
                        Noch keins — feige Runde hier.
                      </span>
                    )}
                  </div>

                  {/* Bieter-Reihenfolge */}
                  <ul className="mt-3 flex flex-wrap gap-1.5">
                    {state.players
                      .filter((p) => !p.bankrupt)
                      .map((p) => {
                        const active = auction.activeIds.includes(p.id);
                        const isTurn = auction.turnId === p.id;
                        const isTop = auction.highestBidderId === p.id;
                        return (
                          <li
                            key={p.id}
                            className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${
                              isTurn
                                ? "neon-edge bg-night-700 font-bold text-white"
                                : active
                                  ? "border-night-600 bg-night-800/70 text-ice/90"
                                  : "border-night-600/40 text-ice/40 line-through opacity-60"
                            }`}
                          >
                            <span>{getToken(p.token).emoji}</span>
                            <span>{p.name}</span>
                            {isTop && <span title="Höchstbietender">👑</span>}
                            {!active && <span className="no-underline">🙅</span>}
                          </li>
                        );
                      })}
                  </ul>

                  {/* Auktionator */}
                  <p className="mt-3 text-center text-xs italic text-gold/80">
                    {auctioneerLine(auction)}
                  </p>

                  {/* Bieten oder warten */}
                  {myBidTurn && me && !me.bankrupt ? (
                    <div className="mt-3 rounded-xl border border-night-600/60 bg-night-800/70 p-3">
                      <p className="text-xs font-semibold text-bull">
                        Du bist am Zug — Mindestgebot {formatMoney(minBid)}.
                      </p>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="money text-2xl font-bold text-gold">
                          {formatMoney(bid)}
                        </span>
                        <div className="flex gap-1.5">
                          {[10, 50, 100].map((step) => (
                            <button
                              key={step}
                              className="rounded-lg border border-night-600 bg-night-700 px-2.5 py-1.5 text-xs font-bold text-ice transition hover:border-bull/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                              disabled={!me || bid + step > me.cash}
                              onClick={() =>
                                setBid((b) => Math.min(me.cash, b + step))
                              }
                            >
                              +{step}
                            </button>
                          ))}
                        </div>
                      </div>
                      <p className="money mt-1 text-[10px] text-ice/50">
                        Dein Cash: {formatMoney(me.cash)}
                      </p>
                      <div className="mt-2.5 grid grid-cols-2 gap-2">
                        <motion.button
                          whileTap={{ scale: 0.96 }}
                          className="rounded-lg bg-bull py-2 text-sm font-bold text-night-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                          disabled={!canAffordMin || bid < minBid || bid > me.cash}
                          onClick={() => send({ type: "auction-bid", amount: bid })}
                        >
                          💰 Bieten ({formatMoney(bid)})
                        </motion.button>
                        <button
                          className="rounded-lg border border-night-600 bg-night-800 py-2 text-sm font-semibold text-ice transition hover:border-bear/50 hover:text-bear"
                          onClick={() => send({ type: "auction-pass" })}
                        >
                          🙅 Passen
                        </button>
                      </div>
                      {!canAffordMin && (
                        <p className="mt-1.5 text-[11px] text-bear">
                          Zu wenig Cash fürs Mindestgebot — bleibt nur Passen, Bro.
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="mt-3 text-center text-sm text-ice/70">
                      {amActive ? "⏳ " : ""}
                      {turnPlayer
                        ? `${getToken(turnPlayer.token).emoji} ${turnPlayer.name} überlegt …`
                        : "Der Hammer schwebt …"}
                    </p>
                  )}
                </>
              );
            })()}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default AuctionPanel;
