// Real-model production proof: section and instrumentation generation; preview, approval, new-project save, restart and archive restore.
const {chromium}=require('playwright');
const fs=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const endpoint=new URL(process.env.NOVA_FULL_SONG_ORIGIN||'http://127.0.0.1:8778');
assert.equal(endpoint.hostname,'127.0.0.1');
const origin=endpoint.origin;
const vocal=process.env.NOVA_PILOT_MODE==='vocal';
const title=vocal?'列車の窓':'凪の標';
const filename=vocal?'Ressha-no-Mado':'Nagi-no-Shirube';
let profile;
async function open(){
 const ctx=await chromium.launchPersistentContext(profile,{...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{}),args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 const page=ctx.pages()[0];
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||r.request().url().startsWith('blob:')?r.continue():r.abort());
 await page.goto(origin+'/music-studio.html');
 await page.waitForFunction(()=>MusicStudio.state.loaded);
 return {ctx,page};
}
(async()=>{
 profile=await fs.mkdtemp(join(tmpdir(),'nova-full-composition-'));
 let {ctx,page}=await open();
 try{
 const output=await page.evaluate(async({title,vocal})=>{
  const a=MusicStudio,panel=MusicStudioAIAssistantPanel,repo=a.indexedDbRepository();
  a.setRepository(repo);
  const source=a.makeProject({projectId:'full-song-source',projectName:'Source',midiData:{version:1,ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},tracks:[{id:'melody',part:'melody',channel:1,notes:[{id:'source-note',pitch:60,startTick:0,durationTicks:480,velocity:75}]}]}});
  await repo.put(source);a.state.projects=[source];a.openWorkAction('assistant',source.projectId);
  for(let n=0;n<300&&!document.querySelector('.music-ai-panel');n++)await new Promise(r=>setTimeout(r,20));
  panel.setTab(source.projectId,'song');
  if(!document.querySelector('#aiSongTitle'))throw Error('editor UI unavailable: '+location.hash+' '+document.body.innerText.slice(-1200));
  const fill=(id,v)=>{document.getElementById(id).value=v};
  fill('aiSongTitle',title);
  fill('aiSongBars',8);
  fill('aiSongBrief',vocal?'夜の列車から星を見る切ないバラード。ピアノとストリングス。BPM 96。ニ短調。':'静かな港の夕暮れを描く優しいバラード。ピアノとストリングス。BPM 82。変ロ長調。');
  fill('aiSongLyrics',vocal?'窓に光る星':'そよ風が水面を渡る\n小さな灯りが波にほどける');
  await panel.previewSongWithModel(source.projectId);
  if(!panel._states.get(source.projectId).songPlannerModel)throw Error('real local planner required: '+panel._states.get(source.projectId).message);
  await panel.generateSong(source.projectId);
  const record=panel._states.get(source.projectId);
  if(record.songCandidates?.length!==3)throw Error(record.message);
  const {sections,phrases}=record.songCandidates[0];
  const expected=['verse','chorus'];
  if(JSON.stringify(sections.map(s=>s.id))!==JSON.stringify(expected)||phrases.at(-1).last!==8||
    sections[0].startMeasure!==1||sections.slice(1).some((section,i)=>section.startMeasure!==sections[i].endMeasure+1))
    throw Error('wrong structure');
  for(const t of record.songCandidates){
   if(t.phrases.some(p=>!t.notes.melody.some(n=>n.startTick>=(p.first-1)*1920&&n.startTick<p.last*1920)))throw Error('missing model phrase');
  }
  for(const variant of ['A','B']){
   panel.chooseGeneratedSong(source.projectId,variant);
   fill('aiSongAuditionPhrase',phrases.length-1);
   await panel.listenGeneratedSong(source.projectId);
   if(!record.message.includes('試聴中'))throw Error(record.message);
  }
  if((await repo.list()).length!==1)throw Error('candidate wrote project');
  panel.requestSongApproval(source.projectId);
  await panel.confirmApprovedChange(source.projectId);
  const song=(await repo.list()).find(x=>x.projectName===title);
  if(!song)throw Error(record.message);
  if(song.midiData.tracks.length!==4||song.midiData.tracks.some(track=>!track.notes.length))throw Error('missing instrumentation');
  return {id:song.projectId,sections:song.sections,phrases,notes:song.midiData.tracks.map(t=>[t.id,t.notes.length]),bars:song.midiData.editor.measureCount};
 },{title,vocal});
 console.log(JSON.stringify(output));
 await ctx.close();
 ({ctx,page}=await open());
 const result=await page.evaluate(async ({id,notes,title,filename,vocal})=>{
  const a=MusicStudio, p=a.state.projects.find(p=>p.projectId===id);
  if(!p||JSON.stringify(p.midiData.tracks.map(t=>[t.id,t.notes.length]))!==JSON.stringify(notes))throw Error('lost saved MIDI');
  let singing=null;
  if(vocal){
    const repo=a.indexedDbRepository();
    const melody=p.midiData.tracks.find(t=>t.id==='melody');
    const starts=[...new Set(melody.notes.map(note=>note.startTick))].sort((a,b)=>a-b).slice(0,8);
    const notes=starts.map((start,i)=>{
      const note=melody.notes.find(n=>n.startTick===start);
      return {...note,id:'vocal-'+i,durationTicks:Math.min(note.durationTicks,(starts[i+1]??Infinity)-start)};
    });
    if(notes.length!==8)throw Error('insufficient vocal melody notes');
    const withVocal=structuredClone(p);
    withVocal.midiData.tracks.push({id:'singing-guide',name:'歌唱旋律',channel:5,notes});
    const preview=a.lyricsAssignmentPreview(withVocal,{trackId:'singing-guide',fromNote:1,toNote:8,text:'窓に光る星',reading:'ま ど に ひ か る ほ し'});
    const assigned=a.adoptLyricsAssignment(withVocal,preview);
    await repo.compareAndPut(assigned,JSON.stringify(p),()=>{});
    a.state.projects=a.state.projects.map(item=>item.projectId===id?assigned:item);
    singing=await a.generateLocalScoreVocal(id,assigned.syllableAssignments.at(-1).id);
    if(!singing.ok)throw Error(singing.error);
  }
  const render=await a.midiRenderStems(id,['melody','piano','bass','strings']); if(!render.ok)throw Error(render.error);
  const plan={format:'nova-final-export-plan-v1',mixMasterOnly:true,includeMidi:true,targetLufs:-15,ceilingDb:-1,
   routes:[...render.completed.map((stem,i)=>({key:'wav:'+stem.assetId,role:'instrument',gainDb:[-5,-11,-11,-16][i],balance:[0,-.2,0,.24][i],startSeconds:0,muted:false})),...(singing?[{key:'wav:'+singing.assetId,role:'vocal',gainDb:0,balance:0,startSeconds:0,muted:false}]:[])]};
  const mix=await a.finalPreview(id,plan);if(!mix.ok)throw Error(mix.error);
  const saved=await a.finalSave(id);if(!saved.ok)throw Error(saved.error);
  const master=mix.candidate.files.find(f=>f.name==='Master.wav').blob;
  const archive=await a.createLongWavArchive();
  const restore=await a.restoreLongWavArchive(archive,{settings:false});
  if(!restore.ok)throw Error(restore.error);
  const copy=restore.projects.find(p=>p.projectId!==id&&p.songTitle===title);
  if(JSON.stringify(copy?.midiData)!==JSON.stringify(a.state.projects.find(item=>item.projectId===id)?.midiData))throw Error('archive MIDI differs');
  const restored=await a.finalPreview(copy.projectId,copy.finalExportPlan);
  if(!restored.ok)throw Error(restored.error);
  const digest=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),byte=>byte.toString(16).padStart(2,'0')).join('');
  if(await digest(restored.candidate.files.find(f=>f.name==='Master.wav').blob)!==await digest(master))throw Error('archive master differs');
  function link(name, blob){const item=document.createElement('a');item.id=name;item.href=URL.createObjectURL(blob);item.download=name;document.body.append(item)}
  link(filename+'-Master.wav',master);
  link(filename+'-Project.nova-wav-archive',archive);
  return {master:master.size,archive:archive.size,masterSha256:await digest(master)};
 },{...output,title,filename,vocal});
 if(process.env.NOVA_FULL_SONG_OUTPUT)for(const name of [filename+'-Master.wav',filename+'-Project.nova-wav-archive']){
  const download=page.waitForEvent('download');
  await page.locator('[id="'+name+'"]').evaluate(node=>node.click());
  await (await download).saveAs(join(process.env.NOVA_FULL_SONG_OUTPUT,name));
 }
 console.log(JSON.stringify(result));
 }finally{await ctx.close();await fs.rm(profile,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1)});
