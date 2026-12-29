'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const plain=x=>JSON.parse(JSON.stringify(x));
function runtime(){
 const w={console,Date,Math,JSON,Intl,Blob,File,ArrayBuffer,DataView,Uint8Array,Float32Array,TextEncoder,TextDecoder,crypto:webcrypto,location:{hash:'#music-studio'},unescape,encodeURIComponent};
 w.window=w;
 for(const source of ['music-studio-midi.js','music-studio-midi-parser.js','music-studio-editor.js','music-studio-external-song-import.js','music-studio.js'])vm.runInNewContext(fs.readFileSync(source,'utf8'),w);
 return w;
}
async function fixture(){
 let w=runtime(),a=w.MusicStudio,lose=false,fail=false,lostReply=false;
 const p=a.makeProject({projectId:'source',projectName:'Original',midiData:{version:1,ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},totalTick:1920,tracks:[{id:'lead',part:'melody',channel:1,notes:[{id:'n',pitch:60,startTick:0,durationTicks:240,velocity:80}]}]}});
 const repo=a.memoryRepository([p]);repo.kind='indexeddb';
 const put=repo.compareAndPut.bind(repo),fork=repo.compareAndFork.bind(repo),pending=new Map();
 repo.pendingEdit=async id=>pending.get(id);repo.acknowledgeEdit=async id=>pending.delete(id);repo.acknowledgeFork=async(id,copyId)=>{if(pending.get(id)?.copyId===copyId)pending.delete(id)};
 function interrupt(){if(lose){lose=false;a.setRepository(a.memoryRepository([]));a.state.projects=[]}}
 repo.compareAndPut=async(item,baseline,guard,marker)=>{if(fail){fail=false;throw Error('precommit failure')}const r=await put(item,baseline,guard);if(marker)pending.set(marker.editId,plain(marker));interrupt();if(lostReply){lostReply=false;throw Error('lost reply')}return r};
 repo.compareAndFork=async(item,owner,baseline,guard,records,marker)=>{if(fail){fail=false;throw Error('precommit failure')}const r=await fork(item,owner,baseline,guard,records);if(marker)pending.set(marker.editId,plain(marker));interrupt();return r};
 async function attach(){a.setRepository(repo);a.state.projects=await repo.list();a.state.loaded=true;a.state.settings=a.defaultSettings()}
 await attach();assert.equal((await a.productionSessionSave('source','start','Studio')).ok,true);assert.equal((await a.productionDaySave('source','2026-12-28','Duplication')).ok,true);await attach();
 const midiData=plain(p.midiData),source=await repo.get('source');
 const midiFile=new File([w.MusicStudioMidi.createMidiFile(midiData).bytes],'own-fixture.mid',{type:'audio/midi'});
 const form={elements:Object.fromEntries(Object.entries({projectName:'Form song',songTitle:'New',purpose:'',bpm:'120',timeSignature:'4/4',key:'',status:'draft',productionNotes:''}).map(([name,value])=>[name,{value}]))};
 return {repo,pending,source,lose:()=>{lose=true},fail:()=>{fail=true},lostReply:()=>{lostReply=true},restart:async()=>{w=runtime();a=w.MusicStudio;await attach()},submit:async (kind,control={})=>{
  if(kind==='ai')return await a.createAIProject({projectInput:{projectName:'New AI song'},midiData});
  if(kind==='test')return await a.createMidiTestProject();
  if(kind==='external')return (await a.importExternalSongFile(midiFile)).project;
  if(kind==='duplicate')return (await a.duplicateProject('source')).project;
  if(kind==='json')return (await a.importText(JSON.stringify(source),control)).project;
  if(kind==='json-no-collision')return (await a.importText(JSON.stringify(a.makeProject({projectId:'incoming',projectName:'Imported song',midiData},'2026-12-28T12:00:00.000Z')))).project;
  if(kind==='form'){w.document={querySelector:selector=>selector==='#musicProjectForm'?form:null};return (await a.submitCreate())?.project}
 }};
}
for(const kind of ['ai','test','external','duplicate','form','json','json-no-collision'])test('create '+kind+' after interrupted acknowledgement opens the same durable project, then allows a distinct creation',async()=>{
 const f=await fixture();f.fail();await f.submit(kind).catch(()=>null);assert.equal((await f.repo.list()).length,1);
 await f.restart();f.lose();const first=await f.submit(kind);const all=await f.repo.list(),saved=all.find(p=>p.projectId!=='source');assert.ok(saved);assert.equal(all.length,2);
 if(first)assert.equal(first.projectId,saved.projectId);
 await f.restart();const retry=await f.submit(kind);assert.equal((await f.repo.list()).length,2,'no duplicate durable project after retry');
 if(retry)assert.equal(retry.projectId,saved.projectId);
 assert.deepEqual(plain(await f.repo.get(saved.projectId)),plain(saved));assert.deepEqual(plain(await f.repo.get('source')),plain(f.source));
 await f.restart();const again=await f.submit(kind);assert.equal((await f.repo.list()).length,3);if(again)assert.notEqual(again.projectId,saved.projectId);
 if(kind==='json'){assert.deepEqual(plain(saved.productionHistory),plain(f.source.productionHistory));assert.deepEqual(plain(saved.songVersions.sessions),plain(f.source.songVersions.sessions));assert.deepEqual(plain(saved.songVersions.days),plain(f.source.songVersions.days))}
 if(kind==='json-no-collision')assert.equal(saved.projectId,'incoming');
 if(kind==='duplicate'){assert.equal(saved.productionHistory.at(-1).sourceProjectId,'source');assert.deepEqual(plain(saved.songVersions.sessions),plain(f.source.songVersions.sessions));assert.deepEqual(plain(saved.songVersions.days),plain(f.source.songVersions.days))}
});
test('a changed copy at the original revision cannot be mistaken for the committed result',async()=>{
 const f=await fixture();f.lose();await f.submit('ai');const saved=(await f.repo.list()).find(p=>p.projectId!=='source');
 await f.repo.put({...saved,projectName:'Modified without advancing revision'});
 await f.restart();await assert.rejects(f.submit('ai'),/project-publication-content-conflict/);
 assert.equal((await f.repo.list()).length,2);assert.equal((await f.repo.get(saved.projectId)).projectName,'Modified without advancing revision');
});
test('an advanced copy with the exact original receipt is reopened without overwriting later edits',async()=>{
 const f=await fixture();f.lose();await f.submit('ai');const saved=(await f.repo.list()).find(p=>p.projectId!=='source');
 const changed={...saved,projectName:'Later edit',revision:saved.revision+1};
 await f.repo.put(changed);await f.restart();const retry=await f.submit('ai');
 assert.equal(retry.projectId,saved.projectId);assert.equal(retry.projectName,'Later edit');assert.equal((await f.repo.list()).length,2);
 assert.equal((await f.repo.get(saved.projectId)).projectName,'Later edit');
});

test('lost JSON transaction reply confirms the exact copy without changing imported production history',async()=>{
 const f=await fixture();f.lostReply();const copy=await f.submit('json');
 assert.ok(copy.projectId!=='source');assert.equal((await f.repo.list()).length,2);
 assert.deepEqual(plain(copy.productionHistory),plain(f.source.productionHistory));assert.equal(f.pending.size,0);
});
test('a later edit to an unacknowledged JSON import is not overwritten or duplicated',async()=>{
 const f=await fixture();f.lose();await f.submit('json');const saved=(await f.repo.list()).find(p=>p.projectId!=='source');
 const altered={...saved,revision:saved.revision+1,projectName:'Later edit'};await f.repo.put(altered);
 await f.restart();await assert.rejects(f.submit('json'),/project-import-content-conflict/);
 assert.equal((await f.repo.list()).length,2);assert.deepEqual(plain(await f.repo.get(saved.projectId)),plain(altered));
 assert.deepEqual(plain(await f.repo.get('source')),plain(f.source));
});

test('JSON import interrupted during publication retains the receipt until successful re-entry',async()=>{
 const f=await fixture();
 const first=await f.submit('json',{afterPublish:()=>{throw Error('view interrupted')}});
 assert.ok(first.projectId!=='source');assert.equal(f.pending.size,1);
 await f.restart();let shown;
 const retry=await f.submit('json',{afterPublish:result=>{shown=result.project.projectId}});
 assert.equal(shown,first.projectId);assert.equal(retry.projectId,first.projectId);
 assert.equal((await f.repo.list()).length,2);assert.equal(f.pending.size,0);
});
