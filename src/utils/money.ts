// Money is whole centavos everywhere (NFR-3). Pesos exist only as text.

/** 123450 becomes "₱1,234.50". */
export function formatPeso(centavos: number): string {
  if (!Number.isSafeInteger(centavos) || centavos < 0) throw new Error(`Not a centavo amount: ${centavos}`);
  const pesos = String(Math.floor(centavos / 100)).replace(/\B(?=(\d{3})+$)/g, ',');
  return `₱${pesos}.${String(centavos % 100).padStart(2, '0')}`;
}

/** Reads what a person types, such as "1,234.5". Returns null unless it is more than zero. */
export function parsePeso(text: string): number | null {
  const match = /^(\d{1,7})(?:\.(\d{0,2}))?$/.exec(text.replace(/[₱,\s]/g, ''));
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) || null;
}

/** Cleans an amount while it is typed: "015" becomes "15", and "0.50" stays. */
export const stripLeadingZeros = (text: string) => text.replace(/^(₱?)0+(?=\d)/, '$1');
