'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, createHash, randomUUID } = require('node:crypto');

const secret = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('hex');
function atomicJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive:true, mode:0o700 });
  const temp = `${file}.${randomUUID()}.tmp`;
  try { fs.writeFileSync(temp, JSON.stringify(value), { mode:0o600, flag:'wx' }); fs.renameSync(temp, file); }
  finally { try { fs.unlinkSync(temp); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
}
class GrantError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
class EnrollmentState {
  constructor({ file, registry, principals, broker, endpoints, ca, now = Date.now, accessSeconds = 900, refreshSeconds = 7776000 }) {
    this.file=file; this.registry=registry; this.principals=principals; this.broker=broker;
    this.endpoints=endpoints; this.ca=ca; this.now=now;
    this.accessSeconds=accessSeconds; this.refreshSeconds=refreshSeconds;
    for (const [id,p] of Object.entries(principals)) {
      if (p.id!==id || !['device','mobile','api','collector'].includes(p.role) ||
          !/^[a-z0-9][a-z0-9-]{0,47}$/.test(id) || !endpoints[p.endpoint] ||
          !/^[a-zA-Z0-9_-]{1,64}$/.test(p.room)) throw new Error('Invalid principal configuration');
    }
    this.data=fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : { version:1, codes:{}, sessions:{} };
    if (this.data.version !== 1 || !this.data.codes || !this.data.sessions) throw new Error('Invalid enrollment database');
    this.tail=Promise.resolve(); this.queued=0;
  }
  run(action) {
    if (this.queued >= 32) return Promise.reject(new GrantError(429,'busy','Service occupé. Réessayez dans quelques instants.'));
    this.queued++;
    const result=this.tail.then(action);
    this.tail=result.catch(()=>{}).finally(()=>{this.queued--;});
    return result;
  }
  save() {
    atomicJson(this.file,this.data);
    const sessions=Object.values(this.data.sessions).filter(s=>s.enabled).map(s=>({
      hash:s.accessHash, mqttHash:s.mqttHash, username:s.username,
      principalId:s.principalId, role:s.role, room:s.room, expiresAt:s.expiresAt,
    }));
    atomicJson(this.registry,{ version:1, sessions });
  }
  createCode(principalId) {
    return this.run(async()=>{
      if (!Object.hasOwn(this.principals,principalId)) throw new GrantError(404,'principal','Équipement inconnu.');
      const code=secret(), expiresAt=this.now()+600000;
      // A newly requested code supersedes previous unused codes for this principal.
      for (const [hash,c] of Object.entries(this.data.codes)) if(c.principalId===principalId || c.expiresAt<this.now()) delete this.data.codes[hash];
      this.data.codes[digest(code)]={ principalId, expiresAt, used:false };
      this.save(); return { code, expiresAt };
    });
  }
  enroll(code) {
    return this.run(async()=>{
      const grant=typeof code==='string' && /^[A-Za-z0-9_-]{43}$/.test(code) ? this.data.codes[digest(code)] : null;
      if (!grant || grant.used || grant.expiresAt<=this.now()) throw new GrantError(401,'invalid_code','Code invalide, expiré ou déjà utilisé.');
      const principal=this.principals[grant.principalId];
      if (!principal) throw new GrantError(401,'invalid_code','Code invalide, expiré ou déjà utilisé.');
      // One active session per principal; old devices cannot keep a connection after reassociation.
      grant.used=true;
      await this.revokeSessions(principal.id);
      this.save();
      const id=randomUUID(), username=`${principal.id}-${randomBytes(6).toString('hex')}`;
      const response=await this.issue({ id, username, principal }, false);
      try { this.save(); } catch(e) { await this.broker.disable(username).catch(()=>{}); throw new GrantError(503,'save_failed','Association interrompue. Demandez un nouveau code.'); }
      return response;
    });
  }
  refresh(token) {
    return this.run(async()=>{
      const hash=typeof token==='string' && /^[A-Za-z0-9_-]{43}$/.test(token) ? digest(token) : null;
      // The previous token stays usable until the client confirms the new one: a reply lost
      // during a network cut must not require a new pairing code.
      const session=hash && Object.values(this.data.sessions).find(s=>(s.refreshHash===hash || s.previousRefreshHash===hash) && s.refreshExpiresAt>this.now());
      if (!session || !this.principals[session.principalId]) throw new GrantError(401,'invalid_refresh','Association expirée ou révoquée. Associez à nouveau cet appareil.');
      const response=await this.issue({ id:session.id, username:session.username, principal:this.principals[session.principalId] }, true, hash);
      try { this.save(); } catch(e) { await this.broker.disable(session.username).catch(()=>{}); throw new GrantError(503,'save_failed','Renouvellement interrompu. Associez à nouveau cet appareil.'); }
      return response;
    });
  }
  // Called once the client has stored its new token: the previous one stops working.
  confirm(token) {
    return this.run(async()=>{
      const hash=typeof token==='string' && /^[A-Za-z0-9_-]{43}$/.test(token) ? digest(token) : null;
      const session=hash && Object.values(this.data.sessions).find(s=>s.refreshHash===hash && s.refreshExpiresAt>this.now());
      if (!session) throw new GrantError(401,'invalid_refresh','Association expirée ou révoquée. Associez à nouveau cet appareil.');
      if (session.previousRefreshHash) { session.previousRefreshHash=null; this.save(); }
      return { confirmed:true };
    });
  }
  async issue({ id, username, principal }, existing, previousRefreshHash=null) {
    const accessToken=secret(), refreshToken=secret(), password=secret();
    const expiresAt=this.now()+this.accessSeconds*1000, refreshExpiresAt=this.now()+this.refreshSeconds*1000;
    await this.broker.provision({ username, password, principal, existing });
    this.data.sessions[id]={ id, username, principalId:principal.id, role:principal.role, room:principal.room,
      accessHash:digest(accessToken), mqttHash:digest(password), refreshHash:digest(refreshToken), previousRefreshHash, expiresAt, refreshExpiresAt, enabled:true };
    const ep=this.endpoints[principal.endpoint];
    if (!ep) throw new Error('Unknown endpoint profile');
    return { version:1, client:{ id:principal.id, role:principal.role, room:principal.room, device:principal.device, prefix:principal.prefix },
      mqtt:{ ...ep.mqtt, username, password, clientId:username, ca:this.ca },
      api:{ url:ep.apiUrl, token:accessToken }, expiresAt, expiresIn:this.accessSeconds, refreshToken, refreshExpiresAt };
  }
  async revokeSessions(principalId) {
    const sessions=Object.values(this.data.sessions).filter(s=>s.principalId===principalId);
    for (const s of sessions) { s.enabled=false;s.refreshHash=null;s.previousRefreshHash=null; }
    this.save(); // The gateway/API reject immediately even when the broker control connection is unavailable.
    for (const s of sessions)await this.broker.disable(s.username);
  }
  revoke(principalId) {
    return this.run(async()=>{
      if (!Object.hasOwn(this.principals,principalId)) throw new GrantError(404,'principal','Équipement inconnu.');
      for (const c of Object.values(this.data.codes)) if(c.principalId===principalId)c.used=true;
      await this.revokeSessions(principalId);
      this.save(); return { revoked:true, principalId };
    });
  }
  expire() {
    return this.run(async()=>{
      let changed=false;
      for (const s of Object.values(this.data.sessions)) if(s.enabled && s.expiresAt<=this.now()) {
        await this.broker.disable(s.username);s.enabled=false;changed=true;
      }
      for(const [hash,c] of Object.entries(this.data.codes))if(c.expiresAt<=this.now()){delete this.data.codes[hash];changed=true;}
      for(const [id,s]of Object.entries(this.data.sessions))if(!s.enabled && s.refreshExpiresAt<=this.now()){delete this.data.sessions[id];changed=true;}
      if(changed)this.save();
    });
  }
}
module.exports={ EnrollmentState, GrantError, atomicJson, digest };
