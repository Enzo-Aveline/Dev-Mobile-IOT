'use strict';
// Times a real power cut of the card (powered by USB only): USB removal -> broker declares it lost
// and publishes its last will -> card reconnected after being plugged in again.
const fs=require('node:fs'),{spawn}=require('node:child_process');
const port=process.env.ARDUINO_PORT||'/dev/ttyACM0',broker='smartroom-data-secure-broker-1',limit=Date.now()+15*60000;
const wait=ms=>new Promise(r=>setTimeout(r,ms)),iso=t=>new Date(t).toISOString();
const events=[];
const logs=spawn('docker',['logs','-f','--since',new Date().toISOString(),broker]);
for(const stream of [logs.stdout,logs.stderr]){let rest='';stream.on('data',d=>{const lines=(rest+d).split('\n');rest=lines.pop();for(const l of lines)if(l.includes('arduino-1'))events.push({at:Date.now(),l});});}
const until=async f=>{for(;;){const v=f();if(v)return v;if(Date.now()>limit)throw new Error('Délai de 15 minutes dépassé');await wait(50);}};
(async()=>{
  if(!fs.existsSync(port))throw new Error('Carte non branchée');
  console.log('Prêt : débrancher la carte.');
  const cut=await until(()=>!fs.existsSync(port)&&Date.now());console.log(`Carte débranchée : ${iso(cut)}`);
  const lost=await until(()=>events.find(e=>e.at>=cut&&/timeout|closed|disconnect/i.test(e.l)));
  console.log(`Broker : ${lost.l.slice(0,140)}\nCarte déclarée perdue ${((lost.at-cut)/1000).toFixed(1)} s après la coupure (keepalive 10 s, limite 15 s)`);
  const back=await until(()=>fs.existsSync(port)&&Date.now());console.log(`Carte rebranchée : ${iso(back)}`);
  const up=await until(()=>events.find(e=>e.at>=back&&/New client connected/.test(e.l)));
  console.log(`Reconnectée seule ${((up.at-back)/1000).toFixed(1)} s après le rebranchement`);
})().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>logs.kill());
