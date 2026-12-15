import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { PrivacyNoticeButton } from './Privacy';
import { QrScanner } from './QrScanner';
import { clearLastState } from './lastState';
import { colors } from './components/ui';
import { configureApi, onUnauthorized } from './api';
import { roomId, deviceId } from './config';
export type Grant = { version: number; client: { id: string; role: string; room: string; device: string; prefix: string }; mqtt: { wssUrl: string; clientId: string; username: string; password: string }; api: { url: string; token: string }; expiresIn: number; deadline?: number; refreshToken: string };
type Saved = { url: string; refreshToken: string };
const key = 'smartroom.association.v1';
// Local tests only (task up:local). __DEV__ is false in a compiled app, so production always requires HTTPS.
const localHttp = __DEV__ && process.env.EXPO_PUBLIC_LOCAL_HTTP === '1';
const privateHost = /^(10\.\d+|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+$/;
function localUrl(u: URL) { return localHttp && u.protocol === 'http:' && privateHost.test(u.hostname); }
function localGrant(url: string, g: Grant): Grant {
  const u = new URL(url.trim());
  return localUrl(u) ? { ...g, api: { ...g.api, url: `http://${u.hostname}:9081` }, mqtt: { ...g.mqtt, wssUrl: `ws://${u.hostname}:9082/mqtt` } } : g;
}
function origin(value: string) {
  const u = new URL(value.trim());
  if ((u.protocol !== 'https:' && !localUrl(u)) || u.username || u.password || u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) throw new Error('Saisissez une adresse HTTPS sans chemin ni identifiant.');
  return u.origin;
}
function validate(g: Grant) {
  const token = (v: string) => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v);
  if (g?.version !== 1 || g.client?.role !== 'mobile' || g.client.room !== roomId || g.client.device !== deviceId || !/^[\w-]+(?:\/[\w-]+)*$/.test(g.client.prefix) ||
    !token(g.refreshToken) || !token(g.api?.token) || !token(g.mqtt?.password) || g.mqtt.username !== g.mqtt.clientId || !Number.isInteger(g.expiresIn) || g.expiresIn < 1 || g.expiresIn > 3600) throw new Error('Association reçue invalide.');
  origin(g.api.url);
  const wss = new URL(g.mqtt.wssUrl);
  if (wss.protocol !== 'wss:' || wss.username || wss.password || wss.hash) throw new Error('Adresse du service invalide.');
}
// Tells the service that the new token is stored. Without it, the previous one stays usable until the next renewal.
function confirmStored(url: string, refreshToken: string) {
  void fetch(origin(url) + '/v1/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) }).catch(() => {});
}
async function call(url: string, route: string, body: object): Promise<Grant> {
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const r = await fetch(origin(url) + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal });
    if (!r.ok) { const e = new Error(r.status === 401 ? 'Association expirée ou révoquée. Demandez un nouveau code.' : 'Le service d’association est indisponible.'); (e as Error & { status: number }).status = r.status; throw e; }
    const text = await r.text(); if (text.length > 32768) throw new Error('Réponse du service invalide.');
    const grant = JSON.parse(text); validate(grant); return localGrant(url, grant);
  } finally { clearTimeout(timer); }
}
export function useAssociation() {
  const [grant, setGrant] = useState<Grant | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [loading, setLoading] = useState(true);
  const [restoring, setRestoring] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  async function clear() { configureApi(null); setGrant(null); setSaved(null); await SecureStore.deleteItemAsync(key); await clearLastState(); }
  async function accept(url: string, g: Grant) {
    const next = { url: origin(url), refreshToken: g.refreshToken };
    await SecureStore.setItemAsync(key, JSON.stringify(next), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
    confirmStored(url, g.refreshToken);
    configureApi(g.api); setGrant({ ...g, deadline: Date.now() + g.expiresIn * 1000 }); setSaved(next); setError('');
  }
  useEffect(() => {
    let active = true;
    (async () => {
      try { const value = await SecureStore.getItemAsync(key); if (active && value) { const previous = JSON.parse(value) as Saved; let usable = true; try { origin(previous.url); } catch { usable = false; } if (usable) setSaved(previous); else await SecureStore.deleteItemAsync(key); } }
      catch { if (active) setError('Stockage sécurisé indisponible. Ouvrez SmartRoom dans Expo Go sur le téléphone.'); }
      finally { if (active) { setLoading(false); setRestoring(false); } }
    })(); return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!saved) return;
    let active = true; let renewal: ReturnType<typeof setTimeout>;
    const expiry = grant ? setTimeout(() => { configureApi(null); setGrant(null); }, Math.max(0, (grant.deadline || 0) - Date.now())) : null;
    const renew = async () => {
      try { const next = await call(saved.url, '/v1/refresh', { refreshToken: saved.refreshToken }); if (active) await accept(saved.url, next); }
      catch (e) {
        if (!active) return;
        if ((e as { status?: number }).status === 401) { await clear(); setError('Association expirée ou révoquée. Utilisez un nouveau code.'); }
        else { setError('Association injoignable : vérifiez le réseau' + (localHttp ? '.' : ' et le certificat SmartRoom.')); renewal = setTimeout(() => setRetry(n => n + 1), 5000); }
      }
    };
    renewal = setTimeout(renew, grant ? Math.max(500, (grant.deadline || 0) - Date.now() - 60000) : 0);
    return () => { active = false; clearTimeout(renewal); if (expiry) clearTimeout(expiry); };
  }, [saved, retry]); // The grant and refresh secret are rotated together.
  useEffect(() => { const sub = AppState.addEventListener('change', s => { if (s === 'active') { configureApi(null); setGrant(null); setRetry(n => n + 1); } }); return () => sub.remove(); }, []);
  function rejected() { void clear().catch(() => {}).finally(() => setError('Accès refusé. Demandez un nouveau code d’association.')); }
  useEffect(() => { onUnauthorized(rejected); return () => onUnauthorized(null); }, []);
  async function pair(url: string, code: string) {
    setLoading(true); setError('');
    try { if (!/^[A-Za-z0-9_-]{43}$/.test(code.trim())) throw new Error('Recopiez le code d’association à usage unique fourni par le PC.'); await accept(url, await call(url, '/v1/enroll', { code: code.trim() })); }
    catch (e) { setError(e instanceof Error && e.name !== 'TypeError' && e.name !== 'AbortError' ? e.message : localHttp ? 'Connexion impossible. Vérifiez que le téléphone et le PC sont sur le même réseau.' : 'Connexion HTTPS impossible. Vérifiez le réseau et installez le certificat SmartRoom.'); }
    finally { setLoading(false); }
  }
  return { grant, loading, restoring, associated: !!saved, error, pair, clear, rejected };
}
// An associated phone only has to wait: never ask for a new code while its access is being renewed.
export function ReconnectingScreen({ association }: { association: ReturnType<typeof useAssociation> }) {
  return <SafeAreaView style={s.page}><View style={[s.card, { alignItems: 'center' }]}><ActivityIndicator color={colors.green} size="large"/><Text accessibilityLiveRegion="polite" style={s.text}>Connexion à votre pièce…</Text>
    {!!association.error && <><Text accessibilityLiveRegion="polite" style={s.error}>{association.error}</Text><Pressable accessibilityRole="button" onPress={() => { void association.clear(); }}><Text style={s.label}>Dissocier ce téléphone</Text></Pressable></>}
  </View></SafeAreaView>;
}
export function PairingScreen({ association }: { association: ReturnType<typeof useAssociation> }) {
  const [url, setUrl] = useState(process.env.EXPO_PUBLIC_ENROLLMENT_URL || ''); const [code, setCode] = useState('');
  const [scanning, setScanning] = useState(false); const [manual, setManual] = useState(false); const [scanError, setScanError] = useState('');
  return <SafeAreaView style={s.page}><View style={s.card}><PrivacyNoticeButton/><Text style={s.title}>Votre pièce, en sécurité.</Text><Text style={s.text}>{localHttp ? 'Mode test local, connexion non chiffrée. Connectez le téléphone et le PC au même réseau.' : 'Scannez le QR code affiché par votre installation SmartRoom.'}</Text>
    {scanning && <QrScanner onUnknown={() => setScanError('Ce QR code ne vient pas de SmartRoom.')} onPairing={value => { setScanning(false); setScanError(''); setUrl(value.url); void association.pair(value.url, value.code); }}/>}
    {!!scanError && <Text accessibilityLiveRegion="polite" style={s.error}>{scanError}</Text>}
    {!!association.error && <Text accessibilityLiveRegion="polite" style={s.error}>{association.error}</Text>}
    <Pressable accessibilityRole="button" disabled={association.loading} style={s.button} onPress={() => { setScanError(''); setScanning(v => !v); }}><Text style={s.buttonText}>{association.loading ? 'Connexion…' : scanning ? 'Fermer l’appareil photo' : 'Scanner le QR code'}</Text></Pressable>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: manual }} onPress={() => setManual(v => !v)} style={s.link}><Text style={s.label}>{manual ? 'Masquer la saisie manuelle' : 'Saisir le code à la main'}</Text></Pressable>
    {manual && <><Text style={s.label}>{localHttp ? 'Adresse du service (test local)' : 'Adresse du service HTTPS'}</Text><TextInput accessibilityLabel="Adresse du service HTTPS" style={s.input} autoCapitalize="none" autoCorrect={false} value={url} onChangeText={setUrl} placeholder="https://192.168.x.x:8443"/>
    <Text style={s.label}>Code à usage unique</Text><TextInput accessibilityLabel="Code d’association" style={s.input} secureTextEntry autoCapitalize="none" autoCorrect={false} value={code} onChangeText={setCode}/>
    <Pressable accessibilityRole="button" disabled={association.loading} style={s.button} onPress={() => { const value = code; setCode(''); void association.pair(url, value); }}><Text style={s.buttonText}>{association.loading ? 'Connexion…' : 'Associer ma pièce'}</Text></Pressable></>}
    <Text style={s.hint}>Le code expire après 10 minutes. Les accès sont renouvelés automatiquement et peuvent être révoqués depuis le PC.</Text>
  </View></SafeAreaView>;
}
const s = StyleSheet.create({ page: { flex: 1, backgroundColor: colors.bg, justifyContent: 'center', padding: 24 }, card: { margin: 24, gap: 14 }, title: { color: colors.text, fontSize: 29, fontWeight: '700' }, text: { color: colors.muted, lineHeight: 22 }, label: { color: colors.text, fontWeight: '600' }, link: { minHeight: 44, justifyContent: 'center', alignItems: 'center' }, input: { backgroundColor: '#fff', borderColor: '#DCE3D4', borderWidth: 1, borderRadius: 14, padding: 14, color: colors.text }, button: { backgroundColor: colors.green, borderRadius: 14, padding: 16, alignItems: 'center' }, buttonText: { color: '#fff', fontWeight: '700' }, error: { color: '#9D352B' }, hint: { color: colors.muted, fontSize: 12, lineHeight: 18 } });
