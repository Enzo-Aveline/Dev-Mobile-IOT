'use strict';

// Versioned contracts shared by the ESP32 and the physical UNO R4.
function parseMessage(topic, payload, retained, prefix, source = { room: 'room-1', device: 'esp32-1' }) {
  if (retained) return null; // A snapshot is not a newly observed event.
  let value;
  try { value = JSON.parse(payload); } catch { return null; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (['sensors/presence', 'sensors/light', 'automation/state', 'heating/state'].some(s => topic === `${prefix}/${s}`)) {
    if (value.version !== 1 || value.room !== source.room || value.device !== source.device ||
        !Number.isInteger(value.uptimeMs) || value.uptimeMs < 0 || value.uptimeMs > 0xffffffff) return null;
    if (topic.endsWith('/automation/state') || topic.endsWith('/heating/state')) {
      const targetValid = typeof value.setpoint === 'number' && Number.isFinite(value.setpoint) && value.setpoint >= 5 && value.setpoint <= 30;
      if (value.setpoint !== null && !targetValid) return null;
      const heatingReasons = ['manual', 'presence_unknown', 'temperature_invalid', 'thermostat'];
      if (topic.endsWith('/heating/state')) {
        if (typeof value.on !== 'boolean' || !heatingReasons.includes(value.reason)) return null;
        return { measurement: 'heating_state', fields: { on: value.on, setpoint_valid: targetValid, ...(targetValid ? { setpoint: value.setpoint } : {}) } };
      }
      const lightingReasons = ['manual', 'presence_unknown', 'absence', 'clock_invalid', 'light_invalid', 'bright', 'presence_day', 'presence_night'];
      if (['large', 'small', 'heating', 'clockValid', 'temperatureValid', 'lightValid'].some(k => typeof value[k] !== 'boolean') ||
          (value.occupied !== null && typeof value.occupied !== 'boolean') ||
          !Number.isInteger(value.configRevision) || value.configRevision < 0 || value.configRevision > 0xffffffff ||
          ['mode', 'lightingMode', 'heatingMode'].some(k => !['auto', 'manual'].includes(value[k])) ||
          !['sensor', 'presence_time'].includes(value.lightMode) ||
          !lightingReasons.includes(value.lightingReason) || !heatingReasons.includes(value.heatingReason) ||
          (value.clockValid ? !Number.isInteger(value.localMinute) || value.localMinute < 0 || value.localMinute >= 1440 : value.localMinute !== null)) return null;
      return { measurement: 'room_automation', fields: {
        large: value.large, small: value.small, heating: value.heating,
        occupied_valid: value.occupied !== null, ...(value.occupied === null ? {} : { occupied: value.occupied }),
        setpoint_valid: targetValid, ...(targetValid ? { setpoint: value.setpoint } : {}),
        mode: value.mode, lighting_mode: value.lightingMode, heating_mode: value.heatingMode,
        lighting_reason: value.lightingReason, heating_reason: value.heatingReason,
        clock_valid: value.clockValid, temperature_valid: value.temperatureValid, light_valid: value.lightValid,
        light_mode: value.lightMode, config_revision: value.configRevision,
      } };
    }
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
