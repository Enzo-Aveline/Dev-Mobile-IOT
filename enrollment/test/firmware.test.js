'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const https=require('node:https');
const {execFileSync}=require('node:child_process');
const {generateKeyPairSync,verify,randomBytes}=require('node:crypto');
const {FirmwareStore}=require('../firmware');
const {createServer}=require('../server');
const {container,unlzss,signRelease,message}=require('../../scripts/ota.cjs');
const keys=generateKeyPairSync('ed25519'),device={role:'device'};
const bin=Buffer.concat([Buffer.alloc(5000,0x20),randomBytes(6000),Buffer.from('SmartRoom '.repeat(900)),Buffer.alloc(3000)]);
function setup(t,version=2){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sr-fw-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const r=signRelease(bin,version,keys.privateKey);
  fs.writeFileSync(path.join(dir,r.file),container(bin));fs.writeFileSync(path.join(dir,'release.json'),JSON.stringify(r));
  let now=1000;const logs=[];
  return {dir,r,logs,store:new FirmwareStore({dir,now:()=>now,log:l=>logs.push(l)}),advance:ms=>{now+=ms;}};
}
test('container is compressed, reversible and signed for one version only',()=>{
  const file=container(bin),r=signRelease(bin,2,keys.privateKey),signature=Buffer.from(r.signature,'hex');
  assert.ok(file.length<bin.length);assert.ok(unlzss(file.subarray(20),bin.length).equals(bin));
  assert.equal(file.readUInt32LE(0),file.length-8);assert.equal(file.readUInt32LE(8),0x23411002);
  assert.ok(verify(null,message(r),keys.publicKey,signature));
  assert.ok(!verify(null,message({...r,version:3}),keys.publicKey,signature));
});
test('only a device running an older version receives a single-use link',t=>{
  const {store,advance,logs}=setup(t);
  for(const args of [[{role:'mobile'},'1'],[device,undefined],[device,'2'],[device,'3'],[device,'1\n']])assert.equal(store.offer(...args),null);
  const offer=store.offer(device,'1','none'),token=offer.path.split('/').pop();
  assert.equal(offer.version,2);assert.equal(store.take(token).length,offer.otaSize);assert.equal(store.take(token),null);
  const late=store.offer(device,'1','none').path.split('/').pop();advance(600001);assert.equal(store.take(late),null);
  assert.ok(logs.at(-1).includes('version 1'));
});
test('no release means no offer; a path outside the directory is refused',t=>{
  const {store,dir,r}=setup(t);
  fs.writeFileSync(path.join(dir,'release.json'),JSON.stringify({...r,file:'../secret'}));assert.throws(()=>store.offer(device,'1'));
  fs.rmSync(path.join(dir,'release.json'));assert.equal(store.offer(device,'1'),null);
});
test('HTTPS: offer on renewal, one download, and renewal survives a broken release',async t=>{
  const {store,dir}=setup(t);
  execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes','-days','1','-subj','/CN=localhost','-keyout',path.join(dir,'k'),'-out',path.join(dir,'c')],{stdio:'ignore'});
  const state={refresh:async()=>({version:1,client:device,refreshToken:'x'})};
  const server=createServer({state,firmware:store,tls:{key:fs.readFileSync(path.join(dir,'k')),cert:fs.readFileSync(path.join(dir,'c'))}});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
  const call=(method,url,headers={},body)=>new Promise((resolve,reject)=>{
    const q=https.request({port:server.address().port,host:'127.0.0.1',method,path:url,headers,rejectUnauthorized:false,agent:false},res=>{const c=[];res.on('data',d=>c.push(d));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(c)}));});
    q.on('error',reject);q.end(body);});
  const renew=h=>call('POST','/v1/refresh',{'Content-Type':'application/json',...h},'{"refreshToken":"x"}');
  assert.equal(JSON.parse((await renew()).body).firmware,undefined); // Current firmware: unchanged reply.
  const {firmware}=JSON.parse((await renew({'X-SmartRoom-Firmware':'1','X-SmartRoom-Ota':'none'})).body);
  const got=await call('GET',firmware.path);
  assert.equal(got.status,200);assert.equal(Number(got.headers['content-length']),firmware.otaSize);
  assert.ok(unlzss(got.body.subarray(20),firmware.size).equals(bin));
  assert.equal((await call('GET',firmware.path)).status,404);
  t.mock.method(console,'error',()=>{});
  fs.writeFileSync(path.join(dir,'release.json'),'{');
  const broken=await renew({'X-SmartRoom-Firmware':'1'});
  assert.equal(broken.status,200);assert.equal(JSON.parse(broken.body).firmware,undefined);
});
