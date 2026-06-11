"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { TOKENS, getToken } from "@/lib/tokens";
import { MIN_PLAYERS, MAX_PLAYERS, type TokenId } from "@/lib/types";
import { isValidRoomCode } from "@/lib/format";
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
  const { connected, playerId, snapshot, lastError, joinRoom, startGame, send, leave } = client;

  // Join-Form
  const [joinName, setJoinName] = useState("");
  const [joinToken, setJoinToken] = useState<TokenId | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  // Lobby
  const [copied, setCopied] = useState(false);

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
            {snap.lobby.map((p) => (
              <li
                key={p.id}
                className="flex items-center gap-3 rounded-xl border border-night-600 bg-night-800/60 px-4 py-2.5"
              >
                <span className="text-2xl" title={getToken(p.token).flavor}>
                  {getToken(p.token).emoji}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-white">
                  {p.name}
                  {p.id === snap.hostId && (
                    <span className="ml-1.5" title="Host — Founding Partner">
                      👑
                    </span>
                  )}
                  {p.id === playerId && (
                    <span className="ml-1.5 rounded-md bg-bull/15 px-1.5 py-0.5 text-[10px] font-bold text-bull">
                      DU
                    </span>
                  )}
                </span>
                <span
                  title={p.connected ? "Online" : "Offline"}
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    p.connected ? "animate-pulse-bull bg-bull" : "bg-night-600"
                  }`}
                />
              </li>
            ))}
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

          {isHost ? (
            <button
              type="button"
              onClick={() => startGame()}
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
