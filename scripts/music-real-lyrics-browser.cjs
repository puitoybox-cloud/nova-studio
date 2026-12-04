'use strict';
const assert=require('node:assert/strict');
const {mkdtemp,rm,writeFile}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

// Independent inputs for the six-pair gate. Model response validity and
// application integrity are measured here; pronunciation/accent needs review.
const cases=[
  {id:'port',instruction:'夜明けの港で船を見送る歌詞。港の読みはみなと。',source:'',slots:7},
  {id:'cat',instruction:'元の歌詞の季節を冬に変え、きゃの拗音を含める。',source:'夏の子猫',slots:8},
  {id:'rain',instruction:'雨上がりに走る情景を短く。促音を含める。',source:'',slots:6},
  {id:'lamp',instruction:'夕暮れの灯りを表す歌詞。コーヒーという語をかなで読む。',source:'',slots:9},
  {id:'hill',instruction:'別れの情景から再会の情景に直す。',source:'また会う日まで',slots:5},
  {id:'water',instruction:'節の最後を閉じる言葉。川の流れを題材にする。',source:'',slots:10}
];

async function main(){
  const base=new URL(process.env.NOVA_LYRICS_ORIGIN||'http://127.0.0.1:8878');
  assert.equal(base.hostname,'127.0.0.1');
  const profile=await mkdtemp(join(tmpdir(),'nova-real-lyrics-'));
  let context;
  async function open(){
    context=await chromium.launchPersistentContext(profile,{headless:true,executablePath:process.env.CHROME_EXECUTABLE});
    await context.route('**/*',r=>r.request().url().startsWith(base.origin+'/')?r.continue():r.abort());
    const page=context.pages()[0];
    page.setDefaultTimeout(55000);
    await page.goto(new URL('/music-studio.html',base).href);
    await page.waitForFunction(()=>MusicStudio?.state.loaded);
    return page;
  }
  const rows=[];
  try{
    let page=await open();
    for(const fixture of cases){
      const before=await page.evaluate(async fixture=>{
        const app=MusicStudio,repo=app.indexedDbRepository();
        const motif=[65,67,69,72,69,67,64,65,67,65,64,62];
        const notes=motif.slice(0,fixture.slots+2).map((pitch,i)=>({
          id:'lead-'+i,pitch,startTick:i*480,durationTicks:420,velocity:75
        }));
        let p=app.makeProject({projectId:fixture.id,projectName:fixture.id,bpm:96,midiData:{
          ppq:480,tempo:96,editor:{measureCount:4},tracks:[{id:'lead',part:'melody',notes}]
        }});
        p=app.adoptLyricsAssignment(p,app.lyricsAssignmentPreview(p,{trackId:'lead',fromNote:1,toNote:notes.length,
          text:'あ'.repeat(notes.length),reading:notes.map(()=> 'あ').join(' ')}));
        await repo.put(p);app.state.projects=[...app.state.projects,p];
        if(!app.openLyricsAssignment(fixture.id))throw Error('could not open lyrics');
        return p;
      },fixture);
      await page.waitForURL('**/music-studio.html#music-studio/lyrics-notes/'+fixture.id);
      await page.selectOption('[name=trackId]','lead');
      await page.fill('[name=fromNote]','2');
      await page.fill('[name=toNote]',String(fixture.slots+1));
      await page.fill('[name=text]',fixture.source);
      await page.fill('[name=lyricsInstruction]',fixture.instruction);
      const started=performance.now();
      await page.getByRole('button',{name:'端末内AIで歌詞候補を作成'}).click();
      const outcome=page.getByRole('status').filter({hasText:/AI歌詞候補を(?:作成しました|作成できません)/});
      const message=await outcome.textContent();
      const elapsedMs=Math.round(performance.now()-started);
      const read=()=>page.evaluate(id=>MusicStudio.indexedDbRepository().get(id),fixture.id);
      assert.deepEqual(await read(),before);
      if(message.includes('作成できません')){
        rows.push({id:fixture.id,slots:fixture.slots,elapsedMs,valid:false,error:message});
        await context.close();context=null;
        page=await open();
        continue;
      }
      await page.getByRole('button',{name:'Sinsyで修正前後を試聴'}).click();
      const auditionStatus=page.getByRole('status').filter({hasText:/修正前後の歌声を試聴できます|試聴を生成できません/});
      const auditionMessage=await auditionStatus.textContent();
      const comparison=await page.locator('audio[aria-label$="の歌声"]').evaluateAll(async nodes=>{
        return Promise.all(nodes.map(async node=>{
          const audio=Uint8Array.from(atob(node.src.split(',')[1]),c=>c.charCodeAt(0));
          const digest=await crypto.subtle.digest('SHA-256',audio);
          return {bytes:audio.byteLength,sha256:Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')};
        }));
      });
      assert.deepEqual(await read(),before);
      await page.getByRole('button',{name:'Apply / Save（採用・保存）',exact:true}).click();
      await page.getByRole('status').filter({hasText:'歌詞の音符割付を保存しました'}).waitFor();
      const after=await read(),record=after.syllableAssignments.at(-1);
      assert.deepEqual(after.midiData,before.midiData);
      assert.deepEqual(after.syllableAssignments.slice(0,-1).flatMap(r=>r.assignments),
        [before.syllableAssignments[0].assignments[0],before.syllableAssignments[0].assignments.at(-1)]);
      const vocal=await page.evaluate(async ({id,recordId})=>{
        const app=MusicStudio,result=await app.generateLocalScoreVocal(id,recordId);
        if(!result.ok)return {ok:false,error:result.error};
        const blob=await app.pcmLoadLongWav(id,result.assetId);
        let peak=0;
        for await(const pcm of app.pcmDecodeWavStream(blob)){
          for(const channel of pcm.channels)for(const sample of channel)peak=Math.max(peak,Math.abs(sample));
        }
        const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
        return {ok:peak>.001,assetId:result.assetId,peak,bytes:blob.size,hash};
      },{id:fixture.id,recordId:record.id});
      rows.push({id:fixture.id,slots:fixture.slots,elapsedMs,valid:true,text:record.text,reading:record.reading,midiAndOutsideUnchanged:true,auditionMessage,comparison,vocal});
    }
    await context.close();context=null;
    page=await open();
    const projects=await page.evaluate(()=>MusicStudio.indexedDbRepository().list());
    for(const row of rows.filter(r=>r.valid)){
      const p=projects.find(p=>p.projectId===row.id);
      assert.equal(p.syllableAssignments.at(-1).reading,row.reading);
      row.reopened=true;
    }
    const audibles=rows.filter(row=>row.vocal?.ok);
    if(audibles.length){
      const restored=await page.evaluate(async ids=>{
        const app=MusicStudio,archive=await app.createLongWavArchive();
        const result=await app.restoreLongWavArchive(archive,{settings:false});
        if(!result.ok) throw Error(result.error);
        return Promise.all(ids.map(async id=>{
          const copy=result.projects.find(p=>p.productionHistory.at(-1)?.sourceProjectId===id);
          const asset=copy.longWavAssets.find(asset=>asset.vocalTake);
          const audio=await app.pcmLoadLongWav(copy.projectId,asset.id);
          const bytes=await crypto.subtle.digest('SHA-256',await audio.arrayBuffer());
          return {id,reading:copy.syllableAssignments.at(-1).reading,
            hash:Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')};
        }));
      },audibles.map(row=>row.id));
      for(const row of audibles){
        const copy=restored.find(item=>item.id===row.id);
        assert.equal(copy.hash,row.vocal.hash);
        assert.equal(copy.reading,row.reading);
        row.archiveRestored=true;
      }
    }
    const report={date:new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date())+' JST',cases:rows.length,validDrafts:rows.filter(r=>r.valid).length,
      audibleSinsy:rows.filter(r=>r.vocal?.ok).length,accentReviewed:false,archiveCompared:audibles.length,rows};
    if(process.env.NOVA_REAL_LYRICS_EVIDENCE)await writeFile(process.env.NOVA_REAL_LYRICS_EVIDENCE,JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report,null,2));
  }finally{
    await context?.close();
    await rm(profile,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
