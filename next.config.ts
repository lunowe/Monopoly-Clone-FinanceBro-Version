import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Mehrere Lockfiles auf der Maschine — Projektwurzel explizit festnageln,
  // sonst rät Turbopack falsch (z. B. ~/pnpm-lock.yaml).
  turbopack: {
    root: projectRoot,
  },
};

export default nextConfig;
