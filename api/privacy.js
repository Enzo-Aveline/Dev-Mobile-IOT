'use strict';
const https=require('node:https');
const fs=require('node:fs');
const {notice,loadPolicy,minimumTime}=require('../shared/privacy/policy');

function privacyBridge({url,caFile,stateFile}) {
  const ca=fs.readFileSync(caFile);
  return {
    policy:()=>{ if (!fs.existsSync(stateFile)) throw new Error("Privacy state missing"); return loadPolicy(stateFile); },
    call:(route,method,body,authorization,room)=>new Promise((resolve,reject)=>{
      const endpoint=new URL(route,url);endpoint.searchParams.set('room',room);
      const bytes=body?JSON.stringify(body):'';
      const req=https.request(endpoint,{method,ca,rejectUnauthorized:true,headers:{Authorization:authorization,'Content-Type':'application/json','Content-Length':Buffer.byteLength(bytes)}},res=>{
        let text='';res.on('data',chunk=>{text+=chunk;if(text.length>32768)req.destroy(new Error('Response too large'));});
        res.on('error',reject);res.on('end',()=>{try{resolve({status:res.statusCode,data:JSON.parse(text)});}catch{reject(new Error('Invalid privacy response'));}});
      });
      req.setTimeout(20000,()=>req.destroy(new Error('Privacy timeout')));req.on('error',reject);req.end(bytes);
    }),
  };
}
function exportQuery({bucket,room,start,end,cursor}) {
  let after='';
  if (cursor) {
    if (cursor.length>1024 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw new Error('Curseur invalide.');
    const c=JSON.parse(Buffer.from(cursor,'base64url').toString());
    if (!Array.isArray(c) || c.length!==2 || typeof c[0]!=='string' || !Number.isFinite(Date.parse(c[0])) ||
        typeof c[1]!=='string' || !/^[\w|.-]{1,256}$/.test(c[1])) throw new Error('Curseur invalide.');
    after=` |> filter(fn:(r)=>r.time > time(v:${JSON.stringify(c[0])}) or (r.time == time(v:${JSON.stringify(c[0])}) and r.key > ${JSON.stringify(c[1])}))`;
  }
  return `from(bucket:${JSON.stringify(bucket)}) |> range(start:time(v:${JSON.stringify(start)}),stop:time(v:${JSON.stringify(end)})) |> filter(fn:(r)=>r.room == ${JSON.stringify(room)}) |> map(fn:(r)=>({time:r._time,measurement:r._measurement,field:r._field,value:string(v:r._value),device:if exists r.device then r.device else "",lamp:if exists r.lamp then r.lamp else "",key:r._measurement+"|"+r._field+"|"+(if exists r.device then r.device else "")+"|"+(if exists r.lamp then r.lamp else "")}))${after} |> group() |> sort(columns:["time","key"]) |> limit(n:1001)`;
}
function exportPage(rows) {
  const page=rows.slice(0,1000);
  return {format:'smartroom-history-v1',records:page.map(({time,measurement,field,value,device,lamp})=>({time,measurement,field,value,device,lamp})),
    nextCursor:rows.length>1000?Buffer.from(JSON.stringify([page.at(-1).time,page.at(-1).key])).toString('base64url'):null};
}
module.exports={privacyBridge,exportQuery,exportPage,notice,minimumTime};
