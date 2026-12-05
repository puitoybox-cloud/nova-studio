const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const plain=x=>JSON.parse(JSON.stringify(x));
function fixture(){let i=0;const w={console,Date,Math,JSON,Intl,Blob,ArrayBuffer,DataView,Uint8Array,Float64Array,Float32Array,crypto:{randomUUID:()=>`new-${++i}`},location:{hash:'#music-studio'}};w.window=w;for(const file of ['music-studio-midi.js','music-studio.js'])vm.runInNewContext(fs.readFileSync(file,'utf8'),w);const a=w.MusicStudio;let p=a.makeProject({projectId:'p',projectName:'Export',bpm:120});const tone=amp=>({sampleRate:48000,channels:[Array.from({length:24000},(_,i)=>amp*Math.sin(2*Math.PI*997*i/48000))]});p=a.pcmImport(p,tone(.02),'Piano.wav');p=a.pcmImport(p,tone(.01),'Voice.wav');const repo=a.memoryRepository([p]);a.setRepository(repo);a.state.projects=[p];const plan={format:'nova-final-export-plan-v1',targetLufs:-18,ceilingDb:-1,includeMidi:false,routes:p.pcmMix.assets.map((s,i)=>({key:'pcm:'+s.id,role:i?'vocal':'instrument',startSeconds:i?.125:0,gainDb:0,muted:false}))};return{w,a,p,repo,plan}}
test('final routing renders offset stereo mix, aligned instrumental/vocal/individual stems and measured master',async()=>{const {a,p,plan}=fixture(),baseline=JSON.stringify(p),r=await a.finalPreview('p',plan);assert.equal(r.ok,true,r.error);const c=r.candidate;assert.equal(c.manifest.frames,30000);assert.deepEqual(plain(c.files.map(f=>f.name)),['Master.wav','Mix.wav','Instrumental.wav','Vocal-Stem.wav','Instrument-1.wav','Vocal-2.wav','Manifest.json']);for(const f of c.files.filter(f=>f.name.endsWith('.wav'))){const pcm=a.pcmDecodeWav(await f.blob.arrayBuffer());assert.equal(pcm.channels[0].length,30000);assert.equal(pcm.channels.length,2)}const instrumental=a.pcmDecodeWav(await c.files[2].blob.arrayBuffer()),vocal=a.pcmDecodeWav(await c.files[3].blob.arrayBuffer()),mix=a.pcmDecodeWav(await c.files[1].blob.arrayBuffer());assert.equal(vocal.channels[0].slice(0,6000).every(x=>x===0),true);for(let i=0;i<30000;i+=317)assert.ok(Math.abs(mix.channels[0][i]-instrumental.channels[0][i]-vocal.channels[0][i])<=2/32768);assert.ok(c.manifest.after.truePeakDb<=-1+.002);assert.ok(Math.abs(c.manifest.after.lufs+18)<.03);assert.equal(JSON.stringify(p),baseline)});
test('mute excludes only explicit muted source and missing vocal group does not produce fake stem',async()=>{const {a,plan}=fixture();plan.routes[1].muted=true;const r=await a.finalPreview('p',plan);assert.equal(r.ok,true,r.error);assert.equal(r.candidate.manifest.frames,24000);assert.equal(r.candidate.files.some(f=>f.name==='Vocal-Stem.wav'),false)});
test('ZIP local headers, central directory, actual CRC and file data are interoperable',async()=>{const {a,plan}=fixture(),r=await a.finalPreview('p',plan);assert.equal(r.ok,true,r.error);const b=Buffer.from(await r.candidate.zip.arrayBuffer());let at=0;for(const file of r.candidate.files){assert.equal(b.readUInt32LE(at),0x04034b50);const n=b.readUInt16LE(at+26),size=b.readUInt32LE(at+18),data=b.subarray(at+30+n,at+30+n+size);assert.equal(b.subarray(at+30,at+30+n).toString(),file.name);assert.deepEqual(data,Buffer.from(await file.blob.arrayBuffer()));let crc=0xffffffff;for(const x of data){crc^=x;for(let k=0;k<8;k++)crc=crc>>>1^((crc&1)?0xedb88320:0)}assert.equal(b.readUInt32LE(at+14),(crc^0xffffffff)>>>0);at+=30+n+size}assert.equal(b.readUInt32LE(at),0x02014b50);assert.equal(b.readUInt32LE(b.length-22),0x06054b50);assert.equal(b.readUInt16LE(b.length-12),r.candidate.files.length);assert.equal(b.readUInt32LE(b.length-6),at)});
test('explicit adoption persists plan/history across fresh reopen, JSON and additive backup recovery',async()=>{const f=fixture();assert.equal((await f.a.finalPreview('p',f.plan)).ok,true);assert.equal((await f.a.finalSave('p')).ok,true);const saved=await f.repo.get('p');assert.deepEqual(plain(saved.pcmMix),plain(f.p.pcmMix));assert.equal(saved.finalExportHistory[0].status,'prepared');assert.deepEqual(plain(f.a.makeProject(saved).finalExportPlan),plain(f.plan));const d=fixture();d.a.setRepository(d.a.memoryRepository());const r=await d.a.restoreBackup(f.a.backupObject(),{settings:false,projects:true});assert.equal(r.ok,true);const restored=d.a.state.projects.find(p=>p.projectId==='p');assert.deepEqual(plain(restored.finalExportHistory),plain(saved.finalExportHistory));assert.equal((await d.a.finalPreview(restored.projectId,restored.finalExportPlan)).ok,true)});
for(const kind of ['cancel','tamper','dirty','storage-conflict','quota'])test('final '+kind+' protects original project',async()=>{const f=fixture();const r=await f.a.finalPreview('p',f.plan);assert.equal(r.ok,true);const original=JSON.stringify(await f.repo.get('p'));if(kind==='cancel')f.a.finalCancel();if(kind==='tamper')r.candidate.manifest.frames=1;if(kind==='dirty')f.a.state.dirty=true;if(kind==='storage-conflict')await f.repo.put({...f.p,productionNotes:'another tab'});if(kind==='quota')f.repo.compareAndPut=async()=>{throw Error('quota')};assert.equal((await f.a.finalSave('p')).ok,false);if(kind!=='storage-conflict')assert.equal(JSON.stringify(await f.repo.get('p')),original)});
test('source rates, duplicate routing, empty routes, invalid role and absent requested MIDI fail closed',async()=>{for(const kind of ['rate','duplicate','empty','role','midi']){const f=fixture();if(kind==='rate'){f.p.pcmMix.assets[0].original.sampleRate=96000;await f.repo.put(f.p)}if(kind==='duplicate')f.plan.routes.push(f.plan.routes[0]);if(kind==='empty')f.plan.routes=[];if(kind==='role')f.plan.routes[0].role='guess';if(kind==='midi')f.plan.includeMidi=true;const original=JSON.stringify(await f.repo.get('p'));const r=await f.a.finalPreview('p',f.plan);assert.equal(r.ok,false,kind);assert.equal(JSON.stringify(await f.repo.get('p')),original);assert.equal(f.a.finalExport.candidate,null)}});
test('pre-master clipping rejects without truncating or normalizing stems silently',async()=>{const f=fixture();for(const asset of f.p.pcmMix.assets)asset.original.channels[0]=asset.original.channels[0].map(x=>x*25);f.plan.routes[1].startSeconds=0;f.plan.routes.forEach(r=>r.gainDb=6);await f.repo.put(f.p);const r=await f.a.finalPreview('p',f.plan);assert.equal(r.ok,false);assert.match(r.error,/clipping/)});
test('save permits output access but changed source invalidates old candidate',async()=>{const f=fixture();assert.equal((await f.a.finalPreview('p',f.plan)).ok,true);assert.equal((await f.a.finalSave('p')).ok,true);assert.match(f.a.finalView(await f.repo.get('p')),/Master.wav/);f.a.state.projects[0].productionNotes='edit';assert.equal((await f.a.finalSave('p')).ok,false)});
test('view escapes source labels and IDs and selection is opt-in',()=>{const f=fixture();f.p.projectId='\"\'><script>x</script>';f.p.pcmMix.assets[0].name='<img src=x>';const html=f.a.finalView(f.p);assert.doesNotMatch(html,/<script>x|<img src=x/);assert.doesNotMatch(html,/name="enabled" type="checkbox" checked/);assert.match(html,/MIDIは先にExport画面のMIDI Audioで音声化・保存し、Sourcesで選択してください/)});
test('shared Stop and route changes release final audio and stale candidates',()=>{const f=fixture();let paused=0,revoked=0;f.w.URL={revokeObjectURL(){revoked++}};f.a.finalExport.audio={pause(){paused++}};f.a.finalExport.url='blob:preview';f.a.pcmStop();assert.equal(paused,1);assert.equal(revoked,1);assert.equal(f.a.finalExport.audio,null);f.a.finalExport.candidate={};f.a.renderRoute(f.a.HOME_ROUTE);assert.equal(f.a.finalExport.candidate,null)});
test('package budget rejects oversized source metadata before reading or rendering any binary',async()=>{const f=fixture();f.p.longWavAssets=[{id:'huge',name:'Huge.wav',frames:48000*3600,sampleRate:48000,channels:2}];await f.repo.put(f.p);f.plan.routes=[{key:'wav:huge',role:'instrument',startSeconds:0,gainDb:0,muted:false}];const r=await f.a.finalPreview('p',f.plan);assert.equal(r.ok,false);assert.equal(r.error,'final-package-estimated-capacity');assert.equal(f.a.finalExport.candidate,null);assert.deepEqual(plain(await f.repo.get('p')),plain(f.p))});
test('a superseded audition promise cannot stop the newer audio owner; Stop detaches src before revoking',async()=>{const f=fixture();assert.equal((await f.a.finalPreview('p',f.plan)).ok,true);const pending=[],instances=[],events=[];f.w.URL={createObjectURL:()=>`blob:${instances.length}`,revokeObjectURL:url=>events.push('revoke:'+url)};f.w.Audio=class{constructor(url){this.url=url;instances.push(this)}play(){return new Promise(resolve=>pending.push(resolve))}pause(){events.push('pause:'+this.url)}removeAttribute(name){events.push('detach:'+this.url)}load(){events.push('load:'+this.url)}};const first=f.a.finalListen('p','Mix.wav'),second=f.a.finalListen('p','Master.wav');pending[0]();assert.equal((await first).ok,false);assert.equal(f.a.finalExport.audio,instances[1]);pending[1]();assert.equal((await second).ok,true);f.a.finalStop();assert.equal(f.a.finalExport.audio,null);for(const instance of instances){assert.ok(events.indexOf('detach:'+instance.url)<events.indexOf('revoke:'+instance.url));assert.equal(instance.onended,null)}});
function downloadHost(w){const clicks=[];w.document={body:{dataset:{},appendChild(){}},createElement(){return{click(){clicks.push(this.download)},remove(){}}}};w.URL={createObjectURL:()=> 'blob:delivery',revokeObjectURL(){}};return clicks}
test('historical recipe replay renders original routing without adopting it and uses current saved audio',async()=>{const f=fixture();await f.a.finalPreview('p',f.plan);await f.a.finalSave('p');const first=await f.repo.get('p'),historyId=first.finalExportHistory[0].id;const changed=plain(f.plan);changed.routes[1].muted=true;await f.a.finalPreview('p',changed);await f.a.finalSave('p');const saved=JSON.stringify(await f.repo.get('p'));const r=await f.a.finalReplay('p',historyId);assert.equal(r.ok,true,r.error);assert.equal(r.candidate.manifest.frames,30000);assert.deepEqual(plain(r.candidate.plan),plain(f.plan));assert.equal(JSON.stringify(await f.repo.get('p')),saved);assert.match(f.a.finalExport.message,/現在の保存済み音声/);assert.match(f.a.finalView(f.a.state.projects[0]),/Retry（この設定で再作成）/);assert.equal((await f.a.finalReplay('p','missing')).ok,false)});
test('browser delivery request persists honestly, survives fresh project construction and additive backup',async()=>{const f=fixture();await f.a.finalPreview('p',f.plan);const clicks=downloadHost(f.w);const r=await f.a.finalDownload('p');assert.equal(r.ok,true,r.error);assert.equal(r.completion,'browser-download-requested');assert.equal(r.historySaved,true);assert.deepEqual(clicks,['Export_Package.zip']);const p=await f.repo.get('p');assert.equal(p.finalExportDeliveries[0].completion,r.completion);assert.equal(f.a.validateProject(p).valid,true);assert.deepEqual(plain(f.a.makeProject(p).finalExportDeliveries),plain(p.finalExportDeliveries));const d=fixture();d.a.setRepository(d.a.memoryRepository());const restored=await d.a.restoreBackup(f.a.backupObject(),{settings:false,projects:true});assert.equal(restored.ok,true);assert.deepEqual(plain(d.a.state.projects[0].finalExportDeliveries),plain(p.finalExportDeliveries));assert.deepEqual(plain(p.pcmMix),plain(f.p.pcmMix));assert.equal(p.finalExportHistory,undefined)});
test('Save as retains user activation, verifies actual saved bytes, and records only a filename',async()=>{const f=fixture();await f.a.finalPreview('p',f.plan);const events=[];let written;const get=f.repo.get;f.repo.get=async id=>{events.push('storage');return get(id)};f.w.showSaveFilePicker=opts=>{events.push('picker');assert.equal(opts.suggestedName,'Export_Master.wav');return Promise.resolve({name:'chosen.wav',async createWritable(){return{async write(blob){written=blob},async close(){events.push('close')},async abort(){events.push('abort')}}},async getFile(){return written}})};const r=await f.a.finalDownload('p','Master.wav',true);assert.equal(r.ok,true,r.error);assert.equal(r.completion,'file-written-verified');assert.equal(events[0],'picker');assert.equal(events.includes('close'),true);const p=await get('p');assert.equal(p.finalExportDeliveries[0].name,'chosen.wav');assert.equal(p.finalExportDeliveries[0].handle,undefined);assert.equal(p.finalExportDeliveries[0].path,undefined)});
test('Save as cancels or fails readback without creating a completed delivery entry',async()=>{for(const kind of ['cancel','corrupt','write']){const f=fixture();await f.a.finalPreview('p',f.plan);let aborted=false;f.w.showSaveFilePicker=async()=>{if(kind==='cancel')throw Object.assign(Error('cancelled'),{name:'AbortError'});return{name:'chosen.wav',async createWritable(){return{async write(){if(kind==='write')throw Error('disk-full')},async close(){},async abort(){aborted=true}}},async getFile(){return new Blob(['corrupt'])}}};const before=JSON.stringify(await f.repo.get('p')),r=await f.a.finalDownload('p','Master.wav',true);assert.equal(r.ok,false,kind);assert.equal(JSON.stringify(await f.repo.get('p')),before);if(kind==='write')assert.equal(aborted,true);assert.equal(f.a.finalExport.busy,false)}});
test('completed external delivery remains honest when ledger persistence fails and supports a later retry',async()=>{const f=fixture();await f.a.finalPreview('p',f.plan);const clicks=downloadHost(f.w),put=f.repo.compareAndPut;f.repo.compareAndPut=async()=>{throw Error('quota')};let r=await f.a.finalDownload('p');assert.equal(r.ok,true);assert.equal(r.historySaved,false);assert.equal(r.historyError,'quota');assert.equal((await f.repo.get('p')).finalExportDeliveries,undefined);f.repo.compareAndPut=put;r=await f.a.finalDownload('p');assert.equal(r.ok,true);assert.equal(r.historySaved,true);assert.equal(clicks.length,2);assert.equal((await f.repo.get('p')).finalExportDeliveries.length,1)});
test('stale project during file write aborts stream and preserves project and delivery history',async()=>{const f=fixture();await f.a.finalPreview('p',f.plan);let aborted=false;f.w.showSaveFilePicker=async()=>({name:'chosen.wav',async createWritable(){return{async write(){f.a.state.dirty=true},async close(){throw Error('must not close')},async abort(){aborted=true}}}});const r=await f.a.finalDownload('p','Master.wav',true);assert.equal(r.ok,false);assert.equal(aborted,true);assert.equal((await f.repo.get('p')).finalExportDeliveries,undefined)});
test('delivery ledger rejects malformed, unsafe and oversized entries but accepts old projects',()=>{const f=fixture(),entry={id:'d',createdAt:new Date().toISOString(),name:'Song.wav',size:10,completion:'file-written-verified'};assert.equal(f.a.validateProject(f.p).valid,true);for(const change of [{name:'../Song.wav'},{completion:'completed'},{size:-1},{size:512*1048576+1},{createdAt:'invalid'}]){const p={...f.p,finalExportDeliveries:[{...entry,...change}]};assert.equal(f.a.validateProject(p).valid,false)}assert.equal(f.a.validateProject({...f.p,finalExportDeliveries:[entry]}).valid,true)});
test('ZIP preflight includes central directory and rejects before reading binary',async()=>{
 const {a}=fixture();let reads=0;const blob={size:512*1048576-40,slice(){reads++;throw Error('must not read')}};
 await assert.rejects(a.finalZip([{name:'A.wav',blob}]),/512mib-limit/);assert.equal(reads,0);
});
test('ZIP CRC progress permits cancellation inside a file and a clean retry',async()=>{
 const {a}=fixture(),files=[{name:'A.wav',blob:new Blob([new Uint8Array(150000)])}];let cancelled=false;const progress=[];
 await assert.rejects(a.finalZip(files,()=>{if(cancelled)throw Error('cancelled')},p=>{progress.push(p.completedBytes);cancelled=true}),/cancelled/);
 assert.deepEqual(progress,[65536]);const done=[];const zip=await a.finalZip(files,()=>{},p=>done.push(p));assert.equal(done.at(-1).ratio,1);assert.equal(done.at(-1).completedBytes,150000);assert.equal(zip.size,150108);
});
test('explicit Master/Mix-only export keeps the same audio and preserves selection through save, backup and retry',async()=>{
 const f=fixture(),original=JSON.stringify(f.p.pcmMix),full=await f.a.finalPreview('p',f.plan);assert.equal(full.ok,true,full.error);
 const expected=await full.candidate.files[0].blob.arrayBuffer(),r=await f.a.finalPreview('p',{...f.plan,mixMasterOnly:true});assert.equal(r.ok,true,r.error);
 assert.deepEqual(plain(r.candidate.files.map(x=>x.name)),['Master.wav','Mix.wav','Manifest.json']);assert.deepEqual(await r.candidate.files[0].blob.arrayBuffer(),expected);
 assert.equal((await f.a.finalSave('p')).ok,true);const stored=await f.repo.get('p');assert.equal(stored.finalExportPlan.mixMasterOnly,true);assert.equal(JSON.stringify(stored.pcmMix),original);
 const g=fixture();g.a.setRepository(g.a.memoryRepository());assert.equal((await g.a.restoreBackup(f.a.backupObject(),{settings:false,projects:true})).ok,true);const copy=g.a.state.projects[0];assert.equal(copy.finalExportPlan.mixMasterOnly,true);assert.equal((await g.a.finalReplay(copy.projectId,copy.finalExportHistory[0].id)).ok,true);assert.deepEqual(plain(g.a.finalExport.candidate.files.map(x=>x.name)),['Master.wav','Mix.wav','Manifest.json']);
 assert.match(f.a.finalView(stored),/name="mixMasterOnly" type="checkbox" checked/);
});
test('invalid compact selection cannot silently change package contents or weaken clipping protection',async()=>{
 for(const value of ['true',1,null,{}]){const f=fixture();const r=await f.a.finalPreview('p',{...f.plan,mixMasterOnly:value});assert.equal(r.ok,false);assert.match(r.error,/final-output-selection/)}
 const f=fixture();for(const a of f.p.pcmMix.assets)a.original.channels[0]=a.original.channels[0].map(x=>x*100);await f.repo.put(f.p);const r=await f.a.finalPreview('p',{...f.plan,mixMasterOnly:true});assert.equal(r.ok,false);assert.match(r.error,/clipping/);
});

test('PCM preview never publishes an in-place edit during its final storage read even with a frozen clock',async()=>{const f=fixture();f.w.performance={now:()=>0};let reads=0;const get=f.repo.get.bind(f.repo);f.repo.get=async id=>{const result=await get(id);if(++reads===2)f.a.state.projects[0].pcmMix.assets[0].gains[0]=1;return result};const r=await f.a.finalPreview('p',f.plan);assert.equal(r.ok,false);assert.match(r.error,/stale/);assert.equal(f.a.finalExport.candidate,null);assert.equal((await get('p')).pcmMix.assets[0].gains[0],0)});

test('quiet multistem export uses measured headroom above 24 dB; Retry preserves the resulting WAV',async()=>{
 const f=fixture();for(const a of f.p.pcmMix.assets)a.original.channels[0]=a.original.channels[0].map(x=>x*.025);await f.repo.put(f.p);
 const r=await f.a.finalPreview('p',{...f.plan,mixMasterOnly:true});assert.equal(r.ok,true,r.error);const c=r.candidate;assert.ok(c.manifest.gainDb>24);assert.equal(c.manifest.targetReached,true);assert.equal(c.manifest.after.clippingSamples,0);assert.ok(Math.abs(c.manifest.after.lufs+18)<.1);
 const expected=await c.files[0].blob.arrayBuffer();assert.equal((await f.a.finalSave('p')).ok,true);const q=await f.repo.get('p');assert.equal((await f.a.finalReplay('p',q.finalExportHistory[0].id)).ok,true);assert.deepEqual(await f.a.finalExport.candidate.files[0].blob.arrayBuffer(),expected);
});

test('explicit master bus compression changes only Master and preserves original Mix/Stem and stored retry',async()=>{
 const f=fixture(),plainResult=await f.a.finalPreview('p',f.plan);assert.equal(plainResult.ok,true,plainResult.error);const originals=new Map(await Promise.all(plainResult.candidate.files.filter(x=>x.name.endsWith('.wav')&&x.name!=='Master.wav').map(async x=>[x.name,Buffer.from(await x.blob.arrayBuffer())])));
 const plan={...f.plan,masterCompressor:{thresholdDb:-50,ratio:4,attackMs:.1,releaseMs:100}},r=await f.a.finalPreview('p',plan);assert.equal(r.ok,true,r.error);assert.ok(r.candidate.manifest.masterInput.lufs<r.candidate.manifest.before.lufs);assert.equal(r.candidate.manifest.after.clippingSamples,0);assert.ok(r.candidate.manifest.after.truePeakDb<=-.998);
 for(const [name,bytes]of originals)assert.deepEqual(Buffer.from(await r.candidate.files.find(x=>x.name===name).blob.arrayBuffer()),bytes);
 const master=Buffer.from(await r.candidate.files[0].blob.arrayBuffer());assert.equal((await f.a.finalSave('p')).ok,true);const q=await f.repo.get('p');assert.deepEqual(plain(q.finalExportPlan.masterCompressor),plan.masterCompressor);assert.match(f.a.finalView(q),/name="masterDynamics" type="checkbox" checked/);
 assert.equal((await f.a.finalReplay('p',q.finalExportHistory[0].id)).ok,true);assert.deepEqual(Buffer.from(await f.a.finalExport.candidate.files[0].blob.arrayBuffer()),master);
 const dst=fixture();dst.a.setRepository(dst.a.memoryRepository());assert.equal((await dst.a.restoreBackup(f.a.backupObject(),{settings:false,projects:true})).ok,true);const copy=dst.a.state.projects[0];assert.deepEqual(plain(copy.finalExportPlan.masterCompressor),plan.masterCompressor);assert.equal((await dst.a.finalPreview(copy.projectId,copy.finalExportPlan)).ok,true);assert.deepEqual(Buffer.from(await dst.a.finalExport.candidate.files[0].blob.arrayBuffer()),master);
});
test('invalid master dynamics fail closed; explicit bypass remains compatible with old export plans',async()=>{
 for(const c of [null,{},'on',{thresholdDb:-20,ratio:21,attackMs:10,releaseMs:100}]){const f=fixture(),before=JSON.stringify(f.p),r=await f.a.finalPreview('p',{...f.plan,masterCompressor:c});assert.equal(r.ok,false);assert.equal(JSON.stringify(await f.repo.get('p')),before);assert.equal(f.a.finalExport.candidate,null)}
 const f=fixture(),old=f.a.finalPlan(f.p,f.plan),bypass=f.a.finalPlan(f.p,{...f.plan,masterCompressor:{thresholdDb:-20,ratio:1,attackMs:10,releaseMs:100}});assert.deepEqual(plain(bypass),plain(old));
});

test('shared raw and compressed bus meters equal independent continuous measurements',async()=>{
 const f=fixture(),compressor={thresholdDb:-40,ratio:4,attackMs:.1,releaseMs:100};
 const r=await f.a.finalPreview('p',{...f.plan,masterCompressor:compressor,mixMasterOnly:true});assert.equal(r.ok,true,r.error);
 const frames=30000,channels=[Array(frames).fill(0),Array(frames).fill(0)];
 for(const [i,asset]of f.p.pcmMix.assets.entries()){
  const pcm=f.a.pcmDecodeWav(f.a.pcmEncodeWav(f.a.pcmRenderAsset(asset))),start=Math.round(f.plan.routes[i].startSeconds*48000),gain=10**(f.plan.routes[i].gainDb/20);
  for(let at=0;at<pcm.channels[0].length;at++)for(let c=0;c<2;c++)channels[c][at+start]+=pcm.channels[0][at]*gain;
 }
 const chunks=[];for(let at=0;at<frames;at+=16384)chunks.push({sampleRate:48000,channels:channels.map(c=>c.slice(at,at+16384))});
 assert.deepEqual(plain(r.candidate.manifest.before),plain(await f.a.masterMeasure(chunks)));
 assert.deepEqual(plain(r.candidate.manifest.masterInput),plain(await f.a.masterMeasure(f.a.pcmProcessChunks(chunks,{sampleRate:48000,channelCount:2,compressor}))));
});
test('cancellation while metering both buses cannot publish partial audio or settings',async()=>{
 const f=fixture(),original=JSON.stringify(f.p);f.w.setTimeout=resolve=>{f.a.finalCancel();resolve()};
 const r=await f.a.finalPreview('p',{...f.plan,masterCompressor:{thresholdDb:-40,ratio:4,attackMs:.1,releaseMs:100}});
 assert.equal(r.ok,false);assert.match(r.error,/cancelled/);assert.equal(f.a.finalExport.candidate,null);assert.equal(JSON.stringify(await f.repo.get('p')),original);
});


test('handoff manifest records exact bytes, WAV specification and MIDI source correspondence',async()=>{
 const f=fixture();f.p.musicalSettings.key='Dm';f.p.midiData={ppq:960,tempo:90,timeSignature:{numerator:7,denominator:8},tempoMap:[{tick:0,bpm:90}],tracks:[{id:'track-a',name:'Piano',channel:1,notes:[]}]};await f.repo.put(f.p);
 const r=await f.a.finalPreview('p',f.plan);assert.equal(r.ok,true,r.error);const m=r.candidate.manifest;
 assert.equal(m.bitDepth,16);assert.equal(m.handoff.musicalSettings.key,'Dm');assert.equal(m.handoff.timeline.ppq,960);assert.equal(m.handoff.midi.file,null);assert.equal(m.handoff.stems[1].sourceStartFrame,6000);
 for(const file of r.candidate.files.filter(x=>x.name.endsWith('.wav'))){const row=m.files.find(x=>x.name===file.name),bytes=Buffer.from(await file.blob.arrayBuffer());let crc=0xffffffff;for(const x of bytes){crc^=x;for(let k=0;k<8;k++)crc=crc>>>1^((crc&1)?0xedb88320:0)}assert.equal(row.checksum.value,((crc^0xffffffff)>>>0).toString(16).padStart(8,'0'));assert.equal(row.audio.frames,m.frames);assert.equal(row.audio.startFrame,0);assert.equal(row.audio.sampleRate,48000);assert.equal(row.audio.bitDepth,16);assert.equal(row.audio.channels,2)}
 const manifest=JSON.parse(await r.candidate.files.at(-1).blob.text());assert.deepEqual(manifest,plain(m));
});
test('returned MIDI differences count duplicate notes and disclose PPQ mismatch without inferred track matching',()=>{
 const {a}=fixture(),n={pitch:60,startTick:0,durationTicks:480,velocity:90},before={ppq:480,tracks:[{channel:1,notes:[n,n]}]},after={ppq:960,tracks:[{channel:1,notes:[n,{...n,velocity:80}]}]};const d=a.logicMidiDifference(before,after);assert.equal(d.added,1);assert.equal(d.removed,1);assert.equal(d.timingComparable,false);assert.equal(JSON.stringify(before.tracks[0].notes[0]),JSON.stringify(n));
});
test('handoff maps rendered MIDI stems to stable track ids and validates generated WAV bytes',async()=>{
 const {a,p}=fixture();p.longWavAssets=[{id:'asset-a',midiRender:{trackIds:['piano-a','strings-b']}}];const h=a.finalHandoff(p,[{key:'wav:asset-a',name:'Duet',role:'instrument',start:120,frames:240}],480);assert.deepEqual(plain(h.stems[0].midiTrackIds),['piano-a','strings-b']);assert.equal(h.stems[0].file,'Instrument-1.wav');
 await assert.rejects(a.finalFileRecord({name:'Bad.wav',blob:new Blob([new Uint8Array(44)])}),/final-wav-integrity/);
});

test('Logic WAV return atomically forks audio with source correspondence; quota never changes original',async()=>{
 const f=fixture(),before=JSON.stringify(await f.repo.get('p')),bytes=f.a.pcmEncodeWav({sampleRate:48000,channels:[Array.from({length:480},(_,i)=>.01*Math.sin(i))]}),file={name:'Logic-Return.wav',size:bytes.byteLength,arrayBuffer:async()=>bytes};
 const r=await f.a.logicImportAudioReturn(file,'p');assert.equal(r.ok,true,r.error);assert.notEqual(r.project.projectId,'p');assert.equal(JSON.stringify(await f.repo.get('p')),before);assert.equal(r.project.integrations.logicPro.at(-1).kind,'audio-return');assert.equal(r.project.pcmMix.assets.at(-1).name,file.name);assert.equal(r.project.integrations.logicPro.at(-1).sourceRevision,f.p.revision);
 const g=fixture(),original=JSON.stringify(await g.repo.get('p'));g.repo.compareAndFork=async()=>{throw Error('quota')};assert.equal((await g.a.logicImportAudioReturn(file,'p')).ok,false);assert.equal((await g.repo.list()).length,1);assert.equal(JSON.stringify(await g.repo.get('p')),original);
});

// Native restore acceptance calls Export while the MIDI editor remains visible.
// Use the real route renderer on every progress paint, rather than a no-op host.
test('same-route production repaints retain Export generation, while navigation still cancels',async()=>{
 const f=fixture(),route=f.a.HOME_ROUTE;
 f.a.renderRoute(route);f.w.render=()=>f.a.renderRoute(route);
 const before=JSON.stringify(await f.repo.get('p')),r=await f.a.finalPreview('p',f.plan);
 assert.equal(r.ok,true,r.error);assert.equal(JSON.stringify(await f.repo.get('p')),before);
 const token=f.a.finalExport.generation;f.a.renderRoute(route);
 assert.equal(f.a.finalExport.generation,token);assert.equal(f.a.finalExport.candidate,r.candidate);
 f.a.renderRoute(route+'/projects');assert.ok(f.a.finalExport.generation>token);assert.equal(f.a.finalExport.candidate,null);
});
test('navigation or explicit cancellation during progress cannot publish an Export',async()=>{
 for(const cancel of ['navigate','cancel']){
  const f=fixture(),route=f.a.HOME_ROUTE;f.a.renderRoute(route);let paints=0;
  f.w.render=()=>{if(++paints===2){if(cancel==='navigate')f.a.renderRoute(route+'/projects');else f.a.finalCancel()}else f.a.renderRoute(route)};
  const before=JSON.stringify(await f.repo.get('p')),r=await f.a.finalPreview('p',f.plan);
  assert.equal(r.ok,false,cancel);assert.match(r.error,/cancelled-or-stale/);
  assert.equal(f.a.finalExport.candidate,null);assert.equal(JSON.stringify(await f.repo.get('p')),before);
 }
});

test('encoded loudness pass measurements belong to saved export and survive backup restoration',async()=>{
 const f=fixture(),result=await f.a.finalPreview('p',f.plan);assert.equal(result.ok,true,result.error);
 const m=result.candidate.manifest,last=m.measurements.at(-1);
 assert.equal(m.measurements.length,m.passes);assert.equal(last.lufs,m.after.lufs);assert.equal(last.truePeakDb,m.after.truePeakDb);assert.equal(last.gainDb,m.gainDb);
 assert.equal(last.targetDifferenceLu,m.plan.targetLufs-m.after.lufs);assert.equal(last.clippingSamples,0);
 assert.ok(['target-reached','true-peak-ceiling','gain-limit','correction-limit'].includes(m.loudnessReason));
 assert.equal((await f.a.finalSave('p')).ok,true);
 const saved=await f.repo.get('p'),d=fixture();d.a.setRepository(d.a.memoryRepository());
 assert.equal((await d.a.restoreBackup(f.a.backupObject(),{settings:false,projects:true})).ok,true);
 assert.deepEqual(plain(d.a.state.projects.find(p=>p.projectId==='p').finalExportHistory),plain(saved.finalExportHistory));
 assert.deepEqual(plain(saved.finalExportHistory.at(-1).measurements),plain(m.measurements));
});

test('Auto-Finish prepares real project PCM into aligned stereo stems without source writes',async()=>{
 const {a,p,repo,plan}=fixture();a.state.loaded=true;const baseline=JSON.stringify(await repo.get('p'));
 const routes=plan.routes.map((r,i)=>({...r,role:i?'vocal':'piano'}));
 const r=await a.autoFinishPrepare('p',routes);assert.equal(r.ok,true,r.error);assert.equal(r.frames,30000);assert.equal(r.channels,2);
 const stems=await Promise.all(r.stems.map(async s=>a.pcmDecodeWav(await s.file.arrayBuffer())));
 assert.equal(stems[0].channels[0].length,30000);assert.equal(stems[1].channels[0].slice(0,6000).every(x=>x===0),true);
 assert.ok(stems[1].channels[0].slice(6000).some(x=>x!==0));assert.deepEqual(stems[1].channels[0],stems[1].channels[1]);
 assert.equal(JSON.stringify(await repo.get('p')),baseline);assert.equal(JSON.stringify(p),baseline);
});
test('Auto-Finish rejects invalid source selection and stale read without publishing partial stems',async()=>{
 for(const patch of [{key:'pcm:missing'},{role:'instrument'},{startSeconds:-1},{startSeconds:NaN}]){
  const {a,repo,plan}=fixture();a.state.loaded=true;const baseline=JSON.stringify(await repo.get('p')),routes=plan.routes.map(r=>({...r,role:'piano'}));Object.assign(routes[1],patch);
  const r=await a.autoFinishPrepare('p',routes);assert.equal(r.ok,false);assert.equal(r.stems,undefined);assert.equal(JSON.stringify(await repo.get('p')),baseline);assert.equal(a.pcmEditor.busy,false);
 }
 const {a,repo,plan}=fixture();a.state.loaded=true;const get=repo.get;repo.get=async id=>{a.state.projects[0].revision++;return get(id)};
 assert.equal((await a.autoFinishPrepare('p',plan.routes.map(r=>({...r,role:'piano'})))).ok,false);
});
test('Auto-Finish MIDI material uses production streaming renderer and refuses incomplete conversion',async()=>{
 const {a,w,p,repo,plan}=fixture();a.state.loaded=true;p.midiData={ppq:480,tempo:120,tracks:[{id:'melody',notes:[{pitch:60,startTick:0,durationTicks:480,velocity:90}]}]};await repo.put(p);
 let selected;w.MusicStudioAudio={renderMidiStream:async(midi,entries,options)=>{selected=options.trackIds;return{frames:10,sampleRate:48000,channels:2,chunks:(async function*(){yield{sampleRate:48000,channels:[Array(10).fill(.1),Array(10).fill(.1)]}})()}}};
 const routes=[{key:'midi:melody',role:'piano',startSeconds:0},{...plan.routes[1],role:'vocal'}];
 const result=await a.autoFinishPrepare('p',routes);assert.equal(result.ok,true,result.error);assert.deepEqual(Array.from(selected),['melody']);assert.equal(result.frames,30000);
 w.MusicStudioAudio.renderMidiStream=async()=>({frames:11,sampleRate:48000,channels:2,chunks:(async function*(){yield{sampleRate:48000,channels:[[.1],[.1]]}})()});
 const failed=await a.autoFinishPrepare('p',routes);assert.equal(failed.ok,false);assert.match(failed.error,/incomplete/);assert.equal(failed.stems,undefined);
});

test('export-only delivery and repeated recipe save publish session-linked production edits atomically',async()=>{
 const f=fixture();downloadHost(f.w);
 assert.equal((await f.a.productionSessionSave('p','start','Export session')).ok,true);
 assert.equal((await f.a.finalPreview('p',f.plan)).ok,true);
 assert.equal((await f.a.finalDownload('p')).ok,true);
 let p=await f.repo.get('p');
 const sessionId=p.songVersions.sessions[0].id;
 assert.equal(p.songVersions.edits.length,1);
 assert.equal(p.songVersions.edits[0].source,'final-export');
 assert.equal(p.songVersions.edits[0].sessionId,sessionId);
 assert.deepEqual(plain(p.songVersions.edits[0].groups),['audio']);
 assert.equal((await f.a.finalSave('p')).ok,true);
 assert.equal((await f.a.finalSave('p')).ok,true);
 p=await f.repo.get('p');
 assert.equal(p.songVersions.edits.length,3,'same recipe with a new prepared history still records publication');
 const baseline=JSON.stringify(p),put=f.repo.compareAndPut;
 f.repo.compareAndPut=async()=>{throw Error('quota')};
 const result=await f.a.finalDownload('p');
 assert.equal(result.historySaved,false);
 assert.equal(JSON.stringify(await f.repo.get('p')),baseline,'failed receipt save must not publish an edit');
 f.repo.compareAndPut=put;
 const d=fixture();d.a.setRepository(d.a.memoryRepository());
 assert.equal((await d.a.restoreBackup(f.a.backupObject(),{settings:false,projects:true})).ok,true);
 assert.deepEqual(plain(d.a.state.projects[0].songVersions.edits),plain(p.songVersions.edits));
});

test('prepared export reconciles a lost commit reply without publishing a duplicate history event',async()=>{
 const f=fixture();
 assert.equal((await f.a.productionSessionSave('p','start','Export session')).ok,true);
 assert.equal((await f.a.finalPreview('p',f.plan)).ok,true);
 const write=f.repo.compareAndPut.bind(f.repo);
 f.repo.compareAndPut=async(...args)=>{
  await write(...args);
  const [saved]=args;
  await f.repo.put({...saved,revision:saved.revision+1,productionNotes:'Concurrent edit'});
  throw Error('Lost commit reply');
 };
 const result=await f.a.finalSave('p');
 assert.equal(result.ok,true);
 assert.equal(result.refreshPending,true);
 assert.equal(result.project.productionNotes,'Concurrent edit');
 assert.equal(f.a.state.projects[0].finalExportHistory,undefined);
 assert.equal((await f.a.finalSave('p')).ok,false);
 const saved=await f.repo.get('p');
 assert.equal(saved.finalExportHistory.length,1);
 assert.equal(saved.songVersions.edits.length,1);
 assert.equal(saved.songVersions.edits[0].sessionId,saved.songVersions.sessions[0].id);
});

test('published delivery survives a lost commit reply and preserves the competing revision',async()=>{
 const f=fixture();downloadHost(f.w);
 assert.equal((await f.a.productionSessionSave('p','start','Delivery session')).ok,true);
 assert.equal((await f.a.finalPreview('p',f.plan)).ok,true);
 const write=f.repo.compareAndPut.bind(f.repo);
 f.repo.compareAndPut=async(...args)=>{
  await write(...args);
  const [saved]=args;
  await f.repo.put({...saved,revision:saved.revision+1,productionNotes:'Concurrent delivery edit'});
  throw Error('Lost delivery reply');
 };
 const result=await f.a.finalDownload('p');
 assert.equal(result.historySaved,true);
 assert.equal(result.refreshPending,true);
 assert.equal(f.a.state.projects[0].finalExportDeliveries,undefined);
 assert.equal((await f.a.finalDownload('p')).ok,false);
 const saved=await f.repo.get('p');
 assert.equal(saved.productionNotes,'Concurrent delivery edit');
 assert.equal(saved.finalExportDeliveries.length,1);
 assert.equal(saved.songVersions.edits.length,1);
 assert.equal(saved.songVersions.edits[0].sessionId,saved.songVersions.sessions[0].id);
});

for(const rate of [8000,24000,32000,44100])test(rate+' Hz input retains duration and continuous samples in a 48 kHz export',async()=>{
  const {a,p,repo,plan}=fixture(),asset=p.pcmMix.assets[0];
  const input=Array.from({length:rate},(_,i)=>Math.round(Math.sin(i*.071)*1800));
  asset.original={sampleRate:rate,channels:[input.map(sample=>sample/32768)]};
  await repo.put(p);
  plan.routes=plan.routes.slice(0,1);
  const r=await a.finalPreview('p',plan);
  assert.equal(r.ok,true,r.error);
  const mix=r.candidate.files.find(file=>file.name==='Mix.wav');
  const decoded=a.pcmDecodeWav(await mix.blob.arrayBuffer());
  assert.equal(decoded.sampleRate,48000);
  assert.equal(decoded.channels[0].length,48000);
  const boundary=Math.ceil(16384*48000/rate);
  for(const frame of [0,1,boundary-1,boundary,boundary+1,47998,47999].filter(frame=>frame<48000)){
    const position=frame*rate/48000,left=Math.floor(position);
    const expected=Math.round(input[left]+(input[Math.min(left+1,input.length-1)]-input[left])*(position-left));
    assert.ok(Math.abs(decoded.channels[0][frame]*32768-expected)<=1,'frame '+frame);
  }
  assert.equal((await repo.get('p')).pcmMix.assets[0].original.sampleRate,rate);
});

test('automatic Mix reuses its receipt after a daily record and publishes changed audio separately', async () => {
 const {a,repo,plan}=fixture();
 const autoMix={...plan,autoMix:true};
 assert.equal((await a.productionSessionSave('p','start','Mix review')).ok,true);
 assert.equal((await a.finalPreview('p',autoMix)).ok,true);
 assert.equal((await a.finalSave('p')).ok,true);
 assert.equal((await a.productionDaySave('p','2026-12-05','Listening notes')).ok,true);
 const afterNotes=await repo.get('p');
 assert.equal((await a.finalPreview('p',autoMix)).ok,true);
 assert.equal((await a.finalSave('p')).alreadySaved,true);
 assert.deepEqual(await repo.get('p'),afterNotes);

 const quieter=await repo.get('p');
 quieter.pcmMix.assets[0].original.channels[0]=quieter.pcmMix.assets[0].original.channels[0].map(value=>value/2);
 quieter.revision++;
 await repo.put(quieter);
 await a.refresh();
 assert.equal((await a.finalPreview('p',autoMix)).ok,true);
 const saved=await a.finalSave('p');
 assert.equal(saved.ok,true,saved.error);
 assert.equal(saved.project.finalExportHistory.length,2);
 assert.notEqual(saved.project.finalExportHistory[0].id,saved.project.finalExportHistory[1].id);
});
