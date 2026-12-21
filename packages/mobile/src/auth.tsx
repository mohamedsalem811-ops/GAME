import { currentPushToken, setPushToken } from './push-token';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AuthTokens, ClientApp, DeviceKeyCreated, PublicUser } from '@wasly/shared';
import { Platform } from 'react-native';
import { biometricAvailable, DeviceMark, deviceMark, forgetDeviceKey, readDeviceSecret, saveDeviceKey } from './biometric';
import { api, ApiRequestError, call, type CallInit } from './api';
import { storage } from './storage';
import { clearWork } from './driver/work-cache';

const REFRESH_KEY = 'wasly.refresh';

interface AuthValue {
  app: ClientApp;
  user: PublicUser | null;
  ready: boolean;
  /** Phone waiting for its code, between the two login screens. */
  pendingPhone: string | null;
  requestCode: (phone: string) => Promise<void>;
  verifyCode: (code: string) => Promise<void>;
  /** Signs in with the password. Throws 'password_not_set' when the number has none yet. */
  loginWithPassword: (phone: string, password: string) => Promise<void>;
  /** Signed in, but must choose a password before anything else (or answer the Face ID offer right after). */
  needsPassword: boolean;
  /** Resolves true when Face ID / fingerprint should be offered next; call `bioOfferDone` once answered. */
  setPassword: (password: string, currentPassword?: string) => Promise<boolean>;
  bioOfferDone: () => void;
  /** Face ID / fingerprint: can this phone do it, and is it set up (for which number)? */
  biometric: { available: boolean; mark: DeviceMark | null };
  enableBiometric: (prompt: string) => Promise<void>;
  /** False when cancelled. */
  loginWithBiometric: (prompt: string) => Promise<boolean>;
  disableBiometric: () => Promise<void>;
  logout: () => Promise<void>;
  resetPhone: () => void;
  /** Calls the API as the logged-in user, refreshing the session once if it expired. */
  request: <T>(path: string, init?: CallInit) => Promise<T>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ app, children }: { app: Exclude<ClientApp, 'admin'>; children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [ready, setReady] = useState(false);
  const [pendingPhone, setPendingPhone] = useState<string | null>(null);
  const [mark, setMark] = useState<DeviceMark | null>(null);
  // Right after choosing a password the screen stays up to offer Face ID, until it is answered.
  const [bioOffer, setBioOffer] = useState(false);
  useEffect(() => {
    deviceMark().then(setMark);
  }, []);

  const access = useRef<string | null>(null);
  const refreshing = useRef<Promise<void> | null>(null);

  const save = useCallback(async (tokens: AuthTokens) => {
    access.current = tokens.accessToken;
    await storage.set(REFRESH_KEY, tokens.refreshToken);
    setUser(tokens.user);
  }, []);

  /** One refresh at a time, however many requests found the token expired. */
  const refresh = useCallback(() => {
    refreshing.current ??= (async () => {
      const refreshToken = await storage.get(REFRESH_KEY);
      if (!refreshToken) throw new ApiRequestError('unauthorized', 401);
      try {
        await save(await api.refresh(refreshToken));
      } catch (err) {
        if ((err as ApiRequestError).status === 401) {
          await storage.remove(REFRESH_KEY);
          access.current = null;
          setUser(null);
        }
        throw err;
      }
    })().finally(() => {
      refreshing.current = null;
    });
    return refreshing.current;
  }, [save]);

  const request = useCallback(
    async <T,>(path: string, init: CallInit = {}): Promise<T> => {
      if (!access.current) await refresh();
      try {
        return await call<T>(path, { ...init, token: access.current ?? undefined });
      } catch (err) {
        if ((err as ApiRequestError).status !== 401) throw err;
        await refresh();
        return call<T>(path, { ...init, token: access.current ?? undefined });
      }
    },
    [refresh],
  );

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
        // This phone stops getting the signed-out user's notifications.
        const push = currentPushToken();
        if (push) {
          await request('/push/token/remove', { method: 'POST', body: JSON.stringify({ token: push }) }).catch(() => undefined);
          setPushToken(null);
        }
        if (refreshToken) await api.logout(refreshToken).catch(() => undefined);
        await storage.remove(REFRESH_KEY);
        // The driver's saved work screen is theirs alone.
        clearWork();
        access.current = null;
        setUser(null);
      },
      resetPhone: () => setPendingPhone(null),
      async loginWithPassword(phone, password) {
        await save(await api.login(phone, password, app));
      },
      needsPassword: !!user && (!user.hasPassword || user.mustChangePassword || bioOffer),
      async setPassword(password, currentPassword) {
        const first = !user?.hasPassword || user.mustChangePassword;
        const offer = first && biometricAvailable();
        if (offer) setBioOffer(true);
        try {
          const tokens = await request<AuthTokens>('/auth/password', { method: 'POST', body: JSON.stringify({ password, currentPassword }) });
          await save(tokens);
        } catch (err) {
          setBioOffer(false);
          throw err;
        }
        // A reset removes this phone's Face ID key on the server; forget it here too.
        if (user?.mustChangePassword) {
          await forgetDeviceKey();
          setMark(null);
        }
        return offer;
      },
      bioOfferDone: () => setBioOffer(false),
      biometric: { available: biometricAvailable(), mark },
      async enableBiometric(prompt) {
        if (!user) return;
        const label = `${Platform.OS === 'ios' ? 'iPhone' : 'Android'} · ${app === 'driver' ? 'Driver' : 'Seller'}`;
        const key = await request<DeviceKeyCreated>('/auth/device', { method: 'POST', body: JSON.stringify({ label }) });
        const next = { deviceId: key.deviceId, phone: user.phone };
        await saveDeviceKey(next, key.secret, prompt);
        setMark(next);
      },
      async loginWithBiometric(prompt) {
        if (!mark) return false;
        const secret = await readDeviceSecret(prompt);
        if (!secret) return false;
        try {
          await save(await api.deviceLogin(mark.deviceId, secret, app));
          return true;
        } catch (err) {
          // The key was removed (password reset, or from another place): set it up again later.
          if ((err as ApiRequestError).status === 401) {
            await forgetDeviceKey();
            setMark(null);
          }
          throw err;
        }
      },
      async disableBiometric() {
        if (mark) await request(`/auth/device/${mark.deviceId}`, { method: 'DELETE' }).catch(() => undefined);
        await forgetDeviceKey();
        setMark(null);
      },
      request,
    }),
    [app, user, ready, pendingPhone, save, request, mark, bioOffer],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
