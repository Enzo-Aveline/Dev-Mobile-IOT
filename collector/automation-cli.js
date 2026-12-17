// Diagnostic/control via the configured broker, independently of the HTTP API.
if (process.env.SECURITY_REQUIRED === '1') {
  console.error('Le collecteur ne dispose plus des droits de commande. Utiliser les réglages de l’application via l’API authentifiée.');
  process.exit(1);
}
const mqtt = require('mqtt');
const { randomUUID } = require('node:crypto');
const action = process.argv[2] || 'status';
if (!['status', 'auto', 'manual'].includes(action)) {
  console.error('Usage: node automation-cli.js status|auto|manual');
  process.exit(1);
}
const prefix = process.env.MQTT_TOPIC_PREFIX || 'smartroom/demo-7e4c918b';
const requestId = `cli-${randomUUID()}`;
const client = mqtt.connect(process.env.MQTT_URL || 'wss://broker.emqx.io:8084/mqtt', {
  reconnectPeriod: 0, connectTimeout: 10000,
});
let ack, state, config, finished = false;
const timer = setTimeout(() => finish(new Error('Aucune réponse récente de la carte (15 s).')), 15000);
function finish(error) {
  if (finished) return;
  finished = true;
  clearTimeout(timer);
  if (error) { console.error(error.message); process.exitCode = 1; }
  else console.log(JSON.stringify({ acknowledgment: ack, state, configuration: config }, null, 2));
  client.end(true);
}
client.on('error', finish);
client.on('connect', () => client.subscribe([
  `${prefix}/automation/ack`, `${prefix}/automation/state`, `${prefix}/automation/config/state`,
], { qos: 1 }, error => {
  if (error) return finish(error);
  const suffix = action === 'status' ? 'get' : 'mode/set';
  const data = { version: 1, requestId };
  if (action !== 'status') data.mode = action;
  client.publish(`${prefix}/automation/${suffix}`, JSON.stringify(data), { qos: 1, retain: false }, error => {
    if (error) finish(error);
  });
}));
client.on('message', (topic, payload, packet) => {
  if (packet.retain) return; // A saved snapshot does not prove that the board responds now.
  let value;
  try { value = JSON.parse(payload); } catch { return; }
  if (topic.endsWith('/automation/ack') && value.requestId === requestId) {
    ack = value;
    if (!ack.ok) return finish(new Error(`Commande refusée : ${ack.error}`));
  } else if (topic.endsWith('/automation/state')) state = value;
  else if (topic.endsWith('/automation/config/state')) config = value;
  if (ack && state && (action !== 'status' || config)) finish();
});
