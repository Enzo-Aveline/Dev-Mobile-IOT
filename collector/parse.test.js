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
