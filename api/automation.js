'use strict';
const mqtt = require('mqtt');
const { randomUUID } = require('node:crypto');

class ControlError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const defaults = { absenceSeconds: 300, manualSeconds: 300, nightStart: 1200, nightEnd: 420,
  lightThreshold: 200, lightHysteresis: 20, comfort: 20, eco: 16, heatHysteresis: 0.5, useLightSensor: true };
function validateSettings(patch, current = defaults) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) || !Object.keys(patch).length ||
      Object.keys(patch).some(k => !Object.hasOwn(defaults, k))) throw new ControlError(400, 'invalid_settings', 'Réglages inconnus ou manquants.');
  const s = { ...current, ...patch };
  const range = (k, low, high, integer = false) => typeof s[k] === 'number' && Number.isFinite(s[k]) && s[k] >= low && s[k] <= high && (!integer || Number.isInteger(s[k]));
  if (!range('absenceSeconds', 5, 3600, true) || !range('manualSeconds', 5, 3600, true)) throw new ControlError(400, 'invalid_settings', 'Les délais doivent être compris entre 5 et 3 600 secondes.');
  if (!range('nightStart', 0, 1439, true) || !range('nightEnd', 0, 1439, true) || s.nightStart === s.nightEnd) throw new ControlError(400, 'invalid_settings', 'Les horaires doivent être différents et compris entre 00:00 et 23:59.');
  if (!range('lightThreshold', 1, 100000) || !range('lightHysteresis', 0, 100000) || s.lightHysteresis >= s.lightThreshold) throw new ControlError(400, 'invalid_settings', 'Le seuil lumineux doit être positif et supérieur à son hystérésis.');
  if (!range('comfort', 5, 30) || !range('eco', 5, s.comfort) || !range('heatHysteresis', 0.1, 5)) throw new ControlError(400, 'invalid_settings', 'Consignes de 5 à 30 °C, Éco au plus égale à Confort ; hystérésis de 0,1 à 5 °C.');
  if (typeof s.useLightSensor !== 'boolean') throw new ControlError(400, 'invalid_settings', 'Le mode du capteur de lumière doit être un booléen.');
  return s;
}
function validState(s) {
  return s && ['large','small','heating','clockValid','temperatureValid','lightValid'].every(k => typeof s[k] === 'boolean') &&
    ['mode','lightingMode','heatingMode'].every(k => ['auto','manual'].includes(s[k])) &&
    (s.occupied === null || typeof s.occupied === 'boolean') && (s.setpoint === null || (Number.isFinite(s.setpoint) && s.setpoint >= 5 && s.setpoint <= 30)) &&
    Number.isInteger(s.configRevision) && s.configRevision >= 0 && s.configRevision <= 0xffffffff &&
    ['sensor','presence_time'].includes(s.lightMode) &&
    (s.clockValid ? Number.isInteger(s.localMinute) && s.localMinute >= 0 && s.localMinute < 1440 : s.localMinute === null) &&
    ['manual','presence_unknown','absence','clock_invalid','light_invalid','bright','presence_day','presence_night'].includes(s.lightingReason) &&
    ['manual','presence_unknown','temperature_invalid','thermostat'].includes(s.heatingReason) &&
    ['lightingRemainingSeconds','heatingRemainingSeconds'].every(k => Number.isInteger(s[k]) && s[k] >= 0 && s[k] <= 3600);
}
// One transaction at a time: the firmware has one acknowledgment slot.
function createAutomationBridge({ url, prefix, room, device, timeoutMs = 12000, connect = mqtt.connect, mqttOptions = {} }) {
  const client = connect(url, { clientId: `sr-api-${randomUUID()}`, clean: true, resubscribe: false,
    reconnectPeriod: 3000, reconnectOnConnackError: true, connectTimeout: 10000, keepalive: 15, ...mqttOptions });
  let ready = false, pending = null, tail = Promise.resolve(), queued = 0;
  client.on('connect', () => client.subscribe(['automation/state','automation/config/state','automation/ack'].map(t => `${prefix}/${t}`), { qos: 1 }, (error, grants) => {
    ready = !error && grants?.length === 3 && grants.every(g => Number(g.qos) !== 128);
  }));
  const disconnected = () => { ready = false; if (pending) pending.fail(new ControlError(503, 'device_unavailable', 'Connexion interrompue. L’application de la commande est inconnue ; relisez l’état.')); };
  client.on('close', disconnected); client.on('offline', disconnected);
  client.on('error', error => console.error('Automation MQTT:', error.code || error.message));
  client.on('message', (topic, payload, packet) => {
    if (!pending || packet.retain) return;
    let v; try { v = JSON.parse(payload); } catch { return; }
    if (!v || v.version !== 1 || v.room !== room || v.device !== device || !Number.isInteger(v.uptimeMs) || v.uptimeMs < 0 || v.uptimeMs > 0xffffffff) return;
    if (topic === `${prefix}/automation/ack` && v.requestId === pending.id && typeof v.ok === 'boolean' && Number.isInteger(v.revision)) {
      if (!v.ok) {
        const messages = { revision_conflict: 'Les réglages ont changé. Rechargez-les avant de réessayer.', storage_failed: 'La carte n’a pas pu enregistrer les réglages.', invalid_settings: 'La carte a refusé ces réglages.' };
        return pending.fail(new ControlError(v.error === 'revision_conflict' ? 409 : 422, v.error || 'device_rejected', messages[v.error] || 'Commande refusée par la carte.'));
      }
      pending.ack = v;
    } else if (topic === `${prefix}/automation/state` && validState(v)) pending.state = v;
    else if (topic === `${prefix}/automation/config/state` && Number.isInteger(v.revision) && v.revision >= 0 && v.revision <= 0xffffffff) {
      try { if (Object.keys(v.settings || {}).length === 10) { validateSettings(v.settings); pending.config = v; } } catch { return; }
    }
    const p = pending;
    if (!p?.ack || !p.state || p.state.configRevision !== p.ack.revision || p.state.mode !== p.ack.mode) return;
    if (p.mode ? p.state.mode !== p.mode : !p.config || p.config.revision !== p.ack.revision) return;
    if (p.patch && Object.entries(p.patch).some(([k, value]) => p.config.settings[k] !== value)) return;
    p.finish({ validated: true, confirmed: true, requestId: p.id, confirmedAt: new Date().toISOString(), state: p.state, configuration: p.config || null });
  });
  function transact(suffix, data = {}) {
    return new Promise((resolve, reject) => {
      if (!ready || !client.connected) return reject(new ControlError(503, 'service_unavailable', 'Le service de commande se reconnecte. Réessayez dans quelques secondes.'));
      const id = `api-${randomUUID()}`;
      const timer = setTimeout(() => p.fail(new ControlError(504, 'confirmation_timeout', 'Aucune confirmation de la carte. La commande a pu être appliquée ; relisez les réglages avant de réessayer.')), timeoutMs);
      const clear = () => { clearTimeout(timer); if (pending === p) pending = null; };
      const p = { id, mode: data.mode, patch: data.settings,
        fail(error) { clear(); reject(error); }, finish(value) { clear(); resolve(value); } };
      pending = p;
      client.publish(`${prefix}/automation/${suffix}`, JSON.stringify({ version: 1, requestId: id, ...data }), { qos: 1, retain: false }, error => { if (error && pending === p) p.fail(new ControlError(503, 'publish_failed', 'Envoi impossible ; relisez l’état avant de réessayer.')); });
    });
  }
  const enqueue = operation => {
    if (queued >= 8) return Promise.reject(new ControlError(429, 'busy', 'Une commande est déjà en cours. Réessayez dans quelques secondes.'));
    queued++;
    const result = tail.then(operation);
    tail = result.catch(() => {}).finally(() => queued--);
    return result;
  };
  return {
    read: () => enqueue(() => transact('get')),
    update: (revision, patch) => enqueue(async () => {
      const current = await transact('get');
      if (current.configuration.revision !== revision) throw new ControlError(409, 'revision_conflict', 'Les réglages ont changé. Rechargez-les avant de réessayer.');
      validateSettings(patch, current.configuration.settings);
      return transact('config/set', { expectedRevision: revision, settings: patch });
    }),
    mode: mode => enqueue(() => transact('mode/set', { mode })),
    close: () => { disconnected(); client.end(true); },
  };
}
module.exports = { createAutomationBridge, validateSettings, validState, ControlError };
