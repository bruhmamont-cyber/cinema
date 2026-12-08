'use client';
import { AnimatePresence, motion } from 'framer-motion';
import { useT } from '@/lib/i18n';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export const Skeleton = ({ className = '' }: { className?: string }) => <div className={`skeleton ${className}`} aria-hidden />;

export function MovieGridSkeleton({ n = 8 }: { n?: number }) {
  const t = useT();
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4" aria-busy="true" aria-label={t('Загрузка афиши')}>
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="space-y-3"><Skeleton className="aspect-[2/3] w-full" /><Skeleton className="h-4 w-3/4" /><Skeleton className="h-3 w-1/2" /></div>
      ))}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const t = useT();
  // Портал в body: иначе окно, открытое из карточки с transform, «приклеивается» к карточке и сжимается до её размера
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', h); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden />
          <motion.div role="dialog" aria-modal="true" aria-label={title}
            className={`glass-strong relative max-h-[90dvh] w-full overflow-auto p-4 sm:p-5 ${wide ? 'max-w-4xl' : 'max-w-lg'}`}
            initial={{ y: 24, scale: 0.97, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} exit={{ y: 12, opacity: 0 }} transition={{ type: 'spring', damping: 26, stiffness: 300 }}>
            <div className="mb-4 flex items-center justify-between gap-4">
              <h2 className="font-display text-lg font-bold">{title}</h2>
              <button className="btn-ghost !px-3 !py-1.5" onClick={onClose} aria-label={t('Закрыть')}>✕</button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

type Toast = { id: number; text: string; kind: 'error' | 'ok' };
const ToastCtx = createContext<(text: string, kind?: Toast['kind']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: Toast['kind'] = 'error') => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s, { id, text, kind }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), 4500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex w-full max-w-sm -translate-x-1/2 flex-col gap-2 px-4" role="status" aria-live="polite">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div key={t.id} initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }}
              className={`glass-strong pointer-events-auto px-4 py-3 text-sm ${t.kind === 'error' ? 'border-rose-400/40' : 'border-emerald-400/40'}`}>
              {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

export function Badge({ children, tone = 'default' }: { children: ReactNode; tone?: 'default' | 'accent' | 'warn' | 'ok' }) {
  const t = { default: 'border-white/15 bg-white/10 text-slate-200', accent: 'border-accent/50 bg-accent/25 text-white', warn: 'border-amber-400/40 bg-amber-400/15 text-amber-200', ok: 'border-emerald-400/40 bg-emerald-400/15 text-emerald-200' }[tone];
  return <span className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${t}`}>{children}</span>;
}

export const ErrorBox = ({ error, retry }: { error: unknown; retry?: () => void }) => {
  const t = useT();
  return (
  <div className="glass p-6 text-center">
    <p className="text-rose-300">{error instanceof Error ? error.message : t('Что-то пошло не так')}</p>
    {retry && <button onClick={retry} className="btn-ghost mt-3">{t('Повторить')}</button>}
  </div>
  );
};
