const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const os=require('node:os');
const {EventEmitter}=require('node:events');
const policy=require('../electron/desktop-policy.cjs');
const mods=require('../electron/mod-store.cjs');

test('privileged IPC requires the main frame and packaged document',async()=>{
  let invoke;
  const frame={url:require('node:url').pathToFileURL(path.resolve('dist/index.html')).href+'#/login'};
  const wc={mainFrame:frame};
  const secure=policy.bind({handle:(_,fn)=>invoke=fn},()=>({webContents:wc,isDestroyed:()=>false}));
  secure.handle('test',()=>({ok:true}));
  assert.equal((await invoke({sender:wc,senderFrame:frame})).ok,true);
  assert.equal((await invoke({sender:wc,senderFrame:{...frame}})).ok,false);
  frame.url='https://example.org';
  assert.equal((await invoke({sender:wc,senderFrame:frame})).ok,false);
  assert.equal(secure.media(wc,{}),false);
  assert.equal(policy.gameUrl('steam://rungameid/100'),true);
  assert.equal(policy.gameUrl('unknown://game'),false);
});
test('failed mod replacement preserves the previous installation and unrelated files',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rubix-mod-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const manifest=path.join(dir,'installed.json');
  const spec={modId:'demo',installSubdir:'mods',downloadUrl:'fixture'};
  const archive=async(_,dest)=>{const zip=new (require('adm-zip'))();zip.addFile('sample.txt',Buffer.from('one'));zip.writeZip(dest);};
  await mods.change(dir,manifest,spec,false,archive);
  const old=fs.readFileSync(manifest,'utf8');
  await assert.rejects(mods.change(dir,manifest,spec,false,async()=>{throw Error('offline');}));
  assert.equal(fs.readFileSync(manifest,'utf8'),old);
  const file=path.join(dir,'mods','sample.txt');
  assert.equal(fs.readFileSync(file,'utf8'),'one');
  fs.writeFileSync(file,'manual');
  await assert.rejects(mods.change(dir,manifest,spec,true));
  assert.equal(fs.readFileSync(file,'utf8'),'manual');
});
test('intentional early stop never restarts capture',async()=>{
  let starts=0;
  const mocks={electron:{app:{getPath:()=>'mock'},screen:{getAllDisplays:()=>[],getCursorScreenPoint:()=>0,getDisplayNearestPoint:()=>({bounds:{x:0,y:0,width:1920,height:1080}})}},
    fs:{promises:{mkdir:async()=>{},readdir:async()=>[]}},'electron-log':{info(){},warn(){},error(){}},
    './encoder-detect.cjs':{detectBestEncoder:async()=>({selected:{name:'libx264',extraArgs:[]}})},
    './ffmpeg-manager.cjs':{spawnFfmpeg:()=>{starts++;const child=new EventEmitter();child.stderr=new EventEmitter();child.stdin={write:()=>setImmediate(()=>child.emit('close',0))};return child;}}};
  const box={module:{},require:n=>mocks[n]??require(n),process:{platform:'win32'},setInterval:()=>1,clearInterval(){},setTimeout,clearTimeout};
  require('node:vm').runInNewContext(fs.readFileSync('electron/clipping/replay-buffer.cjs','utf8'),box);
  const rec=box.module.exports;
  await rec.start({includeMic:true,micDeviceLabel:'Test Mic'});
  await rec.stop(); await new Promise(resolve=>setTimeout(resolve,450));
  assert.equal(starts,1);assert.equal(rec.getStatus().state,'idle');
});
