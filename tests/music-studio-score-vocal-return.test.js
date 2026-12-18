const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
// Transactional IDB model: binary structured cloning, commit, abort and reopen.
// Physical browser persistence is a separate acceptance test.
function idb(){const stores=new Map();let fault=false;const db={close(){},objectStoreNames:{contains:n=>stores.has(n)},createObjectStore(n){stores.set(n,new Map());return{createIndex(){}}},transaction(names,mode){names=Array.isArray(names)?names:[names];const staged=new Map(names.map(n=>[n,new Map(stores.get(n))]));let pending=0,aborted=false,timer;const tx={abort(){if(aborted)return;aborted=true;clearImmediate(timer);setImmediate(()=>tx.onabort?.())},objectStore(n){const map=staged.get(n);function req(op){pending++;const r={};setImmediate(()=>{if(aborted)return;try{r.result=op();r.onsuccess?.()}catch(e){r.error=e;r.onerror?.();tx.abort()}pending--;if(!pending&&!aborted){timer=setImmediate(()=>{if(aborted)return;if(mode==='readwrite')for(const[n,m]of staged)stores.set(n,m);tx.oncomplete?.()})}});return r}return{delete:k=>req(()=>{if(fault)throw Error('QuotaExceededError');return map.delete(k)}),get:k=>req(()=>structuredClone(map.get(k))),getAll:()=>req(()=>structuredClone([...map.values()])),getKey:k=>req(()=>map.has(k)?k:undefined),put:v=>req(()=>{if(fault)throw Error('QuotaExceededError');map.set(v.projectId||v.id||v.backupId,structuredClone(v))}),add:v=>req(()=>{if(fault)throw Error('QuotaExceededError');const key=v.projectId||v.id||v.backupId;if(map.has(key))throw Error('ConstraintError');map.set(key,structuredClone(v))})}}};return tx}};return{stores,fail(){fault=true},open(){const r={};setImmediate(()=>{r.result=db;r.onupgradeneeded?.();r.onsuccess?.()});return r}}}
function fixture(indexedDB=idb()){let seq=0;const w={console,setTimeout,clearTimeout,Date,Math,JSON,Intl,Blob,ArrayBuffer,DataView,Float32Array,Uint8Array,crypto:{subtle:webcrypto.subtle,randomUUID:()=>webcrypto.randomUUID()},indexedDB,location:{hash:'#music-studio'}};w.window=w;vm.runInNewContext(fs.readFileSync('music-studio-meter-map.js','utf8'),w);vm.runInNewContext(fs.readFileSync('music-studio.js','utf8'),w);const a=w.MusicStudio;return{a,indexedDB,w}}
function wav(frames=2100000){const b=new ArrayBuffer(44+frames*2),v=new DataView(b),tag=(p,s)=>[...s].forEach((c,i)=>v.setUint8(p+i,c.charCodeAt()));tag(0,'RIFF');v.setUint32(4,b.byteLength-8,true);tag(8,'WAVE');tag(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,'data');v.setUint32(40,frames*2,true);const file=new Blob([b],{type:'audio/wav'});file.name='long.wav';return file}
async function setup(){const f=fixture(),a=f.a,repo=a.indexedDbRepository(),p=a.makeProject({projectId:'long-project',projectName:'Long',midiData:{unchanged:true},legacy:{keep:true}});a.setRepository(repo);await repo.put(p);a.state.projects=[p];a.pcmOpen(p.projectId);return{...f,repo,p}}


async function scoreSetup(){const f=await setup(),a=f.a;let p=f.p;p.midiData={ppq:480,tempo:120,tracks:[{id:'lead',part:'melody',notes:[{id:'n1',pitch:60,startTick:480,durationTicks:480}]}]};p=a.adoptLyricsAssignment(p,a.lyricsAssignmentPreview(p,{trackId:'lead',fromNote:1,toNote:1,text:'あ',reading:'あ'}));await f.repo.put(p);a.state.projects=[p];return{...f,p,recordId:p.syllableAssignments.at(-1).id}}
test('WAV preflight reports measured duration and silence without writing audio or project',async()=>{
 const f=await scoreSetup(),before=JSON.stringify(await f.repo.get(f.p.projectId)),r=await f.a.inspectScoreVocal(wav(800),f.p,f.recordId,'first-note');
 assert.equal(r.frames,800);assert.equal(r.sampleRate,8000);assert.equal(r.channels,1);assert.equal(r.durationSeconds,.1);assert.equal(r.silent,true);assert.equal(r.clipped,0);assert.ok(r.shortfallSeconds>0);assert.equal(JSON.stringify(await f.repo.get(f.p.projectId)),before);
});
test('silent synthesis output leaves the saved score and vocal workspace untouched',async()=>{
 const f=await scoreSetup(),id=f.p.projectId,before=JSON.stringify(await f.repo.get(id));
 const result=await f.a.importScoreVocal(wav(800),id,f.recordId,'score-zero',{localSinsy:true});
 assert.equal(result.error,'local-vocal-silent-output');
 assert.equal(JSON.stringify(await f.repo.get(id)),before);
 assert.equal(JSON.stringify(f.a.state.projects[0]),before);
});
test('import atomically saves trim gain and delay, undo restores full source and archive retains both',async()=>{
 const f=await scoreSetup(),a=f.a,id=f.p.projectId,file=wav(8000),r=await a.importScoreVocal(file,id,f.recordId,'first-note',{trimStartSeconds:.1,trimEndSeconds:.9,gainDb:-6,latencyMs:25});assert.equal(r.ok,true,r.error);
 const asset=r.project.longWavAssets[0],h=a.vocalHistory(asset);assert.equal(h.cursor,1);assert.equal(h.edits[1].first,800);assert.equal(h.edits[1].end,7200);assert.equal(h.edits[1].gainDb,-6);assert.equal(h.edits[1].latencyMs,25);assert.equal((await a.vocalRender(id,r.assetId)).frames,6400);
 assert.equal(Buffer.compare(Buffer.from(await file.arrayBuffer()),Buffer.from(await(await a.pcmLoadLongWav(id,r.assetId)).arrayBuffer())),0);
 const restore=await a.restoreLongWavArchive(await a.createLongWavArchive(),{settings:false});assert.equal(restore.ok,true,restore.error);const copy=restore.projects[0];assert.equal(JSON.stringify(a.vocalHistory(copy.longWavAssets[0])),JSON.stringify(h));
 assert.equal((await a.vocalEdit(id,r.assetId,null,-1)).ok,true);assert.equal((await a.vocalRender(id,r.assetId)).frames,8000);assert.equal((await a.vocalEdit(id,r.assetId,null,1)).ok,true);assert.equal((await a.vocalRender(id,r.assetId)).frames,6400);
});
test('invalid initial edits reject atomically and default import keeps a single original history entry',async()=>{
 const f=await scoreSetup(),a=f.a,id=f.p.projectId;
 for(const options of [{trimStartSeconds:-1},{trimEndSeconds:.2},{trimStartSeconds:NaN},{trimStartSeconds:'0'},{gainDb:13},{latencyMs:2001}]){assert.equal((await a.importScoreVocal(wav(800),id,f.recordId,'score-zero',options)).ok,false);assert.equal((await f.repo.get(id)).longWavAssets,undefined);}
 const r=await a.importScoreVocal(wav(800),id,f.recordId,'score-zero');assert.equal(r.ok,true,r.error);assert.equal(r.project.longWavAssets[0].vocalTake.edits.length,1);
});
test('edited score vocal publishes real mix audio with matching placement and keeps source intact',async()=>{
 const f=await scoreSetup(),a=f.a,id=f.p.projectId,r=await a.importScoreVocal(wav(8000),id,f.recordId,'first-note',{trimStartSeconds:.1,trimEndSeconds:.9,gainDb:-3,latencyMs:20});assert.equal(r.ok,true,r.error);
 const before=await a.vocalRender(id,r.assetId),mix=await a.vocalPublishForMix(id,r.assetId);assert.equal(mix.ok,true,mix.error);const asset=mix.project.longWavAssets.find(x=>x.id===mix.assetId);assert.equal(asset.frames,before.frames);assert.equal(asset.vocalRender.startSeconds,before.startSeconds);assert.equal(mix.project.longWavAssets.find(x=>x.id===r.assetId).frames,8000);
 assert.equal(Buffer.compare(Buffer.from(await before.blob.arrayBuffer()),Buffer.from(await(await a.pcmLoadLongWav(id,mix.assetId)).arrayBuffer())),0);
});
test('preflight refuses stale input and cannot save or mutate projects',async()=>{
 const f=await scoreSetup(),a=f.a,id=f.p.projectId,output={},file=wav(800),form={isConnected:true,elements:{audio:{files:[file]},origin:{value:'first-note'},trimStart:{value:'0'},trimEnd:{value:''},gain:{value:'0'},latency:{value:'0'}},querySelector(){return output}},button={form};
 const pending=a.inspectScoreVocalForm(button,id,f.recordId);form.elements.origin.value='score-zero';const r=await pending;assert.equal(r.ok,false);assert.equal(r.error,'score-vocal-preview-stale');assert.equal(button.disabled,false);assert.equal((await f.repo.get(id)).longWavAssets,undefined);
});
test('score audio imports actual PCM, selects take, retains score, edits and full archive reopens identically',async()=>{const f=await scoreSetup(),a=f.a,id=f.p.projectId,file=wav(800);const r=await a.importScoreVocal(file,id,f.recordId,'first-note');assert.equal(r.ok,true,r.error);const asset=r.project.longWavAssets[0];assert.equal(asset.vocalTake.edits[0].startTick,480);assert.equal(asset.vocalTake.scoreSource.origin,'first-note');assert.equal(r.project.vocalWorkspace.selectedAssetId,r.assetId);assert.equal(Buffer.compare(Buffer.from(await file.arrayBuffer()),Buffer.from(await(await a.pcmLoadLongWav(id,r.assetId)).arrayBuffer())),0);assert.equal((await a.vocalEdit(id,r.assetId,{first:80,end:720,gainDb:-6,startTick:960,latencyMs:10})).ok,true);const rendered=await a.vocalRender(id,r.assetId);const fresh=fixture(f.indexedDB);fresh.a.setRepository(fresh.a.indexedDbRepository());await fresh.a.refresh();assert.equal((await fresh.a.vocalRender(id,r.assetId)).blob.size,rendered.blob.size);const archive=await fresh.a.createLongWavArchive(),result=await fresh.a.restoreLongWavArchive(archive,{settings:false});assert.equal(result.ok,true,result.error);const copy=result.projects[0],copyId=copy.vocalWorkspace.selectedAssetId;assert.equal(copy.longWavAssets[0].vocalTake.scoreSource.scoreXML,asset.vocalTake.scoreSource.scoreXML);assert.equal(Buffer.compare(Buffer.from(await rendered.blob.arrayBuffer()),Buffer.from(await(await fresh.a.vocalRender(copy.projectId,copyId)).blob.arrayBuffer())),0)});
test('origin is explicit; score-zero preserves leading silence and malformed or oversized audio never writes',async()=>{const f=await scoreSetup(),a=f.a,id=f.p.projectId;for(const [file,origin] of [[wav(800),''],[new Blob(['invalid']),'score-zero'],[wav(800),'unknown'],[Object.assign(wav(8000*121),{name:''}),'score-zero']]){const r=await a.importScoreVocal(file,id,f.recordId,origin);assert.equal(r.ok,false);assert.equal((await f.repo.get(id)).longWavAssets,undefined)}const r=await a.importScoreVocal(wav(800),id,f.recordId,'score-zero');assert.equal(r.ok,true,r.error);assert.equal(r.project.longWavAssets[0].vocalTake.edits[0].startTick,0)});
test('stale score and dirty/recording projects reject audio; quota abort preserves metadata and binary',async()=>{const f=await scoreSetup(),a=f.a,id=f.p.projectId;a.state.dirty=true;assert.equal((await a.importScoreVocal(wav(800),id,f.recordId,'score-zero')).ok,false);a.state.dirty=false;a.state.midiInput.recording=true;assert.equal((await a.importScoreVocal(wav(800),id,f.recordId,'score-zero')).ok,false);a.state.midiInput.recording=false;a.state.projects[0].midiData.tracks[0].notes[0].pitch++;assert.equal((await a.importScoreVocal(wav(800),id,f.recordId,'score-zero')).ok,false);a.state.projects[0].midiData.tracks[0].notes[0].pitch--;f.indexedDB.fail();assert.equal((await a.importScoreVocal(wav(800),id,f.recordId,'score-zero')).ok,false);assert.equal((await f.repo.get(id)).longWavAssets,undefined);assert.equal(f.indexedDB.stores.get('longWavBinaries').size,0)});
test('storage revision race and repository switch cannot publish an imported vocal',async()=>{for(const mode of ['revision','repository']){const f=await scoreSetup(),a=f.a,id=f.p.projectId,get=f.repo.get.bind(f.repo);f.repo.get=async key=>{const p=await get(key);if(mode==='revision'){p.revision++;await f.repo.put(p)}else a.setRepository(a.memoryRepository());return p};const r=await a.importScoreVocal(wav(800),id,f.recordId,'score-zero');assert.equal(r.ok,false);assert.equal((await get(id)).longWavAssets,undefined);assert.equal(f.indexedDB.stores.get('longWavBinaries').size,0)}});
test('malformed saved score provenance is rejected on project validation',async()=>{const f=await scoreSetup(),r=await f.a.importScoreVocal(wav(800),f.p.projectId,f.recordId,'score-zero');assert.equal(r.ok,true);for(const source of [null,{format:'other'}, {...r.project.longWavAssets[0].vocalTake.scoreSource,origin:'guess'}]){const p=JSON.parse(JSON.stringify(r.project));p.longWavAssets[0].vocalTake.scoreSource=source;assert.equal(f.a.validateProject(p).valid,false)}});
test('score download repaint keeps local file node, origin and disclosure scoped to exact score',async()=>{
  const f=await scoreSetup(),a=f.a;let rendered=false,replaced;
  const audio={disabled:false,files:[{name:'chosen.wav'}]},origin={value:'first-note'};
  const nextAudio={disabled:true,replaceWith(node){replaced=node}},nextOrigin={value:''};
  const key=JSON.stringify([f.p.projectId,f.recordId]);
  const old={dataset:{scoreReturnKey:key},open:true,querySelector:s=>s==='[name=audio]'?audio:origin};
  const next={dataset:{scoreReturnKey:key},open:false,querySelector:s=>s==='[name=audio]'?nextAudio:nextOrigin};
  const foreign={dataset:{scoreReturnKey:JSON.stringify(['other',f.recordId])},open:false,querySelector(){throw Error('foreign score accessed')}};
  f.w.document={body:{dataset:{}},querySelector(){return null},querySelectorAll(){return rendered?[next,foreign]:[old]}};
  f.w.render=()=>{rendered=true};
  assert.equal(a.exportLyricsScore(f.p.projectId,f.recordId).ok,true);
  assert.equal(next.open,true);assert.equal(foreign.open,false);assert.equal(replaced,audio);assert.equal(audio.disabled,true);assert.equal(nextOrigin.value,'first-note');assert.equal(audio.files[0].name,'chosen.wav');
});
test('exported tempo, vocal timeline and returned WAV share project BPM despite stale MIDI metadata',async()=>{
  const f=await scoreSetup(),a=f.a,p=f.p;p.musicalSettings.bpm=72;p.midiData.tempo=120;p.midiData.tempoMap=[{tick:0,bpm:120},{tick:720,bpm:90}];await f.repo.put(p);
  const xml=a.lyricsScoreXML(p,f.recordId).text;assert.match(xml,/<sound tempo="72"/);assert.doesNotMatch(xml,/<sound tempo="120"/);
  const timing=a.scoreVocalTiming(p,f.recordId,'first-note');assert.equal(timing.startTick,480);assert.ok(Math.abs(timing.startSeconds-60/72)<1e-12);assert.ok(Math.abs(timing.minimumDurationSeconds-(.5*60/72+.5*60/90))<1e-12);
  const r=await a.importScoreVocal(wav(800),p.projectId,f.recordId,'first-note');assert.equal(r.ok,true,r.error);assert.equal((await a.vocalRender(p.projectId,r.assetId)).startSeconds,timing.startSeconds);
});
test('score lists only linked takes, distinguishes changed scores and selects exact take durably',async()=>{
 const f=await scoreSetup(),a=f.a,id=f.p.projectId;
 const one=await a.importScoreVocal(wav(800),id,f.recordId,'first-note'),two=await a.importScoreVocal(wav(800),id,f.recordId,'score-zero');assert.equal(two.ok,true);
 let p=a.state.projects[0],r=p.syllableAssignments[0],html=a.scoreVocalLinkedView(p,r);assert.match(html,/Current score/);assert.match(html,/取り込みWAV · 生成元は未確認/);assert.match(html,/同期試聴/);assert.equal(a.scoreVocalLinkedView(p,{...r,id:'unrelated'}).includes('同期試聴'),false);
 assert.equal((await a.openScoreVocalTake(id,one.assetId)).ok,true);assert.equal((await f.repo.get(id)).vocalWorkspace.selectedAssetId,one.assetId);
 p=a.state.projects[0];p.musicalSettings.bpm=80;html=a.scoreVocalLinkedView(p,r);assert.match(html,/Previous score/);assert.doesNotMatch(html,/Current score/);
 const before=JSON.stringify(p);assert.equal((await a.openScoreVocalTake(id,'missing')).ok,false);assert.equal(JSON.stringify(a.state.projects[0]),before);
});

test('trimmed score import anchors selected PCM to score origin, preserves legacy timing and lyric ranges',async()=>{
 const f=await scoreSetup(),a=f.a,id=f.p.projectId,r=await a.importScoreVocal(wav(8000),id,f.recordId,'first-note',{trimStartSeconds:.1,trimEndSeconds:.9,latencyMs:25});assert.equal(r.ok,true,r.error);
 const asset=r.project.longWavAssets[0],rendered=await a.vocalRender(id,r.assetId);assert.equal(asset.vocalTake.scoreSource.trimOriginFrame,800);assert.equal(rendered.startSeconds,.475);
 assert.equal(a.vocalTimeline(r.project,asset,'lead')[0].first,1000);
 const legacy=structuredClone(r.project);delete legacy.longWavAssets[0].vocalTake.scoreSource.trimOriginFrame;a.state.projects=[legacy];assert.equal((await a.vocalRender(id,r.assetId)).startSeconds,.575);
});
test('timeline WAV includes exact leading silence and edited sample bytes, without storage changes',async()=>{
 const f=await scoreSetup(),a=f.a,id=f.p.projectId,file=wav(8000),bytes=new Uint8Array(await file.arrayBuffer());for(let i=44;i<bytes.length;i+=2){bytes[i]=0;bytes[i+1]=32}const signal=new Blob([bytes]);signal.name='signal.wav';
 const r=await a.importScoreVocal(signal,id,f.recordId,'first-note',{trimStartSeconds:.1,trimEndSeconds:.9,gainDb:-6,latencyMs:25});assert.equal(r.ok,true,r.error);
 const before=JSON.stringify(await f.repo.get(id)),raw=await a.vocalRender(id,r.assetId),out=await a.vocalTimelineRender(id,r.assetId),actual=new Uint8Array(await out.blob.arrayBuffer()),payload=new Uint8Array(await raw.blob.arrayBuffer());
 assert.equal(out.leadingFrames,3800);assert.equal(out.frames,10200);assert.equal(out.startSeconds,0);assert.equal(out.sourceStartSeconds,.475);assert.equal(new DataView(actual.buffer).getUint32(40,true),20400);assert.ok(actual.slice(44,44+7600).every(x=>x===0));assert.deepEqual(actual.slice(44+7600),payload.slice(44));assert.equal(JSON.stringify(await f.repo.get(id)),before);assert.match(a.scoreVocalLinkedView(r.project,r.project.syllableAssignments.at(-1)),/Timeline WAV/);
 const restored=await a.restoreLongWavArchive(await a.createLongWavArchive(),{settings:false});assert.equal(restored.ok,true,restored.error);const copy=restored.projects[0],again=await a.vocalTimelineRender(copy.projectId,copy.vocalWorkspace.selectedAssetId);assert.equal(Buffer.compare(Buffer.from(await out.blob.arrayBuffer()),Buffer.from(await again.blob.arrayBuffer())),0);
});
test('score-zero and undo redo retain selected-origin timing, oversized timeline fails without allocation or writes',async()=>{
 const f=await scoreSetup(),a=f.a,id=f.p.projectId,r=await a.importScoreVocal(wav(8000),id,f.recordId,'score-zero',{trimStartSeconds:.1,trimEndSeconds:.9});assert.equal(r.ok,true,r.error);assert.equal((await a.vocalTimelineRender(id,r.assetId)).leadingFrames,0);
 assert.equal((await a.vocalEdit(id,r.assetId,null,-1)).ok,true);assert.equal((await a.vocalRender(id,r.assetId)).frames,8000);assert.equal((await a.vocalEdit(id,r.assetId,null,1)).ok,true);assert.equal((await a.vocalRender(id,r.assetId)).frames,6400);
 assert.equal((await a.vocalEdit(id,r.assetId,{first:800,end:7200,startTick:100000000,gainDb:0,latencyMs:0})).ok,true);const before=JSON.stringify(await f.repo.get(id));await assert.rejects(a.vocalTimelineRender(id,r.assetId),/vocal-timeline-size-limit/);assert.equal(JSON.stringify(await f.repo.get(id)),before);
 a.state.dirty=true;await assert.rejects(a.vocalTimelineRender(id,r.assetId),/vocal-timeline-busy/);
});
test('invalid saved trim origin fails project validation',async()=>{
 const f=await scoreSetup(),r=await f.a.importScoreVocal(wav(800),f.p.projectId,f.recordId,'first-note');assert.equal(r.ok,true,r.error);
 for(const value of [-1,.5,800,NaN,'0']){const p=structuredClone(r.project);p.longWavAssets[0].vocalTake.scoreSource.trimOriginFrame=value;assert.equal(f.a.validateProject(p).valid,false)}
});

async function replacementSetup(){
 const f=await scoreSetup(),a=f.a,p=f.p,id=p.projectId;p.midiData.tracks[0].notes[0].startTick=1920;p.syllableAssignments=[];const bound=a.adoptLyricsAssignment(p,a.lyricsAssignmentPreview(p,{trackId:'lead',fromNote:1,toNote:1,text:'あ',reading:'あ'}));await f.repo.put(bound);a.state.projects=[bound];f.recordId=bound.syllableAssignments.at(-1).id;
 const signal=async value=>{const bytes=new Uint8Array(await wav(48000).arrayBuffer()),v=new DataView(bytes.buffer);for(let i=44;i<bytes.length;i+=2)v.setInt16(i,value,true);const file=new Blob([bytes]);file.name='take.wav';return file};
 const baseFile=await signal(8192),base=await a.importScoreVocal(baseFile,id,f.recordId,'score-zero');assert.equal(base.ok,true,base.error);
 const candidate=await a.importScoreVocal(await signal(-4096),id,f.recordId,'score-zero',{generationRange:{startMeasure:2,endMeasure:2},localSinsy:true});assert.equal(candidate.ok,true,candidate.error);return{...f,base,candidate,baseFile};
}
test('range adoption changes only selected PCM bytes, keeps duration and originals, supports fade gain Undo Redo reopen and archive',async()=>{
 const f=await replacementSetup(),a=f.a,id=f.p.projectId,before=JSON.stringify(a.state.projects[0]),preview=await a.vocalReplacementRender(id,f.base.assetId,f.candidate.assetId,{fadeMs:10,gainDb:6});assert.equal(JSON.stringify(a.state.projects[0]),before);assert.equal(preview.first,16000);assert.equal(preview.last,32000);assert.equal(preview.frames,48000);
 const dry=Buffer.from(await f.baseFile.arrayBuffer()),rendered=Buffer.from(await preview.blob.arrayBuffer());assert.deepEqual(rendered.subarray(0,32044),dry.subarray(0,32044));assert.deepEqual(rendered.subarray(64044),dry.subarray(64044));assert.equal(rendered.readInt16LE(32044),8192);assert.ok(rendered.readInt16LE(40044)<0);assert.equal(rendered.readInt16LE(64042),8192);
 const adopted=await a.vocalReplacementApply(id,f.base.assetId,f.candidate.assetId,{fadeMs:10,gainDb:6});assert.equal(adopted.ok,true,adopted.error);assert.equal(adopted.project.longWavAssets.length,3);assert.deepEqual(Buffer.from(await(await a.pcmLoadLongWav(id,f.base.assetId)).arrayBuffer()),dry);
 assert.equal((await a.vocalReplacementUndo(id,-1)).ok,true);assert.equal(a.state.projects[0].vocalWorkspace.selectedAssetId,f.base.assetId);assert.equal((await a.vocalReplacementUndo(id,1)).ok,true);assert.equal(a.state.projects[0].vocalWorkspace.selectedAssetId,adopted.assetId);
 const fresh=fixture(f.indexedDB);fresh.a.setRepository(fresh.a.indexedDbRepository());await fresh.a.refresh();assert.equal(fresh.a.state.projects[0].vocalReplacement.cursor,1);const archive=await fresh.a.createLongWavArchive(),restored=await fresh.a.restoreLongWavArchive(archive,{settings:false});assert.equal(restored.ok,true,restored.error);const copy=restored.projects[0],take=copy.longWavAssets.find(x=>x.replacementSource);assert.deepEqual(Buffer.from(await(await fresh.a.pcmLoadLongWav(copy.projectId,take.id)).arrayBuffer()),rendered);
 const mix=await fresh.a.vocalPublishForMix(copy.projectId,take.id);assert.equal(mix.ok,true,mix.error);
});
test('range replacement rejects stale score, invalid gains, short base, capacity and storage failure without mutation',async()=>{
 const f=await replacementSetup(),a=f.a,id=f.p.projectId,baseline=JSON.stringify(await f.repo.get(id));for(const options of [{fadeMs:-1},{gainDb:NaN},{gainDb:13}])assert.equal((await a.vocalReplacementApply(id,f.base.assetId,f.candidate.assetId,options)).ok,false);
 assert.equal(JSON.stringify(await f.repo.get(id)),baseline);a.state.projects[0].midiData.tracks[0].notes[0].pitch++;assert.equal((await a.vocalReplacementApply(id,f.base.assetId,f.candidate.assetId)).ok,false);a.state.projects[0].midiData.tracks[0].notes[0].pitch--;f.indexedDB.fail();assert.equal((await a.vocalReplacementApply(id,f.base.assetId,f.candidate.assetId)).ok,false);assert.equal(JSON.stringify(await f.repo.get(id)),baseline);assert.equal(f.indexedDB.stores.get('longWavBinaries').size,2);
});
test('replacement trimmed range and corrupt frame metadata reject without writes',async()=>{const f=await replacementSetup(),a=f.a,id=f.p.projectId,p=a.state.projects[0],base=p.longWavAssets.find(x=>x.id===f.base.assetId),setting=base.vocalTake.edits[base.vocalTake.cursor];setting.end=24000;await assert.rejects(a.vocalReplacementRender(id,base.id,f.candidate.assetId),/range-outside-audio/);setting.end=base.frames;base.frames=12000001;setting.end=base.frames;await assert.rejects(a.vocalReplacementRender(id,base.id,f.candidate.assetId),/format/);assert.equal((await f.repo.get(id)).longWavAssets.length,2)});
test('replacement comparison uses the adopted trim gain and pitch processing, not unedited source audio',async()=>{const f=await replacementSetup(),a=f.a,id=f.p.projectId,base=a.state.projects[0].longWavAssets.find(x=>x.id===f.base.assetId),s=a.vocalHistory(base).edits[base.vocalTake.cursor];assert.equal((await a.vocalEdit(id,base.id,{...s,first:800,end:47000,gainDb:-6})).ok,true);const r=await a.vocalReplacementRender(id,base.id,f.candidate.assetId),adopted=await a.vocalReplacementApply(id,base.id,f.candidate.assetId);assert.equal(adopted.ok,true,adopted.error);const actual=await a.vocalRender(id,adopted.assetId);assert.equal(actual.frames,46200);assert.deepEqual(Buffer.from(await actual.blob.arrayBuffer()),Buffer.from(await r.previewBlob.arrayBuffer()))});
test('identical audio hashes retain exact adopted and original take identities through archive Undo Redo',async()=>{const f=await replacementSetup(),a=f.a,id=f.p.projectId,c=await a.importScoreVocal(f.baseFile,id,f.recordId,'score-zero',{generationRange:{startMeasure:2,endMeasure:2},localSinsy:true});assert.equal(c.ok,true,c.error);const r=await a.vocalReplacementApply(id,f.base.assetId,c.assetId,{fadeMs:0});assert.equal(r.ok,true,r.error);assert.equal((await a.vocalReplacementUndo(id,-1)).ok,true);assert.equal(a.state.projects[0].vocalWorkspace.selectedAssetId,f.base.assetId);assert.equal((await a.vocalReplacementUndo(id,1)).ok,true);assert.equal(a.state.projects[0].vocalWorkspace.selectedAssetId,r.assetId);const restored=await a.restoreLongWavArchive(await a.createLongWavArchive(),{settings:false});assert.equal(restored.ok,true,restored.error);const copy=restored.projects[0];assert.equal((await a.vocalReplacementUndo(copy.projectId,-1)).ok,true);assert.equal((await a.vocalReplacementUndo(copy.projectId,1)).ok,true);assert.equal(a.state.projects.find(p=>p.projectId===copy.projectId).longWavAssets.find(x=>x.id===a.state.projects.find(p=>p.projectId===copy.projectId).vocalWorkspace.selectedAssetId).vocalTake.replacementIdentity,copy.vocalReplacement.entries[0].afterIdentity)});

test('long vocal import and bounded replacement retain outside bytes, preview, Mix, reopen and full archive',async()=>{
 const f=await replacementSetup(),a=f.a,id=f.p.projectId,file=wav(8000*180);
 const imported=await a.importScoreVocal(file,id,f.recordId,'score-zero');assert.equal(imported.ok,true,imported.error);
 const base=imported.assetId,preview=await a.vocalReplacementRender(id,base,f.candidate.assetId,{fadeMs:10,gainDb:3});
 assert.equal(preview.frames,1440000);assert.equal(preview.first,16000);assert.equal(preview.last,32000);
 const bytes=Buffer.from(await preview.blob.arrayBuffer()),original=Buffer.from(await file.arrayBuffer());assert.deepEqual(bytes.subarray(0,32044),original.subarray(0,32044));assert.deepEqual(bytes.subarray(64044),original.subarray(64044));assert.ok(bytes.readInt16LE(40044)<0);
 const applied=await a.vocalReplacementApply(id,base,f.candidate.assetId,{fadeMs:10,gainDb:3});assert.equal(applied.ok,true,applied.error);
 assert.deepEqual(Buffer.from(await(await a.vocalRender(id,applied.assetId)).blob.arrayBuffer()),Buffer.from(await preview.previewBlob.arrayBuffer()));
 assert.equal((await a.vocalReplacementUndo(id,-1)).ok,true);assert.equal(a.state.projects[0].vocalWorkspace.selectedAssetId,base);assert.equal((await a.vocalReplacementUndo(id,1)).ok,true);
 const fresh=fixture(f.indexedDB);fresh.a.setRepository(fresh.a.indexedDbRepository());await fresh.a.refresh();assert.equal(fresh.a.state.projects[0].vocalWorkspace.selectedAssetId,applied.assetId);
 const mix=await fresh.a.vocalPublishForMix(id,applied.assetId);assert.equal(mix.ok,true,mix.error);
 const restored=await fresh.a.restoreLongWavArchive(await fresh.a.createLongWavArchive(),{settings:false});assert.equal(restored.ok,true,restored.error);const copy=restored.projects[0],take=copy.longWavAssets.find(x=>x.replacementSource);assert.deepEqual(Buffer.from(await(await fresh.a.pcmLoadLongWav(copy.projectId,take.id)).arrayBuffer()),bytes);
});
test('window reader bounds every sample read and refuses excessive selection before IO',async()=>{
 const f=fixture(),a=f.a,blob=wav(8000*180),asset={frames:1440000,sampleRate:8000,channels:1};let largest=0,reads=0;
 const file={size:blob.size,slice(first,end){largest=Math.max(largest,end-first);reads++;return blob.slice(first,end)}};
 const r=await a.vocalReadWindow(file,asset,130*8000,132*8000,()=>{});assert.equal(r.channels[0].length,16000);assert.ok(largest<=32768);assert.equal(reads,2);
 const before=reads;await assert.rejects(a.vocalReadWindow(file,asset,0,126*8000,()=>{}),/capacity/);assert.equal(reads,before);
 let calls=0;await assert.rejects(a.vocalReadWindow(file,asset,0,32000,()=>{if(++calls===3)throw Error('cancelled')}),/cancelled/);
});

test('replacement reports positive PCM16 saturation after candidate gain',async()=>{const f=await replacementSetup(),a=f.a,id=f.p.projectId,bytes=await wav(48000).arrayBuffer(),v=new DataView(bytes);for(let i=44;i<bytes.byteLength;i+=2)v.setInt16(i,32767,true);const file=Object.assign(new Blob([bytes]),{name:'loud.wav'}),candidate=await a.importScoreVocal(file,id,f.recordId,'score-zero',{generationRange:{startMeasure:2,endMeasure:2},localSinsy:true});assert.equal(candidate.ok,true,candidate.error);const r=await a.vocalReplacementRender(id,f.base.assetId,candidate.assetId,{gainDb:12,fadeMs:0});assert.ok(r.clipped>0);assert.equal(new DataView(await r.blob.slice(40044,40046).arrayBuffer()).getInt16(0,true),32767)});
test('late compact Sinsy range inherits tempo, preserves full source binding and durable timeline through archive',async()=>{
 const f=await setup(),a=f.a;let p=f.p;
 p.midiData={ppq:480,tempo:120,tempoMap:[{tick:0,bpm:120},{tick:4800,bpm:90}],tracks:[{id:'lead',part:'melody',notes:[{id:'late',pitch:60,startTick:192000,durationTicks:480}]}]};
 p=a.adoptLyricsAssignment(p,a.lyricsAssignmentPreview(p,{trackId:'lead',fromNote:1,toNote:1,text:'あ',reading:'あ'}));await f.repo.put(p);a.state.projects=[p];
 const record=p.syllableAssignments.at(-1).id,range={startMeasure:101,endMeasure:101},selected=a.vocalRangeProject(p,record,range);
 const score=a.lyricsScoreXML(selected,record,range);assert.equal(score.measureCount,1);assert.match(score.text,/<measure number="101"/);assert.doesNotMatch(score.text,/<measure number="1"/);assert.match(score.text,/<sound tempo="90"/);assert.doesNotMatch(score.text,/<sound tempo="120"/);
 const bytes=await wav(24000).arrayBuffer();
 new DataView(bytes).setInt16(44,8192,true);
 const file=Object.assign(new Blob([bytes],{type:'audio/wav'}),{name:'range.wav'});
 const imported=await a.importScoreVocal(file,p.projectId,record,'score-zero',{localSinsy:true,generationRange:range,compactRange:true});assert.equal(imported.ok,true,imported.error);
 const asset=imported.project.longWavAssets[0];assert.equal(asset.vocalTake.edits[0].startTick,192000);assert.equal(asset.vocalTake.scoreSource.scoreXML,a.lyricsScoreXML(selected,record).text);
 const rendered=await a.vocalRender(p.projectId,imported.assetId);assert.ok(rendered.startSeconds>120);assert.equal(rendered.frames,24000);
 const fresh=fixture(),repo=fresh.a.indexedDbRepository();fresh.a.setRepository(repo);const restored=await fresh.a.restoreLongWavArchive(await a.createLongWavArchive(),{settings:false});assert.equal(restored.ok,true,restored.error);const copy=restored.projects[0],again=await fresh.a.vocalRender(copy.projectId,copy.vocalWorkspace.selectedAssetId);assert.equal(again.startSeconds,rendered.startSeconds);assert.equal(Buffer.compare(Buffer.from(await again.blob.arrayBuffer()),Buffer.from(await rendered.blob.arrayBuffer())),0);
 const html=a.scoreVocalLinkedView(imported.project,imported.project.syllableAssignments[0]);
 assert.match(html,/端末内合成 · NIT SONG070 F001 · CC BY 3.0/);
 assert.match(html,/Current score/);
 assert.throws(()=>a.lyricsScoreXML(selected,record,{startMeasure:102,endMeasure:102}),/invalid-synthesis/);
 assert.equal((await a.importScoreVocal(wav(800),p.projectId,record,'score-zero',{compactRange:true})).ok,false);
});

async function comparisonSetup({silent=false}={}){
 const f=await scoreSetup(),a=f.a,rate=8000;
 const tone=(cents,delay)=>{const data=new Float32Array(rate*1.3);for(let i=Math.round((.5+delay)*rate);i<Math.round((.95+delay)*rate);i++)data[i]=silent?0:.3*Math.sin(2*Math.PI*261.625565*2**(cents/1200)*i/rate);const wav=a.vocalWav([data],rate).blob;wav.name='voice.wav';return wav};
 const ref=await a.importScoreVocal(tone(0,0),f.p.projectId,f.recordId,'score-zero');assert.equal(ref.ok,true,ref.error);const take=await a.importScoreVocal(tone(50,.08),f.p.projectId,f.recordId,'score-zero');assert.equal(take.ok,true,take.error);return{...f,referenceId:ref.assetId,takeId:take.assetId};
}
test('reference vocal and Take comparison measures actual pitch and voiced timing differences without changing sources',async()=>{
 const f=await comparisonSetup(),a=f.a,id=f.p.projectId,before=JSON.stringify(await f.repo.get(id)),r=await a.vocalCompareReference(id,f.takeId,f.referenceId);assert.equal(r.ok,true,r.error);assert.equal(r.rows.length,1);assert.ok(Math.abs(r.rows[0].pitchCents-50)<5,JSON.stringify(r.rows));assert.ok(Math.abs(r.rows[0].onsetMs-80)<=40.001,JSON.stringify(r.rows));assert.ok(Math.abs(r.rows[0].offsetMs-80)<=40.001,JSON.stringify(r.rows));assert.equal(JSON.stringify(await f.repo.get(id)),before);assert.match(a.vocalComparisonView(a.state.projects[0],a.state.projects[0].longWavAssets[1]),/音程差 cent/);
 const fresh=fixture(f.indexedDB);fresh.a.setRepository(fresh.a.indexedDbRepository());await fresh.a.refresh();assert.deepEqual(JSON.parse(JSON.stringify((await fresh.a.vocalCompareReference(id,f.takeId,f.referenceId)).rows)),JSON.parse(JSON.stringify(r.rows)));
 const restored=await fresh.a.restoreLongWavArchive(await fresh.a.createLongWavArchive(),{settings:false});assert.equal(restored.ok,true,restored.error);const copy=restored.projects[0],result=await fresh.a.vocalCompareReference(copy.projectId,copy.longWavAssets[1].id,copy.longWavAssets[0].id);assert.equal(result.ok,true,result.error);assert.deepEqual(JSON.parse(JSON.stringify(result.rows)),JSON.parse(JSON.stringify(r.rows)));
});
test('reference comparison reports silence as unavailable and rejects changed score, self-reference and dirty projects',async()=>{
 const f=await comparisonSetup({silent:true}),a=f.a,id=f.p.projectId,r=await a.vocalCompareReference(id,f.takeId,f.referenceId);assert.equal(r.ok,true,r.error);assert.equal(r.rows[0].pitchCents,null);assert.equal(r.rows[0].onsetMs,null);assert.match(a.vocalComparisonView(a.state.projects[0],a.state.projects[0].longWavAssets[1]),/確認できません/);
 assert.equal((await a.vocalCompareReference(id,f.takeId,f.takeId)).ok,false);a.state.dirty=true;assert.equal((await a.vocalCompareReference(id,f.takeId,f.referenceId)).ok,false);a.state.dirty=false;a.state.projects[0].midiData.tracks[0].notes[0].pitch++;assert.equal((await a.vocalCompareReference(id,f.takeId,f.referenceId)).ok,false);assert.equal(a.vocalCorrection.comparison,null);
});
test('reference comparison cancellation rejects late analysis without writing project or audio',async()=>{
 const f=await comparisonSetup(),a=f.a,id=f.p.projectId,before=JSON.stringify(await f.repo.get(id)),pending=a.vocalCompareReference(id,f.takeId,f.referenceId);a.vocalCorrectionCancel();assert.equal((await pending).ok,false);assert.equal(a.vocalCorrection.comparison,null);assert.equal(JSON.stringify(await f.repo.get(id)),before);
});
test('comparison actions create MIDI correction previews and record a separate Take while preserving both originals',async()=>{
 const f=await comparisonSetup(),a=f.a,id=f.p.projectId;await a.vocalCompareReference(id,f.takeId,f.referenceId);const baseline=await f.repo.get(id),originals=baseline.longWavAssets.map(x=>JSON.stringify(x));
 const corrected=await a.vocalComparisonAction(id,f.takeId,'correct');assert.equal(corrected.ok,true,corrected.error);assert.ok(corrected.candidates.length>0);assert.equal(a.vocalCorrection.preview.assetId,f.takeId);assert.equal(JSON.stringify(await f.repo.get(id)),JSON.stringify(baseline));a.vocalCorrectionCancel();
 assert.equal((await a.vocalCompareReference(id,f.takeId,f.referenceId)).ok,true);
 const track={stop(){}},stream={getTracks:()=>[track],getAudioTracks:()=>[track]};f.w.navigator={mediaDevices:{getUserMedia:async()=>stream}};
 f.w.AudioContext=class{async resume(){}async close(){}async decodeAudioData(){return{sampleRate:8000,numberOfChannels:1,getChannelData:()=>new Float32Array(800).fill(.2)}}};
 f.w.MediaRecorder=class{static isTypeSupported(){return true}constructor(){this.state='inactive';this.mimeType='audio/webm'}start(){this.state='recording';this.onstart?.()}stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['captured'])});setImmediate(()=>this.onstop?.())}};
 const started=await a.vocalComparisonAction(id,f.takeId,'rerecord');assert.equal(started.ok,true,started.error);const stopped=await a.vocalStop();assert.equal(stopped.ok,true,stopped.error);const saved=await f.repo.get(id);assert.equal(saved.longWavAssets.length,3);assert.deepEqual(saved.longWavAssets.slice(0,2).map(x=>JSON.stringify(x)),originals);assert.equal(saved.longWavAssets[2].vocalTake.recordingPlan.startTick,baseline.longWavAssets[1].vocalTake.edits[0].startTick);assert.equal((await a.vocalComparisonAction(id,f.takeId,'correct')).ok,false);
 const fresh=fixture(f.indexedDB);fresh.a.setRepository(fresh.a.indexedDbRepository());await fresh.a.refresh();assert.equal(fresh.a.state.projects[0].longWavAssets.length,3);const restored=await fresh.a.restoreLongWavArchive(await fresh.a.createLongWavArchive(),{settings:false});assert.equal(restored.ok,true,restored.error);assert.equal(restored.projects[0].longWavAssets.length,3);
});

test('printed vocal layers have distinct PCM, preserve placement and survive archive restore',async()=>{
  const {a,p,repo,recordId}=await scoreSetup(),id=p.projectId;
  const bytes=await wav(8000).arrayBuffer(),view=new DataView(bytes);
  for(let i=0;i<8000;i++)view.setInt16(44+2*i,Math.round(9000*Math.sin(2*Math.PI*220*i/8000)),true);
  const file=Object.assign(new Blob([bytes],{type:'audio/wav'}),{name:'sung-note.wav'});
  const source=await a.importScoreVocal(file,id,recordId,'first-note',{trimStartSeconds:.1,gainDb:-3,latencyMs:25});
  assert.equal(source.ok,true,source.error);
  const dry=await a.vocalRender(id,source.assetId),printed=new Map();
  for(const [kind,extra] of [['harmony',0],['double',152],['chorus',328]]){
    const result=await a.vocalLayerSave(id,source.assetId,kind,7);
    assert.equal(result.ok,true,result.error);
    const output=await a.vocalRender(id,result.assetId);
    assert.equal(output.frames,dry.frames+extra);
    assert.ok(Math.abs(output.startSeconds-dry.startSeconds)<1e-9);
    const pcm=Buffer.from(await output.blob.arrayBuffer());
    assert.notDeepEqual(pcm,Buffer.from(await dry.blob.arrayBuffer()));
    assert.ok(pcm.subarray(44).some(byte=>byte!==0));
    printed.set(kind,pcm);
  }
  const persisted=await repo.get(id);
  assert.equal(persisted.longWavAssets.length,4);
  assert.deepEqual(Buffer.from(await(await a.pcmLoadLongWav(id,source.assetId)).arrayBuffer()),Buffer.from(bytes));
  const restored=await a.restoreLongWavArchive(await a.createLongWavArchive(),{settings:false});
  assert.equal(restored.ok,true,restored.error);
  const copy=restored.projects[0];
  for(const asset of copy.longWavAssets.filter(a=>a.vocalTake.layerSource)){
    const rendered=await a.vocalRender(copy.projectId,asset.id);
    assert.deepEqual(Buffer.from(await rendered.blob.arrayBuffer()),printed.get(asset.vocalTake.layerSource.kind));
  }
});

test('vocal layer publication recognizes a lost commit response and reopens one take per render',async()=>{
  const {a,p,repo,recordId,indexedDB}=await scoreSetup(),id=p.projectId;
  const source=await a.importScoreVocal(wav(800),id,recordId,'first-note');
  assert.equal(source.ok,true,source.error);
  const put=repo.putLongWav.bind(repo);
  repo.putLongWav=async (...args)=>{
    await put(...args);
    throw Error('completion response lost');
  };
  for(const kind of ['harmony','double','chorus']){
    const result=await a.vocalLayerSave(id,source.assetId,kind);
    assert.equal(result.ok,true,result.error);
    assert.equal(a.state.projects[0].longWavAssets.at(-1).id,result.assetId);
  }
  const fresh=fixture(indexedDB);
  fresh.a.setRepository(fresh.a.indexedDbRepository());
  await fresh.a.refresh();
  const reopened=fresh.a.state.projects[0];
  assert.deepEqual(Array.from(reopened.longWavAssets.slice(1),asset=>asset.vocalTake.layerSource.kind),
    ['harmony','double','chorus']);
  assert.equal(new Set(Array.from(reopened.songVersions.edits.slice(-3),edit=>edit.id)).size,3);
  assert.equal(indexedDB.stores.get('longWavBinaries').size,4);
});

test('failed vocal layer commit can be retried without partial audio or history',async()=>{
  const {a,p,repo,recordId,indexedDB}=await scoreSetup(),id=p.projectId;
  const source=await a.importScoreVocal(wav(800),id,recordId,'first-note');
  assert.equal(source.ok,true,source.error);
  const before=JSON.stringify(await repo.get(id));
  const put=repo.putLongWav.bind(repo);
  repo.putLongWav=async (...args)=>{
    await assert.rejects(put(...args.slice(0,3),()=>{throw Error('write interrupted')}));
    throw Error('write interrupted');
  };
  assert.equal((await a.vocalLayerSave(id,source.assetId,'chorus')).ok,false);
  assert.equal(JSON.stringify(await repo.get(id)),before);
  assert.equal(indexedDB.stores.get('longWavBinaries').size,1);
  repo.putLongWav=put;
  const retry=await a.vocalLayerSave(id,source.assetId,'chorus');
  assert.equal(retry.ok,true,retry.error);
  assert.equal((await repo.get(id)).longWavAssets.length,2);
  assert.equal(indexedDB.stores.get('longWavBinaries').size,2);
});

function managementActions({a,w}){
  w.FormData=class {
    constructor(form){this.fields=form?.elements||{}}
    get(name){const value=this.fields[name];return Array.isArray(value)?value[0]:value}
    getAll(name){return [].concat(this.fields[name]||[])}
    has(name){return Object.hasOwn(this.fields,name)}
  };
  w.confirm=()=>true;
  return (action,fields={},id)=>a.submitManagement({preventDefault(){},target:{elements:fields}},action,id);
}

test('registered vocal training material is analyzed locally with consent and refuses analysis after revocation',async()=>{
  const fixture=await scoreSetup(),{a,p,repo,recordId}=fixture,submit=managementActions(fixture);
  await submit('voice-add',{name:'Singer',engine:'test-reference'});
  const model=a.state.settings.productionManagement.models[0];
  const bytes=await wav(8000).arrayBuffer(),pcm=new DataView(bytes);
  for(let i=0;i<8000;i++)pcm.setInt16(44+i*2,Math.round(8000*Math.sin(2*Math.PI*220*i/8000)),true);
  const imported=await a.importScoreVocal(Object.assign(new Blob([bytes]),{name:'take.wav'}),p.projectId,recordId,'first-note');
  assert.equal(imported.ok,true,imported.error);
  await submit('voice-material',{asset:JSON.stringify([p.projectId,imported.assetId])},model.id);
  const material=a.state.settings.productionManagement.models[0].materials[0];
  assert.ok(material);
  assert.equal((await a.analyzeVoiceMaterial(model.id,material.id)).ok,false);
  await submit('voice-consent',{projectId:p.projectId,reference:'Consent-001',scope:['train'],confirmed:'on'},model.id);
  assert.equal(a.managedVoicePermission(model.id,'train',a.state.settings,'other-project'),false);
  assert.equal(a.managedVoicePermission(model.id,'generate',a.state.settings,p.projectId),false);
  const result=await a.analyzeVoiceMaterial(model.id,material.id);
  assert.equal(result.ok,true,result.error);
  assert.ok(Math.abs(result.medianHz-220)<1);
  assert.ok(result.voicedWindows>0);
  assert.equal(result.clipped,0);
  await submit('voice-revoke',{},model.id);
  assert.equal((await a.analyzeVoiceMaterial(model.id,material.id)).ok,false);
  const saved=(await repo.getSettings()).productionManagement.models[0].materials[0].analysis;
  assert.equal(saved.medianHz,result.medianHz);
});

test('test AI reservations survive reopen, enforce the monthly cap and settle each ID once',async()=>{
  const f=await setup(),submit=managementActions(f),history=async()=>
    (await f.repo.getSettings()).productionManagement.billing.history;
  await submit('billing-config',{price:'4',limit:'8',composition:'test-provider'});
  const reserve=async(outcome='completed')=>{
    await submit('billing-quote',{feature:'composition',outcome});
    const match=f.a.renderRoute('music-studio/settings').match(/billing-approve.{0,20}&quot;([^&]+)&quot;/);
    assert.ok(match);
    await submit('billing-approve',{},match[1]);
    return match[1];
  };
  const first=await reserve(),second=await reserve('failed');
  await reserve();
  assert.deepEqual((await history()).map(row=>[row.outcome,row.amount]),[['reserved',4],['reserved',4]]);
  const fresh=fixture(f.indexedDB);
  fresh.a.setRepository(fresh.a.indexedDbRepository());
  const settle=managementActions(fresh);
  await settle('billing-run',{},first);
  await settle('billing-run',{},first);
  await settle('billing-run',{},second);
  const release=await reserve();
  await settle('billing-release',{},release);
  assert.deepEqual((await history()).map(row=>[row.id,row.outcome,row.amount]),[
    [first,'completed',4],[second,'failed',0],[release,'cancelled',0]
  ]);
});

test('vocal layers can print a short trimmed region of a take longer than the render limit',async()=>{
  const {a,p,recordId}=await scoreSetup(),id=p.projectId;
  const bytes=await wav(126*8000).arrayBuffer(),pcm=new DataView(bytes),start=125*8000;
  for(let i=0;i<8000;i++)pcm.setInt16(44+2*(start+i),Math.round(8000*Math.sin(2*Math.PI*220*i/8000)),true);
  const file=Object.assign(new Blob([bytes]),{name:'long-source.wav'});
  const take=await a.importScoreVocal(file,id,recordId,'score-zero',{trimStartSeconds:125});
  assert.equal(take.ok,true,take.error);
  const asset=a.state.projects.find(project=>project.projectId===id).longWavAssets.find(asset=>asset.id===take.assetId);
  const setting=asset.vocalTake.edits[asset.vocalTake.cursor];
  const edited=await a.vocalEdit(id,take.assetId,{...setting,regions:[
    {first:start+800,end:start+1600,semitones:2,ratio:1.5}
  ]});
  assert.equal(edited.ok,true,edited.error);
  const dry=await a.vocalRender(id,take.assetId);
  assert.equal(dry.frames,8400);
  for(const [kind,tail] of [['harmony',0],['double',152],['chorus',328]]){
    const result=await a.vocalLayerSave(id,take.assetId,kind,7);
    assert.equal(result.ok,true,result.error);
    const printed=await a.vocalRender(id,result.assetId);
    assert.equal(printed.frames,dry.frames+tail);
    assert.equal(printed.startSeconds,dry.startSeconds);
    assert.notDeepEqual(Buffer.from(await printed.blob.arrayBuffer()),Buffer.from(await dry.blob.arrayBuffer()));
  }
});

test('pending model receipts preserve a different name, engine, and a later deliberate repeat',async()=>{
 const f=await setup(),submit=managementActions(f),repo=f.repo;
 const ack=repo.acknowledgeManagement;
 repo.acknowledgeManagement=async()=>{throw Error('receipt cleanup failed')};
 const register=(name,engine)=>submit('voice-add',{name,engine});
 await register('First','v1');
 const original=(await repo.getSettings()).productionManagement.models[0];
 assert.equal((await repo.pendingManagement('voice-add')).length,1);
 repo.acknowledgeManagement=ack;
 await register('First','v2');
 await register('Other','v1');
 await register('First','v1');
 const models=(await repo.getSettings()).productionManagement.models;
 assert.deepEqual(models.map(m=>[m.name,m.engine]),[['First','v1'],['First','v2'],['Other','v1']]);
 assert.equal(models[0].id,original.id);
 assert.equal((await repo.pendingManagement('voice-add')).length,0);
 await register('First','v1');
 assert.equal((await repo.getSettings()).productionManagement.models.length,4);
});

test('a pending reservation matches only the same outcome at the same price, including at the cap',async()=>{
 const f=await setup(),submit=managementActions(f),repo=f.repo;
 const config=price=>submit('billing-config',{price,limit:'12',composition:'test-provider'});
 const reserve=async(outcome='completed')=>{
  await submit('billing-quote',{feature:'composition',outcome});
  const id=f.a.renderRoute('music-studio/settings').match(/billing-approve.{0,20}&quot;([^&]+)&quot;/)[1];
  await submit('billing-approve',{},id);
 };
 await config('4');
 const ack=repo.acknowledgeManagement;
 repo.acknowledgeManagement=async()=>{throw Error('lost confirmation')};
 await reserve();
 repo.acknowledgeManagement=ack;
 await reserve('failed');
 await config('2');await reserve();await reserve();
 await config('4');await reserve();
 assert.equal((await repo.pendingManagement('billing-approve')).length,0);
 const rows=(await repo.getSettings()).productionManagement.billing.history;
 assert.deepEqual(rows.map(x=>[x.testOutcome,x.amount]),[['completed',4],['failed',4],['completed',2],['completed',2]]);
 assert.equal(new Set(rows.map(x=>x.id)).size,4);
});

test('a quote and a delayed management read cannot cross a repository switch, even on switching back',async()=>{
 const f=await setup(),submit=managementActions(f),repo=f.repo,other=f.a.indexedDbRepository();
 await submit('billing-config',{price:'3',limit:'6',composition:'test-provider'});
 await submit('billing-quote',{feature:'composition',outcome:'completed'});
 const id=f.a.renderRoute('music-studio/settings').match(/billing-approve.{0,20}&quot;([^&]+)&quot;/)[1];
 const before=await repo.getSettings();
 const pending=repo.pendingManagement;
 repo.pendingManagement=async action=>{
  const rows=await pending(action);
  f.a.setRepository(other);f.a.setRepository(repo);return rows;
 };
 await submit('voice-add',{name:'New',engine:'test'});
 repo.pendingManagement=pending;
 await submit('billing-approve',{},id);
 assert.deepEqual(await repo.getSettings(),before);
 assert.doesNotMatch(f.a.renderRoute('music-studio/settings'),/billing-approve/);
});

test('recovering a missing WAV confirms a lost commit reply and preserves a single repair edit',async()=>{
 const f=await scoreSetup(),{a,repo,recordId}=f,id=f.p.projectId,file=wav(8000);
 const take=await a.importScoreVocal(file,id,recordId,'first-note');
 assert.equal(take.ok,true,take.error);
 f.indexedDB.stores.get('longWavBinaries').delete(take.assetId);
 const write=repo.putLongWav.bind(repo);
 repo.putLongWav=async(...args)=>{await write(...args);throw Error('lost reply')};
 const result=await a.recoverMissingBinary(id,take.assetId,file);
 assert.equal(result.ok,true,result.error);
 const saved=await repo.get(id);
 assert.equal(saved.revision,take.project.revision+1);
 assert.equal(saved.songVersions.edits.at(-1).source,'dependency-recovery');
 assert.equal((await a.recoverMissingBinary(id,take.assetId,file)).alreadyPresent,true);
 assert.deepEqual(await repo.get(id),saved);
 assert.deepEqual(await (await a.pcmLoadLongWav(id,take.assetId)).arrayBuffer(),await file.arrayBuffer());
});

test('pending vocal import checks stored bytes and does not coalesce a different vocal edit',async()=>{
 const f=await scoreSetup(),{a,repo,recordId}=f,id=f.p.projectId,file=wav(8000);
 const ack=repo.acknowledgeEdit;
 repo.acknowledgeEdit=async()=>{throw Error('interrupted')};
 const save=gainDb=>a.importScoreVocal(file,id,recordId,'first-note',{gainDb});
 const take=await save(-3);
 assert.equal(take.ok,true,take.error);
 assert.equal(take.acknowledgementPending,true);
 repo.acknowledgeEdit=ack;
 const before=await repo.get(id),store=f.indexedDB.stores.get('longWavBinaries'),record=store.get(take.assetId);
 const altered=await file.arrayBuffer();
 new Uint8Array(altered)[44]^=1;
 store.set(take.assetId,{...record,blob:new Blob([altered])});
 const failed=await save(-3);
 assert.equal(failed.ok,false);
 assert.match(failed.error,/corrupt-or-missing: bytes/);
 assert.deepEqual(await repo.get(id),before);
 store.set(take.assetId,record);
 const next=await save(-2);
 assert.equal(next.ok,true,next.error);
 assert.notEqual(next.assetId,take.assetId);
 assert.equal(next.project.longWavAssets.length,2);
 assert.equal(next.project.longWavAssets[1].vocalTake.edits.at(-1).gainDb,-2);
});
