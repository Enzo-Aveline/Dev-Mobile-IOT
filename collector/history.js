'use strict';

// The authenticated topic determines the device and room. Reject malformed
// batches as a whole so that an acknowledgment always covers the entire sample.
function historyEvents(payload, now = Date.now()) {
  if (payload.length > 512) return null;
  let s;
  try { s = JSON.parse(payload); } catch { return null; }
  if (!s || typeof s.time !== 'string' || !/^\d{13}$/.test(s.time)) return null;
  const time = Number(s.time);
  if (time < Date.UTC(2024, 0, 1) || time > now + 60000) return null;
  const events = [];
  const inRange = (x, min, max) => Number.isFinite(x) && x >= min && x <= max;
  if ('temperature' in s || 'humidity' in s) {
    if (!inRange(s.temperature,-40,80) || !inRange(s.humidity,0,100)) return null;
    events.push({measurement:'room_sensors',fields:{temperature:s.temperature,humidity:s.humidity}});
  }
  if ('lux' in s) {
    if (s.lux !== null && !inRange(s.lux,0.1,100000)) return null;
    events.push({measurement:'room_light',fields:s.lux === null ? {valid:false} : {valid:true,lux:s.lux}});
  }
  if ('motion' in s) {
    if (typeof s.motion !== 'boolean') return null;
    events.push({measurement:'room_presence',fields:{motion:s.motion}});
  }
  if ('large' in s || 'small' in s || 'heating' in s) {
    if (['large','small','heating'].some(k => typeof s[k] !== 'boolean')) return null;
    for (const lamp of ['large','small']) events.push({measurement:'lamp_state',lamp,on:s[lamp]});
    events.push({measurement:'heating_state',fields:{on:s.heating}});
  }
  return events.length ? {time,events} : null;
}
module.exports = { historyEvents };
