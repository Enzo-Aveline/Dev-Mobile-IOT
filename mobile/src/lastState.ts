import * as SecureStore from 'expo-secure-store';
import { validAutomation, type Automation } from './types';
// Last known room state, shown when the app opens without network. Encrypted by the system,
// limited to one state (no history) and erased when the phone is dissociated.
export type LastState = { at: number; automation: Automation; reading: { temperature: number; humidity: number } | null };
const key = 'smartroom.last-state.v1';
const number = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
export async function readLastState(): Promise<LastState | null> {
  try {
    const value = JSON.parse(await SecureStore.getItemAsync(key) || 'null');
    if (!value || !number(value.at) || !validAutomation(value.automation)) return null;
    const r = value.reading;
    return { at: value.at, automation: value.automation, reading: r && number(r.temperature) && number(r.humidity) ? r : null };
  } catch { return null; }
}
export async function saveLastState(value: LastState) {
  try { await SecureStore.setItemAsync(key, JSON.stringify(value), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }); } catch { /* The live view does not depend on this copy. */ }
}
export async function clearLastState() { try { await SecureStore.deleteItemAsync(key); } catch { /* Nothing stored. */ } }
