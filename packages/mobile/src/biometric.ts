import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/**
 * Face ID / fingerprint sign-in. The server gives this phone a secret; the phone keeps it
 * behind its own biometric lock (Keychain / Keystore), and trades it for a session.
 * A plain marker (no secret) says whether it is set up, so the login screen can offer it
 * without asking for a fingerprint first.
 */
const SECRET_KEY = 'wasly.device.secret';
const MARK_KEY = 'wasly.device.mark';

export interface DeviceMark {
  deviceId: string;
  phone: string;
}

export function biometricAvailable(): boolean {
  if (Platform.OS === 'web') return false;
  try {
    return SecureStore.canUseBiometricAuthentication();
  } catch {
    return false;
  }
}

export async function deviceMark(): Promise<DeviceMark | null> {
  if (Platform.OS === 'web') return null;
  const raw = await SecureStore.getItemAsync(MARK_KEY).catch(() => null);
  return raw ? (JSON.parse(raw) as DeviceMark) : null;
}

export async function saveDeviceKey(mark: DeviceMark, secret: string, prompt: string): Promise<void> {
  await SecureStore.setItemAsync(SECRET_KEY, secret, { requireAuthentication: true, authenticationPrompt: prompt, keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY });
  await SecureStore.setItemAsync(MARK_KEY, JSON.stringify(mark));
}

/** Asks for the fingerprint or face; null if cancelled or it failed. */
export async function readDeviceSecret(prompt: string): Promise<string | null> {
  return SecureStore.getItemAsync(SECRET_KEY, { requireAuthentication: true, authenticationPrompt: prompt }).catch(() => null);
}

export async function forgetDeviceKey(): Promise<void> {
  await SecureStore.deleteItemAsync(SECRET_KEY).catch(() => undefined);
  await SecureStore.deleteItemAsync(MARK_KEY).catch(() => undefined);
}
