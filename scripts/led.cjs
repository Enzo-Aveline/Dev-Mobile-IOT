// Commande réelle : attend un état non retained après publication.
const mqtt = require('../mobile/node_modules/mqtt');
const action = process.argv[2];
if (!['on', 'off'].includes(action)) {
  console.error('Usage: node scripts/led.cjs on|off'); process.exit(1);
}
const prefix = process.env.MQTT_TOPIC_PREFIX || 'smartroom/demo-7e4c918b';
const client = mqtt.connect(process.env.MQTT_URL || 'mqtts://broker.emqx.io:8883', {
  clientId: `sr-led-${process.pid}-${Math.random().toString(16).slice(2, 8)}`,
  reconnectPeriod: 0, connectTimeout: 10000,
});
let sent = false;
let done = false;
const timeout = setTimeout(() => finish(new Error('Pas de confirmation après 20 secondes. Vérifier Wokwi.')), 20000);
function finish(error) {
  if (done) return;
  done = true; clearTimeout(timeout); client.end(true);
  if (error) { console.error(error.message); process.exitCode = 1; }
}
client.on('error', finish);
client.on('connect', () => client.subscribe(`${prefix}/led/state`, { qos: 1 }, (error, grants) => {
  if (error || !grants?.length || grants.some(g => Number(g.qos) === 128)) {
    finish(error || new Error('Abonnement refusé')); return;
  }
  sent = true;
  console.log('Commande envoyée :', action.toUpperCase());
  client.publish(`${prefix}/led/set`, JSON.stringify({ on: action === 'on' }), { qos: 1, retain: false }, error => {
    if (error) finish(error);
  });
}));
client.on('message', (topic, payload, packet) => {
  if (topic !== `${prefix}/led/state` || packet.retain || !sent) return;
  try {
    const state = JSON.parse(payload.toString());
    if (typeof state.on !== 'boolean' || state.on !== (action === 'on')) return;
    console.log('État confirmé par MQTT :', state.on ? 'ON' : 'OFF'); finish();
  } catch { /* Un message invalide ne constitue pas une confirmation. */ }
});
