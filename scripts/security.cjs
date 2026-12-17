'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {X509Certificate}=require('node:crypto');
const {setup}=require('../enrollment/setup');
const {readEnv,provisionInflux}=require('../enrollment/influx');
const root=path.resolve(__dirname,'..');process.chdir(root);
const dir=path.join(root,'.security');
const run=(cmd,args,options={})=>{const p=spawnSync(cmd,args,{stdio:'inherit',...options});if(p.status!==0)throw new Error(`${cmd} failed`);return p.stdout;};
const local=process.env.SMARTROOM_LOCAL_HTTP==='1';
const prod=process.env.SMARTROOM_PROD==='1';
const composeFiles=(withLocal,args)=>run('docker',['compose','--env-file','infra/.env','--env-file','.security/compose.env','-f','compose.secure.yaml',...(prod?['-f','compose.prod.yaml']:[]),...(withLocal&&!prod?['-f','compose.local.yaml']:[]),...args]);
const composeOutput=args=>run('docker',['compose','--env-file','infra/.env','--env-file','.security/compose.env','-f','compose.secure.yaml','-f','compose.local.yaml',...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
const compose=(...args)=>composeFiles(local,args);
const privateAddress=value=>require('node:net').isIPv4(value)&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(value);
function host(){if(process.env.SECURITY_HOST)return process.env.SECURITY_HOST;const text=run('ip',['-4','route','get','1.1.1.1'],{encoding:'utf8',stdio:['ignore','pipe','pipe']});const ip=text.match(/\bsrc ([\d.]+)/)?.[1];if(!ip)throw new Error('Set SECURITY_HOST to the PC address or VPS domain');return ip;}
function prepare(){if(!fs.existsSync('infra/.env'))run('bash',['scripts/dev.sh','setup']);const env=readEnv();setup({dir,host:host(),prefix:env.MQTT_TOPIC_PREFIX,room:env.ROOM_ID,device:env.DEVICE_ID});arduinoHeader();run('python3',['scripts/create-trust-profile.py']);}
function arduinoHeader(){
  const env=readEnv('.security/compose.env');
  const ca=fs.readFileSync(path.join(dir,'public/https-ca.pem'),'utf8');
  fs.writeFileSync('hardware/uno-r4-smartroom/security.local.h',`#pragma once\n#define SMARTROOM_ENROLLMENT_HOST ${JSON.stringify(env.SECURITY_HOST)}\n#define SMARTROOM_ENROLLMENT_PORT 8443\nstatic const char SMARTROOM_HTTPS_CA[] = R"CA(${ca})CA";\n`,{mode:0o600});
}
function code(principal){
  if(!['arduino-1','mobile-1','api-1','collector-1'].includes(principal))throw new Error('Principal: arduino-1 | mobile-1 | api-1 | collector-1');
  compose('exec','-T','enrollment','node','admin.js','code',principal);
  if(['api-1','collector-1'].includes(principal))fs.copyFileSync(path.join(dir,'outbox',principal+'-code.txt'),path.join(dir,'clients',principal.split('-')[0],'bootstrap-code'));
}
// Shows a QR code holding the service address and a one-time code (10 minutes). Nothing is written elsewhere.
function pairingQr(){
  const env=readEnv('.security/compose.env');
  const localMode=!prod&&composeOutput(['ps','-q','local-http']).trim()!=='';
  code('mobile-1');
  const value=fs.readFileSync(path.join(dir,'outbox/mobile-1-code.txt'),'utf8').trim();
  const url=localMode?`http://${env.SECURITY_HOST}:9080`:`https://${env.SECURITY_HOST}${prod?'':':8443'}`; // Production: public certificate through Caddy (443).
  const qr=spawnSync('qrencode',['-t','ANSIUTF8','-m','2'],{input:JSON.stringify({app:'smartroom',v:1,url,code:value}),stdio:['pipe','inherit','inherit']});
  if(qr.status!==0)throw new Error('qrencode is required (sudo apt install qrencode)');
  console.log(`SmartRoom : scanner ce QR code dans l’app (${url}). Valable 10 minutes, une seule fois.\nL’association remplace celle du téléphone précédent.`);
}
async function backup(){
  const target=path.join(dir,'backups','before-tls');if(fs.existsSync(path.join(target,'complete')))return;
  fs.mkdirSync(target,{recursive:true,mode:0o700});
  const id=run('docker',['compose','--env-file','infra/.env','-f','compose.yaml','ps','-q','influxdb'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  if(!id){run('docker',['compose','--env-file','infra/.env','-f','compose.yaml','up','-d','--wait','influxdb']);return backup();}
  // Secret comes from the existing container environment, never from a command argument.
  run('docker',['exec',id,'sh','-c','umask 077; export INFLUX_TOKEN="$DOCKER_INFLUXDB_INIT_ADMIN_TOKEN"; influx backup --host http://127.0.0.1:8086 /tmp/smartroom-before-tls']);
  run('docker',['cp',id+':/tmp/smartroom-before-tls/.',target]);fs.writeFileSync(path.join(target,'complete'),'complete\n',{mode:0o600});
  console.log('InfluxDB backup saved in .security/backups/before-tls');
}
async function up(){
  if(local && !privateAddress(host()))throw new Error('Local HTTP mode is restricted to a private LAN address; use task up');
  prepare();
  if(!local&&!prod)composeFiles(true,['rm','-s','-f','local-http']); // Leaving local mode closes its HTTP ports.
  const migrated=fs.existsSync(path.join(dir,'enabled'));
  if(!migrated){await backup();await provisionInflux(dir);fs.writeFileSync(path.join(dir,'enabled'),'migration-pending\n',{mode:0o600});}
  // Remove the diagnostic broker and old public-broker clients; keep all data volumes.
  run('docker',['compose','--env-file','infra/.env','-f','compose.yaml','stop','api','collector','mobile','mosquitto']);
  // The historical InfluxDB container created its volumes as root; the secure profile runs it as the current user.
  if(!migrated||fs.readFileSync(path.join(dir,'enabled'),'utf8').trim()==='migration-pending'){
    run('docker',['compose','--env-file','infra/.env','-f','compose.yaml','stop','influxdb']);
    run('docker',['run','--rm','--user','root','--entrypoint','chown','-v','smartroom-data_influx-data:/data','-v','smartroom-data_influx-config:/config','influxdb:2.7.12','-R',`${process.getuid()}:${process.getgid()}`,'/data','/config']);
  }
  compose('up','-d','--build','--wait','--wait-timeout','120','secure-mqtt');
  for(const [service,id]of [['api','api-1'],['collector','collector-1']])if(!fs.existsSync(path.join(dir,'clients',service,'session.json')))code(id);
  compose('up','-d','--build','--wait','--wait-timeout','180');
  fs.writeFileSync(path.join(dir,'enabled'),'secure\n',{mode:0o600});status();
}
function status(){compose('ps','--format','table {{.Service}}\t{{.State}}\t{{.Health}}\t{{.Ports}}');const env=readEnv('.security/compose.env');console.log(`Expo: exp://${env.SECURITY_HOST}:8081\nEnrollment: https://${env.SECURITY_HOST}:8443\nAPI: https://${env.SECURITY_HOST}:3443\nInfluxDB: https://localhost:8086`);console.log('HTTPS CA SHA-256: '+new X509Certificate(fs.readFileSync(path.join(dir,'public/https-ca.pem'))).fingerprint256);}
async function main(){const [action='up',arg,...rest]=process.argv.slice(2);switch(action){
  case 'setup':prepare();break;
  case 'up':await up();break;
  case 'restart':composeFiles(true,['down']);await up();break;
  case 'down':composeFiles(true,['down']);break;
  case 'status':status();break;
  case 'code':code(arg);break;
  case 'qr':pairingQr();break;
  case 'revoke':compose('exec','-T','enrollment','node','admin.js','revoke',arg);break;
  case 'compose':compose(...[arg,...rest].filter(Boolean));break;
  default:throw new Error('Unknown security command');
}}
main().catch(error=>{console.error(error.message);process.exit(1);});
