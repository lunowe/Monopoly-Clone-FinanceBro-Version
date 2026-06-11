import type { TokenMeta } from "./types";

/** Die Spielfiguren. Jeder Finance Bro hat genau eines davon. Mindestens. */
export const TOKENS: TokenMeta[] = [
  {
    id: "weste",
    emoji: "🦺",
    label: "Patagonia-Weste",
    flavor: "Uniform von Frankfurt bis Berlin-Mitte. Ärmel sind Kostenstellen.",
  },
  {
    id: "porsche",
    emoji: "🏎️",
    label: "Porsche 911",
    flavor: "Geleast. Aber das Reel war's wert.",
  },
  {
    id: "rolex",
    emoji: "⌚",
    label: "Rolex Submariner",
    flavor: "Wertanlage, Bro. Steht so auch in der Steuererklärung.",
  },
  {
    id: "shaker",
    emoji: "🥤",
    label: "Protein-Shaker",
    flavor: "Whey Isolat. Wie dein Portfolio: 90 % Eiweiß, 10 % Hoffnung.",
  },
  {
    id: "scooter",
    emoji: "🛴",
    label: "E-Scooter",
    flavor: "Letzte Meile zum ersten Meeting. Liegt sonst im Landwehrkanal.",
  },
  {
    id: "bitcoin",
    emoji: "🪙",
    label: "Bitcoin Cold Wallet",
    flavor: "Seedphrase im Bankschließfach. Ironie inklusive.",
  },
  {
    id: "macbook",
    emoji: "💻",
    label: "MacBook Pro",
    flavor: "47 offene Tabs, alle heißen 'Pitchdeck_final_v12_FINAL'.",
  },
  {
    id: "espresso",
    emoji: "☕",
    label: "Oatmilk Flat White",
    flavor: "4,80 € — aber bei Dividenden wird gespart.",
  },
];

export function getToken(id: string): TokenMeta {
  return TOKENS.find((t) => t.id === id) ?? TOKENS[0];
}
