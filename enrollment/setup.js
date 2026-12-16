'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {randomBytes}=require('node:crypto');
const {generatePki,initializeBroker}=require('./pki');
const {atomicJson}=require('./state');
// In production Caddy serves the API and the WebSocket on 443; ports 3443 and 8884 are closed.
function lanEndpoint(host,ports,prod) {
  return {mqtt:{host,port:ports.mqtt,url:`mqtts://${host}:${ports.mqtt}`,wssUrl:prod?`wss://${host}/mqtt`:`wss://${host}:${ports.wss}/mqtt`},
    apiUrl:prod?`https://${host}`:`https://${host}:3443`};
}
function setup({dir,host,prefix='smartroom/demo-7e4c918b',room='room-1',device='esp32-1',accessSeconds=900,ports={enrollment:8443,mqtt:8883,wss:8884}}) {
  generatePki(dir,host);
  fs.mkdirSync(path.join(dir,'firmware'),{recursive:true,mode:0o700}); // Signed Arduino releases (docs/ota.md).
  const privacyFile=path.join(dir,'privacy/state.json');
  const {loadPolicy,savePolicy}=require('../shared/privacy/policy');
  savePolicy(privacyFile,loadPolicy(privacyFile));
  const principal=(id,role,endpoint)=>({id,role,endpoint,room,device,prefix});
  const principals=Object.fromEntries([
    principal('arduino-1','device','lan'),principal('mobile-1','mobile','lan'),
    principal('api-1','api','docker'),principal('collector-1','collector','docker'),
  ].map(p=>[p.id,p]));
  const admin=path.join(dir,'private/admin-password');
  if(!fs.existsSync(admin))fs.writeFileSync(admin,randomBytes(32).toString('base64url')+'\n',{mode:0o600,flag:'wx'});
  const endpoints={
    lan:lanEndpoint(host,ports,process.env.SMARTROOM_PROD==='1'),
    docker:{mqtt:{host:'secure-mqtt',port:8883,url:'mqtts://secure-mqtt:8883',wssUrl:'wss://secure-mqtt:8884/mqtt'},apiUrl:'https://api:3001'},
  };
  atomicJson(path.join(dir,'private/service.json'),{principals,endpoints,accessSeconds,
    broker:{url:'mqtts://secure-broker:8883',username:'enrollment-admin',password:fs.readFileSync(admin,'utf8').trim()},
    allowedOrigins:[`http://${host}:8081`,'http://localhost:8081','http://127.0.0.1:8081']});
  if(!fs.existsSync(path.join(dir,'registry/api-sessions.json')))atomicJson(path.join(dir,'registry/api-sessions.json'),{version:1,sessions:[]});
  initializeBroker(dir,principals);
  fs.writeFileSync(path.join(dir,'compose.env'),`SECURITY_HOST=${host}\nSECURITY_BIND=${process.env.SECURITY_BIND || (require('node:net').isIP(host) ? host : '0.0.0.0')}\nSECURITY_DIR=${path.resolve(dir)}\nSECURITY_ENROLLMENT_PORT=${ports.enrollment}\nSECURITY_MQTT_PORT=${ports.mqtt}\nSECURITY_WSS_PORT=${ports.wss}\nSECURITY_UID=${process.getuid()}\nSECURITY_GID=${process.getgid()}\n`,{mode:0o600});
  console.log('Security configuration ready; private keys remain outside service mounts.');
  return {dir,host,principals,endpoints};
}
if(require.main===module)setup({dir:path.resolve(process.env.SECURITY_DIR||'.security'),host:process.env.SECURITY_HOST||'127.0.0.1'});
module.exports={setup,lanEndpoint};
