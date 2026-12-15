'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {EnrollmentState,digest}=require('../state');
const {roleDefinition}=require('../policy');
function setup(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sr-enroll-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let now=1000000;
  const broker={calls:[],async provision(v){this.calls.push(['provision',v]);},async disable(v){this.calls.push(['disable',v]);}};
  const principals=Object.fromEntries(['device','mobile','api','collector'].map(role=>[role,{id:role,role,room:'room-1',device:'esp32-1',prefix:'test/room',endpoint:'lan'}]));
  const state=new EnrollmentState({file:path.join(dir,'db.json'),registry:path.join(dir,'api.json'),broker,principals,
    endpoints:{lan:{mqtt:{url:'mqtts://localhost:8883',wssUrl:'wss://localhost:8884/mqtt'},apiUrl:'https://localhost:3443'}},ca:'PUBLIC CERTIFICATE',now:()=>now,accessSeconds:10,refreshSeconds:100});
  return {state,broker,dir,advance:ms=>{now+=ms;}};
}
test('one-time code grants server-defined identity, CA and distinct credentials without storing plaintext',async t=>{
  const {state,dir}=setup(t),{code}=await state.createCode('mobile');
  const grant=await state.enroll(code);
  assert.equal(grant.client.role,'mobile');assert.equal(grant.client.room,'room-1');assert.equal(grant.mqtt.ca,'PUBLIC CERTIFICATE');
  assert.match(grant.mqtt.password,/^[A-Za-z0-9_-]{43}$/);assert.notEqual(grant.api.token,grant.mqtt.password);
  const persisted=fs.readFileSync(path.join(dir,'db.json'),'utf8');
  for(const value of [code,grant.refreshToken,grant.mqtt.password,grant.api.token])assert.ok(!persisted.includes(value));
  assert.equal(fs.statSync(path.join(dir,'db.json')).mode&0o777,0o600);
  await assert.rejects(state.enroll(code),e=>e.status===401);
});
test('invalid, expired, superseded and concurrently replayed codes fail closed',async t=>{
  const {state,advance}=setup(t);
  await assert.rejects(state.enroll('wrong'),e=>e.status===401);
  const old=await state.createCode('device'),current=await state.createCode('device');
  await assert.rejects(state.enroll(old.code),e=>e.status===401);
  const results=await Promise.allSettled([state.enroll(current.code),state.enroll(current.code)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  const expired=await state.createCode('api');advance(600001);
  await assert.rejects(state.enroll(expired.code),e=>e.status===401);
});
test('refresh rotates both secrets, invalidates old API token and rejects replay once confirmed',async t=>{
  const {state,dir,broker}=setup(t),code=await state.createCode('mobile');
  const first=await state.enroll(code.code),second=await state.refresh(first.refreshToken);
  assert.equal(second.mqtt.username,first.mqtt.username);assert.notEqual(first.mqtt.password,second.mqtt.password);
  assert.deepEqual(await state.confirm(second.refreshToken),{confirmed:true});
  await assert.rejects(state.refresh(first.refreshToken),e=>e.status===401);
  const registry=JSON.parse(fs.readFileSync(path.join(dir,'api.json'),'utf8'));
  assert.ok(!registry.sessions.some(s=>s.hash===digest(first.api.token)));
  assert.ok(registry.sessions.some(s=>s.hash===digest(second.api.token)));
  assert.equal(broker.calls.at(-1)[1].existing,true);
});
test('expiration disables MQTT access but an unexpired refresh can renew it; revocation prevents renewal',async t=>{
  const {state,advance,broker,dir}=setup(t),code=await state.createCode('device');
  const first=await state.enroll(code.code);advance(10001);await state.expire();
  assert.ok(broker.calls.some(c=>c[0]==='disable' && c[1]===first.mqtt.username));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'api.json'),'utf8')).sessions.length,0);
  const second=await state.refresh(first.refreshToken);await state.revoke('device');
  await assert.rejects(state.refresh(second.refreshToken),e=>e.status===401);
});
test('a renewal reply lost by the network can be retried, without keeping older tokens',async t=>{
  const {state}=setup(t),{code}=await state.createCode('mobile');
  const first=await state.enroll(code);
  const lost=await state.refresh(first.refreshToken); // This reply never reaches the phone.
  const retried=await state.refresh(first.refreshToken);
  await assert.rejects(state.refresh(lost.refreshToken),e=>e.status===401);
  await assert.rejects(state.confirm(first.refreshToken),e=>e.status===401);
  const next=await state.refresh(retried.refreshToken);
  await assert.rejects(state.refresh(first.refreshToken),e=>e.status===401);
  await state.revoke('mobile');
  for(const token of [retried.refreshToken,next.refreshToken])await assert.rejects(state.refresh(token),e=>e.status===401);
});
test('association lasts 90 days without use by default',async t=>{
  const {state}=setup(t),standard=new EnrollmentState({...state,file:state.file+'.default',registry:state.registry+'.default',accessSeconds:undefined,refreshSeconds:undefined});
  const {code}=await standard.createCode('mobile'),grant=await standard.enroll(code);
  assert.equal(grant.refreshExpiresAt-state.now(),90*86400000);
});
test('broker failure burns the bootstrap code and never returns working credentials',async t=>{
  const {state,broker}=setup(t),code=await state.createCode('mobile');
  broker.provision=async()=>{throw new Error('offline');};
  await assert.rejects(state.enroll(code.code));await assert.rejects(state.enroll(code.code),e=>e.status===401);
});
test('roles separate telemetry, commands and control; no unbounded topic wildcard',()=>{
  const p={id:'test',prefix:'test/room'};
  const mobile=roleDefinition({...p,role:'mobile'}),device=roleDefinition({...p,role:'device'}),collector=roleDefinition({...p,role:'collector'});
  assert.ok(!mobile.acls.some(a=>a.acltype==='publishClientSend'&&a.topic.endsWith('/sensors/room')));
  assert.ok(!device.acls.some(a=>a.acltype==='publishClientSend'&&a.topic.endsWith('/led/set')));
  assert.deepEqual(collector.acls.filter(a=>a.acltype==='publishClientSend').map(a=>a.topic),['test/room/history/ack']);
  assert.ok(device.acls.some(a=>a.acltype==='publishClientSend'&&a.topic==='test/room/device/status'));
  assert.ok(!mobile.acls.some(a=>a.acltype==='publishClientSend'&&a.topic==='test/room/device/status'));
  for(const role of [mobile,device,collector])assert.ok(role.acls.every(a=>!a.topic.includes('#')&&!a.topic.includes('$CONTROL')));
  assert.throws(()=>roleDefinition({...p,prefix:'evil/#',role:'mobile'}));
});

test('revocation burns pending pairing codes even if broker control is unavailable',async t=>{
  const {state,broker}=setup(t);
  const first=await state.createCode('mobile');await state.enroll(first.code);
  const pending=await state.createCode('mobile');broker.disable=async()=>{throw new Error('broker down');};
  await assert.rejects(state.revoke('mobile'));
  await assert.rejects(state.enroll(pending.code),e=>e.status===401);
});
