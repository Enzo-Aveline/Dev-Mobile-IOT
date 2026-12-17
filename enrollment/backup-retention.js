'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {notice,DAY}=require('../shared/privacy/policy');
function pruneBackups(base,now=Date.now()) {
  if (!fs.existsSync(base)) return 0;
  let removed=0;
  for (const entry of fs.readdirSync(base,{withFileTypes:true})) {
    if (!entry.isDirectory()) continue;
    const target=path.join(base,entry.name);
    const marker=path.join(target,'complete');
    // A completed snapshot's age survives container recreation and restoration.
    const at=fs.existsSync(marker)?fs.statSync(marker).mtimeMs:fs.statSync(target).mtimeMs;
    if (at < now-notice.backupDays*DAY) {fs.rmSync(target,{recursive:true,force:true});removed++;}
  }
  return removed;
}
if (require.main===module) {
  const check=()=>{try{console.log('Expired backup directories removed:',pruneBackups('/backups'));}catch{console.error('Backup cleanup pending');}};
  check();setInterval(check,3600000);
}
module.exports={pruneBackups};
