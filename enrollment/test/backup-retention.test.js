'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {pruneBackups}=require('../backup-retention');
test('cleanup expires managed snapshots and preserves recent snapshots and external symlinks',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sr-backup-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const base=path.join(dir,'backups');fs.mkdirSync(base);
  for(const [name,days] of [['old',8],['recent',1]]) {
    fs.mkdirSync(path.join(base,name));const file=path.join(base,name,'complete');fs.writeFileSync(file,'complete');
    const at=new Date(Date.now()-days*86400000);fs.utimesSync(file,at,at);
  }
  const external=path.join(dir,'keep');fs.mkdirSync(external);fs.symlinkSync(external,path.join(base,'symlink'));
  assert.equal(pruneBackups(base),1);
  assert.equal(fs.existsSync(path.join(base,'old')),false);
  assert.equal(fs.existsSync(path.join(base,'recent')),true);
  assert.equal(fs.existsSync(external),true);
});
