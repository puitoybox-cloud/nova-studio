'use strict';
const assert=require('node:assert/strict');
const {mkdtemp,rm,mkdir,writeFile}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

const shortFixtures=[
  ['harbor','夜の港','よ る の み な と'],
  ['cat','きゃっと','きゃ っ と'],
  ['rain','雨が止む','あ め が や む'],
  ['coffee','コーヒー','こ ー ひ ー'],
  ['bridge','橋を渡る','は し を わ た る'],
  ['water','川の音','か わ の お と ~'],
];

const longFixtures=[16,32,64].map(length=>{
  const phrase='あ さ の ひ か り が ま ど に さ す か ぜ が ふ く'.split(' ');
  const tokens=Array.from({length},(_,i)=>phrase[i%phrase.length]);
  return ['long-'+length,tokens.join(''),tokens.join(' ')];
});
const fixtures=process.env.NOVA_FIXED_LYRICS_LONG==='1'?longFixtures:shortFixtures;

async function main(){
  const origin=new URL(process.env.NOVA_FIXED_LYRICS_ORIGIN).origin;
  assert.equal(new URL(origin).hostname,'127.0.0.1');
  const dir=await mkdtemp(join(tmpdir(),'nova-fixed-lyrics-'));
  const output=process.env.NOVA_FIXED_LYRICS_WAV_DIR;
  if(output)await mkdir(output,{recursive:true});
  let context;
  async function open(profile){
    context=await chromium.launchPersistentContext(join(dir,profile),{
      headless:true,executablePath:process.env.CHROME_EXECUTABLE});
    await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    const page=context.pages()[0];
    page.setDefaultTimeout(120000);
    await page.goto(origin+'/music-studio.html');
    await page.waitForFunction(()=>MusicStudio.state.loaded);
    return page;
  }
  const stored=(page,id)=>page.evaluate(id=>MusicStudio.indexedDbRepository().get(id),id);
  function captured(project){
    return {midi:project.midiData,lyrics:project.syllableAssignments,audio:project.longWavAssets||[]};
  }
  function withoutPitches(project){
    const value=captured(structuredClone(project));
    const record=value.lyrics[0], ids=new Set(record.assignments.map(row=>row.noteId));
    for(const track of value.midi.tracks)if(track.id===record.trackId){
      for(const note of track.notes)if(ids.has(note.id))delete note.pitch;
    }
    for(const row of record.assignments)delete row.pitch;
    return value;
  }
  const rows=[];
  try{
    let page=await open('source');
    for(const [index,[id,text,reading]] of fixtures.entries()){
      await page.evaluate(async ({id,text,reading,index})=>{
        const app=MusicStudio,repo=app.indexedDbRepository(),slots=reading.split(' ').length;
        const notes=Array.from({length:slots+2},(_,i)=>({id:'note-'+i,pitch:[62,65,67,69,67,65,64,62][(i+index)%8],startTick:i*240,durationTicks:200,velocity:76}));
        let p=app.makeProject({projectId:id,projectName:text,bpm:96,key:'Dm',
          midiData:{ppq:480,tempo:96,totalTick:Math.max(3840,(slots+2)*240),tracks:[{id:'lead',name:'Lead',part:'melody',channel:1,notes},
            {id:'bass',name:'Bass',part:'bass',channel:2,notes:[{id:'b1',pitch:43,startTick:0,durationTicks:480,velocity:70}]}]}});
        p=app.adoptLyricsAssignment(p,app.lyricsAssignmentPreview(p,{trackId:'lead',fromNote:2,toNote:slots+1,text,reading}));
        app.setRepository(repo);
        window.fixedLyricsTestRepository=repo;
        await repo.put(p);await app.refresh();app.openLyricsAssignment(id);
        const original=await app.generateLocalScoreVocal(id,p.syllableAssignments[0].id);
        if(!original.ok)throw Error(original.error);
      },{id,text,reading,index});
      await page.waitForURL('**/music-studio.html#music-studio/lyrics-notes/'+id);
      const before=await stored(page,id);
      // The production section is collapsed by default.
      const details=page.locator('details[data-score-return-key]').first();
      await details.locator(':scope > summary').click();
      const generate=page.getByRole('button',{name:'歌詞を固定して旋律候補を試聴'});
      for(let attempt=0;attempt<(index===0?2:1);attempt++){
        await generate.click();
        await page.waitForFunction(()=>MusicStudio.lyricsEditor.message!=='固定歌詞の旋律を生成しています。');
        assert.equal(await page.evaluate(()=>MusicStudio.lyricsEditor.message),'固定歌詞の旋律候補を比較試聴できます。');
        console.error('Ready',id,attempt);
        assert.equal(await page.locator('audio[aria-label$="の旋律歌唱"]').count(),2);
        assert.deepEqual(await stored(page,id),before);
        if(index===0&&attempt===0){
          await page.getByRole('button',{name:'旋律候補を取消'}).click();
          assert.deepEqual(await stored(page,id),before);
        }
      }
      const clips=await page.locator('audio[aria-label$="の旋律歌唱"]').evaluateAll(async nodes=>Promise.all(nodes.map(async node=>{
        const bytes=Uint8Array.from(atob(node.src.split(',')[1]),x=>x.charCodeAt(0));
        const hash=await crypto.subtle.digest('SHA-256',bytes);
        return {bytes:bytes.length,riff:String.fromCharCode(...bytes.slice(0,4)),
          sha256:Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')};
      })));
      assert.ok(clips.every(clip=>clip.bytes>44&&clip.riff==='RIFF'));
      assert.notEqual(clips[0].sha256,clips[1].sha256);
      if(output){
        const wavs=await page.locator('audio[aria-label$="の旋律歌唱"]').evaluateAll(nodes=>nodes.map(node=>node.src.split(',')[1]));
        for(const [i,side] of ['before','after'].entries())
          await writeFile(join(output,id+'-'+side+'.wav'),Buffer.from(wavs[i],'base64'));
      }
      if(index===0)await page.evaluate(()=>{
        const repo=window.fixedLyricsTestRepository,put=repo.compareAndPut;
        repo.compareAndPut=async function(...args){
          repo.compareAndPut=put;
          await put.apply(this,args);
          throw Error('Simulated lost notification after melody adoption commit');
        };
      });
      await page.getByRole('button',{name:'変更を承認して旋律を保存'}).click();
      await page.getByRole('status').filter({hasText:'固定歌詞の旋律を保存しました。'}).waitFor();
      const after=await stored(page,id);
      assert.deepEqual(withoutPitches(after),withoutPitches(before));
      assert.notDeepEqual(captured(after).midi,captured(before).midi);
      assert.equal(after.specialSaveReceipts.filter(r=>r.action==='checkpoint-adopt').length,1);
      assert.equal(after.songVersions.operations.length,1);
      const stale=await page.evaluate(({id,key})=>MusicStudio.saveFixedLyricMelody(id,key),{id,key:after.syllableAssignments[0].id});
      assert.equal(stale.ok,false);
      assert.deepEqual(await stored(page,id),after);
      for(const [direction,expected] of [[-1,before],[1,after]]){
        const stepped=await page.evaluate(({id,direction})=>MusicStudio.versionUndoRedo(id,direction),{id,direction});
        assert.equal(stepped.ok,true,stepped.error);
        assert.deepEqual(captured(await stored(page,id)),captured(expected));
      }
      const accepted=await page.evaluate(async ({id,key})=>{
        const app=MusicStudio,result=await app.generateLocalScoreVocal(id,key);
        if(!result.ok)throw Error(result.error);
        const blob=await app.pcmLoadLongWav(id,result.assetId);
        const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
        return {assetId:result.assetId,sha256:Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')};
      },{id,key:after.syllableAssignments[0].id});
      assert.equal(accepted.sha256,clips[1].sha256);
      const melody=project=>project.syllableAssignments[0].assignments.map(({pitch,startTick,durationTicks,token})=>({pitch,startTick,durationTicks,token}));
      rows.push({id,text,reading,before:melody(before),after:melody(after),notes:reading.split(' ').length,clips,accepted,expected:captured(await stored(page,id))});
    }
    const archivePath=join(dir,'fixed-lyrics.nova-wav-archive');
    const download=page.waitForEvent('download');
    await page.evaluate(async()=>{
      const archive=await MusicStudio.createLongWavArchive();
      const url=URL.createObjectURL(archive),link=document.createElement('a');
      link.href=url;link.download='fixed-lyrics.nova-wav-archive';link.click();
    });
    await (await download).saveAs(archivePath);
    await context.close();context=null;
    page=await open('source');
    for(const row of rows)assert.deepEqual(captured(await stored(page,row.id)),row.expected);
    await context.close();context=null;
    page=await open('restore');
    await page.evaluate(()=>{
      const input=document.createElement('input');
      input.type='file';input.id='fixed-lyrics-restore';document.body.append(input);
    });
    await page.locator('#fixed-lyrics-restore').setInputFiles(archivePath);
    const restored=await page.evaluate(async()=>{
      const file=document.getElementById('fixed-lyrics-restore').files[0];
      const result=await MusicStudio.restoreLongWavArchive(file,{settings:false});
      if(!result.ok)throw Error(result.error);
      return result.projects;
    });
    for(const row of rows){
      const p=restored.find(p=>p.productionHistory.at(-1)?.sourceProjectId===row.id);
      // Archive restoration intentionally gives the audio blobs fresh IDs.
      const comparable=value=>({...value,audio:value.audio.map(({id,...asset})=>asset)});
      assert.deepEqual(comparable(captured(p)),comparable(row.expected));
      const restoredHashes=await page.evaluate(async ({id,assetIds})=>{
        return Promise.all(assetIds.map(async assetId=>{
          const blob=await MusicStudio.pcmLoadLongWav(id,assetId);
          const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
          return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
        }));
      },{id:p.projectId,assetIds:p.longWavAssets.map(asset=>asset.id)});
      assert.deepEqual(restoredHashes,[row.clips[0].sha256,row.accepted.sha256]);
    }
    console.log(JSON.stringify({model:'SkyTNT TV2O Medium',singer:'Sinsy 0.92',rows:rows.map(({expected,...row})=>row),
      cancellation:true,lostNotificationRecovered:true,undoRedo:true,restart:true,archive:true,restoredWavHashes:true}));
  }finally{
    await context?.close();
    await rm(dir,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
