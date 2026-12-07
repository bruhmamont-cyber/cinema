'use client';
import { useT } from '@/lib/i18n';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth, type User } from '@/lib/auth';
import { Skeleton, useToast } from '@/components/ui';
import { MatchHint, PasswordInput, PasswordStrength } from '@/components/PasswordInput';

function ResetForm() {
  const t = useT();
  const token = useSearchParams().get('token') ?? '';
  const router = useRouter(); const toast = useToast(); const setSession = useAuth((s) => s.setSession);
  const [valid, setValid] = useState<boolean | null>(null);
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (token.length < 20) { setValid(false); return; }
    api<{ valid: boolean }>('/auth/reset/check', { query: { token } }).then((r) => setValid(r.valid)).catch(() => setValid(false));
  }, [token]);

  const [okDone, setOkDone] = useState(false);
  const strong = pw.length >= 8; const same = pw === pw2; const can = strong && same && pw2.length > 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!can) return;
    setBusy(true);
    try {
      const s = await api<{ token: string; user: User }>('/auth/reset', { method: 'POST', body: { token, password: pw } });
      setSession(s.token, s.user); setOkDone(true); setTimeout(() => router.replace('/account'), 2500);
    } catch (err) { toast(err instanceof Error ? err.message : t('Ошибка')); setBusy(false); }
  };

  if (valid === null) return <Skeleton className="h-48 w-full" />;
  if (okDone) return (
    <div className="space-y-3 text-center" role="status">
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-500/20 text-3xl text-emerald-300" aria-hidden>✓</div>
      <h2 className="font-display text-xl font-bold">{t('Пароль изменён')}</h2>
      <p className="text-sm text-slate-300">{t('Вы уже вошли в аккаунт. На других устройствах потребуется войти заново с новым паролем.')}</p>
      <Link href="/account" className="btn-primary w-full">{t('Перейти в личный кабинет')}</Link>
    </div>
  );
  if (!valid) return (
    <div className="space-y-3" role="alert">
      <p className="text-sm text-rose-300">{t('Ссылка недействительна, уже использована или устарела.')}</p>
      <Link href="/forgot" className="btn-primary w-full">{t('Запросить новую ссылку')}</Link>
    </div>
  );
  return (
    <form className="space-y-4" onSubmit={submit}>
      <p className="text-sm text-slate-400">{t('Придумайте новый пароль для вашего аккаунта.')}</p>
      <div><label className="label" htmlFor="np">{t('Новый пароль (от 8 символов)')}</label><PasswordInput id="np" required minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" autoFocus /><PasswordStrength value={pw} /></div>
      <div><label className="label" htmlFor="np2">{t('Повторите пароль')}</label><PasswordInput id="np2" required minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" /><MatchHint a={pw} b={pw2} /></div>
      <button className="btn-primary w-full" disabled={busy || !can}>{busy ? t('Сохраняем…') : t('Сохранить пароль')}</button>
    </form>
  );
}

export default function ResetPage() {
  const t = useT();
  return (
    <div className="mx-auto max-w-md pt-10 sm:pt-14">
      <div className="text-center"><h1 className="font-display text-3xl font-extrabold">{t('Новый пароль')}</h1></div>
      <div className="glass-strong mt-6 p-5 sm:p-6"><Suspense fallback={<Skeleton className="h-48 w-full" />}><ResetForm /></Suspense></div>
    </div>
  );
}
