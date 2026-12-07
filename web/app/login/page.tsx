'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useAuth, type User } from '@/lib/auth';
import { useToast } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { PasswordInput, PasswordStrength } from '@/components/PasswordInput';

type Session = { token: string; user: User };

export default function LoginPage() {
  const t = useT();
  const router = useRouter(); const toast = useToast(); const setSession = useAuth((s) => s.setSession);
  const [tab, setTab] = useState<'email' | 'sms'>('email'); const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [name, setName] = useState('');
  const [phone, setPhone] = useState(''); const [code, setCode] = useState(''); const [sent, setSent] = useState(false); const [busy, setBusy] = useState(false);
  const providers = useQuery({ queryKey: ['providers'], queryFn: () => api<{ telegram: { bot: string } | null; google: { clientId: string } | null; demo?: boolean }>('/auth/providers') });

  const done = (s: Session) => { setSession(s.token, s.user); router.replace(s.user.role === 'admin' ? '/admin' : '/account'); };
  const [err, setErr] = useState('');
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr(e instanceof Error ? e.message : t('Ошибка')); } finally { setBusy(false); } };
  const DEMO = [{ k: 'Зритель', e: 'user@cinema.local', p: 'user12345' }, { k: 'Админ', e: 'admin@cinema.local', p: 'admin12345' }, { k: 'Контролёр', e: 'controller@cinema.local', p: 'control12345' }];

  return (
    <div className="mx-auto max-w-md pt-10 sm:pt-14">
      <div className="text-center">
        <h1 className="font-display text-3xl font-extrabold">{mode === 'login' || tab === 'sms' ? t('Вход') : t('Регистрация')}</h1>
        <p className="mt-2 text-sm text-slate-400">{mode === 'login' || tab === 'sms' ? t('Войдите, чтобы покупать билеты и копить бонусы') : t('Создайте аккаунт: билеты всегда под рукой, а за покупки возвращается кешбэк')}</p>
      </div>
      <div className="glass-strong mt-6 space-y-4 p-5 sm:p-6">
        <div className="flex gap-2" role="tablist">
          <button role="tab" aria-selected={tab === 'email'} className={`chip ${tab === 'email' ? 'chip-on' : ''}`} onClick={() => setTab('email')}>{t('Email и пароль')}</button>
          <button role="tab" aria-selected={tab === 'sms'} className={`chip ${tab === 'sms' ? 'chip-on' : ''}`} onClick={() => setTab('sms')}>{t('SMS-код')}</button>
        </div>
        {tab === 'email' ? (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run(async () => done(await api<Session>(mode === 'login' ? '/auth/login' : '/auth/register', { method: 'POST', body: mode === 'login' ? { email, password } : { email, password, name } }))); }}>
            {mode === 'register' && <div><label className="label" htmlFor="nm">{t('Имя')}</label><input id="nm" className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>}
            <div><label className="label" htmlFor="e">Email</label><input id="e" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></div>
            <div><label className="label" htmlFor="p">{t('Пароль')} {mode === 'register' && t('(от 8 символов)')}</label><PasswordInput id="p" required minLength={mode === 'register' ? 8 : 1} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />{mode === 'register' && <PasswordStrength value={password} />}</div>
            <button className="btn-primary w-full" disabled={busy}>{mode === 'login' ? t('Войти') : t('Зарегистрироваться')}</button>
            {mode === 'login' && <Link href="/forgot" className="block py-1 text-center text-sm text-neon hover:underline">{t('Забыли пароль?')}</Link>}
            <button type="button" className="w-full text-sm text-slate-400 hover:text-white" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? t('Нет аккаунта? Регистрация') : t('Уже есть аккаунт? Войти')}</button>
          </form>
        ) : (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run(async () => {
            if (!sent) { const r = await api<{ devCode?: string }>('/auth/otp/request', { method: 'POST', body: { phone } }); setSent(true); toast(r.devCode ? `${t('Демо-режим: код')} ${r.devCode}` : t('Код отправлен по SMS'), 'ok'); }
            else done(await api<Session>('/auth/otp/verify', { method: 'POST', body: { phone, code } }));
          }); }}>
            <div><label className="label" htmlFor="ph">{t('Телефон')}</label><input id="ph" type="tel" required className="input" placeholder="+7 701 000 00 00" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" disabled={sent} /></div>
            {sent && <div><label className="label" htmlFor="cd">{t('Код из SMS')}</label><input id="cd" inputMode="numeric" pattern="\d{6}" required className="input font-mono tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" /></div>}
            <button className="btn-primary w-full" disabled={busy}>{sent ? t('Войти') : t('Получить код')}</button>
          </form>
        )}
        {err && <p role="alert" className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{err}</p>}
        {providers.data?.demo && tab === 'email' && mode === 'login' && (
          <div className="rounded-xl border border-white/10 bg-white/[.03] p-3">
            <p className="text-xs text-slate-400">{t('Демо-режим: войти одним нажатием')}</p>
            <div className="mt-2 flex flex-wrap gap-2">{DEMO.map((d) => <button key={d.k} type="button" disabled={busy} className="chip" onClick={() => { setEmail(d.e); setPassword(d.p); void run(async () => done(await api<Session>('/auth/login', { method: 'POST', body: { email: d.e, password: d.p } }))); }}>{t(d.k)}</button>)}</div>
          </div>)}
        {(providers.data?.telegram || providers.data?.google) && <p className="text-center text-xs text-slate-500">{t('или')}</p>}
        {providers.data?.google && <GoogleButton clientId={providers.data.google.clientId} onToken={(idToken) => run(async () => done(await api<Session>('/auth/google', { method: 'POST', body: { idToken } })))} />}
        {providers.data?.telegram && <TelegramButton bot={providers.data.telegram.bot} onAuth={(d) => run(async () => done(await api<Session>('/auth/telegram', { method: 'POST', body: d })))} />}
      </div>
    </div>
  );
}

function TelegramButton({ bot, onAuth }: { bot: string; onAuth: (d: Record<string, unknown>) => void }) {
  return (
    <div ref={(el) => {
      if (!el || el.childElementCount) return;
      (window as any).onTelegramAuth = onAuth;
      const s = document.createElement('script'); s.src = 'https://telegram.org/js/telegram-widget.js?22'; s.async = true;
      s.setAttribute('data-telegram-login', bot); s.setAttribute('data-size', 'large'); s.setAttribute('data-onauth', 'onTelegramAuth(user)'); s.setAttribute('data-request-access', 'write');
      el.appendChild(s);
    }} className="flex justify-center" />
  );
}

/** Кнопка Google Identity Services: получаем idToken и отправляем на /api/auth/google (сервер проверяет его у Google) */
function GoogleButton({ clientId, onToken }: { clientId: string; onToken: (idToken: string) => void }) {
  const t = useT(); const toast = useToast();
  return (
    <div ref={(el) => {
      if (!el || el.childElementCount) return;
      const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => {
        const g = (window as any).google?.accounts?.id; if (!g) return;
        g.initialize({ client_id: clientId, callback: (r: { credential: string }) => onToken(r.credential) });
        g.renderButton(el, { theme: 'filled_black', size: 'large', text: 'signin_with', shape: 'pill', width: 300 });
      };
      s.onerror = () => toast(t('Не удалось загрузить вход через Google'));
      document.head.appendChild(s);
    }} className="flex justify-center" />
  );
}
