'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const plain=x=>JSON.parse(JSON.stringify(x));
const digest=async blob=>Buffer.from(await webcrypto.subtle.digest('SHA-256',await blob.arrayBuffer())).toString('hex');
function runtime(){
 const w={console,Date,Math,JSON,Intl,Blob,File,ArrayBuffer,DataView,Uint8Array,Float32Array,crypto:webcrypto,location:{hash:'#music-studio'}};
 w.window=w;
 for(const source of ['music-studio-editor.js','music-studio.js'])vm.runInNewContext(fs.readFileSync(source,'utf8'),w);
 const a=w.MusicStudio;
 a.audioStemMidiPipeline={isAudioFile:file=>file?.type==='audio/wav',hashBrowserArtifact:async(file,{check}={})=>{check?.();return{digest:await digest(file)}}};
 return {a,w};
}
async function fixture(){
 let {a,w}=runtime();
 const audio=new File([a.vocalWav([new Float32Array(2400).fill(.1)],48000).blob],'original.wav',{type:'audio/wav'});
 const raw={id:'raw',name:'Source',channel:1,program:0,notes:[{id:'n',trackId:'raw',pitch:60,startTick:113,durationTicks:240,endTick:353,velocity:80,transcriptionScore:.4}]};
 const p=a.makeProject({projectId:'song',projectName:'Transcription',midiData:{version:1,ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},totalTick:1920,tracks:[plain(raw)]}});
 p.importSource={transcription:{model:'basic-pitch',sourceSha256:await digest(audio),rawTracks:[plain(raw)],detection:{noteCount:1}}};
 const repo=a.memoryRepository([p]);repo.kind='indexeddb';const basePut=repo.compareAndPut.bind(repo),pending=new Map(),binary=new Map();
 let lose=false;
 repo.pendingEdit=async id=>pending.get(id);repo.acknowledgeEdit=async id=>pending.delete(id);repo.getLongWav=async id=>binary.get(id);
 repo.compareAndPut=async(item,baseline,guard,marker)=>{const r=await basePut(item,baseline,guard);if(marker)pending.set(marker.editId,plain(marker));if(lose){lose=false;a.state.midiEditor=null}return r};
 repo.putLongWav=async(item,record,baseline,guard,marker)=>{const r=await basePut(item,baseline,guard);binary.set(record.id,record);if(marker)pending.set(marker.editId,plain(marker));if(lose){lose=false;a.state.midiEditor=null}return r};
 async function attach(){a.setRepository(repo);a.state.projects=await repo.list();a.state.loaded=true;a.state.settings=a.defaultSettings();a.state.midiEditor=w.MusicStudioEditor.createSession(a.state.projects[0]);}
 async function restart(){({a,w}=runtime());await attach()}
 await attach();
 const check=async promise=>{const result=await promise;assert.equal(result.ok,true,result.error);return result};
 await check(a.productionSessionSave('song','start','Transcription session'));
 await check(a.productionDaySave('song','2026-12-28','Original recording'));
 await attach();
 return {repo,pending,binary,audio,check,restart,lose:()=>{lose=true},get app(){return a},submit:async(grid='8')=>{
   const preview=a.previewTranscriptionCleanup('song','raw',grid);
   return a.approveTranscriptionCleanup(preview.token,audio);
 }};
}
for(const previousReference of [false,true])test('transcription cleanup retry preserves one edited track, source WAV and history after restart '+(previousReference?'existing reference':'first reference'),async()=>{
 const f=await fixture();
 if(previousReference)await f.check(f.submit('16'));
 const before=await f.repo.get('song');f.lose();
 const first=await f.check(f.submit());
 const saved=await f.repo.get('song');assert.equal(saved.revision,before.revision+1);assert.equal(saved.importSource.transcription.cleanup.length,(before.importSource.transcription.cleanup||[]).length+1);
 assert.equal(f.binary.size,1);assert.equal(await digest([...f.binary.values()][0].blob),await digest(f.audio));
 await f.restart();
 const retry=await f.check(f.submit());
 assert.equal(retry.trackId,first.trackId);assert.equal(retry.alreadySaved,true);assert.deepEqual(plain(await f.repo.get('song')),plain(saved));assert.equal(f.pending.size,0);
 const deliberate=await f.check(f.submit());assert.notEqual(deliberate.trackId,first.trackId);
 assert.equal((await f.repo.get('song')).revision,saved.revision+1);assert.equal(f.binary.size,1);
});
