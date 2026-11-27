import { roomId } from './config';
import type { Confirmation } from './types';
export const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '') || '';
export async function request<T>(path: string, options: RequestInit = {}, timeout = 30000): Promise<T> {
  if (!apiUrl) throw new Error('L’adresse du service n’est pas configurée.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(`${apiUrl}${path}${path.includes('?') ? '&' : '?'}room=${encodeURIComponent(roomId)}`, { ...options, signal: controller.signal });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Le service est indisponible.');
    return data as T;
  } catch (error) {
    if (error instanceof Error && error.name !== 'TypeError' && error.name !== 'AbortError') throw error;
    throw new Error('Service injoignable. Vérifiez la connexion au même réseau que votre ordinateur.');
  } finally { clearTimeout(timer); }
}
export async function automationRequest(action: 'read' | 'settings' | 'mode', data?: object) {
  const value = await request<Confirmation>(`/api/v1/automation${action === 'read' ? '' : '/' + action}`, action === 'read' ? {} : {
    method: action === 'settings' ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  if (!value.confirmed || !value.validated || !value.state) throw new Error('La carte n’a pas confirmé l’application. Relisez les réglages.');
  return value;
}
