const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const{chromium}=require('playwright');
const root=path.join(__dirname,'..');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpeg':'image/jpeg','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost'),name=url.pathname==='/'?'music-studio.html':url.pathname.slice(1),file=path.resolve(root,name);
  if(!file.startsWith(root)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);return res.end('not found')}
  res.writeHead(200,{'content-type':mime[path.extname(file)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(file).pipe(res);
});
async function exactAdoptionCases(browser,base,width){
  const reports=[];
  for(const crossing of [false,true]){
    const page=await browser.newPage({viewport:{width,height:1000}}),messages=[],external=[];
    page.on('console',m=>{if(['error','warning'].includes(m.type()))messages.push(m.text())});page.on('pageerror',e=>messages.push(e.message));
    await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/')||url.startsWith('data:'))return route.continue();external.push(url);return route.abort()});
    await page.goto(`${base}/music-studio.html#music-studio`,{waitUntil:'networkidle'});await page.waitForFunction(()=>MusicStudio?.state.loaded===true);
    await page.evaluate(async crossing=>{
      const app=MusicStudio,core=MusicStudioEditor,p=app.makeProject({projectId:'boundary',projectName:'Synthetic exact adoption',midiData:{ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},timeSignatureMap:[{tick:1000,numerator:3,denominator:8}],tempoMap:[{tick:777,bpm:60}],editor:{measureCount:4,editRange:{startMeasure:1,endMeasure:2},lockedMeasures:crossing?[]:[1]},tracks:[{id:'melody',part:'melody',notes:crossing?[{id:'crossing',pitch:62,startTick:900,durationTicks:400,velocity:90}]:[]},{id:'bass',part:'bass',notes:[]},{id:'drums',part:'drums',notes:[]}]}});
      if(!crossing){const s=core.createCoordinatedSession(p);MusicStudioMeasureLocks.unlockRange(s,core,{trackId:'melody',startTick:0,endTick:1000});MusicStudioMeasureLocks.addRangeLock(s,core,{trackId:'melody',startTick:1000,endTick:1720});p.midiData=structuredClone(s.midiData)}
      const repo=app.memoryRepository();await repo.put(p);let writes=0;const put=repo.put;repo.put=async p=>{writes++;return put(p)};window.__boundaryRepo=repo;window.__boundaryWrites=()=>writes;app.setRepository(repo);app.state.projects=[p];location.hash='music-studio/ai-editor/boundary';
    },crossing);
    await page.waitForSelector('.music-ai-panel');await page.waitForTimeout(400);assert.equal(await page.evaluate(()=>__boundaryWrites()),0);
    await page.getByRole('button',{name:'A/B/C候補'}).click();await page.selectOption('#aiCandidateKind','melody');await page.getByRole('button',{name:'A/B/Cを生成',exact:true}).click();await page.waitForSelector('.music-ai-candidates article');await page.fill('#aiFromA','1');await page.fill('#aiToA','1');const card=page.locator('.music-ai-candidates article').first();
    const before=await page.evaluate(()=>structuredClone(MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes));await card.getByRole('button',{name:'MIDI Preview'}).click();assert.equal(await page.inputValue('#aiToA'),'1');assert.deepEqual(await page.evaluate(()=>structuredClone(MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes)),before);
    const undoBefore=await page.evaluate(()=>MusicStudio.state.midiEditor.undo.length);await card.getByRole('button',{name:'PreviewをApply'}).click();
    if(crossing){assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('boundary').message.includes('candidate-selection-boundary')),true);assert.deepEqual(await page.evaluate(()=>structuredClone(MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes)),before);assert.equal(await page.evaluate(()=>MusicStudio.state.midiEditor.undo.length),undoBefore);assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('boundary').state.workspace.candidateSets.at(-1).adopted.length),0);await page.fill('#aiToA','0');await card.getByRole('button',{name:'PreviewをApply'}).click();assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('boundary').message.includes('invalid-candidate-selection')),true);assert.deepEqual(await page.evaluate(()=>structuredClone(MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes)),before)}
    else{
      await page.getByRole('button',{name:'承認して実行',exact:true}).click();const notes=await page.evaluate(()=>structuredClone(MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes));assert.ok(notes.length);assert.equal(Math.max(...notes.map(n=>n.startTick+n.durationTicks)),1000);
      assert.equal((await page.evaluate(()=>MusicStudio.saveMidiEditor({silent:true}))).ok,true);
      const saved=await page.evaluate(async()=>{const p=await __boundaryRepo.get('boundary'),s=MusicStudioEditor.createCoordinatedSession(p);return{notes:MusicStudioEditor.currentTrack(s).notes,locks:p.midiData.editor.measureLocks,meter:p.midiData.timeSignatureMap,tempo:p.midiData.tempoMap}});assert.deepEqual(saved.notes,notes);assert.equal(saved.locks.tracks.find(t=>t.trackId==='melody').releaseRanges[0].endTick,1000);assert.equal(saved.meter[0].tick,1000);assert.equal(saved.tempo.find(t=>t.tick===777).tick,777);
      await page.evaluate(()=>MusicStudioEditor.undo(MusicStudio.state.midiEditor));assert.equal(await page.evaluate(()=>MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes.length),0);await page.evaluate(()=>MusicStudioEditor.redo(MusicStudio.state.midiEditor));assert.deepEqual(await page.evaluate(()=>structuredClone(MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes)),notes);
    }
    assert.deepEqual(messages,[]);assert.deepEqual(external,[]);await page.screenshot({path:`music-ai-boundary-${width}-${crossing?'reject':'apply'}.png`,fullPage:true});reports.push({crossing,result:crossing?'rejected-atomically':'exact-1000-save-undo-redo',messages,external});await page.close();
  }
  return reports;
}
async function familyApplyCase(browser,base,width){
  const page=await browser.newPage({viewport:{width,height:1000}}),messages=[],external=[];
  page.on('console',message=>{if(['error','warning'].includes(message.type()))messages.push({type:message.type(),text:message.text()})});
  page.on('pageerror',error=>messages.push({type:'pageerror',text:error.message}));
  await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/')||url.startsWith('data:'))return route.continue();external.push(url);return route.abort()});
  await page.goto(`${base}/music-studio.html#music-studio`,{waitUntil:'networkidle'});await page.waitForFunction(()=>MusicStudio?.state.loaded===true);
  await page.evaluate(async()=>{
    const app=MusicStudio,p=app.makeProject({projectId:'family-atomic',projectName:'Family Atomic Fixture',midiData:{version:1,ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},totalTick:3840,editor:{measureCount:2,editRange:{startMeasure:1,endMeasure:2}},tracks:[{id:'melody',part:'melody',name:'Melody',notes:[]},{id:'drums',part:'drums',notes:[]},{id:'bass',part:'bass',notes:[]}]}}),repo=app.memoryRepository();
    await repo.put(p);window.__familyRepo=repo;app.setRepository(repo);app.state.projects=[p];location.hash='music-studio/ai-editor/family-atomic';
  });
  await page.waitForSelector('.music-ai-panel');
  await page.getByRole('button',{name:'A/B/C候補'}).click();
  await page.getByRole('button',{name:'Family A/B/Cを生成'}).click();
  await page.waitForFunction(()=>MusicStudioAIAssistantPanel._states.get('family-atomic')?.state.workspace.candidateSets.length>=6);
  const source=await page.evaluate(()=>JSON.stringify(MusicStudio.state.midiEditor.midiData));
  await page.getByRole('button',{name:'Family B Preview'}).click();
  await page.waitForFunction(()=>MusicStudioAIAssistantPanel._states.get('family-atomic')?.familyPreview?.variant==='B');
  assert.equal(await page.evaluate(before=>JSON.stringify(MusicStudio.state.midiEditor.midiData)===before,source),true);
  await page.getByRole('button',{name:'Apply Planを作成'}).click();
  await page.waitForFunction(()=>MusicStudioAIAssistantPanel._states.get('family-atomic')?.familyApplyPlan?.variant==='B');
  assert.equal(await page.evaluate(before=>JSON.stringify(MusicStudio.state.midiEditor.midiData)===before,source),true);
  await page.getByRole('button',{name:'Preflight',exact:true}).click();
  await page.waitForFunction(()=>MusicStudioAIAssistantPanel._states.get('family-atomic')?.familyApplyPreflight?.ok===true);
  assert.equal(await page.evaluate(before=>JSON.stringify(MusicStudio.state.midiEditor.midiData)===before,source),true);
  const undoBefore=await page.evaluate(()=>MusicStudio.state.midiEditor.undo.length);
  await page.getByRole('button',{name:'承認内容を確認'}).click();await page.getByRole('button',{name:'承認して実行',exact:true}).click();
  await page.waitForFunction(()=>MusicStudioEditor.getTrackById(MusicStudio.state.midiEditor.midiData.tracks,'melody').notes.length>0&&MusicStudioEditor.getTrackById(MusicStudio.state.midiEditor.midiData.tracks,'bass').notes.length===4);
  assert.equal(await page.evaluate(before=>MusicStudio.state.midiEditor.undo.length===before+1,undoBefore),true);
  const applied=await page.evaluate(()=>structuredClone(MusicStudio.state.midiEditor.midiData));
  await page.evaluate(()=>MusicStudioEditor.undo(MusicStudio.state.midiEditor));
  assert.equal(await page.evaluate(()=>MusicStudioEditor.getTrackById(MusicStudio.state.midiEditor.midiData.tracks,'melody').notes.length),0);
  assert.equal(await page.evaluate(()=>MusicStudioEditor.getTrackById(MusicStudio.state.midiEditor.midiData.tracks,'bass').notes.length),0);
  await page.evaluate(()=>MusicStudioEditor.redo(MusicStudio.state.midiEditor));
  assert.deepEqual(await page.evaluate(()=>structuredClone(MusicStudio.state.midiEditor.midiData)),applied);
  assert.equal((await page.evaluate(()=>MusicStudio.saveMidiEditor({silent:true}))).ok,true);
  const saved=await page.evaluate(async()=>__familyRepo.get('family-atomic'));
  assert.ok(saved.midiData.tracks.find(track=>track.id==='melody').notes.length);
  assert.equal(saved.midiData.tracks.find(track=>track.id==='bass').notes.length,4);
  assert.equal(saved.aiWorkspace.candidateSets.find(set=>set.kind==='melody').candidates.find(candidate=>candidate.candidateId==='B').status,'adopted');
  assert.deepEqual(messages,[]);assert.deepEqual(external,[]);
  await page.screenshot({path:`music-ai-family-apply-${width}.png`,fullPage:true});
  await page.close();
  return{result:'plan-preflight-atomic-apply-undo-redo-save',messages,external}
}

async function projectSectionCases(browser,base,width){
  const reports=[];
  for(const item of [{name:'section',kinds:['section']},{name:'mixed',kinds:['melody','section']},{name:'overlap',kinds:['section'],blocked:'project-section-overlap'},{name:'legacy',kinds:['section'],blocked:'existing-section-range-unverified'},{name:'metadata-conflict',kinds:['section'],blocked:'project-section-metadata-only-conflict'}]){
    const page=await browser.newPage({viewport:{width,height:1000}}),messages=[],external=[];
    page.on('console',m=>{if(['warning','error'].includes(m.type()))messages.push({type:m.type(),text:m.text()})});page.on('pageerror',e=>messages.push({type:'pageerror',text:e.message}));
    await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/')||url.startsWith('data:'))return route.continue();external.push(url);return route.abort()});
    await page.goto(`${base}/music-studio.html#music-studio`,{waitUntil:'networkidle'});await page.waitForFunction(()=>MusicStudio?.state.loaded===true);
    await page.evaluate(async name=>{const app=MusicStudio,p=app.makeProject({projectId:'project-sections',projectName:'Synthetic explicit Sections',sections:name==='overlap'?[{id:'keep',label:'Keep',startTick:1500,endTick:1800}]:name==='legacy'?[{id:'keep',label:'Keep',startMeasure:5,endMeasure:5,custom:'opaque'}]:[{id:'keep',label:'Keep',startMeasure:5,endMeasure:5,startTick:3160,endTick:3880,custom:{retained:true}}],midiData:{ppq:480,timeSignature:{numerator:4,denominator:4},timeSignatureMap:[{tick:1000,numerator:3,denominator:8}],tempoMap:[{tick:777,bpm:72}],editor:{measureCount:6,editRange:{startMeasure:1,endMeasure:4}},tracks:[{id:'melody',part:'melody',notes:[]},{id:'bass',part:'bass',notes:[]},{id:'drums',part:'drums',notes:[]}]}}),repo=app.memoryRepository();await repo.put(p);let writes=0;const put=repo.put;repo.put=async p=>{writes++;return put(p)};window.__sectionRepo=repo;window.__sectionWrites=()=>writes;app.setRepository(repo);app.state.projects=[p];location.hash='music-studio/ai-editor/project-sections'},item.name);
    await page.waitForSelector('.music-ai-panel');assert.equal(await page.evaluate(()=>__sectionWrites()),0);
    await page.getByRole('button',{name:'A/B/C候補'}).click();await page.getByRole('button',{name:'Family A/B/Cを生成'}).click();await page.getByRole('button',{name:'Family B Preview'}).click();assert.equal(await page.locator('#aiFamilyProjectSections').isChecked(),false);
    const snapshot=()=>page.evaluate(()=>({midi:structuredClone(MusicStudio.state.midiEditor.midiData),workspace:structuredClone(MusicStudioAIAssistantPanel._states.get('project-sections').state.workspace),sections:MusicStudioEditor.projectSectionsSnapshot(MusicStudio.state.midiEditor,MusicStudio.state.projects.find(p=>p.projectId==='project-sections')).items,undo:MusicStudio.state.midiEditor.undo.length})),before=await snapshot();
    for(const kind of ['melody','chord','section','arrangement','lyrics-structure','continuation'])await page.locator(`input[name="musicAIFamilyComponent"][value="${kind}"]`).setChecked(item.kinds.includes(kind));
    await page.fill('#aiFamilyFrom','2');await page.locator('#aiFamilyFrom').blur();await page.fill('#aiFamilyTo','3');await page.locator('#aiFamilyTo').blur();await page.locator('#aiFamilyProjectSections').check();if(item.name==='metadata-conflict')await page.locator('#aiFamilyMetadataOnly').check();
    await page.getByRole('button',{name:'Apply Planを作成'}).click();await page.getByRole('button',{name:'Preflight',exact:true}).click();const pre=await page.evaluate(()=>structuredClone(MusicStudioAIAssistantPanel._states.get('project-sections').familyApplyPreflight));assert.deepEqual(await snapshot(),before);assert.equal(await page.evaluate(()=>__sectionWrites()),0);
    if(item.blocked){assert.equal(pre.ok,false);assert.ok(pre.errors.join('|').includes(item.blocked));assert.equal(await page.getByRole('button',{name:'承認内容を確認'}).count(),0)}
    else{
      assert.equal(pre.ok,true,JSON.stringify(pre.errors));assert.match(await page.locator('.music-ai-preview').last().textContent(),/Project Sections: append 2/);assert.match(await page.locator('.music-ai-preview').last().textContent(),/section: Project Sections/);if(item.name==='section')await page.screenshot({path:`music-ai-project-section-plan-${width}.png`,fullPage:true});
      await page.getByRole('button',{name:'Cancel Plan'}).click();assert.deepEqual(await snapshot(),before);await page.getByRole('button',{name:'Apply Planを作成'}).click();await page.getByRole('button',{name:'Preflight',exact:true}).click();await page.getByRole('button',{name:'承認内容を確認'}).click();await page.getByRole('button',{name:'承認して実行',exact:true}).click();const after=await snapshot();assert.equal(after.undo,before.undo+1);assert.deepEqual(after.sections[0],before.sections[0]);assert.deepEqual(after.sections.slice(1).map(p=>[p.startTick,p.endTick]),[[1000,1720],[1720,2440]]);if(item.name==='section')assert.deepEqual(after.midi,before.midi);else assert.notDeepEqual(after.midi,before.midi);
      assert.deepEqual((await page.evaluate(async()=>__sectionRepo.get('project-sections'))).sections,before.sections);assert.equal((await page.evaluate(()=>MusicStudio.saveMidiEditor({silent:true}))).ok,true);assert.deepEqual((await page.evaluate(async()=>__sectionRepo.get('project-sections'))).sections,after.sections);
      const waitSaved=()=>page.waitForFunction(()=>!MusicStudio.state.midiEditorSaveInFlight&&!MusicStudio.state.midiEditorSavePromise);
      await page.locator('.music-history-controls button').nth(0).click();await waitSaved();assert.deepEqual((await snapshot()).sections,before.sections);assert.deepEqual((await snapshot()).midi,before.midi);assert.equal((await page.evaluate(()=>MusicStudio.saveMidiEditor({silent:true}))).ok,true);assert.deepEqual((await page.evaluate(async()=>__sectionRepo.get('project-sections'))).sections,before.sections);
      await page.locator('.music-history-controls button').nth(1).click();await waitSaved();assert.deepEqual((await snapshot()).sections,after.sections);assert.deepEqual((await snapshot()).workspace.candidateSets,after.workspace.candidateSets);assert.equal((await page.evaluate(()=>MusicStudio.saveMidiEditor({silent:true}))).ok,true);
      await page.evaluate(()=>{MusicStudioAIAssistantPanel._states.delete('project-sections');location.hash='music-studio'});await page.waitForSelector('#studio-hero-title-music');await page.evaluate(()=>{location.hash='music-studio/ai-editor/project-sections'});await page.waitForSelector('.music-ai-panel');assert.deepEqual((await snapshot()).sections,after.sections);assert.deepEqual((await snapshot()).midi,after.midi);await page.locator('.music-ai-project-sections summary').click();assert.match(await page.locator('.music-ai-project-sections').textContent(),/tick 1000-1720/);
    }
    const rect=await page.locator('.music-ai-panel').boundingBox();assert.ok(rect.x>=-1&&rect.x+rect.width<=width+1);assert.deepEqual(messages,[]);assert.deepEqual(external,[]);await page.screenshot({path:`music-ai-project-section-${item.name}-${width}.png`,fullPage:true});reports.push({case:item.name,result:item.blocked?'blocked-with-zero-mutation':'confirm-undo-redo-save-reopen',messages,external});await page.close();
  }
  return reports;
}

async function continuationSourceCases(browser,base,width){
  const reports=[];
  for(const mode of ['normal','stale-before','stale-after','legacy-invalid']){
    const page=await browser.newPage({viewport:{width,height:1000}}),messages=[],external=[];
    page.on('console',m=>{if(['error','warning'].includes(m.type()))messages.push({type:m.type(),text:m.text()})});page.on('pageerror',e=>messages.push({type:'pageerror',text:e.message}));
    await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/')||url.startsWith('data:'))return route.continue();external.push(url);return route.abort()});
    await page.goto(`${base}/music-studio.html#music-studio`,{waitUntil:'networkidle'});await page.waitForFunction(()=>MusicStudio?.state.loaded===true);
    await page.evaluate(async()=>{const app=MusicStudio,p=app.makeProject({projectId:'continuation-source',projectName:'Synthetic Continuation source',midiData:{ppq:480,timeSignature:{numerator:4,denominator:4},timeSignatureMap:[{tick:1000,numerator:3,denominator:8}],editor:{measureCount:4,editRange:{startMeasure:1,endMeasure:4}},tracks:[{id:'melody',part:'melody',notes:[{id:'n1',pitch:60,startTick:0,durationTicks:240,velocity:80},{id:'n2',pitch:62,startTick:1000,durationTicks:240,velocity:82},{id:'n3',pitch:64,startTick:1800,durationTicks:240,velocity:84}]},{id:'bass',part:'bass',notes:[]},{id:'drums',part:'drums',notes:[]}]}}),repo=app.memoryRepository();await repo.put(p);let writes=0;const put=repo.put;repo.put=async p=>{writes++;return put(p)};window.__contRepo=repo;window.__contWrites=()=>writes;app.setRepository(repo);app.state.projects=[p];location.hash='music-studio/ai-editor/continuation-source'});
    await page.waitForSelector('.music-ai-panel');assert.equal(await page.evaluate(()=>__contWrites()),0);await page.getByRole('button',{name:'A/B/C候補'}).click();await page.selectOption('#aiCandidateKind','continuation');await page.getByRole('button',{name:'A/B/Cを生成',exact:true}).click();await page.fill('#aiFromB','2');await page.fill('#aiToB','2');
    if(mode==='stale-before')await page.evaluate(()=>MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes[0].pitch=65);
    if(mode==='legacy-invalid')await page.evaluate(()=>{delete MusicStudioAIAssistantPanel._states.get('continuation-source').state.workspace.candidateSets.at(-1).candidates[1].value.sourcePhrase});
    const snapshot=()=>page.evaluate(()=>({midi:structuredClone(MusicStudio.state.midiEditor.midiData),workspace:structuredClone(MusicStudioAIAssistantPanel._states.get('continuation-source').state.workspace),undo:MusicStudio.state.midiEditor.undo.length})),before=await snapshot();let card=page.locator('.music-ai-candidates article').nth(1);
    await card.getByRole('button',{name:'MIDI Preview',exact:true}).click();assert.deepEqual(await snapshot(),before);assert.equal(await page.evaluate(()=>__contWrites()),0);
    if(['stale-before','legacy-invalid'].includes(mode))assert.match(await page.locator('.music-ai-candidate-status').textContent(),/stale-continuation-source|invalid-continuation-source/);
    else{
      assert.match(await card.locator('.music-ai-status').textContent(),/Continuation source: melody \/ M1-4 \/ tick 0-3160 \/ 3 observed notes/);await page.screenshot({path:`music-ai-continuation-preview-${mode}-${width}.png`,fullPage:true});
      if(mode==='stale-after'){await page.evaluate(()=>MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes[0].velocity=99);const stale=await snapshot();await card.getByRole('button',{name:'PreviewをApply',exact:true}).click();assert.match(await page.locator('.music-ai-candidate-status').textContent(),/stale-continuation-source-preview/);assert.deepEqual(await snapshot(),stale);assert.equal(await page.evaluate(()=>__contWrites()),0)}
      else{await card.getByRole('button',{name:'Preview取消',exact:true}).click();assert.deepEqual(await snapshot(),before);await card.getByRole('button',{name:'MIDI Preview',exact:true}).click();await card.getByRole('button',{name:'PreviewをApply',exact:true}).click();await page.getByRole('button',{name:'承認して実行',exact:true}).click();const after=await snapshot();assert.notDeepEqual(after.midi,before.midi);assert.equal(after.undo,before.undo+1);const sourceNotes=before.midi.tracks.find(t=>t.id==='melody').notes,targetNotes=after.midi.tracks.find(t=>t.id==='melody').notes;assert.deepEqual(targetNotes.filter(n=>n.id!=='n2'),sourceNotes.filter(n=>n.id!=='n2'));await page.evaluate(()=>MusicStudioEditor.undo(MusicStudio.state.midiEditor));assert.deepEqual((await snapshot()).midi,before.midi);await page.evaluate(()=>MusicStudioEditor.redo(MusicStudio.state.midiEditor));assert.deepEqual((await snapshot()).midi,after.midi);assert.equal((await page.evaluate(()=>MusicStudio.saveMidiEditor({silent:true}))).ok,true);const saved=await page.evaluate(()=>__contRepo.get('continuation-source'));assert.deepEqual(saved.midiData,after.midi);assert.doesNotMatch(JSON.stringify(saved),/continuation-source-preview|sourcePreview|observedNoteLimit/);await page.evaluate(()=>{MusicStudioAIAssistantPanel._states.delete('continuation-source');location.hash='music-studio'});await page.waitForSelector('#studio-hero-title-music');await page.evaluate(()=>{location.hash='music-studio/ai-editor/continuation-source'});await page.waitForSelector('.music-ai-panel');const writes=await page.evaluate(()=>__contWrites());await page.getByRole('button',{name:'A/B/C候補'}).click();await page.fill('#aiFromB','2');await page.fill('#aiToB','2');card=page.locator('.music-ai-candidates article').nth(1);await card.getByRole('button',{name:'MIDI Preview',exact:true}).click();assert.match(await page.locator('.music-ai-candidate-status').textContent(),/stale-continuation-source/);assert.equal(await page.evaluate(()=>__contWrites()),writes)}
    }
    assert.deepEqual(messages,[]);assert.deepEqual(external,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:`music-ai-continuation-${mode}-${width}.png`,fullPage:true});reports.push({case:mode,messages,external});await page.close();
  }
  return reports;
}
async function arrangementEntryCases(browser,base,width){
  const reports=[];
  for(const mode of ['partial','empty','invalid-ref','outside-range']){
    const page=await browser.newPage({viewport:{width,height:1000}}),messages=[],external=[];
    page.on('console',m=>{if(['warning','error'].includes(m.type()))messages.push({type:m.type(),text:m.text()})});page.on('pageerror',e=>messages.push({type:'pageerror',text:e.message}));
    await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/')||url.startsWith('data:'))return route.continue();external.push(url);return route.abort()});
    await page.goto(`${base}/music-studio.html#music-studio`,{waitUntil:'networkidle'});await page.waitForFunction(()=>MusicStudio?.state.loaded===true);
    await page.evaluate(async()=>{const app=MusicStudio,p=app.makeProject({projectId:'arrangement-entry',projectName:'Synthetic Arrangement entry',midiData:{ppq:480,timeSignature:{numerator:4,denominator:4},timeSignatureMap:[{tick:1000,numerator:3,denominator:8}],editor:{measureCount:4,editRange:{startMeasure:1,endMeasure:4}},tracks:[{id:'melody',part:'melody',notes:[]},{id:'bass',part:'bass',notes:[]},{id:'drums',part:'drums',notes:[]}]}}),repo=app.memoryRepository();p.instruments=[{id:'keep',custom:{opaque:true}}];await repo.put(p);let writes=0;const put=repo.put;repo.put=async p=>{writes++;return put(p)};window.__arrRepo=repo;window.__arrWrites=()=>writes;app.setRepository(repo);app.state.projects=[p];location.hash='music-studio/ai-editor/arrangement-entry'});
    await page.waitForSelector('.music-ai-panel');assert.equal(await page.evaluate(()=>__arrWrites()),0);await page.getByRole('button',{name:'A/B/C候補'}).click();await page.selectOption('#aiCandidateKind','arrangement');await page.getByRole('button',{name:'A/B/Cを生成',exact:true}).click();
    if(mode==='invalid-ref')await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('arrangement-entry').state.workspace.candidateSets.at(-1).candidates[1].value.chordCandidateRef.familyId='wrong');
    const snapshot=()=>page.evaluate(()=>({midi:structuredClone(MusicStudio.state.midiEditor.midiData),workspace:structuredClone(MusicStudioAIAssistantPanel._states.get('arrangement-entry').state.workspace),undo:MusicStudio.state.midiEditor.undo.length})),before=await snapshot();
    await page.fill('#aiFromB',mode==='empty'?'3':'2');await page.fill('#aiToB',mode==='outside-range'?'5':'3');let card=page.locator('.music-ai-candidates article').nth(1);await card.getByRole('button',{name:new RegExp('^Preview(?:（.*）)?$'),exact:true}).click();assert.deepEqual(await snapshot(),before);assert.equal(await page.evaluate(()=>__arrWrites()),0);
    if(mode==='partial'||mode==='empty'){
      const status=await card.locator('.music-ai-status').textContent();assert.match(status,mode==='empty'?/Arrangement entry anchors: 0 \/ M3-3/:/Arrangement entry anchors: 1 \/ M2-3 \/ tick 1000-2440/);assert.match(status,/instrument rendering unallocated/);if(mode==='partial')assert.match(status,/Arrangement entry: M2 \/ tick 1000-1720/);else assert.doesNotMatch(status,/Arrangement entry: M/);
      await page.screenshot({path:`music-ai-arrangement-preview-${mode}-${width}.png`,fullPage:true});await card.getByRole('button',{name:'採用記録',exact:true}).click();await page.getByRole('button',{name:'承認して実行',exact:true}).click();assert.equal((await page.evaluate(()=>MusicStudio.saveMidiEditor({silent:true}))).ok,true);const saved=await page.evaluate(()=>__arrRepo.get('arrangement-entry'));assert.deepEqual(saved.midiData,before.midi);assert.deepEqual(saved.instruments,[{id:'keep',custom:{opaque:true}}]);assert.deepEqual(saved.aiWorkspace.candidateSets.at(-1).candidates.map(c=>c.value),before.workspace.candidateSets.at(-1).candidates.map(c=>c.value));assert.doesNotMatch(JSON.stringify(saved),/arrangement-entry-timeline-preview|entryAnchors|alignmentPolicy/);
      await page.evaluate(()=>{MusicStudioAIAssistantPanel._states.delete('arrangement-entry');location.hash='music-studio'});await page.waitForSelector('#studio-hero-title-music');await page.evaluate(()=>{location.hash='music-studio/ai-editor/arrangement-entry'});await page.waitForSelector('.music-ai-panel');const writes=await page.evaluate(()=>__arrWrites());await page.getByRole('button',{name:'A/B/C候補'}).click();await page.fill('#aiFromB',mode==='empty'?'3':'2');await page.fill('#aiToB','3');card=page.locator('.music-ai-candidates article').nth(1);await card.getByRole('button',{name:new RegExp('^Preview(?:（.*）)?$'),exact:true}).click();assert.match(await card.locator('.music-ai-status').textContent(),/Arrangement entry anchors:/);assert.equal(await page.evaluate(()=>__arrWrites()),writes);
    }else{const error=mode==='outside-range'?/invalid-arrangement-selection/:/arrangement-reference-mismatch/;assert.match(await page.locator('.music-ai-candidate-status').textContent(),error);await card.getByRole('button',{name:'採用記録',exact:true}).click();assert.match(await page.locator('.music-ai-candidate-status').textContent(),error);assert.deepEqual(await snapshot(),before);assert.equal(await page.evaluate(()=>__arrWrites()),0)}
    assert.deepEqual(messages,[]);assert.deepEqual(external,[]);const rect=await page.locator('.music-ai-panel').boundingBox();assert.ok(rect.x>=-1&&rect.x+rect.width<=width+1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:`music-ai-arrangement-${mode}-${width}.png`,fullPage:true});reports.push({case:mode,messages,external});await page.close();
  }
  return reports;
}

async function lyricsAnchorCases(browser,base,width){
  const reports=[];
  for(const mode of ['partial','outside-range','malformed-line']){
    const page=await browser.newPage({viewport:{width,height:1000}}),messages=[],external=[];
    page.on('console',m=>{if(['warning','error'].includes(m.type()))messages.push({type:m.type(),text:m.text()})});page.on('pageerror',e=>messages.push({type:'pageerror',text:e.message}));
    await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/')||url.startsWith('data:'))return route.continue();external.push(url);return route.abort()});
    await page.goto(`${base}/music-studio.html#music-studio`,{waitUntil:'networkidle'});await page.waitForFunction(()=>MusicStudio?.state.loaded===true);
    await page.evaluate(async()=>{const app=MusicStudio,p=app.makeProject({projectId:'lyrics-anchors',projectName:'Synthetic Lyrics anchors',midiData:{ppq:480,timeSignature:{numerator:4,denominator:4},timeSignatureMap:[{tick:1000,numerator:3,denominator:8}],editor:{measureCount:4,editRange:{startMeasure:1,endMeasure:4}},tracks:[{id:'melody',part:'melody',notes:[]},{id:'bass',part:'bass',notes:[]},{id:'drums',part:'drums',notes:[]}]}});p.lyrics={versions:[{id:'keep',text:'Existing synthetic text'}],activeVersionId:'keep'};p.syllableAssignments=[{id:'keep',noteId:'synthetic-note',text:'keep'}];const repo=app.memoryRepository();await repo.put(p);let writes=0;const put=repo.put;repo.put=async p=>{writes++;return put(p)};window.__lyricsRepo=repo;window.__lyricsWrites=()=>writes;app.setRepository(repo);app.state.projects=[p];location.hash='music-studio/ai-editor/lyrics-anchors'});
    await page.waitForSelector('.music-ai-panel');assert.equal(await page.evaluate(()=>__lyricsWrites()),0);await page.getByRole('button',{name:'A/B/C候補'}).click();await page.selectOption('#aiCandidateKind','lyrics-structure');await page.getByRole('button',{name:'A/B/Cを生成',exact:true}).click();
    if(mode==='malformed-line')await page.evaluate(()=>{MusicStudioAIAssistantPanel._states.get('lyrics-anchors').state.workspace.candidateSets.at(-1).candidates[1].value.lines[3].stress=[]});
    const snapshot=()=>page.evaluate(()=>({midi:structuredClone(MusicStudio.state.midiEditor.midiData),workspace:structuredClone(MusicStudioAIAssistantPanel._states.get('lyrics-anchors').state.workspace),undo:MusicStudio.state.midiEditor.undo.length})),before=await snapshot();
    await page.fill('#aiFromB','2');await page.fill('#aiToB',mode==='outside-range'?'5':'3');let card=page.locator('.music-ai-candidates article').nth(1);await card.getByRole('button',{name:new RegExp('^Preview(?:（.*）)?$'),exact:true}).click();assert.equal(await page.inputValue('#aiCandidateKind'),'lyrics-structure');assert.deepEqual(await snapshot(),before);assert.equal(await page.evaluate(()=>__lyricsWrites()),0);
    if(mode==='partial'){
      assert.match(await card.locator('.music-ai-status').textContent(),/Lyrics anchors: 2 \/ M2-3 \/ tick 1000-2440/);assert.match(await card.locator('.music-ai-status').textContent(),/Lyrics line 2: anchor M2 \/ tick 1000-1720/);assert.match(await card.locator('.music-ai-status').textContent(),/Lyrics line 3: anchor M3 \/ tick 1720-2440/);assert.doesNotMatch(await card.locator('.music-ai-status').textContent(),/Lyrics line [14]:/);await page.screenshot({path:`music-ai-lyrics-anchor-preview-${width}.png`,fullPage:true});
      await card.getByRole('button',{name:'採用記録',exact:true}).click();await page.getByRole('button',{name:'承認して実行',exact:true}).click();assert.equal((await page.evaluate(()=>MusicStudio.saveMidiEditor({silent:true}))).ok,true);const saved=await page.evaluate(()=>__lyricsRepo.get('lyrics-anchors'));assert.deepEqual(saved.midiData,before.midi);assert.deepEqual(saved.aiWorkspace.candidateSets.at(-1).adopted[0].selection.measures,[2,3]);assert.deepEqual(saved.aiWorkspace.candidateSets.at(-1).candidates.map(c=>c.value),before.workspace.candidateSets.at(-1).candidates.map(c=>c.value));assert.equal(saved.lyrics.versions[0].text,'Existing synthetic text');assert.equal(saved.syllableAssignments[0].text,'keep');assert.doesNotMatch(JSON.stringify(saved),/lyrics-anchor-timeline-preview|alignmentPolicy/);
      await page.evaluate(()=>{MusicStudioAIAssistantPanel._states.delete('lyrics-anchors');location.hash='music-studio'});await page.waitForSelector('#studio-hero-title-music');await page.evaluate(()=>{location.hash='music-studio/ai-editor/lyrics-anchors'});await page.waitForSelector('.music-ai-panel');const writes=await page.evaluate(()=>__lyricsWrites());await page.getByRole('button',{name:'A/B/C候補'}).click();await page.fill('#aiFromB','2');await page.fill('#aiToB','3');card=page.locator('.music-ai-candidates article').nth(1);await card.getByRole('button',{name:new RegExp('^Preview(?:（.*）)?$'),exact:true}).click();assert.match(await card.locator('.music-ai-status').textContent(),/tick 1000-1720/);assert.equal(await page.inputValue('#aiCandidateKind'),'lyrics-structure');assert.equal(await page.evaluate(()=>__lyricsWrites()),writes);
    }else{
      const error=mode==='outside-range'?/invalid-lyrics-selection/:/invalid-lyrics-stress/;assert.match(await page.locator('.music-ai-candidate-status').textContent(),error);assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('lyrics-anchors').candidatePreview),null);await card.getByRole('button',{name:'採用記録',exact:true}).click();assert.match(await page.locator('.music-ai-candidate-status').textContent(),error);assert.deepEqual(await snapshot(),before);assert.equal(await page.evaluate(()=>__lyricsWrites()),0);
    }
    assert.deepEqual(messages,[]);assert.deepEqual(external,[]);const rect=await page.locator('.music-ai-panel').boundingBox();assert.ok(rect.x>=-1&&rect.x+rect.width<=width+1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:`music-ai-lyrics-anchor-${mode}-${width}.png`,fullPage:true});reports.push({case:mode,result:mode==='partial'?'exact-preview-adopt-save-reopen':'preview-adoption-blocked-zero-mutation',messages,external});await page.close();
  }
  return reports;
}

async function partialFamilyCases(browser,base,width){
  const reports=[];
  const cases=[{name:'melody',kinds:['melody']},{name:'bass',kinds:['chord']},{name:'section',kinds:['section']},{name:'section-plan-blocked',kinds:['section'],invalidSection:true,blocked:true},{name:'metadata-melody',kinds:['melody'],metadataOnly:true},{name:'lyrics-metadata',kinds:['melody','lyrics-structure'],metadataOnly:true},{name:'arrangement-metadata',kinds:['section','chord','arrangement'],metadataOnly:true},{name:'section-range-blocked',kinds:['section'],invalidRange:true,blocked:true},{name:'metadata-range-blocked',kinds:['melody','chord','section','arrangement','lyrics-structure'],metadataOnly:true,invalidRange:true,blocked:true},{name:'melody-bass',kinds:['melody','chord']},{name:'metadata',kinds:['melody','chord','section','arrangement','lyrics-structure'],metadataOnly:true},{name:'arrangement-blocked',kinds:['arrangement'],blocked:true},{name:'lyrics-blocked',kinds:['lyrics-structure'],blocked:true}];
  for(const item of cases){
    const page=await browser.newPage({viewport:{width,height:1000}}),messages=[],external=[];
    page.on('console',m=>{if(['warning','error'].includes(m.type()))messages.push({type:m.type(),text:m.text()})});page.on('pageerror',e=>messages.push({type:'pageerror',text:e.message}));
    await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/')||url.startsWith('data:'))return route.continue();external.push(url);return route.abort()});
    await page.goto(`${base}/music-studio.html#music-studio`,{waitUntil:'networkidle'});await page.waitForFunction(()=>MusicStudio?.state.loaded===true);
    await page.evaluate(async()=>{const app=MusicStudio,p=app.makeProject({projectId:'partial-browser',projectName:'Synthetic partial Family',midiData:{ppq:480,timeSignature:{numerator:4,denominator:4},timeSignatureMap:[{tick:1000,numerator:3,denominator:8}],tempoMap:[{tick:777,bpm:72}],editor:{measureCount:4,editRange:{startMeasure:1,endMeasure:2}},tracks:[{id:'melody',part:'melody',notes:[]},{id:'bass',part:'bass',notes:[]},{id:'drums',part:'drums',notes:[]}]}}),repo=app.memoryRepository();await repo.put(p);let writes=0;const put=repo.put;repo.put=async p=>{writes++;return put(p)};window.__partialRepo=repo;window.__partialWrites=()=>writes;app.setRepository(repo);app.state.projects=[p];location.hash='music-studio/ai-editor/partial-browser'});
    await page.waitForSelector('.music-ai-panel');await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>__partialWrites()),0);
    await page.getByRole('button',{name:'A/B/C候補'}).click();await page.getByRole('button',{name:'Family A/B/Cを生成'}).click();await page.getByRole('button',{name:'Family B Preview'}).click();
    if(item.invalidSection)await page.evaluate(()=>{MusicStudioAIAssistantPanel._states.get('partial-browser').state.workspace.candidateSets.find(set=>set.kind==='section').candidates.find(c=>c.candidateId==='B').value.plan[0].bars=99});
    const before=await page.evaluate(()=>({midi:structuredClone(MusicStudio.state.midiEditor.midiData),workspace:structuredClone(MusicStudioAIAssistantPanel._states.get('partial-browser').state.workspace),undo:MusicStudio.state.midiEditor.undo.length}));
    for(const kind of ['melody','chord','section','arrangement','lyrics-structure','continuation'])await page.locator(`input[name="musicAIFamilyComponent"][value="${kind}"]`).setChecked(item.kinds.includes(kind));
    if(item.metadataOnly)await page.locator('#aiFamilyMetadataOnly').check();
    await page.fill('#aiFamilyFrom','1');await page.locator('#aiFamilyFrom').blur();await page.fill('#aiFamilyTo',item.invalidRange?'3':'1');await page.locator('#aiFamilyTo').blur();
    await page.getByRole('button',{name:'Apply Planを作成'}).click();await page.getByRole('button',{name:'Preflight',exact:true}).click();
    const pre=await page.evaluate(()=>structuredClone(MusicStudioAIAssistantPanel._states.get('partial-browser').familyApplyPreflight));
    const snapshot=()=>page.evaluate(()=>({midi:structuredClone(MusicStudio.state.midiEditor.midiData),workspace:structuredClone(MusicStudioAIAssistantPanel._states.get('partial-browser').state.workspace),undo:MusicStudio.state.midiEditor.undo.length}));
    assert.deepEqual(await snapshot(),before);assert.equal(await page.evaluate(()=>__partialWrites()),0);
    if(item.blocked){assert.equal(pre.ok,false);assert.match(pre.errors.join('|'),item.invalidSection?/section-plan-boundary/:item.invalidRange?/selection:.*invalid-preview-selection/:/dependency-not-selected/);assert.equal(await page.getByRole('button',{name:'承認内容を確認'}).count(),0);await page.getByRole('button',{name:'Cancel Plan'}).click();assert.deepEqual(await snapshot(),before)}
    else{
      assert.equal(pre.ok,true,JSON.stringify(pre.errors));const plan=await page.evaluate(()=>structuredClone(MusicStudioAIAssistantPanel._states.get('partial-browser').familyApplyPlan));for(const component of plan.components){assert.equal(component.range.startTick,0);assert.equal(component.range.endTick,1000);assert.equal(component.range.endMeasure,1)}if(item.kinds.includes('section')){assert.match(await page.locator('.music-ai-preview').last().textContent(),/Section A: M1-1 \/ tick 0-1000/);assert.deepEqual(plan.components.find(c=>c.kind==='section').bundle.companion.timeline.segments.map(p=>[p.startTick,p.endTick]),[[0,1000]])}if(item.name==='lyrics-metadata'){const timeline=plan.components.find(c=>c.kind==='lyrics-structure').bundle.companion.timeline;assert.deepEqual(timeline.slots.map(x=>x.line),[1,2]);assert.match(await page.locator('.music-ai-preview').last().textContent(),/Lyrics line 2: anchor M1 \/ tick 0-1000/)}if(item.metadataOnly||item.name==='section')assert.match(await page.locator('.music-ai-preview').last().textContent(),/metadata only.*M1-1.*tick 0-1000/);await page.getByRole('button',{name:'Cancel Plan'}).click();assert.deepEqual(await snapshot(),before);
      await page.getByRole('button',{name:'Apply Planを作成'}).click();await page.getByRole('button',{name:'Preflight',exact:true}).click();await page.getByRole('button',{name:'承認内容を確認'}).click();await page.getByRole('button',{name:'承認して実行',exact:true}).click();
      const after=await snapshot();assert.equal(after.undo,before.undo+1);assert.equal(await page.evaluate(()=>MusicStudio.state.midiEditor.redo.length),0);
      for(const kind of item.kinds){const selection=after.workspace.candidateSets.find(set=>set.kind===kind).adopted[0].selection;assert.deepEqual(selection.measures,[1,1]);assert.deepEqual(selection.ticks,[0,1000])}if(item.metadataOnly||item.name==='section')assert.deepEqual(after.midi,before.midi);
      else for(const id of item.kinds.includes('chord')?(item.kinds.includes('melody')?['melody','bass']:['bass']):['melody']){const notes=after.midi.tracks.find(t=>t.id===id).notes;assert.ok(notes.length);assert.ok(notes.every(n=>n.startTick+n.durationTicks<=1000))}
      assert.equal(after.midi.timeSignatureMap[0].tick,1000);assert.equal(after.midi.tempoMap.find(t=>t.tick===777).tick,777);
      const waitSaved=()=>page.waitForFunction(()=>!MusicStudio.state.midiEditorSaveInFlight&&!MusicStudio.state.midiEditorSavePromise);
      await page.locator('.music-history-controls button').nth(0).click();await waitSaved();let undone=await snapshot();assert.deepEqual(undone.midi,before.midi);assert.deepEqual(undone.workspace.candidateSets,before.workspace.candidateSets);assert.deepEqual(undone.workspace.history,before.workspace.history);
      await page.locator('.music-history-controls button').nth(1).click();await waitSaved();let redone=await snapshot();assert.deepEqual(redone.midi,after.midi);assert.deepEqual(redone.workspace.candidateSets,after.workspace.candidateSets);assert.deepEqual(redone.workspace.history,after.workspace.history);
      assert.equal((await page.evaluate(()=>MusicStudio.saveMidiEditor({silent:true}))).ok,true);
      const saved=await page.evaluate(async()=>__partialRepo.get('partial-browser'));assert.deepEqual(saved.midiData,after.midi);assert.deepEqual(saved.aiWorkspace.candidateSets,after.workspace.candidateSets);
      await page.evaluate(()=>{MusicStudioAIAssistantPanel._states.delete('partial-browser');location.hash='music-studio'});await page.waitForSelector('#studio-hero-title-music');await page.evaluate(()=>{location.hash='music-studio/ai-editor/partial-browser'});await page.waitForSelector('.music-ai-panel');assert.deepEqual((await snapshot()).workspace,saved.aiWorkspace);assert.deepEqual((await snapshot()).midi,saved.midiData);
    }
    const rect=await page.locator('.music-ai-panel').boundingBox();assert.ok(rect.x>=-1&&rect.x+rect.width<=width+1);assert.deepEqual(messages,[]);assert.deepEqual(external,[]);await page.screenshot({path:`music-ai-partial-${item.name}-${width}.png`,fullPage:true});reports.push({case:item.name,result:item.blocked?'blocked-with-zero-mutation':'preview-selection-plan-preflight-cancel-confirm-undo-redo-save-reopen',messages,external});await page.close();
  }
  return reports;
}

async function lyricsExplicitChoiceCases(browser,base,width){
  const reports=[];
  for(const mode of ['normal','invalid','stale-workspace','stale-midi','legacy']){
    const page=await browser.newPage({viewport:{width,height:1000}}),messages=[],external=[];
    page.on('console',m=>{if(['error','warning'].includes(m.type()))messages.push({type:m.type(),text:m.text()})});page.on('pageerror',e=>messages.push({type:'pageerror',text:e.message}));
    await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/')||url.startsWith('data:'))return route.continue();external.push(url);return route.abort()});
    await page.goto(`${base}/music-studio.html#music-studio`,{waitUntil:'networkidle'});await page.waitForFunction(()=>MusicStudio?.state.loaded===true);
    await page.evaluate(async()=>{
      const app=MusicStudio,p=app.makeProject({projectId:'lyrics-choice',projectName:'Synthetic explicit reference',midiData:{ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},editor:{measureCount:4,editRange:{startMeasure:1,endMeasure:4}},tracks:[{id:'melody',part:'melody',notes:[]},{id:'bass',part:'bass',notes:[]},{id:'drums',part:'drums',notes:[]}]}}),repo=app.memoryRepository();await repo.put(p);let writes=0;const put=repo.put;repo.put=async p=>{writes++;return put(p)};window.__choiceRepo=repo;window.__choiceWrites=()=>writes;app.setRepository(repo);app.state.projects=[p];location.hash='music-studio/ai-editor/lyrics-choice';
    });
    await page.waitForSelector('.music-ai-panel');await page.getByRole('button',{name:'A/B/C候補'}).click();await page.getByRole('button',{name:'Family A/B/Cを生成'}).click();
    await page.evaluate(mode=>{const r=MusicStudioAIAssistantPanel._states.get('lyrics-choice'),set=r.state.workspace.candidateSets.find(x=>x.kind==='melody'),copy=structuredClone(set);copy.candidates[1].value.phraseEvents[0].degree=7;if(mode==='invalid')copy.candidates[1].value.phraseEvents.push({slot:99,phrase:1,degree:1,durationUnits:1});r.state.workspace.candidateSets.push(copy);r.state.activeCandidateSetId=r.state.workspace.candidateSets.find(x=>x.kind==='lyrics-structure').setId;r.pending=false;MusicStudio.repaintEditor()},mode);
    await page.fill('#aiFromB','1');await page.fill('#aiToB','1');const card=page.locator('.music-ai-candidates article').nth(1),before=await page.evaluate(()=>JSON.stringify({ws:MusicStudioAIAssistantPanel._states.get('lyrics-choice').state.workspace,midi:MusicStudio.state.midiEditor.midiData,undo:MusicStudio.state.midiEditor.undo}));
    if(mode==='legacy'){assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('lyrics-choice').lyricsMelodyChoices||null),null);assert.equal(await page.locator('#aiMelodyChoiceB').count(),0)}
    else{
      await card.getByRole('button',{name:'Melody参照候補を表示',exact:true}).click();assert.equal(await page.inputValue('#aiToB'),'1');assert.equal(await page.inputValue('#aiMelodyChoiceB'),'');await card.getByRole('button',{name:'選択したMelody参照を確認',exact:true}).click();assert.match(await page.locator('.music-ai-candidate-status').textContent(),/explicit-lyrics-melody-choice-required/);
      if(mode==='invalid'){assert.equal(await page.locator('#aiMelodyChoiceB option[value="6:1"]').evaluate(option=>option.disabled),true);await page.evaluate(()=>{MusicStudioAIAssistantPanel._states.get('lyrics-choice').lyricsMelodyChoices.choices.choices[1].error='';const select=document.querySelector('#aiMelodyChoiceB');select.querySelector('[value="6:1"]').disabled=false});await page.selectOption('#aiMelodyChoiceB','6:1');await card.getByRole('button',{name:'選択したMelody参照を確認',exact:true}).click();assert.match(await page.locator('.music-ai-candidate-status').textContent(),/unreferenced-lyrics-melody-event/)}
      else{
        await page.selectOption('#aiMelodyChoiceB','6:1');
        if(mode.startsWith('stale'))await page.evaluate(mode=>{if(mode==='stale-workspace')MusicStudioAIAssistantPanel._states.get('lyrics-choice').state.workspace.future=1;else MusicStudio.state.midiEditor.midiData.tracks[0].notes.push({id:'new',pitch:60,startTick:0,durationTicks:480,velocity:90})},mode);
        await card.getByRole('button',{name:'選択したMelody参照を確認',exact:true}).click();
        if(mode.startsWith('stale')){assert.match(await page.locator('.music-ai-candidate-status').textContent(),/stale-lyrics-melody-choice/);assert.doesNotMatch(await card.textContent(),/Melody reference verified/)}
        else{assert.match(await card.textContent(),/Melody reference verified/);assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('lyrics-choice').lyricsMelodyPreview.preview.lines[0].events[0].degree),7);await page.screenshot({path:`music-ai-lyrics-choice-verified-${width}.png`,fullPage:true});await page.selectOption('#aiMelodyChoiceB','3:1');assert.doesNotMatch(await card.textContent(),/Melody reference verified/);await card.getByRole('button',{name:'選択したMelody参照を確認',exact:true}).click();assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('lyrics-choice').lyricsMelodyPreview.preview.referenceChoice.setIndex),3)}
      }
      assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('lyrics-choice').pending),false);assert.equal(await page.evaluate(()=>__choiceWrites()),0);
      if(!mode.startsWith('stale'))assert.equal(await page.evaluate(()=>JSON.stringify({ws:MusicStudioAIAssistantPanel._states.get('lyrics-choice').state.workspace,midi:MusicStudio.state.midiEditor.midiData,undo:MusicStudio.state.midiEditor.undo})),before);
      await page.screenshot({path:`music-ai-lyrics-choice-${mode}-${width}.png`,fullPage:true});await card.getByRole('button',{name:'参照候補取消',exact:true}).click();assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('lyrics-choice').lyricsMelodyChoices),null);
      if(mode==='normal'){await card.getByRole('button',{name:'Melody参照候補を表示',exact:true}).click();await page.selectOption('#aiMelodyChoiceB','6:1');await card.getByRole('button',{name:'選択したMelody参照を確認',exact:true}).click();await page.evaluate(()=>{MusicStudioAIAssistantPanel._states.get('lyrics-choice').pending=true});assert.equal((await page.evaluate(()=>MusicStudio.saveMidiEditor({silent:true}))).ok,true);const saved=await page.evaluate(()=>__choiceRepo.get('lyrics-choice'));assert.doesNotMatch(JSON.stringify(saved),/referenceChoice|workspaceSignature|lyrics-melody-reference-choices|selectedChoice/);await page.evaluate(saved=>{MusicStudio.state.midiEditor=MusicStudioEditor.createCoordinatedSession(saved);MusicStudio.repaintEditor()},saved);assert.equal(await page.locator('#aiMelodyChoiceB').count(),0)}
    }
    assert.deepEqual(messages,[]);assert.deepEqual(external,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:`music-ai-lyrics-choice-final-${mode}-${width}.png`,fullPage:true});reports.push({case:mode,messages,external});await page.close();
  }
  return reports;
}

async function arrangementReferenceCases(browser,base,width,inspectTracks=false){
 const reports=[];
 for(const mode of ['normal','missing','duplicate','invalid','stale-workspace','stale-midi','legacy',...(inspectTracks?['missing-role','ambiguous-role']:[])]){
  const page=await browser.newPage({viewport:{width,height:1000}}),messages=[],external=[];
  page.on('console',m=>{if(['error','warning'].includes(m.type()))messages.push({type:m.type(),text:m.text()})});page.on('pageerror',e=>messages.push({type:'pageerror',text:e.message}));
  await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/')||url.startsWith('data:'))return route.continue();external.push(url);return route.abort()});
  await page.goto(`${base}/music-studio.html#music-studio`,{waitUntil:'networkidle'});await page.waitForFunction(()=>MusicStudio?.state.loaded===true);
  await page.evaluate(async()=>{
   const app=MusicStudio,p=app.makeProject({projectId:'arrangement-reference',projectName:'Synthetic Arrangement refs',midiData:{ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},editor:{measureCount:4,editRange:{startMeasure:1,endMeasure:4}},tracks:[{id:'melody',part:'melody',notes:[]},{id:'bass',part:'bass',notes:[]},{id:'drums',part:'drums',notes:[]}]}}),repo=app.memoryRepository();await repo.put(p);let writes=0;const put=repo.put;repo.put=async p=>{writes++;return put(p)};window.__arrRepo=repo;window.__arrWrites=()=>writes;app.setRepository(repo);app.state.projects=[p];location.hash='music-studio/ai-editor/arrangement-reference';
  });
  await page.waitForSelector('.music-ai-panel');await page.getByRole('button',{name:'A/B/C候補'}).click();await page.getByRole('button',{name:'Family A/B/Cを生成'}).click();
  await page.evaluate(mode=>{const r=MusicStudioAIAssistantPanel._states.get('arrangement-reference'),ws=r.state.workspace,chord=ws.candidateSets.find(x=>x.kind==='chord');if(mode==='missing')ws.candidateSets=ws.candidateSets.filter(x=>x!==chord);if(mode==='duplicate')ws.candidateSets.push(structuredClone(chord));if(mode==='invalid')chord.candidates[1].value.key='G';if(mode==='missing-role')MusicStudio.state.midiEditor.midiData.tracks=MusicStudio.state.midiEditor.midiData.tracks.filter(track=>track.id!=='bass');if(mode==='ambiguous-role')MusicStudio.state.midiEditor.midiData.tracks.push({id:'other',part:'melody',notes:[]});if(mode==='duplicate-track-id')MusicStudio.state.midiEditor.midiData.tracks.push({id:'melody',part:'drums',notes:[]});r.state.activeCandidateSetId=ws.candidateSets.find(x=>x.kind==='arrangement').setId;r.pending=false;MusicStudio.repaintEditor()},mode);
  await page.fill('#aiFromB','3');await page.fill('#aiToB','4');const card=page.locator('.music-ai-candidates article').nth(1),before=await page.evaluate(()=>JSON.stringify({ws:MusicStudioAIAssistantPanel._states.get('arrangement-reference').state.workspace,midi:MusicStudio.state.midiEditor.midiData,undo:MusicStudio.state.midiEditor.undo}));
  if(inspectTracks&&mode==='normal')assert.equal(await page.evaluate(()=>{const r=MusicStudioAIAssistantPanel._states.get('arrangement-reference'),session=structuredClone(MusicStudio.state.midiEditor),candidate=r.state.workspace.candidateSets.find(x=>x.kind==='arrangement').candidates[1];session.midiData.tracks.push(structuredClone(session.midiData.tracks[0]));const before=JSON.stringify({session,workspace:r.state.workspace});let error='';try{MusicStudioAIComposition.arrangementTrackPreview(candidate.value,r.state.workspace,session,MusicStudioEditor,{startMeasure:3,endMeasure:4})}catch(e){error=e.message}if(before!==JSON.stringify({session,workspace:r.state.workspace}))throw Error('duplicate-probe-mutated');return error}), 'duplicate-arrangement-track-id');
  if(mode==='legacy'){assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('arrangement-reference').arrangementReferencePreview||null),null)}
  else{
   await card.getByRole('button',{name:inspectTracks?'Role / Track対応を確認':'Section / Chord参照を確認',exact:true}).click();
   if(['missing','duplicate','invalid','missing-role','ambiguous-role','duplicate-track-id'].includes(mode)){assert.match(await page.locator('.music-ai-candidate-status').textContent(),/arrangement-(chord-reference|track-role|track-id)/,mode);assert.doesNotMatch(await card.textContent(),/Arrangement reference identities verified/)}
   else{
    assert.match(await card.textContent(),/Arrangement reference identities verified/);assert.match(await card.textContent(),/Arrangement entry anchors: 0/);if(inspectTracks)assert.match(await card.textContent(),/Existing role tracks verified/);assert.equal(await page.inputValue('#aiFromB'),'3');
    if(inspectTracks){
     assert.equal(await page.inputValue('#aiDestinationChoiceB'),'');
     await card.getByRole('button',{name:'Destination identityを確認',exact:true}).click();
     assert.match(await page.locator('.music-ai-candidate-status').textContent(),/explicit-arrangement-destination-required/);
     await card.getByRole('button',{name:'Role / Track対応を確認',exact:true}).click();
     await page.selectOption('#aiDestinationChoiceB','1');
     await card.getByRole('button',{name:'Destination identityを確認',exact:true}).click();
     assert.match(await card.textContent(),/Explicit destination identity verified: melody \/ Track ID melody/);
     assert.equal(await page.evaluate(()=>__arrWrites()),0);
     await page.screenshot({path:`music-ai-destination-${mode}-${width}.png`,fullPage:true});
     await page.selectOption('#aiDestinationChoiceB','2');assert.doesNotMatch(await card.textContent(),/Explicit destination identity verified/);
     await card.getByRole('button',{name:'Destination identityを確認',exact:true}).click();assert.match(await card.textContent(),/Explicit destination identity verified: bass/);
     if(mode==='normal'){
      await page.fill('#aiFromB','2');assert.doesNotMatch(await card.textContent(),/Explicit destination identity verified/);
      await card.getByRole('button',{name:'Destination identityを確認',exact:true}).click();assert.match(await page.locator('.music-ai-candidate-status').textContent(),/stale-arrangement-destination/);
      await page.fill('#aiFromB','3');await card.getByRole('button',{name:'Role / Track対応を確認',exact:true}).click();
      await page.selectOption('#aiDestinationChoiceB','2');await card.getByRole('button',{name:'Destination identityを確認',exact:true}).click();
     }
    }
    if(mode.startsWith('stale')){await page.evaluate(mode=>{if(mode==='stale-workspace')MusicStudioAIAssistantPanel._states.get('arrangement-reference').state.workspace.future=1;else MusicStudio.state.midiEditor.midiData.tracks[0].notes.push({id:'new',pitch:60,startTick:0,durationTicks:480,velocity:90});MusicStudio.repaintEditor()},mode);assert.doesNotMatch(await card.textContent(),/Arrangement reference identities verified/);assert.match(await card.textContent(),/再確認/)}
    await page.screenshot({path:`music-ai-arrangement-${inspectTracks?'track':'reference'}-${mode}-${width}.png`,fullPage:true});await card.getByRole('button',{name:'編成参照取消',exact:true}).click();assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('arrangement-reference').arrangementReferencePreview),null);
   }
  }
  assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('arrangement-reference').pending),false);assert.equal(await page.evaluate(()=>__arrWrites()),0);
  if(!mode.startsWith('stale'))assert.equal(await page.evaluate(()=>JSON.stringify({ws:MusicStudioAIAssistantPanel._states.get('arrangement-reference').state.workspace,midi:MusicStudio.state.midiEditor.midiData,undo:MusicStudio.state.midiEditor.undo})),before);
  if(mode==='normal'){await card.getByRole('button',{name:inspectTracks?'Role / Track対応を確認':'Section / Chord参照を確認',exact:true}).click();if(inspectTracks){await page.selectOption('#aiDestinationChoiceB','1');await card.getByRole('button',{name:'Destination identityを確認',exact:true}).click()}await page.evaluate(()=>{MusicStudioAIAssistantPanel._states.get('arrangement-reference').pending=true});assert.equal((await page.evaluate(()=>MusicStudio.saveMidiEditor({silent:true}))).ok,true);const saved=await page.evaluate(()=>__arrRepo.get('arrangement-reference'));assert.doesNotMatch(JSON.stringify(saved),/arrangement-reference-preview|trackTargets|workspaceSignature|midiSignature|destinationInspection|destinationChoice/);await page.evaluate(saved=>{MusicStudio.state.midiEditor=MusicStudioEditor.createCoordinatedSession(saved);MusicStudio.repaintEditor()},saved);assert.doesNotMatch(await card.textContent(),/Arrangement reference identities verified/)}
  assert.deepEqual(messages,[]);assert.deepEqual(external,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:`music-ai-arrangement-${inspectTracks?'track':'reference'}-final-${mode}-${width}.png`,fullPage:true});reports.push({case:mode,messages,external});await page.close();
 }
 return reports;
}

(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const options={headless:true};if(process.env.CHROME_EXECUTABLE)options.executablePath=process.env.CHROME_EXECUTABLE;const base=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch(options),reports=[];
  try{
    for(const width of [1440,820,390]){
      const page=await browser.newPage({viewport:{width,height:1000}}),messages=[],external=[];
      page.on('console',message=>{if(['error','warning'].includes(message.type()))messages.push({type:message.type(),text:message.text()})});
      page.on('pageerror',error=>messages.push({type:'pageerror',text:error.message}));
      await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/')||url.startsWith('data:'))return route.continue();external.push(url);return route.abort()});
      await page.goto(`${base}/music-studio.html#music-studio`,{waitUntil:'networkidle'});await page.waitForFunction(()=>MusicStudio?.state.loaded===true);
      await page.evaluate(async()=>{
        const app=MusicStudio,p=app.makeProject({projectId:'ai-browser',projectName:'AI Browser Fixture',midiData:{version:1,ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},totalTick:3840,editor:{measureCount:2,editRange:{startMeasure:1,endMeasure:2}},tracks:[{id:'melody',part:'melody',name:'Melody',notes:[{id:'n1',pitch:60,startTick:0,durationTicks:480,velocity:90},{id:'n2',pitch:64,startTick:1920,durationTicks:480,velocity:90}]},{id:'drums',part:'drums',notes:[]},{id:'bass',part:'bass',notes:[]}]}}),repo=app.memoryRepository();
        await repo.put(p);let writes=0;const put=repo.put;repo.put=async value=>{writes++;return put(value)};window.__aiRepo=repo;window.__aiWrites=()=>writes;app.setRepository(repo);app.state.projects=[p];location.hash='music-studio/ai-editor/ai-browser';
      });
      await page.waitForSelector('.music-ai-panel');await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>__aiWrites()),0,'render must not write');assert.equal(await page.locator('.music-ai-safe').textContent(),'External request 0');
      await page.fill('#musicAIInstruction','器楽曲で完成WAVまでの手順');
      await page.locator('.music-ai-panel').getByRole('button',{name:new RegExp('^Preview(?:（.*）)?$'),exact:true}).click();
      const guide=page.locator('.music-ai-production-guide[open]');
      await guide.getByRole('button',{name:'完成WAVを書き出す',exact:true}).waitFor();
      assert.equal(await guide.getByRole('button',{name:'日本語歌詞を割り付ける',exact:true}).count(),0);
      assert.equal(await guide.getByRole('button',{name:'歌唱を録音・編集する',exact:true}).count(),0);
      await page.fill('#musicAIInstruction','音を半音上げる');const original=await page.evaluate(()=>MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes.map(note=>note.pitch));await page.locator('.music-ai-panel').getByRole('button',{name:new RegExp('^Preview(?:（.*）)?$'),exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('input[name="musicAINote"]').length===2);assert.deepEqual(await page.evaluate(()=>MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes.map(note=>note.pitch)),original);
      await page.locator('input[name="musicAINote"]').nth(1).uncheck();await page.locator('.music-ai-panel').getByRole('button',{name:new RegExp('^Apply(?:（.*）)?$'),exact:true}).click();
      const approval=page.getByRole('group',{name:'実行前の承認'});
      assert.match(await approval.textContent(),/MIDI 61/);
      assert.deepEqual(await page.evaluate(()=>MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes.map(note=>note.pitch)),original);
      await approval.getByRole('button',{name:'取消',exact:true}).click();
      assert.equal(await approval.count(),0);
      await page.locator('.music-ai-panel').getByRole('button',{name:/^Apply(?:（.*）)?$/,exact:true}).click();
      await page.evaluate(()=>{
        MusicStudio.setRepository(MusicStudio.memoryRepository());
        MusicStudio.setRepository(window.__aiRepo);
      });
      await approval.getByRole('button',{name:'承認して実行',exact:true}).click();
      assert.deepEqual(await page.evaluate(()=>MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes.map(note=>note.pitch)),original);
      await page.locator('.music-ai-panel').getByRole('button',{name:/^Apply(?:（.*）)?$/,exact:true}).click();
      await approval.getByRole('button',{name:'承認して実行',exact:true}).click();
      await page.waitForFunction(()=>MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes[0].pitch===61);assert.deepEqual(await page.evaluate(()=>MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes.map(note=>note.pitch)),[61,64]);await page.locator('.music-ai-actions').getByRole('button',{name:new RegExp('^Undo(?:（.*）)?$'),exact:true}).click();
      assert.deepEqual(await page.evaluate(()=>MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes.map(note=>note.pitch)),[61,64]);
      await approval.getByRole('button',{name:'承認して実行',exact:true}).click();assert.deepEqual(await page.evaluate(()=>MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes.map(note=>note.pitch)),original);
      const batch='1小節目の音を半音上げる\n2小節目の音を全音下げる';
      const instruction=page.locator('#musicAIInstruction');
      const previewButton=page.locator('.music-ai-panel').getByRole('button',{name:'Preview（確認）',exact:true});
      const applyButton=page.locator('.music-ai-panel').getByRole('button',{name:'Apply（採用）',exact:true});
      const pitches=()=>page.evaluate(()=>MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes.map(note=>note.pitch));
      await instruction.fill(batch);
      await previewButton.click();
      await page.waitForFunction(()=>MusicStudioAIAssistantPanel._states.get('ai-browser')?.editBatch?.steps.length===2);
      assert.deepEqual(await pitches(),original);
      await applyButton.click();
      assert.match(await approval.textContent(),/MIDI 61.*MIDI 62/s);
      await instruction.fill(batch.replace('全音下げる','半音下げる'));
      await approval.getByRole('button',{name:'承認して実行',exact:true}).click();
      assert.deepEqual(await pitches(),original);
      await instruction.fill(batch);
      await applyButton.click();
      await approval.getByRole('button',{name:'拒否',exact:true}).click();
      assert.deepEqual(await pitches(),original);
      await previewButton.click();
      await applyButton.click();
      await approval.getByRole('button',{name:'承認して実行',exact:true}).click();
      assert.deepEqual(await pitches(),[61,62]);
      assert.match(await page.locator('.music-ai-status').first().textContent(),/次はA\/B\/C候補/);
      await page.locator('.music-ai-actions').getByRole('button',{name:'Undo（元に戻す）',exact:true}).click();
      assert.deepEqual(await pitches(),[61,62]);
      await approval.getByRole('button',{name:'取消',exact:true}).click();
      assert.deepEqual(await pitches(),[61,62]);
      await page.locator('.music-ai-actions').getByRole('button',{name:'Undo（元に戻す）',exact:true}).click();
      await approval.getByRole('button',{name:'承認して実行',exact:true}).click();
      assert.deepEqual(await pitches(),original);
      await page.getByRole('button',{name:'A/B/C候補'}).click();const familyBefore=await page.evaluate(()=>JSON.stringify(MusicStudio.state.midiEditor.midiData));await page.getByRole('button',{name:'Family A/B/Cを生成'}).click();await page.waitForFunction(()=>MusicStudioAIAssistantPanel._states.get('ai-browser')?.state.workspace.candidateSets.filter(set=>['section','arrangement','chord','melody','continuation','lyrics-structure'].includes(set.kind)).length>=6);await page.getByRole('button',{name:'Family B Preview'}).click();await page.waitForFunction(()=>MusicStudioAIAssistantPanel._states.get('ai-browser')?.familyPreview?.variant==='B');assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').familyPreview.complete),true);assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').familyPreview.familyMismatch),false);assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').familyPreview.summary.chordProgression.length),4);assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').familyPreview.summary.lyricsPhraseSlots),4);assert.equal(await page.evaluate(before=>JSON.stringify(MusicStudio.state.midiEditor.midiData)===before,familyBefore),true);await page.evaluate(()=>{const r=MusicStudioAIAssistantPanel._states.get('ai-browser');r.state.activeCandidateSetId=r.state.workspace.candidateSets.find(s=>s.kind==='lyrics-structure').setId;r.pending=false;MusicStudio.repaintEditor()});
      await page.fill('#aiFromB','1');await page.fill('#aiToB','1');let lyricCard=page.locator('.music-ai-candidates article').nth(1);const referenceBefore=await page.evaluate(()=>JSON.stringify({ws:MusicStudioAIAssistantPanel._states.get('ai-browser').state.workspace,midi:MusicStudio.state.midiEditor.midiData}));await lyricCard.getByRole('button',{name:'Melody参照を確認'}).click();assert.ok(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').lyricsMelodyPreview));assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').pending),false);assert.match(await lyricCard.textContent(),/Melody reference verified/);assert.equal(await page.evaluate(()=>JSON.stringify({ws:MusicStudioAIAssistantPanel._states.get('ai-browser').state.workspace,midi:MusicStudio.state.midiEditor.midiData})),referenceBefore);await page.screenshot({path:`music-ai-lyrics-reference-${width}.png`,fullPage:true});await lyricCard.getByRole('button',{name:'参照Preview取消'}).click();assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').lyricsMelodyPreview),null);
      await page.evaluate(()=>{const r=MusicStudioAIAssistantPanel._states.get('ai-browser');const set=r.state.workspace.candidateSets.find(s=>s.kind==='melody');r.state.workspace.candidateSets.push(structuredClone(set));MusicStudio.repaintEditor()});await lyricCard.getByRole('button',{name:'Melody参照を確認'}).click();assert.match(await page.locator('.music-ai-candidate-status').textContent(),/ambiguous-lyrics-melody-reference/);await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').state.workspace.candidateSets.pop());
      await page.selectOption('#aiCandidateKind','melody');await page.getByRole('button',{name:'A/B/Cを生成',exact:true}).click();await page.waitForSelector('.music-ai-candidates article');assert.equal(await page.locator('.music-ai-candidates article').count(),3);let card=page.locator('.music-ai-candidates article').first();await card.getByRole('button',{name:'MIDI Preview'}).click();await page.waitForFunction(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').candidatePreview?.companion?.kind==='phrase-plan');assert.deepEqual(await page.evaluate(()=>MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes.map(note=>note.pitch)),original);await card.getByRole('button',{name:'Reject'}).click();assert.deepEqual(await page.evaluate(()=>MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes.map(note=>note.pitch)),original);
      await page.selectOption('#aiCandidateKind','continuation');await page.getByRole('button',{name:'A/B/Cを生成',exact:true}).click();await page.waitForFunction(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').state.workspace.candidateSets.at(-1)?.kind==='continuation');assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').state.workspace.candidateSets.at(-1).candidates.every(candidate=>candidate.value.derivedFromExisting&&candidate.value.sourcePhrase.noteCount===2)),true);
      await page.selectOption('#aiCandidateKind','chord');await page.getByRole('button',{name:'A/B/Cを生成',exact:true}).click();await page.waitForFunction(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').state.workspace.candidateSets.at(-1)?.kind==='chord');await page.fill('#aiFromB','1');await page.fill('#aiToB','2');card=page.locator('.music-ai-candidates article').nth(1);await card.getByRole('button',{name:'MIDI Preview'}).click();await page.waitForFunction(()=>document.querySelector('.music-ai-candidates article:nth-child(2) .music-ai-status')?.textContent.includes('MIDI Preview'));assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').candidatePreview.companion.melodyAlignment.mutates),false);assert.equal((await page.evaluate(()=>MusicStudioEditor.getTrackById(MusicStudio.state.midiEditor.midiData.tracks,'bass').notes.length)),0);await card.getByRole('button',{name:'PreviewをApply'}).click();await page.getByRole('button',{name:'承認して実行',exact:true}).click();await page.waitForFunction(()=>MusicStudioEditor.getTrackById(MusicStudio.state.midiEditor.midiData.tracks,'bass').notes.length===4);const saved=await page.evaluate(()=>MusicStudio.saveMidiEditor({silent:true}));assert.equal(saved.ok,true);
      const persisted=await page.evaluate(async()=>__aiRepo.get('ai-browser')),chordSet=persisted.aiWorkspace.candidateSets.find(set=>set.kind==='chord');assert.equal(chordSet.adopted[0].candidateId,'B');assert.deepEqual(chordSet.adopted[0].selection.measures,[1,2]);assert.equal(chordSet.candidates[1].value.bassCandidate.familyId,chordSet.candidates[1].value.candidateFamily.id);assert.equal(persisted.midiData.tracks.find(track=>track.id==='bass').notes.length,4);assert.equal(persisted.midiData.tracks.find(track=>track.id==='bass').notes.every(note=>note.startTick<3840),true);const sourceBefore=await page.evaluate(async()=>JSON.stringify(await __aiRepo.get('ai-browser')));
      await page.getByRole('button',{name:'New Song'}).click();
      await page.route('**/__nova_generation/status',route=>route.fulfill({json:{planner:true,token:'fixture'}}));
      const planButton=page.getByRole('button',{name:'ローカル文章モデルで提案'});
      const cancelPlan=page.getByRole('button',{name:'文章モデルの提案を取消'});
      await page.fill('#aiSongBrief','BPM 12ではなく、テンポは96。バラードではなくポップ。');
      let previousRoute;
      await page.route('**/__nova_generation/plan',route=>{previousRoute=route},{times:1});
      await Promise.all([page.waitForRequest('**/__nova_generation/plan'),planButton.click()]);
      await cancelPlan.click();
      await previousRoute.abort().catch(()=>{});
      assert.equal(await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').state.newSongPreview),null);
      await page.route('**/__nova_generation/plan',route=>route.fulfill({json:{
        provider:'loopback',model:'browser-fixture',scale:'natural_minor',
        plan:{bpm:96,key:'Dm',genre:'pop',mood:'切ない'}
      }}));
      await planButton.click();
      await page.waitForFunction(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').state.newSongPreview?.bpm===96);
      const proposal=await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').state.newSongPreview);
      assert.equal(proposal.key,'Dm');
      assert.equal(proposal.genre,'pop');
      await page.getByLabel('提案の曲調',{exact:true}).selectOption('優しい');
      const revised=await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('ai-browser').state.newSongPreview);
      assert.deepEqual([revised.bpm,revised.key,revised.genre,revised.mood],[96,'Dm','pop','優しい']);

      assert.ok(proposal.tracks.some(track=>track.role==='drums'));
      assert.equal(await page.evaluate(async()=>JSON.stringify(await __aiRepo.get('ai-browser'))),sourceBefore);
      await page.fill('#aiSongBrief','');
      await page.fill('#aiSongTitle','Synthetic New Song');await page.fill('#aiSongBpm','72');await page.fill('#aiSongMeter','6/8');await page.locator('.music-ai-panel').getByRole('button',{name:new RegExp('^Preview(?:（.*）)?$'),exact:true}).click();assert.equal((await page.evaluate(()=>__aiRepo.list())).length,1);await page.fill('#aiSongBpm','80');
      await page.getByRole('button',{name:'Confirmして新規作成'}).click();assert.equal(await approval.count(),0);
      await page.fill('#aiSongBpm','72');
      await page.getByRole('button',{name:'Confirmして新規作成'}).click();
      await approval.getByRole('button',{name:'拒否',exact:true}).click();assert.equal((await page.evaluate(()=>__aiRepo.list())).length,1);
      await page.locator('.music-ai-panel').getByRole('button',{name:/^Preview(?:（.*）)?$/,exact:true}).click();
      await page.getByRole('button',{name:'Confirmして新規作成'}).click();assert.equal((await page.evaluate(()=>__aiRepo.list())).length,1);
      await approval.getByRole('button',{name:'承認して実行',exact:true}).click();await page.waitForFunction(()=>MusicStudio.state.projects.length===2);assert.equal((await page.evaluate(()=>__aiRepo.list())).length,2);assert.equal(await page.evaluate(async before=>JSON.stringify(await __aiRepo.get('ai-browser'))===before,sourceBefore),true);
      await page.getByRole('button',{name:'AI（AI作曲）',exact:true}).click();
      const layout=await page.evaluate(()=>{const panel=document.querySelector('.music-ai-panel'),rect=panel.getBoundingClientRect();return{scrollWidth:document.documentElement.scrollWidth,innerWidth,rect:{left:rect.left,right:rect.right,width:rect.width},display:getComputedStyle(panel).display}});assert.ok(layout.rect.left>=-1&&layout.rect.right<=layout.innerWidth+1);assert.equal(messages.length,0,JSON.stringify(messages));assert.equal(external.length,0,JSON.stringify(external));await page.screenshot({path:`music-ai-assistant-${width}.png`,fullPage:true});const boundary=await exactAdoptionCases(browser,base,width),familyApply=await familyApplyCase(browser,base,width);const partialFamily=await partialFamilyCases(browser,base,width);const projectSections=await projectSectionCases(browser,base,width);const lyricsAnchors=await lyricsAnchorCases(browser,base,width);const arrangementEntries=await arrangementEntryCases(browser,base,width);const continuationSources=await continuationSourceCases(browser,base,width);const lyricsExplicitChoices=await lyricsExplicitChoiceCases(browser,base,width);const arrangementReferences=await arrangementReferenceCases(browser,base,width);const arrangementTracks=await arrangementReferenceCases(browser,base,width,true);reports.push({width,arrangementTracks,arrangementReferences,lyricsExplicitChoices,boundary,familyApply,partialFamily,projectSections,lyricsAnchors,arrangementEntries,continuationSources,layout,messages,external,writes:await page.evaluate(()=>__aiWrites())});await page.close();
    }
    fs.writeFileSync(path.join(root,'verification/music-ai-assistant-browser-report-20261002.json'),JSON.stringify({head:require('node:child_process').execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),reports},null,2));console.log(JSON.stringify(reports,null,2));
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
})().catch(error=>{console.error(error);process.exitCode=1});
