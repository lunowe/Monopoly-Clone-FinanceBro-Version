# 🏙️ HUSTLEPOLY — Das Finance-Bro-Monopoly

> **Vom Praktikum zum Portfolio.**

HUSTLEPOLY ist ein deutsches, Finance-Bro-getuntes Multiplayer-Monopoly für den Browser.
Statt Schlossallee gibt's den **EZB-Tower**, statt Häusern baust du **Seed-Offices**, statt ins
Gefängnis gehst du in **U-Haft** (Cum-Ex, du verstehst). 2–6 Spieler, Echtzeit über Socket.IO,
ein Raumcode im Ticker-Format (`DAX4`) und am Ende gewinnt, wer die anderen in die
Privatinsolvenz gentrifiziert. Also wie LinkedIn, nur ehrlich.

## ✨ Features

- 🎲 **Klassisches Monopoly**, komplett durchgethemed: 40 Felder deutsches Finance-Cringe-Universum — von der *Dropshipping GmbH* über *Gorillas* und *Trade Republic* bis zu den *Deutsche-Bank-Türmen*
- 👥 **2–6 Spieler in Echtzeit** — Runde aufmachen, 4-stelligen Raumcode an die Bros schicken, fertig
- ⚡ **Hustle-Karten** (Ereignis) & 💼 **LinkedIn-Karten** (Gemeinschaft): von der BaFin-Sonderprüfung bis zum viralen 4:30-Uhr-Jogging-Post
- 🏗️ **Funding-Runden statt Häuser**: Seed-Office → Series-A → … → **UNICORN-HQ** 🦄 (Vorräte limitiert: 32 Offices, 12 HQs)
- 🔨 **Auktionen**, 🏦 **Beleihen** (Hypotheken), 🤝 **Trades** (Cash, Grundstücke, Strafverteidiger-Joker) — jederzeit, auch außerhalb deines Zugs
- ⛓️ **U-Haft** mit Pasch-Versuch, 50k Kaution oder Strafverteidiger-Joker
- 📉 **Schulden & Insolvenz**: erst verkaufen und beleihen, dann würdevoll `bankrupt` klicken
- 🔌 **Server-autoritativ + Reconnect**: Engine läuft auf dem Server, Clients senden nur Aktionen; Browser-Reload? Du bist automatisch wieder drin
- 🧪 **Deterministische Spiel-Engine** (seeded RNG) mit Vitest-Suite und Socket-Smoke-Test, in dem Bots ein komplettes Spiel durchspielen
- 🖥️ **Design: Bloomberg-Terminal trifft Memes** — Dark Navy, Bull-Grün, Gold, Glassmorphism, Ticker-Tape mit Fake-Headlines

## 🚀 Quickstart

```bash
npm install
npm run dev
```

Dann [http://localhost:3000](http://localhost:3000) öffnen, **Runde aufmachen**, Namen + Spielfigur
wählen (die Patagonia-Weste ist erfahrungsgemäß schnell weg) und den Raumcode teilen.

**Mitspielen:**

- **Am selben Rechner:** zweites Browserfenster (oder Inkognito), Code eingeben, joinen.
- **Im LAN:** Freunde öffnen `http://<deine-lokale-IP>:3000` (z. B. `http://192.168.1.42:3000`)
  und joinen mit dem Raumcode. Deine IP findest du mit `ipconfig` (Windows) bzw. `ifconfig`/`ip a`.
- Anderer Port? `PORT=4000 npm run dev` (Windows: `set PORT=4000` davor).

Weitere Scripts:

| Script              | Was es tut                                                  |
| ------------------- | ----------------------------------------------------------- |
| `npm run dev`       | Dev-Server (Next + Socket.IO auf einem Port)                |
| `npm run build`     | Production-Build                                            |
| `npm run start`     | Production-Server                                           |
| `npm run typecheck` | TypeScript strict, 0 Fehler oder nichts                     |
| `npm run test`      | Vitest-Suite der Spiel-Engine                               |
| `npm run smoke`     | Bot-Spiel über echte Sockets (Dev-Server muss laufen)       |

## 📜 Regeln

Es gelten die **klassischen Monopoly-Regeln**, nur eben im Anzug mit Sneakern:

- Startkapital **1.500k €** („Pre-Seed von deinen Eltern“), Gehalt **200k** beim Überqueren von GEHALTSEINGANG. Geldeinheit ist überall **k€** — `200` heißt 200.000 €.
- Würfeln, ziehen, Feld abhandeln: kaufen, Miete zahlen, Steuer ans Finanzamt, Karte ziehen. Pasch = nochmal; dritter Pasch in Folge = U-Haft.
- Wer nicht kauft (oder es sich nicht leisten kann): **Auktion** für alle.
- Volle Farbgruppe = doppelte Grundmiete und Baurecht (gleichmäßig bauen, Bank-Vorräte begrenzt).
- **SYLT-URLAUB** (Frei Parken) zahlt **nichts** aus — wir spielen klassisch, nicht Hausregel-Casino.
- Schulden? Verkaufen, beleihen, verhandeln — oder Insolvenz anmelden; das Vermögen geht an den Gläubiger. Letzte zahlungsfähige Person gewinnt den **Exit**. 🦄
- Einzige nennenswerte Abweichung: Trades sind **jederzeit** erlaubt (auch außerhalb des eigenen Zugs), weil gute Deals nicht auf den Zug warten.

## 🛠️ Tech-Stack

- **Next.js 16** (App Router) + **React 19** + **TypeScript strict**
- **Tailwind CSS v4** (Design-Tokens in `globals.css`) + **framer-motion** für Würfel, Figuren & Kartenflips
- **Socket.IO 4.8** — Custom-Server (`server.ts`), Next-Handler und Realtime auf einem Port
- **Vitest** für die Engine, **tsx** als Server-Runtime

## 🗂️ Projektstruktur

```
server.ts                      Custom-Server: Next + Socket.IO auf einem Port
scripts/smoke.ts               E2E-Bot-Spiel über echte Sockets
src/
  server/gameManager.ts        Räume, Lobby, Socket-Handler (server-autoritativ)
  lib/
    types.ts                   Der komplette Shared-Contract (State, Actions, Events)
    board.ts                   40 Felder + Helpers
    cards.ts                   Hustle- & LinkedIn-Decks
    tokens.ts                  Spielfiguren (Weste, Porsche, Rolex …)
    format.ts                  Geldformatierung (k€)
    engine.ts                  Pure, deterministische Spielregeln (+ engine.test.ts)
    useGame.ts                 Client-Hook: Socket, Snapshot, Auto-Rejoin
  components/
    board/                     Das Brett — Herzstück, 11×11-Grid
    hud/                       PlayerPanel, ActionBar, EventLog
    dialogs/                   Auktion, Trade, Portfolio, Karten, Game Over
  app/
    page.tsx                   Landing: Hero, Ticker, Runde gründen/joinen
    game/[roomId]/page.tsx     Lobby + Spielansicht
```

## 📸 Screenshots

*Hier könnten Ihre Renditen stehen.* (Screenshots folgen — bis dahin: `npm run dev` und selbst gucken.)

## ⚖️ Haftungsausschluss

**Satire.** Keine Anlageberatung. Ehrlich gesagt nicht mal ein Finanzprodukt.
Alle erwähnten Firmen und Personen werden liebevoll durch den Kakao gezogen; Ähnlichkeiten mit
echten Portfolios sind rein zufällig und vermutlich schmerzhaft. Bei Verlusten im Spiel hilft kein
Anwalt — höchstens der Strafverteidiger-Joker. ⚖️
