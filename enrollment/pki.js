'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {isIP}=require('node:net');
const {X509Certificate}=require('node:crypto');
const {roleDefinition}=require('./policy');
const {atomicJson}=require('./state');
function run(command,args,options={}) {
  const result=spawnSync(command,args,{encoding:'utf8',...options});
  if(result.status!==0){
    let diagnostic=result.error?.message||result.stderr||'command failed';
    for(const secret of (options.input||'').split('\n').filter(v=>v.length>8))diagnostic=diagnostic.replaceAll(secret,'[redacted]');
    throw new Error(`${command} failed: ${diagnostic.slice(-800)}`);
  }
  return result.stdout;
}
function validHost(host) {
  return typeof host==='string' && (isIP(host) || (host.length<=253 && /^[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?$/.test(host)));
}
function generatePki(dir,host) {
  if(!validHost(host))throw new Error('Invalid security hostname');
  for(const sub of ['ca','public','tls','gateway','api','influx','broker','private','registry','outbox','clients/api','clients/collector','collector','privacy'])fs.mkdirSync(path.join(dir,sub),{recursive:true,mode:0o700});
  const createAuthority=(name,label)=>{
    const key=path.join(dir,'ca',`${name}.key`),cert=path.join(dir,'public',`${name}.pem`);
    if(!fs.existsSync(key) && !fs.existsSync(cert))run('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-sha256','-days','3650','-subj',`/CN=${label}`,
      '-addext','basicConstraints=critical,CA:TRUE,pathlen:0','-addext','keyUsage=critical,keyCertSign,cRLSign','-keyout',key,'-out',cert]);
    if(!fs.existsSync(key)||!fs.existsSync(cert))throw new Error('Incomplete CA; refusing to replace trust anchors');
    fs.chmodSync(key,0o600);fs.chmodSync(cert,0o644);
    return {key,cert};
  };
  const https=createAuthority('https-ca','SmartRoom HTTPS Root'),broker=createAuthority('broker-ca','SmartRoom MQTT Root');
  const issue=(target,authority,hosts)=>{
    const key=path.join(dir,target+'.key'),crt=path.join(dir,target+'.crt');
    const names=[...new Set([...hosts,'localhost','127.0.0.1'])];
    if(names.some(h=>!validHost(h)))throw new Error('Invalid certificate hostname');
    const existing=fs.existsSync(crt)?new X509Certificate(fs.readFileSync(crt)):null;
    const trusted=existing && existing.subject===`CN=${names[0]}` && existing.checkIssued(new X509Certificate(fs.readFileSync(authority.cert))) &&
      Date.parse(existing.validTo)>Date.now()+7*86400000 && names.every(h=>isIP(h) ? existing.checkIP(h) && (isIP(h)!==4 || existing.subjectAltName.split(', ').includes('DNS:'+h)) : existing.checkHost(h));
    if(trusted && fs.existsSync(key))return;
    const csr=path.join(dir,target+'.csr'),ext=path.join(dir,target+'.ext');
    fs.writeFileSync(ext,`basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=${names.flatMap(h=>isIP(h)===4?['IP:'+h,'DNS:'+h]:[(isIP(h)?'IP:':'DNS:')+h]).join(',')}\n`,{mode:0o600});
    try{
      run('openssl',['req','-new','-newkey','rsa:2048','-nodes','-subj',`/CN=${names[0]}`,'-keyout',key,'-out',csr]);
      run('openssl',['x509','-req','-in',csr,'-CA',authority.cert,'-CAkey',authority.key,'-CAcreateserial','-days','365','-sha256','-extfile',ext,'-out',crt]);
      fs.chmodSync(key,0o600);fs.chmodSync(crt,0o644);
    }finally{for(const f of [csr,ext])try{fs.unlinkSync(f);}catch{}}
  };
  issue('tls/https',https,[host,'enrollment']);
  issue('api/https',https,[host,'api']);
  issue('collector/https',https,['collector']);
  issue('influx/https',https,['influxdb']);
  issue('broker/mqtt',broker,['secure-broker']);
  issue('gateway/mqtt',broker,[host,'secure-mqtt']);
  issue('gateway/wss',https,[host,'secure-mqtt']);
  run('openssl',['x509','-in',https.cert,'-outform','DER','-out',path.join(dir,'public/https-ca.cer')]);
  return {https,broker};
}
function initializeBroker(dir,principals) {
  const file=path.join(dir,'broker/dynamic-security.json');
  if(fs.existsSync(file))return;
  const password=fs.readFileSync(path.join(dir,'private/admin-password'),'utf8').trim();
  run('docker',['run','--rm','-i','--user',`${process.getuid()}:${process.getgid()}`,'-v',`${path.resolve(dir,'broker')}:/broker`,'--entrypoint','mosquitto_ctrl',
    'eclipse-mosquitto:2.0.22','dynsec','init','/broker/dynamic-security.json','enrollment-admin'],{input:password+'\n'+password+'\n'});
  const value=JSON.parse(fs.readFileSync(file,'utf8'));
  value.clients[0].clientid='sr-enrollment-admin';
  value.roles=[{rolename:'admin',acls:[
    {acltype:'publishClientSend',topic:'$CONTROL/dynamic-security/v1',allow:true},
    {acltype:'publishClientReceive',topic:'$CONTROL/dynamic-security/v1/response',allow:true},
    {acltype:'subscribeLiteral',topic:'$CONTROL/dynamic-security/v1/response',allow:true},
  ]},...Object.values(principals).map(roleDefinition)];
  value.defaultACLAccess={publishClientSend:false,publishClientReceive:false,subscribe:false,unsubscribe:true};
  atomicJson(file,value);
}
module.exports={generatePki,initializeBroker,validHost,run};
