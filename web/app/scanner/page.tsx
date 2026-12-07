'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { Skeleton } from '@/components/ui';

type R = { result: 'ok' | 'already_used' | 'refunded' | 'wrong_time' | 'cancelled' | 'invalid'; message: string; ticket?: { row: string; number: number; category: string; title: string; startsAt: string; hall: string } };
const TONE = { ok: 'border-emerald-400 bg-emerald-500/20', already_used: 'border-rose-400 bg-rose-500/20', refunded: 'border-rose-400 bg-rose-500/20', cancelled: 'border-rose-400 bg-rose-500/20', wrong_time: 'border-amber-400 bg-amber-500/20', invalid: 'border-rose-400 bg-rose-500/20' } as const;

/** Сканер контролёра: камера (html5-qrcode) или ручной ввод 10-значного номера с билета / штрих-кода */
export default function Scanner() {
  const { user, ready } = useAuth(); const router = useRouter();
  const [res, setRes] = useState<R | null>(null); const [manual, setManual] = useState(''); const [cam, setCam] = useState(false); const [err, setErr] = useState('');
  const busy = useRef(false); const last = useRef('');
  useEffect(() => { if (ready && !(user?.role === 'controller' || user?.role === 'admin')) router.replace('/login'); }, [ready, user, router]);

  const verify = async (code: string) => {
    if (busy.current || code === last.current) return; busy.current = true; last.current = code;
    try { setRes(await api<R>('/scanner/verify', { method: 'POST', body: { code } })); if (navigator.vibrate) navigator.vibrate(60); }
    catch (e) { setRes({ result: 'invalid', message: e instanceof Error ? e.message : 'Ошибка проверки' }); }
    finally { busy.current = false; setTimeout(() => { last.current = ''; }, 2500); }
  };

  useEffect(() => {
    if (!cam) return;
    let scanner: import('html5-qrcode').Html5Qrcode | null = null; let stopped = false;
    import('html5-qrcode').then(async ({ Html5Qrcode }) => {
      try { scanner = new Html5Qrcode('qr-reader'); await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 240, height: 240 } }, (t) => void verify(t), () => {}); }
      catch { if (!stopped) { setErr('Нет доступа к камере. Разрешите камеру в браузере или введите номер вручную.'); setCam(false); } }
    });
    return () => { stopped = true; scanner?.isScanning ? void scanner.stop().then(() => scanner?.clear()) : undefined; };
  }, [cam]);

  if (!user) return <Skeleton className="mt-10 h-96 w-full" />;
  return (
    <div className="mx-auto max-w-md pt-8">
      <h1 className="font-display text-3xl font-extrabold">Контроль билетов</h1>
      <div className="glass mt-4 space-y-4 p-4">
        {cam ? <div id="qr-reader" className="overflow-hidden rounded-xl" /> : <button className="btn-primary w-full !py-3" onClick={() => { setErr(''); setCam(true); }}>Включить камеру</button>}
        {cam && <button className="btn-ghost w-full" onClick={() => setCam(false)}>Выключить камеру</button>}
        {err && <p className="text-sm text-amber-300" role="alert">{err}</p>}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void verify(manual.trim()); setManual(''); }}>
          <input className="input font-mono" inputMode="numeric" placeholder="Номер билета (10 цифр)" aria-label="Номер билета" value={manual} onChange={(e) => setManual(e.target.value)} /><button className="btn-ghost">Проверить</button></form>
      </div>
      {res && (
        <div className={`mt-4 rounded-2xl border-2 p-5 ${TONE[res.result]}`} role="status" aria-live="assertive">
          <p className="text-2xl font-extrabold">{res.result === 'ok' ? '✓ ' : '✕ '}{res.message}</p>
          {res.ticket && <div className="mt-3 text-sm"><p className="text-lg font-bold">Ряд {res.ticket.row}, место {res.ticket.number}</p><p>{res.ticket.title}</p><p className="text-slate-300">{dateTime(res.ticket.startsAt)} · {res.ticket.hall}</p></div>}
        </div>)}
      <p className="mt-4 text-xs text-slate-500">Билет гасится при первом успешном проходе. Вход открывается за 60 минут до начала сеанса.</p>
    </div>
  );
}
