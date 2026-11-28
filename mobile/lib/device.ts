import * as SecureStore from 'expo-secure-store';
import * as Device from 'expo-device';

const KEY = 'shm_device_fingerprint';

function randomId(): string {
  // RFC4122-ish v4 without extra deps.
  return 'xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

let cached: string | null = null;

/**
 * A stable per-install device fingerprint. The HRMS backend binds a staff
 * account to the first device it logs in from, so this value must stay the
 * same across app launches — hence SecureStore persistence.
 */
export async function getDeviceFingerprint(): Promise<string> {
  if (cached) return cached;
  try {
    let id = await SecureStore.getItemAsync(KEY);
    if (!id) {
      const model = (Device.modelName || 'device').replace(/\s+/g, '-');
      id = `mobile-${model}-${randomId()}`.slice(0, 64);
      await SecureStore.setItemAsync(KEY, id);
    }
    cached = id;
    return id;
  } catch {
    // SecureStore unavailable (very rare) — fall back to an ephemeral id.
    cached = cached || `mobile-ephemeral-${randomId()}`;
    return cached;
  }
}
