'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),{spawn}=require('node:child_process'),{once}=require('node:events'),{createHash}=require('node:crypto'),{chromium}=require('playwright');
const {waitForDevToolsPort}=require('./music-chromium-devtools-port.cjs');
function recoveryBrowser(server,{standalone=false}={}){
 const origin='http://127.0.0.1:'+server.address().port,dir=fs.mkdtempSync('/tmp/nova-delete-crash-');let child,connection;
 async function stop(){if(!child)return;if(child.exitCode!==null||child.signalCode!==null){child=null;return}const exit=once(child,'exit');process.kill(-child.pid,'SIGKILL');const result=await exit;assert.equal(result[1],'SIGKILL');child=null;connection=null}
 async function open(){fs.rmSync(dir+'/DevToolsActivePort',{force:true});const executable=process.env.CHROME_EXECUTABLE||chromium.executablePath();assert.ok(fs.existsSync(executable),'Chromium executable missing');child=spawn(executable,['--headless','--no-sandbox','--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'],{detached:true,stdio:'ignore'});const port=await waitForDevToolsPort(dir+'/DevToolsActivePort',child);connection=await chromium.connectOverCDP('http://127.0.0.1:'+port);const page=await connection.contexts()[0].newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));if(standalone){await page.goto(origin+'/music-studio.html');await page.waitForFunction(()=>window.MusicStudio?.state.loaded)}else{await page.goto(origin);await page.addScriptTag({url:origin+'/app.js'})}assert.equal(await page.evaluate(()=>typeof window.MusicStudio),'object',errors.join(' | '));// Startup owns its default-settings write and first backup check. Complete
 // both before capturing a baseline or installing the crash transaction.
 await page.evaluate(async()=>{
  window.app=window.MusicStudio;
  await app.ready;
  if(!app.state.loaded||app.state.persistenceUnavailable)throw Error('IndexedDB startup failed');
  window.repo=app.indexedDbRepository();app.setRepository(repo);
 });
 return page}
 return {dir,open,stop,connection:()=>connection};
}
  async function snapshot(page){return page.evaluate(async()=>{
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(app.DB_NAME);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
   async function encode(x){if(x instanceof Blob)return{blob:Array.from(new Uint8Array(await x.arrayBuffer())),type:x.type};if(x instanceof ArrayBuffer)return{bytes:Array.from(new Uint8Array(x))};if(ArrayBuffer.isView(x))return{bytes:Array.from(new Uint8Array(x.buffer,x.byteOffset,x.byteLength))};if(Array.isArray(x))return Promise.all(x.map(encode));if(x&&typeof x==='object')return Object.fromEntries(await Promise.all(Object.entries(x).map(async([k,v])=>[k,await encode(v)])));return x}
   try{return Object.fromEntries(await Promise.all(Array.from(db.objectStoreNames).map(async name=>{const rows=await new Promise((resolve,reject)=>{const r=db.transaction(name).objectStore(name).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});return[name,await encode(rows)]})))}finally{db.close()}
  })}
test('journal and backup deletions roll back on SIGKILL and commit completely on retry',{timeout:120000},async()=>{
 let archivePrefix,archiveLength;
 const source=fs.readFileSync('music-studio.js'),server=http.createServer((req,res)=>{
  if(req.url==='/interrupted-archive.nova'){
   res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename=interrupted-archive.nova','Content-Length':archiveLength});
   res.write(archivePrefix);
   return; // Hold the remaining bytes until Chromium is killed.
  }
  res.writeHead(200,{'Content-Type':req.url==='/app.js'?'text/javascript; charset=utf-8':'text/html; charset=utf-8'});res.end(req.url==='/app.js'?source:'<!doctype html><body>Delete recovery</body>')});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const {dir,open,stop,connection}=recoveryBrowser(server);
 try{
  let page=await open();
  await page.evaluate(async()=>{const meta={id:'journal',owner:'song',next:0,consumed:0,frames:0,rate:48000,updatedAt:1,closed:false};await repo.createVocalJournal(meta);await repo.appendVocalJournal('journal',0,new Int16Array([11,-22,33]).buffer,{test:'bytes'});const m=await repo.getVocalJournal('journal');await repo.sealVocalJournal('journal',m);await repo.putAutoBackup({backupId:'protected',createdAt:'2026-11-05T00:00:00Z',snapshot:{sentinel:'retained'}})});
  const expected=await page.evaluate(async()=>({meta:await repo.getVocalJournal('journal'),bytes:Array.from(new Uint8Array((await repo.getVocalJournalChunk('journal:0')).bytes)),backups:await repo.listAutoBackups()}));
  for(const kind of ['journal','backup']){
   await page.evaluate(kind=>{const original=IDBObjectStore.prototype.delete;IDBObjectStore.prototype.delete=function(key){const request=original.call(this,key),store=this;if(!window.deleteHeld){window.deleteHeld=true;const loop=()=>{const q=store.get(key);q.onsuccess=loop};loop()}return request};window.pendingDelete=kind==='journal'?repo.getVocalJournal('journal').then(m=>repo.deleteVocalJournal('journal',m)):repo.deleteAutoBackup('protected');},kind);
   await page.waitForFunction(()=>window.deleteHeld===true);await stop();page=await open();
   const actual=await page.evaluate(async()=>({meta:await repo.getVocalJournal('journal'),bytes:Array.from(new Uint8Array((await repo.getVocalJournalChunk('journal:0')).bytes)),backups:await repo.listAutoBackups()}));assert.deepEqual(actual,expected,kind+' interrupted transaction must restore exact metadata, bytes and backup');
  }
  // An in-transaction guard must abort before any journal chunk is deleted.
  assert.equal(await page.evaluate(async()=>{const m=await repo.getVocalJournal('journal');try{await repo.deleteVocalJournal('journal',m,()=>{throw Error('repository-switched')});return false}catch(e){return e.message==='repository-switched'&&!!await repo.getVocalJournalChunk('journal:0')}}),true);
  await page.evaluate(async()=>{await repo.deleteVocalJournal('journal',await repo.getVocalJournal('journal'));await repo.deleteAutoBackup('protected')});await stop();page=await open();
  assert.deepEqual(await page.evaluate(async()=>({meta:await repo.getVocalJournal('journal')||null,chunk:await repo.getVocalJournalChunk('journal:0')||null,backups:await repo.listAutoBackups()})),{meta:null,chunk:null,backups:[]});

  // Use a real FileSystemWritableFileStream. Replace only the OS picker with
  // an OPFS handle so the test can choose a destination without a desktop.
  const jsonName='manual-backup.json';
  await page.evaluate(async name=>{
   await app.refresh();
   const directory=await navigator.storage.getDirectory();
   const handle=await directory.getFileHandle(name,{create:true});
   window.showSaveFilePicker=async()=>({
    name, getFile:()=>handle.getFile(),
    async createWritable(options){
     const stream=await handle.createWritable(options);
     return {
      async write(blob){
       await stream.write(blob.slice(0,Math.floor(blob.size/2)));
       window.jsonWriteHeld=true;
       await new Promise(()=>{});
      },
      close:()=>stream.close(),abort:()=>stream.abort()
     };
    }
   });
   void app.exportBackup(false,true);
  },jsonName);
  await page.waitForFunction(()=>window.jsonWriteHeld);
  await stop();page=await open();
  const jsonWrite=await page.evaluate(async name=>{
   await app.refresh();
   const directory=await navigator.storage.getDirectory();
   const handle=await directory.getFileHandle(name);
   const interruptedSize=(await handle.getFile()).size;
   window.showSaveFilePicker=async()=>handle;
   const result=await app.exportBackup(false,true);
   return {interruptedSize,result};
  },jsonName);
  assert.equal(jsonWrite.interruptedSize,0,'unclosed JSON write must leave no partial backup');
  assert.equal(jsonWrite.result.completion,'file-written-verified');
  await stop();page=await open();
  const jsonRetry=await page.evaluate(async name=>{
   await app.refresh();
   const directory=await navigator.storage.getDirectory();
   const handle=await directory.getFileHandle(name);
   const before=await (await handle.getFile()).text();
   window.showSaveFilePicker=async()=>handle;
   const result=await app.exportBackup(false,true);
   const after=await (await handle.getFile()).text();
   return {result,valid:app.validateBackup(JSON.parse(before)).valid,unchanged:before===after};
  },jsonName);
  assert.deepEqual(jsonRetry,{result:{ok:false,error:'backup-destination-exists'},valid:true,unchanged:true});

  // Check retained history identities through physical transaction rollback and
  // process loss after commit, before the application's save promise resolves.
  const historySong='special-save-crash';
  await page.evaluate(async id=>{
   await repo.put(app.makeProject({projectId:id,projectName:'Special save crash song'}));
  },historySong);
  const historyActions=[
   ['session-start','productionSessionSave',['start','Test session'],'sessions'],
   ['daily-save','productionDaySave',['2026-12-02','Test daily save'],'days'],
   ['checkpoint-save','versionSave',['Working checkpoint'],'checkpoints'],
   ['finished-checkpoint','versionSave',['Finished checkpoint',{kind:'finished'}],'checkpoints'],
   ['session-finish','productionSessionSave',['finish','End test session'],'sessions'],
   ['checkpoint-adopt','versionApply',[],'operations',''],
   ['checkpoint-undo','versionUndoRedo',[-1],'operations','Notes after checkpoint'],
   ['checkpoint-redo','versionUndoRedo',[1],'operations','']
  ];
  const history=page=>page.evaluate(id=>repo.get(id),historySong);
  for(const [action,method,args,ledger,expectedNotes] of historyActions){
   if(action==='checkpoint-adopt'){
    await page.evaluate(async id=>{
     const project=await repo.get(id);
     await repo.compareAndPut({...project,productionNotes:'Notes after checkpoint',revision:project.revision+1},JSON.stringify(project));
    },historySong);
   }
   const before=await history(page);
   await page.evaluate(async ({id,method,args})=>{
    await app.refresh();
    if(method==='versionApply'){
     const checkpoint=(await repo.get(id)).songVersions.checkpoints.at(-1);
     const preview=app.versionPreview(id,checkpoint.id,['notes']);
     if(!preview.ok)throw Error(preview.error);
    }
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value){
     const request=put.apply(this,arguments);
     if(value?.projectId===id){
      const keepAlive=()=>{this.get(id).onsuccess=keepAlive};
      request.addEventListener('success',()=>{
       window.specialSaveHeld=true;
       keepAlive();
      },{once:true});
     }
     return request;
    };
    void app[method](id,...args);
   },{id:historySong,method,args});
   await page.waitForFunction(()=>window.specialSaveHeld);
   await stop();page=await open();
   assert.deepEqual(await history(page),before,`${action}: interrupted transaction must roll back`);
   await page.evaluate(async ({id,method,args})=>{
    await app.refresh();
    if(method==='versionApply'){
     const checkpoint=(await repo.get(id)).songVersions.checkpoints.at(-1);
     const preview=app.versionPreview(id,checkpoint.id,['notes']);
     if(!preview.ok)throw Error(preview.error);
    }
    const write=repo.compareAndPut.bind(repo);
    repo.compareAndPut=async(...params)=>{
     await write(...params);
     window.specialSaveCommitted=true;
     await new Promise(()=>{});
    };
    void app[method](id,...args);
   },{id:historySong,method,args});
   await page.waitForFunction(()=>window.specialSaveCommitted);
   await stop();page=await open();
   const after=await history(page);
   const receipt=after.specialSaveReceipts.at(-1);
   assert.equal(receipt.action,action);
   assert.equal(after.specialSaveReceipts.length,(before.specialSaveReceipts?.length||0)+1);
   assert.equal(new Set(after.specialSaveReceipts.map(item=>item.id)).size,after.specialSaveReceipts.length);
   assert.equal(after.songVersions[ledger].filter(item=>item.id===receipt.entryId).length,1);
   if(expectedNotes!==undefined){
    assert.equal(after.productionNotes,expectedNotes);
    assert.equal(after.songVersions.cursor,action==='checkpoint-undo'?0:1);
    assert.equal(receipt.entryId,after.songVersions.path[0]);
   }
   assert.equal(receipt.sourceProjectId,historySong);
   assert.equal(receipt.sourceRevision,before.revision);
   assert.equal(receipt.revision,after.revision);
   if(['session-start','session-finish','daily-save','checkpoint-save','finished-checkpoint'].includes(action)){
    const retry=await page.evaluate(async ({id,method,args})=>{
     await app.refresh();
     return app[method](id,...args);
    },{id:historySong,method,args});
    if(method==='productionSessionSave')assert.equal(retry.ok,false);
    else assert.equal(retry.alreadySaved,true,`${action}: retry must find the saved receipt`);
    assert.deepEqual(await history(page),after,`${action}: retry must keep the revision and each history ID`);
   }
  }
  // A later history entry must not make an identical save in the same session look new.
  const crossSave=await page.evaluate(async id=>{
   const check=result=>{if(!result.ok)throw Error(result.error);return result};
   await app.refresh();
   check(await app.productionSessionSave(id,'start','Cross-save verification'));
   const day=['2026-12-05','Daily record before checkpoint'];
   check(await app.productionDaySave(id,...day));
   check(await app.versionSave(id,'Working checkpoint after daily record'));
   if(!check(await app.productionDaySave(id,...day)).alreadySaved)throw Error('daily retry duplicated its receipt');
   check(await app.productionDaySave(id,'2026-12-05','Separate daily record'));
   const project=await repo.get(id);
   const retry=check(await app.versionSave(id,'Working checkpoint after daily record'));
   const unchanged=JSON.stringify(project)===JSON.stringify(await repo.get(id));
   check(await app.productionSessionSave(id,'finish','End first session'));
   check(await app.productionSessionSave(id,'start','New session'));
   const next=check(await app.versionSave(id,'Working checkpoint after daily record'));
   return {alreadySaved:retry.alreadySaved,unchanged,nextSessionRecorded:!next.alreadySaved,
    differentReceipt:next.project.specialSaveReceipts.at(-1).entryId!==project.songVersions.checkpoints.at(-1).id};
  },historySong);
  assert.deepEqual(crossSave,{alreadySaved:true,unchanged:true,nextSessionRecorded:true,differentReceipt:true});
  await page.evaluate(id=>repo.delete(id),historySong);

  // Exercise the production Archive route against physical IndexedDB. Hold the
  // real add transaction only after a request succeeds, then kill the process.
  const archiveBytes=await page.evaluate(async()=>{
   await repo.putSettings(app.defaultSettings('2026-11-12T00:00:00.000Z'));
   const p=app.makeProject({projectId:'archive-source',projectName:'Protected Archive',bpm:92,key:'Dm',
    midiData:{ppq:480,tempo:92,timeSignature:{numerator:4,denominator:4},tracks:[
     {id:'archive-melody',channel:1,notes:[{pitch:62,startTick:0,durationTicks:480,velocity:88}]},
     {id:'archive-bass',channel:2,notes:[{pitch:38,startTick:0,durationTicks:480,velocity:88}]}
    ]}});await repo.put(p);app.state.projects=[p];
   for(const [method,args] of [['productionSessionSave',[p.projectId,'start','Archive session']],['productionDaySave',[p.projectId,'2026-11-05','Archive day']]]){const r=await app[method](...args);if(!r.ok)throw Error(r.error)}
   const b=new ArrayBuffer(244),v=new DataView(b),tag=(at,text)=>Array.from(text).forEach((c,i)=>v.setUint8(at+i,c.charCodeAt(0)));
   tag(0,'RIFF');v.setUint32(4,236,true);tag(8,'WAVE');tag(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,'data');v.setUint32(40,200,true);for(let i=0;i<100;i++)v.setInt16(44+i*2,i*31-1500,true);
   app.pcmOpen(p.projectId);const file=new Blob([b],{type:'audio/wav'});file.name='archive-source.wav';const r=await app.pcmImportLongFile(file,p.projectId);if(!r.ok)throw Error(r.error);
   const bytes=new Int16Array([11,-22,33]).buffer,hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
   await repo.createVocalJournal({id:'archive-journal',format:'nova-vocal-journal-v1',owner:p.projectId,rate:48000,startTick:0,latencyMs:0,next:0,frames:0,consumed:0,updatedAt:1,closed:false});
   await repo.appendVocalJournal('archive-journal',0,bytes,[hash]);await repo.sealVocalJournal('archive-journal',await repo.getVocalJournal('archive-journal'));
   return Array.from(new Uint8Array(await (await app.createLongWavArchive()).arrayBuffer()));
  });
  const archiveBaseline=await snapshot(page);
  await page.evaluate(()=>{
   const read=repo.getLongWav.bind(repo);
   repo.getLongWav=async(...args)=>{
    const record=await read(...args);
    window.archiveExportRead=true;
    await new Promise(()=>{});
    return record;
   };
   void app.exportLongWavArchive();
  });
  await page.waitForFunction(()=>window.archiveExportRead===true);
  await stop();page=await open();
  await page.evaluate(()=>app.refresh());
  assert.deepEqual(await snapshot(page),archiveBaseline,'interrupted export must leave IndexedDB untouched');
  const switched=await page.evaluate(async()=>{
   const read=repo.getLongWav.bind(repo);
   const other=app.memoryRepository();
   repo.getLongWav=async(...args)=>{
    const record=await read(...args);
    app.setRepository(other);
    return record;
   };
   try{return await app.exportLongWavArchive()}
   finally{repo.getLongWav=read;app.setRepository(repo)}
  });
  assert.equal(switched.ok,false,'stale Archive must not reach the download');
  await page.evaluate(()=>app.refresh());
  const downloadDir=fs.mkdtempSync(dir+'/downloads-');
  const cdp=await connection().newBrowserCDPSession();
  await cdp.send('Browser.setDownloadBehavior',{behavior:'allowAndName',downloadPath:downloadDir,eventsEnabled:true});
  archiveLength=archiveBytes.length;
  archivePrefix=Buffer.from(archiveBytes.slice(0,Math.floor(archiveLength/2)));
  // Blob URLs complete too quickly to hold at a known byte boundary. Route
  // this export's link through a gated response with the exact Archive prefix.
  await page.evaluate(()=>{
   URL.createObjectURL=()=>location.origin+'/interrupted-archive.nova';
   void app.exportLongWavArchive();
  });
  let partial;
  const deadline=Date.now()+10000;
  while(!partial&&Date.now()<deadline){
   for(const name of fs.readdirSync(downloadDir)){
    const bytes=fs.readFileSync(downloadDir+'/'+name);
    if(bytes.length===archivePrefix.length)partial=bytes;
   }
   if(!partial)await new Promise(resolve=>setTimeout(resolve,25));
  }
  assert.deepEqual(partial,archivePrefix,'Chromium must write the exact prefix before SIGKILL');
  assert.ok(partial.length<archiveLength);
  await stop();page=await open();
  assert.deepEqual(await snapshot(page),archiveBaseline,'killing Chromium during partial Archive file write must leave IndexedDB untouched');
  await page.evaluate(()=>app.refresh());
  const downloadReady=page.waitForEvent('download',{timeout:10000});
  const exported=await page.evaluate(()=>app.exportLongWavArchive());
  assert.equal(exported.ok,true,exported.error);
  const download=await downloadReady;
  const file=dir+'/retried.nova';
  await download.saveAs(file);
  const downloaded=fs.readFileSync(file);
  assert.deepEqual(downloaded,Buffer.from(archiveBytes),'retried real Archive must match the original manifest and binary bytes');
  await stop();page=await open();
  assert.deepEqual(await snapshot(page),archiveBaseline,'successful export must leave IndexedDB untouched across restart');

  await page.evaluate(bytes=>{
   const original=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(value,...args){const request=original.call(this,value,...args),store=this;if(store.name==='projects')request.addEventListener('success',()=>{const loop=()=>{const q=store.get(value.projectId);q.onsuccess=loop};loop();window.archiveHeld=true});return request};
   window.pendingArchive=app.restoreLongWavArchive(new Blob([new Uint8Array(bytes)]));
  },Array.from(downloaded));
  await page.waitForFunction(()=>window.archiveHeld===true);await stop();page=await open();
  assert.deepEqual(await snapshot(page),archiveBaseline,'Archive SIGKILL must roll back every store including WAV, journal, settings and history');
  await page.evaluate(async bytes=>{
   await app.refresh();
   const write=repo.restoreLongArchive;
   repo.restoreLongArchive=async(...args)=>{
    await write(...args);
    window.archiveCommittedId=args[0][0].projectId;
    await new Promise(()=>{});
   };
   void app.restoreLongWavArchive(new Blob([new Uint8Array(bytes)]));
  },Array.from(downloaded));
  await page.waitForFunction(()=>Boolean(window.archiveCommittedId));
  const restoredId=await page.evaluate(()=>window.archiveCommittedId);
  await stop();page=await open();
  const afterRestore=await snapshot(page);
  assert.equal(afterRestore.projects.length,2);assert.equal(afterRestore.longWavBinaries.length,2);assert.equal(afterRestore.vocalJournals.length,2);assert.equal(afterRestore.vocalJournalChunks.length,2);
  const src=afterRestore.projects.find(p=>p.projectId==='archive-source'),copy=afterRestore.projects.find(p=>p.projectId===restoredId);
  const restoreEvent=copy.productionHistory.at(-1);
  assert.equal(restoreEvent.type,'archive-restore');
  assert.equal(restoreEvent.projectId,restoredId);
  assert.equal(restoreEvent.sourceProjectId,src.projectId);
  assert.equal(restoreEvent.sourceRevision,src.revision);
  assert.deepEqual(restoreEvent.archiveHashes,[createHash('sha256').update(downloaded).digest('hex')]);
  assert.equal(afterRestore.projects.flatMap(p=>p.productionHistory||[]).filter(e=>e.id===restoreEvent.id).length,1);
  assert.equal(src.midiData.tracks[0].notes[0].pitch,62);
  assert.deepEqual(copy.midiData,src.midiData);
  assert.deepEqual(copy.musicalSettings,src.musicalSettings);
  assert.deepEqual(copy.songVersions,src.songVersions,'Archive must retain session, daily and automatic edit links');
  assert.equal(copy.songVersions.days[0].sessionId,copy.songVersions.sessions[0].id);
  assert.deepEqual(afterRestore.longWavBinaries[0].blob||afterRestore.longWavBinaries[0].parts,afterRestore.longWavBinaries[1].blob||afterRestore.longWavBinaries[1].parts);
  await stop();page=await open();assert.deepEqual(await snapshot(page),afterRestore,'retried Archive must persist completely across SIGKILL');

  const stalePreview=await page.evaluate(async bytes=>{
   await app.refresh();
   const file=new File([new Uint8Array(bytes)],'same-archive.nova');
   const list=repo.list;
   let preview;
   try{
    // Emulate a preview whose project list predates another tab's commit.
    repo.list=async()=>(await list()).filter(project=>project.projectId==='archive-source');
    preview=await app.previewLongWavArchive(file);
   }finally{repo.list=list}
   if(!preview.ok)throw Error(preview.error);
   const retry=await app.restorePreviewedArchive();
   return {priorCount:preview.preview.priorRestores.length,retry,refreshed:app.archiveTransfer.preview.priorRestores};
  },Array.from(downloaded));
  assert.equal(stalePreview.priorCount,0);
  assert.equal(stalePreview.retry.error,'archive-already-restored');
  assert.deepEqual(stalePreview.refreshed,[{projectId:restoredId,projectName:copy.projectName,sourceId:'archive-source'}]);
  assert.deepEqual(await snapshot(page),afterRestore,'a stale preview must not commit a second copy or write additional WAV bytes');

  const repeated=await page.evaluate(async bytes=>{
   await app.refresh();
   const file=new File([new Uint8Array(bytes)],'same-archive.nova');
   const preview=await app.previewLongWavArchive(file);
   if(!preview.ok)throw Error(preview.error);
   const retry=await app.restorePreviewedArchive();
   return {priorRestores:preview.preview.priorRestores,retry};
  },Array.from(downloaded));
  assert.deepEqual(repeated.priorRestores,[{projectId:restoredId,projectName:copy.projectName,sourceId:'archive-source'}]);
  assert.equal(repeated.retry.error,'archive-already-restored');
  assert.deepEqual(await snapshot(page),afterRestore,'reselecting after a lost completion must not duplicate the restored song');
  const another=await page.evaluate(()=>app.restorePreviewedArchive(true));
  assert.equal(another.ok,true,another.error);
  assert.notEqual(another.projects[0].projectId,restoredId);
  const afterExplicitCopy=await snapshot(page);
  const explicitCopy=afterExplicitCopy.projects.find(p=>p.projectId===another.projects[0].projectId);
  assert.deepEqual(explicitCopy.productionHistory.at(-1).archiveHashes,restoreEvent.archiveHashes);
  assert.notEqual(explicitCopy.productionHistory.at(-1).id,restoreEvent.id);

  const beforeAutomaticWrite=await snapshot(page);
  await page.evaluate(async()=>{
   await app.refresh();
   app.state.settings=app.normalizeSettings({backup:{automaticEnabled:true,intervalHours:1,maxCopies:1}});
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(value,...args){
    const request=put.call(this,value,...args);
    if(this.name===app.AUTO_BACKUP_STORE_NAME&&value.archive){
     request.addEventListener('success',()=>{
      const hold=()=>{this.get(value.backupId).onsuccess=hold};
      hold();
      window.automaticWriteHeld=true;
     },{once:true});
    }
    return request;
   };
   void app.runAutoBackupCheck('2026-11-12T00:00:00Z');
  });
  await page.waitForFunction(()=>window.automaticWriteHeld===true);
  await stop();page=await open();
  assert.deepEqual(await snapshot(page),beforeAutomaticWrite,'interrupted automatic Archive publication must roll back the backup record and bytes');

  const retained=await page.evaluate(async()=>{
   await app.refresh();
   app.state.settings=app.normalizeSettings({backup:{automaticEnabled:true,intervalHours:1,maxCopies:1}});
   const prior={backupId:'previous-generation',createdAt:'2026-11-01T00:00:00Z',signature:'old',snapshot:{protected:true}};
   await repo.putAutoBackup(prior);
   const remove=IDBObjectStore.prototype.delete;
   IDBObjectStore.prototype.delete=function(key){
    const request=remove.call(this,key);
    if(key===prior.backupId)request.addEventListener('success',()=>{app.state.settings.backup.maxCopies=2});
    return request;
   };
   const receipt=await app.runAutoBackupCheck('2026-11-12T00:00:00Z');
   if(!receipt.created||receipt.cleanupWarning!=='backup-state-conflict')throw Error(JSON.stringify(receipt));
   const stored=await repo.getAutoBackup(receipt.backup.backupId);
   if(JSON.stringify(await repo.getAutoBackup(prior.backupId))!==JSON.stringify(prior))throw Error('retention change did not abort deletion');
   const bytes=async blob=>Array.from(new Uint8Array(await blob.arrayBuffer()));
   const expected=await bytes(receipt.backup.archive);
   if(JSON.stringify(await bytes(stored.archive))!==JSON.stringify(expected))throw Error('published backup differs from receipt');
   return {prior,created:stored.backupId,bytes:expected};
  });
  await stop();page=await open();
  const persisted=await page.evaluate(async ({prior,created})=>{
   const copy=await repo.getAutoBackup(created);
   return {prior:await repo.getAutoBackup(prior.backupId),created:copy.backupId,bytes:Array.from(new Uint8Array(await copy.archive.arrayBuffer()))};
  },retained);
  assert.deepEqual(persisted,retained,'both backup generations must survive restart after the retention conflict');
  async function configurePruning(page){
   await page.evaluate(async()=>{
    await app.refresh();
    app.state.settings=app.normalizeSettings({backup:{automaticEnabled:true,intervalHours:1,maxCopies:1}});
   });
  }
  await configurePruning(page);
  await page.evaluate(async()=>{
   await repo.putAutoBackup({backupId:'older-generation',createdAt:'2026-10-31T00:00:00Z',snapshot:{older:true}});
   const remove=IDBObjectStore.prototype.delete;
   IDBObjectStore.prototype.delete=function(key){
    const request=remove.call(this,key);
    if(key==='older-generation')request.addEventListener('success',()=>{
     const hold=()=>{this.get(key).onsuccess=hold};
     hold();
     window.pruningHeld=true;
    });
    return request;
   };
   void app.runAutoBackupCheck('2026-11-12T00:01:00Z');
  });
  await page.waitForFunction(()=>window.pruningHeld===true);
  await stop();page=await open();
  const ids=()=>page.evaluate(async()=>(await repo.listAutoBackups()).map(copy=>copy.backupId).sort());
  assert.deepEqual(await ids(),[retained.created,'older-generation'].sort(),'earlier deletion committed, active deletion rolled back');
  await configurePruning(page);
  const cleanup=await page.evaluate(()=>app.runAutoBackupCheck('2026-11-12T00:02:00Z'));
  assert.equal(cleanup.reason,'not-due');
  assert.equal(cleanup.created,false);
  assert.equal(cleanup.cleanupWarning,undefined);
  await stop();page=await open();
  assert.deepEqual(await ids(),[retained.created]);
  const remaining=await page.evaluate(async id=>Array.from(new Uint8Array(await (await repo.getAutoBackup(id)).archive.arrayBuffer())),retained.created);
  assert.deepEqual(remaining,retained.bytes);

  const generations=await page.evaluate(async bytes=>{
   await app.refresh();
   window.confirm=()=>true;
   const source=app.state.projects.find(project=>project.projectId==='archive-source');
   await app.loadSettings();
   const jsonSong=app.makeProject({projectId:'json-generation-song',projectName:'JSON generation'});
   app.state.projects=[jsonSong];
   const snapshot=app.backupObject();
   await app.refresh();
   await repo.putAutoBackup({backupId:'json-generation',createdAt:'2026-11-10T00:00:00Z',snapshot});
   await repo.putAutoBackup({backupId:'archive-generation',createdAt:'2026-11-11T00:00:00Z',snapshot,archive:new Blob([new Uint8Array(bytes)])});
   await app.loadAutoBackups();
   const read=repo.getAutoBackup;
   const other=app.memoryRepository();
   repo.getAutoBackup=async id=>{
    const record=await read(id);
    app.setRepository(other);
    return record;
   };
   await app.restoreAutoBackup('json-generation');
   if((await other.list()).length||app.archiveTransfer.preview)throw Error('backup crossed storage switch');
   repo.getAutoBackup=read;
   app.setRepository(repo);
   await app.loadAutoBackups();
   const beforeJson=await repo.list(), settingsBeforeJson=await repo.getSettings();
   const add=IDBObjectStore.prototype.add;
   let switchedDuringWrite=false;
   IDBObjectStore.prototype.add=function(value,...args){
    const request=add.call(this,value,...args);
    if(value.projectId===jsonSong.projectId)request.addEventListener('success',()=>{
     switchedDuringWrite=true;
     app.setRepository(other);
    });
    return request;
   };
   try{
    const aborted=await app.restoreAutoBackup('json-generation');
    if(!switchedDuringWrite||aborted?.committed||JSON.stringify(await repo.list())!==JSON.stringify(beforeJson)||
      JSON.stringify(await repo.getSettings())!==JSON.stringify(settingsBeforeJson))throw Error('JSON switch did not roll back atomically');
   }finally{IDBObjectStore.prototype.add=add}
   app.setRepository(repo);
   await app.loadAutoBackups();
   const writeJson=repo.restoreMetadata;
   let jsonWrites=0;
   repo.restoreMetadata=async(...args)=>{
    jsonWrites++;
    await writeJson(...args);
    app.setRepository(other);
    throw Error('JSON notification lost after commit and destination switch');
   };
   const json=await app.restoreAutoBackup('json-generation');
   repo.restoreMetadata=writeJson;
   if(!json?.committed||!json.staleAfterCommit||jsonWrites!==1||json.added!==1||
     (await other.list()).length||await other.getSettings())throw Error('JSON retry lost its commit or wrote to the new destination');
   const jsonProject=await repo.get(jsonSong.projectId);
   const event=jsonProject.productionHistory.at(-1);
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(snapshot)))),
     byte=>byte.toString(16).padStart(2,'0')).join('');
   if(event.type!=='json-restore'||event.sourceProjectId!==jsonSong.projectId||event.projectId!==jsonProject.projectId||
     event.sourceRevision!==jsonSong.revision||event.jsonHashes.length!==1||event.jsonHashes[0]!==hash||
     JSON.stringify(jsonProject.songVersions)!==JSON.stringify(jsonSong.songVersions)||
     (await repo.list()).flatMap(project=>project.productionHistory||[]).filter(row=>row.id===event.id).length!==1)
    throw Error('JSON generation provenance mismatch');
   app.setRepository(repo);
   await app.loadAutoBackups();
   for(const restoreSettings of [false,true]){
    const destinationSettings={...app.defaultSettings(),acceptanceMarker:'destination'};
    await repo.putSettings(destinationSettings);
    await app.loadSettings();
    const preview=await app.restoreAutoBackup('archive-generation');
    if(!preview?.ok)throw Error('generation preview failed');
    app.setArchiveRestoreSettings(restoreSettings);
    const write=repo.restoreLongArchive;
    const before=await repo.list();
    repo.restoreLongArchive=async(...args)=>{
     app.setRepository(other);
     return write(...args);
    };
    const aborted=await app.restorePreviewedArchive(true);
    if(aborted.ok||JSON.stringify(await repo.list())!==JSON.stringify(before))throw Error('stale Archive generation committed');
    repo.restoreLongArchive=write;
    app.setRepository(repo);
    await app.loadAutoBackups();
    if(!(await app.restoreAutoBackup('archive-generation'))?.ok)throw Error('generation retry preview failed');
    app.setArchiveRestoreSettings(restoreSettings);
    const restored=await app.restorePreviewedArchive(true);
    if(!restored.ok||!restored.committed||restored.projects.length!==1)throw Error('Archive generation retry failed');
    const persistedSettings=await repo.getSettings();
    if((persistedSettings.acceptanceMarker==='destination')===restoreSettings)throw Error('Archive settings choice was ignored');
    const project=await repo.get(restored.projects[0].projectId);
    const wav=await app.pcmLoadLongWav(project.projectId,project.longWavAssets[0].id);
    const sourceWav=await app.pcmLoadLongWav(source.projectId,source.longWavAssets[0].id);
    if(JSON.stringify(Array.from(new Uint8Array(await wav.arrayBuffer())))!==JSON.stringify(Array.from(new Uint8Array(await sourceWav.arrayBuffer()))))throw Error('Archive generation WAV mismatch');
    if(JSON.stringify(project.midiData)!==JSON.stringify(source.midiData)||
      JSON.stringify(project.musicalSettings)!==JSON.stringify(source.musicalSettings))throw Error('Archive generation song mismatch');
    const event=project.productionHistory.at(-1);
    const digest=await crypto.subtle.digest('SHA-256',new Uint8Array(bytes));
    const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
    if(event.sourceProjectId!==source.projectId||event.projectId!==project.projectId||event.archiveHashes[0]!==hash||
      JSON.stringify(project.songVersions)!==JSON.stringify(source.songVersions))throw Error('Archive generation provenance mismatch');
   }
   return (await repo.listAutoBackups()).map(record=>record.backupId).sort();
  },Array.from(downloaded));
  assert.deepEqual(generations,[retained.created,'archive-generation','json-generation'].sort());
  const generationState=await snapshot(page);
  await stop();page=await open();
  assert.deepEqual(await snapshot(page),generationState,'restored generations and histories must survive restart');

  const repeatedGenerations=await page.evaluate(async()=>{
   await app.refresh();
   await app.loadAutoBackups();
   const confirmations=[];
   window.confirm=message=>{confirmations.push(message);return confirmations.length===1};
   const json=await app.restoreAutoBackup('json-generation');
   window.confirm=()=>true;
   const archive=await app.restoreAutoBackup('archive-generation');
   if(!archive.ok)throw Error(archive.error);
   return {
    jsonError:json.message,
    jsonConfirmations:confirmations.length,
    archivePriorCopies:archive.preview.priorRestores.length,
    archiveError:(await app.restorePreviewedArchive()).error
   };
  });
  assert.deepEqual(repeatedGenerations,{
   jsonError:'json-backup-already-restored',
   jsonConfirmations:2,
   archivePriorCopies:4,
   archiveError:'archive-already-restored'
  });
  assert.deepEqual(await snapshot(page),generationState,'retrying either automatic backup must not duplicate songs, binaries, or history');


  async function selectAutomaticArchive(page){
   await page.evaluate(async id=>{
    await app.refresh();
    await app.loadAutoBackups();
    window.confirm=()=>true;
    const result=await app.restoreAutoBackup(id);
    if(!result.ok)throw Error(result.error);
    app.setArchiveRestoreSettings(false);
   },retained.created);
  }

  await selectAutomaticArchive(page);
  await page.evaluate(()=>{
   const add=IDBObjectStore.prototype.add;
   IDBObjectStore.prototype.add=function(value,...args){
    const request=add.call(this,value,...args);
    if(this.name===app.STORE_NAME)request.addEventListener('success',()=>{
     const hold=()=>{this.get(value.projectId).onsuccess=hold};
     hold();
     window.automaticRestoreHeld=true;
    },{once:true});
    return request;
   };
   void app.restorePreviewedArchive();
  });
  await page.waitForFunction(()=>window.automaticRestoreHeld===true);
  await stop();page=await open();
  assert.deepEqual(await snapshot(page),generationState,'automatic restore must roll back every store before commit');

  await selectAutomaticArchive(page);
  await page.evaluate(()=>{
   const write=repo.restoreLongArchive;
   repo.restoreLongArchive=async(...args)=>{
    await write(...args);
    window.automaticRestoreCommitted=args[0].map(project=>project.projectId);
    await new Promise(()=>{});
   };
   void app.restorePreviewedArchive();
  });
  await page.waitForFunction(()=>window.automaticRestoreCommitted?.length>0);
  const automaticIds=await page.evaluate(()=>window.automaticRestoreCommitted);
  await stop();page=await open();
  const automaticResult=await snapshot(page);
  assert.equal(automaticResult.projects.length,generationState.projects.length+automaticIds.length);
  assert.deepEqual(automaticResult.settings,generationState.settings);
  const automaticArchiveHash=createHash('sha256').update(Buffer.from(retained.bytes)).digest('hex');
  for(const id of automaticIds){
   const project=automaticResult.projects.find(row=>row.projectId===id);
   const receipt=project.productionHistory.at(-1);
   const original=generationState.projects.find(row=>row.projectId===receipt.sourceProjectId);
   assert.equal(receipt.type,'archive-restore');
   assert.equal(receipt.projectId,id);
   assert.equal(receipt.sourceRevision,original.revision);
   assert.deepEqual(receipt.archiveHashes,[automaticArchiveHash]);
   assert.deepEqual(project.midiData,original.midiData);
   assert.deepEqual(project.musicalSettings,original.musicalSettings);
   assert.deepEqual(project.songVersions,original.songVersions);
  }
  const comparedWavs=await page.evaluate(async ids=>{
   const hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())));
   let compared=0;
   for(const id of ids){
    const project=await repo.get(id);
    const original=await repo.get(project.productionHistory.at(-1).sourceProjectId);
    for(const [index,asset] of project.longWavAssets.entries()){
     const newWav=await app.pcmLoadLongWav(id,asset.id);
     const oldWav=await app.pcmLoadLongWav(original.projectId,original.longWavAssets[index].id);
     if(JSON.stringify(await hash(newWav))!==JSON.stringify(await hash(oldWav)))throw Error('automatic restore WAV hash mismatch');
     compared++;
    }
   }
   return compared;
  },automaticIds);
  assert.ok(comparedWavs>0);
  await selectAutomaticArchive(page);
  assert.equal((await page.evaluate(()=>app.restorePreviewedArchive())).error,'archive-already-restored');
  assert.deepEqual(await snapshot(page),automaticResult,'automatic restore retry after SIGKILL must leave every store unchanged');

  // Interrupt split-take recovery after take 1 is durable, before the
  // application starts take 2. Restart must resume at the stored PCM offset.
  await page.evaluate(async()=>{
   const song=app.makeProject({projectId:'split-recovery',projectName:'Split recovery'});
   await repo.put(song);
   await app.refresh();
   const id='split-journal',takeFrames=800;
   const recordingPlan={format:'nova-vocal-recording-plan-v1',startTick:0,endTick:96,transportTick:0,
    latencyMs:0,countInBeats:0,cycles:3,gapless:true,accompaniment:false};
   const cycle={format:'nova-vocal-cycle-v1',groupId:'split-group',index:1,total:3,startTick:0,endTick:96,countInBeats:0};
   await repo.createVocalJournal({id,owner:song.projectId,format:'nova-vocal-journal-v1',rate:8000,
    startTick:0,latencyMs:0,next:0,frames:0,consumed:0,updatedAt:1,closed:false,takeFrames,recordingPlan,cycle});
   const samples=Int16Array.from({length:2000},(_,i)=>i-1000);
   const digest=await crypto.subtle.digest('SHA-256',samples);
   const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
   await repo.appendVocalJournal(id,0,samples.buffer,[hash]);
   await repo.sealVocalJournal(id,await repo.getVocalJournal(id));
   const write=repo.putLongWav;
   repo.putLongWav=async(...args)=>{
    await write(...args);
    window.firstSplitCommitted=true;
    await new Promise(()=>{});
   };
   void app.vocalRecoverJournal(id);
  });
  await page.waitForFunction(()=>window.firstSplitCommitted===true);
  await stop();page=await open();
  const split=await page.evaluate(async()=>{
   await app.refresh();
   const id='split-journal',songId='split-recovery';
   const consumed=(await repo.getVocalJournal(id)).consumed;
   const retried=await app.vocalRecoverJournal(id);
   if(!retried.ok)throw Error(retried.error);
   const song=await repo.get(songId);
   const events=song.productionHistory.filter(event=>event.type==='recording-recovery');
   const takes=await Promise.all(song.longWavAssets.map(async asset=>{
    const wav=await app.pcmLoadLongWav(songId,asset.id);
    const pcm=Array.from(new Int16Array(await wav.slice(44).arrayBuffer()));
    const digest=await crypto.subtle.digest('SHA-256',await wav.arrayBuffer());
    const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
    return {assetId:asset.id,index:asset.vocalTake.cycle.index,pcm,hash};
   }));
   return {consumed,events,takes,editIds:song.songVersions.edits.map(edit=>edit.id),
    journalRemoved:!(await repo.getVocalJournal(id)),repeatRejected:!(await app.vocalRecoverJournal(id)).ok};
  });
  assert.equal(split.consumed,800);
  assert.equal(split.journalRemoved,true);
  assert.equal(split.repeatRejected,true);
  assert.deepEqual(split.takes.map(take=>take.index),[1,2,3]);
  assert.deepEqual(split.events.map(event=>event.journalConsumed),[0,800,1600]);
  assert.equal(new Set(split.events.map(event=>event.id)).size,3);
  assert.deepEqual(split.takes.flatMap(take=>take.pcm),Array.from({length:2000},(_,i)=>i-1000));
  for(const [index,event] of split.events.entries()){
   assert.equal(event.journalId,'split-journal');
   assert.equal(event.journalNext,1);
   assert.equal(event.projectId,'split-recovery');
   assert.equal(event.assetId,split.takes[index].assetId);
   assert.equal(event.frames,split.takes[index].pcm.length);
   assert.deepEqual(event.wavHashes,[split.takes[index].hash]);
   assert.ok(split.editIds.includes(event.editId));
  }

  const compId='split-recovery';
  const compPreviewHash=await page.evaluate(async id=>{
   const project=await repo.get(id);
   const segments=project.longWavAssets.slice(0,2).map(asset=>({hashes:asset.hashes,first:12,end:120}));
   const result=await app.vocalCompEdit(id,{segments,crossfadeMs:3});
   if(!result.ok)throw Error(result.error);
   const render=await app.vocalCompRender(id);
   return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await render.blob.arrayBuffer())));
  },compId);
  const compBefore=await snapshot(page);
  async function interruptComp(page,hold){
   await page.evaluate(async ({id,hold})=>{
    await app.refresh();
    if(hold==='before'){
     const put=IDBObjectStore.prototype.put;
     IDBObjectStore.prototype.put=function(value){
      const request=put.apply(this,arguments);
      if(value?.projectId===id&&value.longWavAssets?.at(-1)?.compProvenance){
       const keepAlive=()=>{this.get(id).onsuccess=keepAlive};
       request.addEventListener('success',()=>{window.compHeld=true;keepAlive()},{once:true});
      }
      return request;
     };
    }else{
     const write=repo.putLongWav;
     repo.putLongWav=async(...args)=>{
      await write(...args);
      window.compHeld=true;
      await new Promise(()=>{});
     };
    }
    void app.vocalCompSave(id);
   },{id:compId,hold});
   await page.waitForFunction(()=>window.compHeld===true);
   await stop();
   return open();
  }
  page=await interruptComp(page,'before');
  assert.deepEqual(await snapshot(page),compBefore,'interrupted Comp must leave every store unchanged');
  page=await interruptComp(page,'after');
  const compCommitted=await snapshot(page);
  const compRetry=await page.evaluate(async id=>{
   await app.refresh();
   const project=await repo.get(id);
   const retry=await app.vocalCompSave(id);
   if(!retry.ok)throw Error(retry.error);
   const wav=await app.pcmLoadLongWav(id,retry.assetId);
   return {
    alreadySaved:retry.alreadySaved,sameAsset:retry.assetId===project.longWavAssets.at(-1).id,
    priorEditId:project.songVersions.edits.at(-1).id,retryEditId:retry.project.songVersions.edits.at(-1).id,
    hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await wav.arrayBuffer())))
   };
  },compId);
  assert.equal(compRetry.alreadySaved,true);
  assert.equal(compRetry.sameAsset,true);
  assert.ok(compRetry.priorEditId);
  assert.equal(compRetry.retryEditId,compRetry.priorEditId);
  assert.deepEqual(compRetry.hash,compPreviewHash);
  assert.deepEqual(await snapshot(page),compCommitted,'retrying Comp must preserve every stored record');

  // A real pre-commit transaction and a lost post-commit notification are
  // distinct boundaries. Check both before repeating the same UI operation.
  const audioRecovery = await page.evaluate(async id=>{
   const rate=48000;
   const pcm={sampleRate:rate,channels:[Array.from({length:rate},(_,i)=>.12*Math.sin(2*Math.PI*440*i/rate))]};
   await repo.put(app.pcmImport(app.makeProject({projectId:id,projectName:'Audio recovery'}),pcm,'source.wav'));
   await app.refresh();
   app.pcmOpen(id);
   const imported=await app.pcmImportLongFile(new File([app.pcmEncodeWav(pcm)],'long-source.wav'),id);
   if(!imported.ok)throw Error(imported.error);
   const ids={song:id,long:imported.assetId,short:imported.project.pcmMix.assets[0].id,vocal:(await repo.get('split-recovery')).longWavAssets[0].id};
   for(const projectId of [id,'split-recovery']){
    const session=await app.productionSessionSave(projectId,'start','Save recovery session');
    if(!session.ok)throw Error(session.error);
   }
   return ids;
  },'audio-recovery');
  async function exerciseAudioSave({entry,hold=null}){
   await app.refresh();
   const ids=window.audioRecoveryIds;
   const isVocal=entry==='vocal'||entry==='vocal-pitch-timing';
   const id=isVocal?'split-recovery':ids.song;
   const isLong=entry==='mix'||entry==='long-master';
   const mix={gainDb:3,eq:{frequency:1000,gainDb:0,q:1},compressor:{thresholdDb:0,ratio:1,attackMs:10,releaseMs:100}};
   const check=result=>{if(!result.ok)throw Error(entry+': '+result.error);return result};
   const hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),byte=>byte.toString(16).padStart(2,'0')).join('');
   let candidate;
   if(entry==='vocal')check(await app.vocalBreathPreview(id,ids.vocal,12,120,-6));
   else if(!isVocal){
    if(!app.pcmOpen(id))throw Error('Could not open Mix');
    if(entry==='mix')candidate=check(await app.longMixPreview(id,ids.long,mix));
    if(entry==='long-master')candidate=check(await app.longMasterPreview(id,ids.long,-14,-1));
    if(entry==='short-master'){
     check(await app.masterCompare(id,ids.short,-14,-1));
     check(app.masterChoose(id,1));
    }
   }
   const last=await repo.get(id);
   if(hold==='before'){
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value){
     const request=put.apply(this,arguments);
     if(this.name==='projects'&&value?.projectId===id&&value.revision===last.revision+1){
      const keepAlive=()=>{this.get(id).onsuccess=keepAlive};
      request.addEventListener('success',()=>{window.audioSaveHeld=true;keepAlive()},{once:true});
     }
     return request;
    };
   }else if(hold==='after'){
    const write=repo.compareAndPut;
    repo.compareAndPut=async(...args)=>{
     await write(...args);
     window.audioSaveHeld=true;
     await new Promise(()=>{});
    };
   }
   const save=()=>{
    if(entry==='vocal')return app.vocalCorrectionApply();
    if(entry==='vocal-pitch-timing')return app.vocalRegionEdit(id,ids.vocal,120,640,-3,1.1);
    return isLong?app.longMixSave(id,ids.long):app.productionSave(id,'master');
   };
   if(hold){
    void save().then(result=>{window.audioSaveResult=result});
    return candidate?hash(candidate.blob):null;
   }
   const retry=check(await save());
   const saved=await repo.get(id);
   const lastEdit=last.songVersions.edits.at(-1);
   const edit=saved.songVersions.edits.at(-1);
   const sourceId=isVocal?ids.vocal:ids.long;
   const original=await app.pcmLoadLongWav(id,sourceId);
   const sourceHash=await hash(original);
   let rendered;
   if(isVocal)rendered=(await app.vocalRender(id,sourceId)).blob;
   else if(isLong){
    const history=saved.longWavAssets.find(asset=>asset.id===sourceId).mixHistory;
    rendered=(await app.pcmRenderLongWavBlob(original,history.settings[history.cursor])).blob;
   }else{
    const asset=saved.pcmMix.assets.find(asset=>asset.id===saved.masteringNotes.at(-1).resultAssetId);
    rendered=new Blob([app.pcmEncodeWav(asset.original)],{type:'audio/wav'});
   }
   return {alreadySaved:retry.alreadySaved,previousEditId:lastEdit.id,editId:edit.id,editRevision:edit.revision,
    revision:saved.revision,source:edit.source,groups:edit.groups,sessionId:edit.sessionId,
    expectedSessionId:saved.songVersions.sessions.find(session=>!session.endedAt).id,
    expectedSourceHash:saved.longWavAssets.find(asset=>asset.id===sourceId).hashes[0],sourceHash,
    outputHash:await hash(rendered)};
  }
  for(const entry of ['vocal','vocal-pitch-timing','mix','long-master','short-master']){
   const before=await snapshot(page);
   for(const hold of ['before','after']){
    await page.evaluate(ids=>{window.audioRecoveryIds=ids},audioRecovery);
    const outputHash=await page.evaluate(exerciseAudioSave,{entry,hold});
    await page.waitForFunction(()=>window.audioSaveHeld===true||window.audioSaveResult);
    const reached=await page.evaluate(()=>({held:window.audioSaveHeld,result:window.audioSaveResult}));
    assert.equal(reached.held,true,entry+' '+hold+' did not reach the write boundary: '+JSON.stringify(reached.result));
    await stop();
    page=await open();
    const restarted=await snapshot(page);
    if(hold==='before'){
     assert.deepEqual(restarted,before,entry+' must roll back after a pre-commit SIGKILL');
     continue;
    }
    assert.notDeepEqual(restarted,before,entry+' must be durable before acknowledgement');
    await page.evaluate(ids=>{window.audioRecoveryIds=ids},audioRecovery);
    const retry=await page.evaluate(exerciseAudioSave,{entry});
    assert.equal(retry.alreadySaved,true,entry+' retry must identify the committed operation');
    assert.equal(retry.editId,retry.previousEditId);
    assert.equal(retry.editRevision,retry.revision);
    assert.equal(retry.source,entry.startsWith('vocal')?'vocal-editor':'audio-editor');
    assert.deepEqual(retry.groups,['audio']);
    assert.equal(retry.sessionId,retry.expectedSessionId);
    assert.equal(retry.sourceHash,retry.expectedSourceHash);
    assert.notEqual(retry.outputHash,retry.sourceHash);
    if(outputHash)assert.equal(retry.outputHash,outputHash,entry+' saved processing must reproduce the preview');
    assert.deepEqual(await snapshot(page),restarted,entry+' must preserve every record on retry');
   }
  }

  // Exercise the public recording rescue and deletion actions against the
  // same persistent databases, using real successful IndexedDB requests.
  const rescue = await page.evaluate(async () => {
   const journal = await repo.getVocalJournal('archive-journal');
   if (!journal) throw Error('missing-original-archive-journal');
   const exported = await app.vocalJournalAction(journal.id);
   if (!exported.ok) throw Error(exported.error);
   return Array.from(new Uint8Array(await exported.blob.arrayBuffer()));
  });
  const beforeRescue = await snapshot(page);
  await page.evaluate(async bytes => {
   await app.refresh();
   const add = IDBObjectStore.prototype.add;
   IDBObjectStore.prototype.add = function (...args) {
    const request = add.apply(this, args);
    if (this.name === 'vocalJournalChunks') {
     request.addEventListener('success', () => {
      const hold = () => this.count(request.result).addEventListener('success', hold, { once: true });
      hold();
      window.rescueChunkWritten = true;
     }, { once: true });
    }
    return request;
   };
   void app.vocalImportRescue(new Blob([new Uint8Array(bytes)]), 'archive-source');
  }, rescue);
  await page.waitForFunction(() => window.rescueChunkWritten);
  await stop();
  page = await open();
  assert.deepEqual(await snapshot(page), beforeRescue, 'rescue import must roll back journal and chunks');
  const imported = await page.evaluate(async bytes => {
   await app.refresh();
   return app.vocalImportRescue(new Blob([new Uint8Array(bytes)]), 'archive-source');
  }, rescue);
  assert.equal(imported.ok, true, imported.error);
  const beforeDelete = await snapshot(page);
  const switchedDelete = await page.evaluate(async id => {
   window.confirm = () => true;
   const remove = IDBObjectStore.prototype.delete;
   let hit = false;
   IDBObjectStore.prototype.delete = function (...args) {
    const request = remove.apply(this, args);
    if (this.name === 'vocalJournals' && args[0] === id) {
     request.addEventListener('success', () => {
      hit = true;
      app.setRepository(app.memoryRepository());
      app.setRepository(repo);
     }, { once: true });
    }
    return request;
   };
   try {
    return { result: await app.vocalJournalAction(id, true), hit };
   } finally {
    IDBObjectStore.prototype.delete = remove;
   }
  }, imported.journalId);
  assert.equal(switchedDelete.hit, true);
  assert.equal(switchedDelete.result.error, 'vocal-journal-conflict');
  assert.deepEqual(await snapshot(page), beforeDelete, 'switching away and back must roll back deletion');
  await stop();
  page = await open();
  assert.deepEqual(await snapshot(page), beforeDelete, 'rolled-back deletion must stay rolled back after restart');
  const restored = await page.evaluate(async id => {
   await app.refresh();
   const before = await repo.get('archive-source');
   const result = await app.vocalRecoverJournal(id);
   if (!result.ok) throw Error(result.error);
   const song = await repo.get(before.projectId);
   const wav = await app.pcmLoadLongWav(song.projectId, result.assetId);
   const events = song.productionHistory.filter(event => event.journalId === id);
   return {
    pcm: Array.from(new Int16Array(await wav.slice(44).arrayBuffer())),
    assetsAdded: song.longWavAssets.length - before.longWavAssets.length,
    events,
    sessionId: song.songVersions.edits.find(edit => edit.id === events[0]?.editId)?.sessionId,
    expectedSessionId: before.songVersions.sessions[0].id,
    sameDays: JSON.stringify(song.songVersions.days) === JSON.stringify(before.songVersions.days),
    sourceRetained: Boolean(await repo.getVocalJournal('archive-journal')),
    duplicateRejected: !(await app.vocalRecoverJournal(id)).ok
   };
  }, imported.journalId);
  assert.deepEqual(restored.pcm, [11, -22, 33]);
  assert.equal(restored.assetsAdded, 1);
  assert.equal(restored.events.length, 1);
  assert.equal(restored.sessionId, restored.expectedSessionId);
  assert.equal(restored.sameDays, true);
  assert.equal(restored.sourceRetained, true);
  assert.equal(restored.duplicateRejected, true);

  // Single WAV and explicitly mapped stems share the same atomic fork
  // boundary. Use the archive fixture WAV as input without a mock recorder.
  async function logicReturn({mode,hold}){
   await app.refresh();
   const source=await repo.get('archive-source');
   const original=await app.pcmLoadLongWav(source.projectId,source.longWavAssets[0].id);
   const file=new File([original],'logic-return.wav',{type:'audio/wav'});
   const bassBytes=await original.arrayBuffer();
   new DataView(bassBytes).setInt16(44,123,true);
   const bass=new File([bassBytes],'logic-bass.wav',{type:'audio/wav'});
   const entries=[{file,trackId:'archive-melody'}];
   if(mode==='multi-stem'){
    entries.push({file:bass,trackId:'archive-bass'});
    if(!hold){
     entries.reverse();
     navigator.storage.estimate=async()=>({quota:1,usage:1});
    }
   }
   if(hold==='before'){
    const add=IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add=function(value){
     const request=add.apply(this,arguments);
     if(value?.projectId?.startsWith('logic-return-')){
      const keepAlive=()=>{this.get(value.projectId).onsuccess=keepAlive};
      request.addEventListener('success',()=>{window.logicHeld=true;keepAlive()},{once:true});
     }
     return request;
    };
   }else if(hold==='after'){
    const fork=repo.compareAndFork;
    repo.compareAndFork=async(...args)=>{
     await fork(...args);
     window.logicHeld=true;
     await new Promise(()=>{});
    };
   }
   const run=()=>mode==='wav'
     ?app.logicImportAudioReturn(file,source.projectId)
     :app.logicImportStemReturns(entries,source.projectId);
   if(hold){void run();return}
   const result=await run();
   if(!result.ok)throw Error(result.error);
   const expected=mode==='wav'?[{file,trackId:undefined}]:entries;
   const links=result.project.integrations.logicPro;
   const hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))).join(',');
   const matches=[];
   for(const entry of expected){
    const link=links.find(link=>link.trackId===entry.trackId);
    const saved=await app.pcmLoadLongWav(result.project.projectId,link.assetId);
    matches.push({
     assetId:link.assetId,batchId:link.batchId,
     sourceMatches:link.sourceProjectId===source.projectId&&link.sourceRevision===source.revision,
     hashMatches:await hash(saved)===await hash(entry.file)
    });
   }
   return {alreadyImported:result.alreadyImported,linkCount:links.length,matches};
  }
  for(const mode of ['wav','stems','multi-stem']){
   const baseline=await snapshot(page);
   await page.evaluate(logicReturn,{mode,hold:'before'});
   await page.waitForFunction(()=>window.logicHeld===true);
   await stop();page=await open();
   assert.deepEqual(await snapshot(page),baseline,`${mode}: partial fork must roll back project and audio`);
   await page.evaluate(logicReturn,{mode,hold:'after'});
   await page.waitForFunction(()=>window.logicHeld===true);
   await stop();page=await open();
   const committed=await snapshot(page);
   const retried=await page.evaluate(logicReturn,{mode});
   assert.equal(retried.alreadyImported,true);
   assert.equal(retried.linkCount,mode==='multi-stem'?2:1);
   assert.ok(retried.matches.every(match=>match.sourceMatches&&match.hashMatches));
   assert.equal(new Set(retried.matches.map(match=>match.assetId)).size,retried.linkCount);
   if(mode==='multi-stem'){
    assert.ok(retried.matches[0].batchId);
    assert.equal(retried.matches[0].batchId,retried.matches[1].batchId);
   }
   assert.deepEqual(await snapshot(page),committed,`${mode}: reselecting the same material must reuse its project and asset`);
  }

  async function captureMaterial({range,hold}){
   await app.refresh();
   const saved=await repo.get('archive-source'),asset=saved.longWavAssets[0];
   const params={assetId:asset.id,name:range?'Wave range':'Wave whole',
    ...(range?{startFrame:9,endFrame:27}:{})};
   if(hold==='before'){
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value){
     const request=put.apply(this,arguments);
     if(value?.productionHistory?.at(-1)?.type==='audio-material-capture'){
      const keepAlive=()=>{this.get(value.projectId).onsuccess=keepAlive};
      request.addEventListener('success',()=>{window.materialHeld=true;keepAlive()},{once:true});
     }
     return request;
    };
   }else if(hold==='after'){
    const write=repo.putLongWav;
    repo.putLongWav=async(...args)=>{
     await write(...args);
     window.materialHeld=true;
     await new Promise(()=>{});
    };
   }
   if(hold){void app.materialCaptureAudio(saved.projectId,params);return}
   const result=await app.materialCaptureAudio(saved.projectId,params);
   if(!result.ok)throw Error(result.error);
   const project=await repo.get(saved.projectId);
   const event=project.productionHistory.at(-1);
   const original=await app.pcmLoadLongWav(saved.projectId,asset.id);
   const bytes=await app.pcmLoadLongWav(saved.projectId,event.assetId);
   const hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())));
   const sampleMatch=JSON.stringify(Array.from(new Int16Array(await bytes.slice(44).arrayBuffer())))===
    JSON.stringify(Array.from(new Int16Array(await original.slice(44).arrayBuffer())).slice(event.startFrame,event.endFrame));
   return {result,event,sampleMatch,
    wholeHashMatch:range?null:JSON.stringify(await hash(original))===JSON.stringify(await hash(bytes)),
    historyMatches:project.productionHistory.filter(row=>row.id===event.id&&row.assetId===event.assetId).length};
  }
  for(const range of [false,true]){
   const before=await snapshot(page);
   await page.evaluate(captureMaterial,{range,hold:'before'});
   await page.waitForFunction(()=>window.materialHeld);
   await stop();page=await open();
   assert.deepEqual(await snapshot(page),before,'WAV material must roll back data and audio bytes together');
   await page.evaluate(captureMaterial,{range,hold:'after'});
   await page.waitForFunction(()=>window.materialHeld);
   await stop();page=await open();
   const committed=await snapshot(page);
   const result=await page.evaluate(captureMaterial,{range});
   assert.equal(result.result.alreadySaved,true);
   assert.equal(result.result.assetId,result.event.assetId);
   assert.equal(result.historyMatches,1);
   assert.equal(result.sampleMatch,true);
   if(!range)assert.equal(result.wholeHashMatch,true);
   // A confirmed retry consumes precisely its own private commit receipt.
   // Music, history, other pending operations and settings must not change.
   const key='pending-edit:'+result.event.editId;
   const receipt=committed.settings.filter(row=>row.id===key);
   assert.equal(receipt.length,1);assert.equal(receipt[0].action,'audio-material-capture');
   assert.equal(receipt[0].assetId,result.event.assetId);
   assert.deepEqual(committed.settings.filter(row=>row.id!==key),before.settings);
   assert.deepEqual(await snapshot(page),{...committed,settings:before.settings},'WAV material retry must retain both IDs and bytes and only acknowledge its receipt');
   const repeat=await page.evaluate(captureMaterial,{range});
   assert.equal(repeat.result.alreadySaved,true);assert.equal(repeat.result.assetId,result.event.assetId);
   assert.deepEqual(await snapshot(page),{...committed,settings:before.settings},'identical material must not create a second asset after acknowledgement');
  }

 }finally{await stop();await new Promise(r=>{server.close(r);server.closeAllConnections()});fs.rmSync(dir,{recursive:true,force:true})}
});

test('vocal layers retain one WAV and one edit after SIGKILL and Archive restoration',{timeout:120000},async()=>{
 const source=fs.readFileSync('music-studio.js');
 const server=http.createServer((req,res)=>{
  res.writeHead(200,{'Content-Type':req.url==='/app.js'?'text/javascript; charset=utf-8':'text/html; charset=utf-8'});
  res.end(req.url==='/app.js'?source:'<!doctype html><body>Vocal layer recovery</body>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const {dir,open,stop}=recoveryBrowser(server);
 try{
  let page=await open();
  await page.evaluate(async()=>{
   const id='layer-recovery',journal='layer-journal',rate=8000;
   await repo.put(app.makeProject({projectId:id,projectName:'Layer recovery'}));
   await app.refresh();
   await repo.createVocalJournal({id:journal,owner:id,format:'nova-vocal-journal-v1',
    rate,startTick:0,latencyMs:0,next:0,frames:0,consumed:0,updatedAt:1,closed:false});
   const samples=Int16Array.from({length:rate/4},(_,i)=>Math.round(8000*Math.sin(2*Math.PI*220*i/rate)));
   const digest=await crypto.subtle.digest('SHA-256',samples);
   const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
   await repo.appendVocalJournal(journal,0,samples.buffer,[hash]);
   await repo.sealVocalJournal(journal,await repo.getVocalJournal(journal));
   const take=await app.vocalRecoverJournal(journal);
   if(!take.ok)throw Error(take.error);
   const session=await app.productionSessionSave(id,'start','Layer recovery');
   if(!session.ok)throw Error(session.error);
  });
  const layerHashes = {};
  for (const kind of ['harmony', 'double', 'chorus']) {
   const before = await snapshot(page);
   for (const boundary of ['before', 'after']) {
    await page.evaluate(async ({kind, boundary}) => {
     const id = 'layer-recovery';
     await app.refresh();
     const sourceId = (await repo.get(id)).longWavAssets[0].id;
     if (boundary === 'before') {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value) {
       const request = put.apply(this, arguments);
       if (this.name === 'projects' && value?.projectId === id &&
           value.longWavAssets.at(-1)?.vocalTake?.layerSource?.kind === kind) {
        request.addEventListener('success', () => {
         const keepAlive = () => { this.get(id).onsuccess = keepAlive; };
         keepAlive();
         window.layerHeld = true;
        }, {once: true});
       }
       return request;
      };
     } else {
      const write = repo.putLongWav;
      repo.putLongWav = async (...args) => {
       await write(...args);
       window.layerHeld = true;
       await new Promise(() => {});
      };
     }
     void app.vocalLayerSave(id, sourceId, kind).then(result => { window.layerResult = result; });
    }, {kind, boundary});
    await page.waitForFunction(() => window.layerHeld || window.layerResult);
    assert.equal(await page.evaluate(() => window.layerHeld), true, kind + ' did not reach ' + boundary + ' boundary');
    await stop();
    page = await open();
    const restarted = await snapshot(page);
    if (boundary === 'before') {
     assert.deepEqual(restarted, before, kind + ' must roll back audio and history');
     continue;
    }
    const retry = await page.evaluate(async kind => {
     const id = 'layer-recovery';
     await app.refresh();
     const project = await repo.get(id);
     const source = project.longWavAssets[0], layer = project.longWavAssets.at(-1);
     const edit = project.songVersions.edits.at(-1);
     const result = await app.vocalLayerSave(id, source.id, kind);
     if (!result.ok) throw Error(result.error);
     const hash = async asset => Array.from(new Uint8Array(await crypto.subtle.digest(
      'SHA-256', await (await app.pcmLoadLongWav(id, asset.id)).arrayBuffer()
     )), byte => byte.toString(16).padStart(2, '0')).join('');
     return {result, assetId: layer.id, edit, revision: project.revision,
      receipt: layer.vocalTake.layerSource.editId,
      session: project.songVersions.sessions.find(session => !session.endedAt).id,
      expectedHash: layer.hashes[0], hash: await hash(layer),
      originalHash: await hash(source), expectedOriginalHash: source.hashes[0]};
    }, kind);
    assert.equal(retry.result.alreadySaved, true);
    assert.equal(retry.result.assetId, retry.assetId);
    assert.equal(retry.edit.id, retry.receipt);
    assert.equal(retry.edit.revision, retry.revision);
    assert.equal(retry.edit.sessionId, retry.session);
    assert.equal(retry.edit.source, 'vocal-editor');
    assert.deepEqual(retry.edit.groups, ['audio']);
    assert.equal(retry.hash, retry.expectedHash);
    assert.equal(retry.originalHash, retry.expectedOriginalHash);
    assert.notEqual(retry.hash, retry.originalHash);
    assert.deepEqual(await snapshot(page), restarted, kind + ' retry must leave all records intact');
    layerHashes[kind] = {hash: retry.hash, editId: retry.receipt, sessionId: retry.session};
   }
  }
  const restoredLayers = await page.evaluate(async () => {
   const restore = await app.restoreLongWavArchive(await app.createLongWavArchive(), {settings: false});
   if (!restore.ok) throw Error(restore.error);
   const project = restore.projects.find(p => p.longWavAssets?.some(asset => asset.vocalTake?.layerSource));
   const layers = project.longWavAssets.filter(asset => asset.vocalTake?.layerSource);
   return Object.fromEntries(await Promise.all(layers.map(async asset => {
    const layer = asset.vocalTake.layerSource;
    const edit = project.songVersions.edits.find(edit => edit.id === layer.editId);
    const wav = await app.pcmLoadLongWav(project.projectId, asset.id);
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await wav.arrayBuffer())),
     byte => byte.toString(16).padStart(2, '0')).join('');
    return [layer.kind, {hash, editId: edit.id, sessionId: edit.sessionId}];
   })));
  });
  assert.deepEqual(restoredLayers, layerHashes);

 }finally{await stop();await new Promise(r=>{server.close(r);server.closeAllConnections()});fs.rmSync(dir,{recursive:true,force:true})}
});

async function standaloneRecoveryServer(){
 const path=require('node:path'),root=path.resolve(__dirname,'..');
 const server=http.createServer((req,res)=>{
  const name=new URL(req.url,'http://127.0.0.1').pathname.slice(1);
  const file=path.resolve(root,name);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){
   res.writeHead(404);
   res.end();
   return;
  }
  const types={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
  res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');
  fs.createReadStream(file).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 return server;
}

for(const corrected of [false,true])test((corrected?'corrected score and ':'')+'vocal take replacement survives both SIGKILL boundaries without duplicating WAV or history',{timeout:120000},async()=>{
 const server=await standaloneRecoveryServer();
 const {dir,open,stop}=recoveryBrowser(server,{standalone:true});
 try{
  let page=await open();
  const fixture=await page.evaluate(async corrected=>{
   const id='replace-after-restart',sampleRate=8000;
   let project=app.makeProject({projectId:id,projectName:'Vocal replacement recovery',midiData:{
    ppq:480,tempo:120,...(corrected?{timeSignature:{numerator:4,denominator:4},editor:{measureCount:3}}:{}),tracks:[{id:'lead',part:'melody',notes:[{id:'note',pitch:60,startTick:1920,durationTicks:480}]}]
   }});
   project=app.adoptLyricsAssignment(project,app.lyricsAssignmentPreview(project,{trackId:'lead',fromNote:1,toNote:1,text:'あ',reading:'あ'}));
   await repo.put(project);
   await app.refresh();
   const wave=(value,seconds)=>new File([app.vocalWav([new Float32Array(seconds*sampleRate).fill(value)],sampleRate).blob],'fixture.wav',{type:'audio/wav'});
   const record=project.syllableAssignments[0].id;
   const base=await app.importScoreVocal(wave(.25,6),id,record,'score-zero');
   // Build the same correction descriptor as the live preview. The WAVs are
   // deterministic fixtures so a single changed sample fails the restart test.
   let correction;
   if(corrected){
    const project=structuredClone(base.project);
    const row=project.syllableAssignments[0],before=row.assignments[0];
    const after={...before,pitch:65,durationTicks:360,token:'う',lyric:'海'};
    row.assignments[0]=after;row.reading=after.token;
    Object.assign(project.midiData.tracks[0].notes[0],{pitch:after.pitch,durationTicks:after.durationTicks});
    correction={project,baseline:JSON.stringify(base.project),patch:{recordId:record,noteId:before.noteId,before,after}};
   }
   const candidate=await app.importScoreVocal(wave(-.125,6),id,record,'score-zero',{
    generationRange:{startMeasure:2,endMeasure:2},localSinsy:true
   },correction);
   if(!base.ok||!candidate.ok)throw Error(base.error||candidate.error);
   const session=await app.productionSessionSave(id,'start','Vocal replacement recovery');
   if(!session.ok)throw Error(session.error);
   if(!(await app.productionDaySave(id,'2026-12-15','Vocal edit')).ok)throw Error('daily save failed');
   return {id,baseId:base.assetId,candidateId:candidate.assetId,options:{fadeMs:10,gainDb:3}};
  },corrected);
  const before=await snapshot(page);
  for(const boundary of ['before','after']){
   await page.evaluate(async({fixture,boundary})=>{
    await app.refresh();
    const {id,baseId,candidateId,options}=fixture;
    if(boundary==='before'){
     const revision=(await repo.get(id)).revision;
     const put=IDBObjectStore.prototype.put;
     IDBObjectStore.prototype.put=function(value){
      const request=put.apply(this,arguments);
      if(this.name==='projects'&&value?.projectId===id&&value.revision===revision+1){
       const keepOpen=()=>{this.get(id).onsuccess=keepOpen};
       request.addEventListener('success',()=>{window.replacementHeld=true;keepOpen()},{once:true});
      }
      return request;
     };
    }else{
     const write=repo.putLongWav.bind(repo);
     repo.putLongWav=async(...args)=>{
      await write(...args);
      window.replacementHeld=true;
      await new Promise(()=>{});
     };
    }
    void app.vocalReplacementApply(id,baseId,candidateId,options).then(result=>{window.replacementResult=result});
   },{fixture,boundary});
   await page.waitForFunction(()=>window.replacementHeld||window.replacementResult);
   assert.equal(await page.evaluate(()=>window.replacementHeld),true,JSON.stringify(await page.evaluate(()=>window.replacementResult)));
   await stop();
   page=await open();
   if(boundary==='before')assert.deepEqual(await snapshot(page),before);
  }
  if(corrected)await page.evaluate(async id=>{
   const p=await repo.get(id);
   await repo.compareAndPut({...p,projectName:'Renamed after interruption',revision:p.revision+1},JSON.stringify(p));
  },fixture.id);
  const committed=await snapshot(page);
  assert.notDeepEqual(committed,before);
  const result=await page.evaluate(async({id,baseId,candidateId,options})=>{
   await app.refresh();
   const previous=await repo.get(id);
   const attempt=await app.vocalReplacementApply(id,baseId,candidateId,options);
   if(!attempt.ok)throw Error(attempt.error);
   const after=await repo.get(id);
   const output=after.longWavAssets.find(asset=>asset.id===attempt.assetId);
   const bytes=await app.pcmLoadLongWav(id,output.id);
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await bytes.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
   return {
    alreadySaved:attempt.alreadySaved,files:after.longWavAssets.length,cursor:after.vocalReplacement.cursor,
    assetId:output.id,selected:previous.vocalWorkspace.selectedAssetId,hash,expectedHash:output.hashes[0],
    edit:after.songVersions.edits.at(-1),previousEdit:previous.songVersions.edits.at(-1),
    session:previous.songVersions.sessions.find(session=>!session.endedAt).id
   };
  },fixture);
  assert.equal(result.alreadySaved,true);
  assert.equal(result.files,3);
  assert.equal(result.cursor,1);
  assert.equal(result.assetId,result.selected);
  assert.equal(result.hash,result.expectedHash);
  assert.deepEqual(result.edit,result.previousEdit);
  assert.equal(result.edit.sessionId,result.session);
  assert.deepEqual(await snapshot(page),committed);
  if(corrected){
   const changed=await page.evaluate(async({id,baseId,candidateId,options})=>{
    const p=app.state.projects.find(p=>p.projectId===id);
    p.midiData.tracks[0].notes[0].pitch=67;
    p.syllableAssignments[0].assignments[0].pitch=67;
    const result=await app.vocalReplacementApply(id,baseId,candidateId,options);
    await app.refresh();
    return result;
   },fixture);
   assert.equal(changed.ok,false);
   assert.match(changed.error,/vocal-replacement-score-changed/);
   assert.deepEqual(await snapshot(page),committed);
   const verified=await page.evaluate(async id=>{
    const p=await repo.get(id);
    const copyResult=await app.restoreLongWavArchive(await app.createLongWavArchive(),{settings:false});
    if(!copyResult.ok)throw Error(copyResult.error);
    const copy=copyResult.projects[0],row=copy.syllableAssignments[0].assignments[0];
    const digest=async (project,asset)=>{
     const blob=await app.pcmLoadLongWav(project.projectId,asset.id);
     const bytes=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
     return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
    };
    for(const project of [p,copy])for(const asset of project.longWavAssets)
     if(await digest(project,asset)!==asset.hashes[0])throw Error('changed WAV');
    return {name:p.projectName,reading:row.token,lyric:row.lyric,
     pitch:copy.midiData.tracks[0].notes[0].pitch,duration:copy.midiData.tracks[0].notes[0].durationTicks,
     history:JSON.stringify(copy.songVersions)===JSON.stringify(p.songVersions),
     sameHashes:JSON.stringify(p.longWavAssets.map(a=>a.hashes))===JSON.stringify(copy.longWavAssets.map(a=>a.hashes)),
     edits:copy.vocalReplacement.entries.length};
   },fixture.id);
   assert.deepEqual(verified,{name:'Renamed after interruption',reading:'う',lyric:'海',pitch:65,duration:360,history:true,sameHashes:true,edits:1});
  }
 }finally{
  await stop();
  fs.rmSync(dir,{recursive:true,force:true});
  await new Promise(resolve=>server.close(resolve));
 }
});

test('settings-only recovery preserves revocations and usage across both SIGKILL boundaries and lost replies',{timeout:90000},async()=>{
 const source=fs.readFileSync('music-studio.js');
 const server=http.createServer((req,res)=>{
  const js=req.url==='/app.js';
  res.setHeader('Content-Type',js?'text/javascript; charset=utf-8':'text/html; charset=utf-8');
  res.end(js?source:'<!doctype html><body>Settings recovery</body>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const {dir,open,stop}=recoveryBrowser(server);
 try{
  let page=await open();
  const backup=await page.evaluate(async()=>{
   const at='2026-12-15T00:00:00Z',settings=app.defaultSettings(at);
   const model={id:'voice',name:'Test',engine:'local',materials:[],consent:{
    reference:'fixture',recordedAt:at,scopes:['generate'],projectId:'p',modelVersion:'local'}};
   const entry={id:'usage',month:'2026-12',feature:'composition',provider:'test-provider',outcome:'completed',amount:4,at};
   settings.productionManagement={models:[model],revocations:[{id:model.id,at}],billing:{limit:8,price:4,routes:{},history:[entry]}};
   await repo.putSettings(settings);
   await app.loadSettings();
   const backup=structuredClone(app.backupObject());
   backup.settings.productionManagement.revocations=[];
   backup.settings.productionManagement.billing.history=[];
   backup.settings.projectDefaults.bpm=170;
   if(!app.managedVoicePermission('voice','generate',backup.settings,'p'))throw Error('fixture consent unavailable');
   return backup;
  });
  const initial=await snapshot(page);
  for(const phase of ['before','after']){
   await page.evaluate(({phase,backup})=>{
    if(phase==='before'){
     const put=IDBObjectStore.prototype.put;
     IDBObjectStore.prototype.put=function(value){
      const request=put.apply(this,arguments);
      if(this.name==='settings'&&value.projectDefaults.bpm===170){
       const hold=()=>{this.get(value.id).onsuccess=hold};
       request.addEventListener('success',()=>{window.held=true;hold()},{once:true});
      }
      return request;
     };
    }else{
     const write=repo.restoreMetadata.bind(repo);
     repo.restoreMetadata=async(...args)=>{await write(...args);window.held=true;await new Promise(()=>{})};
    }
    void app.restoreBackup(backup,{projects:false}).then(result=>window.done=result);
   },{phase,backup});
   await page.waitForFunction(()=>window.held||window.done);
   assert.equal(await page.evaluate(()=>window.held),true);
   await stop();page=await open();
   if(phase==='before')assert.deepEqual(await snapshot(page),initial);
  }
  const after=await snapshot(page);
  assert.equal(after.settings[0].projectDefaults.bpm,170);
  assert.deepEqual(after.settings[0].productionManagement,initial.settings[0].productionManagement);
  const results=await page.evaluate(async backup=>{
   const write=repo.restoreMetadata.bind(repo);
   repo.restoreMetadata=async(...args)=>{await write(...args);throw Error('reply lost')};
   const restore=await app.restoreBackup(backup,{projects:false});
   const put=repo.putSettings.bind(repo);
   repo.putSettings=async(...args)=>{await put(...args);throw Error('reply lost')};
   const imported=await app.importSettingsText(JSON.stringify(backup.settings));
   const stored=await repo.getSettings();
   return [restore.ok,imported.ok,app.managedVoicePermission('voice','generate',stored,'p'),
    JSON.stringify(app.state.settings)===JSON.stringify(stored),stored.productionManagement];
  },backup);
  assert.deepEqual(results,[true,true,false,true,initial.settings[0].productionManagement]);
  const retried=await snapshot(page);
  await stop();page=await open();
  assert.deepEqual(await snapshot(page),retried);
  assert.deepEqual(retried.projects,initial.projects);
 }finally{
  await stop();fs.rmSync(dir,{recursive:true,force:true});
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});
 }
});

for(const output of ['Master.wav','Mix.wav','Instrumental.wav','Instrument-1.wav','Vocal-Stem.wav','Vocal-2.wav','Song.mid'])
test(output+' survives a partial stream, closed stream and lost commit response without dropping distinct saves',{timeout:120000},async()=>{
 const server=await standaloneRecoveryServer(),{dir,open,stop}=recoveryBrowser(server,{standalone:true});
 try{
  let page=await open();
  const id='export-restart';
  await page.evaluate(async id=>{
   let p=app.makeProject({projectId:id,projectName:'Export',songTitle:'Export',bpm:120,midiData:{
    version:1,ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},
    tracks:[{id:'melody',part:'melody',channel:1,notes:[{id:'note-1',pitch:60,startTick:0,durationTicks:480,velocity:75}]}]
   }});
   const tone={sampleRate:48000,channels:[Array.from({length:24000},(_,i)=>.02*Math.sin(2*Math.PI*997*i/48000))]};
   p=app.pcmImport(p,tone,'Piano.wav');
   p=app.pcmImport(p,{sampleRate:48000,channels:[tone.channels[0].map(x=>x*.5)]},'Voice.wav');
   await repo.put(p);
   await app.refresh();
   if(!(await app.productionSessionSave(id,'start','Export recovery')).ok)throw Error('session');
   if(!(await app.productionDaySave(id,'2026-12-15','Export recovery')).ok)throw Error('day');
   const root=await navigator.storage.getDirectory();
   for(const dest of ['one','two']){
    const folder=await root.getDirectoryHandle(dest,{create:true});
    const handle=await folder.getFileHandle('Master.wav',{create:true});
    const stream=await handle.createWritable();
    await stream.write('original');await stream.close();
   }
  },id);
  async function prepare(dest='one'){
   return page.evaluate(async({id,dest,output})=>{
    window.exportName=output;
    await app.refresh();
    const p=await repo.get(id);
    const plan={format:'nova-final-export-plan-v1',targetLufs:-18,ceilingDb:-1,includeMidi:output==='Song.mid',
     routes:p.pcmMix.assets.map((s,i)=>({key:'pcm:'+s.id,role:i?'vocal':'instrument',startSeconds:0,gainDb:0,muted:false}))};
    const preview=await app.finalPreview(id,plan);
    if(!preview.ok)throw Error(preview.error);
    const folder=await (await navigator.storage.getDirectory()).getDirectoryHandle(dest);
    window.destination=await folder.getFileHandle('Master.wav');
    window.showSaveFilePicker=async()=>destination;
    window.sha=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
    return {project:p,current:await sha(await destination.getFile()),expected:await sha(preview.candidate.files.find(f=>f.name===output).blob)};
   },{id,dest,output});
  }
  const initial=await prepare();
  assert.notEqual(initial.current,initial.expected);
  for(const phase of ['writing','closed','committed']){
   await page.evaluate(({id,phase})=>{
    const hold=()=>{window.held=true;return new Promise(()=>{})};
    if(phase==='writing'){
     const create=destination.createWritable.bind(destination);
     destination.createWritable=async()=>{
      const stream=await create(),write=stream.write.bind(stream);
      stream.write=async blob=>{await write(blob.slice(0,Math.floor(blob.size/2)));return hold()};
      return stream;
     };
    }else{
     const write=repo.compareAndPut.bind(repo);
     repo.compareAndPut=async(...args)=>{
      if(phase==='committed')await write(...args);
      return hold();
     };
    }
    void app.finalDownload(id,window.exportName,true).then(r=>{window.unexpected=r});
   },{id,phase});
   await page.waitForFunction(()=>window.held||window.unexpected);
   assert.equal(await page.evaluate(()=>window.held),true,JSON.stringify(await page.evaluate(()=>window.unexpected)));
   await stop();page=await open();
   const next=await prepare();
   assert.equal(next.current,phase==='writing'?initial.current:initial.expected);
   assert.equal(next.expected,initial.expected);
   if(phase!=='committed')assert.equal(JSON.stringify(next.project)===JSON.stringify(initial.project),true);
  }
  const restart=await page.evaluate(async id=>{
   const p=await repo.get(id);
   await repo.compareAndPut({...p,projectName:'Renamed',revision:p.revision+1},JSON.stringify(p));
   return {deliveries:p.finalExportDeliveries,history:p.songVersions};
  },id);
  assert.equal(restart.deliveries.length,1);
  async function deliver(dest){
   const next=await prepare(dest);
   assert.equal(next.expected,initial.expected);
   return page.evaluate(async id=>{
    const r=await app.finalDownload(id,window.exportName,true);
    if(!r.ok||!r.historySaved)throw Error(r.error||r.historyError);
    const p=await repo.get(id);
    return {deliveries:p.finalExportDeliveries,history:p.songVersions,name:p.projectName,pending:r.acknowledgementPending===true,hash:await sha(await destination.getFile())};
   },id);
  }
  const retry=await deliver('one');
  assert.equal(retry.hash,initial.expected);
  assert.equal(retry.name,'Renamed');
  assert.equal(retry.deliveries.length,1,'same verified file after commit must reuse its delivery');
  assert.deepEqual(retry.deliveries,restart.deliveries);
  assert.deepEqual(retry.history,restart.history);
  await page.evaluate(()=>{
   window.acknowledge=repo.acknowledgeExport;
   repo.acknowledgeExport=async()=>{throw Error('unavailable')};
  });
  const explicit=await deliver('one');
  assert.equal(explicit.pending,true);
  assert.equal(explicit.deliveries.length,2,'acknowledged, intentional save must stay distinct');
  const other=await deliver('two');
  assert.equal(other.hash,initial.expected);
  assert.equal(other.deliveries.length,3);
  assert.equal(other.pending,true);
  await page.evaluate(async id=>{
   repo.acknowledgeExport=window.acknowledge;
   for(const action of ['finish','start'])if(!(await app.productionSessionSave(id,action,'new')).ok)throw Error(action);
  },id);
  const fresh=await deliver('two');
  assert.equal(fresh.deliveries.length,4);
  assert.equal(fresh.pending,false);
  assert.deepEqual(fresh.deliveries.map(d=>d.editId),fresh.history.edits.filter(e=>e.source==='final-export').map(e=>e.id));
  assert.notEqual(fresh.history.edits.at(-1).sessionId,other.history.edits.at(-1).sessionId);
  assert.equal(new Set(fresh.deliveries.map(d=>d.id)).size,4);
  await stop();page=await open();
  const restored=await page.evaluate(async id=>{
   await app.refresh();
   const p=await repo.get(id);
   const archive=await app.restoreLongWavArchive(await app.createLongWavArchive(),{settings:false});
   if(!archive.ok)throw Error(archive.error);
   const copy=archive.projects[0];
   return {same:JSON.stringify(copy.pcmMix)===JSON.stringify(p.pcmMix)&&JSON.stringify(copy.midiData)===JSON.stringify(p.midiData),deliveries:copy.finalExportDeliveries,history:copy.songVersions};
  },id);
  assert.equal(restored.same,true);assert.deepEqual(restored.deliveries,fresh.deliveries);assert.deepEqual(restored.history,fresh.history);
 }finally{
  await stop();fs.rmSync(dir,{recursive:true,force:true});
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});
 }
});

// Drive the management actions themselves, independently of metadata restore.
// All usage is a local test-provider reservation. No external service is called.
for(const action of ['voice-revoke','billing-run','billing-release'])
test(action+' preserves a single decision across both SIGKILL boundaries and stale backup import',{timeout:90000},async()=>{
 const server=await standaloneRecoveryServer(),{dir,open,stop}=recoveryBrowser(server,{standalone:true});
 try{
  let page=await open();
  const initial=await page.evaluate(async()=>{
   const at=new Date().toISOString(),settings=app.defaultSettings(at);
   const model={id:'voice',name:'Fixture',engine:'local',materials:[],consent:{
    reference:'fixture',recordedAt:at,scopes:['generate'],projectId:'p',modelVersion:'local'}};
   const entry={id:'usage',month:new Date(Date.now()+9*3600000).toISOString().slice(0,7),
    feature:'composition',provider:'test-provider',outcome:'reserved',price:4,amount:4,testOutcome:'completed',at};
   settings.productionManagement={models:[model],revocations:[],billing:{limit:8,price:4,
    routes:{composition:'test-provider'},history:[entry]}};
   await repo.putSettings(settings);
   await app.loadSettings();
   if(!app.managedVoicePermission('voice','generate',settings,'p'))throw Error('invalid fixture');
   return settings;
  });
  const before=await snapshot(page);
  for(const phase of ['before','after']){
   await page.evaluate(async({action,phase})=>{
    await app.loadSettings();
    window.confirm=()=>true;
    if(phase==='before'){
     const put=IDBObjectStore.prototype.put;
     IDBObjectStore.prototype.put=function(value){
      const request=put.apply(this,arguments);
      if(this.name==='settings'&&value.productionManagement){
       const hold=()=>{this.get(value.id).onsuccess=hold};
       request.addEventListener('success',()=>{window.held=true;hold()},{once:true});
      }
      return request;
     };
    }else{
     const write=repo.putSettings.bind(repo);
     repo.putSettings=async(...args)=>{await write(...args);window.held=true;await new Promise(()=>{})};
    }
    void app.submitManagement({preventDefault(){},target:{}},action,action==='voice-revoke'?'voice':'usage').then(()=>window.done=true);
   },{action,phase});
   await page.waitForFunction(()=>window.held||window.done);
   assert.equal(await page.evaluate(()=>window.held),true);
   await stop();page=await open();
   if(phase==='before')assert.deepEqual(await snapshot(page),before);
  }
  const result=await page.evaluate(async({action,initial})=>{
   await app.loadSettings();
   window.confirm=()=>true;
   const committed=await repo.getSettings();
   await app.submitManagement({preventDefault(){},target:{}},action,action==='voice-revoke'?'voice':'usage');
   const retried=await repo.getSettings();
   const imported=await app.importSettingsText(JSON.stringify(initial));
   if(!imported.ok)throw Error(imported.message);
   const persisted=await repo.getSettings();
   return {committed,retried,management:persisted.productionManagement,
    permission:app.managedVoicePermission('voice','generate',persisted,'p')};
  },{action,initial});
  assert.deepEqual(result.committed,result.retried);
  assert.deepEqual(result.committed.productionManagement,result.management);
  assert.equal(result.permission,action!=='voice-revoke');
  assert.deepEqual(result.management.revocations.map(e=>e.id),action==='voice-revoke'?['voice']:[]);
  const expected={'voice-revoke':['reserved',4],'billing-run':['completed',4],'billing-release':['cancelled',0]};
  assert.deepEqual(result.management.billing.history.map(e=>[e.id,e.outcome,e.amount]),[['usage',...expected[action]]]);
  await stop();page=await open();
  assert.deepEqual((await snapshot(page)).settings[0].productionManagement,result.management);
 }finally{
  await stop();fs.rmSync(dir,{recursive:true,force:true});
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});
 }
});

for(const output of ['Package.zip','Manifest.json'])
test(output+' confirms the previous revision only when all delivered bytes still match',{timeout:120000},async()=>{
 const server=await standaloneRecoveryServer(),{dir,open,stop}=recoveryBrowser(server,{standalone:true});
 try{
  let page=await open();
  await page.evaluate(async()=>{
   const p=app.makeProject({projectId:'package-test',projectName:'Before',songTitle:'Song'});
   p.songTitle='Song';
   const tone={sampleRate:48000,channels:[Array.from({length:24000},(_,i)=>.02*Math.sin(i/7))]};
   const project=app.pcmImport(p,tone,'Keyboard.wav');
   project.revision=9;
   await repo.put(project);
  });
  async function preview(gain=0){
   return page.evaluate(async({output,gain})=>{
    await app.refresh();
    const id='package-test',p=await repo.get(id);
    const plan={format:'nova-final-export-plan-v1',targetLufs:-18,ceilingDb:-1,includeMidi:false,
     routes:[{key:'pcm:'+p.pcmMix.assets[0].id,role:'instrument',startSeconds:0,gainDb:gain,muted:false}]};
    const r=await app.finalPreview(id,plan);
    if(!r.ok)throw Error(r.error);
    const file=output==='Package.zip'?r.candidate.zip:r.candidate.files.find(f=>f.name===output).blob;
    const handle=await (await navigator.storage.getDirectory()).getFileHandle(output,{create:true});
    window.showSaveFilePicker=async()=>handle;
    window.digest=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer()))).join(',');
    window.readDigest=async()=>digest(await handle.getFile());
    window.savePackage=()=>app.finalDownload(id,output,true);
    window.writes=0;
    const create=handle.createWritable.bind(handle);
    handle.createWritable=async()=>{window.writes++;return create()};
    return digest(file);
   },{output,gain});
  }
  const first=await preview();
  const original=await snapshot(page);
  const empty=await page.evaluate(()=>readDigest());
  for(const phase of ['partial','closed','committed']){
   await page.evaluate(phase=>{
    const hold=()=>{window.held=true;return new Promise(()=>{})};
    if(phase==='partial'){
     const picker=window.showSaveFilePicker;
     window.showSaveFilePicker=async()=>{
      const handle=await picker(),create=handle.createWritable.bind(handle);
      handle.createWritable=async()=>{
       const stream=await create(),write=stream.write.bind(stream);
       stream.write=async blob=>{await write(blob.slice(0,Math.floor(blob.size/2)));return hold()};
       return stream;
      };
      return handle;
     };
    }else{
     const put=repo.compareAndPut.bind(repo);
     repo.compareAndPut=async(...args)=>{if(phase==='committed')await put(...args);return hold()};
    }
    void savePackage().then(r=>window.unexpected=r);
   },phase);
   await page.waitForFunction(()=>window.held||window.unexpected);
   assert.ok(await page.evaluate(()=>window.held));
   await stop();page=await open();
   if(phase!=='committed'){
    assert.equal(await preview(),first);
    assert.equal(await page.evaluate(()=>readDigest()),phase==='partial'?empty:first);
    assert.deepEqual(await snapshot(page),original);
   }
  }
  const previous=await page.evaluate(async()=>{
   const p=await repo.get('package-test');
   await repo.compareAndPut({...p,projectName:'After',revision:p.revision+1},JSON.stringify(p));
   return p.finalExportDeliveries;
  });
  assert.equal(previous.length,1);
  assert.notEqual(await preview(),first);
  const result=await page.evaluate(async()=>{
   const r=await savePackage(),p=await repo.get('package-test');
   return {r,history:p.finalExportDeliveries,name:p.projectName,writes,hash:await readDigest()};
  });
  assert.equal(result.r.historySaved,true,result.r.error);
  assert.equal(result.history.length,1,'retry duplicated the pending delivery');
  assert.equal(result.writes,0);
  assert.equal(result.hash,first);
  assert.equal(result.name,'After');
  assert.deepEqual(result.history,previous);
  const next=await preview();
  await page.evaluate(()=>{repo.acknowledgeExport=async()=>{throw Error('offline')}});
  assert.equal((await page.evaluate(()=>savePackage())).acknowledgementPending,true);
  assert.equal(await page.evaluate(()=>readDigest()),next);
  const changed=await preview(-6);
  assert.notEqual(changed,next);
  assert.equal((await page.evaluate(()=>savePackage())).historySaved,true);
  assert.equal(await page.evaluate(()=>readDigest()),changed);
  assert.equal(await page.evaluate(async()=>(await repo.get('package-test')).finalExportDeliveries.length),3);
  await preview(-6);
  await page.evaluate(async()=>{
   const h=await showSaveFilePicker(),w=await h.createWritable();await w.write('changed outside');await w.close();
  });
  const mismatch=await page.evaluate(()=>savePackage());
  assert.equal(mismatch.ok,false);
  assert.match(mismatch.error,/前回の保存後/);
  assert.equal(mismatch.fileMayHaveChanged,undefined);
  const restored=await page.evaluate(async()=>{
   const p=await repo.get('package-test');
   const archive=await app.restoreLongWavArchive(await app.createLongWavArchive(),{settings:false});
   if(!archive.ok)throw Error(archive.error);
   const copy=archive.projects[0];
   return {samePCM:JSON.stringify(p.pcmMix)===JSON.stringify(copy.pcmMix),
    sameHistory:JSON.stringify(p.songVersions)===JSON.stringify(copy.songVersions),
    sameDeliveries:JSON.stringify(p.finalExportDeliveries)===JSON.stringify(copy.finalExportDeliveries),
    count:copy.finalExportDeliveries.length};
  });
  assert.deepEqual(restored,{samePCM:true,sameHistory:true,sameDeliveries:true,count:3});
  assert.equal(await page.evaluate(async()=> (await (await showSaveFilePicker()).getFile()).text()),'changed outside');
 }finally{
  await stop();fs.rmSync(dir,{recursive:true,force:true});
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});
 }
});

// Exercise the management form handlers with the same persistent profile, a
// synthetic 220 Hz take and the local test provider. Re-opened quotes get new
// IDs, just as they do when the user returns to the settings screen.
async function runManagementAction({action,phase,assetId}){
 await app.refresh();
 await app.loadSettings();
 window.confirm=()=>true;
 const submit=(name,fields={},id,material)=>{
  const form=document.createElement('form');
  for(const [key,values] of Object.entries(fields))for(const value of [].concat(values)){
   const input=document.createElement('input');
   input.name=key;input.value=value;form.append(input);
  }
  return app.submitManagement({preventDefault(){},target:form},name,id,material);
 };
 let id='voice';
 if(['billing-approve','billing-cancel'].includes(action)){
  await submit('billing-quote',{feature:'composition',outcome:'completed'});
  id=app.renderRoute('music-studio/settings').match(/billing-approve.{0,20}&quot;([^&]+)&quot;/)?.[1];
  if(!id)throw Error('missing test quote');
 }
 if(phase==='before'){
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(value){
   const request=put.apply(this,arguments);
   if(this.name==='settings'&&value.productionManagement){
    const hold=()=>{this.get(value.id).onsuccess=hold};
    request.addEventListener('success',()=>{window.held=true;hold()},{once:true});
   }
   return request;
  };
 }else if(phase==='after'||phase==='lost'){
  const write=repo.putSettings.bind(repo);
  repo.putSettings=async(...args)=>{
   await write(...args);
   if(phase==='lost')throw Error('lost management save notification');
   window.held=true;await new Promise(()=>{});
  };
 }
 const fields={
  'voice-add':{name:'New voice',engine:'local'},
  'voice-edit':{name:'Renamed voice',engine:'local'},
  'voice-consent':{confirmed:'on',reference:'fixture-new',scope:['train','generate'],projectId:'p'},
  'voice-material':{asset:JSON.stringify(['p',assetId])},
  'billing-config':{price:'7',limit:'21',composition:'test-provider'}
 };
 const run=action==='voice-analysis'?app.analyzeVoiceMaterial('voice','material'):submit(action,fields[action],id,'material');
 if(phase==='before'||phase==='after'){
  void run.then(()=>window.done=true);
  return;
 }
 await run;
 return repo.getSettings();
}

for(const action of ['voice-add','billing-approve','billing-cancel','voice-edit','voice-consent','voice-material',
 'voice-remove-material','voice-analysis','voice-delete','billing-config'])
test(action+' management recovery across SIGKILL, retry, stale settings and full Archive',{timeout:90000},async()=>{
 const server=await standaloneRecoveryServer(),{dir,open,stop}=recoveryBrowser(server,{standalone:true});
 try{
  let page=await open();
  const {initial,assetId}=await page.evaluate(async action=>{
   const at=new Date().toISOString(),initial=app.defaultSettings(at);
   let project=app.makeProject({projectId:'p',projectName:'Decision recovery',midiData:{
    ppq:480,tempo:120,tracks:[{id:'lead',part:'melody',notes:[{id:'note',pitch:60,startTick:0,durationTicks:480}]}]
   }});
   project=app.adoptLyricsAssignment(project,app.lyricsAssignmentPreview(project,{trackId:'lead',fromNote:1,toNote:1,text:'あ',reading:'あ'}));
   await repo.put(project);await app.refresh();
   const samples=Float32Array.from({length:8000},(_,i)=>.25*Math.sin(2*Math.PI*220*i/8000));
   const file=new File([app.vocalWav([samples],8000).blob],'take.wav',{type:'audio/wav'});
   const take=await app.importScoreVocal(file,'p',project.syllableAssignments[0].id,'score-zero');
   if(!take.ok)throw Error(take.error);
   if(!(await app.productionSessionSave('p','start','Management test')).ok||
      !(await app.productionDaySave('p','2026-12-15','Control')).ok)throw Error('history setup failed');
   const model={id:'voice',name:'Fixture',engine:'local',materials:[],consent:{
    reference:'fixture',recordedAt:at,scopes:['train'],projectId:'p',modelVersion:'local'}};
   if(action!=='voice-material')model.materials.push({id:'material',projectId:'p',assetId:take.assetId,name:'take.wav'});
   initial.productionManagement={models:[model],revocations:[],billing:{limit:12,price:4,
    routes:{composition:'test-provider'},history:[]}};
   await repo.putSettings(initial);await app.loadSettings();
   return {initial,assetId:take.assetId};
  },action);
  const before=await snapshot(page);
  for(const phase of ['before','after']){
   await page.evaluate(runManagementAction,{action,phase,assetId});
   await page.waitForFunction(()=>window.held||window.done);
   assert.equal(await page.evaluate(()=>window.held),true,action+' did not reach '+phase);
   await stop();page=await open();
   if(phase==='before')assert.deepEqual(await snapshot(page),before);
  }
  const committed=await page.evaluate(()=>repo.getSettings());
  const m=committed.productionManagement,model=m.models[0];
  switch(action){
   case 'voice-add':assert.deepEqual(m.models.map(x=>x.name),['Fixture','New voice']);break;
   case 'voice-edit':assert.equal(model.name,'Renamed voice');break;
   case 'voice-consent':assert.deepEqual(model.consent.scopes,['train','generate']);assert.equal(model.consent.reference,'fixture-new');break;
   case 'voice-material':assert.deepEqual(model.materials.map(t=>[t.projectId,t.assetId]),[['p',assetId]]);break;
   case 'voice-remove-material':assert.deepEqual(model.materials,[]);break;
   case 'voice-analysis':assert.ok(Math.abs(model.materials[0].analysis.medianHz-220)<1);break;
   case 'voice-delete':assert.deepEqual(m.models,[]);assert.deepEqual(m.revocations.map(x=>x.id),['voice']);break;
   case 'billing-config':assert.deepEqual([m.billing.limit,m.billing.price],[21,7]);break;
   default:assert.deepEqual(m.billing.history.map(h=>[h.outcome,h.amount]),
    [action==='billing-approve'?['reserved',4]:['cancelled',0]]);
  }
  if(action==='voice-material'){
   const markers=(await snapshot(page)).settings.filter(row=>row.id?.startsWith('pending-management:voice-material:'));
   assert.equal(markers.length,1);
   assert.equal(markers[0].recordId,model.materials[0].id);
  }
  const retry=await page.evaluate(runManagementAction,{action,assetId});
  assert.deepEqual(retry,committed);
  const after=await snapshot(page);
  assert.deepEqual(after.settings,[committed]);
  assert.deepEqual({...after,settings:[]},{...before,settings:[]});
  const restored=await page.evaluate(async initial=>{
   const stale=await app.importSettingsText(JSON.stringify(initial));
   if(!stale.ok)throw Error(stale.message);
   const p=await repo.get('p'),archive=await app.createLongWavArchive();
   const result=await app.restoreLongWavArchive(archive,{settings:true});
   if(!result.ok)throw Error(result.error);
   const copy=result.projects[0],asset=copy.longWavAssets[0];
   const wav=await app.pcmLoadLongWav(copy.projectId,asset.id);
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await wav.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
   return {management:(await repo.getSettings()).productionManagement,
    allowed:app.managedVoicePermission('voice','train',await repo.getSettings(),'p'),
    history:JSON.stringify(copy.songVersions)===JSON.stringify(p.songVersions),
    wav:hash===p.longWavAssets[0].hashes[0]};
  },initial);
  assert.deepEqual(restored,{management:m,allowed:action!=='voice-delete',history:true,wav:true});
  await stop();page=await open();
  assert.deepEqual(await page.evaluate(async()=>(await repo.getSettings()).productionManagement),m);
  if(['voice-add','billing-approve','billing-cancel'].includes(action)){
   const next=await page.evaluate(runManagementAction,{action,assetId,phase:'lost'});
   const rows=x=>action==='voice-add'?x.models:x.billing.history;
   assert.equal(rows(next.productionManagement).length,rows(m).length+1);
   assert.notEqual(rows(next.productionManagement).at(-1).id,rows(m).at(-1).id);
   assert.deepEqual((await snapshot(page)).settings,[next]);
  }
 }finally{
  await stop();fs.rmSync(dir,{recursive:true,force:true});
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});
 }
});

// A browser request has no readable user-selected destination. Always issue
// another download on retry, but preserve the original pending history ID.
for(const output of ['Editor.mid','Package.zip','Manifest.json','Song.mid','Master.wav',
 'Mix.wav','Instrumental.wav','Instrument-1.wav','Vocal-Stem.wav','Vocal-2.wav'])
test(output+' download request retains one history ID across both SIGKILL boundaries',{timeout:90000},async()=>{
 const server=await standaloneRecoveryServer(),{dir,open,stop}=recoveryBrowser(server,{standalone:true});
 const editor=output==='Editor.mid',id='browser-download';
 try{
  let page=await open();
  await page.evaluate(async id=>{
   let p=app.makeProject({projectId:id,projectName:'Download',bpm:120,midiData:{
    version:1,ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},
    tracks:[{id:'melody',part:'melody',channel:1,notes:[{id:'n',pitch:60,startTick:0,durationTicks:480,velocity:80}]}]
   }});
   const tone={sampleRate:48000,channels:[Array.from({length:24000},(_,i)=>.05*Math.sin(i/11))]};
   p=app.pcmImport(p,tone,'Keys.wav');
   p=app.pcmImport(p,tone,'Voice.wav');
   await repo.put(p);await app.refresh();
   if(!(await app.productionSessionSave(id,'start','Download')).ok||
      !(await app.productionDaySave(id,'2026-12-15','Download')).ok)throw Error('missing session');
  },id);
  async function download(phase){
   await page.evaluate(async({id,output,editor,phase})=>{
    await app.refresh();
    if(!editor){
     const p=await repo.get(id);
     const plan={format:'nova-final-export-plan-v1',targetLufs:-18,ceilingDb:-1,includeMidi:true,
      routes:p.pcmMix.assets.map((s,i)=>({key:'pcm:'+s.id,role:i?'vocal':'instrument',startSeconds:0,gainDb:0,muted:false}))};
     const preview=await app.finalPreview(id,plan);
     if(!preview.ok)throw Error(preview.error);
    }
    window.downloadNow=()=>editor?app.performMidiExport('all',id):app.finalDownload(id,output,false);
    if(phase==='before'){
     const put=IDBObjectStore.prototype.put;
     IDBObjectStore.prototype.put=function(value){
      const request=put.apply(this,arguments);
      if(editor?this.name==='midiExportHistory':value.finalExportDeliveries?.length){
       const hold=()=>{this.get(editor?value.id:id).onsuccess=hold};
       request.addEventListener('success',()=>{window.held=true;hold()},{once:true});
      }
      return request;
     };
    }else if(phase==='after'||phase==='lost'){
     const method=editor?'putMidiHistory':'compareAndPut',write=repo[method].bind(repo);
     repo[method]=async(...args)=>{
      const result=await write(...args);
      if(phase==='lost')throw Error('lost download history reply');
      window.held=true;await new Promise(()=>{});return result;
     };
    }
   },{id,output,editor,phase});
   const ready=page.waitForEvent('download',{timeout:10000});
   await page.evaluate(()=>{
    window.done=null;
    void downloadNow().then(r=>window.done={ok:r.ok,error:r.error,completion:r.completion||r.history?.completion,
     history:r.historySaved,warning:r.history?.historyWarning});
   });
   const dl=await ready;
   const file=dir+'/request-'+phase;
   await dl.saveAs(file);
   const bytes=fs.readFileSync(file);
   assert.ok(bytes.length>0);
   await page.waitForFunction(()=>window.held||window.done);
   if(['before','after'].includes(phase)){
    assert.equal(await page.evaluate(()=>window.held),true);
    await stop();page=await open();
   }else{
    const result=await page.evaluate(()=>window.done);
    assert.equal(result.ok,true,result.error);
    assert.notEqual(result.history,false);
    assert.equal(result.warning,undefined);
    if(!editor)assert.equal(result.completion,'browser-download-requested');
   }
   return createHash('sha256').update(bytes).digest('hex');
  }
  const before=await snapshot(page);
  const original=await download('before');
  assert.deepEqual(await snapshot(page),before);
  assert.equal(await download('after'),original);
  const read=()=>page.evaluate(async id=>{
   const p=await repo.get(id);
   return {p,rows:await repo.listMidiHistory()};
  },id);
  const committed=await read();
  const entries=value=>editor?value.rows:value.p.finalExportDeliveries;
  assert.equal(entries(committed).length,1);
  const retry=await download('retry');
  assert.equal(entries(await read()).length,1);
  assert.deepEqual(await read(),committed);
  assert.equal(retry,original);
  const row=entries(committed)[0],v=committed.p.songVersions;
  assert.equal(row.completion,'browser-download-requested');
  assert.equal(editor?row.sessionId:v.edits.find(e=>e.id===row.editId).sessionId,v.sessions[0].id);
  if(editor)assert.equal(row.contentSha256,original);
  assert.deepEqual((await snapshot(page)).settings,before.settings);
  await download('lost');
  const next=await read();
  assert.equal(entries(next).length,2);
  assert.notEqual(entries(next)[0].id,entries(next)[1].id);
  assert.deepEqual((await snapshot(page)).settings,before.settings);
  const archive=await page.evaluate(async id=>{
   const p=await repo.get(id),result=await app.restoreLongWavArchive(await app.createLongWavArchive(),{settings:false});
   if(!result.ok)throw Error(result.error);
   const copy=result.projects[0];
   return {history:JSON.stringify(copy.songVersions)===JSON.stringify(p.songVersions),
    deliveries:JSON.stringify(copy.finalExportDeliveries)===JSON.stringify(p.finalExportDeliveries),
    rows:(await repo.listMidiHistory()).filter(entry=>entry.projectId===copy.projectId).map(entry=>entry.contentSha256)};
  },id);
  assert.deepEqual(archive,{history:true,deliveries:true,rows:editor?[original,original]:[]});
 }finally{
  await stop();fs.rmSync(dir,{recursive:true,force:true});
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});
 }
});

for(const action of ['save','duplicate','rename','asset'])
test(action+' instrument preset recovery preserves the edit, session and sample across SIGKILL',{timeout:90000},async()=>{
 const server=await standaloneRecoveryServer(),{dir,open,stop}=recoveryBrowser(server,{standalone:true});
 try{
  let page=await open();
  const id='keys';
  const presetId=await page.evaluate(async id=>{
   const E=window.MusicStudioEditor;
   let p=app.makeProject({projectId:id,projectName:'Piano',midiData:{tracks:[
    {id:'melody',part:'melody',notes:[{id:'n',pitch:60,startTick:0,durationTicks:480,velocity:90}]}]}});
   p=app.pcmImport(p,{sampleRate:8000,channels:[Array(800).fill(.125)]},'Sample.wav');
   await repo.put(p);await app.refresh();
   if(!(await app.productionSessionSave(id,'start','Instruments')).ok||
      !(await app.productionDaySave(id,'2026-12-15','Instruments')).ok)throw Error('session');
   const session=app.state.midiEditor=E.createSession(await repo.get(id));
   E.setTrackInstrument(session,E.currentTrackId(session),{assetId:p.pcmMix.assets[0].id,rootPitch:60});
   if(!(await app.saveMidiEditor()).ok)throw Error('MIDI');
   const seed=await app.instrumentSavePreset({preventDefault(){},target:{elements:{presetName:{value:'Original'}}}});
   if(!seed.ok)throw Error(seed.error);
   return seed.project.instrumentLibrary.patches[0].id;
  },id);
  const get=()=>page.evaluate(id=>repo.get(id),id);
  const initial=await get(),before=await snapshot(page);
  async function request(phase){
   return page.evaluate(async({action,phase,id,presetId})=>{
    await app.refresh();
    const p=await repo.get(id);
    app.state.midiEditor=MusicStudioEditor.createSession(p);
    const event={preventDefault(){},target:{elements:{presetName:{value:'New'},assetName:{value:'Soft C4'}}}};
    if(phase==='before'){
     const put=IDBObjectStore.prototype.put;
     IDBObjectStore.prototype.put=function(value){
      const r=put.apply(this,arguments);
      if(value.projectId===id&&value.songVersions){
       const hold=()=>{this.get(id).onsuccess=hold};
       r.addEventListener('success',()=>{window.held=true;hold()},{once:true});
      }
      return r;
     };
    }else if(phase==='after'||phase==='lost'){
     const write=repo.compareAndPut.bind(repo);
     repo.compareAndPut=async(...args)=>{
      await write(...args);
      if(phase==='lost')throw Error('missing preset save response');
      window.held=true;await new Promise(()=>{});
     };
    }
    const job=action==='save'?app.instrumentSavePreset(event):action==='duplicate'?app.instrumentDuplicatePreset(presetId):
     action==='rename'?app.instrumentEditPreset(event,presetId,'rename'):app.instrumentRenameAsset(event,p.pcmMix.assets[0].id);
    if(['before','after'].includes(phase)){
     void job.then(result=>window.finished=result);
     return;
    }
    const result=await job;
    if(!result.ok)throw Error(result.error);
    return result.project;
   },{action,phase,id,presetId});
  }
  for(const phase of ['before','after']){
   await request(phase);
   await page.waitForFunction(()=>window.held||window.finished);
   assert.equal(await page.evaluate(()=>window.held),true);
   await stop();page=await open();
   if(phase==='before')assert.deepEqual(await snapshot(page),before);
  }
  const committed=await get(),edit=committed.songVersions.edits.at(-1);
  assert.equal(committed.revision,initial.revision+1);
  assert.equal(edit.source,'instrument-editor');
  assert.equal(edit.sessionId,initial.songVersions.sessions[0].id);
  assert.deepEqual(committed.songVersions.days,initial.songVersions.days);
  assert.deepEqual(committed.midiData,initial.midiData);
  assert.deepEqual(committed.pcmMix.assets[0].original,initial.pcmMix.assets[0].original);
  const names={save:['Original','New'],duplicate:['Original','Original copy'],rename:['New'],asset:['Original']};
  assert.deepEqual(committed.instrumentLibrary.patches.map(p=>p.name),names[action]);
  if(action==='asset')assert.equal(committed.pcmMix.assets[0].name,'Soft C4');
  assert.equal((await request('retry')).revision,committed.revision);
  assert.deepEqual(await get(),committed);
  assert.deepEqual((await snapshot(page)).settings,before.settings);
  const restored=await page.evaluate(async()=>{
   const result=await app.restoreLongWavArchive(await app.createLongWavArchive(),{settings:false});
   if(!result.ok)throw Error(result.error);
   return result.projects[0];
  });
  for(const key of ['instrumentLibrary','pcmMix','midiData','songVersions'])assert.deepEqual(restored[key],committed[key]);
  if(action==='save'||action==='duplicate'){
   const next=await request('lost');
   assert.equal(next.instrumentLibrary.patches.length,3);
   assert.equal(next.revision,committed.revision+1);
   assert.notEqual(next.songVersions.edits.at(-1).id,edit.id);
   assert.deepEqual(await get(),next);
   assert.deepEqual((await snapshot(page)).settings,before.settings);
  }
 }finally{
  await stop();fs.rmSync(dir,{recursive:true,force:true});
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});
 }
});

for(const action of ['mode','favorite','visibility','settings','reset'])
test(action+' independent settings save leaves the project ledger intact across SIGKILL',{timeout:90000},async()=>{
 const server=await standaloneRecoveryServer(),{dir,open,stop}=recoveryBrowser(server,{standalone:true});
 try{
  let page=await open();
  const initial=await page.evaluate(async()=>{
   const settings=app.defaultSettings();
   settings.projectDefaults.bpm=132;
   settings.productionManagement={models:[],revocations:[{id:'revoked',at:new Date().toISOString()}],
    billing:{price:2,limit:8,routes:{composition:'test-provider'},history:[]}};
   await repo.putSettings(settings);
   await repo.put(app.makeProject({projectId:'independent',projectName:'Unchanged song'}));
   await app.refresh();await app.loadSettings();
   if(!(await app.productionSessionSave('independent','start','Settings')).ok||
      !(await app.productionDaySave('independent','2026-12-15','Settings')).ok)throw Error('history');
   return settings;
  });
  const original=await snapshot(page);
  async function change(phase){
   return page.evaluate(async({action,phase})=>{
    await app.loadSettings();window.confirm=()=>true;
    if(phase==='before'){
     const put=IDBObjectStore.prototype.put;
     IDBObjectStore.prototype.put=function(value){
      const r=put.apply(this,arguments);
      if(this.name==='settings'&&value.id==='current'){
       const hold=()=>{this.get(value.id).onsuccess=hold};
       r.addEventListener('success',()=>{window.held=true;hold()},{once:true});
      }
      return r;
     };
    }else{
     const write=repo.putSettings.bind(repo);
     repo.putSettings=async(...args)=>{
      await write(...args);
      if(phase==='lost')throw Error('lost independent settings notification');
      window.held=true;await new Promise(()=>{});
     };
    }
    const next=structuredClone(app.state.settings);
    next.projectDefaults.bpm=155;
    // Favorites are toggles. Repeat the desired selection, never invert the
    // value which the reopened UI already shows as selected.
    const job=action==='mode'?app.setWorkMode('record'):action==='favorite'?
     (next.workspace.favorites.includes('lyrics')?Promise.resolve({ok:true}):app.toggleFavorite('lyrics')):
     action==='visibility'?app.setWorkActionVisible('lyrics',false):action==='reset'?app.resetSettings():app.persistSettings(next);
    if(phase!=='lost'){void job.then(()=>window.finished=true);return}
    const result=await job;
    if(result?.ok===false)throw Error(result.error||result.message);
    return repo.getSettings();
   },{action,phase});
  }
  for(const phase of ['before','after']){
   await change(phase);
   await page.waitForFunction(()=>window.held||window.finished);
   assert.equal(await page.evaluate(()=>window.held),true);
   await stop();page=await open();
   if(phase==='before')assert.deepEqual(await snapshot(page),original);
  }
  const committed=await page.evaluate(()=>repo.getSettings());
  const expected=structuredClone(initial);
  if(action==='mode')expected.workspace.mode='record';
  if(action==='visibility')expected.workspace.hidden=['lyrics'];
  if(action==='favorite')expected.workspace.favorites=['lyrics'];
  if(action==='settings')expected.projectDefaults.bpm=155;
  if(action==='reset')expected.projectDefaults.bpm=120;
  const check=settings=>{
   assert.deepEqual(settings.productionManagement,initial.productionManagement);
   assert.deepEqual(settings.workspace,expected.workspace);
   assert.deepEqual(settings.projectDefaults,expected.projectDefaults);
  };
  check(committed);
  const retried=await change('lost');
  check(retried);
  await stop();page=await open();
  const after=await snapshot(page);
  assert.deepEqual(after.settings,[retried]);
  assert.deepEqual({...after,settings:[]},{...original,settings:[]});
 }finally{
  await stop();fs.rmSync(dir,{recursive:true,force:true});
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});
 }
});

test('full preset library recovers its last pending copy and rejects a distinct 33rd patch',{timeout:60000},async()=>{
 const server=await standaloneRecoveryServer(),{dir,open,stop}=recoveryBrowser(server,{standalone:true});
 try{
  let page=await open();
  const committed=await page.evaluate(async()=>{
   let p=app.makeProject({projectId:'capacity',projectName:'Full instruments',midiData:{
    tracks:[{id:'melody',part:'melody',notes:[{id:'n',pitch:60,startTick:0,durationTicks:480,velocity:90}]}]}});
   p=app.pcmImport(p,{sampleRate:8000,channels:[Array(800).fill(.125)]},'Sample.wav');
   const instrument={assetId:p.pcmMix.assets[0].id,rootPitch:60};
   p.instrumentLibrary=MusicStudioInstruments.library({version:1,patches:Array.from({length:31},(_,i)=>({
    id:'preset-'+i,name:'Preset '+i,instrument
   }))});
   await repo.put(p);await app.refresh();
   app.state.midiEditor=MusicStudioEditor.createSession(p);
   repo.acknowledgeInstrument=async()=>{throw Error('lost acknowledgement')};
   const r=await app.instrumentDuplicatePreset('preset-0');
   if(!r.ok||!r.acknowledgementPending)throw Error(r.error||'expected pending receipt');
   return repo.get('capacity');
  });
  assert.equal(committed.instrumentLibrary.patches.length,32);
  await stop();page=await open();
  const after=await page.evaluate(async()=>{
   await app.refresh();
   app.state.midiEditor=MusicStudioEditor.createSession(await repo.get('capacity'));
   const other=await app.instrumentDuplicatePreset('preset-1');
   const retry=await app.instrumentDuplicatePreset('preset-0');
   const again=await app.instrumentDuplicatePreset('preset-0');
   return {other:other.ok,retry:retry.ok&&retry.alreadySaved,again:again.ok,
    pending:await repo.pendingInstruments(),stored:await repo.get('capacity')};
  });
  assert.deepEqual(after,{other:false,retry:true,again:false,pending:[],stored:committed});
 }finally{
  await stop();fs.rmSync(dir,{recursive:true,force:true});
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});
 }
});

// Save through the public handlers. Hold a successful request open in its
// transaction, or stop after the strict commit before the handler can see it.
for(const action of ['add','replace','render','register','apply','batch','undo','long','score','vocalMix','correction','wavUndo','wavRedo'])
test(action+' audio or Logic save recovers a single edit after SIGKILL',{timeout:120000},async()=>{
 const server=await standaloneRecoveryServer(),{dir,open,stop}=recoveryBrowser(server,{standalone:true});
 const history=['wavUndo','wavRedo'].includes(action);
 const vocal=['score','vocalMix','correction'].includes(action),audio=history||vocal||['long','add','replace','render'].includes(action),id='arrangement-recovery';
 const entry={id:'confirmed',name:'Fixture Piano',kind:'logic',family:'piano',version:'fixture-only',
  method:'patch',reference:'Fixture.patch',preset:'Fixture',machineId:'local-mac',installed:true,
  verifiedAt:'2026-10-24',range:[21,108],tags:['温かい'],roles:[]};
 try{
  let page=await open();
  const get=()=>page.evaluate(id=>repo.get(id),id);
  async function run(command,phase='normal'){
   await page.evaluate(async({id,audio})=>{
    await app.refresh();
    if(!audio)app.openLogicPro(id);
   },{id,audio});
   if(!audio)await page.waitForSelector('#novaLogicRegistration',{state:'attached'});
   return page.evaluate(async({command,phase,entry,id,audio})=>{
    const p=await repo.get(id);
    if(command==='add'||command==='replace')app.state.midiEditor=MusicStudioEditor.createSession(p);
    const invoke=()=>{
     if(command==='wavUndo'||command==='wavRedo')
      return app.stepArrangementWav(id,command==='wavUndo'?-1:1,p.longWavAssets.at(-1).id);
     if(command==='vocalMix')return app.vocalPublishForMix(id,p.longWavAssets[0].id);
     if(command==='score'||command==='long'||command==='correction'){
      const pcm=Float32Array.from({length:8000},(_,i)=>.22*Math.sin(2*Math.PI*240*i/8000));
      const file=new File([app.vocalWav([pcm],8000).blob],'take.wav',{type:'audio/wav'});
      if(command==='score')return app.importScoreVocal(file,id,p.syllableAssignments[0].id,'score-zero',{gainDb:-3});
      if(command==='correction'){
       const project=structuredClone(p),row=project.syllableAssignments[0],before=row.assignments[0];
       const after={...before,pitch:65,token:'う',lyric:'海'};
       row.assignments[0]=after;row.reading=row.assignments.map(a=>a.token).join(' ');
       project.midiData.tracks[0].notes[0].pitch=after.pitch;
       const preview={project,assetId:p.longWavAssets[0].id,baseline:JSON.stringify(p),
        patch:{recordId:row.id,noteId:before.noteId,before,after}};
       return app.importScoreVocal(file,id,row.id,'score-zero',
        {generationRange:{startMeasure:1,endMeasure:1},localSinsy:true,compactRange:true},preview);
      }
      app.pcmOpen(id);return app.pcmImportLongFile(file,id);
     }
     if(command==='render')return app.midiRenderForMix(id,'piano');
     if(audio){
      const midi=structuredClone(p.midiData),replace=command==='replace';
      if(replace)midi.tracks[0].notes[1].pitch=67;
      return app.arrangementWav(id,midi,{startTick:replace?480:0,endTick:960},['piano'],
       replace?p.longWavAssets[0].id:null,true);
     }
     const set=(key,v)=>{document.querySelector('#novaLogic'+key).value=v};
     set('Machine','local-mac');set('Track','piano');
     if(command==='register'){set('Registration',JSON.stringify(entry));return app.logicInstrumentRegister()}
     if(command==='undo')return app.logicInstrumentUndo();
     set('Request',command==='batch'?'曲に合う音源を全部選んで':'「Piano」のピアノをもっと温かい音にして');
     set('Velocity','0.8');set('Timing','0');set('Length','1');
     app.logicInstrumentRecommend();
     return command==='batch'?app.logicInstrumentBatchApply():app.logicInstrumentApply(0);
    };
    if(phase==='before'){
     const put=IDBObjectStore.prototype.put;
     IDBObjectStore.prototype.put=function(value){
      const r=put.apply(this,arguments);
      if(value.projectId===id&&value.songVersions){
       const hold=()=>{this.get(id).onsuccess=hold};
       r.addEventListener('success',()=>{window.held=true;hold()},{once:true});
      }
      return r;
     };
    }else if(phase==='after'||phase==='lost'){
     const method=audio&&!['wavUndo','wavRedo'].includes(command)?'putLongWav':'compareAndPut';
     const write=repo[method].bind(repo);
     repo[method]=async(...args)=>{
      await write(...args);
      if(phase==='lost')throw Error('lost production commit acknowledgement');
      window.held=true;await new Promise(()=>{});
     };
    }
    if(phase==='before'||phase==='after'){
     void invoke().then(r=>window.unexpected=r?.error||'did not reach boundary');
     return;
    }
    const result=await invoke();
    if(phase==='stale')return result;
    if(!result?.ok)throw Error(result?.error||'missing save result');
    return {assetId:result.assetId,reused:Boolean(result.alreadySaved)};
   },{id,entry,command,phase,audio});
  }
  await page.evaluate(async({id,entry,action,audio})=>{
   const notes=[0,480].map((startTick,i)=>({id:'n'+i,pitch:60+i*2,startTick,durationTicks:120,velocity:80}));
   let p=app.makeProject({projectId:id,projectName:'Recovery',bpm:120,midiData:{
    version:1,ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},editor:{measureCount:2},
    tracks:[{id:'piano',name:'Piano',role:'piano',part:'melody',channel:1,notes}]}});
   if(['score','vocalMix','correction'].includes(action))p=app.adoptLyricsAssignment(p,app.lyricsAssignmentPreview(p,
    {trackId:'piano',fromNote:1,toNote:2,text:'あい',reading:'あ い'}));
   if(!audio&&action!=='register')p=NovaLogicInstruments.register(p,entry);
   await repo.put(p);await app.refresh();
   if(!(await app.productionSessionSave(id,'start','Recovery')).ok||
      !(await app.productionDaySave(id,'2026-12-16','Recovery')).ok)throw Error('history setup failed');
  },{id,entry,action,audio});
  if(action==='vocalMix'||action==='correction')await run('score');
  if(action==='replace'||history)await run('add');
  if(history)await run('replace');
  if(action==='wavRedo')await run('wavUndo');
  if(action==='undo'){await run('apply');await run('batch')}
  const before=await snapshot(page),source=await get();
  for(const phase of ['before','after']){
   await run(action,phase);
   await page.waitForFunction(()=>window.held||window.unexpected);
   assert.equal(await page.evaluate(()=>window.held||window.unexpected),true);
   await stop();page=await open();
   if(phase==='before')assert.deepEqual(await snapshot(page),before);
  }
  const saved=await get(),v=saved.songVersions,edit=v.edits.at(-1);
  assert.equal(saved.revision,source.revision+1);
  assert.equal(v.edits.length,(source.songVersions.edits||[]).length+1);
  assert.equal(edit.source,vocal?'vocal-editor':audio?'audio-editor':'instrument-editor');
  assert.equal(edit.sessionId,v.sessions[0].id);
  assert.deepEqual(v.days,source.songVersions.days);
  const durable=await snapshot(page);
  const key='pending-edit:'+edit.id;
  const receipt=durable.settings.filter(x=>x.id===key);
  assert.equal(receipt.length,1);
  assert.deepEqual(durable.settings.filter(x=>x.id!==key),before.settings);
  const retry=await run(action);
  assert.equal(retry.reused,true);
  if(history){
   // The first identical request acknowledges the exact committed operation.
   // It must not move the cursor; a subsequent stale request must still fail.
   assert.equal(receipt[0].action,'arrangement-wav-step');
   assert.deepEqual(await snapshot(page),{...durable,settings:before.settings});
   const stale=await run(action,'stale');
   assert.equal(stale.ok,false);
   assert.match(stale.error,/WAV編曲履歴が変わりました/);
   assert.deepEqual(await snapshot(page),{...durable,settings:before.settings});
   assert.equal(saved.longWavAssets.at(-1).arrangementSource.historyState,action==='wavUndo'?'undone':'active');
   assert.deepEqual(saved.longWavAssets[0],source.longWavAssets[0]);
   assert.deepEqual(saved.longWavAssets.map(a=>a.id),source.longWavAssets.map(a=>a.id));
  }
  assert.deepEqual(await get(),saved);
  assert.deepEqual(await snapshot(page),{...durable,settings:before.settings});
  if(audio&&!history){
   assert.equal(saved.longWavAssets.length,['replace','vocalMix','correction'].includes(action)?2:1);
   assert.equal(retry.assetId,saved.longWavAssets.at(-1).id);
   if(vocal){
    assert.deepEqual(saved.syllableAssignments,source.syllableAssignments);
    assert.equal(saved.vocalWorkspace.selectedAssetId,saved.longWavAssets[action==='correction'?1:0].id);
    if(action==='correction'){
     const patch=saved.longWavAssets[1].vocalTake.scoreSource.noteCorrection;
     assert.equal(patch.before.pitch,60);
     assert.equal(patch.after.pitch,65);
     assert.equal(patch.after.token,'う');
    }
    assert.equal(saved.longWavAssets[0].vocalTake.edits.at(-1).gainDb,-3);
    if(action==='vocalMix')assert.deepEqual(saved.longWavAssets[1].vocalRender.sourceHashes,saved.longWavAssets[0].hashes);
   }
   assert.deepEqual(saved.midiData,source.midiData);
   if(action==='replace'){
    const [original,copy]=saved.longWavAssets;
    assert.deepEqual(original,source.longWavAssets[0]);
    const samples=await page.evaluate(async({id,original,copy})=>{
     const bytes=async a=>new Uint8Array(await (await app.pcmLoadLongWav(id,a.id)).arrayBuffer());
     const a=await bytes(original),b=await bytes(copy),boundary=44+24000*4;
     return [a.length===b.length,a.slice(0,boundary).every((v,i)=>v===b[i]),
      a.slice(boundary).some((v,i)=>v!==b[i+boundary])];
    },{id,original,copy});
    assert.deepEqual(samples,[true,true,true]);
   }
  }else if(!audio){
   const w=saved.logicInstruments;
   assert.equal(w.registry.entries.length,1);
   assert.equal(w.history.filter(h=>!h.undone).length,action==='register'?0:1);
   assert.equal(saved.midiData.tracks[0].notes[0].velocity,['apply','undo'].includes(action)?64:80);
   if(action==='undo')assert.equal(w.history.at(-1).undone,true);
  }
  const recovered=await page.evaluate(async id=>{
   const original=await repo.get(id),archive=await app.createLongWavArchive();
   const result=await app.restoreLongWavArchive(archive,{settings:false});
   if(!result.ok)throw Error(result.error);
   const copy=result.projects[0];
   for(const p of [original,copy])for(const asset of p.longWavAssets||[]){
    const file=await app.pcmLoadLongWav(p.projectId,asset.id);
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),
     b=>b.toString(16).padStart(2,'0')).join('');
    if(digest!==asset.hashes[0])throw Error('archive audio changed');
   }
   const oldIds=new Set((original.longWavAssets||[]).map(a=>a.id));
   const descriptors=p=>(p.longWavAssets||[]).map(({id,...rest})=>rest);
   return copy.projectId!==original.projectId&&copy.longWavAssets.every(a=>a.id&&!oldIds.has(a.id))&&
    new Set(copy.longWavAssets.map(a=>a.id)).size===oldIds.size&&
    JSON.stringify(descriptors(original))===JSON.stringify(descriptors(copy))&&
    ['songVersions','midiData','logicInstruments'].every(k=>JSON.stringify(original[k])===JSON.stringify(copy[k]));
  },id);
  assert.equal(recovered,true);
  if(action!=='register'){
   const next=await run(history?(action==='wavUndo'?'wavRedo':'wavUndo'):action,'lost');
   assert.equal(next.reused,false);
   const project=await get();
   assert.equal(project.revision,saved.revision+1);
   assert.notEqual(project.songVersions.edits.at(-1).id,edit.id);
   if(history)assert.deepEqual(project.longWavAssets,source.longWavAssets);
   else if(audio)assert.notEqual(next.assetId,retry.assetId);
   if(action==='apply')assert.equal(project.midiData.tracks[0].notes[0].velocity,51);
   if(action==='undo')assert.equal(project.midiData.tracks[0].notes[0].velocity,80);
   assert.equal((await snapshot(page)).settings.some(x=>x.id.startsWith('pending-edit:')),false);
  }
 }finally{
  await stop();fs.rmSync(dir,{recursive:true,force:true});
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});
 }
});

// Stop after the first track, during the second write, then after the final
// commit. A failed second transaction must leave the first receipt intact.
test('selected stems resume the verified prefix across three SIGKILL boundaries',{timeout:120000},async()=>{
 const server=await standaloneRecoveryServer(),{dir,open,stop}=recoveryBrowser(server,{standalone:true});
 const id='stem-recovery';
 try{
  let page=await open();
  await page.evaluate(async id=>{
   const tracks=['piano','second'].map((name,i)=>({id:name,name,role:i?'bass':'piano',part:i?'bass':'melody',
    channel:i+1,notes:[{id:'n'+i,pitch:i?48:60,startTick:0,durationTicks:120,velocity:80}]}));
   const p=app.makeProject({projectId:id,projectName:'Two stems',bpm:120,midiData:{
    version:1,ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},editor:{measureCount:2},tracks}});
   await repo.put(p);await app.refresh();
   const session=await app.productionSessionSave(id,'start','Stems');
   if(!session.ok)throw Error('stem session setup: '+session.error);
   const day=await app.productionDaySave(id,'2026-12-16','Recording');
   if(!day.ok)throw Error('stem day setup: '+day.error);
  },id);
  const read=()=>page.evaluate(id=>repo.get(id),id),original=await read();
  async function interrupt(phase){
   await page.evaluate(async({id,phase})=>{
    await app.refresh();
    if(phase==='during'){
     const put=IDBObjectStore.prototype.put;
     IDBObjectStore.prototype.put=function(value){
      const r=put.apply(this,arguments);
      if(value.projectId===id&&value.longWavAssets?.length===2){
       const hold=()=>{this.get(id).onsuccess=hold};
       r.addEventListener('success',()=>{window.held=true;hold()},{once:true});
      }
      return r;
     };
    }else{
     const write=repo.putLongWav.bind(repo);
     repo.putLongWav=async(...args)=>{await write(...args);window.held=true;await new Promise(()=>{})};
    }
    void app.midiRenderStems(id,['piano','second']).then(r=>window.unexpected=r.error||'no interruption');
   },{id,phase});
   await page.waitForFunction(()=>window.held||window.unexpected);
   assert.equal(await page.evaluate(()=>window.held||window.unexpected),true);
   await stop();page=await open();
  }
  await interrupt('first');
  const first=await read(),partial=await snapshot(page);
  assert.equal(first.longWavAssets.length,1);
  assert.equal(first.longWavAssets[0].midiRender.stemTrackId,'piano');
  await interrupt('during');
  assert.deepEqual(await snapshot(page),partial);
  await interrupt('last');
  const both=await read(),edits=both.songVersions.edits;
  assert.deepEqual(both.longWavAssets.map(a=>a.midiRender.stemTrackId),['piano','second']);
  assert.deepEqual(both.longWavAssets[0],first.longWavAssets[0]);
  assert.equal(both.revision,original.revision+2);
  assert.equal(edits.length,(original.songVersions.edits||[]).length+2);
  assert.deepEqual(both.songVersions.days,original.songVersions.days);
  assert.ok(edits.slice(-2).every(e=>e.sessionId===original.songVersions.sessions[0].id&&e.source==='audio-editor'));
  const pending=async()=> (await snapshot(page)).settings.filter(row=>row.id.startsWith('pending-edit:'));
  assert.deepEqual((await pending()).map(row=>row.editId),[edits.at(-1).id]);
  const run=()=>page.evaluate(async id=>{await app.refresh();return app.midiRenderStems(id,['piano','second'])},id);
  const recovered=await run();
  assert.equal(recovered.ok,true,recovered.error);
  assert.equal(recovered.resumed,2);
  assert.deepEqual(recovered.completed.map(row=>row.assetId),both.longWavAssets.map(a=>a.id));
  assert.deepEqual(await read(),both);
  assert.deepEqual(await pending(),[]);
  const next=await run();
  assert.equal(next.ok,true,next.error);
  assert.equal(new Set((await read()).longWavAssets.map(a=>a.id)).size,4);
  assert.deepEqual(await pending(),[]);
 }finally{
  await stop();fs.rmSync(dir,{recursive:true,force:true});
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});
 }
});

require('./music-special-history.cjs')({standaloneRecoveryServer,recoveryBrowser,snapshot});

test('individual archive restore survives SIGKILL, retaining other songs and settings',{timeout:120000},async()=>{
 const source=fs.readFileSync('music-studio.js'),server=http.createServer((req,res)=>{
  res.writeHead(200,{'Content-Type':req.url==='/app.js'?'text/javascript; charset=utf-8':'text/html; charset=utf-8'});
  res.end(req.url==='/app.js'?source:'<!doctype html><body>Individual recovery</body>');
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const {dir,open,stop}=recoveryBrowser(server);
 try{
  let page=await open();
  const bytes=await page.evaluate(async()=>{
   for(const [id,frames] of [['small-song',100],['large-song',150000]]){
    await repo.put(app.makeProject({projectId:id,projectName:id}));await app.refresh();
    const b=new ArrayBuffer(44+frames*2),v=new DataView(b),tag=(at,text)=>Array.from(text).forEach((c,i)=>v.setUint8(at+i,c.charCodeAt(0)));
    tag(0,'RIFF');v.setUint32(4,b.byteLength-8,true);tag(8,'WAVE');tag(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,'data');v.setUint32(40,frames*2,true);
    for(let i=0;i<frames;i++)v.setInt16(44+i*2,i%1000-500,true);
    app.pcmOpen(id);const file=new Blob([b],{type:'audio/wav'});file.name=id+'.wav';
    const result=await app.pcmImportLongFile(file,id);if(!result.ok)throw Error(result.error);
   }
   await app.refresh();
   const id='small-song',assetId=(await repo.get(id)).longWavAssets[0].id;
   const check=async task=>{const r=await task;if(!r.ok)throw Error(r.error);return r};
   await check(app.productionSessionSave(id,'start','Material session'));
   await check(app.productionDaySave(id,'2026-12-22','Hook'));
   await check(app.materialCaptureAudio(id,{assetId,name:'Hook',startFrame:5,endFrame:65}));
   await check(app.versionSave(id,'After cut'));
   const blob=await app.createLongWavArchive();return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  const before=await snapshot(page);
  async function select(page){
   await page.evaluate(async bytes=>{
    await app.refresh();
    Object.defineProperty(navigator.storage,'estimate',{configurable:true,value:async()=>({quota:Math.floor(bytes.length/2),usage:0})});
    const preview=await app.previewLongWavArchive(new Blob([new Uint8Array(bytes)]));
    if(!preview.ok||preview.preview.capacity.status!=='insufficient')throw Error(preview.error||'expected full restore too large');
    if(!app.selectRestoreSong('small-song'))throw Error('missing selected song');
   },bytes);
  }
  await select(page);
  await page.evaluate(()=>{
   const add=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(value,...args){
    const req=add.call(this,value,...args),store=this;
    if(store.name==='projects')req.addEventListener('success',()=>{const loop=()=>{const q=store.get(value.projectId);q.onsuccess=loop};loop();window.singleHeld=true});
    return req;
   };
   void app.restorePreviewedArchive();
  });
  await page.waitForFunction(()=>window.singleHeld===true);await stop();page=await open();
  assert.deepEqual(await snapshot(page),before,'selected restore transaction must roll back completely');
  await select(page);
  await page.evaluate(()=>{
   const write=repo.restoreLongArchive;repo.restoreLongArchive=async(...args)=>{
    await write(...args);window.singleCommitted=args[0][0].projectId;await new Promise(()=>{});
   };
   void app.restorePreviewedArchive();
  });
  await page.waitForFunction(()=>Boolean(window.singleCommitted));
  const id=await page.evaluate(()=>window.singleCommitted);
  await stop();page=await open();
  const after=await snapshot(page);
  assert.equal(after.projects.length,before.projects.length+1);
  assert.equal(after.longWavBinaries.length,before.longWavBinaries.length+2);
  assert.deepEqual(after.settings,before.settings);
  for(const p of before.projects)assert.deepEqual(after.projects.find(x=>x.projectId===p.projectId),p);
  const restored=after.projects.find(p=>p.projectId===id),original=before.projects.find(p=>p.projectId==='small-song');
  assert.equal(restored.productionHistory.at(-1).sourceProjectId,original.projectId);
  assert.equal(restored.longWavAssets[0].frames,100);
  assert.deepEqual(restored.longWavAssets[0].hashes,original.longWavAssets[0].hashes);
  for(const k of ['sessions','edits','days'])assert.deepEqual(restored.songVersions[k],original.songVersions[k]);
  assert.equal(restored.songVersions.days[0].sessionId,restored.songVersions.sessions[0].id);
  assert.equal(restored.songVersions.edits.at(-1).sessionId,restored.songVersions.sessions[0].id);
  const [source,cut]=restored.longWavAssets;
  assert.equal(cut.frames,60);
  for(const song of [restored,restored.songVersions.checkpoints.at(-1).snapshot]){
   const event=song.productionHistory.find(e=>e.type==='audio-material-capture');
   assert.equal(event.assetId,cut.id);
   assert.equal(event.sourceAssetId,source.id);
   assert.equal(event.originalSourceAssetId,original.longWavAssets[0].id);
  }
  const samples=await page.evaluate(async id=>{
   const p=await repo.get(id),result=[];
   for(const a of p.longWavAssets){
    const blob=await app.pcmLoadLongWav(id,a.id);
    result.push(Array.from(new Int16Array(await blob.slice(44).arrayBuffer())));
   }
   return result;
  },id);
  assert.deepEqual(samples[1],samples[0].slice(5,65));
  await select(page);
  const retry=await page.evaluate(()=>app.restorePreviewedArchive());
  assert.equal(retry.error,'archive-already-restored');
  assert.deepEqual(await snapshot(page),after,'retry must not add another song or binary');
 }finally{await stop();fs.rmSync(dir,{recursive:true,force:true});await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})}
});

test('finished copy and acknowledgement survive both SIGKILL boundaries without extra copies',{timeout:90000},async()=>{
 const server=await standaloneRecoveryServer(),{dir,open,stop}=recoveryBrowser(server,{standalone:true});
 const id='finished-restart';
 try{
  let page=await open();
  const checkpoint=await page.evaluate(async id=>{
   await repo.put(app.makeProject({projectId:id,projectName:'Finished'}));await app.refresh();
   const check=async task=>{const r=await task;if(!r.ok)throw Error(r.error);return r};
   await check(app.productionSessionSave(id,'start','Session'));
   await check(app.productionDaySave(id,'2026-12-22','Daily'));
   app.pcmOpen(id);
   const wav=new File([app.vocalWav([Float32Array.from({length:800},(_,i)=>(i%19-9)/100)],8000).blob],'finished-fixture.wav',{type:'audio/wav'});
   await check(app.pcmImportLongFile(wav,id));
   const song=await check(app.versionSave(id,'Final',{kind:'finished'}));
   await check(app.productionDaySave(id,'2026-12-26','After final'));
   return song.project.songVersions.checkpoints[0].id;
  },id);
  const before=await snapshot(page);
  for(const phase of ['before','after']){
   await page.evaluate(async({id,checkpoint,phase})=>{
    await app.refresh();
    if(phase==='before'){
     const add=IDBObjectStore.prototype.add;
     IDBObjectStore.prototype.add=function(row,...args){
      const request=add.call(this,row,...args);
      if(this.name==='projects'&&row.songVersions?.fork?.checkpointId===checkpoint){
       request.addEventListener('success',()=>{
        const hold=()=>{this.get(row.projectId).onsuccess=hold};
        hold();window.held=true;
       });
      }
      return request;
     };
    }else{
     const write=repo.compareAndFork;
     repo.compareAndFork=async(...args)=>{
      await write(...args);window.held=true;await new Promise(()=>{});
     };
    }
    void app.finishedOpen(id,checkpoint).then(r=>window.unexpected=r.error||'missed boundary');
   },{id,checkpoint,phase});
   await page.waitForFunction(()=>window.held||window.unexpected);
   assert.equal(await page.evaluate(()=>window.held||window.unexpected),true);
   await stop();page=await open();
   if(phase==='before')assert.deepEqual(await snapshot(page),before);
  }
  const committed=await snapshot(page);
  assert.equal(committed.projects.length,2);
  const copy=committed.projects.find(p=>p.projectId!==id);
  const marker=committed.settings.find(row=>row.kind==='finished-fork');
  assert.equal(marker.copyId,copy.projectId);
  assert.equal(marker.entryId,checkpoint);
  assert.equal(copy.songVersions.days[0].sessionId,copy.songVersions.sessions[0].id);
  assert.ok(copy.songVersions.sessions[0].endedAt);
  assert.deepEqual(committed.projects.find(p=>p.projectId===id),before.projects[0]);
  assert.deepEqual(copy.specialSaveReceipts.slice(0,-1),before.projects[0].specialSaveReceipts);
  assert.equal(copy.specialSaveReceipts.at(-1).action,'finished-fork');
  assert.equal(copy.specialSaveReceipts.at(-1).entryId,checkpoint);
  assert.deepEqual(copy.songVersions.days,before.projects[0].songVersions.days);
  const retry=await page.evaluate(async({id,checkpoint})=>{
   await app.refresh();return app.finishedOpen(id,checkpoint);
  },{id,checkpoint});
  assert.ok(retry.alreadySaved,retry.error);
  assert.equal(retry.project.projectId,copy.projectId);
  const after=await snapshot(page);
  assert.deepEqual(after.projects,committed.projects);
  assert.deepEqual(after.settings,before.settings);
  // After acknowledging, another intentional open must create a new copy;
  // the first copy's history and audio must remain intact.
  const again=await page.evaluate(async({id,checkpoint})=>{
   await app.refresh();return app.finishedOpen(id,checkpoint);
  },{id,checkpoint});
  assert.equal(again.ok,true,again.error);
  assert.notEqual(again.project.projectId,copy.projectId);
  const beforeArchive=await snapshot(page);
  assert.equal(beforeArchive.projects.length,3);
  assert.deepEqual(beforeArchive.projects.find(p=>p.projectId===copy.projectId),copy);
  assert.deepEqual(beforeArchive.projects.find(p=>p.projectId===id),before.projects[0]);
  const archive=await page.evaluate(async({id,copyId})=>{
   await app.refresh();
   const source=await repo.get(id),copy=await repo.get(copyId);
   const receipt=copy.specialSaveReceipts.at(-1).id;
   const restored=await app.restoreLongWavArchive(await app.createLongWavArchive(),{settings:false});
   if(!restored.ok)throw Error(restored.error);
   const recovered=restored.projects.find(p=>p.specialSaveReceipts?.at(-1)?.id===receipt);
   if(!recovered)throw Error('finished copy receipt missing after Archive restore');
   const hash=async p=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await (await app.pcmLoadLongWav(p.projectId,p.longWavAssets[0].id)).arrayBuffer())));
   return {source:await hash(source),copy:await hash(copy),restored:await hash(recovered),receipts:recovered.specialSaveReceipts,days:recovered.songVersions.days,sessions:recovered.songVersions.sessions,different:recovered.projectId!==copyId,restoreReceipt:recovered.productionHistory.at(-1)};
  },{id,copyId:copy.projectId});
  assert.deepEqual(archive.source,archive.copy);
  assert.deepEqual(archive.copy,archive.restored);
  assert.deepEqual(archive.receipts,copy.specialSaveReceipts);
  assert.deepEqual(archive.days,copy.songVersions.days);
  assert.deepEqual(archive.sessions,copy.songVersions.sessions);
  assert.ok(archive.different);
  assert.equal(archive.restoreReceipt.type,'archive-restore');
  assert.equal(archive.restoreReceipt.sourceProjectId,copy.projectId);
 }finally{
  await stop();fs.rmSync(dir,{recursive:true,force:true});
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});
 }
});
