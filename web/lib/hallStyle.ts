/** Оформление залов (без three.js, чтобы можно было использовать и в UI). */
export type HallStyleKey = 'comfort' | 'imax' | 'vip' | '3d';
export type HallStyle = {
  key: HallStyleKey; seat: string; sofa: string; vip: string; carpet: string; wallA: string; wallB: string; wallTint: string; led: string | null;
  ambient: string; warm: string; curtain: string; rake: number; first: number; aspect: number; scrFactor: number; ceil: number; sag: number; glasses: boolean; exposure: number;
};
export const STYLES: Record<HallStyleKey, HallStyle> = {
  comfort: { key: 'comfort', seat: '#8a2447', sofa: '#d9a84a', vip: '#c9a24a', carpet: '#4a1f4e', wallA: '#171a30', wallB: '#1f2342', wallTint: '#e6e9ff', led: null, ambient: '#6a70b0', warm: '#ffb870', curtain: '#4a0f1f', rake: 0.2, first: 3.4, aspect: 2.2, scrFactor: 0.92, ceil: 5.6, sag: 0.35, glasses: false, exposure: 1.15 },
  imax: { key: 'imax', seat: '#2a4a7c', sofa: '#4a6aa0', vip: '#c9a24a', carpet: '#1c2436', wallA: '#10131f', wallB: '#1a2033', wallTint: '#cfd8ee', led: '#ffffff', ambient: '#5a6a90', warm: '#c8d8ff', curtain: '#090b12', rake: 0.27, first: 2.8, aspect: 1.75, scrFactor: 1.0, ceil: 8.2, sag: 0.7, glasses: false, exposure: 1.1 },
  vip: { key: 'vip', seat: '#5b3420', sofa: '#7a4526', vip: '#7a4526', carpet: '#3a2218', wallA: '#2a1b14', wallB: '#4a3222', wallTint: '#f0d6b0', led: '#ffb35c', ambient: '#b08a66', warm: '#ffb060', curtain: '#2b1030', rake: 0.22, first: 3.6, aspect: 2.2, scrFactor: 0.84, ceil: 4.8, sag: 0.25, glasses: false, exposure: 1.2 },
  '3d': { key: '3d', seat: '#1b3478', sofa: '#27478f', vip: '#7a4ad0', carpet: '#141a40', wallA: '#0e1535', wallB: '#1a2a6a', wallTint: '#bcd0ff', led: '#37e1ff', ambient: '#5a78d0', warm: '#7fb0ff', curtain: '#0b1230', rake: 0.2, first: 3.4, aspect: 2.2, scrFactor: 0.92, ceil: 5.6, sag: 0.4, glasses: true, exposure: 1.15 },
};
export function styleOf(hallName?: string | null): HallStyle {
  const n = (hallName || '').toLowerCase();
  return STYLES[n.includes('imax') ? 'imax' : n.includes('vip') ? 'vip' : n.includes('3d') ? '3d' : 'comfort'];
}
