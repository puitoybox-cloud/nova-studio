'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const plain=x=>JSON.parse(JSON.stringify(x));
const hash=async blob=>Buffer.from(await webcrypto.subtle.digest('SHA-256',await blob.arrayBuffer())).toString('hex');
function runtime(){
 const w={console,Date,Math,JSON,Intl,Blob,File,ArrayBuffer,DataView,Uint8Array,Float32Array,crypto:webcrypto,location:{hash:'#music-studio'}};
 w.window=w;
 for(const source of ['music-studio-editor.js','music-studio.js'])vm.runInNewContext(fs.readFileSync(source,'utf8'),w);
 return w.MusicStudio;
}
async function fixture(){
 let a=runtime(),lose=false,fail=false;
 const p=a.makeProject({projectId:'song',projectName:'Studio',midiData:{version:1,ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},totalTick:1920,tracks:[{id:'lead',part:'melody',channel:1,notes:[{id:'n',pitch:60,startTick:0,durationTicks:240,velocity:80}]}]}});
 const wav=a.vocalWav([new Float32Array(800).fill(.1)],8000).blob,hashes=[await hash(wav)];
 p.longWavAssets=['a','b'].map(id=>({id,name:id+'.wav',size:wav.size,frames:800,channels:1,sampleRate:8000,hashes,arrangementSource:{historyState:'active',mode:'add',trackIds:['lead'],range:{startTick:0,endTick:480},baseHashes:null}}));
 const repo=a.memoryRepository([p]);repo.kind='indexeddb';
 const base=repo.compareAndPut.bind(repo),baseFork=repo.compareAndFork.bind(repo),pending=new Map(),binary=new Map(['a','b'].map(id=>[id,{id,blob:wav,hashes}]));
 function interrupt(){if(lose){lose=false;a.state.projects=[];a.lyricsEditor.preview=null}}
 repo.pendingEdit=async id=>pending.get(id);
 repo.acknowledgeEdit=async id=>pending.delete(id);
 repo.getLongWav=async id=>binary.get(id);
 repo.acknowledgeFork=async(id,copyId)=>{if(pending.get(id)?.copyId===copyId)pending.delete(id)};
 repo.compareAndFork=async(item,owner,baseline,guard,records,marker)=>{if(fail){fail=false;throw Error('precommit failure')}const r=await baseFork(item,owner,baseline,guard,records);if(marker)pending.set(marker.editId,plain(marker));interrupt();return r};
 repo.compareAndPut=async(item,baseline,guard,marker)=>{if(fail){fail=false;throw Error('precommit failure')}const r=await base(item,baseline,guard);if(marker)pending.set(marker.editId,plain(marker));interrupt();return r};
 repo.putLongWav=async(item,record,baseline,guard,marker)=>{if(fail){fail=false;throw Error('precommit failure')}const r=await base(item,baseline,guard);binary.set(record.id,record);if(marker)pending.set(marker.editId,plain(marker));interrupt();return r};
 async function attach(){a.setRepository(repo);a.state.projects=await repo.list();a.state.loaded=true;a.state.settings=a.defaultSettings()}
 await attach();
 const check=async task=>{const r=await task;assert.equal(r.ok,true,r.error);return r};
 await check(a.productionSessionSave('song','start','Studio'));await check(a.productionDaySave('song','2026-12-28','Save routes'));await attach();
 return {repo,pending,binary,wav,check,lose:()=>{lose=true},fail:()=>{fail=true},restart:async()=>{a=runtime();await attach()},get app(){return a},lyrics:async(text='あ')=>{
  const p=await repo.get('song');a.lyricsEditor.projectId='song';a.lyricsEditor.pending=true;
  a.lyricsEditor.preview=a.lyricsAssignmentPreview(p,{trackId:'lead',fromNote:1,toNote:1,text,reading:text});
  return a.saveLyricsAssignment('song');
 },step:(direction,id)=>a.stepArrangementWav('song',direction,id),capture:(name='Excerpt')=>a.materialCaptureAudio('song',{assetId:'a',name,description:'原音の一部',startFrame:0,endFrame:400})};
}
const assertOneEdit=(before,after,source)=>{
 assert.equal(after.revision,before.revision+1);
 assert.equal(after.songVersions.edits.length,(before.songVersions.edits||[]).length+1);
 assert.equal(after.songVersions.edits.at(-1).source,source);
 assert.equal(after.songVersions.edits.at(-1).sessionId,before.songVersions.sessions[0].id);
 assert.deepEqual(plain(after.songVersions.days),plain(before.songVersions.days));
};
test('lyrics save: precommit failure, restart retry confirms one assignment and one edit, later edit is independent',async()=>{
 const f=await fixture(),before=await f.repo.get('song');
 f.fail();assert.equal((await f.lyrics()).ok,false);assert.deepEqual(plain(await f.repo.get('song')),plain(before));
 await f.restart();f.lose();await f.check(f.lyrics());const stored=await f.repo.get('song');assertOneEdit(before,stored,'lyrics-editor');
 await f.restart();const retry=await f.check(f.lyrics());assert.equal(retry.alreadySaved,true);assert.deepEqual(plain(await f.repo.get('song')),plain(stored));
 await f.check(f.lyrics('い'));assertOneEdit(stored,await f.repo.get('song'),'lyrics-editor');
});
for(const direction of [-1,1])test('arrangement '+(direction<0?'undo':'redo')+' restart confirms the selected WAV without stepping again',async()=>{
 const f=await fixture();
 if(direction>0){await f.check(f.step(-1,'b'));await f.check(f.step(-1,'a'))}
 const before=await f.repo.get('song'),id=direction<0?'b':'a';
 f.fail();assert.equal((await f.step(direction,id)).ok,false);assert.deepEqual(plain(await f.repo.get('song')),plain(before));
 f.lose();await f.check(f.step(direction,id));const stored=await f.repo.get('song');assertOneEdit(before,stored,'audio-editor');
 await f.restart();const retry=await f.check(f.step(direction,id));assert.equal(retry.alreadySaved,true);assert.deepEqual(plain(await f.repo.get('song')),plain(stored));
 await f.check(f.step(direction,direction<0?'a':'b'));assertOneEdit(stored,await f.repo.get('song'),'audio-editor');
 assert.equal(await hash(f.binary.get(id).blob),await hash(f.wav));
});
test('audio material save: retry after unrelated lyrics edit retains one WAV; distinct request adds separate asset',async()=>{
 const f=await fixture(),before=await f.repo.get('song');
 f.fail();assert.equal((await f.capture()).ok,false);assert.deepEqual(plain(await f.repo.get('song')),plain(before));assert.equal(f.binary.size,2);
 f.lose();const first=await f.check(f.capture());const stored=await f.repo.get('song');assertOneEdit(before,stored,'audio-editor');
 await f.restart();await f.check(f.lyrics('い'));const newer=await f.repo.get('song');
 const retry=await f.check(f.capture());assert.equal(retry.alreadySaved,true);assert.equal(retry.assetId,first.assetId);assert.deepEqual(plain(await f.repo.get('song')),plain(newer));
 const separate=await f.check(f.capture('Excerpt 2'));assert.notEqual(separate.assetId,first.assetId);assertOneEdit(newer,await f.repo.get('song'),'audio-editor');
 const duplicate=await f.check(f.capture('Excerpt 2'));assert.equal(duplicate.alreadySaved,true);assert.equal(duplicate.assetId,separate.assetId);
 assert.equal(await hash(f.binary.get(first.assetId).blob),await hash(f.binary.get(separate.assetId).blob));
});

test('material create: source is unchanged, retry opens the exact committed copy, next request makes independent copy',async()=>{
 const f=await fixture();await f.check(f.app.materialCapture('song',{name:'Phrase',startTick:0,endTick:240}));
 const before=await f.repo.get('song'),materialId=before.materialLibrary[0].id;
 const submit=()=>f.app.materialCreate('song',materialId,{bpm:120,semitones:2});
 f.fail();assert.equal((await submit()).ok,false);assert.equal((await f.repo.list()).length,1);
 f.lose();const first=await f.check(submit());const copy=await f.repo.get(first.project.projectId);assert.equal((await f.repo.list()).length,2);
 assert.deepEqual(plain(await f.repo.get('song')),plain(before));
 await f.restart();const retry=await f.check(submit());assert.equal(retry.alreadySaved,true);assert.equal(retry.project.projectId,copy.projectId);assert.equal((await f.repo.list()).length,2);
 assert.deepEqual(plain(retry.project),plain(copy));assert.deepEqual(plain(await f.repo.get('song')),plain(before));
 const another=await f.check(submit());assert.notEqual(another.project.projectId,copy.projectId);assert.equal((await f.repo.list()).length,3);
 assert.equal(copy.productionHistory.at(-1).sourceProjectId,'song');assert.equal(copy.productionHistory.at(-1).sourceSessionId,before.songVersions.sessions[0].id);
 assert.equal(copy.productionHistory.at(-1).sourceDayId,before.songVersions.days[0].id);
});
test('lyrics retry refuses a tampered acknowledged-result signature without writing another edit',async()=>{
 const f=await fixture();f.lose();await f.check(f.lyrics());const saved=await f.repo.get('song');
 const marker=[...f.pending.values()].find(m=>m.action==='lyrics-assignment');marker.resultKey='invalid';
 await f.restart();const retry=await f.lyrics();assert.equal(retry.ok,false);assert.match(retry.error,/pending-edit-content-changed/);
 assert.deepEqual(plain(await f.repo.get('song')),plain(saved));assert.equal(f.pending.has(marker.editId),true);
});
test('arrangement retry refuses changed WAV bytes, preserving its committed history and receipt',async()=>{
 const f=await fixture();f.lose();await f.check(f.step(-1,'b'));const saved=await f.repo.get('song');
 const good=f.binary.get('b');f.binary.set('b',{...good,blob:f.app.vocalWav([new Float32Array(800).fill(.4)],8000).blob});
 await f.restart();const retry=await f.step(-1,'b');assert.equal(retry.ok,false);assert.match(retry.error,/long-wav-corrupt-or-missing/);
 assert.deepEqual(plain(await f.repo.get('song')),plain(saved));assert.equal(f.pending.size,1);
});
test('material copy retry refuses tampered copy at the same revision and keeps source unchanged',async()=>{
 const f=await fixture();await f.check(f.app.materialCapture('song',{name:'Phrase',startTick:0,endTick:240}));
 const source=await f.repo.get('song'),submit=()=>f.app.materialCreate('song',source.materialLibrary[0].id,{bpm:120});
 f.lose();const first=await f.check(submit()),copy=await f.repo.get(first.project.projectId);
 copy.projectName='Changed at the same revision';await f.repo.put(copy);await f.restart();
 const retry=await submit();assert.equal(retry.ok,false);assert.match(retry.error,/material-copy-content-conflict/);
 assert.equal((await f.repo.list()).length,2);assert.deepEqual(plain(await f.repo.get('song')),plain(source));
});
