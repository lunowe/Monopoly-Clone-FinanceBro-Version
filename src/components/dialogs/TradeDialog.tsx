"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type {
  GameState,
  GameViewProps,
  OwnableTile,
  PlayerState,
  TradeOffer,
  TradeSide,
} from "@/lib/types";
import { isOwnable } from "@/lib/types";
import { BOARD, GROUPS, getStreetsOfGroup, getTile, mortgageValue } from "@/lib/board";
import { getToken } from "@/lib/tokens";
import { formatMoney } from "@/lib/format";

export type TradeDialogProps = GameViewProps & { open: boolean; onClose: () => void };

const MAX_OPEN_TRADES = 3;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Handelbar: gehört `ownerId`, und bei Straßen hat die GANZE Gruppe 0 Gebäude. */
function tradeableTiles(state: GameState, ownerId: string): OwnableTile[] {
  return BOARD.filter(isOwnable).filter((t) => {
    const own = state.properties[t.id];
    if (!own || own.ownerId !== ownerId) return false;
    if (t.type === "street") {
      return getStreetsOfGroup(t.group).every(
        (s) => (state.properties[s.id]?.houses ?? 0) === 0
      );
    }
    return true;
  });
}

function groupColorOf(tileId: number): string | undefined {
  const tile = getTile(tileId);
  return tile.type === "street" ? GROUPS[tile.group].color : undefined;
}

interface SideDraft {
  cash: number;
  properties: number[];
  jailCards: number;
}

const EMPTY_SIDE: SideDraft = { cash: 0, properties: [], jailCards: 0 };

function sideIsEmpty(s: SideDraft | TradeSide): boolean {
  return s.cash === 0 && s.properties.length === 0 && s.jailCards === 0;
}

/**
 * Geschätzter Marktwert einer Handelsseite: Cash + Properties (beliehen = halber
 * Wert). Spiegelt die `netWorth`-Bewertung der Engine; Joker bleiben (wie dort)
 * unbepreist. Handelbare Straßen sind unbebaut, daher keine Gebäude.
 */
function sideValue(state: GameState, side: SideDraft | TradeSide): number {
  let total = side.cash;
  for (const id of side.properties) {
    const tile = getTile(id);
    if (!isOwnable(tile)) continue;
    total += state.properties[id]?.mortgaged ? mortgageValue(tile.price) : tile.price;
  }
  return total;
}

/* ------------------------------------------------------------------ */
/* Kleine Bausteine                                                    */
/* ------------------------------------------------------------------ */

function PropertyChip({
  tileId,
  state,
  selected,
  onToggle,
}: {
  tileId: number;
  state: GameState;
  selected?: boolean;
  onToggle?: () => void;
}) {
  const tile = getTile(tileId);
  const color = groupColorOf(tileId);
  const mortgaged = state.properties[tileId]?.mortgaged;
  const body = (
    <>
      {color && (
        <span
          className="inline-block h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: color }}
        />
      )}
      <span className="truncate">
        {tile.icon} {tile.name}
      </span>
      {mortgaged && <span title="Beliehen — Hypothek läuft mit">🏦</span>}
    </>
  );
  if (!onToggle) {
    return (
      <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-night-600 bg-night-800/70 px-2 py-0.5 text-[11px] text-ice/90">
        {body}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition ${
        selected
          ? "neon-edge bg-night-700 font-semibold text-white"
          : "border-night-600 bg-night-800/70 text-ice/80 hover:border-bull/40"
      }`}
    >
      {body}
    </button>
  );
}

/** Kompakter „Net Worth"-Badge für eine Handelsseite. */
function ValueTag({ value }: { value: number }) {
  return (
    <span
      className="money shrink-0 rounded-full border border-night-600 bg-night-900/70 px-2 py-0.5 text-[10px] font-semibold text-ice/75"
      title="Geschätzter Wert dieser Seite (Cash + Properties, beliehen zum halben Wert)"
    >
      ≈ {formatMoney(value)}
    </span>
  );
}

function SideSummary({ state, side }: { state: GameState; side: TradeSide }) {
  if (sideIsEmpty(side)) {
    return <span className="text-[11px] italic text-ice/50">Nichts. Frech.</span>;
  }
  return (
    <span className="flex flex-wrap items-center gap-1">
      {side.cash > 0 && (
        <span className="money rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 text-[11px] font-semibold text-gold">
          {formatMoney(side.cash)}
        </span>
      )}
      {side.properties.map((id) => (
        <PropertyChip key={id} tileId={id} state={state} />
      ))}
      {side.jailCards > 0 && (
        <span className="rounded-full border border-night-600 bg-night-800/70 px-2 py-0.5 text-[11px] text-ice/90">
          ⚖️ {side.jailCards}× Joker
        </span>
      )}
    </span>
  );
}

function Stepper({
  value,
  max,
  onChange,
}: {
  value: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        className="h-6 w-6 rounded-md border border-night-600 bg-night-700 text-xs font-bold text-ice transition hover:text-white disabled:opacity-30"
        disabled={value <= 0}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <span className="money w-5 text-center text-sm">{value}</span>
      <button
        type="button"
        className="h-6 w-6 rounded-md border border-night-600 bg-night-700 text-xs font-bold text-ice transition hover:text-white disabled:opacity-30"
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </span>
  );
}

function SideEditor({
  title,
  state,
  owner,
  draft,
  onChange,
}: {
  title: string;
  state: GameState;
  owner: PlayerState;
  draft: SideDraft;
  onChange: (d: SideDraft) => void;
}) {
  const tiles = tradeableTiles(state, owner.id);
  const toggle = (id: number) =>
    onChange({
      ...draft,
      properties: draft.properties.includes(id)
        ? draft.properties.filter((p) => p !== id)
        : [...draft.properties, id],
    });

  return (
    <div className="flex-1 rounded-xl border border-night-600/60 bg-night-800/50 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="display text-xs font-bold uppercase tracking-wide text-ice/80">
          {title}
        </p>
        <ValueTag value={sideValue(state, draft)} />
      </div>

      <label className="mt-2 block text-[11px] text-ice/60">
        Cash (max. <span className="money">{formatMoney(owner.cash)}</span>)
      </label>
      <input
        type="number"
        min={0}
        max={owner.cash}
        step={10}
        value={draft.cash}
        onChange={(e) => {
          const raw = Math.floor(e.target.valueAsNumber);
          onChange({
            ...draft,
            cash: Number.isFinite(raw) ? Math.max(0, raw) : 0,
          });
        }}
        className={`money mt-1 w-full rounded-lg border bg-night-900 px-2 py-1.5 text-sm text-gold outline-none focus:border-bull/50 ${
          draft.cash > owner.cash ? "border-bear/70" : "border-night-600"
        }`}
      />

      <p className="mt-2.5 text-[11px] text-ice/60">
        Properties (nur unbebaut handelbar)
      </p>
      <div className="mt-1 flex max-h-28 flex-wrap gap-1 overflow-y-auto">
        {tiles.length === 0 && (
          <span className="text-[11px] italic text-ice/40">Nichts Handelbares.</span>
        )}
        {tiles.map((t) => (
          <PropertyChip
            key={t.id}
            tileId={t.id}
            state={state}
            selected={draft.properties.includes(t.id)}
            onToggle={() => toggle(t.id)}
          />
        ))}
      </div>

      <div className="mt-2.5 flex items-center justify-between">
        <span className="text-[11px] text-ice/60">
          ⚖️ Strafverteidiger-Joker ({owner.getOutOfJailCards} verfügbar)
        </span>
        <Stepper
          value={draft.jailCards}
          max={owner.getOutOfJailCards}
          onChange={(v) => onChange({ ...draft, jailCards: v })}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* TradeDialog                                                         */
/* ------------------------------------------------------------------ */

type Tab = "neu" | "eingehend" | "ausgehend";

export function TradeDialog({ state, meId, send, open, onClose }: TradeDialogProps) {
  const [tab, setTab] = useState<Tab>("neu");
  const [partnerId, setPartnerId] = useState("");
  const [give, setGive] = useState<SideDraft>(EMPTY_SIDE);
  const [get, setGet] = useState<SideDraft>(EMPTY_SIDE);

  const me = state.players.find((p) => p.id === meId);
  const partners = state.players.filter((p) => p.id !== meId && !p.bankrupt);
  const partner = partners.find((p) => p.id === partnerId);
  const incoming = state.trades.filter((t) => t.toId === meId);
  const outgoing = state.trades.filter((t) => t.fromId === meId);

  // Escape schließt.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Partnerwechsel: dessen Seite zurücksetzen.
  useEffect(() => {
    setGet(EMPTY_SIDE);
  }, [partnerId]);

  /* Validierung — spiegelt die Engine-Regeln. */
  const problems = useMemo(() => {
    const list: string[] = [];
    if (!me) return ["Du bist nicht im Spiel."];
    if (me.bankrupt) list.push("Insolvente handeln nicht mehr — Compliance.");
    if (!partner) list.push("Wähle einen Handelspartner.");
    if (give.cash > me.cash) list.push("So viel Cash hast du nicht.");
    if (partner && get.cash > partner.cash)
      list.push(`${partner.name} hat nicht so viel Cash.`);
    if (give.jailCards > me.getOutOfJailCards)
      list.push("So viele Joker hast du nicht.");
    if (partner && get.jailCards > partner.getOutOfJailCards)
      list.push(`${partner.name} hat nicht so viele Joker.`);
    if (sideIsEmpty(give) && sideIsEmpty(get))
      list.push("Ein Deal ohne Inhalt ist nur ein Meeting.");
    if (outgoing.length >= MAX_OPEN_TRADES)
      list.push(`Max. ${MAX_OPEN_TRADES} offene Angebote — räum erst auf.`);
    // Sicherheitsnetz: Auswahl könnte durch Spielverlauf ungültig geworden sein.
    const stillMine = new Set(tradeableTiles(state, meId).map((t) => t.id));
    if (give.properties.some((id) => !stillMine.has(id)))
      list.push("Eine deiner Properties ist nicht mehr handelbar.");
    if (partner) {
      const stillTheirs = new Set(tradeableTiles(state, partner.id).map((t) => t.id));
      if (get.properties.some((id) => !stillTheirs.has(id)))
        list.push(`Eine Property von ${partner.name} ist nicht mehr handelbar.`);
    }
    return list;
  }, [me, partner, give, get, outgoing.length, state, meId]);

  const canSend = problems.length === 0;

  const sendOffer = () => {
    if (!canSend || !partner) return;
    send({
      type: "trade-propose",
      offer: {
        fromId: meId,
        toId: partner.id,
        offer: { cash: give.cash, properties: give.properties, jailCards: give.jailCards },
        request: { cash: get.cash, properties: get.properties, jailCards: get.jailCards },
      },
    });
    setGive(EMPTY_SIDE);
    setGet(EMPTY_SIDE);
    setTab("ausgehend");
  };

  const playerName = (id: string) => {
    const p = state.players.find((x) => x.id === id);
    return p ? `${getToken(p.token).emoji} ${p.name}` : "???";
  };

  const renderOfferCard = (trade: TradeOffer, kind: "in" | "out") => {
    const from = state.players.find((p) => p.id === trade.fromId);
    const cannotAccept =
      kind === "in" &&
      me !== undefined &&
      (trade.request.cash > me.cash ||
        (from !== undefined && trade.offer.cash > from.cash));
    return (
      <li
        key={trade.id}
        className="rounded-xl border border-night-600/60 bg-night-800/60 p-3"
      >
        <p className="text-xs font-semibold text-white">
          {kind === "in"
            ? `${playerName(trade.fromId)} schlägt dir einen Deal vor:`
            : `Dein Angebot an ${playerName(trade.toId)}:`}
        </p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <div>
            <p className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wide text-bull/80">
              <span>{kind === "in" ? "Du bekommst" : "Du gibst"}</span>
              <ValueTag value={sideValue(state, trade.offer)} />
            </p>
            <div className="mt-1">
              <SideSummary state={state} side={trade.offer} />
            </div>
          </div>
          <div>
            <p className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wide text-bear/80">
              <span>{kind === "in" ? "Du gibst" : "Du willst"}</span>
              <ValueTag value={sideValue(state, trade.request)} />
            </p>
            <div className="mt-1">
              <SideSummary state={state} side={trade.request} />
            </div>
          </div>
        </div>
        <div className="mt-2.5 flex gap-2">
          {kind === "in" ? (
            <>
              <button
                className="rounded-lg bg-bull px-3 py-1.5 text-xs font-bold text-night-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                disabled={cannotAccept}
                title={cannotAccept ? "Cash reicht auf einer Seite nicht." : undefined}
                onClick={() =>
                  send({ type: "trade-respond", tradeId: trade.id, accept: true })
                }
              >
                ✅ Deal!
              </button>
              <button
                className="rounded-lg border border-night-600 px-3 py-1.5 text-xs font-semibold text-ice transition hover:border-bear/50 hover:text-bear"
                onClick={() =>
                  send({ type: "trade-respond", tradeId: trade.id, accept: false })
                }
              >
                ❌ Ablehnen
              </button>
            </>
          ) : (
            <button
              className="rounded-lg border border-night-600 px-3 py-1.5 text-xs font-semibold text-ice transition hover:border-bear/50 hover:text-bear"
              onClick={() => send({ type: "trade-cancel", tradeId: trade.id })}
            >
              🗑️ Zurückziehen
            </button>
          )}
        </div>
      </li>
    );
  };

  const TABS: { id: Tab; label: string; count?: number }[] = [
    { id: "neu", label: "✍️ Neu" },
    { id: "eingehend", label: "📥 Eingehend", count: incoming.length },
    { id: "ausgehend", label: "📤 Ausgehend", count: outgoing.length },
  ];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="trade-overlay"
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
            className="glass flex max-h-[88vh] w-[min(94vw,40rem)] flex-col p-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="display text-base font-bold text-white">
                🤝 Deal Desk
              </h2>
              <button
                className="rounded-lg border border-night-600 px-2 py-1 text-xs text-ice transition hover:text-white"
                onClick={onClose}
              >
                ✕ Schließen
              </button>
            </div>

            {/* Tabs */}
            <div className="mt-3 flex gap-1.5">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`relative rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    tab === t.id
                      ? "bg-bull text-night-950"
                      : "border border-night-600 bg-night-800/60 text-ice hover:text-white"
                  }`}
                >
                  {t.label}
                  {t.count !== undefined && t.count > 0 && (
                    <span
                      className={`ml-1.5 rounded-full px-1.5 text-[10px] font-bold ${
                        tab === t.id ? "bg-night-950/20" : "bg-gold text-night-950"
                      }`}
                    >
                      {t.count}
                    </span>
                  )}
                </button>
              ))}
            </div>

            <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
              {tab === "neu" && me && (
                <div className="flex flex-col gap-3">
                  <label className="text-xs text-ice/70">
                    Handelspartner
                    <select
                      value={partnerId}
                      onChange={(e) => setPartnerId(e.target.value)}
                      className="mt-1 block w-full rounded-lg border border-night-600 bg-night-900 px-2 py-1.5 text-sm text-white outline-none focus:border-bull/50"
                    >
                      <option value="">— Counterparty wählen —</option>
                      {partners.map((p) => (
                        <option key={p.id} value={p.id}>
                          {getToken(p.token).emoji} {p.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  {partner ? (
                    <div className="flex flex-col gap-3 sm:flex-row">
                      <SideEditor
                        title="Du gibst"
                        state={state}
                        owner={me}
                        draft={give}
                        onChange={setGive}
                      />
                      <SideEditor
                        title={`${partner.name} gibt`}
                        state={state}
                        owner={partner}
                        draft={get}
                        onChange={setGet}
                      />
                    </div>
                  ) : (
                    <p className="rounded-xl border border-dashed border-night-600 p-4 text-center text-xs text-ice/50">
                      Erst die Counterparty, dann das Termsheet.
                    </p>
                  )}

                  {partner &&
                    (() => {
                      const delta = sideValue(state, get) - sideValue(state, give);
                      const fair = delta === 0;
                      return (
                        <div className="flex items-center justify-center gap-1.5 text-[11px]">
                          <span className="text-ice/60">Bilanz für dich:</span>
                          <span
                            className={`money font-semibold ${
                              fair ? "text-ice/70" : delta > 0 ? "text-bull" : "text-bear"
                            }`}
                          >
                            {fair ? "±" : delta > 0 ? "+" : "−"}
                            {formatMoney(Math.abs(delta))}
                          </span>
                        </div>
                      );
                    })()}

                  {partner && problems.length > 0 && (
                    <ul className="text-[11px] text-bear">
                      {problems.map((p) => (
                        <li key={p}>• {p}</li>
                      ))}
                    </ul>
                  )}

                  <button
                    className="rounded-xl bg-bull py-2.5 text-sm font-bold text-night-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                    disabled={!canSend}
                    onClick={sendOffer}
                  >
                    📨 Angebot senden
                  </button>
                </div>
              )}

              {tab === "eingehend" && (
                <ul className="flex flex-col gap-2">
                  {incoming.length === 0 && (
                    <p className="rounded-xl border border-dashed border-night-600 p-4 text-center text-xs text-ice/50">
                      Inbox Zero. Niemand will was von dir — noch.
                    </p>
                  )}
                  {incoming.map((t) => renderOfferCard(t, "in"))}
                </ul>
              )}

              {tab === "ausgehend" && (
                <ul className="flex flex-col gap-2">
                  {outgoing.length === 0 && (
                    <p className="rounded-xl border border-dashed border-night-600 p-4 text-center text-xs text-ice/50">
                      Keine offenen Angebote. Zeit für Outbound, Hustler.
                    </p>
                  )}
                  {outgoing.map((t) => renderOfferCard(t, "out"))}
                </ul>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default TradeDialog;
