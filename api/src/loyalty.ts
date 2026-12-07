/** Статус зрителя по сумме покупок (в ₸) и процент кешбэка бонусами. 1 бонус = 1 ₸. */
export const TIERS = [
  { name: 'Новичок', from: 0, cashback: 3 },
  { name: 'Зритель', from: 20_000, cashback: 5 },
  { name: 'Киноман', from: 60_000, cashback: 7 },
  { name: 'Премьер', from: 150_000, cashback: 10 },
] as const;

export function tierFor(spent: number) {
  let idx = 0;
  TIERS.forEach((t, i) => { if (spent >= t.from) idx = i; });
  const cur = TIERS[idx];
  const next = TIERS[idx + 1] ?? null;
  return { ...cur, next: next ? { name: next.name, remaining: next.from - spent } : null };
}
