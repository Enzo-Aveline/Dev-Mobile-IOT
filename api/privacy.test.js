'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {exportQuery,exportPage}=require('./privacy');
test('export cursor keeps rows sharing a timestamp distinct and rejects injection',()=>{
  const records=Array.from({length:1001},(_,i)=>({time:'2026-11-27T10:00:00Z',key:'room|field|'+String(i).padStart(4,'0'),measurement:'room',field:'field',value:'false',device:'esp32-1',lamp:''}));
  const first=exportPage(records);
  assert.equal(first.records.length,1000);assert.equal(first.records[0].value,'false');
  const flux=exportQuery({bucket:'smartroom',room:'room-1',start:'2026-11-26T00:00:00Z',end:'2026-11-27T11:00:00Z',cursor:first.nextCursor});
  assert.match(flux,/r.key > "room\|field\|0999"/);
  assert.equal(exportPage(records.slice(1000)).nextCursor,null);
  assert.throws(()=>exportQuery({cursor:Buffer.from(JSON.stringify(['2026-11-27','evil" |> from()'])).toString('base64url')}));
});

test('privacy routes require the mobile role and room, and exports respect an erasure cutoff',async t=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),https=require('node:https');
  const {spawnSync}=require('node:child_process');const {createHash,randomBytes}=require('node:crypto');
  const {createServer}=require('./server');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sr-privacy-api-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  assert.equal(spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',dir+'/key','-out',dir+'/cert']).status,0);
  const token=randomBytes(32).toString('base64url');
  const registry=dir+'/registry';fs.writeFileSync(registry,JSON.stringify({version:1,sessions:[{hash:createHash('sha256').update(token).digest('hex'),role:'mobile',room:'room-1',expiresAt:Date.now()+60000}]}));
  const cutoff=Date.now()-30000;let calls=0;
  const ca=fs.readFileSync(dir+'/cert');
  const server=createServer({tls:{key:fs.readFileSync(dir+'/key'),cert:ca},authRegistry:registry,
    privacy:{policy:()=>({discardBefore:0,deletedBefore:cutoff}),call:async()=>{calls++;return{status:200,data:{enabled:true}};}},
    query:async flux=>{assert(flux.includes(new Date(cutoff).toISOString()));return[];}});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
  const get=(route,auth)=>new Promise((resolve,reject)=>https.get(`https://127.0.0.1:${server.address().port}${route}`,{ca,headers:auth?{Authorization:'Bearer '+auth}:{}},r=>{r.resume();r.on('end',()=>resolve(r.statusCode));}).on('error',reject));
  assert.equal(await get('/api/v1/privacy'),401);
  assert.equal(await get('/api/v1/privacy/notice'),200);
  assert.equal(await get('/api/v1/privacy?room=other',token),403);assert.equal(calls,0);
  assert.equal(await get('/api/v1/privacy?room=room-1',token),200);assert.equal(calls,1);
  assert.equal(await get('/api/v1/privacy/export?room=room-1',token),200);
});
