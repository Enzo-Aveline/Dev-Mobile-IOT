'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createAutomationBridge, validateSettings, ControlError } = require('./automation');
const { createServer } = require('./server');
const settings = { absenceSeconds:300, manualSeconds:300, nightStart:1200, nightEnd:420, lightThreshold:200, lightHysteresis:20, comfort:20, eco:16, heatHysteresis:.5, useLightSensor:true };
const state = { version:1, room:'room-1', device:'esp32-1', uptimeMs:1000, configRevision:8, mode:'auto', lightingMode:'auto', heatingMode:'auto', occupied:true, large:false, small:false, heating:false, setpoint:20, clockValid:true, localMinute:900, temperatureValid:true, lightValid:true, lightMode:'sensor', lightingReason:'bright', heatingReason:'thermostat', lightingRemainingSeconds:0, heatingRemainingSeconds:0 };
function setup(t, timeoutMs = 120) {
  const c = new EventEmitter(); c.connected = true; c.subscribe = (topics, options, cb) => cb(null, topics.map(topic => ({ topic, qos:1 })));
  c.sent = []; c.publish = (topic, data, options, cb) => { c.sent.push({ topic, value: JSON.parse(data), options }); cb?.(); }; c.end = () => {};
  const bridge = createAutomationBridge({ url:'mqtt://test', prefix:'p', room:'room-1', device:'esp32-1', timeoutMs, connect: () => c });
  c.emit('connect'); t.after(() => bridge.close());
  const emit = (suffix, value, retained = false) => c.emit('message', 'p/automation/'+suffix, Buffer.from(JSON.stringify(value)), { retain: retained });
  const config = (revision = 8, patch = {}) => ({ version:1, room:'room-1', device:'esp32-1', uptimeMs:1000, revision, settings:{ ...settings, ...patch } });
  return { c, bridge, emit, config };
}
const tick = () => new Promise(r => setImmediate(r));
test('fresh correlated ACK plus coherent state/config required; snapshots and foreign ACKs ignored', async t => {
  const { c, bridge, emit, config } = setup(t);
  const promise = bridge.read(); await tick(); const cmd = c.sent[0]; assert.equal(cmd.options.retain,false);
  emit('config/state',config()); emit('state',state);
  const ack = { ...state, requestId:cmd.value.requestId, ok:true, revision:8 };
  emit('ack',{ ...ack, requestId:'someone-else' }); emit('ack',ack,true);
  let resolved = false; promise.then(() => resolved = true); await tick(); assert.equal(resolved,false);
  emit('ack',ack); const result = await promise; assert.equal(result.confirmed,true); assert.equal(result.configuration.revision,8);
});
test('timeout never claims success and invalid sensor state cannot complete the request', async t => {
  const { c, bridge, emit, config } = setup(t,30);
  const promise = bridge.read(); const failure = assert.rejects(promise,e => e.status === 504 && e.code === 'confirmation_timeout'); await tick();
  emit('config/state',config()); emit('state',{ ...state, large:'false' }); emit('ack',{ ...state, requestId:c.sent[0].value.requestId, ok:true, revision:8 }); await failure;
});
test('writes validate merged settings and revision before sending; confirmed patch must match', async t => {
  const { c, bridge, emit, config } = setup(t,200);
  const promise = bridge.update(8,{ comfort:21 }); await tick();
  emit('config/state',config()); emit('state',state); emit('ack',{ ...state, requestId:c.sent[0].value.requestId, ok:true, revision:8 }); await tick();
  assert.equal(c.sent[1].value.expectedRevision,8); assert.deepEqual(c.sent[1].value.settings,{ comfort:21 });
  emit('ack',{ ...state, requestId:c.sent[1].value.requestId, ok:true, revision:9 }); emit('state',{ ...state, configRevision:9 }); emit('config/state',config(9,{ comfort:21 }));
  assert.equal((await promise).configuration.settings.comfort,21);
  const conflict = bridge.update(7,{ comfort:22 }); const failure = assert.rejects(conflict,e => e.status === 409); await tick();
  const last = c.sent.at(-1); emit('config/state',config(9,{comfort:21})); emit('state',{...state,configRevision:9});emit('ack',{ ...state,requestId:last.value.requestId,ok:true,revision:9 });await failure;
  assert.equal(c.sent.filter(s=>s.topic.endsWith('/config/set')).length,1);
});
test('validation rejects unknowns, coercion and inconsistent cross-field values', () => {
  for (const patch of [{comfort:true},{nightStart:1440},{absenceSeconds:0},{manualSeconds:'300'},{lightThreshold:20,lightHysteresis:20},{eco:22},{comfort:31},{useLightSensor:1},{unknown:1},{}]) assert.throws(()=>validateSettings(patch),ControlError);
  assert.equal(validateSettings({comfort:21}).comfort,21);
});
test('HTTP validates before dispatch, preserves timeout/conflict, restricts web origins', async t => {
  let calls = 0;
  const api = createServer({ query:async()=>[], allowedOrigins:['http://local.test'], automation:{
    read:async()=>({confirmed:true}), update:async()=>{calls++;throw new ControlError(409,'revision_conflict','Rechargez.');},
    mode:async()=>{throw new ControlError(504,'confirmation_timeout','Sans confirmation.');},
  } });
  await new Promise(r=>api.listen(0,'127.0.0.1',r));t.after(()=>api.close());const base=`http://127.0.0.1:${api.address().port}/api/v1/automation`;
  const patch = body => fetch(base+'/settings',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await patch({expectedRevision:8,settings:{comfort:true}})).status,400);assert.equal(calls,0);
  assert.equal((await patch({expectedRevision:8,settings:{comfort:21}})).status,409);assert.equal(calls,1);
  const timeout=await fetch(base+'/mode',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"mode":"auto"}'});assert.equal(timeout.status,504);assert.equal((await timeout.json()).confirmed,false);
  assert.equal((await fetch(base,{headers:{Origin:'https://unrelated.test'}})).status,403);
  assert.equal((await fetch(base,{headers:{Origin:'http://local.test'}})).headers.get('Access-Control-Allow-Origin'),'http://local.test');
  assert.equal((await fetch(base+'?room=unknown')).status,400);
});
