/** Formatting helpers — money unit is k€ (see types.ts). */

/** 1500 -> "1.500k €", -50 -> "-50k €" */
export function formatMoney(amount: number): string {
  return `${amount.toLocaleString("de-DE")}k €`;
}

/** 1500 -> "1,5 Mio. €" for big-number flexing, falls back to k€ */
export function formatMoneyLong(amount: number): string {
  if (Math.abs(amount) >= 1000) {
    const mio = (amount / 1000).toLocaleString("de-DE", {
      maximumFractionDigits: 2,
    });
    return `${mio} Mio. €`;
  }
  return formatMoney(amount);
}

/** Room codes look like ticker symbols: "DAX4", "WRC2" … */
export function isValidRoomCode(code: string): boolean {
  return /^[A-Z0-9]{4,6}$/.test(code.toUpperCase());
}
