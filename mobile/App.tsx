import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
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

  const [led, setLed] = useState<boolean | null>(null);
  const [ledRetained, setLedRetained] = useState(false);
  const [reading, setReading] = useState<{ temperature: number; humidity: number; receivedAt: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [diagnostics, setDiagnostics] = useState(false);
  const stale = !!reading && (!ready || now - reading.receivedAt > 20000);

  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 2000);
    return () => clearInterval(clock);
  }, []);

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
      const topics = [`${topicPrefix}/probe/ack`, localTopic.current, `${topicPrefix}/led/state`, `${topicPrefix}/sensors/room`];
      connection.subscribe(topics, { qos: 1 }, (error, grants) => {
        if (error || grants?.length !== topics.length || grants.some(g => Number(g.qos) === 128)) {
          setReady(false); setStatus('Abonnement refusé'); return;
        }
        setReady(true); setStatus(mqttUrl.startsWith('wss:') ? 'Broker connecté via WSS' : 'Broker local connecté via WS');
      });
    });
    connection.on('message', (topic, payload, packet) => {
      if (topic === `${topicPrefix}/led/state`) {
        try {
          const value = JSON.parse(payload.toString());
          if (value && typeof value.on === 'boolean') {
            setLed(value.on); setLedRetained(packet.retain);
          }
        } catch { /* Ignorer les messages invalides. */ }
        return;
      }
      if (topic === `${topicPrefix}/sensors/room` && !packet.retain) {
        try {
          const value = JSON.parse(payload.toString());
          if (value && typeof value.temperature === 'number' && Number.isFinite(value.temperature) &&
              value.temperature >= -40 && value.temperature <= 80 &&
              typeof value.humidity === 'number' && Number.isFinite(value.humidity) &&
              value.humidity >= 0 && value.humidity <= 100) {
            const receivedAt = Date.now();
            setNow(receivedAt);
            setReading({ temperature: value.temperature, humidity: value.humidity, receivedAt });
          }
        } catch { /* Une mesure invalide ne remplace pas la dernière lecture. */ }
        return;
      }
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
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Text style={styles.eyebrow}>MA PIÈCE CONNECTÉE</Text>
          <Text style={styles.title}>SmartRoom</Text>
          <Text style={styles.subtitle}>Un regard sur votre intérieur.</Text>
        </View>

        <View style={styles.connection} accessibilityLiveRegion="polite">
          <View style={[styles.dot, { backgroundColor: ready ? '#a5e4bf' : '#f5ca83' }]} />
          <View style={styles.flex}>
            <Text style={styles.cardTitle}>{ready ? 'Broker connecté' : status}</Text>
            <Text style={styles.caption}>{ready ? 'Liaison MQTT établie' : 'Connexion au service en cours'}</Text>
          </View>
        </View>
        {!!lastError && <Text selectable style={styles.warning}>Connexion : {lastError}</Text>}

        <View style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.label}>ÉCLAIRAGE</Text>
            <Text style={styles.symbol}>◉</Text>
          </View>
          <Text style={styles.ledValue}>{led === null ? 'En attente' : led ? 'Allumée' : 'Éteinte'}</Text>
          <Text style={styles.caption}>{led === null ? 'Aucun état reçu de l’objet' : !ready ? 'Dernier état connu · broker déconnecté' : ledRetained ? 'Dernier état mémorisé par le broker' : 'Dernier état publié par l’objet'}</Text>
          <View style={styles.separator} />
          <Text style={styles.body}>État reçu de la LED de votre pièce.</Text>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Ambiance</Text>
          <Text style={[styles.caption, stale && styles.warning]}>{reading ? stale ? 'Données anciennes' : 'Mesures récentes' : 'En attente de mesures'}</Text>
        </View>
        <View style={styles.metrics}>
          <View style={[styles.metric, stale && styles.stale]}>
            <Text style={styles.label}>TEMPÉRATURE</Text>
            <Text style={styles.metricValue}>{reading ? reading.temperature.toFixed(1) : '—'}<Text style={styles.unit}> °C</Text></Text>
            <Text style={styles.caption}>Capteur DHT22</Text>
          </View>
          <View style={[styles.metric, stale && styles.stale]}>
            <Text style={styles.label}>HUMIDITÉ</Text>
            <Text style={styles.metricValue}>{reading ? reading.humidity.toFixed(0) : '—'}<Text style={styles.unit}> %</Text></Text>
            <Text style={styles.caption}>Humidité relative</Text>
          </View>
        </View>
        <Text style={styles.footer}>{reading ? `Dernière réception à ${new Date(reading.receivedAt).toLocaleTimeString('fr-FR')}` : 'Les valeurs apparaîtront dès la première mesure reçue.'}</Text>
        {stale && <Text style={styles.warning}>Aucune mesure récente. Vérifiez que la simulation fonctionne.</Text>}

        <Pressable accessibilityRole="button" accessibilityState={{ expanded: diagnostics }} onPress={() => setDiagnostics(!diagnostics)} style={styles.diagnosticToggle}>
          <Text style={styles.link}>{diagnostics ? 'Masquer le diagnostic' : 'Diagnostic de connexion'}</Text>
        </Pressable>
        {diagnostics && <View style={styles.card}>
          <Text style={styles.cardTitle}>Connexion et tests</Text>
          <Text selectable style={styles.caption}>{mqttUrl}</Text>
          <Text selectable style={styles.caption}>Topic : {topicPrefix}</Text>
          <Pressable accessibilityRole="button" disabled={!ready} onPress={testLocal} style={[styles.button, !ready && styles.disabled]}>
            <Text style={styles.buttonText}>Tester le broker seul</Text>
          </Pressable>
          {!!localResult && <Text accessibilityLiveRegion="polite" style={styles.body}>{localResult}</Text>}
          <Pressable accessibilityRole="button" disabled={!ready || testing} onPress={testExchange} style={[styles.button, (!ready || testing) && styles.disabled]}>
            <Text style={styles.buttonText}>{testing ? 'Test en cours…' : 'Tester l’échange avec Wokwi'}</Text>
          </Pressable>
          <Text accessibilityLiveRegion="polite" style={styles.body}>{result}</Text>
          <Text style={styles.caption}>La connexion au broker ne garantit pas que l’objet est joignable.</Text>
        </View>}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#102924' },
  content: { paddingHorizontal: 22, paddingTop: 28, paddingBottom: 40, maxWidth: 620, width: '100%', alignSelf: 'center', gap: 18 },
  header: { marginBottom: 6 },
  eyebrow: { color: '#a5e4bf', fontSize: 11, letterSpacing: 2, marginBottom: 10 },
  title: { color: '#f6faf5', fontSize: 40, fontWeight: '700', letterSpacing: -1 },
  subtitle: { color: '#bbcec5', fontSize: 16, marginTop: 8 },
  connection: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18, borderRadius: 18, backgroundColor: '#1b382f' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  flex: { flex: 1, gap: 4 },
  card: { backgroundColor: '#1b382f', borderRadius: 22, padding: 22, gap: 14, borderWidth: 1, borderColor: '#2e4b3f' },
  cardTitle: { color: '#f6faf5', fontSize: 17, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { color: '#b7d2c2', fontSize: 11, fontWeight: '600', letterSpacing: 1 },
  symbol: { color: '#a5e4bf', fontSize: 25 },
  ledValue: { color: '#f6faf5', fontSize: 32, fontWeight: '600' },
  separator: { height: 1, backgroundColor: '#345044', marginVertical: 2 },
  body: { color: '#cadbd1', fontSize: 14, lineHeight: 22 },
  caption: { color: '#b3c8bb', fontSize: 12, lineHeight: 18 },
  sectionHeader: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 6 },
  sectionTitle: { color: '#f6faf5', fontSize: 21, fontWeight: '600' },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  metric: { flexGrow: 1, flexBasis: 145, padding: 18, gap: 14, borderRadius: 20, backgroundColor: '#234337' },
  metricValue: { color: '#f6faf5', fontSize: 32, fontWeight: '600', fontVariant: ['tabular-nums'] },
  unit: { color: '#b7d2c2', fontSize: 18, fontWeight: '400' },
  stale: { borderWidth: 1, borderColor: '#a28755' },
  footer: { color: '#b3c8bb', fontSize: 12, lineHeight: 18 },
  warning: { color: '#f5ca83', fontSize: 13, lineHeight: 20 },
  diagnosticToggle: { paddingVertical: 14, minHeight: 48 },
  link: { color: '#a5e4bf', fontSize: 14, textDecorationLine: 'underline' },
  button: { backgroundColor: '#a5e4bf', padding: 16, borderRadius: 12, minHeight: 48, justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  buttonText: { color: '#102924', fontWeight: '700', textAlign: 'center', fontSize: 14 },
});
