'use strict';
const mqtt = require('mqtt');
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const { providerFromEnv, mqttOptions, readServiceToken } = require('../shared/security-node/client');
const { PrivateHistory,createPrivacyServer } = require('./privacy');
const { Point } = require('@influxdata/influxdb-client');
const { historyEvents } = require('./history');
const { parseMessage } = require('./parse');

const { INFLUX_ORG = 'smartroom', INFLUX_BUCKET = 'smartroom',
  INFLUX_URL = 'http://127.0.0.1:8086', MQTT_URL = 'wss://broker.emqx.io:8084/mqtt',
  MQTT_TOPIC_PREFIX = 'smartroom/demo-7e4c918b', ROOM_ID = 'room-1', DEVICE_ID = 'esp32-1' } = process.env;
const secure=process.env.SECURITY_REQUIRED==='1';
const INFLUX_TOKEN=readServiceToken();
if (!INFLUX_TOKEN || (secure && !INFLUX_URL.startsWith('https://'))) { console.error('Secure InfluxDB configuration required'); process.exit(1); }
const transportOptions=process.env.INFLUX_CA_FILE?{agent:new https.Agent({ca:fs.readFileSync(process.env.INFLUX_CA_FILE),rejectUnauthorized:true,minVersion:'TLSv1.2'})}:undefined;
async function influx(route,body,contentType='text/plain') {
  const endpoint=new URL(route,INFLUX_URL);
  return new Promise((resolve,reject)=>{
    const transport=endpoint.protocol==='https:'?https:http;
    const req=transport.request(endpoint,{...transportOptions,method:'POST',headers:{Authorization:'Token '+INFLUX_TOKEN,'Content-Type':contentType}},res=>{
      res.resume();res.on('error',reject);
      res.on('end',()=>res.statusCode===204?resolve():reject(new Error('InfluxDB write refused')));
    });
    req.setTimeout(8000,()=>req.destroy(new Error('InfluxDB timeout')));
    req.on('error',reject);req.end(body);
  });
}
const params=new URLSearchParams({org:INFLUX_ORG,bucket:INFLUX_BUCKET,precision:'ms'});
const line=(event,time)=>makePoint(event,time).toLineProtocol({convertTime:v=>String(v.getTime())});
const history=new PrivateHistory({file:process.env.PRIVACY_STATE_FILE || '/tmp/smartroom-privacy.json',
  write:(events,time)=>influx('/api/v2/write?'+params,
    (time===undefined?events.map(e=>line(e.event,e.time)):events.map(e=>line(e,time))).join('\n')),
  erase:until=>influx('/api/v2/delete?'+params,JSON.stringify({start:'1970-01-01T00:00:00Z',stop:new Date(until).toISOString(),predicate:'room="'+ROOM_ID+'"'}),'application/json')});
const privacyServer=secure?createPrivacyServer({store:history,room:ROOM_ID,registry:process.env.PRIVACY_AUTH_REGISTRY,
  tls:{key:fs.readFileSync(process.env.PRIVACY_TLS_KEY),cert:fs.readFileSync(process.env.PRIVACY_TLS_CERT)}}).listen(3003,'0.0.0.0'):null;
let maintaining=false;
const privacyTimer=setInterval(async()=>{
  if (maintaining) return;
  maintaining=true;
  try {await history.reconcile();await history.flush();}
  catch {console.error('History operation awaiting retry');}
  finally {maintaining=false;}
},5000);
let client=null,provider=null;
const historyTopic = MQTT_TOPIC_PREFIX + '/history/sample';
const ackTopic = MQTT_TOPIC_PREFIX + '/history/ack';
const topics = ['history/sample', 'sensors/room', 'sensors/presence', 'sensors/light', 'led/state', 'lamp/small/state', 'automation/state', 'heating/state'].map(s => `${MQTT_TOPIC_PREFIX}/${s}`);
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
  console.error('MQTT offline');
});
active.on('message', (topic, payload, packet) => {
  if(client!==active)return;
  if (topic === historyTopic) {
    if (!packet.retain) void archiveSample(active, payload);
    return;
  }
  const event = parseMessage(topic, payload.toString(), packet.retain, MQTT_TOPIC_PREFIX, { room: ROOM_ID, device: DEVICE_ID });
  if (!event) return;
  if (topic.startsWith(MQTT_TOPIC_PREFIX + '/sensors/') && JSON.parse(payload).bufferedHistory === true) return;
  history.queue(event,Date.now());
});
}

function makePoint(event,time) {
  const point = new Point(event.measurement).tag('room', ROOM_ID).tag('device', DEVICE_ID).timestamp(new Date(time));
  if (event.fields) {
    for (const [field, value] of Object.entries(event.fields)) {
      if (typeof value === 'boolean') point.booleanField(field, value);
      else if (typeof value === 'string') point.stringField(field, value);
      else point.floatField(field, value);
    }
  } else point.tag('lamp', event.lamp).booleanField('on', event.on);
  return point;
}

// A separate HTTP write gives a definitive InfluxDB response for this batch.
// A lost acknowledgment replays the same series, fields and millisecond key.
let historyWriting = false;
async function archiveSample(connection,payload) {
  const sample = historyEvents(payload);
  if (!sample || historyWriting) return;
  historyWriting = true;
  try {
    await history.record(sample.events,sample.time);
    if (connection === client && connection.connected) connection.publish(ackTopic,String(sample.time),{qos:1});
  } catch (error) {
    console.error('Archive awaiting retry:',error.message);
  } finally { historyWriting = false; }
}

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  subscribed = false;
  health?.close();privacyServer?.close();clearInterval(privacyTimer);
  provider?.stop();
  client?.end(true);
  try { await history.flush(); } catch { console.error('History flush pending'); }
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

async function start() {
  if(secure){provider=providerFromEnv('collector');provider.on('credentials',connect);provider.on('expired',()=>{client?.removeAllListeners();client?.end(true);client=null;subscribed=false;});provider.on('unavailable',()=>console.error('Collector enrollment temporarily unavailable'));await provider.start();}
  else connect(null);
}
start().catch(async()=>{console.error('Collector startup failed; check service configuration and association');process.exitCode=1;await stop();});
