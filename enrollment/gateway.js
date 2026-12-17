'use strict';
// This gate enforces expiry locally, including when the enrollment service is down.
// Mosquitto remains responsible for MQTT authentication and topic authorization.
const tls=require('node:tls');
const https=require('node:https');
const fs=require('node:fs');
const path=require('node:path');
const mqttPacket=require('mqtt-packet');
const {WebSocketServer,createWebSocketStream}=require('ws');
const {authorizeMqtt,readSessions}=require('../shared/security-node/auth');

function handleClient(stream,{registry,backend,now=Date.now}) {
  let chunks=[],size=0,upstream=null,watch=null,closed=false,accepted=false;
  const timeout=setTimeout(()=>close(),10000);
  const close=()=>{if(closed)return;closed=true;clearTimeout(timeout);clearInterval(watch);stream.destroy();upstream?.destroy();};
  const refuse=()=>{try{stream.end(Buffer.from([0x20,0x02,0x00,0x05]));}catch{};setTimeout(close,50).unref();};
  const parser=mqttPacket.parser({protocolVersion:4});
  stream.on('error',close);stream.on('close',close);
  parser.on('error',close);
  const onData=chunk=>{
    size+=chunk.length;if(size>8192){close();return;}chunks.push(chunk);
    // Bound the CONNECT Remaining Length before a parser can buffer a huge packet.
    const first=Buffer.concat(chunks);
    if(first[0]!==0x10){refuse();return;}
    let remaining=0,multiplier=1;
    for(let i=1;i<Math.min(first.length,5);i++){
      remaining+=(first[i]&127)*multiplier;multiplier*=128;
      if(remaining>4096){close();return;}
      if(!(first[i]&128))break;
      if(i===4){close();return;}
    }
    parser.parse(chunk);
  };
  parser.on('packet',packet=>{
    if(accepted)return;
    const grant=authorizeMqtt(registry,packet,now());
    if(!grant){refuse();return;}
    accepted=true;stream.pause();stream.removeListener('data',onData);clearTimeout(timeout);
    const initial=Buffer.concat(chunks);chunks=[];
    upstream=tls.connect({...backend,rejectUnauthorized:true,minVersion:'TLSv1.2'},()=>{
      if(closed)return;
      upstream.write(initial);stream.pipe(upstream);upstream.pipe(stream);stream.resume();
    });
    upstream.on('error',close);upstream.on('close',close);
    const expiry=setTimeout(close,Math.max(1,grant.expiresAt-now()));expiry.unref();
    stream.once('close',()=>clearTimeout(expiry));
    watch=setInterval(()=>{
      // Reload on every check: an atomic registry replacement revokes live connections.
      if(!authorizeMqtt(registry,packet,now()))close();
    },500);watch.unref();
  });
  stream.on('data',onData);
  return close;
}
function createGateway({registry,tcpTls,webTls,backend,allowedOrigins=[]}) {
  const tcp=tls.createServer({...tcpTls,minVersion:'TLSv1.2'},socket=>handleClient(socket,{registry,backend}));
  tcp.maxConnections=128;tcp.on('tlsClientError',()=>{});
  const web=https.createServer({...webTls,minVersion:'TLSv1.2'},(req,res)=>{
    let ok=false;try{readSessions(registry);ok=true;}catch{}
    res.writeHead(req.url==='/health'&&ok?200:503,{'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify({status:ok?'ok':'unavailable'}));
  });
  const ws=new WebSocketServer({noServer:true,maxPayload:8192});
  web.on('upgrade',(req,socket,head)=>{
    if(req.url!=='/mqtt' || (req.headers.origin && !allowedOrigins.includes(req.headers.origin))){socket.destroy();return;}
    ws.handleUpgrade(req,socket,head,client=>handleClient(createWebSocketStream(client),{registry,backend}));
  });
  web.maxConnections=128;
  return {tcp,web,close(){for(const client of ws.clients)client.terminate();ws.close();tcp.close();web.close();}};
}
if(require.main===module){
  const base=process.env.SECURITY_DIR||'/security';
  const read=file=>fs.readFileSync(path.join(base,file));
  const gateway=createGateway({registry:path.join(base,'registry/api-sessions.json'),
    tcpTls:{key:read('gateway/mqtt.key'),cert:read('gateway/mqtt.crt')},
    webTls:{key:read('gateway/wss.key'),cert:read('gateway/wss.crt')},
    backend:{host:'secure-broker',port:8883,servername:'secure-broker',ca:read('public/broker-ca.pem')},
    allowedOrigins:(process.env.SECURITY_ALLOWED_ORIGINS||'').split(',').filter(Boolean)});
  gateway.tcp.listen(8883,'0.0.0.0');gateway.web.listen(8884,'0.0.0.0');
  for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>gateway.close());
}
module.exports={createGateway,handleClient};
