'use strict';
// QoS 0 against QoS 1 on an isolated Mosquitto, through a relay that silently loses traffic
// before closing, as a weak Wi-Fi does. Does not touch the SmartRoom installation.
const path=require('node:path'),net=require('node:net'),{execFileSync}=require('node:child_process');
const mqtt=require(path.resolve('enrollment/node_modules/mqtt'));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const name='sr-preuve-qos-'+process.pid,image='eclipse-mosquitto:2.0.22',total=100,runs=3;
const median=v=>{const s=[...v].sort((a,b)=>a-b);return s[Math.floor(s.length/2)];};
const connect=(port,id)=>new Promise((resolve,reject)=>{const c=mqtt.connect(`mqtt://127.0.0.1:${port}`,{clientId:id,clean:true,reconnectPeriod:200,connectTimeout:3000});c.once('connect',()=>resolve(c));setTimeout(()=>reject(new Error('connect timeout')),8000).unref();});
(async()=>{
  execFileSync('docker',['run','-d','--rm','--name',name,'-p','127.0.0.1::1883',image,'sh','-c','printf "listener 1883\\nallow_anonymous true\\n" > /tmp/m.conf && exec mosquitto -c /tmp/m.conf'],{stdio:'ignore'});
  try{
    const broker=Number(execFileSync('docker',['port',name,'1883'],{encoding:'utf8'}).trim().split(':').pop());await wait(1500);
    let lossy=false;const pairs=new Set();
    const relay=net.createServer(a=>{const b=net.connect(broker,'127.0.0.1'),pair={a,b};pairs.add(pair);
      const close=()=>{a.destroy();b.destroy();pairs.delete(pair);};for(const s of [a,b]){s.on('error',close);s.on('close',close);}
      a.on('data',d=>{if(!lossy)b.write(d);});b.on('data',d=>{if(!lossy)a.write(d);});});
    await new Promise(r=>relay.listen(0,'127.0.0.1',r));const port=relay.address().port;
    console.log(`Broker isolé ${image} ; ${total} commandes par essai, une toutes les 20 ms ; perte de 500 ms puis coupure au milieu ; ${runs} essais`);
    for(const qos of [0,1]){
      const unique=[],duplicates=[];
      for(let run=0;run<runs;run++){
        const topic=`t/${qos}/${run}`,rx=await connect(broker,`rx-${qos}-${run}`),tx=await connect(port,`tx-${qos}-${run}`),seen=[];
        await new Promise((res,rej)=>rx.subscribe(topic,{qos:1},e=>e?rej(e):res()));rx.on('message',(t,d)=>seen.push(+d));
        for(let i=0;i<total;i++){
          if(i===40)lossy=true;
          if(i===65){for(const p of [...pairs]){p.a.destroy();p.b.destroy();}lossy=false;}
          tx.publish(topic,String(i),{qos});await wait(20);
        }
        await wait(2500);unique.push(new Set(seen).size);duplicates.push(seen.length-new Set(seen).size);tx.end(true);rx.end(true);
      }
      console.log(`QoS ${qos} avec coupure : reçues ${unique.join(', ')} sur ${total} ; doublons ${duplicates.join(', ')}`);
    }
    for(const qos of [0,1]){
      const rx=await connect(broker,'lr'+qos),tx=await connect(broker,'lt'+qos),times=[];await new Promise(r=>rx.subscribe('l',{qos:1},r));
      for(let i=0;i<200;i++){const t=process.hrtime.bigint();await new Promise(r=>{rx.once('message',r);tx.publish('l',String(i),{qos});});times.push(Number(process.hrtime.bigint()-t)/1e6);}
      console.log(`QoS ${qos} sans coupure : latence médiane ${median(times).toFixed(2)} ms sur 200 messages (boucle locale du PC)`);tx.end(true);rx.end(true);
    }
    relay.close();
  }finally{execFileSync('docker',['stop',name],{stdio:'ignore'});}
})().then(()=>process.exit(0)).catch(e=>{console.error(e.message);process.exit(1);});
