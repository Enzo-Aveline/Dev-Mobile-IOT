'use strict';
// LOCAL TESTS ONLY (task up:local). Lets Expo Go reach the services without installing
// the private CA on the phone. The connection to each service stays TLS and verified.
const net=require('node:net');
const tls=require('node:tls');
const fs=require('node:fs');
const ca=fs.readFileSync('/trust/https-ca.pem');
const routes=[[9080,'enrollment',8443],[9081,'api',3001],[9082,'secure-mqtt',8884]];
for(const [listen,host,port]of routes){
  const server=net.createServer(client=>{
    const upstream=tls.connect({host,port,servername:host,ca,rejectUnauthorized:true,minVersion:'TLSv1.2'});
    const close=()=>{client.destroy();upstream.destroy();};
    client.on('error',close);client.on('close',close);
    upstream.on('error',error=>{console.error(`${host}: ${error.code||'connection error'}`);close();});upstream.on('close',close);
    // Diagnostic: the gateway refuses unknown origins silently. Log request line and origin only.
    if(listen===9082)client.once('data',chunk=>{const text=chunk.toString('latin1');
      console.log('WebSocket',text.split('\r\n')[0].slice(0,80),'origin:',text.match(/^origin: *(.*)$/im)?.[1]?.slice(0,120)??'none');});
    client.pipe(upstream);upstream.pipe(client);
  });
  server.maxConnections=64;
  server.listen(listen,'0.0.0.0',()=>console.log(`LOCAL TEST ONLY: http ${listen} -> https ${host}:${port}`));
}
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>process.exit(0));
