'use strict';
// Integration uses a temporary bucket and temporary credentials. Production
// association, history and privacy controls are never changed by this recipe.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),https=require('node:https');
const {randomBytes,createHash}=require('node:crypto');
const {InfluxDB}=require('../collector/node_modules/@influxdata/influxdb-client');
const {readEnv}=require('../enrollment/influx');
const {PrivateHistory,createPrivacyServer}=require('../collector/privacy');
const {createServer}=require('../api/server');
const {privacyBridge}=require('../api/privacy');
const env=readEnv(),ca=fs.readFileSync('.security/public/https-ca.pem');
const admin=env.INFLUX_TOKEN;
function request(url,method='GET',token,body,contentType='application/json') {
  return new Promise((resolve,reject)=>{
    const req=https.request(url,{method,ca,headers:{...(token?{Authorization:token}:{}),'Content-Type':contentType,...(body?{'Content-Length':Buffer.byteLength(body)}:{})}},res=>{
      let text='';res.on('data',c=>text+=c);res.on('error',reject);res.on('end',()=>resolve({status:res.statusCode,text}));
    });
    req.setTimeout(10000,()=>req.destroy(new Error('Test request timeout')));req.on('error',reject);req.end(body);
  });
}
async function db(route,method='GET',body,token=admin,contentType='application/json') {
  const r=await request('https://127.0.0.1:8086/api/v2/'+route,method,'Token '+token,body,contentType);
  if(r.status<200||r.status>=300)throw new Error('InfluxDB test operation failed '+r.status+' '+r.text.slice(0,300));
  return r.text?JSON.parse(r.text):null;
}
const check=(condition,label)=>{if(!condition)throw new Error(label);console.log('PASS '+label);};
(async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sr-privacy-live-'));
  const credentials=[];let bucket,collector,api;
  try {
    const org=(await db('orgs?org='+encodeURIComponent(env.INFLUX_ORG))).orgs[0];
    bucket=await db('buckets','POST',JSON.stringify({orgID:org.id,name:'sr-privacy-qa-'+randomBytes(6).toString('hex'),retentionRules:[]}));
    for(const action of ['read','write'])credentials.push(await db('authorizations','POST',JSON.stringify({orgID:org.id,description:'temporary privacy integration',permissions:[{action,resource:{type:'buckets',id:bucket.id,orgID:org.id}}]})));
    const [read,write]=credentials;
    const params=new URLSearchParams({org:org.id,bucket:bucket.id,precision:'ms'});
    const file=path.join(dir,'state.json'),registry=path.join(dir,'registry.json');
    const token=randomBytes(32).toString('base64url');
    fs.writeFileSync(registry,JSON.stringify({version:1,sessions:[{role:'mobile',room:'privacy-qa',expiresAt:Date.now()+120000,hash:createHash('sha256').update(token).digest('hex')}]}));
    const store=new PrivateHistory({file,
      write:(_events,time)=>db('write?'+params,'POST','room_presence,room=privacy-qa,device=test motion=false '+time,write.token,'text/plain'),
      erase:until=>db('delete?'+params,'POST',JSON.stringify({start:'1970-01-01T00:00:00Z',stop:new Date(until).toISOString(),predicate:'room="privacy-qa"'}),write.token).catch(e=>{console.error(e.message);throw e;})});
    const before=Date.now()-10000;
    await store.record([{}],before);
    const q=new InfluxDB({url:'https://127.0.0.1:8086',token:read.token,transportOptions:{agent:new https.Agent({ca})}}).getQueryApi(env.INFLUX_ORG);
    collector=createPrivacyServer({store,room:'privacy-qa',registry,tls:{key:fs.readFileSync('.security/collector/https.key'),cert:fs.readFileSync('.security/collector/https.crt')}});
    await new Promise(r=>collector.listen(0,'127.0.0.1',r));
    api=createServer({bucket:bucket.name,room:'privacy-qa',query:flux=>q.collectRows(flux),authRegistry:registry,
      privacy:privacyBridge({url:'https://127.0.0.1:'+collector.address().port,caFile:'.security/public/https-ca.pem',stateFile:file}),
      tls:{key:fs.readFileSync('.security/api/https.key'),cert:fs.readFileSync('.security/api/https.crt')}});
    await new Promise(r=>api.listen(0,'127.0.0.1',r));
    const base='https://127.0.0.1:'+api.address().port+'/api/v1/privacy';
    const call=(suffix='',method='GET',body)=>request(base+suffix+(suffix.includes('?')?'&':'?')+'room=privacy-qa',method,'Bearer '+token,body?JSON.stringify(body):undefined);
    check((await request(base)).status===401,'Privacy management requires authentication');
    let r=await call('/export');let exported=JSON.parse(r.text);
    check(r.status===200&&exported.records.length===1&&exported.records[0].value==='false','Authenticated export includes real InfluxDB false values');
    check((await call('/recording','PATCH',{enabled:false})).status===200,'Recording paused through HTTPS API and collector');
    const during=Date.now();await store.record([{}],during);
    check(JSON.parse((await call('/export')).text).records.length===1,'Existing history remains accessible during pause');
    await new Promise(r=>setTimeout(r,20));
    check((await call('/recording','PATCH',{enabled:true})).status===200,'Recording resumed');
    await store.record([{}],during);
    check(JSON.parse((await call('/export')).text).records.length===1,'Paused-period replay is discarded');
    check((await call('/history','DELETE',{confirmRoom:'other',requestId:'test-erasure-0001'})).status===400,'Deletion requires room confirmation');
    r=await call('/history','DELETE',{confirmRoom:'privacy-qa',requestId:'test-erasure-0001'});
    if(r.status!==200)console.log(r.status,r.text);
    check(r.status===200,'Deletion completed with the collector write-only token');
    check((await q.collectRows(`from(bucket:"${bucket.name}") |> range(start:-1h)`)).length===0,'Deletion actually removed temporary InfluxDB records');
    await store.record([{}],before);
    check(JSON.parse((await call('/export')).text).records.length===0,'Buffered old data cannot reappear after erasure');
    await new Promise(r=>setTimeout(r,20));await store.record([{}],Date.now());
    check(JSON.parse((await call('/export')).text).records.length===1,'Fresh data resumes after erasure');
  } finally {
    api?.close();collector?.close();
    for(const c of credentials)await db('authorizations/'+c.id,'DELETE');
    if(bucket)await db('buckets/'+bucket.id,'DELETE');
    fs.rmSync(dir,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e.message);process.exitCode=1;});
