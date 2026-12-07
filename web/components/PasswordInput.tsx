'use client';
import { useId, useState, type InputHTMLAttributes } from 'react';
import { useT } from '@/lib/i18n';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { showCaps?: boolean };

/** Поле пароля с кнопкой-глазиком «показать/скрыть» и предупреждением о включённом Caps Lock */
export function PasswordInput({ className = '', showCaps = true, onKeyUp, onBlur, ...rest }: Props) {
  const t = useT();
  const [shown, setShown] = useState(false);
  const [caps, setCaps] = useState(false);
  const hintId = useId();
  const label = shown ? t('Скрыть пароль') : t('Показать пароль');
  return (
    <div>
      <div className="relative">
        <input {...rest} type={shown ? 'text' : 'password'} className={`input !pr-11 ${className}`} aria-describedby={caps ? hintId : rest['aria-describedby']}
          onKeyUp={(e) => { if (showCaps) setCaps(e.getModifierState?.('CapsLock') ?? false); onKeyUp?.(e); }}
          onBlur={(e) => { setCaps(false); onBlur?.(e); }} />
        <button type="button" onClick={() => setShown((s) => !s)} aria-label={label} aria-pressed={shown} title={label}
          className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-slate-400 transition hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7C5CFF]">
          {shown ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" /><path d="M1 1l22 22" /></svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
          )}
        </button>
      </div>
      {caps && <p id={hintId} className="mt-1 text-xs text-amber-300" role="status">⚠ {t('Включён Caps Lock')}</p>}
    </div>
  );
}

/** Оценка надёжности пароля: длина и разнообразие символов. Только подсказка: сервер требует минимум 8 символов */
export function strengthOf(pw: string) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[a-zа-яё]/.test(pw) && /[A-ZА-ЯЁ]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^\wа-яёА-ЯЁ]/.test(pw)) s++;
  if (pw.length < 8) return 0;
  return Math.min(4, Math.max(1, s - 1));
}

export function PasswordStrength({ value }: { value: string }) {
  const t = useT();
  if (!value) return null;
  const sc = strengthOf(value);
  const names = [t('Слишком короткий'), t('Слабый'), t('Средний'), t('Хороший'), t('Отличный')];
  const colors = ['bg-rose-500', 'bg-rose-400', 'bg-amber-400', 'bg-emerald-400', 'bg-emerald-500'];
  return (
    <div className="mt-2" role="status" aria-live="polite">
      <div className="flex gap-1" aria-hidden>{[1, 2, 3, 4].map((i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= sc ? colors[sc] : 'bg-white/10'}`} />)}</div>
      <p className="mt-1 text-xs text-slate-400">{t('Надёжность')}: <b className="text-slate-200">{names[sc]}</b>{sc < 3 && <> · {t('добавьте заглавные буквы, цифры или символы')}</>}</p>
    </div>
  );
}

/** Строка «пароли совпадают / не совпадают» для поля повторного ввода */
export function MatchHint({ a, b }: { a: string; b: string }) {
  const t = useT();
  if (!b) return null;
  const same = a === b;
  return <p className={`mt-1 text-xs ${same ? 'text-emerald-400' : 'text-rose-300'}`} role="status" aria-live="polite">{same ? `✓ ${t('Пароли совпадают')}` : t('Пароли не совпадают')}</p>;
}
