'use strict';
const fs = require('node:fs');
const path = require('node:path');
const notice = require('./notice.json');
const DAY = 86400000;
const RETENTION = notice.retentionDays * DAY;

function loadPolicy(file) {
  if (!fs.existsSync(file)) return { version:1, enabled:true, discardBefore:0, deletedBefore:0, deletionPending:false, changes:[] };
  const p = JSON.parse(fs.readFileSync(file,'utf8'));
  if (p.version !== 1 || typeof p.enabled !== 'boolean' || typeof p.deletionPending !== 'boolean' ||
      ![p.discardBefore,p.deletedBefore].every(v => Number.isSafeInteger(v) && v >= 0) || !Array.isArray(p.changes)) {
    throw new Error('Invalid privacy policy');
  }
  return p;
}
function savePolicy(file,value) {
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  const temp = file + '.tmp';
  fs.writeFileSync(temp,JSON.stringify(value),{mode:0o600});
  fs.renameSync(temp,file);
}
function minimumTime(p,now = Date.now()) {
  return Math.max(p.deletedBefore,now-RETENTION);
}
function accepts(p,time,now = Date.now()) {
  return p.enabled && time >= Math.max(p.discardBefore,minimumTime(p,now)) && time <= now+60000;
}
function publicPolicy(p) {
  return { enabled:p.enabled, discardBefore:p.discardBefore, deletedBefore:p.deletedBefore,
    deletionPending:p.deletionPending, retentionDays:notice.retentionDays };
}
module.exports = { notice,DAY,RETENTION,loadPolicy,savePolicy,minimumTime,accepts,publicPolicy };
