export type Option = {
  value: string;
  label: string;
  /** More words that find it in a search. */
  words?: string;
  /** Opens something else instead of being chosen, so a search never hides it. */
  action?: boolean;
};

export function findOptions(options: readonly Option[], query: string) {
  const wanted = query.trim().toLowerCase();
  return options.filter((o) => o.action || `${o.label}|${o.words ?? ''}`.toLowerCase().includes(wanted));
}
