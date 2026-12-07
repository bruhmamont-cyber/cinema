'use client';
import { create } from 'zustand';
import { api } from './api';

export type User = { id: string; name: string; email: string | null; phone: string | null; role: 'user' | 'admin' | 'controller'; hasPassword?: boolean };

type S = {
  user: User | null; ready: boolean;
  init: () => Promise<void>;
  setSession: (token: string, user: User) => void;
  logout: () => void;
};

export const useAuth = create<S>((set) => ({
  user: null,
  ready: false,
  init: async () => {
    let token: string | null = null;
    try { token = localStorage.getItem('cinema.token'); } catch {}
    if (!token) return set({ ready: true });
    try { set({ user: await api<User>('/me'), ready: true }); }
    catch { try { localStorage.removeItem('cinema.token'); } catch {} set({ user: null, ready: true }); }
  },
  setSession: (token, user) => { try { localStorage.setItem('cinema.token', token); } catch {} set({ user, ready: true }); },
  logout: () => { try { localStorage.removeItem('cinema.token'); } catch {} set({ user: null }); },
}));

/** Постоянный id анонимной сессии: связывает брони мест с этим браузером */
export function sessionId(): string {
  try {
    let id = sessionStorage.getItem('cinema.sid');
    if (!id) { id = crypto.randomUUID(); sessionStorage.setItem('cinema.sid', id); }
    return id;
  } catch { return 'anon-' + Math.random().toString(36).slice(2, 12); }
}

if (typeof window !== 'undefined') window.addEventListener('cinema:unauthorized', () => useAuth.getState().logout());
