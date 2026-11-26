import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import mqtt, { MqttClient } from 'mqtt';
import { mqttUrl, topicPrefix, roomId, deviceId } from './src/config';
import { History } from './src/History';
import { mqttOptions } from './src/mqttOptions';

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
  const [smallLed, setSmallLed] = useState<boolean | null>(null);
  const [smallRetained, setSmallRetained] = useState(false);
  const [lampMessages, setLampMessages] = useState<Record<string, string>>({});
  const lampPending = useRef<Record<string, { desired: boolean; timer: ReturnType<typeof setTimeout> }>>({});
  const lampTopics = { large: 'led', small: 'lamp/small' } as const;

  const [reading, setReading] = useState<{ temperature: number; humidity: number; receivedAt: number } | null>(null);
  const connectionEpoch = useRef(0);
  const [presence, setPresence] = useState<{ motion: boolean; receivedAt: number; epoch: number } | null>(null);
  const [light, setLight] = useState<{ lux: number | null; valid: boolean; receivedAt: number; epoch: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [diagnostics, setDiagnostics] = useState(false);
  const [session, setSession] = useState(0);
  const [readingInSession, setReadingInSession] = useState(false);
  const stale = !!reading && (!ready || !readingInSession || now - reading.receivedAt > 20000);
  const presenceStale = !!presence && (!ready || presence.epoch !== connectionEpoch.current || now - presence.receivedAt > 20000);
  const lightStale = !!light && (!ready || light.epoch !== connectionEpoch.current || now - light.receivedAt > 20000);

  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 2000);
    return () => clearInterval(clock);
  }, []);

  useEffect(() => {
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener('change', next => {
      if (previous !== 'active' && next === 'active') {
        setNow(Date.now());
        setReady(false);
        setReadingInSession(false);
        setSession(value => value + 1);
      }
      previous = next;
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    let active = true;
    setReady(false);
    setReadingInSession(false);
    setStatus('Connexion…');
    const clearPending = () => {
      if (localTimer.current) clearTimeout(localTimer.current);
      localTimer.current = null;
      if (localPending.current) setLocalResult('Test broker interrompu : connexion perdue');
      localPending.current = null;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (pending.current) setResult('Test interrompu : connexion perdue');
      pending.current = null;
      setTesting(false);
      for (const [lamp, request] of Object.entries(lampPending.current)) {
        clearTimeout(request.timer);
        setLampMessages(previous => ({ ...previous, [lamp]: 'Commande interrompue : connexion perdue' }));
      }
      lampPending.current = {};
    };
    const connection = mqtt.connect(mqttUrl, mqttOptions(`sr-mobile-${Math.random().toString(16).slice(2, 10)}`));
    client.current = connection;
    connection.on('connect', () => {
      connectionEpoch.current++;
      setReady(false);
      setReadingInSession(false);
      setLastError('');
      setStatus('Broker connecté · abonnement…');
      const topics = [`${topicPrefix}/probe/ack`, localTopic.current, `${topicPrefix}/led/state`, `${topicPrefix}/lamp/small/state`, `${topicPrefix}/sensors/room`, `${topicPrefix}/sensors/presence`, `${topicPrefix}/sensors/light`];
      connection.subscribe(topics, { qos: 1 }, (error, grants) => {
        if (!active || !connection.connected) return;
        if (error || grants?.length !== topics.length || grants.some(g => Number(g.qos) === 128)) {
          setReady(false);
          setStatus('Abonnement MQTT impossible');
          setLastError(error?.message || 'Les topics n’ont pas tous été acceptés par le broker');
          return;
        }
        setReady(true); setStatus(mqttUrl.startsWith('wss:') ? 'Broker connecté via WSS' : 'Broker local connecté via WS');
      });
    });
    connection.on('message', (topic, payload, packet) => {
      if (topic === `${topicPrefix}/sensors/presence` || topic === `${topicPrefix}/sensors/light`) {
        if (packet.retain) return;
        try {
          const value = JSON.parse(payload.toString());
          if (!value || value.version !== 1 || value.room !== roomId || value.device !== deviceId ||
              !Number.isInteger(value.uptimeMs) || value.uptimeMs < 0 || value.uptimeMs > 0xffffffff) return;
          const receivedAt = Date.now();
          if (topic.endsWith('/presence') && typeof value.motion === 'boolean') {
            setPresence({ motion: value.motion, receivedAt, epoch: connectionEpoch.current });
            setNow(receivedAt);
          } else if (topic.endsWith('/light') && typeof value.valid === 'boolean' &&
              (value.valid ? typeof value.lux === 'number' && Number.isFinite(value.lux) && value.lux >= 0.1 && value.lux <= 100000 : value.lux === null)) {
            setLight({ lux: value.lux, valid: value.valid, receivedAt, epoch: connectionEpoch.current });
            setNow(receivedAt);
          }
        } catch { /* Ignorer les nouvelles télémétries malformées. */ }
        return;
      }
      if (topic === `${topicPrefix}/led/state` || topic === `${topicPrefix}/lamp/small/state`) {
        const lamp = topic === `${topicPrefix}/led/state` ? 'large' : 'small';
        try {
          const value = JSON.parse(payload.toString());
          if (value && typeof value.on === 'boolean') {
            if (lamp === 'large') { setLed(value.on); setLedRetained(packet.retain); }
            else { setSmallLed(value.on); setSmallRetained(packet.retain); }
            const request = lampPending.current[lamp];
            if (request && !packet.retain && request.desired === value.on) {
              clearTimeout(request.timer);
              delete lampPending.current[lamp];
              setLampMessages(previous => ({ ...previous, [lamp]: 'État souhaité reçu de l’objet' }));
            }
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
            setReadingInSession(true);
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
    connection.on('reconnect', () => {
      setReady(false); setReadingInSession(false); setStatus('Reconnexion au broker…');
    });
    connection.on('offline', () => { setReady(false); setReadingInSession(false); });
    connection.on('close', () => {
      setReady(false); setStatus('Déconnecté · reconnexion…'); clearPending();
    });
    return () => {
      active = false;
      clearPending();
      connection.removeAllListeners();
      connection.end(true);
      client.current = null;
    };
  }, [session]);

  function setLamp(lamp: 'large' | 'small', desired: boolean) {
    if (!ready || !client.current?.connected || lampPending.current[lamp]) return;
    setLampMessages(previous => ({ ...previous, [lamp]: 'En attente de confirmation…' }));
    const request = { desired, timer: setTimeout(() => {
      delete lampPending.current[lamp];
      setLampMessages(previous => ({ ...previous, [lamp]: 'Aucune confirmation après 10 secondes. Vérifiez Wokwi.' }));
    }, 10000) };
    lampPending.current[lamp] = request;
    client.current.publish(`${topicPrefix}/${lampTopics[lamp]}/set`, JSON.stringify({ on: desired }),
      { qos: 1, retain: false }, error => {
        if (!error || lampPending.current[lamp] !== request) return;
        clearTimeout(request.timer);
        delete lampPending.current[lamp];
        setLampMessages(previous => ({ ...previous, [lamp]: 'Échec de l’envoi de la commande' }));
      });
  }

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
            <Text style={styles.caption}>{ready ? reading && !stale ? 'Mesures reçues de Wokwi' : 'En attente de mesures de Wokwi' : 'Connexion au service en cours'}</Text>
          </View>
        </View>
        {!!lastError && <Text selectable style={styles.warning}>Connexion : {lastError}</Text>}

        {([
          { id: 'large' as const, name: 'GRANDE LAMPE', value: led, retained: ledRetained },
          { id: 'small' as const, name: 'PETITE LAMPE', value: smallLed, retained: smallRetained },
        ]).map(lamp => <View style={styles.card} key={lamp.id}>
          <View style={styles.row}>
            <Text style={styles.label}>{lamp.name}</Text>
            <Text style={styles.symbol}>◉</Text>
          </View>
          <Text style={styles.ledValue}>{lamp.value === null ? 'En attente' : lamp.value ? 'Allumée' : 'Éteinte'}</Text>
          <Text style={styles.caption}>{lamp.value === null ? 'Aucun état reçu de l’objet' : !ready ? 'Dernier état connu · broker déconnecté' : lamp.retained ? 'Dernier état mémorisé par le broker' : 'Dernier état publié par l’objet'}</Text>
          <View style={styles.row}>
            {[true, false].map(on => <Pressable key={String(on)} accessibilityRole="button"
              accessibilityLabel={`${on ? 'Allumer' : 'Éteindre'} la ${lamp.id === 'large' ? 'grande' : 'petite'} lampe`}
              disabled={!ready || !!lampPending.current[lamp.id]} onPress={() => setLamp(lamp.id, on)}
              style={[styles.lampButton, (!ready || !!lampPending.current[lamp.id]) && styles.disabled]}>
              <Text style={styles.buttonText}>{on ? 'Allumer' : 'Éteindre'}</Text>
            </Pressable>)}
          </View>
          {!!lampMessages[lamp.id] && <Text accessibilityLiveRegion="polite" style={styles.body}>{lampMessages[lamp.id]}</Text>}
        </View>)}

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
        <View accessibilityLiveRegion="polite" style={[styles.alert, reading && !stale && reading.temperature > 28 && styles.alertHot]}>
          <Text style={styles.cardTitle}>Alerte température</Text>
          <Text style={styles.body}>{!reading ? 'En attente de mesure' : stale ? 'État inconnu : mesure ancienne' : reading.temperature > 28 ? 'Température supérieure à 28 °C' : 'Température normale'}</Text>
        </View>
        <View style={styles.metrics}>
          <View style={[styles.metric, lightStale && styles.stale]}>
            <Text style={styles.label}>LUMINOSITÉ</Text>
            <Text style={styles.metricValue}>{light?.valid && light.lux !== null ? light.lux.toFixed(0) : '—'}<Text style={styles.unit}> lux</Text></Text>
            <Text style={styles.caption}>{!light ? 'En attente du capteur' : lightStale ? 'Donnée ancienne' : !light.valid ? 'Lecture du capteur invalide' : 'Luminosité estimée · LDR'}</Text>
            {light && <Text style={styles.caption}>Reçu à {new Date(light.receivedAt).toLocaleTimeString('fr-FR')}</Text>}
          </View>
          <View style={[styles.metric, presenceStale && styles.stale]}>
            <Text style={styles.label}>PRÉSENCE · PIR</Text>
            <Text style={styles.cardTitle}>{!presence || presenceStale ? 'Inconnue' : presence.motion ? 'Mouvement détecté' : 'Aucun mouvement'}</Text>
            <Text style={styles.caption}>{!presence ? 'En attente du capteur' : presenceStale ? 'Donnée ancienne' : 'Occupation non déterminée'}</Text>
            {presence && <Text style={styles.caption}>Reçu à {new Date(presence.receivedAt).toLocaleTimeString('fr-FR')}</Text>}
          </View>
        </View>
        <Text style={styles.caption}>Le PIR détecte un mouvement. Une absence de mouvement ne confirme pas que la pièce est vide.</Text>
        <Text style={styles.footer}>{reading ? `Dernière réception à ${new Date(reading.receivedAt).toLocaleTimeString('fr-FR')}` : 'Les valeurs apparaîtront dès la première mesure reçue.'}</Text>
        {stale && <Text style={styles.warning}>Aucune mesure récente. Vérifiez que la simulation fonctionne.</Text>}

        <History />

        <Pressable accessibilityRole="button" accessibilityState={{ expanded: diagnostics }} onPress={() => setDiagnostics(!diagnostics)} style={styles.diagnosticToggle}>
          <Text style={styles.link}>{diagnostics ? 'Masquer le diagnostic' : 'Diagnostic de connexion'}</Text>
        </Pressable>
        {diagnostics && <View style={styles.card}>
          <Text style={styles.cardTitle}>Connexion et tests</Text>
          <Text selectable style={styles.caption}>{mqttUrl}</Text>
          <Text selectable style={styles.caption}>Topic : {topicPrefix}</Text>
          <Pressable accessibilityRole="button" onPress={() => setSession(value => value + 1)} style={styles.button}>
            <Text style={styles.buttonText}>Relancer la connexion MQTT</Text>
          </Pressable>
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
  alert: { backgroundColor: '#1b382f', borderRadius: 16, padding: 16, gap: 6 },
  alertHot: { borderWidth: 1, borderColor: '#f5ca83', backgroundColor: '#493a29' },
  footer: { color: '#b3c8bb', fontSize: 12, lineHeight: 18 },
  warning: { color: '#f5ca83', fontSize: 13, lineHeight: 20 },
  diagnosticToggle: { paddingVertical: 14, minHeight: 48 },
  link: { color: '#a5e4bf', fontSize: 14, textDecorationLine: 'underline' },
  button: { backgroundColor: '#a5e4bf', padding: 16, borderRadius: 12, minHeight: 48, justifyContent: 'center' },
  lampButton: { backgroundColor: '#a5e4bf', padding: 14, borderRadius: 12, minHeight: 48, width: '48%', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  buttonText: { color: '#102924', fontWeight: '700', textAlign: 'center', fontSize: 14 },
});
