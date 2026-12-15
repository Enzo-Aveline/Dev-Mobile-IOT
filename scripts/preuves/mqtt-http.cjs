'use strict';
// Same 60-byte reading sent by MQTT QoS 1 and by HTTP POST, both in clear on the PC loopback,
// against an isolated Mosquitto and a minimal HTTP server. Bytes are counted on the TCP stream
// (TCP/IP and TLS overhead excluded). Does not touch the SmartRoom installation.
const path=require('node:path'),net=require('node:net'),http=require('node:http'),{execFileSync}=require('node:child_process');
const mqtt=require(path.resolve('enrollment/node_modules/mqtt'));
const wait=ms=>new Promise(r=>setTimeout(r,ms)),name='sr-preuve-http-'+process.pid,total=200;
const body=JSON.stringify({temperature:22.5,humidity:48,motion:false,lux:125}).padEnd(60,' ');
const median=v=>[...v].sort((a,b)=>a-b)[Math.floor(v.length/2)];
function counter(target){const c={bytes:0};const s=net.createServer(a=>{const b=net.connect(target,'127.0.0.1');for(const [x,y]of[[a,b],[b,a]]){x.on('data',d=>{c.bytes+=d.length;y.write(d);});x.on('error',()=>y.destroy());x.on('close',()=>y.destroy());}});return new Promise(r=>s.listen(0,'127.0.0.1',()=>r({c,port:s.address().port,s})));}
const timed=async f=>{const t=process.hrtime.bigint();await f();return Number(process.hrtime.bigint()-t)/1e6;};
(async()=>{
  execFileSync('docker',['run','-d','--rm','--name',name,'-p','127.0.0.1::1883','eclipse-mosquitto:2.0.22','sh','-c','printf "listener 1883\\nallow_anonymous true\\n" > /tmp/m.conf && exec mosquitto -c /tmp/m.conf'],{stdio:'ignore'});
  try{
    await wait(1500);const port=Number(execFileSync('docker',['port',name,'1883'],{encoding:'utf8'}).trim().split(':').pop());
    const web=http.createServer((q,r)=>{q.resume();q.on('end',()=>{r.writeHead(204);r.end();});});await new Promise(r=>web.listen(0,'127.0.0.1',r));
    console.log(`${total} relevés identiques de ${Buffer.byteLength(body)} octets ; octets comptés dans les deux sens, hors TCP/IP et TLS`);
    const m=await counter(port),c=mqtt.connect(`mqtt://127.0.0.1:${m.port}`);await new Promise(r=>c.once('connect',r));
    const connection=m.c.bytes,t=[];for(let i=0;i<total;i++)t.push(await timed(()=>new Promise((y,n)=>c.publish('piece/mesure',body,{qos:1},e=>e?n(e):y()))));
    console.log(`MQTT QoS 1, connexion gardée : ${Math.round((m.c.bytes-connection)/total)} octets par relevé (+ ${connection} à la connexion), médiane ${median(t).toFixed(2)} ms`);c.end(true);
    for(const keep of [true,false]){
      const h=await counter(web.address().port),agent=new http.Agent({keepAlive:keep,maxSockets:1}),v=[];
      for(let i=0;i<total;i++)v.push(await timed(()=>new Promise((y,n)=>{const q=http.request({host:'127.0.0.1',port:h.port,path:'/piece/mesure',method:'POST',agent,headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),Authorization:'Bearer '+'x'.repeat(43)}},r=>{r.resume();r.on('end',y);});q.on('error',n);q.end(body);})));
      console.log(`HTTP POST, connexion ${keep?'gardée':'rouverte à chaque fois'} : ${Math.round(h.c.bytes/total)} octets par relevé, médiane ${median(v).toFixed(2)} ms`);agent.destroy();h.s.close();
    }
  }finally{execFileSync('docker',['stop',name],{stdio:'ignore'});}
})().then(()=>process.exit(0)).catch(e=>{console.error(e.message);process.exit(1);});
