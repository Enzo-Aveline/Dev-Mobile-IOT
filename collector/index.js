'use strict';
const mqtt = require('mqtt');
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const { providerFromEnv, mqttOptions, readServiceToken } = require('../shared/security-node/client');
const { InfluxDB, Point } = require('@influxdata/influxdb-client');
const { parseMessage } = require('./parse');

const { INFLUX_ORG = 'smartroom', INFLUX_BUCKET = 'smartroom',
  INFLUX_URL = 'http://127.0.0.1:8086', MQTT_URL = 'wss://broker.emqx.io:8084/mqtt',
  MQTT_TOPIC_PREFIX = 'smartroom/demo-7e4c918b', ROOM_ID = 'room-1', DEVICE_ID = 'esp32-1' } = process.env;
const secure=process.env.SECURITY_REQUIRED==='1';
const INFLUX_TOKEN=readServiceToken();
if (!INFLUX_TOKEN || (secure && !INFLUX_URL.startsWith('https://'))) { console.error('Secure InfluxDB configuration required'); process.exit(1); }
const transportOptions=process.env.INFLUX_CA_FILE?{agent:new https.Agent({ca:fs.readFileSync(process.env.INFLUX_CA_FILE),rejectUnauthorized:true,minVersion:'TLSv1.2'})}:undefined;
const writer = new InfluxDB({ url: INFLUX_URL, token: INFLUX_TOKEN, transportOptions }).getWriteApi(INFLUX_ORG, INFLUX_BUCKET, 'ms', {
  flushInterval: 1000,
  writeFailed(error) { console.error('InfluxDB write failed:', error.message); },
  writeRetrySkipped(entries) { console.error('InfluxDB retry buffer full; dropped', entries.length, 'points'); },
});
let client=null,provider=null;
const topics = ['sensors/room', 'sensors/presence', 'sensors/light', 'led/state', 'lamp/small/state', 'automation/state', 'heating/state'].map(s => `${MQTT_TOPIC_PREFIX}/${s}`);
let subscribed = false;
// Internal Docker readiness probe; no port is published on the host.
const health = process.env.COLLECTOR_HEALTH_PORT ? http.createServer((req, res) => {
  if (req.url !== '/health') { res.writeHead(404); res.end(); return; }
  res.writeHead(subscribed ? 200 : 503, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ status: subscribed ? 'ok' : 'offline' }));
}).listen(Number(process.env.COLLECTOR_HEALTH_PORT), '0.0.0.0') : null;
function connect(grant) {
  client?.removeAllListeners();client?.end(true);subscribed=false;
  const active=mqtt.connect(grant?.mqtt.url || MQTT_URL,{reconnectPeriod:3000,clean:true,reconnectOnConnackError:true,resubscribe:false,...(grant?mqttOptions(grant):{})});
  client=active;
active.on('connect', () => {
  if(client!==active)return;
  subscribed = false;
  active.subscribe(topics, { qos: 1 }, (error, grants) => {
    if(client!==active)return;
    if (error || !grants || grants.length !== topics.length || grants.some(g => Number(g.qos) === 128)) {
      console.error('MQTT subscription failed:', error?.message || 'subscription refused');
      active.end(true);
      process.exitCode = 1;
      stop().catch(error => console.error('Collector shutdown failed:', error.message));
      return;
    }
    subscribed = true;
    console.log('MQTT connected and subscribed');
  });
});
active.on('error', error => console.error('MQTT error:', error.message));
active.on('close', () => { if(client===active)subscribed = false; });
active.on('offline', () => {
  if(client!==active)return;
  subscribed = false;
  console.error('MQTT offline; messages during the outage are not recovered');
});
active.on('message', (topic, payload, packet) => {
  if(client!==active)return;
  const event = parseMessage(topic, payload.toString(), packet.retain, MQTT_TOPIC_PREFIX, { room: ROOM_ID, device: DEVICE_ID });
  if (!event) return;
  // Timestamp is reception time, not a sensor measurement time.
  const point = new Point(event.measurement).tag('room', ROOM_ID).tag('device', DEVICE_ID).timestamp(new Date());
  if (event.fields) {
    for (const [field, value] of Object.entries(event.fields)) {
      if (typeof value === 'boolean') point.booleanField(field, value);
      else if (typeof value === 'string') point.stringField(field, value);
      else point.floatField(field, value);
    }
  } else point.tag('lamp', event.lamp).booleanField('on', event.on);
  writer.writePoint(point);
});
}

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  subscribed = false;
  health?.close();
  provider?.stop();
  client?.end(true);
  try { await writer.close(); } catch (error) { console.error('InfluxDB flush failed:', error.message); process.exitCode = 1; }
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

async function start() {
  if(secure){provider=providerFromEnv('collector');provider.on('credentials',connect);provider.on('expired',()=>{client?.removeAllListeners();client?.end(true);client=null;subscribed=false;});provider.on('unavailable',()=>console.error('Collector enrollment temporarily unavailable'));await provider.start();}
  else connect(null);
}
start().catch(async()=>{console.error('Collector startup failed; check service configuration and association');process.exitCode=1;await stop();});
