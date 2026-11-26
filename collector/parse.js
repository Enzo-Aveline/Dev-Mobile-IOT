'use strict';

// Only the contracts currently published by the ESP32 are accepted.
function parseMessage(topic, payload, retained, prefix, source = { room: 'room-1', device: 'esp32-1' }) {
  if (retained) return null; // A snapshot is not a newly observed event.
  let value;
  try { value = JSON.parse(payload); } catch { return null; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (topic === `${prefix}/sensors/presence` || topic === `${prefix}/sensors/light`) {
    if (value.version !== 1 || value.room !== source.room || value.device !== source.device ||
        !Number.isInteger(value.uptimeMs) || value.uptimeMs < 0 || value.uptimeMs > 0xffffffff) return null;
    if (topic.endsWith('/presence')) {
      return typeof value.motion === 'boolean' ? { measurement: 'room_presence', fields: { motion: value.motion } } : null;
    }
    if (typeof value.valid !== 'boolean') return null;
    if (!value.valid) return value.lux === null ? { measurement: 'room_light', fields: { valid: false } } : null;
    if (typeof value.lux !== 'number' || !Number.isFinite(value.lux) || value.lux < 0.1 || value.lux > 100000) return null;
    return { measurement: 'room_light', fields: { lux: value.lux, valid: true } };
  }
  if (topic === `${prefix}/sensors/room`) {
    const { temperature, humidity } = value;
    if (typeof temperature !== 'number' || !Number.isFinite(temperature) || temperature < -40 || temperature > 80 ||
        typeof humidity !== 'number' || !Number.isFinite(humidity) || humidity < 0 || humidity > 100) return null;
    return { measurement: 'room_sensors', fields: { temperature, humidity } };
  }
  const lamps = { [`${prefix}/led/state`]: 'large', [`${prefix}/lamp/small/state`]: 'small' };
  if (Object.hasOwn(lamps, topic) && typeof value.on === 'boolean') {
    return { measurement: 'lamp_state', lamp: lamps[topic], on: value.on };
  }
  return null;
}
module.exports = { parseMessage };
