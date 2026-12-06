'use strict';
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {readFileSync,mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {resolve,extname,join,sep}=require('node:path');
const {chromium}=require('playwright');

const root=resolve(__dirname,'..');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const projectId='rain-lyrics';
const idPath='#music-studio/lyrics-notes/'+projectId;
const singerPort=process.env.NOVA_TEST_SINGER_PORT;
const plannerPort=process.env.NOVA_TEST_PLANNER_PORT;
const longProjectId='long-lyrics';
const referencePhrases=['そらをみる','かぜがふく','ひかりをおう','みらいへはしる','ゆめをかなえる'];

async function main(){
  const server=createServer((req,res)=>{
    const path=resolve(root,'.'+new URL(req.url,'http://127.0.0.1').pathname);
    if(!path.startsWith(root+sep))return res.writeHead(404).end();
    try{res.setHeader('Content-Type',types[extname(path)]||'application/octet-stream');res.end(readFileSync(path));}
    catch{res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const profile=mkdtempSync(join(tmpdir(),'nova-lyrics-model-'));
  let browser;
  let calls=0;
  const sung=[];
  const longRequests=[];
  const longResponses=[];
  async function open(hash=idPath){
    browser=await chromium.launchPersistentContext(profile,{headless:true,executablePath:process.env.CHROME_EXECUTABLE});
    await browser.route('**/*',async route=>{
      const url=route.request().url();
      if(!url.startsWith(origin+'/'))return route.abort();
      if(url===origin+'/__nova_generation/status')return route.fulfill({json:{planner:true,singer:Boolean(singerPort),token:'fixture-token'}});
      if(url===origin+'/__nova_generation/sing'&&singerPort){
        const singer='http://127.0.0.1:'+singerPort;
        const status=await (await fetch(singer+'/__nova_generation/status')).json();
        const body=route.request().postDataJSON();
        const response=await fetch(singer+'/__nova_generation/sing',{method:'POST',headers:{
          Origin:singer,'Content-Type':'application/json','X-Nova-Generation':status.token
        },body:JSON.stringify(body)});
        const result=await response.json();
        if(response.ok){
          const wav=Buffer.from(result.wavBase64,'base64');
          assert.equal(wav.toString('ascii',0,4),'RIFF');
          assert.ok(wav.length>44);
          sung.push({wav,score:body.scoreXML});
        }
        return route.fulfill({status:response.status,json:result});
      }
      if(url!==origin+'/__nova_generation/lyrics')return route.continue();
      assert.equal(route.request().headers()['x-nova-generation'],'fixture-token');
      const body=route.request().postDataJSON();
      if(body.instruction==='旅立ちから夢に向かう歌'){
        const index=longRequests.length;
        longRequests.push(body);
        let result;
        if(plannerPort){
          const host='http://127.0.0.1:'+plannerPort;
          const status=await (await fetch(host+'/__nova_generation/status')).json();
          const response=await fetch(host+'/__nova_generation/lyrics',{method:'POST',headers:{
            Origin:host,'Content-Type':'application/json','X-Nova-Generation':status.token
          },body:JSON.stringify(body)});
          result=await response.json();
          if(!response.ok)return route.fulfill({status:response.status,json:result});
        }else{
          const phrase=referencePhrases[index];
          const tokens=Array.from(phrase);
          while(tokens.length<body.slots)tokens.push('~');
          result={draft:{text:phrase,tokens},model:'test-fixture',provider:'loopback'};
        }
        longResponses.push(result.draft.text);
        return route.fulfill({json:result});
      }
      assert.deepEqual(route.request().postDataJSON(),{instruction:'旅立ちの情景にする',source:'白い',slots:2,requiredReading:'そら'});
      calls++;
      const invalid=calls===2;
      return route.fulfill({json:{draft:{text:'そら',tokens:invalid?['そ']:['そ','ら']},model:'test-fixture',provider:'loopback'}});
    });
    const page=browser.pages()[0];
    await page.goto(origin+'/music-studio.html'+hash);
    await page.waitForFunction(()=>MusicStudio?.state.loaded);
    return page;
  }
  const stored=page=>page.evaluate(id=>MusicStudio.indexedDbRepository().get(id),projectId);
  const request=page=>page.getByRole('button',{name:'端末内AIで歌詞候補を作成',exact:true}).click();
  try{
    let page=await open();
    await page.evaluate(async id=>{
      const app=MusicStudio,repo=app.indexedDbRepository();
      let project=app.makeProject({projectId:id,projectName:'雨のあと',midiData:{ppq:480,tracks:[{
        id:'lead',part:'melody',notes:[60,62,64,67].map((pitch,i)=>({id:'note-'+i,pitch,startTick:i*480,durationTicks:360,velocity:73}))
      }]}});
      project=app.adoptLyricsAssignment(project,app.lyricsAssignmentPreview(project,{trackId:'lead',fromNote:1,toNote:4,text:'白い雲',reading:'し ろ く も'}));
      await repo.put(project);
    },projectId);
    await page.reload();
    await page.locator('#musicLyricsForm').waitFor();
    const before=await stored(page);
    await page.selectOption('[name=trackId]','lead');
    await page.fill('[name=toNote]','2');
    await page.fill('[name=text]','白い');
    await page.fill('[name=reading]','し ろ');
    const apply=page.getByRole('button',{name:'Apply / Save（採用・保存）',exact:true});
    await page.getByRole('button',{name:'Preview（割付を確認）',exact:true}).click();
    await apply.waitFor();
    await page.fill('[name=lyricsInstruction]','旅立ちの情景にする');
    await page.fill('[name=requiredReading]','そら');
    await request(page);
    await page.getByRole('status').filter({hasText:/AI歌詞候補を(?:作成しました|作成できません)/}).waitFor();
    await page.getByRole('button',{name:'Apply / Save（採用・保存）',exact:true}).waitFor();
    assert.deepEqual(await stored(page),before);
    if(singerPort){
      await page.getByRole('button',{name:'Sinsyで修正前後を試聴'}).click();
      await page.locator('audio[aria-label="変更後の歌声"]').waitFor();
      assert.equal(sung.length,2);
      assert.match(sung[0].score,/<text>し<\/text>/);
      assert.match(sung[1].score,/<text>そ<\/text>/);
      assert.doesNotMatch(sung[0].score,/<text>く<\/text>/);
      assert.notDeepEqual(sung[0].wav,sung[1].wav);
      assert.deepEqual(await stored(page),before);
    }
    const edited=await page.evaluate(id=>MusicStudio.editLyricsNoteToken(id,0,'か'),projectId);
    assert.equal(edited.ok,true,edited.error);
    const refused=await page.evaluate(id=>MusicStudio.saveLyricsAssignment(id),projectId);
    assert.match(refused.error,/指定した必須の読みが変更されています/);
    assert.deepEqual(await stored(page),before);
    await page.getByRole('button',{name:'AI歌詞候補を取消',exact:true}).click();
    assert.equal(await page.locator('audio[aria-label="変更後の歌声"]').count(),0);
    assert.equal(await page.locator('[name=text]').inputValue(),'白い');
    await apply.waitFor();
    assert.equal(await page.locator('[name=reading]').inputValue(),'し ろ');
    assert.deepEqual(await stored(page),before);
    await request(page);
    await page.getByRole('status').filter({hasText:/AI歌詞候補を(?:作成しました|作成できません)/}).waitFor();
    await page.getByRole('status').filter({hasText:'AI歌詞候補を作成できません'}).waitFor();
    assert.deepEqual(await stored(page),before);
    await apply.waitFor();
    await request(page);
    await page.getByRole('status').filter({hasText:/AI歌詞候補を(?:作成しました|作成できません)/}).waitFor();
    await apply.click();
    await page.getByRole('status').filter({hasText:'歌詞の音符割付を保存しました'}).waitFor();
    const after=await stored(page);
    assert.deepEqual(after.midiData,before.midiData);
    assert.deepEqual(after.syllableAssignments[0].assignments,before.syllableAssignments[0].assignments.slice(2));
    assert.deepEqual(after.syllableAssignments[1].assignments.map(note=>note.token),['そ','ら']);
    assert.equal(after.productionHistory.at(-1).type,'lyrics-assignment-reconcile');
    await browser.close();browser=null;
    page=await open();
    await page.locator('#musicLyricsForm').waitFor();
    assert.deepEqual(await stored(page),after);
    assert.equal(calls,3);
    await page.evaluate(id=>{
      const app=MusicStudio,repo=app.indexedDbRepository();
      return repo.put(app.makeProject({
        projectId:id,projectName:'旅立ちの歌',
        sections:[
          {id:'pre',label:'Bメロ',startMeasure:1,endMeasure:4},
          {id:'chorus',label:'サビ',startMeasure:5,endMeasure:11}
        ],
        midiData:{ppq:480,editor:{measureCount:11},tracks:[{id:'lead',part:'melody',
          notes:Array.from({length:84},(_,index)=>({id:'long-note-'+index,pitch:60+index%5,
            startTick:index*240,durationTicks:180,velocity:73}))}]}
      }));
    },longProjectId);
    const longHash='#music-studio/lyrics-notes/'+longProjectId;
    await page.goto(origin+'/music-studio.html'+longHash);
    await page.reload();
    await page.locator('#musicLyricsForm').waitFor();
    await page.selectOption('[name=trackId]','lead');
    await page.fill('[name=fromNote]','1');
    await page.fill('[name=toNote]','84');
    await page.fill('[name=lyricsInstruction]','旅立ちから夢に向かう歌');
    const storedLong=page=>page.evaluate(id=>MusicStudio.indexedDbRepository().get(id),longProjectId);
    const longBefore=await storedLong(page);
    assert.equal(await page.evaluate(id=>MusicStudio.previewModelLyrics(id),longProjectId),true,
      await page.getByRole('status').allTextContents());
    assert.deepEqual(await storedLong(page),longBefore);
    assert.deepEqual(longRequests.map(body=>[body.slots,body.context.section,body.context.position]),
      [[16,'Bメロ','1/5'],[16,'Bメロ','2/5'],[16,'サビ','3/5'],[16,'サビ','4/5'],[20,'サビ','5/5']]);
    assert.deepEqual(longRequests.map(body=>body.context.previousLyrics),
      longRequests.map((_,i)=>longResponses.slice(Math.max(0,i-2),i).join(' ')));
    await page.getByRole('button',{name:'Apply / Save（採用・保存）',exact:true}).click();
    await page.getByRole('status').filter({hasText:'歌詞の音符割付を保存しました'}).waitFor();
    const longAfter=await storedLong(page);
    assert.deepEqual(longAfter.midiData,longBefore.midiData);
    assert.equal(longAfter.syllableAssignments[0].assignments.length,84);
    assert.equal(longAfter.syllableAssignments[0].text,longResponses.join('\n'));
    await browser.close();browser=null;
    page=await open(longHash);
    assert.deepEqual(await storedLong(page),longAfter);
    console.log(JSON.stringify({longLyricsNotes:84,sections:longRequests.map(body=>body.context.section),
      longLyricsPlanner:plannerPort?'real':'fixture',longLyricsPhrases:longResponses,fullRestart:true}));
    console.log(JSON.stringify({fixtureModel:true,actualSinsyComparisons:sung.length,requests:calls,invalidTokensRejected:true,cancelUnchanged:true,previousPreviewRestored:true,midiUnchanged:true,outsideNotesAndReadingsUnchanged:true,fullRestart:true}));
  }finally{
    await browser?.close();
    rmSync(profile,{recursive:true,force:true});
    await new Promise(resolve=>server.close(resolve));
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
