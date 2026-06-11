/**
 * HUSTLEPOLY — Custom Server
 * ==========================
 * Next.js-Handler + Socket.IO auf demselben HTTP-Server / Port.
 * Läuft via tsx (`npm run dev` / `npm run start`).
 *
 * WICHTIG: Diese Datei wird von tsx ausgeführt — NUR relative Imports,
 * kein `@/`-Alias.
 */
import { createServer, type IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import next from "next";
import { Server } from "socket.io";

import type { ClientToServerEvents, ServerToClientEvents } from "./src/lib/types";
import { attachGameManager } from "./src/server/gameManager";

const dev = process.env.NODE_ENV !== "production";
const port = Number.parseInt(process.env.PORT ?? "3001", 10);

const app = next({ dev });
const handle = app.getRequestHandler();

app.prepare()
    .then(() => {
        const httpServer = createServer((req, res) => {
            void handle(req, res).catch((err: unknown) => {
                console.error("[hustlepoly] Request-Handler-Fehler:", err);
                if (!res.headersSent) res.statusCode = 500;
                res.end("Internal Server Error");
            });
        });

        // Socket.IO hängt sich auf den Default-Pfad /socket.io desselben Servers.
        const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer);
        attachGameManager(io);

        // Next braucht in dev den Upgrade-Handler für HMR-Websockets.
        // Socket.IO verwaltet /socket.io-Upgrades selbst — die lassen wir durch.
        const nextUpgradeHandler = (
            app as unknown as {
                getUpgradeHandler?: () => (req: IncomingMessage, socket: Duplex, head: Buffer) => Promise<void>;
            }
        ).getUpgradeHandler?.();
        if (nextUpgradeHandler) {
            httpServer.on("upgrade", (req, socket, head) => {
                if (req.url?.startsWith("/socket.io")) return;
                void nextUpgradeHandler(req, socket, head).catch((err: unknown) => {
                    console.error("[hustlepoly] Upgrade-Handler-Fehler:", err);
                    socket.destroy();
                });
            });
        }

        httpServer.listen(port, () => {
            console.log(`🚀 HUSTLEPOLY live auf http://localhost:${port} — Modus: ${dev ? "dev" : "production"}. LFG.`);
        });
    })
    .catch((err: unknown) => {
        console.error("[hustlepoly] Server-Start fehlgeschlagen:", err);
        process.exit(1);
    });
