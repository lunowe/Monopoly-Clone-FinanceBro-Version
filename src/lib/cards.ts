import type { GameCard } from "./types";

/**
 * HUSTLE-KARTEN (= Ereignisfeld) — Bewegung, Risiko, Grind.
 * LINKEDIN-KARTEN (= Gemeinschaftsfeld) — Geld, Cringe, Personal Brand.
 * Werte in k€.
 */

export const HUSTLE_CARDS: GameCard[] = [
  {
    id: "h-merz-jet",
    deck: "hustle",
    icon: "🛩️",
    text: "Friedrich Merz nimmt dich im Privatjet mit. Rücke vor bis GEHALTSEINGANG und kassiere 200k.",
    effect: { kind: "move-to", tileId: 0, collectGo: true },
  },
  {
    id: "h-430-club",
    deck: "hustle",
    icon: "🧊",
    text: "4:30-Uhr-Club: kalt geduscht, Journaling, drei Espressi. Rücke vor zum EZB-Tower.",
    effect: { kind: "move-to", tileId: 39, collectGo: true },
  },
  {
    id: "h-dhdl-maschmeyer",
    deck: "hustle",
    icon: "🦁",
    text: "'Die Höhle der Löwen': Carsten Maschmeyer sagt 'Ich mache dir ein Angebot.' Kassiere 150k.",
    effect: { kind: "money", amount: 150 },
  },
  {
    id: "h-thelen-raus",
    deck: "hustle",
    icon: "🚪",
    text: "Frank Thelen: 'Ich bin raus.' Deine Bewertung halbiert sich. Zahle 100k.",
    effect: { kind: "money", amount: -100 },
  },
  {
    id: "h-db-zugende",
    deck: "hustle",
    icon: "🚉",
    text: "Deutsche Bahn: 'Dieser Zug endet hier.' Gehe 3 Felder zurück.",
    effect: { kind: "move-rel", offset: -3 },
  },
  {
    id: "h-cumex-leak",
    deck: "hustle",
    icon: "📂",
    text: "Deine Cum-Ex-Mails leaken. Gehe direkt in die U-HAFT. Ziehe keine 200k ein.",
    effect: { kind: "goto-jail" },
  },
  {
    id: "h-ledger-fund",
    deck: "hustle",
    icon: "🔑",
    text: "Im Umzugskarton: dein alter Ledger mit 0,4 BTC von 2017. Kassiere 100k.",
    effect: { kind: "money", amount: 100 },
  },
  {
    id: "h-bafin",
    deck: "hustle",
    icon: "🏛️",
    text: "BaFin-Sonderprüfung. Die Berater berechnen die Beratung der Beratung. Zahle 50k.",
    effect: { kind: "money", amount: -50 },
  },
  {
    id: "h-joker",
    deck: "hustle",
    icon: "⚖️",
    text: "STRAFVERTEIDIGER-JOKER: Deutschlands teuerster Anwalt holt dich aus der U-Haft. Behalten oder verhandeln.",
    effect: { kind: "jail-free" },
  },
  {
    id: "h-nearest-station",
    deck: "hustle",
    icon: "🚄",
    text: "All-in auf Infrastruktur! Rücke vor zum nächsten Bahnhof. Gehört er jemandem, zahle die doppelte Miete.",
    effect: { kind: "nearest", of: "station", rentMultiplier: 2 },
  },
  {
    id: "h-energiekrise",
    deck: "hustle",
    icon: "🔌",
    text: "Energiekrise! Rücke vor zum nächsten Versorger. Ist er vergeben, würfle und zahle das 10-Fache.",
    effect: { kind: "nearest", of: "utility", rentMultiplier: 10 },
  },
  {
    id: "h-sanierung",
    deck: "hustle",
    icon: "🏗️",
    text: "Sanierungsstau im Portfolio: Zahle 25k pro Office und 100k pro Unicorn-HQ.",
    effect: { kind: "repairs", perHouse: 25, perHotel: 100 },
  },
  {
    id: "h-top-voice",
    deck: "hustle",
    icon: "🎤",
    text: "Du wirst LinkedIn Top Voice. Jeder Mitspieler zahlt dir 50k Speaker-Fee.",
    effect: { kind: "money-from-each", amount: 50 },
  },
  {
    id: "h-porsche-lease",
    deck: "hustle",
    icon: "🏎️",
    text: "Porsche geleast — nur fürs LinkedIn-Foto. Christian Lindner liked. Die Leasingrate nicht. Zahle 150k.",
    effect: { kind: "money", amount: -150 },
  },
  {
    id: "h-cyberweek",
    deck: "hustle",
    icon: "🛍️",
    text: "Cyber Week! Rücke vor zu Zalando.",
    effect: { kind: "move-to", tileId: 16, collectGo: true },
  },
  {
    id: "h-notion-templates",
    deck: "hustle",
    icon: "📋",
    text: "Dein Side-Hustle skaliert: Notion-Templates für 9,99 €. Kassiere 50k.",
    effect: { kind: "money", amount: 50 },
  },
];

export const LINKEDIN_CARDS: GameCard[] = [
  {
    id: "l-bonus-saison",
    deck: "linkedin",
    icon: "💰",
    text: "Bonus-Saison im Banking. Dein MD ist 'happy mit dem Output'. Kassiere 100k.",
    effect: { kind: "money", amount: 100 },
  },
  {
    id: "l-kirchenaustritt",
    deck: "linkedin",
    icon: "⛪",
    text: "Kirchenaustritt ist durch. Steuererstattung: 20k. Amen.",
    effect: { kind: "money", amount: 20 },
  },
  {
    id: "l-viral-post",
    deck: "linkedin",
    icon: "🏃",
    text: "Dein Post '5 Learnings vom Joggen um 4:30 Uhr' geht viral. Personal Brand: +50k.",
    effect: { kind: "money", amount: 50 },
  },
  {
    id: "l-wework",
    deck: "linkedin",
    icon: "🏢",
    text: "WeWork-Jahresabo gekauft, zweimal hingegangen. Zahle 50k.",
    effect: { kind: "money", amount: -50 },
  },
  {
    id: "l-gez",
    deck: "linkedin",
    icon: "📺",
    text: "Vollstreckungsbescheid vom Beitragsservice. Die GEZ findet dich immer. Zahle 50k.",
    effect: { kind: "money", amount: -50 },
  },
  {
    id: "l-erbtante-sylt",
    deck: "linkedin",
    icon: "🌊",
    text: "Erbtante auf Sylt verstorben — friedlich, beim Golfen. Du erbst 100k.",
    effect: { kind: "money", amount: 100 },
  },
  {
    id: "l-tippspiel",
    deck: "linkedin",
    icon: "⚽",
    text: "Büro-Tippspiel gewonnen. Harry Kane sei Dank. Kassiere 10k.",
    effect: { kind: "money", amount: 10 },
  },
  {
    id: "l-wirecard-klage",
    deck: "linkedin",
    icon: "🧑‍⚖️",
    text: "Wirecard-Sammelklage: Nach sechs Jahren kommt deine Entschädigung. Kassiere 25k.",
    effect: { kind: "money", amount: 25 },
  },
  {
    id: "l-omr",
    deck: "linkedin",
    icon: "🎪",
    text: "OMR-Festival: Philipp Westermeyer erwähnt dein Startup auf der Bühne. Hype: +25k.",
    effect: { kind: "money", amount: 25 },
  },
  {
    id: "l-workation-bali",
    deck: "linkedin",
    icon: "🌴",
    text: "Die Krankenkasse prüft deine 'Workation auf Bali'. Nachzahlung: 100k.",
    effect: { kind: "money", amount: -100 },
  },
  {
    id: "l-geburtstag",
    deck: "linkedin",
    icon: "🎂",
    text: "Es ist dein Geburtstag! Jede Connection schickt dir 10k statt Glückwünsche.",
    effect: { kind: "money-from-each", amount: 10 },
  },
  {
    id: "l-gehaltseingang",
    deck: "linkedin",
    icon: "🏦",
    text: "Rücke vor bis GEHALTSEINGANG und kassiere 200k.",
    effect: { kind: "move-to", tileId: 0, collectGo: true },
  },
  {
    id: "l-signal-gruppe",
    deck: "linkedin",
    icon: "🚀",
    text: "Insiderhandel in der Signal-Gruppe 'Moon Bois 🚀'. Gehe direkt in die U-HAFT.",
    effect: { kind: "goto-jail" },
  },
  {
    id: "l-joker",
    deck: "linkedin",
    icon: "⚖️",
    text: "STRAFVERTEIDIGER-JOKER: Kanzlei aus Frankfurt, Stundensatz vierstellig. Du kommst frei.",
    effect: { kind: "jail-free" },
  },
  {
    id: "l-grundsteuer",
    deck: "linkedin",
    icon: "📐",
    text: "Grundsteuer-Neuberechnung: Zahle 40k pro Office und 115k pro Unicorn-HQ.",
    effect: { kind: "repairs", perHouse: 40, perHotel: 115 },
  },
  {
    id: "l-beratervertrag",
    deck: "linkedin",
    icon: "🤵",
    text: "Beratervertrag mit dem Bund. Niemand weiß, wofür. Kassiere 150k.",
    effect: { kind: "money", amount: 150 },
  },
];

export const DECKS = {
  hustle: HUSTLE_CARDS,
  linkedin: LINKEDIN_CARDS,
} as const;
