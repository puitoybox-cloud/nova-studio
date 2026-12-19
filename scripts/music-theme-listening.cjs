// Real-model production proof: section and instrumentation generation; preview, approval, new-project save, restart and archive restore.
const {chromium}=require('playwright');
const fs=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const endpoint=new URL(process.env.NOVA_FULL_SONG_ORIGIN||'http://127.0.0.1:8778');
assert.equal(endpoint.hostname,'127.0.0.1');
const origin=endpoint.origin;
let profile;
const bars=+process.argv[2],variant=process.argv[3];
const spec={title:'NOVA-'+bars+'-'+variant,bars,variant,preChorus:bars===24,genre:'pop',lyrics:'',brief:'170 BPM、Cメジャー。明るいアニメOP。'+(bars===24?'Bメロ8小節＋サビ16小節':bars===64?'TVサイズ、全64小節':'全'+bars+'小節')};
const target=join(process.env.NOVA_FULL_SONG_OUTPUT,spec.title);

async function open(){
 const ctx=await chromium.launchPersistentContext(profile,{...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{}),args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 const page=ctx.pages()[0];
 await page.setViewportSize({width:1440,height:900});
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||r.request().url().startsWith('blob:')?r.continue():r.abort());
 if(process.env.THEMES){
 const path=process.env.THEMES;
 await page.route('**/__nova_generation/status',r=>r.fulfill({json:{composer:true,token:'offline-replay'}}));
 await page.route('**/__nova_generation/compose',async r=>{
   const {requestId,...settings}=r.request().postDataJSON();
   const folder=join(path,settings.seed===74901?'0':'1');
   assert.deepEqual(settings,JSON.parse(await fs.readFile(join(folder,'settings.json'))));
   const data=JSON.parse(await fs.readFile(join(folder,'candidates.json')));
   for(const c of data.candidates)assert.equal(require('node:crypto').createHash('sha256').update(Buffer.from(c.midiBase64,'base64')).digest('hex'),c.sha256);
   await r.fulfill({json:data});
 });
 }
 await page.goto(origin+'/music-studio.html');
 await page.waitForFunction(()=>MusicStudio.state.loaded);
 return {ctx,page};
}
(async()=>{
 profile=await fs.mkdtemp(join(tmpdir(),'nova-full-composition-'));
 let {ctx,page}=await open();
 try{
 const output=await page.evaluate(async spec=>{
  const a=MusicStudio,panel=MusicStudioAIAssistantPanel,repo=a.indexedDbRepository();
  a.setRepository(repo);
  const source=a.makeProject({projectId:'full-song-source',projectName:'Source',midiData:{version:1,ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},tracks:[{id:'melody',part:'melody',channel:1,notes:[{id:'source-note',pitch:60,startTick:0,durationTicks:480,velocity:75}]}]}});
  await repo.put(source);a.state.projects=[source];a.openWorkAction('assistant',source.projectId);
  for(let n=0;n<300&&!document.querySelector('.music-ai-panel');n++)await new Promise(r=>setTimeout(r,20));
  await new Promise(r=>setTimeout(r,500));
  panel.setTab(source.projectId,'song');
  if(!document.querySelector('#aiSongTitle'))throw Error('editor UI unavailable: '+location.hash+' '+document.body.innerText.slice(-1200));
  const fill=(id,v)=>{document.getElementById(id).value=v};
  fill('aiSongTitle',spec.title);fill('aiSongSeed','74901');
  fill('aiSongBars',spec.bars);
  fill('aiSongTracks','melody, piano, bass, drums');
  fill('aiSongGenre',spec.genre);
  fill('aiSongBrief',spec.brief);
  fill('aiSongLyrics',spec.lyrics);
  if(spec.expressive)fill('aiSongLeadMode','vocal-expressive');
  panel.previewSong(source.projectId);
  await panel.generateSong(source.projectId);
  const record=panel._states.get(source.projectId);
  if(record.songCandidates?.length!==(spec.preChorus?5:3))throw Error(record.message);
  const {sections,phrases}=record.songCandidates[0];
  if((spec.preChorus ? JSON.stringify(sections.map(s=>[s.id,s.startMeasure,s.endMeasure]))!==JSON.stringify([['pre',1,8],['chorus',9,24]])

    : !['intro','verse','pre','chorus','outro'].every(id=>sections.some(s=>s.id===id))) || phrases.at(-1).last!==spec.bars)
    throw Error('wrong structure: '+JSON.stringify(sections));
  if(spec.bars===64&&JSON.stringify(sections.map(s=>[s.id,s.startMeasure,s.endMeasure]))!==JSON.stringify([['intro',1,8],['verse',9,24],['pre',25,32],['chorus',33,56],['outro',57,64]]))throw Error('TV form mismatch');
  for(const t of record.songCandidates){
   if(t.phrases.some(p=>!t.notes.melody.some(n=>n.startTick>=(p.first-1)*1920&&n.startTick<p.last*1920)))throw Error('missing model phrase');
  }
  if(spec.variant){
    const {bpm,key,signature}=record.state.newSongPreview;
    if(bpm!==170||key!=='C'||signature.numerator!==4||signature.denominator!==4)throw Error('wrong chorus settings');
    for(const take of record.songCandidates){
      if(take.notes.melody.some((n,i,all)=>i>0&&all[i-1].startTick+all[i-1].durationTicks>n.startTick))throw Error('overlapping lead');
      if(spec.preChorus&&!spec.expressive&&take.notes.melody.some((note,i,all)=>note.startTick>4*1920&&all[i-1]&&
        note.startTick-all[i-1].startTick<240&&Math.floor(note.startTick/15360)===Math.floor(all[i-1].startTick/15360)))
        throw Error('lead contains rapid attacks after the opening four bars');
      if(spec.preChorus){
        const quality=take.leadQuality;
        if(!quality||quality.after.overlaps||(!spec.expressive&&(quality.after.largeLeaps||quality.after.fastAttacks))||
          !quality.chorusHookBeats.length||JSON.stringify(quality.chorusHookBeats)!==JSON.stringify(quality.repriseHookBeats))
          throw Error('vocal phrase or chorus reprise failed: '+JSON.stringify(quality));
      }
      for(const part of ['piano','bass','drums'])for(let bar=0;bar<spec.bars;bar++){
        if(!take.notes[part]?.some(n=>n.startTick>=bar*1920&&n.startTick<(bar+1)*1920))throw Error(`missing ${take.variant} ${part} bar ${bar+1}`);
      }
    }
  }
  if(spec.expressive){
    if(!record.songCandidates.every(take=>take.leadQuality.regular.fastAttacks===0))throw Error('missing regular-mode control');
    for(const {notes} of record.songCandidates){
      if(notes.melody.some((note,i)=>i&&
        (note.startTick-notes.melody[i-1].startTick<120||Math.abs(note.pitch-notes.melody[i-1].pitch)>12)))
        throw Error('expression exceeded safe duration or interval');
    }
  }
  for(const variant of spec.variant?[spec.variant]:['A','B']){
   panel.chooseGeneratedSong(source.projectId,variant);
   fill('aiSongAuditionPhrase',phrases.length-1);
   await panel.listenGeneratedSong(source.projectId);
   if(!record.message.includes('試聴中'))throw Error(record.message);
  }
  if((await repo.list()).length!==1)throw Error('candidate wrote project');
  panel.requestSongApproval(source.projectId);
  await panel.confirmApprovedChange(source.projectId);
  const song=(await repo.list()).find(x=>x.projectName===spec.title);
  if(!song)throw Error(record.message);
  if(song.midiData.tracks.length!==4||song.midiData.tracks.some(track=>!track.notes.length))throw Error('missing instrumentation');
  if(spec.variant){
    if(spec.preChorus&&song.midiData.tracks.find(track=>track.roleAssignment==='melody').program!==81)throw Error('lead timbre was not saved');
    const selected=record.songCandidates.find(candidate=>candidate.variant===spec.variant);
    for(const track of song.midiData.tracks){
      if(JSON.stringify(track.notes.map(({pitch,startTick,durationTicks,velocity})=>({pitch,startTick,durationTicks,velocity})))!==
        JSON.stringify(selected.notes[track.roleAssignment].map(({pitch,startTick,durationTicks,velocity})=>({pitch,startTick,durationTicks,velocity}))))
          throw Error('saved candidate MIDI differs from preview');
    }
  }
  return {spec,source:song.midiData.compositionSource,chords:song.midiData.sectionChords,id:song.projectId,midiData:song.midiData,sections:song.sections,phrases,notes:song.midiData.tracks.map(t=>[t.id,t.notes.length]),leadQuality:record.songCandidates?.map(t=>[t.variant,t.leadQuality]),bars:song.midiData.editor.measureCount,title:spec.title};
 },spec);
 if(process.env.NOVA_FULL_SONG_OUTPUT&&spec.variant)
   await page.screenshot({path:join(process.env.NOVA_FULL_SONG_OUTPUT,'Music-Studio-MIDI.png')});
 await fs.writeFile(target+'.json',JSON.stringify({...output,midiData:undefined},null,2));
 console.log(output.notes,output.bars);
 await ctx.close();
 ({ctx,page}=await open());
 const result=await page.evaluate(async ({id,midiData,title})=>{
  const a=MusicStudio, p=a.state.projects.find(p=>p.projectId===id);
  if(!p||JSON.stringify(p.midiData)!==JSON.stringify(midiData))throw Error('lost saved MIDI');
  const render=await a.midiRenderStems(id,['melody','piano','bass','drums']); if(!render.ok)throw Error(render.error);
  const plan={format:'nova-final-export-plan-v1',mixMasterOnly:true,includeMidi:true,targetLufs:-15,ceilingDb:-1,
   routes:render.completed.map((stem,i)=>({key:'wav:'+stem.assetId,role:'instrument',gainDb:[-5,-11,-11,-16][i],balance:[0,-.2,0,.24][i],startSeconds:0,muted:false}))};
  const mix=await a.finalPreview(id,plan);if(!mix.ok)throw Error(mix.error);
  const saved=await a.finalSave(id);if(!saved.ok)throw Error(saved.error);
  const master=mix.candidate.files.find(f=>f.name==='Master.wav').blob;
  const archive=await a.createLongWavArchive();
  const restore=await a.restoreLongWavArchive(archive,{settings:false});
  if(!restore.ok)throw Error(restore.error);
  const copy=restore.projects.find(p=>p.projectId!==id&&p.songTitle===title);
  if(JSON.stringify(copy?.midiData)!==JSON.stringify(p.midiData))throw Error('archive MIDI differs');
  function link(name, blob){const item=document.createElement('a');item.id=name;item.href=URL.createObjectURL(blob);item.download=name;document.body.append(item)}
  link('Master.wav',master);
  link('Project.nova',archive);
  for(const stem of render.completed) link(stem.trackId+'.wav',await a.pcmLoadLongWav(id,stem.assetId));
  link('Song.mid',mix.candidate.files.find(f=>f.name==='Song.mid').blob);
  return {master:master.size,archive:archive.size,files:['Master.wav','Project.nova','Song.mid',...render.completed.map(s=>s.trackId+'.wav')]};
 },output);
 if(process.env.NOVA_FULL_SONG_OUTPUT)for(const name of result.files.filter(n=>['Master.wav','melody.wav','Song.mid'].includes(n))){
  const download=page.waitForEvent('download');
  await page.locator('[id="'+name+'"]').evaluate(node=>node.click());
  await (await download).saveAs(target+({'Master.wav':'-Mix.wav','melody.wav':'-Lead.wav','Song.mid':'.mid'}[name]));
 }
 console.log(JSON.stringify(result));
 }finally{await ctx.close();await fs.rm(profile,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1)});
