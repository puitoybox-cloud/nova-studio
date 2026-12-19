// Real IndexedDB checkpoints, historical-only binaries, additive restore and UI.
'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),{chromium}=require('playwright');
// A queued UI repaint may replace a panel between resolution and capture.
async function capturePanel(locator,options){for(let attempt=0;attempt<3;attempt++){try{return await locator.screenshot({...options,animations:'disabled'})}catch(error){if(attempt===2||!/not attached|detached/.test(error.message))throw error}}}
const root=path.resolve(__dirname,'..'),profile=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'nova-checkpoints-'));
const report={head:process.env.NOVA_TESTED_HEAD||null,completed:false,errors:[],external:[],viewports:[]};let browser;
const server=http.createServer((req,res)=>{const file=path.resolve(root,new URL(req.url,'http://localhost').pathname.slice(1)||'music-studio.html');if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){if(req.url==='/favicon.ico'){res.writeHead(204);return res.end()}res.writeHead(404);return res.end()}res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'application/octet-stream');fs.createReadStream(file).pipe(res)});
(async()=>{try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
 async function open(){browser=await chromium.launchPersistentContext(profile,{headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});const page=await browser.newPage();page.on('console',m=>{if(['error','warning'].includes(m.type()))report.errors.push(m.text())});page.on('pageerror',e=>report.errors.push(e.message));await page.route('**/*',r=>{if(r.request().url().startsWith(base+'/')||/^(blob:|data:)/.test(r.request().url()))return r.continue();report.external.push(r.request().url());return r.abort()});await page.goto(base+'/music-studio.html');await page.waitForFunction(()=>MusicStudio.state.loaded);return page}
 let page=await open();
 await page.evaluate(async()=>{const a=MusicStudio,repo=a.indexedDbRepository();a.setRepository(repo);let p=a.makeProject({projectId:'checkpoint-song',projectName:'Checkpoint song',productionNotes:'Original notes',midiData:{ppq:480,tracks:[{id:'piano',part:'melody',notes:[{id:'n',pitch:60,velocity:80,startTick:0,durationTicks:480}]}]}});p.aiWorkspace=MusicStudioAIWorkflow.createWorkspace(p);MusicStudioAIWorkflow.createCandidateSet(p.aiWorkspace,'chord',{},[{chords:['C','F','G']},{chords:['C','Am','F']},{chords:['C','Dm','G']}]);await repo.put(p);a.state.projects=[p];a.state.settings=a.defaultSettings();a.pcmOpen(p.projectId);const file=new Blob([a.pcmEncodeWav({sampleRate:48000,channels:[Array.from({length:4800},(_,i)=>.1*Math.sin(i*.1))]})],{type:'audio/wav'});file.name='existing-storage-fixture.wav';const r=await a.pcmImportLongFile(file,p.projectId);if(!r.ok)throw Error(r.error);a.openProject(p.projectId)});
 await page.locator('.music-song-versions > summary').click();await page.locator('[name=sessionNote]').fill('制作開始');await page.getByRole('button',{name:'Start session（作業を開始して記録）',exact:true}).click();await page.waitForFunction(()=>!MusicStudio.versionPanel.busy&&MusicStudio.state.projects[0]?.songVersions?.sessions?.length===1);await page.locator('[name=checkpointKind]').selectOption('finished');await page.evaluate(()=>MusicStudio.repaint());assert.equal(await page.locator('[name=checkpointKind]').inputValue(),'finished','repaint must retain finished kind');await page.locator('[name=checkpointName]').fill('Before edit');await page.evaluate(()=>MusicStudio.repaint());assert.equal(await page.locator('[name=checkpointName]').inputValue(),'Before edit','repaint must retain checkpoint name');await page.locator('.music-song-versions button').filter({hasText:'Create（'}).click();await page.waitForFunction(()=>MusicStudio.state.projects[0]?.songVersions?.checkpoints.length===1&&!MusicStudio.versionPanel.busy);assert.equal(await page.evaluate(()=>MusicStudio.state.projects[0].songVersions.checkpoints[0].kind),'finished');
 await page.evaluate(async()=>{const a=MusicStudio,r=a.indexedDbRepository(),p=await r.get('checkpoint-song');window.__originalBinary=p.longWavAssets[0].id;p.productionNotes='Edited notes';p.longWavAssets=[];p.revision++;p.aiWorkspace.baseRevision=p.revision;await r.put(p);a.state.projects=[p];a.openProject(p.projectId)});
 for(const width of [1440,1180,820,390]){
  await page.setViewportSize({width,height:820});await page.locator('.music-song-versions').evaluate(e=>e.open=true);await page.locator('[name=checkpointGroup][value=notes]').check();await page.locator('.music-song-versions button').filter({hasText:'Compare（'}).click();await page.waitForFunction(()=>MusicStudio.versionPanel.preview!==null);
  assert.equal(await page.locator('[name=checkpointGroup][value=notes]').isChecked(),true,'preview retains selected part');
  const overflow=await page.locator('.music-song-versions').evaluate(e=>e.scrollWidth>e.clientWidth+2);assert.equal(overflow,false,`checkpoint panel overflow ${width}`);await capturePanel(page.locator('.music-song-versions'),{path:`verification/music-checkpoint-${width}.png`});report.viewports.push({width,height:820,overflow});
 }
 await page.locator('.music-song-versions button').filter({hasText:'Adopt（'}).click();await page.waitForFunction(()=>!MusicStudio.versionPanel.busy&&MusicStudio.state.projects[0].productionNotes==='Original notes');
 const saved=await page.evaluate(async()=>{const a=MusicStudio,r=a.indexedDbRepository(),p=await r.get('checkpoint-song');if(p.songVersions.operations.length!==1||p.longWavAssets.length!==0)throw Error('partial adoption scope');return JSON.stringify(p)});
 await browser.close();page=await open();report.browserProcessRestart=true;
 report.restore=await page.evaluate(async saved=>{const a=MusicStudio,r=a.indexedDbRepository();a.setRepository(r);await a.refresh();const p=await r.get('checkpoint-song');if(JSON.stringify(p)!==saved)throw Error('restart changed song');let x=await a.versionUndoRedo(p.projectId,-1);if(!x.ok||x.project.productionNotes!=='Edited notes')throw Error('restart undo '+x.error);x=await a.versionUndoRedo(p.projectId,1);if(!x.ok)throw Error('restart redo '+x.error);a.state.settings=a.defaultSettings();Object.assign(a.state.settings.backup,{automaticEnabled:true,intervalHours:1,maxCopies:2});await r.putSettings(a.state.settings);const firstBackup=await a.runAutoBackupCheck('2026-11-01T00:00:00.000Z');if(!firstBackup.created)throw Error('baseline automatic backup '+firstBackup.reason);await r.putMidiHistory({id:'archive-export',projectId:p.projectId,filename:'retained.mid',createdAt:'2026-10-29'});await r.putMidiImportHistory({id:'archive-import',projectId:p.projectId,fileName:'source.mid',createdAt:'2026-10-29'});const original=JSON.stringify(await r.get(p.projectId)),automatic=await a.runAutoBackupCheck('2026-11-02T00:00:00.000Z');if(!automatic.created||!automatic.backup.archive)throw Error('history-only automatic backup '+automatic.reason);if((await a.runAutoBackupCheck('2026-11-03T00:00:00.000Z')).reason!=='unchanged')throw Error('unchanged histories duplicated backup');const archive=automatic.backup.archive;
  const head=new DataView(await archive.slice(0,12).arrayBuffer()),len=head.getUint32(8,true),manifest=JSON.parse(await archive.slice(12,12+len).text());if(manifest.entries.length!==1)throw Error('historical binary omitted or duplicated');
  const corrupt=new Blob([archive.slice(0,archive.size-1),new Uint8Array([255])]);const failed=await a.restoreLongWavArchive(corrupt,{settings:false});if(failed.ok||JSON.stringify(await r.get(p.projectId))!==original)throw Error('corruption changed original');
  const good=await a.restoreLongWavArchive(archive,{settings:false});if(!good.ok)throw Error('restore '+good.error);const copy=good.projects[0];const eh=await r.listMidiHistory(),ih=await r.listMidiImportHistory();if(!eh.some(h=>h.projectId===copy.projectId&&h.filename==='retained.mid'&&h.id!=='archive-export')||!ih.some(h=>h.projectId===copy.projectId&&h.fileName==='source.mid'&&h.id!=='archive-import'))throw Error('archive MIDI history missing');if(!a.validateProject(copy).valid)throw Error('remapped checkpoint invalid');x=await a.versionUndoRedo(copy.projectId,-1);if(!x.ok)throw Error('restored undo '+x.error);const id=x.project.songVersions.checkpoints[0].id;x=a.versionPreview(copy.projectId,id,['music','audio']);if(!x.ok)throw Error('restored preview '+x.error);x=await a.versionApply(copy.projectId);if(!x.ok)throw Error('restored adopt '+x.error);if(x.project.aiWorkspace.projectId!==copy.projectId||x.project.aiWorkspace.baseRevision!==x.project.revision||x.project.aiWorkspace.candidateSets[0].candidates.length!==3)throw Error('restored AI workspace binding');const asset=x.project.longWavAssets[0];a.pcmOpen(copy.projectId);const originalWav=await a.pcmLoadLongWav(copy.projectId,asset.id);if(originalWav.size!==asset.size)throw Error('restored WAV');
  const complete=await a.createLongWavArchive();if(complete.size<=archive.size)throw Error('rebackup missing added song');if(JSON.stringify(await r.get(p.projectId))!==original)throw Error('source overwritten');return{historyOnlyAutomaticBackup:true,unchangedHistoriesSkipped:true,archiveBytes:archive.size,rebackupBytes:complete.size,historicalBinaryCount:manifest.entries.length,restoredAssetBytes:originalWav.size,corruptRestoreRejected:true,restoredUndoAndPartialAdoption:true,restoredAICandidateBinding:true,originalRetained:true};
 },saved);
 // Metadata Restore must back up the current historical WAVs and both MIDI histories.
 report.restoreSafety=await page.evaluate(async()=>{
  const a=MusicStudio,r=a.indexedDbRepository();a.setRepository(r);await a.refresh();
  const before=JSON.stringify(await r.list()),oldSettings=JSON.stringify(await r.getSettings());
  const incoming={format:a.BACKUP_FORMAT,version:a.BACKUP_VERSION,projects:[],settings:a.defaultSettings()};
  const originalURL=URL.createObjectURL;let blob;
  try{
   URL.createObjectURL=function(value){blob=value;return originalURL.call(URL,value)};
   const result=await a.restoreBackup(incoming,{projects:false,safetyCopy:true});if(!result.ok||!blob)throw Error('complete safety archive missing '+result.message);
   const header=new DataView(await blob.slice(0,12).arrayBuffer()),length=header.getUint32(8,true),manifest=JSON.parse(await blob.slice(12,12+length).text());
   if(!manifest.entries.length||!manifest.midiHistories.exports.length||!manifest.midiHistories.imports.length)throw Error('safety archive omitted assets or MIDI histories');
   const settings=JSON.stringify(await r.getSettings());
   URL.createObjectURL=()=>{throw Error('safety-download-denied')};
   const blocked=await a.restoreBackup(incoming,{projects:false,safetyCopy:true});
   if(blocked.ok||!blocked.message.includes('restore-safety-copy-failed')||JSON.stringify(await r.getSettings())!==settings||JSON.stringify(await r.list())!==before)throw Error('failed safety export changed data');
   return{completeSafetyArchive:true,historicalBinaryCount:manifest.entries.length,midiExportCount:manifest.midiHistories.exports.length,midiImportCount:manifest.midiHistories.imports.length,downloadFailureBlocksRestore:true,projectsUnchanged:true};
  }finally{URL.createObjectURL=originalURL}
 });
 report.singleRestore=await page.evaluate(async()=>{
   const a=MusicStudio, repo=a.indexedDbRepository();
   const before=await repo.list(), settings=JSON.stringify(await repo.getSettings());
   const file=await a.createLongWavArchive();
   const checked=await a.previewLongWavArchive(file);
   if(!checked.ok||checked.preview.songs.length<2)throw Error(checked.error||'multiple projects expected');
   const song=checked.preview.songs.find(s=>s.id==='checkpoint-song');
   if(!song||!a.selectRestoreSong(song.id))throw Error('restore selection missing');
   const copy=await a.restorePreviewedArchive();
   if(!copy.ok||copy.projects.length!==1||copy.projects[0].projectId===song.id||
      (await repo.list()).length!==before.length+1||JSON.stringify(await repo.getSettings())!==settings)
     throw Error(copy.error||'individual restore wrote unrelated data');
   return {source:song.id,added:1,settingsPreserved:true};
 });
 // Production form range adoption and exact historical binary reselection.
 await page.evaluate(async()=>{const a=MusicStudio,r=a.indexedDbRepository();a.setRepository(r);let p=a.makeProject({projectId:'range-song',projectName:'Range recovery',midiData:{ppq:480,tracks:[{id:'piano',name:'Piano',notes:[{id:'one',pitch:60,velocity:80,startTick:0,durationTicks:480},{id:'two',pitch:64,velocity:80,startTick:1920,durationTicks:480}]},{id:'bass',notes:[{id:'b',pitch:40,velocity:70,startTick:0,durationTicks:480}]}]}});p.lyrics={versions:[{id:'text-only',text:'保持する歌詞'}],activeVersionId:'text-only'};p.chordProgressions=[{id:'harmony',chords:['C','F','G']}];await r.put(p);await a.refresh();let file=new Blob([new Uint8Array([77,84,104,100,1,2,3,4])]);file.name='original.mid';let result=await a.retainReferenceFile(p.projectId,'fileReferences',-1,file);if(!result.ok)throw Error(result.error);result=await a.versionSave(p.projectId,'Range source');if(!result.ok)throw Error(result.error);p=await r.get(p.projectId);window.__recoveryId=p.songVersions.checkpoints[0].snapshot.fileReferences[0].binary.id;p.midiData.tracks[0].notes[0].pitch=72;p.midiData.tracks[0].notes[1].pitch=77;p.revision++;await r.put(p);await a.refresh();a.openProject(p.projectId)});
 for(const width of [1440,1180,820,390]){await page.setViewportSize({width,height:820});await page.locator('.music-song-versions').evaluate(e=>e.open=true);await page.locator('[name=checkpointGroup][value=music]').check();await page.locator('[name=checkpointTrack]').selectOption('piano');await page.locator('[name=checkpointStart]').fill('1');await page.locator('[name=checkpointEnd]').fill('1');await page.locator('.music-song-versions button').filter({hasText:'Compare（'}).click();await page.waitForFunction(()=>MusicStudio.versionPanel.preview?.impact?.startTick===0);assert.equal(await page.locator('.music-song-versions').evaluate(e=>e.scrollWidth>e.clientWidth+2),false);await capturePanel(page.locator('.music-song-versions'),{path:`verification/music-checkpoint-range-${width}.png`})}
 await page.locator('.music-song-versions button').filter({hasText:'Adopt（'}).click();await page.waitForFunction(()=>!MusicStudio.versionPanel.busy&&MusicStudio.state.projects.find(p=>p.projectId==='range-song').midiData.tracks[0].notes[0].pitch===60);
 // A scoped checkpoint must fail closed on bad ranges, track identity,
 // timeline metadata, linked-score bindings and audio dependency drift.
 report.rangeGuards=await page.evaluate(async()=>{
  const a=MusicStudio,r=a.indexedDbRepository(),p=await r.get('range-song');
  const source=p.songVersions.checkpoints[0].snapshot;
  const range={trackId:'piano',startMeasure:1,endMeasure:1};
  const cases=[
   ['invalid-range',{...range,startMeasure:0},p,source,/checkpoint-range-invalid/],
   ['unknown-track',{...range,trackId:'missing'},p,source,/checkpoint-range-track-missing/],
   ['audio-drift',range,{...p,mixNotes:'drifted mix'},source,/checkpoint-range-dependency-conflict:mixNotes/],
   ['track-settings',range,{...p,midiData:{...p.midiData,tracks:p.midiData.tracks.map(t=>t.id==='piano'?{...t,name:'Renamed'}:t)}},source,/checkpoint-range-track-settings-conflict/],
   ['timeline',range,{...p,midiData:{...p.midiData,ppq:960}},source,/checkpoint-range-timeline-conflict/],
   ['linked-score',range,{...p,melodies:[{id:'linked'}]}, {...source,melodies:[{id:'linked'}]},/checkpoint-range-linked-score-use-bundle/],
   ['locked-track',range,(()=>{const q=JSON.parse(JSON.stringify(p));q.midiData.tracks[0].locked=true;return q})(),(()=>{const q=JSON.parse(JSON.stringify(source));q.midiData.tracks[0].locked=true;return q})(),/checkpoint-range-locked-track/],
   ['locked-note',range,(()=>{const q=JSON.parse(JSON.stringify(p));q.midiData.tracks[0].notes[0].locked=true;return q})(),source,/checkpoint-range-locked-note/],
   ['crossing-note',range,(()=>{const q=JSON.parse(JSON.stringify(p));q.midiData.tracks[0].notes[0].durationTicks=2400;return q})(),source,/checkpoint-range-crossing-note/],
   ['duplicate-note-id',range,(()=>{const q=JSON.parse(JSON.stringify(p));q.midiData.tracks[0].notes[1].id='one';return q})(),source,/checkpoint-range-note-identity-conflict/],
   ['missing-midi-tracks',range,{...p,midiData:{ppq:480}},source,/checkpoint-range-midi-missing/],
   ['protected-note',range,(()=>{const q=JSON.parse(JSON.stringify(p));q.midiData.tracks[0].notes[0].protected=true;return q})(),source,/checkpoint-range-locked-note/],
   ['unbounded-measures',{...range,endMeasure:10001},p,source,/checkpoint-range-invalid/],
   ['historical-protected-note',range,p,(()=>{const q=JSON.parse(JSON.stringify(source));q.midiData.tracks[0].notes[0].protected=true;return q})(),/checkpoint-range-locked-note/],
   ['historical-crossing-note',range,p,(()=>{const q=JSON.parse(JSON.stringify(source));q.midiData.tracks[0].notes[0].durationTicks=2400;return q})(),/checkpoint-range-crossing-note/],
   ['duplicate-track-identity',range,(()=>{const q=JSON.parse(JSON.stringify(p));q.midiData.tracks.push(JSON.parse(JSON.stringify(q.midiData.tracks[0])));return q})(),source,/checkpoint-range-track-missing-or-ambiguous/],
   ['missing-historical-midi',range,p,{...source,midiData:{ppq:480}},/checkpoint-range-midi-missing/],
   ['historical-track-settings',range,p,(()=>{const q=JSON.parse(JSON.stringify(source));q.midiData.tracks[0].name='historical mismatch';return q})(),/checkpoint-range-track-settings-conflict/]
  ];
  for(const [name,scope,current,historical,error] of cases){
   let failed=false;try{a.versionRangeCompose(current,historical,scope)}catch(e){failed=error.test(String(e.message))}
   if(!failed)throw Error('scoped checkpoint accepted unsafe '+name);
  }
  // The public adoption path must also reject invalid group selections.
  // Unlike versionRangeCompose, these checks exercise versionCompose and the
  // persisted checkpoint ledger without publishing any writes.
  const checkpointId=p.songVersions.checkpoints[0].id;
  const choices=[
   ['range-with-audio',p,['music','audio'],range,/checkpoint-range-select-music-only/],
   ['audio-dependency-drift',{...p,mixNotes:'unrelated-audio-change'},['music'],range,/checkpoint-select-music-and-audio-together/],
   ['duplicate-groups',p,['music','music'],range,/checkpoint-selection-invalid/],
   ['unknown-group',p,['unknown'],range,/checkpoint-selection-invalid/]
  ];
  for(const [name,current,groups,scope,error] of choices){
   let failed=false;try{a.versionCompose(current,checkpointId,groups,scope)}catch(e){failed=error.test(String(e.message))}
   if(!failed)throw Error('checkpoint selection accepted unsafe '+name);
  }
  const saved=await r.get('range-song');
  if(JSON.stringify(saved)!==JSON.stringify(p))throw Error('range-guard validation mutated saved project');
  return{rejected:cases.map(c=>c[0]),selectionRejected:choices.map(c=>c[0]),originalPersisted:true};
 });

 // A meter change in the middle of a bar must not turn a scoped adoption into
 // a global note rewrite. This exercises the browser's real meter-map module.
 report.meterRange=await page.evaluate(async()=>{
  const a=MusicStudio,r=a.indexedDbRepository();
  const id='meter-scope-real-browser';
  let p=a.makeProject({projectId:id,projectName:'Meter scope verification',midiData:{ppq:480,timeSignatureMap:[{tick:960,numerator:3,denominator:4}],tracks:[{id:'lead',notes:[{id:'first',pitch:60,velocity:80,startTick:0,durationTicks:480},{id:'second',pitch:62,velocity:80,startTick:960,durationTicks:480}]}]}});
  await r.put(p);await a.refresh();a.openProject(id);
  let result=await a.versionSave(id,'Meter scoped reference');if(!result.ok)throw Error('meter checkpoint '+result.error);
  p=await r.get(id);p.midiData.tracks[0].notes[0].pitch=70;p.midiData.tracks[0].notes[1].pitch=75;p.revision++;await r.put(p);await a.refresh();a.openProject(id);
  const checkpointId=p.songVersions.checkpoints[0].id;
  result=a.versionPreview(id,checkpointId,['music'],{trackId:'lead',startMeasure:2,endMeasure:2});
  if(!result.ok)throw Error('meter range preview '+result.error);
  result=await a.versionApply(id);if(!result.ok)throw Error('meter range apply '+result.error);
  p=await r.get(id);
  if(p.midiData.tracks[0].notes[0].pitch!==70||p.midiData.tracks[0].notes[1].pitch!==62)throw Error('meter range unexpectedly replaced unrelated notes');
  result=await a.versionUndoRedo(id,-1);if(!result.ok)throw Error('meter scoped undo '+result.error);
  p=await r.get(id);
  if(p.midiData.tracks[0].notes[0].pitch!==70||p.midiData.tracks[0].notes[1].pitch!==75)throw Error('meter scoped undo mismatch');
  result=await a.versionUndoRedo(id,1);if(!result.ok)throw Error('meter scoped redo '+result.error);
  p=await r.get(id);
  if(p.midiData.tracks[0].notes[0].pitch!==70||p.midiData.tracks[0].notes[1].pitch!==62)throw Error('meter scoped redo mismatch');
  return{midBarMeterRange:true,unrelatedNotesRetained:true,reversible:true};
 });

 // Scope selection is an optimistic compare-and-put. An intervening save
 // cannot silently overwrite a newer song, even if only its notes changed.
 report.meterRangeStale=await page.evaluate(async()=>{
  const a=MusicStudio,r=a.indexedDbRepository(),id='meter-scope-real-browser';
  let p=await r.get(id);p.midiData.tracks[0].notes[1].pitch=78;p.revision++;
  await r.put(p);await a.refresh();a.openProject(id);
  const checkpointId=p.songVersions.checkpoints[0].id,scope={trackId:'lead',startMeasure:2,endMeasure:2};
  let result=a.versionPreview(id,checkpointId,['music'],scope);
  if(!result.ok)throw Error('meter stale preview '+result.error);
  p=await r.get(id);p.productionNotes='concurrent unsaved preview protection';p.revision++;
  await r.put(p);await a.refresh();
  const baseline=JSON.stringify(await r.get(id));
  result=await a.versionApply(id);
  if(result.ok||JSON.stringify(await r.get(id))!==baseline)throw Error('meter stale scope overwrote unrelated change');
  result=a.versionPreview(id,checkpointId,['music'],scope);
  if(!result.ok)throw Error('meter updated preview '+result.error);
  result=await a.versionApply(id);
  if(!result.ok)throw Error('meter updated scope adoption '+result.error);
  p=await r.get(id);
  if(p.midiData.tracks[0].notes[0].pitch!==70||p.midiData.tracks[0].notes[1].pitch!==62||p.productionNotes!=='concurrent unsaved preview protection')throw Error('meter updated scope leaked');
  return{staleDenied:true,unrelatedNoteRetained:true,adoptionAfterRecompare:true};
 });
 await browser.close();page=await open();
 report.meterRangeRestart=await page.evaluate(async()=>{
  const a=MusicStudio,r=a.indexedDbRepository(),id='meter-scope-real-browser';
  await a.refresh();a.openProject(id);
  let result=await a.versionUndoRedo(id,-1);
  if(!result.ok)throw Error('meter restart undo '+result.error);
  let p=await r.get(id);
  if(p.midiData.tracks[0].notes[0].pitch!==70||p.midiData.tracks[0].notes[1].pitch!==78||p.productionNotes!=='concurrent unsaved preview protection')throw Error('meter restart undo mismatch');
  result=await a.versionUndoRedo(id,1);
  if(!result.ok)throw Error('meter restart redo '+result.error);
  p=await r.get(id);
  if(p.midiData.tracks[0].notes[0].pitch!==70||p.midiData.tracks[0].notes[1].pitch!==62||p.productionNotes!=='concurrent unsaved preview protection')throw Error('meter restart redo mismatch');
  return{restart:true,undoRedo:true,otherNotesAndNotesPreserved:true};
 });
 await page.evaluate(()=>MusicStudio.openProject('range-song'));
 report.range=await page.evaluate(async()=>{const a=MusicStudio,r=a.indexedDbRepository(),p=await r.get('range-song'),recoveryId=p.songVersions.checkpoints[0].snapshot.fileReferences[0].binary.id;if(p.midiData.tracks[0].notes[1].pitch!==77||p.midiData.tracks[1].notes[0].pitch!==40)throw Error('range leaked');p.fileReferences=[];p.revision++;await r.put(p);await a.refresh();a.openProject(p.projectId);await new Promise((resolve,reject)=>{const req=indexedDB.open('music-studio-projects');req.onerror=()=>reject(req.error);req.onsuccess=()=>{const db=req.result,tx=db.transaction('longWavBinaries','readwrite');tx.objectStore('longWavBinaries').delete(recoveryId);tx.oncomplete=()=>{db.close();resolve()};tx.onabort=()=>reject(tx.error)}});const before=JSON.stringify(await r.get('range-song'));const failed=await a.recoverMissingBinary('range-song',recoveryId,new Blob([new Uint8Array([0,0,0,0,0,0,0,0])]));if(failed.ok||JSON.stringify(await r.get('range-song'))!==before)throw Error('incorrect file accepted');return{otherTrackAndRangeRetained:true,incorrectOriginalRejected:true}});
 report.dependencyMissing=await page.evaluate(async()=>{const r=await MusicStudio.inspectStoredDependencies('range-song');if(!r.ok||!r.report.rows.some(x=>x.status==='missing'))throw Error('missing dependency inspection');return true});
 await page.locator('details').filter({has:page.locator('[name=recoveryFile]')}).last().evaluate(e=>e.open=true);await page.locator('[name=recoveryFile]').setInputFiles({name:'original.mid',mimeType:'application/octet-stream',buffer:Buffer.from([77,84,104,100,1,2,3,4])});await page.locator('button').filter({hasText:'Recover（照合して復旧）'}).evaluate(el=>{for(let p=el.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true});await page.locator('button').filter({hasText:'Recover（照合して復旧）'}).click();await page.waitForFunction(()=>!MusicStudio.archiveTransfer.busy);
 report.binaryRecovery=await page.evaluate(async()=>{const a=MusicStudio,r=a.indexedDbRepository(),p=await r.get('range-song'),b=await r.getLongWav(p.songVersions.checkpoints[0].snapshot.fileReferences[0].binary.id);if(!b||JSON.stringify(Array.from(new Uint8Array(await b.blob.arrayBuffer())))!=='[77,84,104,100,1,2,3,4]')throw Error('recovery not durable');const retry=await a.recoverMissingBinary(p.projectId,p.songVersions.checkpoints[0].snapshot.fileReferences[0].binary.id,b.blob);if(!retry.ok||!retry.alreadyPresent)throw Error('recovery retry');const archive=await a.createLongWavArchive(),copy=await a.restoreLongWavArchive(archive,{settings:false});if(!copy.ok)throw Error(copy.error);return{exactBytes:true,idempotentRetry:true,completeRebackupRestore:true}});
 await page.locator('button').filter({hasText:'Check dependencies（'}).evaluate(e=>{for(let p=e.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true});await page.locator('button').filter({hasText:'Check dependencies（'}).click();await page.waitForFunction(()=>!MusicStudio.archiveTransfer.busy);await page.getByText(/Checked（照合日時）/).waitFor({state:'visible'});assert.match(await page.locator('.music-song-versions').innerText(),/Checked（照合日時）/);
 await page.evaluate(()=>MusicStudio.openProject('checkpoint-song'));await page.locator('.music-song-versions').evaluate(e=>e.open=true);
 await page.locator('[name=sessionNote]').fill('完成版を記録');await page.getByRole('button',{name:'Finish session（作業を終了して記録）',exact:true}).click();await page.waitForFunction(()=>!MusicStudio.versionPanel.busy);
 await page.locator('[name=productionDay]').fill('2026-10-21');await page.locator('[name=productionDayNote]').fill('完成版を保存した日');await page.getByRole('button',{name:'Add daily record（日次記録を追加）',exact:true}).click();await page.waitForFunction(()=>!MusicStudio.versionPanel.busy);await page.locator('[name=finishedQuery]').fill('Before edit');await page.getByRole('button',{name:'Search（検索）',exact:true}).click();
 for(const width of [1440,1180,820,390]){await page.setViewportSize({width,height:820});await capturePanel(page.locator('.music-production-history'),{path:`verification/music-checkpoint-finished-${width}.png`});assert.equal(await page.locator('.music-production-history').evaluate(e=>e.scrollWidth>e.clientWidth+1),false)}
 await browser.close();page=await open();await page.evaluate(()=>MusicStudio.openProject('checkpoint-song'));await page.locator('.music-song-versions').evaluate(e=>e.open=true);
 const original=await page.evaluate(async()=>JSON.stringify(await MusicStudio.indexedDbRepository().get('checkpoint-song')));
 await page.locator('.music-production-history').evaluate(el=>{for(let node=el;node;node=node.parentElement)if(node.tagName==='DETAILS')node.open=true});const openCopy=page.getByRole('button',{name:'Open copy（元を保護して別曲として編集）',exact:true});await openCopy.waitFor({state:'visible'});if(await openCopy.count()!==1){const diagnostic=await page.evaluate(async()=>{const a=MusicStudio,p=await a.indexedDbRepository().get('checkpoint-song');return{route:location.hash,loaded:a.state.loaded,currentProject:a.state.projects.find(x=>x.projectId==='checkpoint-song')?.songVersions?.checkpoints?.map(c=>({id:c.id,kind:c.kind})),storedProject:p?.songVersions?.checkpoints?.map(c=>({id:c.id,kind:c.kind})),panel:document.querySelector('.music-production-history')?.outerHTML.slice(0,2500),versionBusy:a.versionPanel.busy}});throw Error('finished-copy-button-missing '+JSON.stringify(diagnostic))}await openCopy.click();await page.waitForFunction(()=>!MusicStudio.versionPanel.busy&&location.hash.includes('/project/')&&!location.hash.endsWith('checkpoint-song'));
 report.finished=await page.evaluate(async(original)=>{const a=MusicStudio,r=a.indexedDbRepository(),all=await r.list(),p=all.find(p=>p.songVersions?.fork?.sourceProjectId==='checkpoint-song');if(!p)throw Error('finished copy missing');if(JSON.stringify(await r.get('checkpoint-song'))!==original)throw Error('original finished overwritten');if(p.productionNotes!=='Original notes'||!p.longWavAssets.length||p.songVersions.sessions[0].endNote!=='完成版を記録'||!p.songVersions.sessions[0].endedAt)throw Error('finished/session data lost');if(p.songVersions.days[0].note!=='完成版を保存した日')throw Error('daily note lost');if(p.aiWorkspace.baseRevision!==p.revision)throw Error('AI binding');const archive=await a.createLongWavArchive();const result=await a.restoreLongWavArchive(archive,{settings:false});if(!result.ok)throw Error(result.error);const copies=(await r.list()).filter(x=>x.songVersions?.fork?.sourceProjectId==='checkpoint-song');if(copies.length<2||copies.some(x=>!a.validateProject(x).valid))throw Error('finished archive restore');return{restart:true,immutableSource:true,editableCopy:true,aiBinding:true,historicalWav:true,sessionAndDailyNote:true,completeArchiveRestore:true}},original);
 await page.evaluate(()=>MusicStudio.openProject('range-song'));
 report.dependencyVerified=await page.evaluate(async()=>{const a=MusicStudio,r=a.indexedDbRepository(),p=await r.get('range-song');const result=await a.inspectStoredDependencies('range-song');if(!result.ok||result.report.rows.some(x=>x.status!=='verified'))throw Error('verification failed');if(p.lyrics.versions[0].text!=='保持する歌詞'||p.chordProgressions[0].chords[0]!=='C')throw Error('linked text changed');p.fileReferences.push({name:'legacy.wav'});p.revision++;await r.put(p);await a.refresh();a.openProject(p.projectId);const legacy=await a.inspectStoredDependencies(p.projectId);if(!legacy.ok||!legacy.report.rows.some(x=>x.status==='unverified-legacy')||!legacy.report.rows.some(x=>x.status==='verified'))throw Error('mixed legacy inspection');return{verified:true,unassignedLyricsRetained:true,legacyReported:true}});
 // Controlled HTTP cancellation race; real Sinsy output is checked in the
 // separate real-generation workflow, not replaced by this transport probe.
 const cancellations=[];let pendingRoute;
 await page.route('**/__nova_generation/status',r=>r.fulfill({json:{token:'browser-cancel',singer:true,composer:false}}));
 await page.route('**/__nova_generation/sing',r=>{pendingRoute=r});
 await page.route('**/__nova_generation/cancel-sing',r=>{cancellations.push(r.request().postDataJSON());return r.fulfill({json:{cancellationRequested:true}})});
 report.singingCancellation=[];
 for(const width of [1440,1180,820,390]){
   await page.setViewportSize({width,height:820});
   await page.evaluate(async()=>{const a=MusicStudio,r=a.indexedDbRepository();let p=a.makeProject({projectId:'cancel-singing-'+innerWidth,projectName:'Singing cancellation',midiData:{ppq:480,tempo:120,tracks:[{id:'lead',part:'melody',notes:[{id:'n',pitch:60,startTick:0,durationTicks:480}]}]}});p=a.adoptLyricsAssignment(p,a.lyricsAssignmentPreview(p,{trackId:'lead',fromNote:1,toNote:1,text:'あ',reading:'あ'}));await r.put(p);await a.refresh();a.openLyricsAssignment(p.projectId);window.__singBaseline=JSON.stringify(p);window.__singId=p.projectId;window.__singResult=null;});
   pendingRoute=null;
   await page.locator('[data-score-return-key]').first().evaluate(e=>e.open=true);
   await page.getByRole('button',{name:'Sinsy（端末内で歌声生成・取り込み）',exact:true}).click();
   await page.waitForFunction(()=>document.body.textContent.includes('Cancel singing'));
   await page.getByRole('button',{name:'Cancel singing（歌声生成を中断）',exact:true}).screenshot({path:`verification/music-checkpoint-singing-cancel-${width}.png`});
   // Preserve the result without awaiting the network request in page.evaluate.
   await page.getByRole('button',{name:'Cancel singing（歌声生成を中断）',exact:true}).click();
   await page.waitForFunction(()=>!document.body.textContent.includes('Cancel singing'));
   if(pendingRoute)await pendingRoute.abort().catch(()=>{});
   await page.waitForTimeout(100);
   const preserved=await page.evaluate(async()=>JSON.stringify(await MusicStudio.indexedDbRepository().get(window.__singId))===window.__singBaseline);
   assert.equal(preserved,true);report.singingCancellation.push({width,height:820,originalPreserved:preserved});
 }
 assert.equal(cancellations.length,4);assert.equal(new Set(cancellations.map(c=>c.requestId)).size,4);

 // Checkpoint adoption must atomically span lyrics, audio and production notes,
 // reject stale comparisons, and survive a real browser process restart.
 report.crossDomainUndo=await page.evaluate(async()=>{
  const a=MusicStudio,r=a.indexedDbRepository();let p=a.makeProject({projectId:'cross-domain-undo',projectName:'Cross-domain undo',productionNotes:'original note'});
  p.lyrics={versions:[{id:'cross-lyrics',text:'original lyric'}],activeVersionId:'cross-lyrics'};
  p.mixNotes='original mix';await r.put(p);await a.refresh();a.openProject(p.projectId);
  let x=await a.versionSave(p.projectId,'Before cross-domain edit');if(!x.ok)throw Error('cross-checkpoint-save '+x.error);
  p=await r.get(p.projectId);p.lyrics.versions[0].text='edited lyric';p.mixNotes='edited mix';p.productionNotes='edited note';p.revision++;await r.put(p);await a.refresh();a.openProject(p.projectId);
  const id=p.songVersions.checkpoints[0].id;x=a.versionPreview(p.projectId,id,['music','audio','notes']);if(!x.ok)throw Error('cross-preview '+x.error);
  p=await r.get(p.projectId);p.productionNotes='concurrent note';p.revision++;await r.put(p);await a.refresh();
  const before=JSON.stringify(await r.get(p.projectId));x=await a.versionApply(p.projectId);
  if(x.ok||JSON.stringify(await r.get(p.projectId))!==before)throw Error('cross-domain-stale-overwrite');
  x=a.versionPreview(p.projectId,id,['music','audio','notes']);if(!x.ok)throw Error('cross-recompare '+x.error);
  x=await a.versionApply(p.projectId);if(!x.ok)throw Error('cross-adopt '+x.error);
  const q=await r.get(p.projectId);
  if(q.lyrics.versions[0].text!=='original lyric'||q.mixNotes!=='original mix'||q.productionNotes!=='original note')throw Error('cross-adoption-incomplete');
  return{stalePreviewRejected:true,allThreeDomainsAdopted:true};
 });
 await browser.close();page=await open();
 report.crossDomainUndo.restart=await page.evaluate(async()=>{
  const a=MusicStudio,r=a.indexedDbRepository();await a.refresh();const id='cross-domain-undo';
  let x=await a.versionUndoRedo(id,-1);if(!x.ok)throw Error('cross-undo '+x.error);
  let p=await r.get(id);if(p.lyrics.versions[0].text!=='edited lyric'||p.mixNotes!=='edited mix'||p.productionNotes!=='concurrent note')throw Error('cross-undo-mismatch');
  x=await a.versionUndoRedo(id,1);if(!x.ok)throw Error('cross-redo '+x.error);
  p=await r.get(id);if(p.lyrics.versions[0].text!=='original lyric'||p.mixNotes!=='original mix'||p.productionNotes!=='original note')throw Error('cross-redo-mismatch');
  return true;
 });

 // MS06-A02/A03: targeted audio/lyrics adoption must reject stale comparisons,
 // leave unrelated domains untouched and persist reversible history over restart.
 report.targetedUndo=await page.evaluate(async()=>{
  const a=MusicStudio,r=a.indexedDbRepository(),rows=[];
  for(const kind of ['audio','music']){
   const id='targeted-'+kind+'-undo';
   let p=a.makeProject({projectId:id,projectName:'Targeted '+kind,productionNotes:'original note'});
   p.lyrics={versions:[{id:'source-lyrics',text:'original lyric'}],activeVersionId:'source-lyrics'};
   p.mixNotes='original mix';if(kind==='audio')p=a.pcmImport(p,{sampleRate:48000,channels:[Array.from({length:4800},(_,i)=>Math.fround(.1*Math.sin(i*.1)))]},'Targeted original.wav');await r.put(p);await a.refresh();a.openProject(id);
   let x=await a.versionSave(id,'Targeted before edit');if(!x.ok)throw Error(kind+' checkpoint '+x.error);
   p=await r.get(id);if(kind==='audio'){p.mixNotes='changed mix';p.pcmMix.assets[0].gains.push(-6);p.pcmMix.assets[0].cursor=1}else p.lyrics.versions[0].text='changed lyric';
   p.revision++;await r.put(p);await a.refresh();a.openProject(id);
   const checkpointId=p.songVersions.checkpoints[0].id;
   x=a.versionPreview(id,checkpointId,[kind]);if(!x.ok)throw Error(kind+' preview '+x.error);
   p=await r.get(id);p.productionNotes='concurrent unrelated note';p.revision++;await r.put(p);await a.refresh();
   const before=JSON.stringify(await r.get(id));x=await a.versionApply(id);
   if(x.ok||JSON.stringify(await r.get(id))!==before)throw Error(kind+' stale preview damaged stored data');
   x=a.versionPreview(id,checkpointId,[kind]);if(!x.ok)throw Error(kind+' recompare '+x.error);
   x=await a.versionApply(id);if(!x.ok)throw Error(kind+' targeted apply '+x.error);
   p=await r.get(id);
   if(p.lyrics.versions[0].text!=='original lyric'||p.mixNotes!=='original mix'||p.productionNotes!=='concurrent unrelated note'||kind==='audio'&&(p.pcmMix.assets[0].cursor!==0||p.pcmMix.assets[0].gains.length!==1))throw Error(kind+' targeted selection leaked');
   rows.push({kind,staleRejected:true,unrelatedNotePreserved:true});
  }
  return rows;
 });
 await browser.close();page=await open();
 report.targetedUndoRestart=await page.evaluate(async()=>{
  const a=MusicStudio,r=a.indexedDbRepository(),rows=[];
  await a.refresh();
  for(const kind of ['audio','music']){
   const id='targeted-'+kind+'-undo';
   let x=await a.versionUndoRedo(id,-1);if(!x.ok)throw Error(kind+' restart undo '+x.error);
   let p=await r.get(id);
   if(p.mixNotes!==(kind==='audio'?'changed mix':'original mix')||p.lyrics.versions[0].text!==(kind==='music'?'changed lyric':'original lyric')||p.productionNotes!=='concurrent unrelated note'||kind==='audio'&&(p.pcmMix.assets[0].cursor!==1||p.pcmMix.assets[0].gains[1]!==-6))throw Error(kind+' restart undo mismatch');
   x=await a.versionUndoRedo(id,1);if(!x.ok)throw Error(kind+' restart redo '+x.error);
   p=await r.get(id);
   if(p.mixNotes!=='original mix'||p.lyrics.versions[0].text!=='original lyric'||p.productionNotes!=='concurrent unrelated note'||kind==='audio'&&(p.pcmMix.assets[0].cursor!==0||p.pcmMix.assets[0].gains.length!==1))throw Error(kind+' restart redo mismatch');
   rows.push({kind,persistentUndoRedo:true});
  }
  return rows;
 });
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.external,[]);report.completed=true;
 }finally{await browser?.close();server.close();fs.rmSync(profile,{recursive:true,force:true});fs.writeFileSync('verification/music-song-checkpoints-browser.json',JSON.stringify(report,null,2)+'\n')}})().catch(e=>{console.error(e);process.exitCode=1});
