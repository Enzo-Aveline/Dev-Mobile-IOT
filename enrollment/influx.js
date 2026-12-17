'use strict';
const fs=require('node:fs');
const path=require('node:path');
const https=require('node:https');
const http=require('node:http');
function readEnv(file='infra/.env') {
  return Object.fromEntries(fs.readFileSync(file,'utf8').split(/\r?\n/).filter(l=>/^[A-Z_][A-Z0-9_]*=/.test(l)).map(l=>{const i=l.indexOf('=');return[l.slice(0,i),l.slice(i+1)];}));
}
function influxRequest(base,route,token,body,ca) {
  const url=new URL(route,base);const bytes=body?JSON.stringify(body):null;
  return new Promise((resolve,reject)=>{
    const req=(url.protocol==='https:'?https:http).request(url,{method:body?'POST':'GET',ca,rejectUnauthorized:true,
      headers:{Authorization:`Token ${token}`,...(bytes?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(bytes)}:{})}},res=>{
      let chunks=[],size=0;res.on('data',c=>{size+=c.length;if(size>1024*1024)req.destroy(new Error('Response too large'));else chunks.push(c);});
      res.on('end',()=>{if(res.statusCode<200||res.statusCode>=300)return reject(new Error(`InfluxDB request refused (${res.statusCode})`));try{resolve(JSON.parse(Buffer.concat(chunks).toString()));}catch{reject(new Error('Invalid InfluxDB response'));}});
    });req.setTimeout(15000,()=>req.destroy(new Error('InfluxDB timeout')));req.on('error',()=>reject(new Error('InfluxDB unavailable or certificate invalid')));req.end(bytes);
  });
}
async function provisionInflux(dir,base='http://127.0.0.1:8086') {
  const env=readEnv();const ca=base.startsWith('https:')?fs.readFileSync(path.join(dir,'public/https-ca.pem')):undefined;
  const call=(route,body)=>influxRequest(base,route,env.INFLUX_TOKEN,body,ca);
  const org=(await call('/api/v2/orgs?org='+encodeURIComponent(env.INFLUX_ORG||'smartroom'))).orgs?.[0];
  const bucket=(await call('/api/v2/buckets?name='+encodeURIComponent(env.INFLUX_BUCKET||'smartroom'))).buckets?.find(b=>b.orgID===org?.id);
  if(!org||!bucket)throw new Error('Existing SmartRoom bucket not found; migration stopped');
  for(const [service,action]of [['api','read'],['collector','write']]){
    const target=path.join(dir,'clients',service,'influx-token');
    if(fs.existsSync(target))continue;
    const grant=await call('/api/v2/authorizations',{orgID:org.id,description:`smartroom-secure-${service}`,permissions:[{action,resource:{type:'buckets',id:bucket.id,orgID:org.id}}]});
    fs.mkdirSync(path.dirname(target),{recursive:true,mode:0o700});fs.writeFileSync(target,grant.token+'\n',{mode:0o600,flag:'wx'});
  }
  console.log('InfluxDB: dedicated read/write tokens ready; existing bucket preserved.');
}
module.exports={readEnv,provisionInflux,influxRequest};
if(require.main===module)provisionInflux(path.resolve('.security'),process.argv[2]).catch(()=>{console.error('InfluxDB token provisioning failed; inspect configuration without displaying secrets.');process.exit(1);});
