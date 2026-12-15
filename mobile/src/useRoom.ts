import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import mqtt, { type MqttClient } from 'mqtt';
import { roomId, deviceId } from './config';
import type { Grant } from './security';
import { mqttOptions } from './mqttOptions';
import { type Automation, type Confirmation, validAutomation } from './types';

type Sample<T> = { value: T; receivedAt: number; epoch: number };
const CONNECT_GRACE_MS = 10000; // Below this delay, a missing connection is a normal (re)connection.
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
  const pending = useRef<Partial<Record<Device, { desired: boolean; timer: ReturnType<typeof setTimeout> }>>>({});
  const [testMessage, setTestMessage] = useState('');
  const [testing, setTesting] = useState(false);
  const probe = useRef<{ topic: string; id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const localTopic = useRef(`${topicPrefix}/mobile-check/${Math.random().toString(16).slice(2)}`);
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
    localTopic.current = `${topicPrefix}/mobile-check/${grant.mqtt.username}`;
    let active = true;
    const clearPending = () => {
      for (const key of Object.keys(pending.current) as Device[]) {
        clearTimeout(pending.current[key]!.timer);
        setMessages(m => ({ ...m, [key]: 'Connexion interrompue. Vérifiez l’état avant de réessayer.' }));
      }
      pending.current = {}; setBusy({});
      if (probe.current) { clearTimeout(probe.current.timer); probe.current = null; setTesting(false); setTestMessage('Test interrompu par la déconnexion.'); }
    };
    setReady(false); setStatus('Connexion à votre pièce…');
    const client = mqtt.connect(mqttUrl, { ...mqttOptions(grant.mqtt.clientId), username: grant.mqtt.username, password: grant.mqtt.password });
    connection.current = client;
    client.on('connect', () => {
      epoch.current++; setReady(false); setError(''); setStatus('Connexion au service établie…');
      const topics = ['automation/state','sensors/room','sensors/presence','sensors/light','probe/ack'].map(t => `${topicPrefix}/${t}`);
      topics.push(localTopic.current);
      client.subscribe(topics, { qos: 1 }, (err, grants) => {
        if (!active || !client.connected) return;
        if (err || grants?.length !== topics.length || grants.some(g => Number(g.qos) === 128)) {
          setStatus('Connexion aux équipements impossible'); setError(err?.message || 'Abonnement refusé par le service.'); return;
        }
        setReady(true); setStatus('Service connecté');
      });
    });
    client.on('message', (topic, payload, packet) => {
      if (!active || packet.retain) return;
      const at = Date.now(); setNow(at);
      if (probe.current?.topic === topic && probe.current.id === payload.toString()) {
        clearTimeout(probe.current.timer); setTestMessage(topic === localTopic.current ? 'Le service de connexion répond.' : 'Votre carte répond. La liaison avec la pièce fonctionne.');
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
            setBusy(b => ({ ...b, [key]: false })); setMessages(m => ({ ...m, [key]: 'État confirmé par la carte' }));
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
  const live = fresh(automation);
  // Restart the delay only after a working connection, so repeated failures are still reported.
  useEffect(() => {
    if (wasLive.current && !live && !ready) { const at = Date.now(); setNow(at); setConnectingSince(at); }
    wasLive.current = live;
  }, [live, ready]);
  const associated = !!grant;
  useEffect(() => { if (associated) { const at = Date.now(); setNow(at); setConnectingSince(at); } }, [associated]);
  const connecting = !live && now - connectingSince < CONNECT_GRACE_MS;
  function command(device: Device, on: boolean) {
    const client = connection.current;
    if (!client?.connected || !ready || !live || pending.current[device]) return;
    setBusy(b => ({ ...b, [device]: true })); setMessages(m => ({ ...m, [device]: 'En attente de la carte…' }));
    const fail = (message: string) => { delete pending.current[device]; setBusy(b => ({ ...b, [device]: false })); setMessages(m => ({ ...m, [device]: message })); };
    const request = { desired: on, timer: setTimeout(() => fail('Pas de confirmation. Vérifiez la connexion de la carte.'), 10000) };
    pending.current[device] = request;
    const suffix = { large: 'led/set', small: 'lamp/small/set', heating: 'heating/set' }[device];
    client.publish(`${topicPrefix}/${suffix}`, JSON.stringify({ on }), { qos: 1, retain: false }, err => {
      if (err && pending.current[device] === request) { clearTimeout(request.timer); fail('Envoi impossible. Réessayez après reconnexion.'); }
    });
  }
  function test(serviceOnly = false) {
    if (!ready || !connection.current || probe.current) return;
    const id = `probe-${Date.now()}-${Math.random().toString(16).slice(2,8)}`;
    setTesting(true); setTestMessage('Vérification en cours…');
    probe.current = { id, topic: serviceOnly ? localTopic.current : `${topicPrefix}/probe/ack`, timer: setTimeout(() => {
      probe.current = null; setTesting(false); setTestMessage('Aucune réponse après 10 secondes. Vérifiez la carte et le réseau.');
    }, 10000) };
    connection.current.publish(serviceOnly ? localTopic.current : `${topicPrefix}/probe/ping`, id, { qos: 1, retain: false });
  }
  function confirm(result: Confirmation) {
    if (validAutomation(result.state) && result.state.room === roomId && result.state.device === deviceId) {
      setAutomation({ value: result.state, receivedAt: Date.now(), epoch: epoch.current }); setNow(Date.now());
    }
  }
  return { ready, status, error, now, mqttUrl, reading, light, motion, automation, live, connecting, fresh, command, busy, messages,
    test, testMessage, testing, confirm, reconnect: () => { const at = Date.now(); setNow(at); setConnectingSince(at); setReady(false); setSession(s => s + 1); } };
}
export type RoomConnection = ReturnType<typeof useRoom>;
