'use strict';
const fs=require('node:fs');
const https=require('node:https');
const {readEnv}=require('../enrollment/influx');
const {loadPolicy,minimumTime}=require('../shared/privacy/policy');
// Reapply erasures and retention after restoring an older InfluxDB snapshot.
async function reconcile() {
  const env=readEnv();
  const room=env.ROOM_ID||'room-1';
  if (!/^[\w-]{1,64}$/.test(room)) throw new Error('Invalid room');
  if (!fs.existsSync('.security/privacy/state.json')) throw new Error('Restore the current privacy state before reconciling data');
  const state=loadPolicy('.security/privacy/state.json');
  const until=minimumTime(state);
  const params=new URLSearchParams({org:env.INFLUX_ORG||'smartroom',bucket:env.INFLUX_BUCKET||'smartroom'});
  await new Promise((resolve,reject)=>{
    const req=https.request('https://127.0.0.1:8086/api/v2/delete?'+params,{method:'POST',
      ca:fs.readFileSync('.security/public/https-ca.pem'),headers:{'Content-Type':'application/json',Authorization:'Token '+fs.readFileSync('.security/clients/collector/influx-token','utf8').trim()}},res=>{
      res.resume();res.on('end',()=>res.statusCode===204?resolve():reject(new Error('Restoration reconciliation refused')));
    });
    req.setTimeout(15000,()=>req.destroy(new Error('InfluxDB timeout')));req.on('error',reject);
    req.end(JSON.stringify({start:'1970-01-01T00:00:00Z',stop:new Date(until).toISOString(),predicate:'room="'+room+'"'}));
  });
  console.log('Restoration guard reapplied for '+room+' through '+new Date(until).toISOString());
}
if(process.argv[2]!=='reconcile')throw new Error('Usage: node scripts/privacy.cjs reconcile');
reconcile().catch(e=>{console.error(e.message);process.exitCode=1;});
