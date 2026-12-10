'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const fs=require('node:fs/promises');
const {join,resolve}=require('node:path');
const {tmpdir}=require('node:os');
const directory=resolve(process.env.OUTPUT);
const origin=new URL(process.env.NOVA_FULL_SONG_ORIGIN||'http://127.0.0.1:8780').origin;
assert.equal(new URL(origin).hostname,'127.0.0.1');
const sourceArchive=resolve(process.env.NOVA_GUIDE_SOURCE);
(async()=>{
 const profile=await fs.mkdtemp(join(tmpdir(),'nova-vocal-evaluation-'));
 const context=await chromium.launchPersistentContext(profile,{executablePath:process.env.CHROME_EXECUTABLE,args:['--no-sandbox']});
 try{
  await context.route('**/*',route=>route.request().url().startsWith(origin+'/')||route.request().url().startsWith('blob:')?route.continue():route.abort());
  const page=context.pages()[0];
  page.on('console',message=>console.log(message.text()));
  await page.goto(origin+'/music-studio.html');
  await page.waitForFunction(()=>MusicStudio.state.loaded);
  await page.evaluate(()=>{
   const input=document.createElement('input');input.id='evaluationArchive';input.type='file';document.body.append(input);
  });
  await page.locator('#evaluationArchive').setInputFiles(sourceArchive);
  const report=await page.evaluate(async()=>{
   const app=MusicStudio,repo=app.indexedDbRepository();
   app.setRepository(repo);
   const ok=result=>{if(!result?.ok)throw Error(result?.error||result?.message||JSON.stringify(result));return result};
   const imported=ok(await app.restoreLongWavArchive(document.querySelector('#evaluationArchive').files[0],{settings:false}));
   const p=imported.projects.find(project=>project.songTitle==='まがり角の星');
   const id=p.projectId;
   const melody=p.midiData.tracks.find(track=>track.id==='melody').notes;
   const lines=[
    ['verse','右へ左へ　地図は逆さま','み ぎ へ ひ だ り へ ち ず わ さ か さ ま'],
    ['pre','ポケットの星　ひとつ分の勇気','ぽ け っ と の ほ し ひ と つ ぶ ん の ゆ う き'],
    ['chorus','まがり角まで　せーので走れ','ま が り か ど ま で せ ー の で は し れ'],
    ['final','きらり　今日も私でいよう','き ら り きょ う も わ た し で い よ う']
   ];
   const sections=p.sections;
   const track=structuredClone(p.midiData.tracks.find(track=>track.id==='melody'));
   const pitches=[57,59,61,62,64,66,68,69,71,73,74,76,78,80];
   const priorTick=(section,i,total)=>{
    const bar=(section.startMeasure-1)*1920;
    const span=(section.endMeasure-section.startMeasure+1)*1920;
    const step=Math.min(480,Math.floor((span-240)/total/120)*120);
    return {tick:bar+i*step,step};
   };
   const notes=lines.flatMap(([label,,reading])=>{
    const section=sections.find(section=>section.id===label);
    const count=reading.split(' ').length;
    return Array.from({length:count},(_,i)=>{
     const {tick,step}=priorTick(section,i,count);
     const nearest=melody.reduce((best,note)=>Math.abs(note.startTick-tick)<Math.abs(best.startTick-tick)?note:best,melody[0]);
     const pitch=pitches.reduce((best,value)=>Math.abs(value-nearest.pitch)<Math.abs(best-nearest.pitch)?value:best,pitches[0]);
     return {id:'guide-'+label+'-'+i,pitch,startTick:tick,durationTicks:step-24,velocity:80};
    });
   });
   const chorus=notes.filter(note=>note.id.startsWith('guide-chorus-')).map(note=>({...note,id:note.id+'-harmony',pitch:pitches[Math.max(0,pitches.indexOf(note.pitch)-2)]}));
   const next=structuredClone(p);
   next.midiData.tracks.push({...track,id:'lead-guide',name:'Japanese lead guide',channel:5,notes},
    {...track,id:'harmony-guide',name:'Chorus harmony guide',channel:6,notes:chorus});
   await repo.put(next);
   await app.refresh();
   const latest=()=>app.state.projects.find(project=>project.projectId===id);
   const assignments=[
    ['lead-guide',lines.map(line=>line[1]).join(' '),lines.map(line=>line[2]).join(' '),notes.length],
    ['harmony-guide',lines[2][1],lines[2][2],chorus.length]
   ];
   const ids=[];
   for(const [trackId,text,reading,length] of assignments){
    app.lyricsEditor.projectId=id;
    app.lyricsEditor.preview=app.lyricsAssignmentPreview(latest(),{trackId,fromNote:1,toNote:length,text,reading});
    ok(await app.saveLyricsAssignment(id));
    const record=latest().syllableAssignments.find(item=>item.trackId===trackId);
    const voice=ok(await app.generateLocalScoreVocal(id,record.id));
    ids.push(voice.assetId);
    console.log(trackId+' generated');
   }
   const sourceNames=['piano','bass','drums'];
   const gains=[-10,-8,-7];
   const sourceIds=sourceNames.map(name=>latest().longWavAssets.find(a=>a.midiRender?.stemTrackId===name).id);
   const route=(assetId,role,gainDb,balance)=>({key:'wav:'+assetId,role,gainDb,balance,startSeconds:0,muted:false});
   const plan={format:'nova-final-export-plan-v1',includeMidi:true,targetLufs:-15,ceilingDb:-1,routes:[
    route(ids[0],'vocal',-1,0),route(ids[1],'vocal',-13,.22),...sourceIds.map((asset,i)=>route(asset,'instrument',gains[i],i===0?-.24:0))
   ]};
   const candidate=ok(await app.finalPreview(id,plan)).candidate;
   ok(await app.finalSave(id));
   const archive=await app.createLongWavArchive();
   const files=[
    ['Sinsy-Guide-Master.wav',candidate.files.find(f=>f.name==='Master.wav').blob],
    ['Sinsy-Guide-Song.mid',candidate.files.find(f=>f.name==='Song.mid').blob],
    ['Sinsy-Guide-Project.nova',archive],
    ['Sinsy-Lead.wav',(await app.vocalRender(id,ids[0])).blob],
    ['Sinsy-Chorus-Harmony.wav',(await app.vocalRender(id,ids[1])).blob]
   ];
   const result={notes:notes.length,harmonyNotes:chorus.length,files:[]};
   for(const [name,blob] of files){
    if(!blob?.size)throw Error('empty '+name);
    const item=document.createElement('a');
    item.id=name;item.href=URL.createObjectURL(blob);item.download=name;document.body.append(item);
    result.files.push([name,blob.size]);
   }
   return result;
  });
  for(const [name] of report.files){
   const download=page.waitForEvent('download');
   await page.locator('[id="'+name+'"]').evaluate(node=>node.click());
   await (await download).saveAs(join(directory,name));
  }
  console.log(JSON.stringify(report));
 }finally{
  await context.close();
  await fs.rm(profile,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1});
