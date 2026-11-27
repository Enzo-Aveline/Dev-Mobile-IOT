'use strict';
const fs=require('node:fs');
const {createHash,timingSafeEqual}=require('node:crypto');
function matches(secret,hash) {
  if(typeof secret!=='string' || !/^[A-Za-z0-9_-]{43}$/.test(secret) || !/^[a-f0-9]{64}$/.test(hash||''))return false;
  return timingSafeEqual(createHash('sha256').update(secret).digest(),Buffer.from(hash,'hex'));
}
function readSessions(file) {
  const stat=fs.statSync(file);if(stat.size>2097152)throw new Error('Invalid authorization registry');
  const value=JSON.parse(fs.readFileSync(file,'utf8'));
  if(value.version!==1 || !Array.isArray(value.sessions) || value.sessions.length>10000)throw new Error('Invalid authorization registry');
  return value.sessions;
}
function authorizeApi(file,header,now=Date.now()) {
  if(typeof header!=='string' || !header.startsWith('Bearer '))return null;
  try{return readSessions(file).find(s=>s.role==='mobile' && s.expiresAt>now && matches(header.slice(7),s.hash))||null;}catch{return null;}
}
function authorizeMqtt(file,packet,now=Date.now()) {
  if(packet.cmd!=='connect' || packet.protocolVersion!==4 || typeof packet.username!=='string' || packet.clientId!==packet.username)return null;
  const password=Buffer.isBuffer(packet.password)?packet.password.toString():packet.password;
  try{return readSessions(file).find(s=>s.expiresAt>now && s.username===packet.username && matches(password,s.mqttHash))||null;}catch{return null;}
}
module.exports={matches,readSessions,authorizeApi,authorizeMqtt};
