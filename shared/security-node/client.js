'use strict';
const https=require('node:https');
const fs=require('node:fs');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const {randomUUID,X509Certificate}=require('node:crypto');

function httpsRequest(base,route,body,ca,timeout=10000) {
  const url=new URL(base);
  if(url.protocol!=='https:' || url.username || url.password || url.search || url.hash)throw new Error('Enrollment requires an HTTPS origin');
  const bytes=JSON.stringify(body);
  return new Promise((resolve,reject)=>{
    const req=https.request(new URL(route,url),{method:'POST',ca,rejectUnauthorized:true,minVersion:'TLSv1.2',
      headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(bytes)}},res=>{
      let size=0,chunks=[];
      res.on('data',chunk=>{size+=chunk.length;if(size>32768){req.destroy(new Error('Enrollment response too large'));return;}chunks.push(chunk);});
      res.on('end',()=>{
        clearTimeout(timer);
        if(res.statusCode!==200){const error=new Error(`Enrollment refused (${res.statusCode})`);error.status=res.statusCode;reject(error);return;}
        try{resolve(JSON.parse(Buffer.concat(chunks).toString()));}catch{reject(new Error('Invalid enrollment response'));}
      });
    });
    const timer=setTimeout(()=>req.destroy(new Error('Enrollment timeout')),timeout);
    req.on('error',()=>{clearTimeout(timer);reject(new Error('Enrollment HTTPS unavailable'));});req.end(bytes);
  });
}
function validateGrant(g,principal,role) {
  const token=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
  if(g?.version!==1 || g.client?.id!==principal || g.client?.role!==role ||
      !token(g.refreshToken)||!token(g.api?.token)||!token(g.mqtt?.password)||g.mqtt?.username!==g.mqtt?.clientId ||
      !/^[a-z0-9-]{1,96}$/.test(g.mqtt?.username||'') || !Number.isInteger(g.expiresIn) || g.expiresIn<1 ||g.expiresIn>3600)throw new Error('Invalid enrollment grant');
  for(const [value,protocol]of [[g.mqtt.url,'mqtts:'],[g.mqtt.wssUrl,'wss:'],[g.api.url,'https:']]){
    const u=new URL(value);if(u.protocol!==protocol ||u.username||u.password||u.hash)throw new Error('Invalid secure endpoint');
  }
  if(!new X509Certificate(g.mqtt.ca).ca || g.mqtt.ca.includes('PRIVATE KEY'))throw new Error('Invalid broker CA');
  return g;
}
function writeSession(file,value){
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});const temp=file+'.'+randomUUID()+'.tmp';
  try{fs.writeFileSync(temp,JSON.stringify(value),{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}finally{try{fs.unlinkSync(temp);}catch{}}
}
class CredentialProvider extends EventEmitter {
  constructor({url,caFile,sessionFile,codeFile,principal,role}){
    super();this.url=url;this.ca=fs.readFileSync(caFile);this.file=sessionFile;this.codeFile=codeFile;this.principal=principal;this.role=role;
    this.stopped=false;this.grant=null;this.timer=null;this.expiry=null;
  }
  async start(){await this.renew();return this.grant;}
  async renew(){
    if(this.stopped)return;
    let saved=null;
    try{saved=JSON.parse(fs.readFileSync(this.file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw new Error('Invalid saved association');}
    let grant;
    if(saved?.url===this.url && saved?.principal===this.principal){
      grant=await httpsRequest(this.url,'/v1/refresh',{refreshToken:saved.refreshToken},this.ca);
    }else{
      if(!this.codeFile || !fs.existsSync(this.codeFile))throw new Error('Association code required');
      grant=await httpsRequest(this.url,'/v1/enroll',{code:fs.readFileSync(this.codeFile,'utf8').trim()},this.ca);
    }
    validateGrant(grant,this.principal,this.role);
    writeSession(this.file,{url:this.url,principal:this.principal,refreshToken:grant.refreshToken});
    if(this.stopped)return;
    this.grant=grant;this.emit('credentials',grant);
    clearTimeout(this.expiry);clearTimeout(this.timer);
    this.expiry=setTimeout(()=>this.emit('expired'),grant.expiresIn*1000);
    this.timer=setTimeout(()=>this.retry(),Math.max(500,(grant.expiresIn-60)*1000));
  }
  async retry(){
    try{await this.renew();}catch(error){
      this.emit('unavailable',error.status===401?'Association revoked or expired':'Enrollment unavailable');
      if(!this.stopped)this.timer=setTimeout(()=>this.retry(),5000);
    }
  }
  stop(){this.stopped=true;clearTimeout(this.timer);clearTimeout(this.expiry);}
}
function mqttOptions(grant){return{clientId:grant.mqtt.clientId,username:grant.mqtt.username,password:grant.mqtt.password,
  ca:grant.mqtt.ca,rejectUnauthorized:true,minVersion:'TLSv1.2',protocolVersion:4};}
function providerFromEnv(role){return new CredentialProvider({url:process.env.ENROLLMENT_URL,caFile:process.env.ENROLLMENT_CA_FILE,
  sessionFile:process.env.ENROLLMENT_SESSION_FILE,codeFile:process.env.ENROLLMENT_CODE_FILE,principal:process.env.ENROLLMENT_PRINCIPAL,role});}
function readServiceToken(){
  if(process.env.SECURITY_REQUIRED==='1'){
    if(!process.env.INFLUX_TOKEN_FILE)throw new Error('Dedicated InfluxDB token file required');
    const token=fs.readFileSync(process.env.INFLUX_TOKEN_FILE,'utf8').trim();if(!token)throw new Error('Empty InfluxDB token');return token;
  }
  return process.env.INFLUX_TOKEN;
}
module.exports={CredentialProvider,httpsRequest,validateGrant,mqttOptions,providerFromEnv,readServiceToken};
