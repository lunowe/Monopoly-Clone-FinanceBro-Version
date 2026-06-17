"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { TOKENS, getToken } from "@/lib/tokens";
import {
  MIN_PLAYERS,
  MAX_PLAYERS,
  DEFAULT_HOUSE_RULES,
  START_CASH,
  MIN_START_CASH,
  MAX_START_CASH,
  START_CASH_STEP,
  BOT_LEVELS,
  clampStartCash,
  type TokenId,
} from "@/lib/types";
import { isValidRoomCode, formatMoney } from "@/lib/format";
import { useGame } from "@/lib/useGame";
import { Board } from "@/components/board/Board";
import { PlayerPanel } from "@/components/hud/PlayerPanel";
import { ActionBar } from "@/components/hud/ActionBar";
import { EventLog } from "@/components/hud/EventLog";
import { MoneyFX } from "@/components/hud/MoneyFX";
import { AuctionPanel } from "@/components/dialogs/AuctionPanel";
import { TradeDialog } from "@/components/dialogs/TradeDialog";
import { PropertyManager } from "@/components/dialogs/PropertyManager";
import { CardModal } from "@/components/dialogs/CardModal";
import { GameOver } from "@/components/dialogs/GameOver";

const inputClass =
  "w-full rounded-xl border border-night-600 bg-night-900/80 px-4 py-3 text-sm text-white placeholder:text-ice/50 outline-none transition focus:border-bull/60 focus:ring-2 focus:ring-bull/20";

/** Schnellwahl fürs Startkapital — alle Werte ∈ [MIN_START_CASH, MAX_START_CASH]. */
const CASH_PRESETS = [
  { value: 800, label: "Bootstrap" },
  { value: START_CASH, label: "Standard" },
  { value: 2500, label: "Series A" },
  { value: 4000, label: "Trust Fund" },
] as const;

/* ------------------------------------------------------------------ */
/* Kleinkram                                                           */
/* ------------------------------------------------------------------ */

function Spinner({ label }: { label: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4">
      <div className="h-10 w-10 animate-spin rounded-full border-2 border-night-600 border-t-bull" />
      <p className="money text-sm text-ice">{label}</p>
    </div>
  );
}

function ErrorScreen({ title, message }: { title: string; message: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 p-6 text-center">
      <span className="text-5xl">📉</span>
      <h1 className="display text-3xl font-bold text-white">{title}</h1>
      <p className="max-w-md text-sm text-ice">{message}</p>
      <Link
        href="/"
        className="rounded-xl bg-bull px-6 py-3 text-sm font-bold text-night-950 transition hover:brightness-110"
      >
        Zurück zur Startseite
      </Link>
    </div>
  );
}

function TokenPicker({
  value,
  onChange,
  taken,
}: {
  value: TokenId | null;
  onChange: (token: TokenId) => void;
  taken: Set<TokenId>;
}) {
  const selectedToken = value ? getToken(value) : null;
  return (
    <div>
      <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Spielfigur wählen">
        {TOKENS.map((t) => {
          const selected = value === t.id;
          const isTaken = taken.has(t.id);
          if (isTaken) {
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={false}
                disabled
                title={`${t.label} — schon vergeben, Bro.`}
                className="flex cursor-not-allowed flex-col items-center gap-1 rounded-xl border border-night-600 bg-night-900/40 px-1 py-2 opacity-35"
              >
                <span className="text-2xl leading-none">{t.emoji}</span>
                <span className="w-full truncate px-0.5 text-center text-[10px] leading-tight">
                  {t.label}
                </span>
              </button>
            );
          }
          return (
            <motion.button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={selected}
              title={`${t.label} — ${t.flavor}`}
              onClick={() => onChange(t.id)}
              whileHover={{ y: -3, scale: 1.05 }}
              whileTap={{ scale: 0.92 }}
              transition={{ type: "spring", stiffness: 500, damping: 22 }}
              className={`flex flex-col items-center gap-1 rounded-xl px-1 py-2 ${
                selected
                  ? "neon-edge bg-night-700 text-white"
                  : "border border-night-600 bg-night-800/60 text-ice hover:border-bull/40 hover:bg-night-700/60"
              }`}
            >
              <span
                className={`text-2xl leading-none ${selected ? "drop-shadow-[0_0_8px_rgba(0,255,163,0.6)]" : ""}`}
              >
                {t.emoji}
              </span>
              <span className="w-full truncate px-0.5 text-center text-[10px] leading-tight">
                {t.label}
              </span>
            </motion.button>
          );
        })}
      </div>
      <p className="mt-2 min-h-7 text-center text-[11px] italic leading-snug text-ice/60">
        {selectedToken
          ? `${selectedToken.emoji} ${selectedToken.flavor}`
          : "Wähle weise — die Figur ist dein Personal Brand."}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function GameRoomPage() {
  const params = useParams<{ roomId: string }>();
  const rawRoomId = Array.isArray(params?.roomId) ? params.roomId[0] : params?.roomId;
  const roomId = (rawRoomId ?? "").toUpperCase();
  const router = useRouter();

  // roomId aus der URL durchreichen — nur so greift der Auto-Rejoin
  // aus localStorage nach Reload/Navigation (sonst Dead-End im Join-Form).
  const client = useGame(roomId);
  const {
    connected,
    playerId,
    snapshot,
    lastError,
    joinRoom,
    startGame,
    send,
    leave,
    addBot,
    removeBot,
  } = client;

  // Join-Form
  const [joinName, setJoinName] = useState("");
  const [joinToken, setJoinToken] = useState<TokenId | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  // Lobby
  const [copied, setCopied] = useState(false);
  // Hausregel: freie Kaufentscheidung (kaufen / ablehnen / Auktion). Default an.
  const [mayDecline, setMayDecline] = useState(true);
  // Hausregel: "Sylt-Urlaub" (Frei Parken mit Jackpot). Default aus (Monopoly-Standard).
  const [freeParkingJackpot, setFreeParkingJackpot] = useState(false);
  // Startkapital pro Spieler (vom Host gewählt). Default = Standard-Pre-Seed.
  const [startCash, setStartCash] = useState(START_CASH);

  // Dialoge (von ActionBar geöffnet)
  const [tradeOpen, setTradeOpen] = useState(false);
  const [portfolioOpen, setPortfolioOpen] = useState(false);

  // Freiwilliger Ausstieg → kein "Runde geschlossen"-Screen flashen
  const [leaving, setLeaving] = useState(false);

  // Kurze Schonfrist, damit der Auto-Rejoin aus localStorage greifen kann,
  // bevor wir das Join-Formular zeigen.
  const [graceOver, setGraceOver] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setGraceOver(true), 1200);
    return () => clearTimeout(t);
  }, []);

  const me = useMemo(() => {
    if (!snapshot || !playerId) return null;
    if (snapshot.game) return snapshot.game.players.find((p) => p.id === playerId) ?? null;
    return snapshot.lobby.find((p) => p.id === playerId) ?? null;
  }, [snapshot, playerId]);

  const inRoom = me !== null && snapshot?.roomId.toUpperCase() === roomId;

  // room:closed / Rauswurf: wir waren drin, jetzt nicht mehr.
  const wasInRoom = useRef(false);
  useEffect(() => {
    if (inRoom) wasInRoom.current = true;
  }, [inRoom]);
  const roomLost = wasInRoom.current && !inRoom;

  const takenTokens = useMemo(() => {
    const set = new Set<TokenId>();
    if (snapshot && snapshot.roomId.toUpperCase() === roomId) {
      for (const p of snapshot.lobby) set.add(p.token);
      for (const p of snapshot.game?.players ?? []) set.add(p.token);
    }
    return set;
  }, [snapshot, roomId]);

  async function handleJoin(e: FormEvent) {
    e.preventDefault();
    const name = joinName.trim();
    if (!name) return setJoinError("Ohne Namen kein Eintrag im Cap Table.");
    if (!joinToken) return setJoinError("Wähl deine Spielfigur — Personal Branding zählt.");
    setJoinError(null);
    setJoining(true);
    try {
      await joinRoom(roomId, name, joinToken);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : "Join fehlgeschlagen. Netzwerk oder Karma.");
    } finally {
      setJoining(false);
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(roomId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      /* Clipboard nicht verfügbar (http/LAN) — Code steht ja XXL da. */
    }
  }

  function handleLeave() {
    if (window.confirm("Wirklich aussteigen? Dein Cap Table wird dich vermissen.")) {
      setLeaving(true);
      leave();
      router.push("/");
    }
  }

  /* ----------------------------- Render ----------------------------- */

  if (leaving) {
    return <Spinner label="Auscashen …" />;
  }

  if (!isValidRoomCode(roomId)) {
    return (
      <ErrorScreen
        title="Kein valider Raumcode"
        message={`"${roomId}" ist kein Ticker-Symbol, das ist ein Tippfehler. Raumcodes sehen aus wie DAX4.`}
      />
    );
  }

  if (roomLost) {
    return (
      <ErrorScreen
        title="Runde geschlossen"
        message={
          lastError ??
          "Diese Runde wurde liquidiert — Host weg, Server durchgewischt oder einfach Marktbereinigung. Mach eine neue auf."
        }
      />
    );
  }

  // (a) Verbinden / Auto-Rejoin abwarten
  if (!connected || (!snapshot && !graceOver)) {
    return <Spinner label="Verbinde mit dem Terminal …" />;
  }

  // (b) Nicht in der Runde → Join-Formular
  if (!inRoom) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-8 p-6">
        <h1
          className="display gradient-text text-4xl font-bold"
          style={{ filter: "drop-shadow(0 0 18px rgb(0 255 163 / 0.35))" }}
        >
          HUSTLEPOLY
        </h1>
        <form onSubmit={handleJoin} className="glass neon-edge flex w-full max-w-md flex-col gap-4 p-6">
          <div className="text-center">
            <p className="text-xs tracking-widest text-ice uppercase">Runde</p>
            <p className="money text-4xl font-bold tracking-[0.3em] text-gold">{roomId}</p>
          </div>
          <input
            className={inputClass}
            value={joinName}
            onChange={(e) => setJoinName(e.target.value)}
            maxLength={20}
            placeholder="Dein Name"
            aria-label="Dein Name"
          />
          <TokenPicker value={joinToken} onChange={setJoinToken} taken={takenTokens} />
          {(joinError ?? lastError) && (
            <p className="text-xs font-medium text-bear">{joinError ?? lastError}</p>
          )}
          <button
            type="submit"
            disabled={joining}
            className="w-full rounded-xl bg-bull px-4 py-3 text-sm font-bold text-night-950 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {joining ? "Joine …" : "Runde joinen 🤝"}
          </button>
          <Link href="/" className="text-center text-xs text-ice/70 transition hover:text-ice">
            ← Zurück zur Startseite
          </Link>
        </form>
      </div>
    );
  }

  // ab hier: inRoom, snapshot existiert
  const snap = snapshot!;

  // (c) Lobby
  if (snap.game === null) {
    const isHost = playerId === snap.hostId;
    const host = snap.lobby.find((p) => p.id === snap.hostId);
    const canStart = snap.lobby.length >= MIN_PLAYERS;

    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-8 p-6">
        <h1
          className="display gradient-text text-4xl font-bold"
          style={{ filter: "drop-shadow(0 0 18px rgb(0 255 163 / 0.35))" }}
        >
          HUSTLEPOLY
        </h1>

        {/* Raumcode XXL */}
        <div className="glass gold-edge px-10 py-7 text-center">
          <p className="text-xs tracking-widest text-ice uppercase">Raumcode</p>
          <button
            type="button"
            onClick={copyCode}
            title="Klicken zum Kopieren"
            className="money mt-1 text-6xl font-bold tracking-[0.3em] text-gold transition hover:brightness-110 md:text-8xl"
          >
            {snap.roomId}
          </button>
          <p className="mt-2 text-xs text-ice">
            {copied ? "Kopiert! Ab in den Gruppenchat. 📲" : "Schick den Code deinen Bros — klicken zum Kopieren"}
          </p>
        </div>

        {/* Cap Table */}
        <div className="glass flex w-full max-w-md flex-col gap-4 p-6">
          <h2 className="display text-lg font-bold text-white">
            Cap Table{" "}
            <span className="money text-sm font-normal text-ice">
              ({snap.lobby.length}/{MAX_PLAYERS})
            </span>
          </h2>
          <ul className="flex flex-col gap-2">
            {snap.lobby.map((p) => {
              const botMeta = p.isBot
                ? BOT_LEVELS.find((b) => b.id === p.botLevel)
                : null;
              return (
              <li
                key={p.id}
                className="flex items-center gap-3 rounded-xl border border-night-600 bg-night-800/60 px-4 py-2.5"
              >
                <span className="text-2xl" title={getToken(p.token).flavor}>
                  {getToken(p.token).emoji}
                </span>
                <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-sm font-medium text-white">
                  <span className="truncate">{p.name}</span>
                  {p.id === snap.hostId && (
                    <span title="Host — Founding Partner">👑</span>
                  )}
                  {p.id === playerId && (
                    <span className="rounded-md bg-bull/15 px-1.5 py-0.5 text-[10px] font-bold text-bull">
                      DU
                    </span>
                  )}
                  {botMeta && (
                    <span
                      title={botMeta.blurb}
                      className="shrink-0 rounded-md border border-night-600 bg-night-700/70 px-1.5 py-0.5 text-[10px] font-bold text-ice"
                    >
                      🤖 {botMeta.label}
                    </span>
                  )}
                </span>
                {p.isBot && isHost ? (
                  <button
                    type="button"
                    onClick={() => removeBot(p.id)}
                    title="Bot entfernen"
                    aria-label={`${p.name} entfernen`}
                    className="grid h-6 w-6 shrink-0 place-items-center rounded-md border border-night-600 text-xs text-ice/70 transition hover:border-bear/60 hover:text-bear"
                  >
                    ✕
                  </button>
                ) : (
                  <span
                    title={p.connected ? "Online" : "Offline"}
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      p.connected ? "animate-pulse-bull bg-bull" : "bg-night-600"
                    }`}
                  />
                )}
              </li>
              );
            })}
            {/* Freie Plätze: charmant leer statt einfach weg */}
            {Array.from({ length: MAX_PLAYERS - snap.lobby.length }, (_, i) => (
              <li
                key={`frei-${i}`}
                className="flex items-center gap-3 rounded-xl border border-dashed border-night-600/50 bg-night-900/30 px-4 py-2.5"
              >
                <span className="text-2xl opacity-30" aria-hidden>
                  {["🪑", "📠", "🖇️", "🗄️", "☕"][i % 5]}
                </span>
                <span className="text-xs italic text-ice/40">
                  {
                    [
                      "Noch frei — Code in den Gruppenchat!",
                      "Hier könnte dein Co-Founder sitzen.",
                      "Reserviert für FOMO-Nachzügler.",
                      "Platz für einen mit Liquidität.",
                      "Frei. Wie der Markt. Angeblich.",
                    ][i % 5]
                  }
                </span>
              </li>
            ))}
          </ul>

          {/* Bots — der Host füllt die Runde mit KI-Mitspielern (Anzahl frei) */}
          {isHost && (
            <div className="rounded-xl border border-night-600 bg-night-800/40 p-3">
              <p className="text-xs font-bold tracking-widest text-ice uppercase">
                Bots
              </p>
              <p className="mt-0.5 mb-2.5 text-xs font-normal text-ice/70">
                Füll die Runde mit KI-Mitspielern — Anzahl und Stärke ganz wie du
                willst.
              </p>
              <div className="flex flex-col gap-1.5">
                {BOT_LEVELS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => addBot(b.id)}
                    disabled={snap.lobby.length >= MAX_PLAYERS}
                    className="flex items-center gap-2.5 rounded-lg border border-night-600 bg-night-900/40 px-3 py-2 text-left transition hover:border-bull/50 hover:bg-night-700/50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span className="text-lg leading-none">{b.emoji}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-white">
                        + {b.label}
                      </span>
                      <span className="block text-[11px] leading-snug text-ice/60">
                        {b.blurb}
                      </span>
                    </span>
                    <span className="text-lg font-bold text-bull">＋</span>
                  </button>
                ))}
              </div>
              {snap.lobby.length >= MAX_PLAYERS && (
                <p className="mt-2 text-[11px] text-ice/50">
                  Cap Table voll — erst jemanden rauswerfen.
                </p>
              )}
            </div>
          )}

          {/* Startkapital + Hausregeln — nur der Host konfiguriert */}
          {isHost ? (
            <>
            <div className="rounded-xl border border-night-600 bg-night-800/40 p-3">
              <div className="flex items-baseline justify-between">
                <p className="text-xs font-bold tracking-widest text-ice uppercase">
                  Startkapital
                </p>
                <span className="money text-lg font-bold text-gold">
                  {formatMoney(startCash)}
                </span>
              </div>
              <p className="mt-0.5 text-xs font-normal text-ice/70">
                Pre-Seed, das jeder Gründer beim Opening Bell bekommt.
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Startkapital senken"
                  onClick={() => setStartCash((c) => clampStartCash(c - START_CASH_STEP))}
                  disabled={startCash <= MIN_START_CASH}
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-night-600 bg-night-900/60 text-lg font-bold text-white transition hover:border-bull hover:text-bull disabled:cursor-not-allowed disabled:opacity-30"
                >
                  −
                </button>
                <input
                  type="range"
                  min={MIN_START_CASH}
                  max={MAX_START_CASH}
                  step={START_CASH_STEP}
                  value={startCash}
                  onChange={(e) => setStartCash(clampStartCash(Number(e.target.value)))}
                  className="h-1.5 flex-1 cursor-pointer accent-bull"
                  aria-label="Startkapital"
                />
                <button
                  type="button"
                  aria-label="Startkapital erhöhen"
                  onClick={() => setStartCash((c) => clampStartCash(c + START_CASH_STEP))}
                  disabled={startCash >= MAX_START_CASH}
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-night-600 bg-night-900/60 text-lg font-bold text-white transition hover:border-bull hover:text-bull disabled:cursor-not-allowed disabled:opacity-30"
                >
                  +
                </button>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {CASH_PRESETS.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => setStartCash(p.value)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      startCash === p.value
                        ? "border-bull bg-bull/15 text-bull"
                        : "border-night-600 bg-night-900/40 text-ice/80 hover:border-ice/40 hover:text-white"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="rounded-xl border border-night-600 bg-night-800/40 p-3">
              <p className="mb-2 text-xs font-bold tracking-widest text-ice uppercase">
                Hausregeln
              </p>
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={mayDecline}
                  onChange={(e) => setMayDecline(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-bull"
                />
                <span className="text-sm text-white">
                  Freie Kaufentscheidung
                  <span className="mt-0.5 block text-xs font-normal text-ice/70">
                    Wer auf eine freie Immobilie kommt, darf <strong>kaufen</strong>,{" "}
                    <strong>ablehnen</strong> oder <strong>versteigern</strong>. Aus: nur
                    kaufen oder Auktion — bei zu wenig Cash sofort Zwangsauktion.
                  </span>
                </span>
              </label>
              <label className="mt-3 flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={freeParkingJackpot}
                  onChange={(e) => setFreeParkingJackpot(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-bull"
                />
                <span className="text-sm text-white">
                  Sylt-Urlaub 🏖️
                  <span className="mt-0.5 block text-xs font-normal text-ice/70">
                    Steuern, Strafen & Kautionen fließen in einen <strong>Topf</strong> statt
                    zur Bank. Wer auf <strong>Sylt-Urlaub</strong> landet, kassiert alles. Aus:
                    Frei Parken ist neutral.
                  </span>
                </span>
              </label>
            </div>
            </>
          ) : (
            <p className="rounded-xl border border-night-600 bg-night-800/40 px-3 py-2 text-xs text-ice/70">
              Der Host legt Startkapital & Hausregeln fest (z. B. „Freie Kaufentscheidung").
            </p>
          )}

          {isHost ? (
            <button
              type="button"
              onClick={() => startGame({ ...DEFAULT_HOUSE_RULES, mayDecline, freeParkingJackpot, startCash })}
              disabled={!canStart}
              className="w-full animate-pulse-bull rounded-xl bg-bull px-4 py-3 text-sm font-bold text-night-950 transition hover:brightness-110 active:scale-[0.99] disabled:animate-none disabled:cursor-not-allowed disabled:opacity-40"
            >
              {canStart ? "IPO! Runde starten 🚀" : "Warte auf Mitgründer …"}
            </button>
          ) : (
            <p className="text-center text-sm text-ice">
              Warte, bis {host?.name ?? "der Host"} die Runde startet — wie beim Bonus: Geduld. ⏳
            </p>
          )}

          {lastError && <p className="text-center text-xs font-medium text-bear">{lastError}</p>}
        </div>

        <button type="button" onClick={handleLeave} className="text-xs text-ice/60 transition hover:text-bear">
          Runde verlassen
        </button>
      </div>
    );
  }

  // (d) Spiel läuft
  const game = snap.game;
  const meId = playerId ?? "";
  const viewProps = { state: game, meId, send };

  return (
    <div className="flex h-dvh flex-col gap-2 overflow-hidden p-3 lg:p-4">
      {/* Mini-Header */}
      <header className="flex shrink-0 items-center justify-between">
        <span
          className="display gradient-text text-lg font-bold tracking-tight"
          style={{ filter: "drop-shadow(0 0 10px rgb(0 255 163 / 0.4))" }}
        >
          HUSTLEPOLY
        </span>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={copyCode}
            title="Raumcode kopieren"
            className="money text-sm text-gold transition hover:brightness-110"
          >
            {copied ? "Kopiert ✓" : `#${snap.roomId}`}
          </button>
          <button
            type="button"
            onClick={handleLeave}
            className="rounded-lg border border-night-600 px-3 py-1.5 text-xs text-ice transition hover:border-bear/50 hover:text-bear"
          >
            Aussteigen
          </button>
        </div>
      </header>

      {/* Board + Sidebar */}
      <div className="flex min-h-0 flex-1 gap-3 lg:gap-4">
        <main className="flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden">
          <Board {...viewProps} />
        </main>
        <aside className="flex w-[380px] shrink-0 flex-col gap-3 overflow-y-auto pr-0.5">
          <PlayerPanel {...viewProps} />
          <ActionBar
            {...viewProps}
            onOpenTrade={() => setTradeOpen(true)}
            onOpenPortfolio={() => setPortfolioOpen(true)}
          />
          <EventLog state={game} />
        </aside>
      </div>

      {/* Overlays (selbst-gegated) */}
      <MoneyFX state={game} meId={meId} />
      <AuctionPanel {...viewProps} />
      <CardModal state={game} />
      <GameOver
        {...viewProps}
        onLeave={() => {
          setLeaving(true);
          leave();
          router.push("/");
        }}
      />
      <TradeDialog {...viewProps} open={tradeOpen} onClose={() => setTradeOpen(false)} />
      <PropertyManager {...viewProps} open={portfolioOpen} onClose={() => setPortfolioOpen(false)} />

      {/* Server-Rejections sichtbar machen (lastError auto-cleart nach ~4s) */}
      {lastError && (
        <div
          role="alert"
          className="fixed bottom-4 left-1/2 z-[70] -translate-x-1/2 rounded-xl border border-bear/60 bg-night-900/95 px-4 py-2.5 text-sm font-medium text-bear shadow-[0_0_24px_rgba(255,77,109,0.25)]"
        >
          🚫 {lastError}
        </div>
      )}
    </div>
  );
}
