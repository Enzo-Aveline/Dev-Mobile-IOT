import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import mqtt, { type MqttClient } from 'mqtt';
import { roomId, deviceId } from './config';
import type { Grant } from './security';
import { mqttOptions } from './mqttOptions';
import { readLastState, saveLastState } from './lastState';
import { type Automation, type Confirmation, validAutomation } from './types';

type Sample<T> = { value: T; receivedAt: number; epoch: number };
const CONNECT_GRACE_MS = 10000; // Below this delay, a missing connection is a normal (re)connection.
const OFFLINE_CONFIRM_MS = 3000; // Renewing the card access closes its connection for a moment.
const LATENCY_SAMPLES = 20;
// Two different failures: 'service' = broker or network unreachable, 'card' = the broker answers but the card does not.
export type Link = 'live' | 'connecting' | 'service' | 'card';
export const linkLabels: Record<Link, string> = { live: 'Pièce connectée', connecting: 'Connexion…', service: 'Service injoignable', card: 'Carte hors ligne' };
type Device = 'large' | 'small' | 'heating';
export function useRoom(grant: Grant | null, rejected: () => void) {
  const topicPrefix = grant?.client.prefix || '';
  const mqttUrl = grant?.mqtt.wssUrl || '';
  const connection = useRef<MqttClient | null>(null);
  const epoch = useRef(0);
  const [session, setSession] = useState(0);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState('Connexion à votre pièce…');
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [connectingSince, setConnectingSince] = useState(Date.now());
  const wasLive = useRef(false);
  const [reading, setReading] = useState<Sample<{ temperature: number; humidity: number }> | null>(null);
  const [light, setLight] = useState<Sample<{ lux: number | null; valid: boolean; estimated: boolean }> | null>(null);
  const [motion, setMotion] = useState<Sample<boolean> | null>(null);
  const [automation, setAutomation] = useState<Sample<Automation> | null>(null);
  const [messages, setMessages] = useState<Partial<Record<Device, string>>>({});
  const [busy, setBusy] = useState<Partial<Record<Device, boolean>>>({});
  const pending = useRef<Partial<Record<Device, { desired: boolean; sentAt: number; timer: ReturnType<typeof setTimeout> }>>>({});
  const [cardStatus, setCardStatus] = useState<{ online: boolean; at: number } | null>(null);
  const [testMessage, setTestMessage] = useState('');
  const [testing, setTesting] = useState(false);
  const probe = useRef<{ topic: string; id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const samples = useRef<{ qos: 0 | 1; sentAt: number; values: number[] } | null>(null);
  useEffect(() => { let active = true; void readLastState().then(last => {
    if (!active || !last) return;
    // Epoch -1 never matches a connection: this state is displayed as old, never as live.
    setAutomation(v => v || { value: last.automation, receivedAt: last.at, epoch: -1 });
    if (last.reading) { const value = last.reading; setReading(v => v || { value, receivedAt: last.at, epoch: -1 }); }
  }); return () => { active = false; }; }, []);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    let previous = AppState.currentState;
    const sub = AppState.addEventListener('change', next => {
      if (previous !== 'active' && next === 'active') { const at = Date.now(); setNow(at); setConnectingSince(at); setReady(false); setSession(s => s + 1); }
      previous = next;
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!grant) { setReady(false); return; }
    let active = true;
    const clearPending = () => {
      for (const key of Object.keys(pending.current) as Device[]) {
        clearTimeout(pending.current[key]!.timer);
        setMessages(m => ({ ...m, [key]: 'Connexion interrompue. Vérifiez l’état avant de réessayer.' }));
      }
      pending.current = {}; setBusy({}); samples.current = null;
      if (probe.current) { clearTimeout(probe.current.timer); probe.current = null; setTesting(false); setTestMessage('Test interrompu par la déconnexion.'); }
    };
    setReady(false); setStatus('Connexion à votre pièce…');
    const client = mqtt.connect(mqttUrl, { ...mqttOptions(grant.mqtt.clientId), username: grant.mqtt.username, password: grant.mqtt.password });
    connection.current = client;
    client.on('connect', () => {
      epoch.current++; setReady(false); setCardStatus(null); setError(''); setStatus('Connexion au service établie…');
      const topics = ['automation/state','sensors/room','sensors/presence','sensors/light','probe/ack','device/status'].map(t => `${topicPrefix}/${t}`);
      client.subscribe(topics, { qos: 1 }, (err, grants) => {
        if (!active || !client.connected) return;
        if (err || grants?.length !== topics.length || grants.some(g => Number(g.qos) === 128)) {
          setStatus('Connexion aux équipements impossible'); setError(err?.message || 'Abonnement refusé par le service.'); return;
        }
        setReady(true); setStatus('Service connecté');
      });
    });
    client.on('message', (topic, payload, packet) => {
      if (!active) return;
      const at = Date.now();
      // The only retained message accepted: the broker keeps the last known presence of the card.
      if (topic === `${topicPrefix}/device/status`) {
        const value = payload.toString();
        if (value === 'online' || value === 'offline') { setNow(at); setCardStatus({ online: value === 'online', at }); }
        return;
      }
      if (packet.retain) return;
      setNow(at);
      if (probe.current?.topic === topic && probe.current.id === payload.toString()) {
        clearTimeout(probe.current.timer);
        const run = samples.current;
        if (run) {
          run.values.push(at - run.sentAt); probe.current = null;
          if (run.values.length < LATENCY_SAMPLES) { setTestMessage(`Mesure ${run.values.length} sur ${LATENCY_SAMPLES}…`); sendSample(); return; }
          samples.current = null; setTesting(false);
          const sorted = [...run.values].sort((a, b) => a - b), middle = LATENCY_SAMPLES / 2;
          setTestMessage(`QoS ${run.qos}, ${LATENCY_SAMPLES} allers-retours app → carte → app : médiane ${Math.round((sorted[middle - 1] + sorted[middle]) / 2)} ms, minimum ${sorted[0]} ms, maximum ${sorted[LATENCY_SAMPLES - 1]} ms.`);
          return;
        }
        setTestMessage('Votre carte répond. La liaison avec la pièce fonctionne.');
        probe.current = null; setTesting(false); return;
      }
      let v; try { v = JSON.parse(payload.toString()); } catch { return; }
      const sample = <T,>(value: T): Sample<T> => ({ value, receivedAt: at, epoch: epoch.current });
      if (topic === `${topicPrefix}/sensors/room`) {
        if (v && typeof v.temperature === 'number' && Number.isFinite(v.temperature) && v.temperature >= -40 && v.temperature <= 80 &&
            typeof v.humidity === 'number' && Number.isFinite(v.humidity) && v.humidity >= 0 && v.humidity <= 100) setReading(sample({ temperature: v.temperature, humidity: v.humidity }));
        return;
      }
      if (!v || v.version !== 1 || v.room !== roomId || v.device !== deviceId || !Number.isInteger(v.uptimeMs) || v.uptimeMs < 0 || v.uptimeMs > 0xffffffff) return;
      if (topic.endsWith('/automation/state') && validAutomation(v)) {
        setAutomation(sample(v));
        for (const key of ['large','small','heating'] as Device[]) {
          const request = pending.current[key];
          if (request && request.desired === v[key]) {
            clearTimeout(request.timer); delete pending.current[key];
            setBusy(b => ({ ...b, [key]: false })); setMessages(m => ({ ...m, [key]: `État confirmé par la carte en ${((at - request.sentAt) / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} s` }));
          }
        }
      } else if (topic.endsWith('/presence') && typeof v.motion === 'boolean') setMotion(sample(v.motion));
      else if (topic.endsWith('/light') && typeof v.valid === 'boolean' &&
        (v.valid ? typeof v.lux === 'number' && Number.isFinite(v.lux) && v.lux >= 0.1 && v.lux <= 100000 : v.lux === null)) setLight(sample({ lux: v.lux, valid: v.valid, estimated: v.estimated === true }));
    });
    client.on('error', err => { if ((err as Error & { code?: number }).code === 5) rejected(); setError(err.message); setStatus('Connexion en cours de reprise…'); });
    client.on('reconnect', () => { setReady(false); setStatus('Reconnexion au service…'); });
    client.on('close', () => { setReady(false); setStatus('Connexion interrompue'); clearPending(); });
    client.on('offline', () => setReady(false));
    return () => { active = false; clearPending(); client.removeAllListeners(); client.end(true); connection.current = null; };
  }, [session, grant]);
  const fresh = (sample: Sample<unknown> | null) => !!sample && ready && sample.epoch === epoch.current && now - sample.receivedAt <= 20000;
  const cardOffline = ready && !!cardStatus && !cardStatus.online && now - cardStatus.at >= OFFLINE_CONFIRM_MS &&
    (!automation || automation.epoch !== epoch.current || automation.receivedAt <= cardStatus.at);
  const live = fresh(automation) && !cardOffline;
  const savedAt = useRef(0);
  useEffect(() => {
    if (!live || !automation || Date.now() - savedAt.current < 30000) return;
    savedAt.current = Date.now();
    void saveLastState({ at: automation.receivedAt, automation: automation.value, reading: reading?.value || null });
  }, [live, automation, reading]);
  // Restart the delay only after a working connection, so repeated failures are still reported.
  useEffect(() => {
    if (wasLive.current && !live && !ready) { const at = Date.now(); setNow(at); setConnectingSince(at); }
    wasLive.current = live;
  }, [live, ready]);
  const associated = !!grant;
  useEffect(() => { if (associated) { const at = Date.now(); setNow(at); setConnectingSince(at); } }, [associated]);
  const connecting = !live && !cardOffline && now - connectingSince < CONNECT_GRACE_MS;
  const link: Link = live ? 'live' : cardOffline ? 'card' : connecting ? 'connecting' : ready ? 'card' : 'service';
  function command(device: Device, on: boolean) {
    const client = connection.current;
    if (!client?.connected || !ready || !live || pending.current[device]) return;
    setBusy(b => ({ ...b, [device]: true })); setMessages(m => ({ ...m, [device]: 'En attente de la carte…' }));
    const fail = (message: string) => { delete pending.current[device]; setBusy(b => ({ ...b, [device]: false })); setMessages(m => ({ ...m, [device]: message })); };
    const request = { desired: on, sentAt: Date.now(), timer: setTimeout(() => fail('Pas de confirmation. Vérifiez la connexion de la carte.'), 10000) };
    pending.current[device] = request;
    const suffix = { large: 'led/set', small: 'lamp/small/set', heating: 'heating/set' }[device];
    client.publish(`${topicPrefix}/${suffix}`, JSON.stringify({ on }), { qos: 1, retain: false }, err => {
      if (err && pending.current[device] === request) { clearTimeout(request.timer); fail('Envoi impossible. Réessayez après reconnexion.'); }
    });
  }
  function test(serviceOnly = false) {
    if (!ready || !connection.current || probe.current) return;
    if (serviceOnly) {
      // A subscription answer (SUBACK) proves that the broker responds, even with the card offline.
      const sentAt = Date.now(); setTesting(true); setTestMessage('Vérification en cours…');
      connection.current.subscribe(`${topicPrefix}/device/status`, { qos: 1 }, err => {
        setTesting(false); setTestMessage(err ? 'Le service ne répond pas.' : `Le service répond en ${Date.now() - sentAt} ms.`);
      });
      return;
    }
    const id = `probe-${Date.now()}-${Math.random().toString(16).slice(2,8)}`;
    setTesting(true); setTestMessage('Vérification en cours…');
    probe.current = { id, topic: `${topicPrefix}/probe/ack`, timer: setTimeout(() => {
      probe.current = null; setTesting(false); setTestMessage('Aucune réponse après 10 secondes. Vérifiez la carte et le réseau.');
    }, 10000) };
    connection.current.publish(`${topicPrefix}/probe/ping`, id, { qos: 1, retain: false });
  }
  function sendSample() {
    const run = samples.current, client = connection.current;
    if (!run || !client) return;
    const id = `probe-${Date.now()}-${Math.random().toString(16).slice(2,8)}`;
    probe.current = { id, topic: `${topicPrefix}/probe/ack`, timer: setTimeout(() => {
      const received = samples.current?.values.length ?? 0;
      probe.current = null; samples.current = null; setTesting(false);
      setTestMessage(`Mesure arrêtée : pas de réponse après 10 secondes (${received} reçues sur ${LATENCY_SAMPLES}).`);
    }, 10000) };
    run.sentAt = Date.now();
    client.publish(`${topicPrefix}/probe/ping`, id, { qos: run.qos, retain: false });
  }
  function measure(qos: 0 | 1) {
    if (!ready || !connection.current || probe.current) return;
    samples.current = { qos, sentAt: 0, values: [] };
    setTesting(true); setTestMessage('Mesure en cours…'); sendSample();
  }
  function confirm(result: Confirmation) {
    if (validAutomation(result.state) && result.state.room === roomId && result.state.device === deviceId) {
      setAutomation({ value: result.state, receivedAt: Date.now(), epoch: epoch.current }); setNow(Date.now());
    }
  }
  return { ready, status, error, now, mqttUrl, reading, light, motion, automation, live, link, fresh, command, busy, messages,
    test, measure, testMessage, testing, confirm, reconnect: () => { const at = Date.now(); setNow(at); setConnectingSince(at); setReady(false); setSession(s => s + 1); } };
}
export type RoomConnection = ReturnType<typeof useRoom>;
