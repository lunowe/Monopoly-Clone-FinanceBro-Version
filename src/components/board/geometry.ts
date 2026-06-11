/**
 * Board-Geometrie: Tile-ID -> Position im 11x11-CSS-Grid.
 * Ecken bekommen breitere Grid-Spuren (klassische Monopoly-Proportionen).
 */

/** Größenverhältnis der Eckfelder zu normalen Feldern. */
export const CORNER_FR = 1.4;
const TOTAL_FR = 2 * CORNER_FR + 9;

export type Edge = "bottom" | "left" | "top" | "right";

/** Tile-ID (0..39) -> 1-basierte Grid-Zeile/-Spalte. */
export function tileToGrid(id: number): { row: number; col: number } {
  if (id === 0) return { row: 11, col: 11 }; // GO unten rechts
  if (id <= 9) return { row: 11, col: 11 - id }; // untere Kante, rechts -> links
  if (id === 10) return { row: 11, col: 1 }; // U-Haft unten links
  if (id <= 19) return { row: 21 - id, col: 1 }; // linke Kante, unten -> oben
  if (id === 20) return { row: 1, col: 1 }; // Sylt oben links
  if (id <= 29) return { row: 1, col: id - 19 }; // obere Kante, links -> rechts
  if (id === 30) return { row: 1, col: 11 }; // Cum-Ex oben rechts
  return { row: id - 29, col: 11 }; // rechte Kante, oben -> unten
}

export function isCorner(id: number): boolean {
  return id % 10 === 0;
}

/** An welcher Brettkante liegt das Feld? Bestimmt die Ausrichtung von Farbbalken & Besitz-Markern. */
export function edgeOf(id: number): Edge {
  if (id <= 10) return "bottom";
  if (id <= 20) return "left";
  if (id <= 30) return "top";
  return "right";
}

/** Mittelpunkt einer Grid-Spur (1-basiert) als Anteil 0..1 — berücksichtigt die größeren Ecken. */
function trackCenter(line: number): number {
  const start = line === 1 ? 0 : CORNER_FR + (line - 2);
  const size = line === 1 || line === 11 ? CORNER_FR : 1;
  return (start + size / 2) / TOTAL_FR;
}

/** Mittelpunkt eines Feldes in % der Brettgröße (für die Token-Ebene). */
export function tileCenter(id: number): { x: number; y: number } {
  const { row, col } = tileToGrid(id);
  return { x: trackCenter(col) * 100, y: trackCenter(row) * 100 };
}

/** Spielerfarben nach Zugreihenfolge-Index (Besitz-Marker, Token-Ringe, Namen). */
export const PLAYER_COLORS = [
  "#00ffa3", // bull
  "#ffd24d", // gold
  "#ff5ca8", // pink
  "#4fc3f7", // hellblau
  "#ff9f43", // orange
  "#b388ff", // lila
] as const;

export function playerColor(index: number): string {
  const n = PLAYER_COLORS.length;
  return PLAYER_COLORS[((index % n) + n) % n];
}
