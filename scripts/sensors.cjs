const mqtt = require('../mobile/node_modules/mqtt');
const prefix = process.env.MQTT_TOPIC_PREFIX || 'smartroom/demo-7e4c918b';
const topic = `${prefix}/sensors/room`;
const client = mqtt.connect(process.env.MQTT_URL || 'mqtts://broker.emqx.io:8883', {
  clientId: `sr-sensors-${process.pid}-${Math.random().toString(16).slice(2, 8)}`,
  reconnectPeriod: 3000, connectTimeout: 10000,
});
let last = null;
let watchdog;
function watch() {
  clearTimeout(watchdog);
  watchdog = setTimeout(() => console.log('Aucune mesure valide depuis 20 s. Vérifier Wokwi et la connexion.'), 20000);
}
client.on('connect', () => client.subscribe(topic, { qos: 1 }, (error, grants) => {
  if (error || !grants?.length || grants.some(g => Number(g.qos) === 128)) {
    console.error('Abonnement refusé', error?.message || ''); client.end(true); process.exitCode = 1; return;
  }
  last = null;
  console.log(`En écoute : ${topic} — Ctrl+C pour arrêter`); watch();
}));
client.on('message', (receivedTopic, payload, packet) => {
  if (receivedTopic !== topic || packet.retain) return;
  try {
    const data = JSON.parse(payload.toString());
    if (typeof data.temperature !== 'number' || !Number.isFinite(data.temperature) ||
        data.temperature < -40 || data.temperature > 80 ||
        typeof data.humidity !== 'number' || !Number.isFinite(data.humidity) ||
        data.humidity < 0 || data.humidity > 100) throw new Error('valeurs invalides');
    const now = Date.now();
    const interval = last === null ? '' : ` | intervalle reçu : ${((now - last) / 1000).toFixed(1)} s`;
    last = now;
    console.log(`${new Date(now).toISOString()} | ${data.temperature.toFixed(1)} °C | ${data.humidity.toFixed(1)} %${interval}`);
    watch();
  } catch { console.error('Mesure rejetée : JSON ou valeurs invalides'); }
});
client.on('error', error => console.error('Erreur MQTT :', error.message));
client.on('offline', () => { last = null; console.log('Broker déconnecté, reconnexion…'); });
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  clearTimeout(watchdog);
  client.end(true);
});
