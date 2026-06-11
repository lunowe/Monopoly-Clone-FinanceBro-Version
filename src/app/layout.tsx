import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "HUSTLEPOLY — Das Finance-Bro-Monopoly",
  description:
    "Das deutsche Finance-Bro-Monopoly: Würfeln, Mieten schnorren, Seed-Offices zu Unicorn-HQs skalieren und deine Bros liebevoll in die Privatinsolvenz gentrifizieren. Vom Praktikum zum Portfolio. Keine Anlageberatung — ehrlich gesagt nicht mal ein Finanzprodukt.",
};

export const viewport: Viewport = {
  themeColor: "#05070d",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="de"
      className={`${spaceGrotesk.variable} ${inter.variable} ${jetbrainsMono.variable}`}
    >
      <body className="antialiased">{children}</body>
    </html>
  );
}
