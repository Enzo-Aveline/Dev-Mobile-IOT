'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {PrivateHistory}=require('./privacy');
const {minimumTime}=require('../shared/privacy/policy');
function fixture(t,overrides={}) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'smartroom-privacy-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let now=Date.UTC(2026,10,27,12);
  const written=[];
  const store=new PrivateHistory({file:path.join(dir,'state.json'),now:()=>now,
    write:async(events,time)=>written.push({events,time}),erase:async()=>{},...overrides});
  return {store,written,advance:()=>{now+=10000;},time:()=>now};
}
test('pause keeps existing history readable and permanently rejects samples from the paused period',async t=>{
  const {store,written,advance,time}=fixture(t);
  await store.record([{}],time());
  await store.recording(false);
  const during=time();advance();
  await store.record([{}],time());
  assert.equal(written.length,1);
  assert.ok(minimumTime(store.policy,time())<during);
  await store.recording(true);
  await store.record([{}],during);
  await store.record([{}],time());
  assert.equal(written.length,2);
});
test('delete waits for an in-flight write and rejects an Arduino replay even after process restart',async t=>{
  let release,started;
  const running=new Promise(r=>{started=r;});const inflight=new Promise(r=>{release=r;});
  const order=[];
  const {store,time,advance}=fixture(t,{write:async()=>{started();await inflight;order.push('write');},erase:async()=>order.push('erase')});
  const before=time();advance();
  const writing=store.record([{}],before);await running;
  const deleting=store.remove();release();await writing;await deleting;
  assert.deepEqual(order,['write','erase']);
  const restarted=new PrivateHistory({file:store.file,write:async()=>assert.fail('Deleted sample replayed'),erase:async()=>{}});
  await restarted.record([{}],before);
});
test('database outage leaves a durable deletion request which is retried without changing its cutoff',async t=>{
  let online=false,cutoff;
  const {store,time}=fixture(t,{erase:async at=>{cutoff=at;if(!online)throw new Error('offline');}});
  await assert.rejects(store.remove());
  assert.equal(store.policy.deletionPending,true);
  const saved=JSON.parse(fs.readFileSync(store.file));
  assert.equal(saved.deletedBefore,time());
  online=true;await store.reconcile();
  assert.equal(cutoff,saved.deletedBefore);assert.equal(store.policy.deletionPending,false);
});
test('realtime retries are filtered by erasure and retention, preserving false and zero values',async t=>{
  const {store,written,time,advance}=fixture(t);
  store.queue({fields:{on:false,temperature:0}},time());
  await store.flush();assert.equal(written[0].events[0].event.fields.on,false);
  store.queue({},time());advance();await store.remove();await store.flush();
  assert.equal(written.length,1);
  await store.record([{}],time()-31*86400000);assert.equal(written.length,1);
});

test('retrying an erasure with the same identifier preserves data collected after the first request',async t=>{
  let deletions=0;
  const {store,time,advance,written}=fixture(t,{erase:async()=>{deletions++;}});
  await store.remove('test-erasure-0001');const cutoff=store.policy.deletedBefore;
  advance();await store.record([{}],time());await store.remove('test-erasure-0001');
  assert.equal(store.policy.deletedBefore,cutoff);assert.equal(deletions,1);assert.equal(written.length,1);
});
