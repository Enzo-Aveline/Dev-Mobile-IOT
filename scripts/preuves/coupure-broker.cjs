'use strict';
// Stops the real broker, starts it again, then reads the measurements taken during the cut.
// Read-only on InfluxDB. Usage: node scripts/preuves/coupure-broker.cjs [seconds]
const fs=require('node:fs'),https=require('node:https'),{execFileSync}=require('node:child_process');
const seconds=Number(process.argv[2]||60),broker='smartroom-data-secure-broker-1';
const env=Object.fromEntries(fs.readFileSync('infra/.env','utf8').split('\n').filter(l=>l.includes('=')).map(l=>[l.slice(0,l.indexOf('=')),l.slice(l.indexOf('=')+1)]));
const token=fs.readFileSync('.security/clients/api/influx-token','utf8').trim(),ca=fs.readFileSync('.security/public/https-ca.pem');
const wait=ms=>new Promise(r=>setTimeout(r,ms)),iso=t=>new Date(t).toISOString();
function query(flux){return new Promise((resolve,reject)=>{
  const req=https.request(`https://localhost:8086/api/v2/query?org=${encodeURIComponent(env.INFLUX_ORG)}`,{method:'POST',ca,headers:{Authorization:'Token '+token,'Content-Type':'application/vnd.flux',Accept:'application/csv'}},res=>{
    let text='';res.on('data',c=>text+=c);res.on('end',()=>res.statusCode===200?resolve(text):reject(new Error('InfluxDB '+res.statusCode)));});
  req.on('error',reject);req.end(flux);});}
async function times(from,to){
  const csv=await query(`from(bucket:"${env.INFLUX_BUCKET}") |> range(start:${iso(from)},stop:${iso(to)}) |> filter(fn:(r)=>r._field=="temperature" or r._field=="temperature_c") |> keep(columns:["_time"])`);
  return [...new Set(csv.match(/\d{4}-\d\d-\d\dT[\d:.]+Z/g)||[])].filter(t=>Date.parse(t)>=from&&Date.parse(t)<to).sort();
}
(async()=>{
  const start=Date.now();execFileSync('docker',['stop',broker],{stdio:'ignore'});const down=Date.now();
  await wait(seconds*1000);
  const during=await times(down,Date.now());
  const up=Date.now();execFileSync('docker',['start',broker],{stdio:'ignore'});
  console.log(`Broker arrêté  : ${iso(down)} (demande ${iso(start)})\nBroker relancé : ${iso(up)} (coupure de ${((up-down)/1000).toFixed(1)} s)`);
  console.log(`Mesures de cette période en base avant la reprise : ${during.length}`);
  let found=[],at=0,previous=-1;
  for(let i=0;i<60;i++){await wait(2000);found=await times(down,up);if(found.length===previous&&found.length>0){if(Date.now()-at>14000)break;}else{previous=found.length;at=Date.now();}}
  const all=await times(down-15000,up+15000),gaps=all.slice(1).map((t,i)=>(Date.parse(t)-Date.parse(all[i]))/1000);
  console.log(`Mesures de cette période en base après la reprise : ${found.length}`);
  console.log(`Dernière récupérée environ ${((at-up)/1000).toFixed(0)} s après la relance (contrôle toutes les 2 s)`);
  console.log(`Plus grand écart entre deux mesures, coupure comprise : ${gaps.length?Math.max(...gaps).toFixed(1):'?'} s (cadence normale : 5 s)`);
  console.log('Heures des mesures prises pendant la coupure :\n'+found.map(t=>'  '+t).join('\n'));
})().catch(e=>{console.error(e.message);try{execFileSync('docker',['start',broker]);}catch{}process.exitCode=1;});
