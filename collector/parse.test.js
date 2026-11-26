'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseMessage } = require('./parse');
const parse = (topic, payload, retained = false) => parseMessage(`room/${topic}`, payload, retained, 'room');

test('accepts valid DHT readings and both lamp states', () => {
  assert.deepEqual(parse('sensors/room', '{"temperature":28.5,"humidity":45}'), { measurement: 'room_sensors', fields: { temperature: 28.5, humidity: 45 } });
  assert.deepEqual(parse('led/state', '{"on":true}'), { measurement: 'lamp_state', lamp: 'large', on: true });
  assert.deepEqual(parse('lamp/small/state', '{"on":false}'), { measurement: 'lamp_state', lamp: 'small', on: false });
});
test('rejects retained, malformed and invalid readings', () => {
  assert.equal(parse('led/state', '{"on":true}', true), null);
  assert.equal(parse('led/state', '{"on":"true"}'), null);
  assert.equal(parse('sensors/room', '{"temperature":81,"humidity":20}'), null);
  assert.equal(parse('sensors/room', '{"temperature":20,"humidity":-1}'), null);
  assert.equal(parse('sensors/room', 'bad json'), null);
  assert.equal(parse('unknown', '{"on":true}'), null);
});

const metadata = { version: 1, room: 'room-1', device: 'esp32-1', uptimeMs: 10000 };
test('accepts raw motion and light telemetry without inferring occupation', () => {
  assert.deepEqual(parse('sensors/presence', JSON.stringify({ ...metadata, motion: false })), { measurement: 'room_presence', fields: { motion: false } });
  assert.deepEqual(parse('sensors/light', JSON.stringify({ ...metadata, valid: true, lux: 200 })), { measurement: 'room_light', fields: { valid: true, lux: 200 } });
  assert.deepEqual(parse('sensors/light', JSON.stringify({ ...metadata, valid: false, lux: null })), { measurement: 'room_light', fields: { valid: false } });
});
test('rejects invalid extension fields, wrong versions and mismatched source labels', () => {
  const cases = [
    ['presence', { ...metadata, motion: 'false' }],
    ['presence', { ...metadata, motion: true, version: 2 }],
    ['presence', { ...metadata, motion: true, uptimeMs: -1 }],
    ['presence', { ...metadata, motion: true, room: 'other' }],
    ['light', { ...metadata, valid: true, lux: -1 }],
    ['light', { ...metadata, valid: true, lux: 100001 }],
    ['light', { ...metadata, valid: true, lux: '200' }],
    ['light', { ...metadata, valid: false, lux: 200 }],
  ];
  for (const [sensor, value] of cases) assert.equal(parse(`sensors/${sensor}`, JSON.stringify(value)), null);
  assert.equal(parse('sensors/presence', JSON.stringify({ ...metadata, motion: true }), true), null);
});

const automation = { ...metadata, configRevision: 2, mode: 'auto', lightingMode: 'auto', heatingMode: 'auto',
  occupied: true, large: true, small: false, heating: false, setpoint: 20,
  clockValid: true, localMinute: 720, temperatureValid: true, lightValid: true, lightMode: 'sensor',
  lightingReason: 'presence_day', heatingReason: 'thermostat' };
test('records confirmed automation decisions, heater and nullable validity without fake zeros', () => {
  const event = parse('automation/state', JSON.stringify(automation));
  assert.equal(event.measurement, 'room_automation');
  assert.equal(event.fields.heating, false);
  assert.equal(event.fields.mode, 'auto');
  assert.equal(event.fields.setpoint, 20);
  const unknown = parse('automation/state', JSON.stringify({ ...automation, occupied: null, setpoint: null }));
  assert.equal(unknown.fields.occupied_valid, false);
  assert.equal(unknown.fields.setpoint_valid, false);
  assert.equal(Object.hasOwn(unknown.fields, 'occupied'), false);
  assert.equal(Object.hasOwn(unknown.fields, 'setpoint'), false);
  assert.deepEqual(parse('heating/state', JSON.stringify({ ...metadata, on: false, setpoint: null, reason: 'presence_unknown' })),
    { measurement: 'heating_state', fields: { on: false, setpoint_valid: false } });
});
test('rejects malformed or retained automation states', () => {
  for (const patch of [{ mode: 'unknown' }, { configRevision: -1 }, { heating: 1 }, { setpoint: 99 },
    { localMinute: 1440 }, { occupied: 'false' }, { lightingReason: 'arbitrary' }]) {
    assert.equal(parse('automation/state', JSON.stringify({ ...automation, ...patch })), null);
  }
  assert.equal(parse('automation/state', JSON.stringify(automation), true), null);
});
