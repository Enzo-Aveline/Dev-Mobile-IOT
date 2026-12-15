'use strict';
// Uses an isolated broker, CA, registry and topic prefix. Never uses the live Arduino.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const https=require('node:https');
const mqtt=require('mqtt');
const {spawnSync}=require('node:child_process');
const {setup}=require('../setup');
const {randomBytes}=require('node:crypto');
fs.mkdirSync('.security',{recursive:true,mode:0o700});
const dir=fs.mkdtempSync(path.resolve('.security/qa-'));
const project='sr-security-qa-'+randomBytes(4).toString('hex');
const prefix='qa/'+project;
const compose=['compose','-p',project,'--env-file',path.join(dir,'compose.env'),'-f','compose.security-base.yaml'];
const sockets=[];
function docker(args){const r=spawnSync('docker',[...compose,...args],{encoding:'utf8'});if(r.status!==0)throw new Error('Isolated Docker command failed: '+r.stderr.slice(-1200));return r.stdout;}
function request(route,body,ca=fs.readFileSync(path.join(dir,'public/https-ca.pem'))){
  return new Promise((resolve,reject)=>{
    const bytes=JSON.stringify(body),req=https.request('https://127.0.0.1:24443'+route,{method:'POST',ca,rejectUnauthorized:true,headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(bytes)}},res=>{
      let text='';res.on('data',c=>text+=c);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(text)}));
    });req.setTimeout(10000,()=>req.destroy(new Error('HTTPS timeout')));req.on('error',reject);req.end(bytes);
  });
}
async function enroll(id){docker(['exec','-T','enrollment','node','admin.js','code',id]);const code=fs.readFileSync(path.join(dir,'outbox',id+'-code.txt'),'utf8').trim();const r=await request('/v1/enroll',{code});assert.equal(r.status,200);return {grant:r.body,code};}
async function connect(grant,extra={},web=false){
  return new Promise((resolve,reject)=>{
    const c=mqtt.connect(web?grant.mqtt.wssUrl:grant.mqtt.url,{ca:web?fs.readFileSync(path.join(dir,'public/https-ca.pem')):grant.mqtt.ca,
      wsOptions:{ca:fs.readFileSync(path.join(dir,'public/https-ca.pem')),rejectUnauthorized:true},
      clientId:grant.mqtt.clientId,username:grant.mqtt.username,password:grant.mqtt.password,protocolVersion:4,
      clean:true,reconnectPeriod:0,connectTimeout:5000,rejectUnauthorized:true,...extra});
    sockets.push(c);let done=false;
    const timer=setTimeout(()=>finish(new Error('MQTT connect timeout')),6500);
    function finish(error){if(done)return;done=true;clearTimeout(timer);if(error){c.end(true);reject(error);}else resolve(c);}
    c.on('connect',()=>finish());c.on('error',e=>finish(e));c.on('close',()=>{if(!done)finish(new Error('MQTT refused'));});
  });
}
const subscribe=(c,topic)=>new Promise((resolve,reject)=>c.subscribe(topic,{qos:1},(e,g)=>e?reject(e):resolve(g)));
async function runTests(){
  setup({dir,host:'127.0.0.1',prefix,accessSeconds:20,ports:{enrollment:24443,mqtt:24883,wss:24884}});
  docker(['up','-d','--build','--wait','--wait-timeout','120']);
  const {grant:device,code}=await enroll('arduino-1');
  assert.equal((await request('/v1/enroll',{code})).status,401);
  assert.equal((await request('/v1/enroll',{code:'invalid'})).status,401);
  await assert.rejects(request('/v1/enroll',{code},null));
  console.log('PASS HTTPS trust, valid enrollment and code replay rejection');
  const {grant:mobile}=await enroll('mobile-1');
  // The iPhone announces https://host:port of the WebSocket as its origin; other sites are refused.
  const m=await connect(mobile,{wsOptions:{ca:fs.readFileSync(path.join(dir,'public/https-ca.pem')),rejectUnauthorized:true,origin:'https://127.0.0.1:24884'}},true);
  await assert.rejects(connect(mobile,{wsOptions:{ca:fs.readFileSync(path.join(dir,'public/https-ca.pem')),rejectUnauthorized:true,origin:'https://evil.example'}},true));
  console.log('PASS WSS accepts the iPhone origin and refuses an unknown one');
  // Every topic the app subscribes to must be granted: a single refusal leaves it offline.
  const source=fs.readFileSync('mobile/src/useRoom.ts','utf8').match(/const topics = \[([^\]]+)\]/)[1];
  const appTopics=[...source.matchAll(/'([^']+)'/g)].map(x=>prefix+'/'+x[1]);assert.ok(appTopics.length>=6);
  assert.deepEqual((await subscribe(m,appTopics)).map(g=>g.qos),appTopics.map(()=>1));
  console.log(`PASS the ${appTopics.length} subscriptions of the app are granted`);
  // Last will: the broker announces the device loss to the app.
  const statusTopic=prefix+'/device/status',will={topic:statusTopic,payload:'offline',qos:1,retain:true};
  const lost=await connect(device,{will});
  await new Promise((resolve,reject)=>lost.publish(statusTopic,'online',{qos:1,retain:true},e=>e?reject(e):resolve()));
  const statuses=[];m.on('message',(topic,data)=>{if(topic===statusTopic)statuses.push(data.toString());});
  await subscribe(m,statusTopic);await new Promise(r=>setTimeout(r,300));
  const cut=Date.now();lost.stream.destroy();
  while(statuses.at(-1)!=='offline'&&Date.now()-cut<5000)await new Promise(r=>setTimeout(r,10));
  assert.deepEqual(statuses,['online','offline']);
  console.log(`PASS last will: device reported offline ${Date.now()-cut} ms after its connection closed`);
  const d=await connect(device,{will});
  await assert.rejects(connect(device,{password:'wrong-password'}));
  await assert.rejects(connect(device,{ca:fs.readFileSync(path.join(dir,'public/https-ca.pem'))}));
  await assert.rejects(subscribe(m,prefix+'/#'));
  await assert.rejects(subscribe(d,'another-room/#'));
  await subscribe(d,prefix+'/led/set');
  const received=new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(new Error('Authorized command not delivered')),2000);d.once('message',(topic,data)=>{clearTimeout(t);resolve(data.toString());});});
  m.publish(prefix+'/led/set','{"on":true}',{qos:1,retain:false});
  assert.equal(await received,'{"on":true}');
  // The device cannot impersonate a mobile command publisher, even on a subscribed topic.
  let forbidden=false;d.on('message',(topic,data)=>{if(data.toString()==='forbidden')forbidden=true;});
  d.publish(prefix+'/led/set','forbidden',{qos:1,retain:false});
  await new Promise(r=>setTimeout(r,400));assert.equal(forbidden,false);
  console.log('PASS MQTT TLS, WSS, authentication and topic ACLs');
  const renewed=await request('/v1/refresh',{refreshToken:mobile.refreshToken});assert.equal(renewed.status,200);
  assert.equal((await request('/v1/confirm',{refreshToken:renewed.body.refreshToken})).status,200);
  assert.equal((await request('/v1/refresh',{refreshToken:mobile.refreshToken})).status,401);
  await assert.rejects(connect(mobile));const current=await connect(renewed.body,{},true);
  docker(['exec','-T','enrollment','node','admin.js','revoke','mobile-1']);
  await assert.rejects(connect(renewed.body));
  assert.equal((await request('/v1/refresh',{refreshToken:renewed.body.refreshToken})).status,401);
  current.end(true);
  console.log('PASS rotation, old-password rejection and revocation');
  const {grant:expiring}=await enroll('mobile-1');const active=await connect(expiring);
  const closed=new Promise(resolve=>active.once('close',resolve));
  docker(['stop','enrollment']);
  await Promise.race([closed,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Expired session stayed connected')),24000))]);
  await assert.rejects(connect(expiring));
  console.log('PASS MQTT expiry remains enforced while enrollment is stopped');
}
runTests().then(()=>console.log('Security integration passed')).catch(error=>{console.error(error.message);process.exitCode=1;})
.finally(()=>{for(const c of sockets)c.end(true);try{docker(['down']);}catch{}fs.rmSync(dir,{recursive:true,force:true});});
