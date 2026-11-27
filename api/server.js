'use strict';
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const { authorizeApi } = require('../shared/security-node/auth');
const { providerFromEnv, mqttOptions, readServiceToken } = require('../shared/security-node/client');
const { privacyBridge,exportQuery,exportPage,notice,minimumTime } = require('./privacy');
const { InfluxDB } = require('@influxdata/influxdb-client');
const { createAutomationBridge, validateSettings, ControlError } = require('./automation');

const series = {
  temperature: { measurement: 'room_sensors', field: 'temperature' },
  humidity: { measurement: 'room_sensors', field: 'humidity' },
  large: { measurement: 'lamp_state', field: 'on', lamp: 'large' },
  small: { measurement: 'lamp_state', field: 'on', lamp: 'small' },
  lux: { measurement: 'room_light', field: 'lux' },
  light_valid: { measurement: 'room_light', field: 'valid' },
  motion: { measurement: 'room_presence', field: 'motion' },
  heating: { measurement: 'room_automation', field: 'heating' },
  setpoint: { measurement: 'room_automation', field: 'setpoint' },
  setpoint_valid: { measurement: 'room_automation', field: 'setpoint_valid' },
  occupied: { measurement: 'room_automation', field: 'occupied' },
  occupied_valid: { measurement: 'room_automation', field: 'occupied_valid' },
  mode: { measurement: 'room_automation', field: 'mode' },
  lighting_reason: { measurement: 'room_automation', field: 'lighting_reason' },
  heating_reason: { measurement: 'room_automation', field: 'heating_reason' },
  clock_valid: { measurement: 'room_automation', field: 'clock_valid' },
  config_revision: { measurement: 'room_automation', field: 'config_revision' },
};
const MAX_RANGE = 30 * 24 * 60 * 60 * 1000;
function parseQuery(params, now = Date.now()) {
  const metric = params.get('metric') || 'temperature';
  if (!Object.hasOwn(series, metric)) throw new Error(`metric must be one of: ${Object.keys(series).join(', ')}`);
  const room = params.get('room') || 'room-1';
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(room)) throw new Error('invalid room');
  const date = (name, fallback) => {
    const value = params.get(name);
    if (!value) return fallback;
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) throw new Error(`${name} must be an ISO UTC timestamp`);
    const result = Date.parse(value);
    if (!Number.isFinite(result)) throw new Error(`invalid ${name}`);
    return result;
  };
  const end = date('end', now), start = date('start', end - 24 * 60 * 60 * 1000);
  if (start >= end || end - start > MAX_RANGE || end > now + 60000) throw new Error('invalid date range (maximum 30 days)');
  return { metric, room, start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}
async function jsonBody(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new ControlError(415, 'content_type', 'Un document JSON est attendu.');
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (Buffer.byteLength(text) > 4096) throw new ControlError(413, 'body_too_large', 'Requête trop volumineuse.');
  }
  try { const value = JSON.parse(text); if (value && typeof value === 'object' && !Array.isArray(value)) return value; } catch {}
  throw new ControlError(400, 'invalid_json', 'Document JSON invalide.');
}
function createServer({ query, bucket = 'smartroom', now = () => Date.now(), automation = null,
  room = 'room-1', privacy = null, allowedOrigins = [], tls = null, authRegistry = null }) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(bucket)) throw new Error('invalid bucket');
  if (authRegistry && !tls) throw new Error('Authenticated API requires HTTPS');
  const handler = async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const send = (status, body) => { res.writeHead(status); res.end(JSON.stringify(body)); };
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.includes(origin)) return send(403, { error: 'Origine non autorisée.' });
    if (origin) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, PATCH, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      return send(204, null);
    }
    const url = new URL(req.url, 'http://localhost');
    if (authRegistry && !(['/health','/api/v1/privacy/notice'].includes(url.pathname) && req.method === 'GET')) {
      const actor = authorizeApi(authRegistry,req.headers.authorization,now());
      if (!actor) return send(401, { error: 'Association requise ou expirée.', code: 'unauthorized' });
      if (actor.room !== room || (url.searchParams.has('room') && url.searchParams.get('room') !== actor.room)) return send(403, { error: 'Accès à cette pièce refusé.', code: 'forbidden' });
    }
    if (url.pathname === '/api/v1/privacy/notice' && req.method === 'GET') return send(200,notice);
    if (url.pathname.startsWith('/api/v1/privacy')) {
      if (!authRegistry || !privacy) return send(503,{error:'Gestion des données indisponible.'});
      try {
        if (url.pathname === '/api/v1/privacy/export' && req.method === 'GET') {
          const p=parseQuery(url.searchParams,now());
          const cutoff=minimumTime(privacy.policy(),now());
          const start=new Date(Math.max(Date.parse(p.start),cutoff)).toISOString();
          const rows=start >= p.end?[]:await query(exportQuery({bucket,room,start,end:p.end,cursor:url.searchParams.get('cursor')}));
          return send(200,{...exportPage(rows),room,start,end:p.end,notice});
        }
        const routes={'/api/v1/privacy':'/privacy','/api/v1/privacy/recording':'/privacy/recording','/api/v1/privacy/history':'/privacy/history'};
        const route=routes[url.pathname];
        if (!route || !['GET','PATCH','DELETE'].includes(req.method)) return send(405,{error:'Opération inconnue.'});
        if ((route==='/privacy' && req.method!=='GET') || (route.endsWith('/recording') && req.method!=='PATCH') || (route.endsWith('/history') && req.method!=='DELETE')) return send(405,{error:'Méthode refusée.'});
        const body=req.method==='GET'?undefined:await jsonBody(req);
        const result=await privacy.call(route,req.method,body,req.headers.authorization,room);
        return send(result.status,result.data);
      } catch(error) {
        return send(error instanceof ControlError?error.status:503,{error:error instanceof ControlError?error.message:'Gestion des données temporairement indisponible.'});
      }
    }
    if (url.pathname.startsWith('/api/v1/automation')) {
      if (!automation) return send(503, { error: 'Service de commande indisponible.', code: 'service_unavailable' });
      try {
        if ((url.searchParams.get('room') || room) !== room) throw new ControlError(400, 'invalid_room', 'Pièce inconnue.');
        let result;
        if (url.pathname === '/api/v1/automation' && req.method === 'GET') result = await automation.read();
        else if (url.pathname === '/api/v1/automation/settings' && req.method === 'PATCH') {
          const body = await jsonBody(req);
          if (Object.keys(body).some(k => !['expectedRevision','settings'].includes(k)) ||
              !Number.isInteger(body.expectedRevision) || body.expectedRevision < 0 || body.expectedRevision >= 0xffffffff) throw new ControlError(400, 'invalid_revision', 'Une révision valide est requise.');
          // First validate individual values; relationships with existing settings are checked after a fresh read.
          validateSettings(body.settings, { absenceSeconds:300, manualSeconds:300, nightStart:1200, nightEnd:420,
            lightThreshold:100000, lightHysteresis:0, comfort:30, eco:5, heatHysteresis:0.5, useLightSensor:true });
          result = await automation.update(body.expectedRevision, body.settings);
        } else if (url.pathname === '/api/v1/automation/mode' && req.method === 'POST') {
          const body = await jsonBody(req);
          if (Object.keys(body).length !== 1 || !['auto','manual'].includes(body.mode)) throw new ControlError(400, 'invalid_mode', 'Choisir auto ou manual.');
          result = await automation.mode(body.mode);
        } else return send(405, { error: 'Method not allowed' });
        return send(200, result);
      } catch (error) {
        return send(error instanceof ControlError ? error.status : 503, {
          validated: error.code === 'confirmation_timeout', confirmed: false,
          error: error instanceof ControlError ? error.message : 'Service de commande indisponible.', code: error.code || 'service_unavailable',
        });
      }
    }
    if (req.method !== 'GET') return send(405, { error: 'Method not allowed' });
    if (url.pathname === '/health') return send(200, { status: 'ok' });
    if (!['/api/v1/history', '/api/v1/state'].includes(url.pathname)) return send(404, { error: 'Not found' });
    let p;
    try { p = parseQuery(url.searchParams, now()); } catch (error) { return send(400, { error: error.message }); }
    if (privacy) {
      try { p.start=new Date(Math.max(Date.parse(p.start),minimumTime(privacy.policy(),now()))).toISOString(); }
      catch { return send(503,{error:'Règles de confidentialité indisponibles.'}); }
      if (p.start >= p.end) return send(200,url.pathname.endsWith('/state')?{metric:p.metric,room:p.room,latest:null,ageMs:null,freshness:'unknown'}:{metric:p.metric,room:p.room,start:p.start,end:p.end,truncated:false,points:[]});
    }
    const def = series[p.metric];
    const lamp = def.lamp ? ` and r.lamp == "${def.lamp}"` : '';
    const flux = `from(bucket: "${bucket}") |> range(start: time(v: "${p.start}"), stop: time(v: "${p.end}")) |> filter(fn: (r) => r._measurement == "${def.measurement}" and r._field == "${def.field}" and r.room == "${p.room}"${lamp}) |> group() |> sort(columns: ["_time"], desc: true) |> limit(n: 5001)`;
    try {
      const rows = await query(flux);
      const truncated = rows.length > 5000;
      const points = rows.slice(0, 5000).map(r => ({ time: r._time, value: r._value, device: r.device ?? null }));
      if (url.pathname.endsWith('/state')) {
        const latest = points[0] ?? null;
        // Lamp states change on command, so their age cannot establish device connectivity.
        const ageMs = latest ? Math.max(0, now() - Date.parse(latest.time)) : null;
        return send(200, { metric: p.metric, room: p.room, latest, ageMs, freshness: !latest ? 'unknown' : def.lamp ? 'unverified' : ageMs <= 20000 ? 'recent' : 'stale' });
      }
      return send(200, { metric: p.metric, room: p.room, start: p.start, end: p.end, truncated, points: points.reverse() });
    } catch (error) { console.error('Influx query failed:', error.message); return send(503, { error: 'History unavailable' }); }
  };
  return tls ? https.createServer({ ...tls, minVersion:'TLSv1.2' },handler) : http.createServer(handler);
}
if (require.main === module) {
  async function main() {
    const { INFLUX_URL = 'http://127.0.0.1:8086', INFLUX_ORG = 'smartroom', INFLUX_BUCKET = 'smartroom', API_HOST = '127.0.0.1', API_PORT = '3001' } = process.env;
    const secure=process.env.SECURITY_REQUIRED==='1',token=readServiceToken();
    if (!token || (secure && (!INFLUX_URL.startsWith('https://') || !process.env.API_AUTH_REGISTRY || !process.env.TLS_KEY_FILE || !process.env.TLS_CERT_FILE))) throw new Error('Incomplete secure API configuration');
    const transportOptions=process.env.INFLUX_CA_FILE ? {agent:new https.Agent({ca:fs.readFileSync(process.env.INFLUX_CA_FILE),rejectUnauthorized:true,minVersion:'TLSv1.2'})} : undefined;
    const client=new InfluxDB({url:INFLUX_URL,token,transportOptions}).getQueryApi(INFLUX_ORG);
    let bridge=null,provider=null;
    const connect=grant=>{bridge?.close();bridge=createAutomationBridge({url:grant?.mqtt.url || process.env.MQTT_URL || 'wss://broker.emqx.io:8084/mqtt',
      prefix:process.env.MQTT_TOPIC_PREFIX || 'smartroom/demo-7e4c918b',room:process.env.ROOM_ID || 'room-1',device:process.env.DEVICE_ID || 'esp32-1',mqttOptions:grant?mqttOptions(grant):{}});};
    if(secure){provider=providerFromEnv('api');provider.on('credentials',connect);provider.on('expired',()=>{bridge?.close();bridge=null;});provider.on('unavailable',()=>console.error('API enrollment temporarily unavailable'));await provider.start();}
    else connect(null);
    const current=()=>{if(!bridge)throw new ControlError(503,'service_unavailable','Service de commande indisponible.');return bridge;};
    const automation={read:()=>current().read(),update:(revision,patch)=>current().update(revision,patch),mode:value=>current().mode(value)};
    const server=createServer({bucket:INFLUX_BUCKET,query:flux=>client.collectRows(flux),automation,
      room:process.env.ROOM_ID || 'room-1',allowedOrigins:(process.env.API_ALLOWED_ORIGINS || '').split(',').filter(Boolean),
      privacy:secure?privacyBridge({url:'https://collector:3003',caFile:process.env.INFLUX_CA_FILE,stateFile:process.env.PRIVACY_STATE_FILE}):null,
      authRegistry:secure?process.env.API_AUTH_REGISTRY:null,
      tls:secure?{key:fs.readFileSync(process.env.TLS_KEY_FILE),cert:fs.readFileSync(process.env.TLS_CERT_FILE)}:null});
    server.listen(Number(API_PORT),API_HOST,()=>console.log(`SmartRoom ${secure?'HTTPS':'HTTP'} API listening on ${API_HOST}:${API_PORT}`));
    for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{provider?.stop();bridge?.close();server.close();});
  }
  main().catch(()=>{console.error('API startup failed; check service configuration and association');process.exit(1);});
}
module.exports = { createServer, parseQuery };
