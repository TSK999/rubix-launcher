const fs = require('node:fs');
const path = require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {Worker,workerData,isMainThread,parentPort}=require('node:worker_threads');

function inside(root, relative) {
  if(typeof relative!=='string' || path.isAbsolute(relative) || /[:\x00]/.test(relative)) throw Error('Invalid archive path');
  let file=root;
  for(const part of relative.split(/[\\/]/)) {
    if(!part || part==='.') continue;
    if(part==='..' || /[. ]$/.test(part)) throw Error('Invalid archive component');
    file=path.join(file,part);
    if(fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink()) throw Error('Linked directory refused');
  }
  return file;
}
function unpack({archive,root,hint}) {
  if(fs.statSync(archive).size>512*1024**2) throw Error('Archive too large');
  const entries=new (require('adm-zip'))(archive).getEntries();
  if(entries.length>15000) throw Error('Too many files');
  const prefix=hint===undefined?'GameData':hint;
  const strip=prefix && entries.some(e=>e.entryName.startsWith(prefix+'/')) ? prefix+'/' : '';
  let total=0;
  const files=[];
  for(const entry of entries) {
    if(entry.isDirectory || !entry.entryName.startsWith(strip)) continue;
    const dest=inside(root,entry.entryName.slice(strip.length));
    if(entry.header.size>128*1024**2 || (total+=entry.header.size)>1024**3) throw Error('Expanded archive exceeds limit');
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    const bytes=entry.getData();
    if(bytes.length!==entry.header.size) throw Error('Unexpected file length');
    fs.writeFileSync(dest,bytes,{flag:'wx'});
    files.push(path.relative(root,dest));
  }
  if(!files.length) throw Error('No installable files');
  return files;
}
if(!isMainThread) parentPort.postMessage(unpack(workerData));
function extract(archive,root,hint) {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{workerData:{archive,root,hint}, resourceLimits:{maxOldGenerationSizeMb:384}});
    const timeout=setTimeout(()=>{ void worker.terminate(); reject(Error('Archive timed out')); },90000);
    worker.once('message',resolve);
    worker.once('error',reject);
    worker.once('exit',code=>{clearTimeout(timeout);if(code)reject(Error('Extraction failed'));});
  });
}
function atomicJson(file,value) {
  const temp=file+'.'+randomUUID();
  fs.writeFileSync(temp, JSON.stringify(value,null,2),{flag:'wx'});
  fs.renameSync(temp,file);
}
function digest(file) { return createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
let queue=Promise.resolve();
function change(...args) {
  const next=queue.then(()=>apply(...args));
  queue=next.catch(()=>{});
  return next;
}
async function apply(folder, manifest, payload, remove, download) {
  const root=fs.realpathSync(folder);
  const marker=manifest+'.pending';
  if(fs.existsSync(marker)) throw Error('Interrupted mod change. Preserve the recovery folder listed in '+marker);
  const key=String(payload.modId);
  const records=fs.existsSync(manifest)?JSON.parse(fs.readFileSync(manifest,'utf8')):{};
  const old=Object.hasOwn(records,key)?records[key]:null;
  if(remove && !old) return {ok:true,removed:0};
  if(old?.root && old.root!==root) throw Error('Restore the original mod folder before updating');
  const work=fs.mkdtempSync(path.join(root,'.rubix-staging-'));
  const archive=path.join(work,'package.zip'),stage=path.join(work,'new');
  const moved=[],written=[];
  let keep=false;
  try {
    const subdir=payload.installSubdir || '';
    const target=inside(root,subdir);
    const previous=inside(root,old?.installSubdir || '');
    let files=[];
    if(!remove) {
      await download(payload.downloadUrl,archive);
      files=await extract(archive,stage,payload.stripHint);
    }
    const hashes=Object.create(null);
    const shared=new Set(Object.entries(records).filter(([id])=>id!==key).flatMap(([,m])=>
      m.files.map(f=>inside(inside(root,m.installSubdir||''),f).toLowerCase())));
    const backups=[];
    for(const f of old?.files || []) {
      const current=inside(previous,f);
      if(!fs.existsSync(current))continue;
      if(shared.has(current.toLowerCase()) || !fs.lstatSync(current).isFile() || (old.hashes?.[f] && digest(current)!==old.hashes[f]))
        throw Error('Shared or modified file preserved: '+f);
      backups.push([current,path.join(work,'old-'+backups.length)]);
    }
    const owned=new Set(backups.map(([file])=>file.toLowerCase()));
    const installs=files.map(f=>{
      const dest=inside(target,f);
      if(shared.has(dest.toLowerCase()) || (fs.existsSync(dest)&&!owned.has(dest.toLowerCase()))) throw Error('Existing file preserved: '+f);
      const source=inside(stage,f);
      hashes[f]=digest(source);
      return [source,dest];
    });
    atomicJson(marker,{work,backups,installs});
    keep=true;
    for(const pair of backups) {fs.renameSync(...pair);moved.push(pair);}
    for(const [source,dest] of installs) {
      fs.mkdirSync(path.dirname(dest),{recursive:true});
      fs.copyFileSync(source,dest,fs.constants.COPYFILE_EXCL);
      written.push(dest);
    }
    if(remove) delete records[key];
    else {
      const {modId,modName,version,versionId}=payload;
      Object.defineProperty(records,key,{enumerable:true,configurable:true,value:{modId,modName,version,versionId,root,hashes,files,installSubdir:subdir,installedAt:new Date().toISOString()}});
    }
    atomicJson(manifest,records);
    keep=false;
    return {ok:true, files:files.length, removed:moved.length};
  } catch(error) {
    if(keep) {
      for(const file of written) fs.unlinkSync(file);
      for(const [dest,backup] of moved.reverse()) fs.renameSync(backup,dest);
      keep=false;
    }
    throw error;
  } finally {
    if(!keep) {
      fs.rmSync(marker,{force:true});
      fs.rmSync(work,{recursive:true,force:true});
    }
  }
}
module.exports={change,atomicJson,extract,inside};
