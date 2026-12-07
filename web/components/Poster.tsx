'use client';
import { useState } from 'react';
import type { Movie } from '@/lib/api';

function hash(s: string) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

/** Постер: загруженная картинка или сгенерированная графика в цветах фильма (без внешних ресурсов) */
export function Poster({ movie, className = '' }: { movie: Pick<Movie, 'slug' | 'title' | 'poster_url' | 'accent' | 'accent2'>; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (movie.poster_url && !broken) {
    // Если файла нет (или ссылка не открывается) — молча показываем сгенерированный постер
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={movie.poster_url} alt={`Постер: ${movie.title}`} className={`h-full w-full object-cover ${className}`} loading="lazy" onError={() => setBroken(true)} />;
  }
  const h = hash(movie.slug);
  const r = (n: number, k: number) => ((h >> k) % n);
  const id = `g${h}`;
  return (
    <svg viewBox="0 0 300 450" className={`h-full w-full ${className}`} role="img" aria-label={`Постер: ${movie.title}`} preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={`${id}a`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={movie.accent} /><stop offset="1" stopColor="#0E1116" /></linearGradient>
        <radialGradient id={`${id}b`} cx=".5" cy=".5" r=".5"><stop offset="0" stopColor={movie.accent2} stopOpacity=".85" /><stop offset="1" stopColor={movie.accent2} stopOpacity="0" /></radialGradient>
        <linearGradient id={`${id}c`} x1="0" y1="0" x2="0" y2="1"><stop offset=".45" stopColor="#0E1116" stopOpacity="0" /><stop offset="1" stopColor="#0E1116" stopOpacity=".92" /></linearGradient>
      </defs>
      <rect width="300" height="450" fill={`url(#${id}a)`} />
      <circle cx={60 + r(180, 3)} cy={90 + r(120, 9)} r={110 + r(60, 13)} fill={`url(#${id}b)`} />
      {Array.from({ length: 7 }).map((_, i) => (
        <path key={i} d={`M-20 ${200 + i * 34 + r(30, i)} Q 150 ${120 + r(120, i + 2) + i * 20} 320 ${210 + i * 30}`} stroke="#fff" strokeOpacity={0.08 + i * 0.015} strokeWidth="1.2" fill="none" />
      ))}
      <rect width="300" height="450" fill={`url(#${id}c)`} />
      <text x="22" y="392" fill="#fff" fontSize="26" fontWeight="800" fontFamily="Manrope, Inter, system-ui, sans-serif">
        {wrap(movie.title).map((l, i) => <tspan key={i} x="22" dy={i ? 30 : 0}>{l}</tspan>)}
      </text>
    </svg>
  );
}

function wrap(t: string, max = 15): string[] {
  const words = t.split(' '); const lines: string[] = []; let cur = '';
  for (const w of words) { if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
  if (cur) lines.push(cur);
  return lines.slice(0, 3);
}

/** Размытая подложка из постера для шапок (если картинки нет — не рисуется) */
export function Backdrop({ url }: { url: string | null }) {
  const [broken, setBroken] = useState(false);
  if (!url || broken) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-125 object-cover opacity-30 blur-md" onError={() => setBroken(true)} />;
}
