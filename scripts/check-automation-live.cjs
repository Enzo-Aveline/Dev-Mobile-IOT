// Real device test: temporarily changes settings and G/P/C, then restores settings.
// Run on a development installation with a single board; see docs/documentation-technique.md.
const mqtt=require('mqtt'),assert=require('node:assert/strict');
const prefix=process.env.MQTT_TOPIC_PREFIX;
const c=mqtt.connect(process.env.MQTT_URL,{reconnectPeriod:0,connectTimeout:10000});
let state,config,serial=0;const pending=new Map();let initial;
function waitFor(test,timeout=12000){return new Promise((resolve,reject)=>{const start=Date.now();const tick=setInterval(()=>{if(test()){clearInterval(tick);resolve();}else if(Date.now()-start>timeout){clearInterval(tick);reject(Error('State timeout: '+JSON.stringify(state)));}},100);});}
c.on('message',(topic,p,packet)=>{let v;try{v=JSON.parse(p);}catch{return;}const s=topic.slice(prefix.length+1);if(s==='automation/state'&&!packet.retain)state=v;if(s==='automation/config/state')config=v;if(s==='automation/ack'&&!packet.retain){const r=pending.get(v.requestId);if(r){pending.delete(v.requestId);r(v);}}});
function command(suffix,data){return new Promise((resolve,reject)=>{const requestId='qa-'+Date.now()+'-'+(++serial);const timer=setTimeout(()=>{pending.delete(requestId);reject(Error('No fresh ACK '+requestId));},12000);pending.set(requestId,v=>{clearTimeout(timer);resolve(v);});c.publish(prefix+'/'+suffix,JSON.stringify({version:1,requestId,...data}),{qos:1,retain:false},err=>{if(err)reject(err);});});}
async function settings(patch){const revision=config.revision;const ack=await command('automation/config/set',{expectedRevision:revision,settings:patch});assert.equal(ack.ok,true,JSON.stringify(ack));await waitFor(()=>config.revision===revision+1&&state?.configRevision===revision+1);console.log('SAVED revision='+ack.revision+' '+JSON.stringify(patch));}
(async()=>{await new Promise((resolve,reject)=>{c.once('error',reject);c.once('connect',()=>c.subscribe([prefix+'/automation/state',prefix+'/automation/config/state',prefix+'/automation/ack'],{qos:1},e=>e?reject(e):resolve()));});assert.equal((await command('automation/get',{})).ok,true);await waitFor(()=>state&&config);initial={...config.settings};assert.equal(state.occupied,true,'PIR must currently detect occupancy');assert.equal(state.clockValid,true);assert.equal(state.temperatureValid,true);assert.equal(state.lightValid,true);console.log('INITIAL '+JSON.stringify(state));
try{
 const bad=await command('automation/config/set',{expectedRevision:config.revision,settings:{manualSeconds:0}});assert.equal(bad.ok,false);assert.equal(bad.error,'invalid_settings');
 const conflict=await command('automation/config/set',{expectedRevision:config.revision+20,settings:{manualSeconds:5}});assert.equal(conflict.error,'revision_conflict');console.log('PASS invalid values and stale revision rejected');
 const m=state.localMinute;
 await settings({manualSeconds:5,lightThreshold:100000,lightHysteresis:20,comfort:30,eco:30,nightStart:(m+2)%1440,nightEnd:(m+3)%1440});await waitFor(()=>state.large&&!state.small&&state.heating&&state.lightingReason==='presence_day');console.log('PASS automatic day G=ON P=OFF C=ON');
 await settings({nightStart:(m+1439)%1440,nightEnd:(m+2)%1440});await waitFor(()=>!state.large&&state.small&&state.heating&&state.lightingReason==='presence_night');console.log('PASS automatic night G=OFF P=ON C=ON');
 await settings({lightThreshold:1,lightHysteresis:0});await waitFor(()=>!state.large&&!state.small&&state.lightingReason==='bright');console.log('PASS bright room G=OFF P=OFF');
 c.publish(prefix+'/led/set',JSON.stringify({on:true}),{retain:false});await waitFor(()=>state.large&&state.lightingMode==='manual');console.log('PASS legacy lamp command activates temporary manual override');await waitFor(()=>state.lightingMode==='auto'&&!state.large,14000);console.log('PASS manual override expires on the physical card');
 assert.equal((await command('automation/mode/set',{mode:'manual'})).ok,true);assert.equal((await command('automation/mode/set',{mode:'auto'})).ok,true);await waitFor(()=>state.mode==='auto');console.log('PASS explicit manual/auto with fresh acknowledgments');
}finally{await settings(initial);await command('automation/mode/set',{mode:'auto'});console.log('RESTORED '+JSON.stringify(config));}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>c.end(false));
