export const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

export const baht = (n) =>
  `${n.toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} บาท`;

export const signedBaht = (n) => (n > 0 ? `+${baht(n)}` : n < 0 ? `−${baht(-n)}` : baht(0));

export const thaiDate = (iso) =>
  new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });

export const thaiDateTime = (iso) =>
  new Date(iso).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const go = (path) => {
  location.hash = path;
};

// Names used in earlier games, most recent first, for quick adding.
export function recentNames(games) {
  const seen = new Set();
  const names = [];
  for (const g of games) {
    for (const p of g.data?.players ?? []) {
      const name = p.name.trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        names.push(name);
      }
    }
  }
  return names;
}

export function parseStakes(text) {
  const values = text
    .split(/[\s,]+/)
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  return [...new Set(values)].sort((a, b) => a - b);
}
