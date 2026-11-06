// Diagnostic TCP/TLS ↔ WS/WSS. Ne remplace pas la recette sur téléphone/Wokwi.
const mqtt = require('../mobile/node_modules/mqtt');
const [tcpUrl = 'mqtt://127.0.0.1:1883', wsUrl = 'ws://127.0.0.1:9001'] = process.argv.slice(2);
const prefix = `smartroom/check-${Date.now()}-${Math.random().toString(16).slice(2)}`;
const tcp = mqtt.connect(tcpUrl, { reconnectPeriod: 0, connectTimeout: 10000 });
const ws = mqtt.connect(wsUrl, { reconnectPeriod: 0, connectTimeout: 10000 });
let ended = false;
const timeout = setTimeout(() => finish(new Error('Timeout : échange non confirmé en 15 s')), 15000);
function finish(error) {
  if (ended) return;
  ended = true;
  clearTimeout(timeout);
  tcp.end(true); ws.end(true);
  if (error) { console.error('FAIL:', error.message); process.exitCode = 1; }
  else console.log('PASS: WS → TCP → WS, messages reçus dans les deux sens');
}
for (const c of [tcp, ws]) c.on('error', finish);
function subscribe(c, topic) {
  return new Promise((resolve, reject) => c.once('connect', () => {
    c.subscribe(topic, { qos: 1 }, (e, grants) => {
      if (e || !grants?.length || grants.some(g => Number(g.qos) === 128)) reject(e ?? new Error('Abonnement refusé'));
      else resolve();
    });
  }));
}
tcp.on('message', (topic, payload) => {
  if (topic === `${prefix}/ping` && payload.toString() === 'probe') {
    console.log('TCP RX ping'); tcp.publish(`${prefix}/ack`, 'probe', { qos: 1 });
  }
});
ws.on('message', (topic, payload) => {
  if (topic === `${prefix}/ack` && payload.toString() === 'probe') { console.log('WS RX ack'); finish(); }
});
Promise.all([subscribe(tcp, `${prefix}/ping`), subscribe(ws, `${prefix}/ack`)])
  .then(() => { if (!ended) ws.publish(`${prefix}/ping`, 'probe', { qos: 1 }); })
  .catch(finish);
