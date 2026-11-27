'use strict';
const https = require('node:https');
const { authorizeApi } = require('../shared/security-node/auth');
const { notice,RETENTION,loadPolicy,savePolicy,accepts,publicPolicy } = require('../shared/privacy/policy');

class PrivateHistory {
  constructor({file,write,erase,now=Date.now}) {
    this.file=file; this.write=write; this.erase=erase; this.now=now;
    this.policy=loadPolicy(file);
    // Restoring an older database must reapply a completed erasure at startup.
    if (this.policy.deletedBefore) this.policy.deletionPending=true;
    savePolicy(file,this.policy);
    this.tail=Promise.resolve(); this.waiting=0;
    this.realtime=[];
  }
  serial(action) {
    if (this.waiting >= 32) return Promise.reject(new Error('Privacy service busy'));
    this.waiting++;
    const run=this.tail.then(action);
    this.tail=run.catch(()=>{}).finally(()=>{this.waiting--;});
    return run;
  }
  save(action,next={...this.policy}) {
    const at=this.now();
    next.changes=next.changes.filter(e=>e.at>=at-RETENTION).slice(-999);
    next.changes.push({at,action});
    savePolicy(this.file,next);
    this.policy=next;
  }
  record(events,time) {
    return this.serial(async()=>{
      if (!accepts(this.policy,time,this.now())) return;
      await this.write(events,time);
    });
  }
  queue(event,time) {
    if (!accepts(this.policy,time,this.now())) return;
    if (this.realtime.length >= 512) this.realtime.shift();
    this.realtime.push({event,time});
  }
  flush() {
    return this.serial(async()=>{
      this.realtime=this.realtime.filter(e=>accepts(this.policy,e.time,this.now()));
      const batch=this.realtime.slice(0,20);
      if (!batch.length) return;
      await this.write(batch);
      this.realtime.splice(0,batch.length);
    });
  }
  recording(enabled) {
    return this.serial(()=>{
      if (this.policy.enabled !== enabled) {
        // Prevent the device's pre-pause buffer from being archived after resume.
        this.save(enabled?'recording_resumed':'recording_paused',{...this.policy,discardBefore:this.now(),enabled});
        this.realtime=[];
      }
      return publicPolicy(this.policy);
    });
  }
  remove(requestId) {
    return this.serial(async()=>{
      if (this.policy.deletionPending || (requestId && this.policy.lastErasureId === requestId)) {
        await this.finishRemoval();return publicPolicy(this.policy);
      }
      // Durable tombstone precedes deletion. An interrupted operation remains retryable.
      this.save('erasure_requested',{...this.policy,deletedBefore:this.now(),deletionPending:true,lastErasureId:requestId || ''});
      this.realtime=[];
      await this.finishRemoval();
      return publicPolicy(this.policy);
    });
  }
  async finishRemoval() {
    if (!this.policy.deletionPending) return;
    await this.erase(this.policy.deletedBefore);
    this.save('erasure_completed',{...this.policy,deletionPending:false});
  }
  reconcile() {
    return this.serial(async()=>{
      const kept=this.policy.changes.filter(e=>e.at>=this.now()-RETENTION);
      if (kept.length !== this.policy.changes.length) {
        const next={...this.policy,changes:kept};savePolicy(this.file,next);this.policy=next;
      }
      await this.finishRemoval();
    });
  }
}

function createPrivacyServer({store,room,registry,tls}) {
  const server=https.createServer({...tls,minVersion:'TLSv1.2'},async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','application/json');
    const send=(status,value)=>{res.writeHead(status);res.end(JSON.stringify(value));};
    const actor=authorizeApi(registry,req.headers.authorization);
    if (!actor) return send(401,{error:'Association requise.'});
    const url=new URL(req.url,'https://collector');
    if (actor.room !== room || url.searchParams.get('room') !== room) return send(403,{error:'Pièce refusée.'});
    try {
      if (url.pathname==='/privacy' && req.method==='GET') return send(200,{...publicPolicy(store.policy),notice});
      let text='';
      for await (const chunk of req) {
        text+=chunk; if (Buffer.byteLength(text)>512) return send(413,{error:'Requête trop volumineuse.'});
      }
      if (req.headers['content-type']?.split(';')[0] !== 'application/json') return send(415,{error:'JSON attendu.'});
      let body;
      try { body=JSON.parse(text); } catch { return send(400,{error:'JSON invalide.'}); }
      if (!body || typeof body!=='object' || Array.isArray(body)) return send(400,{error:'Demande invalide.'});
      if (url.pathname==='/privacy/recording' && req.method==='PATCH' && typeof body.enabled==='boolean' && Object.keys(body).length===1) {
        return send(200,await store.recording(body.enabled));
      }
      if (url.pathname==='/privacy/history' && req.method==='DELETE' && body.confirmRoom===room && Object.keys(body).length===2 && typeof body.requestId==='string' && /^[\w-]{16,64}$/.test(body.requestId)) {
        return send(200,await store.remove(body.requestId));
      }
      return send(400,{error:'Confirmation de la pièce requise.'});
    } catch {
      return send(503,{error:store.policy.deletionPending ? 'Effacement en attente de la base. Les anciennes mesures restent masquées et la demande sera reprise.' : 'Gestion de l’historique indisponible.'});
    }
  });
  server.requestTimeout=10000;server.headersTimeout=5000;server.maxConnections=32;
  return server;
}
module.exports={PrivateHistory,createPrivacyServer};
