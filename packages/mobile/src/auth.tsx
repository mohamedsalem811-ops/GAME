import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AuthTokens, ClientApp, PublicUser } from '@wasly/shared';
import { api } from './api';
import { storage } from './storage';

const REFRESH_KEY = 'wasly.refresh';

interface AuthValue {
  app: ClientApp;
  user: PublicUser | null;
  ready: boolean;
  /** Phone waiting for its code, between the two login screens. */
  pendingPhone: string | null;
  requestCode: (phone: string) => Promise<void>;
  verifyCode: (code: string) => Promise<void>;
  logout: () => Promise<void>;
  resetPhone: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ app, children }: { app: Exclude<ClientApp, 'admin'>; children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [ready, setReady] = useState(false);
  const [pendingPhone, setPendingPhone] = useState<string | null>(null);

  const save = useCallback(async (tokens: AuthTokens) => {
    await storage.set(REFRESH_KEY, tokens.refreshToken);
    setUser(tokens.user);
  }, []);

  // Restore the session when the app opens.
  useEffect(() => {
    (async () => {
      const refreshToken = await storage.get(REFRESH_KEY);
      if (refreshToken) {
        try {
          await save(await api.refresh(refreshToken));
        } catch (err) {
          if ((err as { status?: number }).status !== 0) await storage.remove(REFRESH_KEY);
        }
      }
      setReady(true);
    })();
  }, [save]);

  const value = useMemo<AuthValue>(
    () => ({
      app,
      user,
      ready,
      pendingPhone,
      async requestCode(phone) {
        await api.requestCode(phone, app);
        setPendingPhone(phone);
      },
      async verifyCode(code) {
        if (!pendingPhone) throw new Error('no phone');
        await save(await api.verifyCode(pendingPhone, code, app));
        setPendingPhone(null);
      },
      async logout() {
        const refreshToken = await storage.get(REFRESH_KEY);
        if (refreshToken) await api.logout(refreshToken).catch(() => undefined);
        await storage.remove(REFRESH_KEY);
        setUser(null);
      },
      resetPhone: () => setPendingPhone(null),
    }),
    [app, user, ready, pendingPhone, save],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
