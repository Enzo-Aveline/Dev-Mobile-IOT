'use strict';
// Run against the owner's local stack. Uses only a temporary mobile association,
// reads existing history, and verifies denied InfluxDB operations (no sensor writes).
const fs=require('node:fs'),net=require('node:net'),https=require('node:https');
const {readEnv}=require('../influx');
const {httpsRequest}=require('../../shared/security-node/client');
const env=readEnv('.security/compose.env'),cfg=readEnv(),ca=fs.readFileSync('.security/public/https-ca.pem');
const base=`https://${env.SECURITY_HOST}`;
async function admin(action){require('node:child_process').execFileSync('docker',['compose','--env-file','infra/.env','--env-file','.security/compose.env','-f','compose.secure.yaml','exec','-T','enrollment','node','admin.js',action,'mobile-1'],{stdio:['ignore','pipe','pipe']});}
function request(url,token,method='GET',body,headers={}){return new Promise((resolve,reject)=>{const req=https.request(url,{ca,method,headers:{...(token?{Authorization:token}:{}),...headers}},r=>{let text='';r.on('data',d=>text+=d);r.on('end',()=>resolve({status:r.statusCode,text}));});req.on('error',reject);req.end(body);});}
function check(condition,label){if(!condition)throw new Error(label);console.log('PASS '+label);}
(async()=>{
  const bootstrap=await admin('code');
  try{
    const code=fs.readFileSync('.security/outbox/mobile-1-code.txt','utf8').trim();
    const grant=await httpsRequest(base+':8443','/v1/enroll',{code},ca);
    check((await request(base+':3443/api/v1/history')).status===401,'API denies anonymous history');
    const history=await request(base+':3443/api/v1/history?metric=lux&range=30d','Bearer '+grant.api.token);
    check(history.status===200,'HTTPS API reads preserved InfluxDB history');
    const data=JSON.parse(history.text);console.log('History points returned: '+(data.points?.length||0));
    if(process.argv.includes('--arduino'))for(const metric of ['temperature','humidity','lux','motion','mode']){
      const response=await request(base+':3443/api/v1/state?metric='+metric,'Bearer '+grant.api.token);
      const sample=JSON.parse(response.text);
      check(response.status===200 && sample.freshness==='recent' && sample.ageMs<20000,'Physical Arduino → MQTT TLS → collector → InfluxDB → HTTPS API: '+metric);
    }

    check((await request(base+':3443/api/v1/history?room=room-2','Bearer '+grant.api.token)).status===403,'API room isolation');
    const org=encodeURIComponent(cfg.INFLUX_ORG||'smartroom'),bucket=encodeURIComponent(cfg.INFLUX_BUCKET||'smartroom');
    const read=fs.readFileSync('.security/clients/api/influx-token','utf8').trim(),write=fs.readFileSync('.security/clients/collector/influx-token','utf8').trim();
    check((await request('https://127.0.0.1:8086/api/v2/buckets')).status===401,'InfluxDB denies anonymous access');
    check((await request(`https://127.0.0.1:8086/api/v2/write?org=${org}&bucket=${bucket}`,'Token '+read,'POST','security_permission_probe value=1')).status===403,'API InfluxDB token cannot write');
    const query=JSON.stringify({query:`from(bucket: "${cfg.INFLUX_BUCKET||'smartroom'}") |> range(start: -1h) |> limit(n:1)`,type:'flux'});
    check([401,403,404].includes((await request(`https://127.0.0.1:8086/api/v2/query?org=${org}`,'Token '+write,'POST',query,{'Content-Type':'application/json'})).status),'Collector InfluxDB token cannot read');
    await admin('revoke');check((await request(base+':3443/api/v1/history','Bearer '+grant.api.token)).status===401,'API revocation takes effect immediately');
  }finally{await admin('revoke');fs.unlinkSync('.security/outbox/mobile-1-code.txt');}
})().catch(e=>{console.error(e.message);process.exit(1)});
