'use strict';
const https=require('node:https');
const net=require('node:net');
const fs=require('node:fs');
const path=require('node:path');
const { X509Certificate }=require('node:crypto');
const { EnrollmentState, GrantError }=require('./state');
const { BrokerControl }=require('./broker');
const { FirmwareStore }=require('./firmware');

async function readBody(req) {
  if(req.headers['content-type']?.split(';')[0]!=='application/json')throw new GrantError(415,'content_type','Un document JSON est attendu.');
  let size=0, chunks=[];
  for await(const chunk of req){size+=chunk.length;if(size>4096)throw new GrantError(413,'body_too_large','Requête trop volumineuse.');chunks.push(chunk);}
  try{const value=JSON.parse(Buffer.concat(chunks).toString());if(value && typeof value==='object' && !Array.isArray(value))return value;}catch{}
  throw new GrantError(400,'invalid_json','Document JSON invalide.');
}
function createServer({ state, tls, allowedOrigins=[], ready=()=>true, now=Date.now, firmware=null }) {
  if(!tls?.key || !tls?.cert)throw new Error('HTTPS certificate and key are required');
  const attempts=new Map();
  const server=https.createServer({...tls,minVersion:'TLSv1.2'},async(req,res)=>{
    res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    const send=(status,value)=>{const body=JSON.stringify(value);res.writeHead(status,{'Content-Length':Buffer.byteLength(body)});res.end(body);};
    const origin=req.headers.origin;
    if(origin && !allowedOrigins.includes(origin))return send(403,{error:'Origine non autorisée.'});
    if(origin){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');}
    if(req.method==='OPTIONS'){res.setHeader('Access-Control-Allow-Headers','Content-Type');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');return send(204,null);}
    const url=new URL(req.url,'https://localhost');
    if(url.pathname==='/health' && req.method==='GET')return send(ready()?200:503,{status:ready()?'ok':'unavailable'});
    if(url.pathname==='/v1/privacy' && req.method==='GET')return send(200,require('../shared/privacy/notice.json'));
    if(url.pathname==='/v1/ca' && req.method==='GET')return send(200,{version:1,ca:state.ca,fingerprintSha256:new X509Certificate(state.ca).fingerprint256});
    const download=firmware && req.method==='GET' && url.pathname.match(/^\/v1\/fw\/([A-Za-z0-9_-]{22})$/);
    if(!download && (req.method!=='POST' || !['/v1/enroll','/v1/refresh','/v1/confirm'].includes(url.pathname)))return send(404,{error:'Route inconnue.'});
    if(!download && !ready())return send(503,{error:'Le service de connexion est indisponible.'});
    const key=req.socket.remoteAddress,at=now();
    for(const [ip,v]of attempts)if(v.until<=at)attempts.delete(ip);
    if(!attempts.has(key) && attempts.size>=1000)return send(429,{error:'Trop de demandes.'});
    const limit=attempts.get(key)||{count:0,until:at+60000};attempts.set(key,limit);
    if(++limit.count>30)return send(429,{error:'Trop de demandes. Patientez une minute.'});
    if(download){
      let file=null;
      try{file=firmware.take(download[1]);}catch{console.error('Firmware file unavailable');}
      if(!file)return send(404,{error:'Lien invalide, expiré ou déjà utilisé.'});
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':file.length});return res.end(file);
    }
    try {
      const body=await readBody(req),field=url.pathname==='/v1/enroll'?'code':'refreshToken';
      if(Object.keys(body).length!==1 || typeof body[field]!=='string')throw new GrantError(400,'invalid_request','Demande invalide.');
      const result=field==='code'?await state.enroll(body.code):url.pathname==='/v1/confirm'?await state.confirm(body.refreshToken):await state.refresh(body.refreshToken);
      // A broken release must never prevent the card from renewing its access.
      if(firmware && result.client){
        try{const offer=firmware.offer(result.client,req.headers['x-smartroom-firmware'],req.headers['x-smartroom-ota']);if(offer)result.firmware=offer;}
        catch{console.error('Firmware release ignored: invalid or incomplete');}
      }
      return send(200,result);
    } catch(error) { return send(error instanceof GrantError?error.status:503,{error:error instanceof GrantError?error.message:'Association indisponible.',code:error instanceof GrantError?error.code:'unavailable'}); }
  });
  let lastTlsLog=0;
  server.on('tlsClientError',error=>{if(now()-lastTlsLog>10000){lastTlsLog=now();console.error('HTTPS TLS handshake rejected:',error.code||'tls_error');}});
  server.headersTimeout=5000;server.requestTimeout=10000;server.keepAliveTimeout=5000;server.maxConnections=64;
  return server;
}
function createAdmin(state, socketPath, outbox) {
  try{fs.unlinkSync(socketPath);}catch(e){if(e.code!=='ENOENT')throw e;}
  const server=net.createServer(socket=>{
    socket.setTimeout(15000,()=>socket.destroy());let text='';
    socket.on('data',async chunk=>{
      text+=chunk.toString();if(text.length>2048){socket.destroy();return;}if(!text.endsWith('\n'))return;
      socket.pause();
      try {
        const v=JSON.parse(text);let result;
        if(v.action==='code') {
          result=await state.createCode(v.principal);
          fs.mkdirSync(outbox,{recursive:true,mode:0o700});
          const file=path.join(outbox,`${v.principal}-code.txt`);
          fs.writeFileSync(file,result.code+'\n',{mode:0o600});fs.chmodSync(file,0o600);
          result={file,expiresAt:result.expiresAt};
        } else if(v.action==='revoke')result=await state.revoke(v.principal);
        else throw new Error('Unknown admin action');
        socket.end(JSON.stringify(result)+'\n');
      }catch{socket.end(JSON.stringify({error:'Admin command failed'})+'\n');}
    });
    socket.on('error',()=>{});
  });
  server.listen(socketPath,()=>fs.chmodSync(socketPath,0o600));return server;
}
if(require.main===module) {
  const base=process.env.SECURITY_DIR||'/security';
  const config=JSON.parse(fs.readFileSync(path.join(base,'private/service.json'),'utf8'));
  const ca=fs.readFileSync(path.join(base,'public/broker-ca.pem'),'utf8');
  const broker=new BrokerControl({...config.broker,ca,principals:config.principals});
  const state=new EnrollmentState({file:path.join(base,'private/state.json'),registry:path.join(base,'registry/api-sessions.json'),
    principals:config.principals,endpoints:config.endpoints,ca,broker,accessSeconds:config.accessSeconds||900});
  const server=createServer({state,firmware:new FirmwareStore({dir:path.join(base,'firmware')}),ready:()=>broker.ready,allowedOrigins:config.allowedOrigins,
    tls:{key:fs.readFileSync(path.join(base,'tls/https.key')),cert:fs.readFileSync(path.join(base,'tls/https.crt'))}});
  server.listen(8443,'0.0.0.0',()=>console.log('HTTPS enrollment listening on port 8443'));
  const admin=createAdmin(state,path.join(base,'private/admin.sock'),path.join(base,'outbox'));
  const timer=setInterval(()=>state.expire().catch(()=>console.error('Credential expiration retry pending')),1000);
  for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{clearInterval(timer);admin.close();server.close();broker.close();});
}
module.exports={createServer,createAdmin,readBody};
