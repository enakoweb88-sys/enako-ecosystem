import React, { createContext, useContext, useEffect, useState } from 'react';
import { ApiError, apiRequest } from './api/core';
import { useAuth } from './auth';

export type Access = { token: string; expiresAt: string; accountFields?: boolean };
const Context = createContext<{ access?: Access; setAccess: React.Dispatch<React.SetStateAction<Access | undefined>> } | null>(null);
export const useSecretsSession = () => useContext(Context)!;

// Keep only the unlock token in memory. Leaving the dashboard destroys it.
export function SecretsSession({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  return <Session key={JSON.stringify([user?.id, user?.role, sessionStorage.getItem('enako_session_id')])}>{children}</Session>;
}

function Session({ children }: { children: React.ReactNode }) {
  const [access, setAccess] = useState<Access>();
  useEffect(() => {
    if (!access) return;
    const token = access.token;
    const deadline = Date.parse(access.expiresAt);
    const clear = () => setAccess(old => old?.token === token ? undefined : old);
    const expire = () => { if (Date.now() >= deadline) clear(); };
    const timer = window.setTimeout(clear, Math.max(0, deadline - Date.now()));
    let pending = false;
    let retryAfter = 0;
    let stopped = false;
    const activity = async (event: Event) => {
      if (Date.now() >= deadline) return clear();
      if (!event.isTrusted || document.hidden || pending || Date.now() < retryAfter || deadline - Date.now() > 14 * 60_000) return;
      pending = true;
      try {
        const result = await apiRequest<{ expiresAt: string }>('/secrets/activity', {
          method: 'POST', headers: { 'x-vault-token': token },
        });
        if (!stopped) setAccess(old => old?.token === token ? { ...old, expiresAt: result.expiresAt } : old);
      } catch (error) {
        if (error instanceof ApiError && [401, 403].includes(error.status)) clear();
        retryAfter = Date.now() + 10_000;
      } finally { pending = false; }
    };
    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
    events.forEach(name => window.addEventListener(name, activity, true));
    window.addEventListener('focus', expire);
    window.addEventListener('pageshow', expire);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      events.forEach(name => window.removeEventListener(name, activity, true));
      window.removeEventListener('focus', expire);
      window.removeEventListener('pageshow', expire);
    };
  }, [access]);
  return <Context.Provider value={{ access, setAccess }}>{children}</Context.Provider>;
}
