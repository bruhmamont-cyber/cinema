'use client';
import { useT } from '@/lib/i18n';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useToast } from '@/components/ui';

export default function ForgotPage() {
  const t = useT();
  const toast = useToast();
  const [email, setEmail] = useState(''); const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ message: string; devLink?: string } | null>(null);
  const [wait, setWait] = useState(0); // секунд до повторной отправки
  useEffect(() => { if (wait <= 0) return; const iv = setTimeout(() => setWait((w) => w - 1), 1000); return () => clearTimeout(iv); }, [wait]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { setDone(await api<{ message: string; devLink?: string }>('/auth/forgot', { method: 'POST', body: { email } })); setWait(60); }
    catch (err) { toast(err instanceof Error ? err.message : t('Ошибка')); }
    finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-md pt-10 sm:pt-14">
      <div className="text-center"><h1 className="font-display text-3xl font-extrabold">{t('Восстановление пароля')}</h1><p className="mt-2 text-sm text-slate-400">{t('Укажите email, и мы пришлём ссылку для создания нового пароля')}</p></div>
      <div className="glass-strong mt-6 space-y-4 p-5 sm:p-6">
        {done ? (
          <div className="space-y-3" role="status">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#7C5CFF]/20 text-2xl" aria-hidden>✉</div>
            <h2 className="text-center font-display text-xl font-bold">{t('Проверьте почту')}</h2>
            <p className="text-center text-sm text-slate-200">{t('Если аккаунт с адресом')} <b>{email}</b> {t('существует, мы отправили на него письмо со ссылкой для создания нового пароля.')}</p>
            <p className="text-center text-xs text-slate-400">{t('Письмо может идти до пары минут. Проверьте папку «Спам». Ссылка действует 30 минут.')}</p>
            {done.devLink && (
              <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-xs text-amber-200">
                <b>{t('Демо-режим')}</b>: {t('письма наружу не отправляются, поэтому ссылка из «письма» показана здесь:')}
                <Link href={done.devLink.replace(/^https?:\/\/[^/]+/, '')} className="btn-primary mt-2 w-full">{t('Открыть ссылку для сброса пароля')}</Link>
              </div>
            )}
            <button type="button" className="btn-ghost w-full" disabled={busy || wait > 0} onClick={(e) => void submit(e as unknown as React.FormEvent)}>
              {wait > 0 ? t('Отправить ещё раз через {n} с', { n: wait }) : busy ? t('Отправляем…') : t('Отправить письмо ещё раз')}
            </button>
            <button type="button" className="w-full text-sm text-slate-400 hover:text-white" onClick={() => { setDone(null); setWait(0); }}>{t('Указать другой email')}</button>
            <Link href="/login" className="btn-ghost w-full">{t('Вернуться ко входу')}</Link>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={submit}>
            <p className="text-sm text-slate-400">{t('Введите email, с которым вы регистрировались. Мы пришлём ссылку для создания нового пароля.')}</p>
            <div><label className="label" htmlFor="fe">Email</label><input id="fe" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus /></div>
            <button className="btn-primary w-full" disabled={busy}>{busy ? t('Отправляем…') : t('Отправить ссылку')}</button>
            <Link href="/login" className="block text-center text-sm text-slate-400 hover:text-white">{t('← Назад ко входу')}</Link>
            <p className="text-xs text-slate-500">{t('Регистрировались по номеру телефона? Войдите по SMS-коду и задайте пароль в личном кабинете.')}</p>
          </form>
        )}
      </div>
    </div>
  );
}
