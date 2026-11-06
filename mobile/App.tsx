import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import mqtt, { MqttClient } from 'mqtt';
import { mqttUrl, topicPrefix } from './src/config';

export default function App() {
  const client = useRef<MqttClient | null>(null);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [status, setStatus] = useState('Connexion…');
  const [ready, setReady] = useState(false);
  const [lastError, setLastError] = useState('');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState('Aucun test effectué');
  const [localResult, setLocalResult] = useState('');
  const localPending = useRef<string | null>(null);
  const localTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localTopic = useRef(`${topicPrefix}/mobile-check/${Math.random().toString(16).slice(2)}`);

  useEffect(() => {
    const clearPending = () => {
      if (localTimer.current) clearTimeout(localTimer.current);
      if (localPending.current) setLocalResult('Test broker interrompu : connexion perdue');
      localPending.current = null;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (pending.current) setResult('Test interrompu : connexion perdue');
      pending.current = null;
      setTesting(false);
    };
    const connection = mqtt.connect(mqttUrl, {
      clientId: `sr-mobile-${Math.random().toString(16).slice(2, 10)}`,
      clean: true, connectTimeout: 10000, reconnectPeriod: 3000,
      protocolVersion: 4,
    });
    client.current = connection;
    connection.on('connect', () => {
      setLastError('');
      setStatus('Broker connecté · abonnement…');
      connection.subscribe([`${topicPrefix}/probe/ack`, localTopic.current], { qos: 1 }, (error, grants) => {
        if (error || !grants?.length || grants.some(g => Number(g.qos) === 128)) {
          setReady(false); setStatus('Abonnement refusé'); return;
        }
        setReady(true); setStatus(mqttUrl.startsWith('wss:') ? 'Broker connecté via WSS' : 'Broker local connecté via WS');
      });
    });
    connection.on('message', (topic, payload, packet) => {
      if (packet.retain) return;
      if (topic === localTopic.current && localPending.current && payload.toString() === localPending.current) {
        if (localTimer.current) clearTimeout(localTimer.current);
        localPending.current = null;
        setLocalResult('Téléphone ↔ broker confirmé (sans Wokwi)');
        return;
      }
      if (topic !== `${topicPrefix}/probe/ack`) return;
      if (!pending.current || payload.toString() !== pending.current) return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      pending.current = null;
      setTesting(false);
      setResult('Échange confirmé : téléphone → ESP32 → téléphone');
    });
    connection.on('error', (error) => {
      setLastError(error.message || 'Erreur réseau MQTT sans détail');
      setStatus('Erreur MQTT · nouvelle tentative…');
    });
    connection.on('offline', () => { setReady(false); });
    connection.on('close', () => {
      setReady(false); setStatus('Déconnecté · reconnexion…'); clearPending();
    });
    return () => {
      if (timer.current) clearTimeout(timer.current);
      if (localTimer.current) clearTimeout(localTimer.current);
      localPending.current = null;
      pending.current = null;
      connection.removeAllListeners();
      connection.end(true);
      client.current = null;
    };
  }, []);

  function testLocal() {
    if (!ready || !client.current?.connected || localPending.current) return;
    const nonce = `local-${Date.now()}-${Math.random()}`;
    localPending.current = nonce;
    setLocalResult('Vérification téléphone ↔ broker…');
    localTimer.current = setTimeout(() => {
      localPending.current = null; setLocalResult('Pas de retour du broker après 10 secondes');
    }, 10000);
    client.current.publish(localTopic.current, nonce, { qos: 1, retain: false });
  }

  function testExchange() {
    if (!ready || !client.current?.connected || pending.current) return;
    const nonce = `probe-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
    pending.current = nonce;
    setTesting(true);
    setResult('En attente de la réponse ESP32…');
    timer.current = setTimeout(() => {
      pending.current = null; timer.current = null; setTesting(false);
      setResult('Aucune réponse ESP32 après 10 secondes. Vérifier Wokwi et le topic.');
    }, 10000);
    client.current.publish(`${topicPrefix}/probe/ping`, nonce, { qos: 1, retain: false }, error => {
      if (!error || pending.current !== nonce) return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null; pending.current = null; setTesting(false);
      setResult('Échec de publication du message');
    });
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      <View style={styles.content}>
        <Text style={styles.eyebrow}>PROJET MOBILE · IOT</Text>
        <Text style={styles.title}>SmartRoom</Text>
        <Text style={styles.subtitle}>Test de connexion MQTT</Text>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{status}</Text>
          <Text style={styles.body}>{mqttUrl}</Text>
          {!!lastError && <Text selectable style={styles.result}>Dernière erreur : {lastError}</Text>}
          <Text style={styles.body}>Topic : {topicPrefix}</Text>
          <Pressable accessibilityRole="button" disabled={!ready} onPress={testLocal}
            style={[styles.button, !ready && styles.disabled]}>
            <Text style={styles.buttonText}>Tester le broker seul</Text>
          </Pressable>
          {!!localResult && <Text accessibilityLiveRegion="polite" style={styles.result}>{localResult}</Text>}
          <Pressable accessibilityRole="button" disabled={!ready || testing} onPress={testExchange}
            style={[styles.button, (!ready || testing) && styles.disabled]}>
            <Text style={styles.buttonText}>{testing ? 'Test en cours…' : 'Tester l’échange avec Wokwi'}</Text>
          </Pressable>
          <Text accessibilityLiveRegion="polite" style={styles.result}>{result}</Text>
        </View>
        <Text style={styles.footer}>Broker connecté ne signifie pas ESP32 joignable. Le test attend sa réponse.</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#102924' },
  content: { flex: 1, justifyContent: 'center', padding: 24, maxWidth: 600, width: '100%', alignSelf: 'center' },
  eyebrow: { color: '#91c9ac', fontSize: 12, letterSpacing: 2, marginBottom: 18 },
  title: { color: '#ffffff', fontSize: 44, fontWeight: '700' },
  subtitle: { color: '#c2d8cf', fontSize: 19, marginTop: 8, marginBottom: 28 },
  card: { backgroundColor: '#1d3b32', borderRadius: 20, padding: 20, gap: 14 },
  cardTitle: { color: '#ffffff', fontSize: 20, fontWeight: '600' },
  body: { color: '#c2d8cf', fontSize: 14, lineHeight: 22 },
  button: { backgroundColor: '#a5e4bf', padding: 16, borderRadius: 12 },
  disabled: { opacity: 0.4 },
  buttonText: { color: '#102924', fontWeight: '700', textAlign: 'center' },
  result: { color: '#f5ca83', fontSize: 16, lineHeight: 24 },
  footer: { color: '#91aa9f', fontSize: 14, lineHeight: 22, marginTop: 24 },
});
