'use strict';
const mqtt = require('mqtt');
const http = require('node:http');
const { InfluxDB, Point } = require('@influxdata/influxdb-client');
const { parseMessage } = require('./parse');

const { INFLUX_TOKEN, INFLUX_ORG = 'smartroom', INFLUX_BUCKET = 'smartroom',
  INFLUX_URL = 'http://127.0.0.1:8086', MQTT_URL = 'wss://broker.emqx.io:8084/mqtt',
  MQTT_TOPIC_PREFIX = 'smartroom/demo-7e4c918b', ROOM_ID = 'room-1', DEVICE_ID = 'esp32-1' } = process.env;
if (!INFLUX_TOKEN) { console.error('INFLUX_TOKEN is required'); process.exit(1); }
const writer = new InfluxDB({ url: INFLUX_URL, token: INFLUX_TOKEN }).getWriteApi(INFLUX_ORG, INFLUX_BUCKET, 'ms', {
  flushInterval: 1000,
  writeFailed(error) { console.error('InfluxDB write failed:', error.message); },
  writeRetrySkipped(entries) { console.error('InfluxDB retry buffer full; dropped', entries.length, 'points'); },
});
const client = mqtt.connect(MQTT_URL, {
  reconnectPeriod: 3000, clean: true, reconnectOnConnackError: true,
  // Subscriptions are confirmed explicitly on every connect below.
  resubscribe: false,
});
const topics = ['sensors/room', 'sensors/presence', 'sensors/light', 'led/state', 'lamp/small/state', 'automation/state', 'heating/state'].map(s => `${MQTT_TOPIC_PREFIX}/${s}`);
let subscribed = false;
// Internal Docker readiness probe; no port is published on the host.
const health = process.env.COLLECTOR_HEALTH_PORT ? http.createServer((req, res) => {
  if (req.url !== '/health') { res.writeHead(404); res.end(); return; }
  res.writeHead(subscribed ? 200 : 503, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ status: subscribed ? 'ok' : 'offline' }));
}).listen(Number(process.env.COLLECTOR_HEALTH_PORT), '0.0.0.0') : null;
client.on('connect', () => {
  subscribed = false;
  client.subscribe(topics, { qos: 1 }, (error, grants) => {
    if (error || !grants || grants.length !== topics.length || grants.some(g => Number(g.qos) === 128)) {
      console.error('MQTT subscription failed:', error?.message || 'subscription refused');
      client.end(true);
      process.exitCode = 1;
      stop().catch(error => console.error('Collector shutdown failed:', error.message));
      return;
    }
    subscribed = true;
    console.log('MQTT connected and subscribed');
  });
});
client.on('error', error => console.error('MQTT error:', error.message));
client.on('close', () => { subscribed = false; });
client.on('offline', () => {
  subscribed = false;
  console.error('MQTT offline; messages during the outage are not recovered');
});
client.on('message', (topic, payload, packet) => {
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
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  subscribed = false;
  health?.close();
  client.end(true);
  try { await writer.close(); } catch (error) { console.error('InfluxDB flush failed:', error.message); process.exitCode = 1; }
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
