'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const plain=x=>JSON.parse(JSON.stringify(x));
function fixture(){const w={console,Date,Math,JSON,Intl,Blob,ArrayBuffer,DataView,Uint8Array,Float32Array,crypto:webcrypto,location:{hash:'#music-studio'}};w.window=w;vm.runInNewContext(fs.readFileSync('music-studio.js','utf8'),w);const a=w.MusicStudio,p=a.makeProject({projectId:'song',projectName:'Song',productionNotes:'before',midiData:{ppq:480,tracks:[{id:'piano',notes:[{id:'n',pitch:60,velocity:80,startTick:0,durationTicks:480}]}]}}),repo=a.memoryRepository([p]);a.setRepository(repo);a.state.projects=[p];a.state.loaded=true;a.state.settings=a.defaultSettings();return{a,p,repo,w}}
async function edit(f,change){const p=await f.repo.get('song');change(p);p.revision++;await f.repo.put(p);f.a.state.projects=[p];return p}
test('explicit checkpoint → comparison → partial notes adoption → durable undo/redo; no source mutation',async()=>{
 const f=fixture(),{a,repo}=f;assert.equal((await a.versionSave('song','First')).ok,true);const p=await edit(f,p=>{p.productionNotes='after';p.songTitle='Keep';p.midiData.tracks[0].notes[0].pitch=67});const before=JSON.stringify(p),c=p.songVersions.checkpoints[0];
 const preview=a.versionPreview('song',c.id,['notes']);assert.equal(preview.ok,true,preview.error);assert.equal(JSON.stringify(await repo.get('song')),before);assert.equal((await a.versionApply('song')).ok,true);
 let saved=await repo.get('song');assert.equal(saved.productionNotes,'before');assert.equal(saved.songTitle,'Keep');assert.equal(saved.midiData.tracks[0].notes[0].pitch,67);assert.equal(saved.songVersions.checkpoints.length,1);
 assert.equal((await a.versionUndoRedo('song',-1)).ok,true);assert.equal((await repo.get('song')).productionNotes,'after');assert.equal((await a.versionUndoRedo('song',1)).ok,true);assert.equal((await repo.get('song')).productionNotes,'before');assert.equal(a.validateProject(await repo.get('song')).valid,true);
});
test('abandoned redo operations remain retained; subsequent unrelated edits block destructive undo',async()=>{const f=fixture(),{a}=f;await a.versionSave('song','A');await edit(f,p=>p.productionNotes='B');let p=await f.repo.get('song'),id=p.songVersions.checkpoints[0].id;a.versionPreview('song',id,['notes']);await a.versionApply('song');await a.versionUndoRedo('song',-1);a.versionPreview('song',id,['notes']);await a.versionApply('song');p=await f.repo.get('song');assert.equal(p.songVersions.operations.length,2);assert.equal(p.songVersions.path.length,1);await edit(f,p=>p.songTitle='new work');const result=await a.versionUndoRedo('song',-1);assert.equal(result.ok,false);assert.match(result.error,/history-conflict/);assert.equal((await f.repo.get('song')).songTitle,'new work')});
test('MIDI/chords/lyrics/AI move as a dependency bundle; mismatched audio cannot be combined silently',()=>{const{a,p}=fixture();const x=a.versionCapture(p,'Old');x.midiData.tracks[0].notes[0].pitch=65;x.productionNotes='Keep';x.audioAssets=[{assetId:'missing'}];const id=x.songVersions.checkpoints[0].id;assert.throws(()=>a.versionCompose(x,id,['music']),/together/);const next=a.versionCompose(x,id,['music','audio']);assert.equal(next.midiData.tracks[0].notes[0].pitch,60);assert.equal(next.productionNotes,'Keep');assert.deepEqual(plain(next.audioAssets),[])});
test('quota/cancellation/dirty input/storage conflict/stale and tampered preview preserve stored songs',async()=>{for(const mode of ['quota','cancel','dirty','storage','stale','tamper']){const f=fixture(),{a,repo}=f;await a.versionSave('song','A');await edit(f,p=>p.productionNotes='B');const p=await repo.get('song');a.versionPreview('song',p.songVersions.checkpoints[0].id,['notes']);const baseline=JSON.stringify(await repo.get('song'));
 if(mode==='quota')repo.compareAndPut=async()=>{throw Error('QuotaExceededError')};if(mode==='cancel')a.versionCancel();if(mode==='dirty')a.state.dirty=true;if(mode==='storage')await repo.put({...p,songTitle:'other tab'});if(mode==='stale')a.state.projects[0].songTitle='in place';if(mode==='tamper')a.versionPanel.preview.groups=['details'];
 const expected=mode==='storage'?JSON.stringify(await repo.get('song')):baseline,result=await a.versionApply('song');assert.equal(result.ok,false,mode);assert.equal(JSON.stringify(await repo.get('song')),expected,mode)}});
test('flat snapshots survive JSON import and additive Backup restore with collision, then remain editable',async()=>{const f=fixture(),{a,repo}=f;await a.versionSave('song','A');await edit(f,p=>p.productionNotes='B');let p=await repo.get('song');a.versionPreview('song',p.songVersions.checkpoints[0].id,['notes']);await a.versionApply('song');const backup=a.backupObject();const r=await a.restoreBackup(backup,{settings:false});assert.equal(r.ok,true,r.message);let copy=(await repo.list()).find(x=>x.projectId!=='song');assert.equal(a.validateProject(copy).valid,true);assert.equal(copy.songVersions.checkpoints[0].snapshot.projectId,copy.projectId);assert.equal((await a.versionUndoRedo(copy.projectId,-1)).ok,true);const imp=await a.importText(JSON.stringify(await repo.get('song')));assert.equal(imp.ok,true,imp.message);assert.equal(a.validateProject(imp.project).valid,true);assert.equal((await a.versionUndoRedo(imp.project.projectId,-1)).ok,true)});
test('malformed recursive snapshots, duplicate identities, MIDI corruption and capacity limits fail closed',()=>{const{a,p}=fixture();assert.equal(a.validateProject(p).valid,true);let x=a.versionCapture(p,'<A>');const c=x.songVersions.checkpoints[0];c.snapshot.songVersions={};assert.equal(a.validateProject(x).valid,false);x=a.versionCapture(p,'A');x.songVersions.checkpoints[0].snapshot.midiData.tracks[0].notes[0].pitch=200;assert.equal(a.validateProject(x).valid,false);x=a.versionCapture(p,'A');x.songVersions.checkpoints.push(plain(x.songVersions.checkpoints[0]));assert.equal(a.validateProject(x).valid,false);x=p;for(let i=0;i<32;i++)x=a.versionCapture(x,'V'+i);assert.throws(()=>a.versionCapture(x,'overflow'),/capacity/);assert.throws(()=>a.versionCapture(p,' '),/name/);assert.throws(()=>a.versionStep(p,-1),/boundary/);assert.match(a.versionView(a.versionCapture(p,'<script>')),/&lt;script&gt;/)});
test('storage estimate is preflight only; insufficient or aborted estimates cannot publish',async()=>{const f=fixture();f.w.navigator={storage:{estimate:async()=>({quota:100,usage:99})}};let result=await f.a.versionSave('song','A');assert.equal(result.ok,false);assert.match(result.error,/insufficient-storage/);assert.equal((await f.repo.get('song')).songVersions,undefined);const c=new AbortController();c.abort();result=await f.a.versionSave('song','A',{signal:c.signal});assert.equal(result.ok,false);assert.equal((await f.repo.get('song')).songVersions,undefined)});
test('selection edits invalidate the prior adoption proof and the view retains checked choices',async()=>{const f=fixture(),{a,repo}=f;await a.versionSave('song','A');await edit(f,p=>p.productionNotes='B');const p=await repo.get('song'),id=p.songVersions.checkpoints[0].id;assert.equal(a.versionPreview('song',id,['notes']).ok,true);assert.match(a.versionView(p),/value="notes" checked/);assert.match(a.versionView(p),/制作メモ/);const before=JSON.stringify(await repo.get('song'));a.versionSelectionChanged({currentTarget:{elements:{checkpointId:{value:id}},querySelectorAll:()=>[{value:'details'}]}},'song');assert.equal(a.versionPanel.preview,null);assert.match(a.versionView(p),/value="details" checked/);assert.equal((await a.versionApply('song')).ok,false);assert.equal(JSON.stringify(await repo.get('song')),before)});
test('AI A/B/C music adoption binds the immutable history snapshot and remains valid after restore/undo/redo',async()=>{const f=fixture(),{a,p,repo,w}=f;vm.runInNewContext(fs.readFileSync('music-studio-ai-workflow.js','utf8'),w);const ai=w.MusicStudioAIWorkflow;p.aiWorkspace=ai.createWorkspace(p);ai.createCandidateSet(p.aiWorkspace,'chord',{},[{chords:['C','F','G']},{chords:['C','Am','F']},{chords:['C','Dm','G']}]);await repo.put(p);a.state.projects=[p];assert.equal((await a.versionSave('song','AI original')).ok,true);let current=await repo.get('song');const id=current.songVersions.checkpoints[0].id,originalCandidates=plain(current.aiWorkspace.candidateSets);current.midiData.tracks[0].notes[0].pitch=67;current.aiWorkspace.candidateSets[0].candidates[0].value.chords=['Dm'];current.productionNotes='Retain notes';current.revision++;current.aiWorkspace.baseRevision=current.revision;await repo.put(current);a.state.projects=[current];const preview=a.versionPreview('song',id,['music','audio']);assert.equal(preview.ok,true,preview.error);const adopted=await a.versionApply('song');assert.equal(adopted.ok,true,adopted.error);assert.equal(adopted.project.productionNotes,'Retain notes');assert.deepEqual(plain(adopted.project.aiWorkspace.candidateSets),originalCandidates);assert.equal(a.validateProject(adopted.project).valid,true);for(const snapshot of a.versionSnapshots(adopted.project)){assert.equal(snapshot.aiWorkspace.baseRevision,snapshot.revision);assert.equal(a.validateProject(snapshot).valid,true)}const restored=await a.restoreBackup(a.backupObject(),{settings:false});assert.equal(restored.ok,true,restored.message);const copy=(await repo.list()).find(p=>p.projectId!=='song');assert.equal((await a.versionUndoRedo(copy.projectId,-1)).ok,true);assert.equal((await repo.get(copy.projectId)).midiData.tracks[0].notes[0].pitch,67);assert.equal((await a.versionUndoRedo(copy.projectId,1)).ok,true);assert.equal((await repo.get(copy.projectId)).midiData.tracks[0].notes[0].pitch,60);assert.deepEqual(plain((await repo.get(copy.projectId)).aiWorkspace.candidateSets),originalCandidates)});
function meter(f){vm.runInNewContext(fs.readFileSync('music-studio-meter-map.js','utf8'),f.w)}
test('track and measure adoption composes two versions, preserving other notes and tracks through restore/undo/redo',async()=>{
 const f=fixture();meter(f);const{a,p,repo}=f;p.midiData.tracks.push({id:'bass',notes:[{id:'b',pitch:40,velocity:70,startTick:0,durationTicks:480}]});p.midiData.tracks[0].notes.push({id:'later',pitch:64,velocity:70,startTick:1920,durationTicks:480});await repo.put(p);a.state.projects=[p];await a.versionSave('song','First');await edit(f,p=>{p.midiData.tracks[0].notes[0].pitch=72;p.midiData.tracks[0].notes[1].pitch=77;p.midiData.tracks[1].notes[0].pitch=45});let x=await repo.get('song'),id=x.songVersions.checkpoints[0].id;
 const result=a.versionPreview('song',id,['music'],{trackId:'piano',startMeasure:1,endMeasure:1});assert.equal(result.ok,true,result.error);assert.equal(result.preview.impact.adoptedNotes,1);assert.equal(result.preview.impact.retainedNotes,1);assert.match(a.versionView(x),/置換 1音符/);assert.equal((await a.versionApply('song')).ok,true);x=await repo.get('song');assert.equal(x.midiData.tracks[0].notes[0].pitch,60);assert.equal(x.midiData.tracks[0].notes[1].pitch,77);assert.equal(x.midiData.tracks[1].notes[0].pitch,45);assert.equal(x.songVersions.operations[0].scope.startMeasure,1);
 const restored=await a.restoreBackup(a.backupObject(),{settings:false});assert.equal(restored.ok,true,restored.message);const copy=(await repo.list()).find(p=>p.projectId!=='song');assert.equal((await a.versionUndoRedo(copy.projectId,-1)).ok,true);assert.equal((await repo.get(copy.projectId)).midiData.tracks[0].notes[0].pitch,72);assert.equal((await a.versionUndoRedo(copy.projectId,1)).ok,true);assert.equal((await repo.get(copy.projectId)).midiData.tracks[0].notes[0].pitch,60);
});
test('range adoption rejects linked dependencies, boundary notes, locks, identities and tampered selection without writes',()=>{
 for(const mode of ['boundary','lock','measure-lock','timeline','sound','lyrics','id','scope','track']){const f=fixture();meter(f);const{a,p}=f;const x=a.versionCapture(p,'A'),id=x.songVersions.checkpoints[0].id;x.midiData.tracks[0].notes[0].pitch=72;let scope={trackId:'piano',startMeasure:1,endMeasure:1};if(mode==='boundary')x.midiData.tracks[0].notes[0].durationTicks=2000;if(mode==='lock')x.midiData.tracks[0].notes[0].locked=true;if(mode==='measure-lock'){x.midiData.editor={lockedMeasures:[1]};x.songVersions.checkpoints[0].snapshot.midiData.editor={lockedMeasures:[1]}}if(mode==='timeline')x.midiData.ppq=960;if(mode==='sound')x.soundSelections=[{id:'changed'}];if(mode==='lyrics')x.lyrics=['new'];if(mode==='id')x.midiData.tracks[0].notes.push({id:'n',pitch:60,velocity:80,startTick:1920,durationTicks:480});if(mode==='scope')scope.endMeasure=0;if(mode==='track')scope.trackId='unknown';const before=JSON.stringify(x);assert.throws(()=>a.versionCompose(x,id,['music'],scope),/checkpoint-range/);assert.equal(JSON.stringify(x),before,mode)}
});
test('range uses exact mid-bar meter boundaries and keeps out-of-range notes',()=>{const f=fixture();meter(f);const{a,p}=f;p.midiData.timeSignatureMap=[{tick:960,numerator:3,denominator:4}];p.midiData.tracks[0].notes.push({id:'m2',pitch:62,velocity:80,startTick:960,durationTicks:480});let x=a.versionCapture(p,'A'),id=x.songVersions.checkpoints[0].id;x.midiData.tracks[0].notes[0].pitch=70;x.midiData.tracks[0].notes[1].pitch=75;const y=a.versionCompose(x,id,['music'],{trackId:'piano',startMeasure:2,endMeasure:2});assert.equal(y.midiData.tracks[0].notes[0].pitch,70);assert.equal(y.midiData.tracks[0].notes[1].pitch,62)});
test('historical-only missing binary accepts exact original bytes, rejects mismatch/cancel/quota, retries without replacing existing bytes',async()=>{
 for(const mode of ['success','mismatch','cancel','quota']){const f=fixture(),{a,p,repo}=f,blob=new Blob([new Uint8Array([1,2,3,4])]),hashes=[Buffer.from(await webcrypto.subtle.digest('SHA-256',await blob.arrayBuffer())).toString('hex')],binary={format:'nova-reference-binary-v1',id:'old-original',name:'old.mid',size:4,type:'application/octet-stream',hashes};p.fileReferences=[{name:'old.mid',binary}];let x=a.versionCapture(p,'original');x.fileReferences=[];await repo.put(x);a.state.projects=[x];const records=new Map();repo.kind='indexeddb';repo.getLongWav=async id=>records.get(id);repo.putLongWav=async(next,record,baseline,guard)=>{guard();if(mode==='quota')throw Error('QuotaExceededError');if(JSON.stringify(await repo.get('song'))!==baseline)throw Error('storage-conflict');if(records.has(record.id))throw Error('duplicate');records.set(record.id,record);await repo.put(next)};const before=JSON.stringify(await repo.get('song')),signal={aborted:mode==='cancel'},result=await a.recoverMissingBinary('song',binary.id,mode==='mismatch'?new Blob([new Uint8Array([0,0,0,0])]):blob,{signal});
 if(mode!=='success'){assert.equal(result.ok,false,mode);assert.equal(JSON.stringify(await repo.get('song')),before);assert.equal(records.size,0)}else{assert.equal(result.ok,true,result.error);assert.equal((await repo.get('song')).songVersions.edits.at(-1).source,'dependency-recovery');assert.equal(JSON.stringify((await repo.get('song')).songVersions.checkpoints),JSON.stringify(x.songVersions.checkpoints));assert.deepEqual(Array.from(new Uint8Array(await records.get(binary.id).blob.arrayBuffer())),[1,2,3,4]);const again=await a.recoverMissingBinary('song',binary.id,blob);assert.equal(again.ok,true);assert.equal(again.alreadyPresent,true);assert.equal(records.size,1)}}
});
test('saved non-overlapping measure-lock state permits range adoption; actual overlapping protection rejects it',()=>{const f=fixture();meter(f);for(const file of ['music-studio-editor.js','music-studio-measure-locks.js'])vm.runInNewContext(fs.readFileSync(file,'utf8'),f.w);const{a,p,w}=f;p.midiData.timeSignature={numerator:4,denominator:4};const session=w.MusicStudioMeasureLocks.createSession(p,w.MusicStudioEditor);p.midiData=plain(session.midiData);w.MusicStudioMeasureLocks.addRangeLock(session,w.MusicStudioEditor,{trackId:'piano',startTick:1920,endTick:3840});p.midiData=plain(session.midiData);let x=a.versionCapture(p,'Protected elsewhere'),id=x.songVersions.checkpoints[0].id;x.midiData.tracks.find(t=>t.id==='piano').notes[0].pitch=72;const y=a.versionCompose(x,id,['music'],{trackId:'piano',startMeasure:1,endMeasure:1});assert.equal(y.midiData.tracks.find(t=>t.id==='piano').notes[0].pitch,60);assert.throws(()=>a.versionCompose(x,id,['music'],{trackId:'piano',startMeasure:2,endMeasure:2}),/measure-lock/)});
test('unchanged unassigned lyric versions and harmonic context permit MIDI range adoption without losing texts',async()=>{
 const f=fixture();meter(f);const{a,p,repo}=f;p.lyrics={versions:[{id:'lyric-a',text:'保持する歌詞'}],activeVersionId:'lyric-a'};p.chordProgressions=[{id:'chords',chords:['C','F','G']}];await repo.put(p);a.state.projects=[p];assert.equal((await a.versionSave('song','Text and chords')).ok,true);await edit(f,p=>p.midiData.tracks[0].notes[0].pitch=72);const current=await repo.get('song'),id=current.songVersions.checkpoints[0].id;const r=a.versionPreview('song',id,['music'],{trackId:'piano',startMeasure:1,endMeasure:1});assert.equal(r.ok,true,r.error);assert.ok(r.preview.impact.retainedDependencies.includes('lyrics'));assert.equal((await a.versionApply('song')).ok,true);let saved=await repo.get('song');assert.deepEqual(plain(saved.lyrics),plain(p.lyrics));assert.deepEqual(plain(saved.chordProgressions),plain(p.chordProgressions));assert.equal(saved.midiData.tracks[0].notes[0].pitch,60);assert.equal((await a.versionUndoRedo('song',-1)).ok,true);assert.equal((await a.versionUndoRedo('song',1)).ok,true);assert.equal((await a.restoreBackup(a.backupObject(),{settings:false})).ok,true);const copy=(await repo.list()).find(p=>p.projectId!=='song');assert.deepEqual(plain(copy.lyrics),plain(p.lyrics));assert.equal((await a.versionUndoRedo(copy.projectId,-1)).ok,true);
});
test('dependency byte inspection exposes historical missing/corrupt/legacy sources, then exact repair verifies without song writes',async()=>{
 const f=fixture(),{a,p,repo}=f,blob=new Blob(['original bytes']),hashes=[Buffer.from(await webcrypto.subtle.digest('SHA-256',await blob.arrayBuffer())).toString('hex')],binary={format:'nova-reference-binary-v1',id:'original',name:'source.mid',size:blob.size,type:'audio/midi',hashes};p.fileReferences=[{name:'source.mid',binary}];let x=a.versionCapture(p,'Source');x.fileReferences=[];await repo.put(x);a.state.projects=[x];const records=new Map();repo.getLongWav=async id=>records.get(id);const baseline=JSON.stringify(await repo.get('song'));let r=await a.inspectStoredDependencies('song');assert.equal(r.ok,true,r.error);assert.equal(r.report.rows[0].status,'missing');assert.match(r.report.rows[0].locations[0],/history/);assert.match(a.binaryRecoveryView(x),/欠落/);assert.equal(JSON.stringify(await repo.get('song')),baseline);
 records.set(binary.id,{blob:new Blob(['incorrect byte']),hashes});r=await a.inspectStoredDependencies('song');assert.equal(r.report.rows[0].status,'corrupt');records.set(binary.id,{blob,hashes});r=await a.inspectStoredDependencies('song');assert.equal(r.report.rows[0].status,'verified');assert.match(a.binaryRecoveryView(x),/<details class="music-project-details" open>/);assert.equal(JSON.stringify(await repo.get('song')),baseline);
 x.fileReferences=[{name:'legacy.wav'}];await repo.put(x);a.state.projects=[x];r=await a.inspectStoredDependencies('song');assert.equal(r.ok,true,r.error);assert.ok(r.report.rows.some(r=>r.status==='unverified-legacy'));assert.ok(r.report.rows.some(r=>r.status==='verified'));assert.match(a.binaryRecoveryView(x),/旧参照/);
});
test('dependency inspection refuses cancelled/stale scans and flags conflicting historical identities',async()=>{
 const f=fixture(),{a,p,repo}=f,hashes=['a'.repeat(64)],binary={format:'nova-reference-binary-v1',id:'same',name:'a.mid',size:4,type:'audio/midi',hashes};p.fileReferences=[{name:'a.mid',binary}];let x=a.versionCapture(p,'A');x.fileReferences[0].binary.hashes=['b'.repeat(64)];await repo.put(x);a.state.projects=[x];repo.getLongWav=async()=>{throw Error('must not read ambiguous identity')};let r=await a.inspectStoredDependencies('song');assert.equal(r.ok,true,r.error);assert.equal(r.report.rows[0].status,'identity-conflict');const c=new AbortController();c.abort();r=await a.inspectStoredDependencies('song',{signal:c.signal});assert.equal(r.ok,false);assert.doesNotMatch(a.binaryRecoveryView(x),/Checked（照合日時）/);
 x.fileReferences=[];await repo.put(x);a.state.projects=[x];repo.getLongWav=async()=>{a.cancelArchiveTransfer();return null};r=await a.inspectStoredDependencies('song');assert.equal(r.ok,false);assert.match(r.error,/stale/);assert.doesNotMatch(a.binaryRecoveryView(x),/Checked（照合日時）/);
});
test('legacy references do not block exact recovery of an authenticated historical dependency',async()=>{
 const f=fixture(),{a,p,repo}=f,blob=new Blob(['MID!']),hashes=[Buffer.from(await webcrypto.subtle.digest('SHA-256',await blob.arrayBuffer())).toString('hex')],binary={format:'nova-reference-binary-v1',id:'historical',name:'old.mid',size:4,type:'audio/midi',hashes};p.fileReferences=[{name:'legacy.wav'},{name:'old.mid',binary}];let x=a.versionCapture(p,'Legacy');x.fileReferences=[{name:'legacy.wav'}];await repo.put(x);a.state.projects=[x];const records=new Map();repo.kind='indexeddb';repo.getLongWav=async id=>records.get(id);repo.putLongWav=async(next,record,baseline,guard)=>{guard();assert.equal(JSON.stringify(await repo.get('song')),baseline);records.set(record.id,record);await repo.put(next)};const before=plain(x);const result=await a.recoverMissingBinary('song',binary.id,blob);assert.equal(result.ok,true,result.error);assert.deepEqual(plain(result.project.fileReferences),before.fileReferences);assert.deepEqual(plain(result.project.songVersions.checkpoints),before.songVersions.checkpoints);assert.equal(result.project.songVersions.edits.at(-1).source,'dependency-recovery');const scan=await a.inspectStoredDependencies('song');assert.equal(scan.ok,true,scan.error);assert.ok(scan.report.rows.some(r=>r.status==='verified'));assert.ok(scan.report.rows.some(r=>r.status==='unverified-legacy'));assert.match(a.binaryRecoveryView(result.project),/name="recoveryFile"/);const retry=await a.recoverMissingBinary('song',binary.id,blob);assert.equal(retry.alreadyPresent,true);assert.equal(records.size,1);
});
test('dependency inspection rejects a concurrent persisted change even when in-memory state is unchanged',async()=>{const f=fixture();f.repo.getLongWav=async()=>null;await f.repo.put({...f.p,songTitle:'other tab'});const result=await f.a.inspectStoredDependencies('song');assert.equal(result.ok,false);assert.match(result.error,/storage-conflict/);assert.doesNotMatch(f.a.binaryRecoveryView(f.p),/Checked（照合日時）/)});
test('finished lifecycle: freeze MIDI/AI/export metadata, search, fork without overwriting, retain sessions through backup',async()=>{
 const f=fixture(),{a,repo}=f;
 assert.equal((await a.productionSessionSave('song','start','制作初日')).ok,true);
 assert.equal((await a.versionSave('song','完成版 <1>',{kind:'finished'})).ok,true);
 let p=await repo.get('song'),c=p.songVersions.checkpoints[0],snapshot=JSON.stringify(c.snapshot);
 assert.equal(c.sessionId,p.songVersions.sessions[0].id);assert.equal(a.finishedVersions(p,'完成版').length,1);assert.equal(a.finishedVersions(p,'absent').length,0);
 await edit(f,p=>{p.productionNotes='New work';p.midiData.tracks[0].notes[0].pitch=72});
 assert.equal((await a.productionSessionSave('song','finish','編集を完了')).ok,true);
 const baseline=JSON.stringify(await repo.get('song')),r=await a.finishedOpen('song',c.id);assert.equal(r.ok,true,r.error);assert.notEqual(r.project.projectId,'song');assert.equal(JSON.stringify(await repo.get('song')),baseline);assert.equal(r.project.midiData.tracks[0].notes[0].pitch,60);assert.equal(r.project.songVersions.fork.checkpointId,c.id);
 assert.equal(JSON.stringify((await repo.get('song')).songVersions.checkpoints[0].snapshot),snapshot);
 assert.equal((await a.restoreBackup(a.backupObject(),{settings:false})).ok,true);const restored=(await repo.list()).filter(p=>p.projectId!=='song'&&p.projectId!==r.project.projectId);assert.equal(restored.length,2);for(const p of restored){assert.equal(a.validateProject(p).valid,true);assert.equal(a.finishedVersions(p).length,1);assert.equal(p.songVersions.sessions[0].endNote,'編集を完了')}
 assert.match(a.productionHistoryView(await repo.get('song')),/完成版 &lt;1&gt;/);
});
test('finished publication rejects missing dependency, cancellation, dirty state, quota, source races and destination collision',async()=>{
 for(const mode of ['quota','cancel','dirty','source','collision','dependency']){const f=fixture(),a=f.a;let repo=f.repo;assert.equal((await a.versionSave('song','Final',{kind:'finished'})).ok,true);const p=await repo.get('song'),id=p.songVersions.checkpoints[0].id,baseline=JSON.stringify(p);if(mode==='quota')repo.compareAndFork=async()=>{throw Error('QuotaExceededError')};if(mode==='dirty')a.state.dirty=true;if(mode==='source')await repo.put({...p,songTitle:'Other tab'});if(mode==='collision')repo.compareAndFork=async(next,source,baseline,guard)=>{await repo.put({...next,songTitle:'Existing destination'});throw Error('destination collision')};if(mode==='dependency'){p.songVersions.checkpoints[0].snapshot.fileReferences=[{name:'missing.wav'}];repo=a.memoryRepository([p]);a.setRepository(repo);a.state.projects=[p]};const signal={aborted:mode==='cancel'};const r=await a.finishedOpen('song',id,{signal});assert.equal(r.ok,false,mode);if(!['source','dependency'].includes(mode))assert.equal(JSON.stringify(await repo.get('song')),baseline,mode)}
});
test('production sessions reject invalid chronology, duplicate/open sessions and oversized notes; resume after reload',async()=>{
 const f=fixture(),{a,repo}=f;assert.equal((await a.productionSessionSave('song','finish','')).ok,false);assert.equal((await a.productionSessionSave('song','start','日次記録')).ok,true);let p=await repo.get('song');assert.equal((await a.productionSessionSave('song','start','重複')).ok,false);assert.equal((await a.productionSessionSave('song','finish','x'.repeat(2001))).ok,false);
 a.state.projects=[plain(await repo.get('song'))];assert.equal((await a.productionSessionSave('song','finish','再起動後の記録')).ok,true);p=await repo.get('song');assert.equal(p.songVersions.sessions[0].endNote,'再起動後の記録');p.songVersions.sessions[0].endedAt='2000-01-01T00:00:00Z';assert.equal(a.validateProject(p).valid,false);
});
test('working checkpoints remain compatible; malformed finished types and broken session provenance are blocked',()=>{const{a,p}=fixture();let x=a.versionCapture(p,'Legacy');delete x.songVersions.checkpoints[0].kind;assert.equal(a.validateProject(x).valid,true);x.songVersions.checkpoints[0].kind='unknown';assert.equal(a.validateProject(x).valid,false);assert.throws(()=>a.versionCapture(p,'Bad','unknown'),/kind/);x=a.versionCapture(p,'Final','finished');x.songVersions.checkpoints[0].sessionId='missing';assert.equal(a.validateProject(x).valid,false)});
test('daily records append across sessions and restores without overwriting earlier notes; malformed dates and quota are refused',async()=>{const{a,repo}=fixture();assert.equal((await a.productionSessionSave('song','start','Initial note')).ok,true);assert.equal((await a.productionDaySave('song','2026-10-21','First record')).ok,true);assert.equal((await a.productionDaySave('song','2026-10-21','Second record')).ok,true);assert.equal((await a.productionSessionSave('song','finish','Finish note')).ok,true);const p=await repo.get('song');assert.equal(p.songVersions.days.length,2);assert.equal(p.songVersions.sessions[0].note,'Initial note');assert.equal(p.songVersions.sessions[0].endNote,'Finish note');assert.equal(p.songVersions.days[0].sessionId,p.songVersions.sessions[0].id);for(const day of ['2026-02-30','2026-13-01','invalid'])assert.equal((await a.productionDaySave('song',day,'Bad')).ok,false);const before=JSON.stringify(await repo.get('song'));repo.compareAndPut=async()=>{throw Error('QuotaExceededError')};assert.equal((await a.productionDaySave('song','2026-10-22','Failed')).ok,false);assert.equal(JSON.stringify(await repo.get('song')),before);assert.equal((await a.restoreBackup(a.backupObject(),{settings:false})).ok,true);const copy=(await repo.list()).find(p=>p.projectId!=='song');assert.deepEqual(plain(copy.songVersions.days),plain(p.songVersions.days))});
test('failed session/day saves keep typed drafts and isolate them from other projects',async()=>{const{a,repo}=fixture();const event=elements=>({preventDefault(){},currentTarget:{elements}});repo.compareAndPut=async()=>{throw Error('QuotaExceededError')};let r=await a.productionDaySubmit(event({productionDay:{value:'2026-10-21'},productionDayNote:{value:'Keep <daily draft>'}}),'song');assert.equal(r.ok,false);assert.match(a.productionHistoryView(await repo.get('song')),/Keep &lt;daily draft&gt;/);r=await a.productionSessionSubmit(event({sessionAction:{value:'start'},sessionNote:{value:'Keep session draft'}}),'song');assert.equal(r.ok,false);assert.match(a.productionHistoryView(await repo.get('song')),/Keep session draft/);const other=a.makeProject({projectId:'other',projectName:'Other'});assert.doesNotMatch(a.productionHistoryView(other),/Keep session draft|Keep &lt;daily draft&gt;/);assert.equal((await repo.get('song')).songVersions,undefined)});

test('checkpoint name and finished kind survive status repaint and persist as a real finished version',async()=>{
 const f=fixture(),fields={checkpointName:{value:'Final <name>'},checkpointKind:{value:'finished'}},event={preventDefault(){},currentTarget:{elements:fields}};
 f.a.versionCaptureChanged(event,'song');f.a.repaint();let html=f.a.versionView(f.p);
 assert.match(html,/value="Final &lt;name&gt;"/);assert.match(html,/<option value="finished" selected>/);
 const r=await f.a.versionSubmit(event,'song');assert.equal(r.ok,true,r.error);const p=await f.repo.get('song');assert.equal(p.songVersions.checkpoints[0].kind,'finished');assert.equal(f.a.finishedVersions(p).length,1);assert.equal(f.a.versionPanel.captureDraft,null);
 html=f.a.versionView(p);assert.match(html,/Open copy（元を保護して別曲として編集）/);
});
test('saving a checkpoint does not clear a new capture draft typed during the atomic write',async()=>{
 const f=fixture(),fields={checkpointName:{value:'First'},checkpointKind:{value:'finished'}},event={preventDefault(){},currentTarget:{elements:fields}},put=f.repo.compareAndPut;
 f.repo.compareAndPut=async(...args)=>{fields.checkpointName.value='Next';fields.checkpointKind.value='working';f.a.versionCaptureChanged(event,'song');return put(...args)};
 const r=await f.a.versionSubmit(event,'song');assert.equal(r.ok,true,r.error);assert.equal(f.a.versionPanel.captureDraft.name,'Next');assert.equal(f.a.versionPanel.captureDraft.kind,'working');assert.equal((await f.repo.get('song')).songVersions.checkpoints[0].kind,'finished');
});

test('checkpoint disclosure ignores detached toggle events after status repaint',()=>{
 const {a,p}=fixture();a.versionDisclosureChanged({open:true,isConnected:true});assert.equal(a.versionPanel.open,true);a.versionDisclosureChanged({open:false,isConnected:false});assert.equal(a.versionPanel.open,true);assert.match(a.versionView(p),/music-song-versions" open/);a.versionDisclosureChanged({open:false,isConnected:true});assert.equal(a.versionPanel.open,false);assert.match(a.versionView(p),/versionDisclosureChanged\(this\)/);
});
test('status repaint captures the live checkpoint disclosure before a queued toggle event',()=>{
 const {a,w}=fixture();w.document={querySelector:s=>s==='.music-song-versions'?{open:true}:null,querySelectorAll:()=>[]};a.versionPanel.open=false;a.repaint();assert.equal(a.versionPanel.open,true);w.document.querySelector=s=>s==='.music-song-versions'?{open:false}:null;a.repaint();assert.equal(a.versionPanel.open,false);
});

test('interactive project search matches initial listing for finished names, unrelated queries and normalized text',async()=>{
 const f=fixture();await f.a.versionSave('song','ＦＩＮＡＬ <mix>',{kind:'finished'});const p=await f.repo.get('song');p.songTitle='ＣＡＦＥ';await f.repo.put(p);f.a.state.projects=[p];f.a.state.loaded=true;let html='';f.w.document={querySelector:()=>({set innerHTML(value){html=value}})};
 for(const [query,count] of [['final',1],['cafe',1],['unrelated',0],['  ＦＩＮＡＬ  ',1],['',1]]){f.a.searchProjects(query);assert.equal(f.a.matchingProjects(query).length,count,query);assert.equal(html.includes('music-project-row'),count===1,query);assert.equal(f.a.listView().includes('music-project-row'),count===1,query)}
 assert.equal((await f.repo.get('song')).songVersions.checkpoints[0].name,'ＦＩＮＡＬ <mix>');
});

test('checkpoint audible A/B renders distinct selected PCM snapshots without saving and releases playback',async()=>{
 const f=fixture(),{a,repo,w}=f;delete f.p.midiData;const imported=a.pcmImport(f.p,{sampleRate:48000,channels:[Array.from({length:2400},(_,i)=>.15*Math.sin(i*.1))]},'Original');await repo.put(imported);a.state.projects=[imported];await a.versionSave('song','Original');
 let p=await repo.get('song');p.pcmMix.assets[0].original.channels[0]=p.pcmMix.assets[0].original.channels[0].map(x=>x*.5);p.revision++;await repo.put(p);a.state.projects=[p];const baseline=JSON.stringify(p);assert.equal(a.versionPreview('song',p.songVersions.checkpoints[0].id,['music','audio']).ok,true);
 const blobs=[],revoked=[],players=[];w.URL={createObjectURL(blob){blobs.push(blob);return 'blob:'+blobs.length},revokeObjectURL(url){revoked.push(url)}};w.Audio=class{constructor(url){this.url=url;players.push(this)}async play(){}pause(){this.paused=true}removeAttribute(){}load(){}};
 assert.match(a.versionView(p),/versionListen/);let r=await a.versionListen('song','A');assert.equal(r.ok,true,r.error);r=await a.versionListen('song','B');assert.equal(r.ok,true,r.error);
 const pcm=await Promise.all(blobs.map(async b=>a.pcmDecodeWav(await b.arrayBuffer())));assert.ok(Math.abs(pcm[1].channels[0][100])>Math.abs(pcm[0].channels[0][100])*1.9);assert.equal(players[0].paused,true);a.versionCancel();assert.equal(players[1].paused,true);assert.equal(revoked.length,2);assert.equal(JSON.stringify(await repo.get('song')),baseline);
});
test('checkpoint audition refuses stale storage, invalid sides, changed selection and missing binary without writes',async()=>{
 for(const mode of ['storage','selection','invalid','missing']){const {a,repo,w}=fixture();await a.versionSave('song','A');let p=await repo.get('song');p.productionNotes='Changed';p.revision++;await repo.put(p);a.state.projects=[p];a.versionPreview('song',p.songVersions.checkpoints[0].id,['notes']);
 if(mode==='storage')await repo.put({...p,productionNotes:'Other tab'});if(mode==='selection')a.versionPanel.preview.groups=['details'];if(mode==='missing'){delete w.MusicStudioAudio}const before=JSON.stringify(await repo.get('song'));const r=await a.versionListen('song',mode==='invalid'?'bad':'B');assert.equal(r.ok,false,mode);assert.equal(JSON.stringify(await repo.get('song')),before);assert.equal(a.versionPanel.busy,false)}
});
test('checkpoint cancellation during render prevents playback and leaves saved project unchanged',async()=>{
 const {a,repo,w}=fixture();await a.versionSave('song','A');let p=await repo.get('song');p.productionNotes='Changed';p.revision++;await repo.put(p);a.state.projects=[p];a.versionPreview('song',p.songVersions.checkpoints[0].id,['notes']);const before=JSON.stringify(p);let plays=0;
 w.MusicStudioAudio={async renderMidiStream(){a.versionCancel();return{sampleRate:48000,channels:2,frames:1,chunks:[]}}};w.Audio=class{play(){plays++}};const r=await a.versionListen('song','B');assert.equal(r.ok,false);assert.equal(plays,0);assert.equal(JSON.stringify(await repo.get('song')),before);
});
test('committed checkpoint actions preserve replacement storage and newer views',async()=>{
 for(const action of ['save','apply','undo','redo','fork','session','day'])for(const mode of ['repository','view','cancel']){
  const f=fixture(),{a,repo}=f;
  await a.versionSave('song','Original',{kind:'finished'});
  let p=await edit(f,p=>{p.productionNotes='edited'}),checkpoint=p.songVersions.checkpoints[0].id;
  if(['apply','undo','redo'].includes(action))a.versionPreview('song',checkpoint,['notes']);
  if(['undo','redo'].includes(action))await a.versionApply('song');
  if(action==='redo')await a.versionUndoRedo('song',-1);
  const replacement=a.makeProject({projectId:'other',projectName:'Other'}),other=a.memoryRepository([replacement]);
  const method=action==='fork'?'compareAndFork':'compareAndPut',original=repo[method].bind(repo);let expected;
  repo[method]=async(...args)=>{await original(...args);if(mode==='repository')a.setRepository(other);if(mode==='cancel')a.versionCancel();a.state.projects=[replacement];a.versionPanel.message='new context';expected=JSON.stringify(a.state.projects)};
  const result=await(action==='session'?a.productionSessionSave('song','start','Session'):action==='day'?a.productionDaySave('song','2026-11-07','Day'):action==='save'?a.versionSave('song','New'):action==='apply'?a.versionApply('song'):action==='fork'?a.finishedOpen('song',checkpoint):a.versionUndoRedo('song',action==='undo'?-1:1));
  assert.equal(result.ok,true,action+'/'+mode);assert.equal(result.committed,true);assert.equal(result.refreshPending,true);assert.equal(JSON.stringify(a.state.projects),expected);assert.equal(a.versionPanel.message,'new context');assert.ok(await repo.get(result.project.projectId));assert.equal((await other.list()).length,1);assert.equal(f.w.location.hash,'#music-studio');
 }
});

test('committed checkpoint preserves edits started after durable publication',async()=>{
 const {a,repo}=fixture(),cas=repo.compareAndPut.bind(repo);
 repo.compareAndPut=async(...args)=>{await cas(...args);a.state.dirty=true;a.state.midiEditor={projectId:'song',sentinel:'new edits'};a.versionPanel.message='editing'};
 const result=await a.versionSave('song','Committed');assert.equal(result.ok,true);assert.equal(result.committed,true);assert.equal(result.refreshPending,true);assert.equal(a.state.dirty,true);assert.equal(a.state.midiEditor.sentinel,'new edits');assert.equal(a.versionPanel.message,'editing');assert.equal((await repo.get('song')).songVersions.checkpoints.length,1);
});

test('finished snapshots cannot be rewritten or removed through repository writes',async()=>{
 const f=fixture();assert.equal((await f.a.versionSave('song','Finished',{kind:'finished'})).ok,true);
 const original=await f.repo.get('song'),baseline=JSON.stringify(original);
 for(const mode of ['put','compareAndPut'])for(const change of ['content','remove','kind','name']){
  const next=plain(original);const c=next.songVersions.checkpoints[0];
  if(change==='content')c.snapshot.productionNotes='overwritten';
  if(change==='remove')next.songVersions.checkpoints=[];
  if(change==='kind')c.kind='working';
  if(change==='name')c.name='overwritten';
  await assert.rejects(()=>f.repo[mode](next,baseline),/finished-snapshot-immutable/,mode+':'+change);
  assert.equal(JSON.stringify(await f.repo.get('song')),baseline);
 }
 const next=plain(original);next.productionNotes='normal working edit';next.revision++;
 await f.repo.compareAndPut(next,baseline);assert.equal((await f.repo.get('song')).productionNotes,next.productionNotes);
 assert.deepEqual(plain((await f.repo.get('song')).songVersions.checkpoints),plain(original.songVersions.checkpoints));
});

test('a durable but unacknowledged checkpoint Undo/Redo retries exactly once across restart, with adjacent history entries',async()=>{
 const f=fixture(),{repo}=f;let {a}=f;
 const pending=new Map(),put=repo.compareAndPut.bind(repo);let loseReply=false,stale=false;
 repo.pendingEdit=async id=>pending.get(id);
 repo.acknowledgeEdit=async id=>pending.delete(id);
 repo.compareAndPut=async(item,baseline,guard,marker)=>{
   const result=await put(item,baseline,guard);
   if(marker)pending.set(marker.editId,plain(marker));
   if(loseReply){stale=true;loseReply=false}
   return result;
 };
 assert.equal((await a.productionSessionSave('song','start','Session')).ok,true);
 assert.equal((await a.versionSave('song','A')).ok,true);
 await edit(f,p=>p.productionNotes='B');
 assert.equal((await a.versionSave('song','B')).ok,true);
 await edit(f,p=>p.productionNotes='C');
 let p=await repo.get('song');
 for(const checkpoint of [...p.songVersions.checkpoints].reverse()){
   assert.equal(a.versionPreview('song',checkpoint.id,['notes']).ok,true);
   assert.equal((await a.versionApply('song')).ok,true);
 }
 assert.equal((await repo.get('song')).songVersions.cursor,2);
 async function restart(){
   a=fixture().a;a.setRepository(repo);a.state.projects=await repo.list();a.state.loaded=true;
   stale=false;
 }
 async function round(direction,expectedCursor,expectedNotes){
   loseReply=true;
   const interrupted=await a.versionUndoRedo('song',direction,{reason:()=>stale});
   assert.equal(interrupted.ok,true,interrupted.error);assert.equal(interrupted.refreshPending,true);
   const saved=await repo.get('song');
   assert.equal(saved.songVersions.cursor,expectedCursor);assert.equal(saved.productionNotes,expectedNotes);
   assert.equal(pending.size,1);
   await restart();
   const retried=await a.versionUndoRedo('song',direction);
   assert.equal(retried.ok,true,retried.error);assert.equal(retried.alreadySaved,true);
   assert.deepEqual(plain(await repo.get('song')),plain(saved));assert.equal(pending.size,0);
   const intended=await a.versionUndoRedo('song',direction);
   assert.equal(intended.ok,true,intended.error);
   assert.equal((await repo.get('song')).songVersions.cursor,expectedCursor+direction);
   assert.equal(pending.size,0);
 }
 await round(-1,1,'B');
 await round(1,1,'B');
 p=await repo.get('song');assert.equal(p.productionNotes,'before');assert.equal(p.songVersions.cursor,2);
 assert.equal(p.specialSaveReceipts.filter(r=>r.action==='checkpoint-undo').length,2);
 assert.equal(p.specialSaveReceipts.filter(r=>r.action==='checkpoint-redo').length,2);
 assert.equal(a.validateProject(p).valid,true);
});

test('an audio checkpoint adoption can confirm its exact durable receipt after restart without advancing history',async()=>{
 const f=fixture(),{repo}=f;let {a}=f;
 const samples=Array.from({length:2400},(_,i)=>.15*Math.sin(i*.1));
 const imported=a.pcmImport(f.p,{sampleRate:48000,channels:[samples]},'Original audio');
 await repo.put(imported);a.state.projects=[imported];
 assert.equal((await a.productionSessionSave('song','start','Session')).ok,true);
 assert.equal((await a.productionDaySave('song','2026-12-28','Audio adoption')).ok,true);
 assert.equal((await a.versionSave('song','Original audio')).ok,true);
 const before=await repo.get('song'),id=before.songVersions.checkpoints[0].id;
 const modified=await edit(f,p=>{p.pcmMix.assets[0].original.channels[0]=samples.map(x=>x*.5);p.midiData.tracks[0].notes[0].pitch=65});
 const hash=async p=>Buffer.from(await webcrypto.subtle.digest('SHA-256',a.pcmEncodeWav(a.pcmRenderAsset(p.pcmMix.assets[0])))).toString('hex');
 const originalHash=await hash(before),differentHash=await hash(modified);assert.notEqual(originalHash,differentHash);
 assert.equal(a.versionPreview('song',id,['music','audio']).ok,true);
 const put=repo.compareAndPut.bind(repo);let stale=false;
 repo.compareAndPut=async(...args)=>{const r=await put(...args);stale=true;return r};
 const committed=await a.versionApply('song',{reason:()=>stale});assert.equal(committed.ok,true,committed.error);assert.equal(committed.refreshPending,true);repo.compareAndPut=put;
 const saved=await repo.get('song');assert.equal(await hash(saved),originalHash);assert.equal(saved.midiData.tracks[0].notes[0].pitch,60);
 a=fixture().a;a.setRepository(repo);a.state.projects=await repo.list();a.state.loaded=true;
 assert.equal(a.versionPreview('song',id,['music','audio']).ok,true);
 a.versionPanel.preview.groups=['notes'];const stalePreview=await a.versionApply('song');assert.equal(stalePreview.ok,false);assert.match(stalePreview.error,/checkpoint-preview-stale/);assert.deepEqual(plain(await repo.get('song')),plain(saved));
 assert.equal(a.versionPreview('song',id,['music','audio']).ok,true);
 const retried=await a.versionApply('song');assert.equal(retried.ok,true,retried.error);assert.equal(retried.alreadySaved,true);
 assert.deepEqual(plain(await repo.get('song')),plain(saved));assert.equal(await hash(await repo.get('song')),originalHash);
 assert.equal(saved.specialSaveReceipts.filter(r=>r.action==='checkpoint-adopt').length,1);
 assert.equal(a.versionPreview('song',id,['notes']).ok,false,'different no-change selection is not a saved adoption');
 assert.equal((await a.versionUndoRedo('song',-1)).ok,true);assert.equal(await hash(await repo.get('song')),differentHash);
 assert.equal((await a.versionUndoRedo('song',1)).ok,true);assert.equal(await hash(await repo.get('song')),originalHash);
 assert.equal(a.versionPreview('song',id,['music','audio']).ok,false,'later redo is not the original adoption');
});
