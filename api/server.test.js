'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('./server');

test('history validates filters and returns real-shaped data; state describes freshness', async t => {
  const server = createServer({ now: () => Date.parse('2026-11-23T12:00:10Z'), query: async () => [{ _time: '2026-11-23T12:00:00Z', _value: 21.5, device: 'esp32-1' }] });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  let r = await fetch(`${base}/api/v1/history?metric=temperature`);
  assert.equal(r.status, 200); assert.equal((await r.json()).points[0].value, 21.5);
  r = await fetch(`${base}/api/v1/state?metric=temperature`); assert.equal((await r.json()).freshness, 'recent');
  r = await fetch(`${base}/api/v1/state?metric=large`); assert.equal((await r.json()).freshness, 'unverified');
  for (const query of ['metric=bad', 'room=%22evil', 'start=not-a-date', 'start=2020-01-01T00:00:00Z']) {
    assert.equal((await fetch(`${base}/api/v1/history?${query}`)).status, 400);
  }
});
test('database errors are reported without leaking details', async t => {
  const server = createServer({ query: async () => { throw new Error('secret'); } });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  const r = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/history`);
  assert.equal(r.status, 503); assert.deepEqual(await r.json(), { error: 'History unavailable' });
});

test('extension metrics use separate series and preserve false motion values', async t => {
  const server = createServer({
    now: () => Date.parse('2026-11-26T12:00:10Z'),
    query: async flux => {
      if (flux.includes('room_presence')) {
        assert(flux.includes('r._field == "motion"'));
        return [{ _time: '2026-11-26T12:00:00Z', _value: false, device: 'esp32-1' }];
      }
      assert(flux.includes('room_light'));
      assert(flux.includes('r._field == "lux"'));
      return [{ _time: '2026-11-26T12:00:00Z', _value: 200, device: 'esp32-1' }];
    },
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const light = await (await fetch(`${base}/api/v1/history?metric=lux`)).json();
  assert.equal(light.points[0].value, 200);
  const presence = await (await fetch(`${base}/api/v1/state?metric=motion`)).json();
  assert.equal(presence.latest.value, false);
  assert.equal(presence.freshness, 'recent');
});

test('automation series expose real values, validity and decision reasons', async t => {
  const fields = [];
  const server = createServer({ now: () => Date.parse('2026-11-26T12:00:10Z'), query: async flux => {
    assert(flux.includes('room_automation'));
    const field = flux.match(/r\._field == "([a-z_]+)"/)[1]; fields.push(field);
    return [{ _time: '2026-11-26T12:00:00Z', _value: field === 'mode' ? 'auto' : field === 'setpoint' ? 20 : false }];
  } });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const metric of ['heating', 'setpoint', 'mode', 'occupied_valid', 'setpoint_valid', 'lighting_reason', 'heating_reason']) {
    const response = await fetch(`${base}/api/v1/state?metric=${metric}`);
    assert.equal(response.status, 200); const data = await response.json();
    assert.equal(data.freshness, 'recent');
    assert.equal(data.latest.value, metric === 'mode' ? 'auto' : metric === 'setpoint' ? 20 : false);
  }
  assert.equal(fields.length, 7);
});
