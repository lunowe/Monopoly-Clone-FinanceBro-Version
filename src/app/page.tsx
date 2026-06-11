"use client";

import { type FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { TOKENS, getToken } from "@/lib/tokens";
import type { TokenId } from "@/lib/types";
import { isValidRoomCode } from "@/lib/format";
import { useGame } from "@/lib/useGame";

/* ------------------------------------------------------------------ */
/* Fake-Headline-Ticker                                                */
/* ------------------------------------------------------------------ */

const HEADLINES = [
  "DAX +0,2 % — Taschenrechner jubeln",
  "Lindner ohne Porsche gesichtet — Dementi folgt",
  "EZB senkt Leitzins — dein Tagesgeldkonto kündigt die Freundschaft",
  "Studie: 92 % aller Pitchdecks enthalten das Wort 'disruptiv', 0 % einen Gewinn",
  "Bitcoin über 100k — dein Friseur gibt jetzt Finanztipps",
  "Deutsche Bahn pünktlich — Aufsichtsrat vermutet Datenfehler",
  "Sylt erwägt Einreisesteuer für Deutschlandticket-Besitzer",
  "Finfluencer launcht ETF auf sich selbst — 'breit diversifiziert in mich'",
  "Start-up ohne Umsatz jetzt 2 Mrd. wert — Gründer: 'endlich fair bewertet'",
  "Frankfurt: Analyst bestellt Leitungswasser — HR schaltet Krisenstab ein",
  "Soli offiziell abgeschafft* (*Quelle: ein LinkedIn-Kommentar)",
  "Gorillas-Rider liefert Avocado in 7 Minuten — Bewertung verdreifacht",
  "Makler nennt 1-Zimmer-Keller 'Souterrain-Loft mit Charakter'",
  "Insider: Im DAX-Vorstand trägt nur noch einer Krawatte — 'aus Trotz'",
] as const;

function TickerTape() {
  return (
    <div className="fade-x sticky top-0 z-50 overflow-hidden border-b border-night-600 bg-night-900/90 backdrop-blur-md">
      <div className="flex w-max animate-ticker whitespace-nowrap py-2 hover:[animation-play-state:paused]">
        {[0, 1].map((copy) => (
          <span key={copy} aria-hidden={copy === 1} className="money text-xs text-ice">
            {HEADLINES.map((h, i) => (
              <span key={i} className="mx-5">
                <span className="font-bold text-bull">+++</span> {h}
              </span>
            ))}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Token-Picker                                                        */
/* ------------------------------------------------------------------ */

function TokenPicker({
  value,
  onChange,
  idPrefix,
}: {
  value: TokenId | null;
  onChange: (token: TokenId) => void;
  idPrefix: string;
}) {
  const selectedToken = value ? getToken(value) : null;
  return (
    <div>
      <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Spielfigur wählen">
        {TOKENS.map((t) => {
          const selected = value === t.id;
          return (
            <motion.button
              key={`${idPrefix}-${t.id}`}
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
/* Shared styles                                                       */
/* ------------------------------------------------------------------ */

const inputClass =
  "w-full rounded-xl border border-night-600 bg-night-900/80 px-4 py-3 text-sm text-white placeholder:text-ice/50 outline-none transition focus:border-bull/60 focus:ring-2 focus:ring-bull/20";

const primaryBtnClass =
  "btn-shine w-full rounded-xl bg-bull px-4 py-3 text-sm font-bold text-night-950 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40";

/* ------------------------------------------------------------------ */
/* Landing                                                             */
/* ------------------------------------------------------------------ */

export default function LandingPage() {
  const router = useRouter();
  const { createRoom, lastError, roomId: activeRoomId, snapshot } = useGame();

  const [createName, setCreateName] = useState("");
  const [createToken, setCreateToken] = useState<TokenId | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [joinCode, setJoinCode] = useState("");
  const [joinError, setJoinError] = useState<string | null>(null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const name = createName.trim();
    if (!name) return setCreateError("Erst der Name, dann der Term Sheet, CEO.");
    if (!createToken) return setCreateError("Wähl deine Spielfigur — Personal Branding zählt.");
    setCreateError(null);
    setCreating(true);
    try {
      const { roomId } = await createRoom(name, createToken);
      router.push(`/game/${roomId}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Da ist was schiefgelaufen. Wie 2008.");
      setCreating(false);
    }
  }

  function handleJoin(e: FormEvent) {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (!isValidRoomCode(code)) return setJoinError("Der Code sieht aus wie ein Tippfehler, nicht wie ein Ticker.");
    setJoinError(null);
    // Name + Figur wählst du auf der Raum-Seite — dort sieht der Picker die
    // Lobby und graut bereits vergebene Figuren aus.
    router.push(`/game/${code}`);
  }

  return (
    <div className="min-h-dvh">
      <TickerTape />

      <main className="mx-auto flex w-full max-w-5xl flex-col items-center px-4 pb-10">
        {/* Hero */}
        <header className="relative flex flex-col items-center pt-14 pb-10 text-center md:pt-20">
          {/* Glow-Backdrop hinter dem Wordmark */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-full"
            style={{
              background:
                "radial-gradient(38rem 16rem at 50% 28%, rgb(0 255 163 / 0.13), transparent 70%), radial-gradient(26rem 12rem at 68% 12%, rgb(255 210 77 / 0.07), transparent 70%), radial-gradient(30rem 14rem at 30% 50%, rgb(83 109 254 / 0.09), transparent 70%)",
            }}
          />
          <motion.h1
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 120, damping: 16 }}
            className="display gradient-text animate-float text-6xl font-bold tracking-tight md:text-8xl"
            style={{ filter: "drop-shadow(0 0 26px rgb(0 255 163 / 0.35))" }}
          >
            HUSTLEPOLY
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.12, type: "spring", stiffness: 140, damping: 18 }}
            className="display mt-4 text-2xl font-semibold text-white md:text-3xl"
          >
            Vom Praktikum zum Portfolio.
          </motion.p>
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.28, duration: 0.4 }}
            className="mt-3 max-w-xl text-sm text-ice md:text-base"
          >
            Das deutsche Finance-Bro-Monopoly. Würfeln, Mieten schnorren, Unicorn-HQs bauen —
            bis zum Exit oder zur Privatinsolvenz. Meistens Letzteres.
          </motion.p>
        </header>

        {/* Laufende Runde? */}
        {activeRoomId && snapshot && (
          <Link
            href={`/game/${activeRoomId}`}
            className="gold-edge glass mb-8 px-6 py-3 text-sm text-gold transition hover:brightness-110"
          >
            Du hängst noch in Runde <span className="money font-bold">{activeRoomId}</span> —
            zurück ins Terminal →
          </Link>
        )}

        {/* Create / Join */}
        <div className="grid w-full gap-6 md:grid-cols-2">
          {/* Runde aufmachen */}
          <form onSubmit={handleCreate} className="glass neon-edge flex flex-col gap-4 p-6">
            <div>
              <h2 className="display text-xl font-bold text-white">Runde aufmachen</h2>
              <p className="mt-1 text-xs text-ice">
                Du bist Founding Partner. Der Raumcode ist dein Ticker-Symbol.
              </p>
            </div>
            <input
              className={inputClass}
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              maxLength={20}
              placeholder="Dein Name (z. B. Kevin-Maximilian)"
              aria-label="Dein Name"
            />
            <TokenPicker value={createToken} onChange={setCreateToken} idPrefix="create" />
            {(createError ?? lastError) && (
              <p className="text-xs font-medium text-bear">{createError ?? lastError}</p>
            )}
            <button type="submit" className={primaryBtnClass} disabled={creating}>
              {creating ? "Wird gegründet …" : "Runde gründen 🚀"}
            </button>
          </form>

          {/* Runde joinen */}
          <form onSubmit={handleJoin} className="glass flex flex-col gap-4 p-6">
            <div>
              <h2 className="display text-xl font-bold text-white">Runde joinen</h2>
              <p className="mt-1 text-xs text-ice">
                Code aus dem Gruppenchat reinpasten — Name &amp; Figur claimst du im
                nächsten Schritt (vergebene Figuren sind dort ausgegraut).
              </p>
            </div>
            <input
              className={`${inputClass} money text-center text-xl font-bold uppercase tracking-[0.5em]`}
              value={joinCode}
              onChange={(e) =>
                setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4))
              }
              maxLength={4}
              placeholder="DAX4"
              aria-label="Raumcode"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
            />
            {joinError && <p className="text-xs font-medium text-bear">{joinError}</p>}
            <button
              type="submit"
              className="w-full rounded-xl border border-bull/40 bg-night-800 px-4 py-3 text-sm font-bold text-bull transition hover:bg-night-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Joinen 🤝
            </button>
          </form>
        </div>

        {/* So funktioniert's */}
        <section className="mt-16 w-full">
          <h2 className="display text-center text-2xl font-bold text-white">
            So funktioniert&rsquo;s
          </h2>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {[
              {
                icon: "🚀",
                step: "01",
                title: "Gründen",
                text: "Runde aufmachen, Code an die Bros schicken. Ab zwei Mitgründern seid ihr offiziell kein Hobby mehr.",
              },
              {
                icon: "🤲",
                step: "02",
                title: "Schnorren",
                text: "Straßen kaufen, Miete kassieren, Deals vorschlagen, die nur für dich gut sind. Nennt sich Networking.",
              },
              {
                icon: "🦄",
                step: "03",
                title: "Exit",
                text: "Seed-Offices zu UNICORN-HQs skalieren, bis alle anderen Insolvenz anmelden. Der Letzte mit Cash gewinnt.",
              },
            ].map((s) => (
              <div key={s.step} className="glass lift flex flex-col gap-2 p-5 hover:border-bull/25">
                <div className="flex items-center justify-between">
                  <span className="text-3xl">{s.icon}</span>
                  <span className="money text-xs text-bull/70">{s.step}</span>
                </div>
                <h3 className="display text-lg font-bold text-white">{s.title}</h3>
                <p className="text-xs leading-relaxed text-ice">{s.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Footer */}
        <footer className="mt-16 pb-4 text-center">
          <p className="text-xs text-ice/70">
            Keine Anlageberatung. Ehrlich gesagt nicht mal ein Finanzprodukt.
          </p>
          <p className="money mt-2 text-[10px] text-ice/40">
            HUSTLEPOLY — Satire. Alle Renditen frei erfunden, alle Klischees leider echt.
          </p>
        </footer>
      </main>
    </div>
  );
}
