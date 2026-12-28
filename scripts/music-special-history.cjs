'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');

async function exercise({id,action,phase}){
 await app.refresh();
 const p=await repo.get(id),first=p.longWavAssets[0],second=p.longWavAssets[1];
 const reference=action.startsWith('reference');
 const method=reference||action==='transcription-first'?'putLongWav':'compareAndPut',write=repo[method].bind(repo);
 async function submit(){
  const event={currentTarget:{elements:{versionName:{value:'Mix A'}}}};
  if(action.startsWith('pcm-long-')){
   app.pcmOpen(id);
   if(action==='pcm-long-version'){
    const r=await app.longMixPreview(id,first.id,{gainDb:-3,eq:{frequency:1000,gainDb:0,q:1},compressor:{thresholdDb:-20,ratio:1,attackMs:10,releaseMs:100}});
    if(!r.ok)return r;
    return app.longMixVersionSave(event,id,first.id);
   }
   return app.longMixSave(id,first.id,action==='pcm-long-undo'?-1:1);
  }
  if(action==='pcm-recipe'){
   app.pcmOpen(id);
   app.productionPreview.master=await app.masterPreview(p,p.pcmMix.assets[0].id,-14,-1);
   return app.masterRecipeSave({currentTarget:{elements:{recipeName:{value:'Master A'}}}},id);
  }
  if(action==='pcm-version'){
   app.pcmOpen(id);app.pcmEditor.assetId=p.pcmMix.assets[0].id;
   return app.pcmVersionSave(event,id);
  }
  if(action.startsWith('pcm-history-')){
   const [,,kind,direction]=action.split('-');
   app.pcmOpen(id);
   app.pcmEditor.assetId=p.pcmMix.assets[0].id;
   return app['pcmUndoRedo'+(kind==='Gain'?'':kind)](id,direction==='undo'?-1:1);
  }
  switch(action){
   case 'transcription-first':case 'transcription-existing':{
    const file=new File([app.vocalWav([new Float32Array(2400).fill(.1)],48000).blob],'original.wav',{type:'audio/wav'});
    app.state.midiEditor=MusicStudioEditor.createSession(p);
    const preview=app.previewTranscriptionCleanup(id,'raw','8');
    return app.approveTranscriptionCleanup(preview.token,file);
   }
   case 'checkpoint-adopt':{
    const c=p.songVersions.checkpoints.at(-1),preview=app.versionPreview(id,c.id,['music','audio']);
    if(!preview.ok)return preview;
    return app.versionApply(id);
   }
   case 'checkpoint-undo':case 'checkpoint-redo':return app.versionUndoRedo(id,action==='checkpoint-undo'?-1:1);
   case 'reference-add':case 'reference-replace':
    return app.retainReferenceFile(id,'fileReferences',action==='reference-add'?-1:0,
     new File(['歌詞の原稿'],'lyrics.txt',{type:'text/plain'}));
   case 'pcm-import':
    app.pcmOpen(id);
    return app.pcmImportFile(new File([app.vocalWav([new Float32Array(800).fill(.1)],8000).blob],'short.wav',{type:'audio/wav'}),id);
   case 'material-capture':return app.materialCapture(id,{name:'Lead',startTick:0,endTick:240});
   case 'material-import':return app.materialImport(id,new File([JSON.stringify({format:'nova-midi-library-v1',materials:[p.materialLibrary[0]]})],'lead.json'));
   case 'profile-save':return app.vocalInputProfileSave(id,'mic','Studio',75);
   case 'profile-remove':return app.vocalInputProfileRemove(id,'mic');
   case 'take-rename':return app.vocalRenameTake(id,first.id,'Lead');
   case 'take-select':return app.vocalSelectTake(id,first.id);
   case 'take-undo':case 'take-redo':return app.vocalEdit(id,first.id,null,action==='take-undo'?-1:1);
   case 'comp-add':
    app.vocalSelectRange(id,second.id,0,480);
    return app.vocalCompAdd(id,second.id);
   case 'comp-move':return app.vocalCompMove(id,0,1);
   case 'comp-remove':return app.vocalCompRemove(id,0);
   case 'comp-undo':case 'comp-redo':return app.vocalCompEdit(id,null,action==='comp-undo'?-1:1);
   case 'comp-fade':{
    const h=app.vocalCompHistory(p);
    return app.vocalCompEdit(id,{...h.edits[h.cursor],crossfadeMs:24});
   }
  }
 }
 if(phase==='before'){
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(item){
   const r=put.apply(this,arguments);
   if(item.projectId===id&&item.revision===p.revision+1){
    const hold=()=>{this.get(id).onsuccess=hold};
    r.addEventListener('success',()=>{window.held=true;hold()},{once:true});
   }
   return r;
  };
 }else if(phase==='after'||phase==='lost'){
  repo[method]=async(...args)=>{
   await write(...args);
   if(phase==='lost')throw Error('lost commit reply');
   window.held=true;await new Promise(()=>{});
  };
 }
 if(phase==='before'||phase==='after'){
  void submit().then(r=>window.unexpected=r.error||'did not interrupt',e=>window.unexpected=e.message);
  return;
 }
 const result=await submit();
 repo[method]=write;
 return {ok:result.ok,error:result.error,binaryId:result.binaryId,alreadySaved:result.alreadySaved,trackId:result.trackId};
}

module.exports=({standaloneRecoveryServer,recoveryBrowser,snapshot})=>{
 const histories=['Gain','Eq','Spatial','Compressor'].flatMap(kind=>['undo','redo'].map(d=>'pcm-history-'+kind+'-'+d));
 for(const action of ['pcm-recipe','pcm-version','pcm-long-version','pcm-long-undo','pcm-long-redo',...histories,'pcm-import','material-capture','material-import','comp-add','comp-remove','comp-move','comp-fade','comp-undo','comp-redo',
  'checkpoint-adopt','checkpoint-undo','checkpoint-redo','take-rename','take-select','take-undo','take-redo','profile-save','profile-remove','reference-add','reference-replace','transcription-first','transcription-existing']){
  test('special history '+action+' keeps one edit through both SIGKILL boundaries and Archive',{timeout:90000},async()=>{
   const server=await standaloneRecoveryServer(),{dir,open,stop}=recoveryBrowser(server,{standalone:true}),id='history';
   try{
    let page=await open();
    const read=()=>page.evaluate(id=>repo.get(id),id);
    const setup=async()=>{
     await page.evaluate(async({id,action})=>{
      const check=async task=>{const r=await task;if(!r.ok)throw Error(r.error);return r};
      const p=app.makeProject({projectId:id,projectName:'Studio',midiData:{version:1,ppq:480,tempo:120,
       timeSignature:{numerator:4,denominator:4},editor:{measureCount:2},tracks:[{id:'lead',part:'melody',channel:1,
        notes:[{id:'n',pitch:60,startTick:0,durationTicks:240,velocity:80}]}]}});
      const song=app.adoptLyricsAssignment(p,app.lyricsAssignmentPreview(p,{trackId:'lead',fromNote:1,toNote:1,text:'あ',reading:'あ'}));
      await repo.put(song);await app.refresh();
      await check(app.productionSessionSave(id,'start','Studio'));
      await check(app.productionDaySave(id,'2026-12-16','Vocals'));
      for(const v of [.1,.25]){
       const file=new File([app.vocalWav([new Float32Array(800).fill(v)],8000).blob],'voice.wav',{type:'audio/wav'});
       const r=await check(app.importScoreVocal(file,id,song.syllableAssignments[0].id,'score-zero',{gainDb:-3}));
       app.vocalSelectRange(id,r.assetId,0,400);
       await check(app.vocalCompAdd(id,r.assetId));
      }
      if(action.startsWith('transcription-')){
       const file=new File([app.vocalWav([new Float32Array(2400).fill(.1)],48000).blob],'original.wav',{type:'audio/wav'});
       const raw={id:'raw',name:'Source',channel:1,program:0,notes:[{id:'n-raw',trackId:'raw',pitch:60,startTick:113,durationTicks:240,endTick:353,velocity:80,transcriptionScore:.4}]};
       const song=await repo.get(id);
       song.midiData.tracks.push(raw);
       song.midiData.totalTick=Math.max(song.midiData.totalTick||0,1920);
       song.importSource={transcription:{model:'basic-pitch',sourceSha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join(''),rawTracks:[structuredClone(raw)],detection:{noteCount:1}}};
       song.revision++;await repo.put(song);await app.refresh();
       if(action==='transcription-existing'){
        app.state.midiEditor=MusicStudioEditor.createSession(await repo.get(id));
        const preview=app.previewTranscriptionCleanup(id,'raw','16');
        await check(app.approveTranscriptionCleanup(preview.token,file));
       }
      }
      const first=(await repo.get(id)).longWavAssets[0];
      if(action==='pcm-version'||action==='pcm-recipe'){
       const pcm=app.pcmDecodeWav(await app.vocalWav([Float32Array.from({length:24000},(_,i)=>.1*Math.sin(i*.1))],48000).blob.arrayBuffer());
       await repo.put(app.pcmImport(await repo.get(id),pcm,'lead.wav'));await app.refresh();
      }
      if(['pcm-long-undo','pcm-long-redo'].includes(action)){
       app.pcmOpen(id);
       for(const gainDb of [-3,-6]){
        await check(app.longMixPreview(id,first.id,{gainDb,eq:{frequency:1000,gainDb:0,q:1},compressor:{thresholdDb:-20,ratio:1,attackMs:10,releaseMs:100}}));
        await check(app.longMixSave(id,first.id));
       }
       if(action==='pcm-long-redo')await check(app.longMixSave(id,first.id,-1));
      }
      if(action.startsWith('pcm-history-')){
       const [,,kind,direction]=action.split('-'),samples=new Float32Array(800).fill(.1);
       const pcm=app.pcmDecodeWav(await app.vocalWav([samples,samples],8000).blob.arrayBuffer());
       let song=app.pcmImport(await repo.get(id),pcm,'stereo.wav');
       const asset=song.pcmMix.assets[0].id;
       const args={Gain:-3,Eq:{frequency:1200,gainDb:4,q:1},Spatial:{balance:-.5,width:1},
        Compressor:{thresholdDb:-24,ratio:4,attackMs:.1,releaseMs:30}}[kind];
       const prefix='pcm'+(kind==='Gain'?'':kind);
       song=kind==='Spatial'?app.pcmSpatialAdopt(song,asset,args):app[prefix+'Adopt'](song,app[prefix+'Preview'](song,asset,args));
       if(direction==='redo')song=app[prefix+'History'](song,asset,-1);
       await repo.put(song);await app.refresh();
      }
      if(action==='checkpoint-adopt'){
       const wave=app.vocalWav([Float32Array.from({length:2400},(_,i)=>.15*Math.sin(i*.1))],48000).blob;
       const pcm=app.pcmDecodeWav(await wave.arrayBuffer());
       await repo.put(app.pcmImport(await repo.get(id),pcm,'Checkpoint audio.wav'));await app.refresh();
       await check(app.versionSave(id,'Original audio'));
       const song=await repo.get(id);
       song.pcmMix.assets[0].original.channels[0]=song.pcmMix.assets[0].original.channels[0].map(x=>x*.5);
       song.revision++;await repo.put(song);await app.refresh();
      }else if(action.startsWith('checkpoint-')){
       await check(app.versionSave(id,'A'));
       for(const note of ['B','C']){
        const song=await repo.get(id);song.productionNotes=note;song.revision++;
        await repo.put(song);await app.refresh();
        if(note==='B')await check(app.versionSave(id,'B'));
       }
       const checkpoints=(await repo.get(id)).songVersions.checkpoints;
       for(const c of [...checkpoints].reverse()){
        await check(app.versionPreview(id,c.id,['notes']));
        await check(app.versionApply(id));
       }
       if(action==='checkpoint-redo')for(let i=0;i<2;i++)await check(app.versionUndoRedo(id,-1));
      }
      if(action==='material-import')await check(app.materialCapture(id,{name:'Lead',startTick:0,endTick:240}));
      if(action==='comp-redo')await check(app.vocalCompEdit(id,null,-1));
      if(action==='take-redo')await check(app.vocalEdit(id,first.id,null,-1));
      if(action==='profile-remove')await check(app.vocalInputProfileSave(id,'mic','Studio',75));
      if(action==='reference-replace')await check(app.retainReferenceFile(id,'fileReferences',-1,new File(['draft'],'lyrics.txt')));
     },{id,action});
    };
    await setup();
    const original=await read(),before=await snapshot(page);
    for(const phase of ['before','after']){
     await page.evaluate(exercise,{id,action,phase});
     await page.waitForFunction(()=>window.held||window.unexpected);
     assert.equal(await page.evaluate(()=>window.held||window.unexpected),true);
     await stop();page=await open();
     if(phase==='before')assert.deepEqual(await snapshot(page),before);
    }
    const stored=await read(),v=stored.songVersions,edit=v.edits.at(-1);
    assert.equal(stored.revision,original.revision+1);
    assert.equal(v.edits.length,original.songVersions.edits.length+1);
    if(action==='checkpoint-adopt'){
     const checkpoint=original.songVersions.checkpoints.at(-1);
     assert.notDeepEqual(original.pcmMix,checkpoint.snapshot.pcmMix);
     assert.deepEqual(stored.pcmMix,checkpoint.snapshot.pcmMix);
     assert.equal(v.cursor,1);
     assert.equal(stored.specialSaveReceipts.filter(r=>r.action===action).length,1);
     assert.equal(stored.specialSaveReceipts.find(r=>r.action===action).entryId,v.path[0]);
    }else if(action.startsWith('checkpoint-')){
     assert.equal(original.songVersions.path.length,2);assert.equal(v.cursor,1);
     assert.equal(stored.productionNotes,'B');
     assert.deepEqual(v.operations,original.songVersions.operations);
     assert.equal(stored.specialSaveReceipts.filter(r=>r.action===action).length,1);
    }
    if(action.startsWith('transcription-')){
     const t=stored.importSource.transcription,old=original.importSource.transcription;
     assert.deepEqual(t.rawTracks,old.rawTracks);
     assert.equal(t.cleanup.length,(old.cleanup||[]).length+1);
     assert.equal(stored.midiData.tracks.length,original.midiData.tracks.length+1);
     assert.equal(t.cleanup.at(-1).grid,'8');
     assert.equal(stored.fileReferences.length,1);
     assert.equal(stored.midiData.tracks.at(-1).id,t.cleanup.at(-1).trackId);
    }
    assert.deepEqual(v.edits.slice(0,-1),original.songVersions.edits);
    assert.equal(edit.sessionId,v.sessions[0].id);
    if(action.startsWith('material'))assert.equal(stored.productionHistory.at(-1).editId,edit.id);
    assert.equal(edit.source,action.startsWith('checkpoint-')?'checkpoint-history':action.startsWith('transcription-')?'midi-editor':action.startsWith('material')?'material-library':(action.startsWith('reference')||action.startsWith('pcm'))?'audio-editor':'vocal-editor');
    assert.deepEqual(v.days,original.songVersions.days);
    assert.deepEqual(v.sessions,original.songVersions.sessions);
    const durable=await snapshot(page);
    const retry=await page.evaluate(exercise,{id,action,phase:'retry'});
    assert.equal(retry.ok,true,retry.error);
    if(action==='checkpoint-adopt'||action.startsWith('transcription-'))assert.equal(retry.alreadySaved,true);
    if(action.startsWith('transcription-'))assert.equal(retry.trackId,stored.importSource.transcription.cleanup.at(-1).trackId);
    assert.equal((await read()).revision,stored.revision);
    assert.deepEqual(await snapshot(page),{...durable,settings:before.settings});
    if(action.startsWith('reference'))assert.equal(retry.binaryId,stored.fileReferences[0].binary.id);
    const result=await page.evaluate(async id=>{
     const source=await repo.get(id);
     const r=await app.restoreLongWavArchive(await app.createLongWavArchive(),{settings:false});
     if(!r.ok)throw Error(r.error);
     const copy=r.projects[0];
     const inspect=async p=>{
      const wavs=[];
      for(const a of p.longWavAssets)wavs.push(Array.from(new Uint8Array(await (await app.pcmLoadLongWav(p.projectId,a.id)).arrayBuffer())));
      const original=p.fileReferences?.length?await (await app.loadReferenceFile(p.projectId,'fileReferences',0)).blob.text():null;
      // Restoring a complete Archive deliberately assigns new project and WAV IDs.
      // Compare the checkpoint ledger and relevant content independently of those IDs,
      // and explicitly verify that every snapshot is rebound to the restored owner.
      const snapshotContent=s=>{
       if(s.projectId!==p.projectId||s.projectName!==p.projectName)throw Error('checkpoint-snapshot-owner-not-rebound');
       const assets=(s.longWavAssets||[]).map(({id,...asset})=>{
        const index=p.longWavAssets.findIndex(a=>a.id===id);
        if(index<0||JSON.stringify(p.longWavAssets[index].hashes)!==JSON.stringify(asset.hashes))throw Error('checkpoint-snapshot-wav-not-rebound');
        return {index,...asset};
       });
       return {revision:s.revision,notes:s.productionNotes,midi:s.midiData,lyrics:s.syllableAssignments,pcm:s.pcmMix,assets,
        selected:(s.longWavAssets||[]).findIndex(a=>a.id===s.vocalWorkspace?.selectedAssetId),receipts:s.specialSaveReceipts};
      };
      const v=p.songVersions,versions={...v,
       checkpoints:v.checkpoints.map(({snapshot,...c})=>({...c,snapshot:snapshotContent(snapshot)})),
       operations:v.operations.map(({before,after,...o})=>({...o,before:snapshotContent(before),after:snapshotContent(after)}))};
      let transcription=null;
      if(p.importSource?.transcription){
       const reference=await app.loadReferenceFile(p.projectId,'fileReferences',0);
       const bytes=await reference.blob.arrayBuffer();
       const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
       if(digest!==p.importSource.transcription.sourceSha256)throw Error('transcription-original-hash-mismatch');
       transcription={metadata:p.importSource.transcription,midi:p.midiData,bytes:Array.from(new Uint8Array(bytes))};
      }
      return {wavs,original,transcription,pcm:p.pcmMix,materials:p.materialLibrary,versions,receipts:p.specialSaveReceipts,comp:p.vocalComp,profiles:p.vocalInputProfiles,
       takes:p.longWavAssets.map(a=>[a.name,a.vocalTake,a.mixVersions,a.mixHistory]),selection:p.longWavAssets.findIndex(a=>a.id===p.vocalWorkspace.selectedAssetId)};
     };
     return {different:source.projectId!==copy.projectId,a:await inspect(source),b:await inspect(copy)};
    },id);
    assert.ok(result.different);assert.deepEqual(result.a,result.b);
    if(action.startsWith('reference'))assert.equal(result.a.original,'歌詞の原稿');
    // Use a separate operation after acknowledgement. Losing only the reply must
    // still publish the exact durable state once.
    // In the transcription cases, lose the acknowledgement for the SAME entry
    // after a deliberate new save; the production path must reconcile its commit.
    if(action.startsWith('transcription-')){
     const again=await page.evaluate(exercise,{id,action:action==='transcription-first'?'transcription-existing':action,phase:'lost'});
     assert.equal(again.ok,true,again.error);
     assert.notEqual(again.trackId,retry.trackId);
     assert.equal((await read()).revision,stored.revision+1);
     assert.equal((await read()).importSource.transcription.cleanup.length,stored.importSource.transcription.cleanup.length+1);
     return;
    }
    const another=action==='comp-add'?'reference-add':'comp-add';
    const lost=await page.evaluate(exercise,{id,action:another,phase:'lost'});
    assert.equal(lost.ok,true,lost.error);
    assert.equal((await read()).revision,stored.revision+1);
    assert.equal(await page.evaluate(async id=>JSON.stringify(await repo.get(id))===JSON.stringify(app.state.projects.find(p=>p.projectId===id)),id),true);
   }finally{
    await stop();fs.rmSync(dir,{recursive:true,force:true});
    await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});
   }
  });
 }
};
