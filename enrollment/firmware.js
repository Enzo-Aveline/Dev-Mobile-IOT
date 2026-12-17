'use strict';
// Serves signed Arduino firmware. The signature is made on the development PC: this server holds no signing key.
const fs=require('node:fs');
const path=require('node:path');
const {randomBytes}=require('node:crypto');
const LINK_MS=600000;

class FirmwareStore {
  constructor({dir,now=Date.now,log=console.log}) {this.dir=dir;this.now=now;this.log=log;this.links=new Map();this.reported='';}
  release() {
    let text;
    try{text=fs.readFileSync(path.join(this.dir,'release.json'),'utf8');}catch(e){if(e.code==='ENOENT')return null;throw e;}
    const r=JSON.parse(text);
    if(r.format!==1 || !Number.isInteger(r.version) || r.version<1 || !Number.isInteger(r.size) || r.size<1 ||
      !/^[0-9a-f]{64}$/.test(r.sha256) || !/^[0-9a-f]{128}$/.test(r.signature) || !/^smartroom-\d+\.ota$/.test(r.file))throw new Error('Invalid firmware release');
    const file=path.join(this.dir,r.file);
    return {...r,file,otaSize:fs.statSync(file).size};
  }
  // `installed` and `result` come from request headers. A card without OTA support sends neither.
  offer(principal,installed,result) {
    if(principal.role!=='device' || !/^[1-9]\d{0,8}$/.test(installed||''))return null;
    const version=Number(installed),state=/^[a-z_]{1,24}$/.test(result||'')?result:'unknown';
    const line=`Arduino firmware: version ${version}, last update: ${state}`;
    if(line!==this.reported){this.reported=line;this.log(line);}
    const r=this.release();
    if(!r || r.version<=version)return null;
    this.links.clear(); // One device per installation: a new link replaces the previous one.
    // Short token: the Arduino Wi-Fi library limits a whole command to 127 characters.
    const token=randomBytes(16).toString('base64url');
    this.links.set(token,{file:r.file,expiresAt:this.now()+LINK_MS});
    return {version:r.version,size:r.size,otaSize:r.otaSize,sha256:r.sha256,signature:r.signature,path:`/v1/fw/${token}`};
  }
  take(token) {
    const link=this.links.get(token);this.links.delete(token);
    if(!link || link.expiresAt<=this.now())return null;
    return fs.readFileSync(link.file);
  }
}
module.exports={FirmwareStore};
