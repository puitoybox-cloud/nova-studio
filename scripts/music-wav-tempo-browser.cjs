'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {createServer}=require('node:http');
const {readFileSync,writeFileSync}=require('node:fs');
const {basename,resolve,extname}=require('node:path');
const {chromium}=require('playwright');

const source='scripts/music-wav-tempo-browser.cjs';
const runtime=['music-studio.html','music-studio.js','music-studio-editor.js','music-studio-ai-composition.js','music-studio-ai-assistant-panel.js'];
const caseName='WAV tempo candidates include known musical pulse without changing project tempo';
const root=resolve(__dirname,'..');

function fixture(bpm,seconds,rate=22050,beatsPerBar=4,options={}){
  const frames=rate*seconds,period=60/bpm;
  const wav=Buffer.alloc(44+frames*2);
  wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
  wav.write('data',36);wav.writeUInt32LE(frames*2,40);
  if(!bpm)return wav;
  for(let i=0;i<frames;i++){
    const time=i/rate,beat=Math.floor(time/period),beatTime=time-beat*period;
    const afterChange=options.meterAt!=null&&beat>=options.meterAt;
    const meter=afterChange?3:beatsPerBar;
    const barBeat=(beat-(afterChange?options.meterAt:0))%meter;
    const accent=options.halfTime?(beat%2===0?1:.58):barBeat===0?1:.35;
    const kick=.55*accent*Math.sin(2*Math.PI*59*beatTime)*Math.exp(-beatTime*34);
    const note=[261.6,329.6,392,293.7][Math.floor(beat/beatsPerBar)%4];
    const chord=.15*Math.sin(2*Math.PI*note*time)+.08*Math.sin(2*Math.PI*note*1.5*time);
    const sectionGain=options.sectionAt==null?1:(time<options.sectionAt ? .16 : 1);
    wav.writeInt16LE(Math.round(32767*(kick+chord)*sectionGain),44+i*2);
  }
  return wav;
}
const hash=buffer=>createHash('sha256').update(buffer).digest('hex');

async function main(){
  const types={'.js':'text/javascript','.html':'text/html','.css':'text/css'};
  const server=createServer((req,res)=>{
    const file=resolve(root,'.'+new URL(req.url,'http://127.0.0.1').pathname);
    if(!file.startsWith(root+'/'))return res.writeHead(404).end();
    try{res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'});res.end(readFileSync(file))}
    catch{res.end()}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin=`http://127.0.0.1:${server.address().port}`;
  let browser;
  try{
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
    const page=await browser.newPage();
    await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    await page.goto(origin+'/music-studio.html');
    await page.waitForFunction(()=>MusicStudio?.state.loaded);
    await page.evaluate(async()=>{
      const app=MusicStudio,repo=app.indexedDbRepository();
      const project=app.makeProject({projectId:'tempo-check',projectName:'Tempo check',bpm:109,midiData:{tempo:109,tracks:[{id:'melody',part:'melody',notes:[]}]}});
      await repo.put(project);
      app.state.projects=[project];
      app.openWorkAction('assistant',project.projectId);
      MusicStudioAIAssistantPanel.setTab(project.projectId,'candidates');
    });
    const summary=page.getByText('音声のBPM候補',{exact:true});
    const input=page.getByLabel('BPMを調べるWAV');
    if(!await input.isVisible())await summary.click();
    const files=[...([72,96,132,158].map(bpm=>({name:`pulse-${bpm}.wav`,bpm,buffer:fixture(bpm,16)}))),
      {name:'waltz-96.wav',bpm:96,meter:'3/4',buffer:fixture(96,22,24000,3)},
      {name:'quadruple-120.wav',bpm:120,meter:'4/4',buffer:fixture(120,22,24000,4)},
      {name:'half-time-144.wav',bpm:144,top:true,buffer:fixture(144,20,24000,4,{halfTime:true})},
      {name:'meter-switch.wav',bpm:120,meterChange:16,buffer:fixture(120,34,24000,4,{meterAt:32})},
      {name:'section-switch.wav',bpm:120,section:10,buffer:fixture(120,22,24000,4,{sectionAt:10})},
      {name:'silent.wav',reason:'no-pulse',buffer:fixture(0,10)},
      {name:'short.wav',reason:'short',buffer:fixture(120,4)}];
    if(process.env.NOVA_TEMPO_REFERENCE){
      const path=process.env.NOVA_TEMPO_REFERENCE;
      files.push({name:basename(path),bpm:Number(process.env.NOVA_TEMPO_REFERENCE_BPM),meter:process.env.NOVA_TEMPO_REFERENCE_METER,reference:true,buffer:readFileSync(path)});
    }
    const snapshot=()=>page.evaluate(async()=>{
      const app=MusicStudio;
      return {
        midi:app.state.midiEditor.midiData,
        project:await app.indexedDbRepository().get('tempo-check')
      };
    });
    const original=await snapshot();
    const observed=[];
    for(const {name,bpm,meter,reason,reference,buffer,top,meterChange,section} of files){
      const input=page.getByLabel('BPMを調べるWAV');
      await input.setInputFiles({name,mimeType:'audio/wav',buffer});
      await page.waitForFunction(()=>MusicStudioAIAssistantPanel._states.get('tempo-check')?.tempoWavAnalysis!=null);
      const result=await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('tempo-check').tempoWavAnalysis);
      observed.push({name,bpm,meter,reason,expectedTop:top,expectedMeterChangeSeconds:meterChange,expectedSectionSeconds:section,reference,sha256:hash(buffer),result});
      if(bpm)assert.ok(result.candidates.some(c=>Math.abs(c.bpm-bpm)<=2),JSON.stringify({bpm,result}));
      else assert.deepEqual([result.reason,result.candidates],[reason,[]]);
      if(meter&&!reference)assert.equal(result.meters?.find(item=>Math.abs(item.bpm-bpm)<=2)?.meter,meter,JSON.stringify({name,result}));
      if(top)assert.ok(Math.abs(result.candidates[0].bpm-bpm)<=2,JSON.stringify(result));
      if(meterChange){
        assert.ok(result.meterChanges.some(item=>item.from==='4/4'&&item.to==='3/4'&&Math.abs(item.seconds-meterChange)<=4),JSON.stringify(result));
        assert.equal(await page.getByText('拍子の変化候補',{exact:true}).count(),1);
      }
      if(section){
        assert.ok(result.sections.some(item=>Math.abs(item.seconds-section)<=1),JSON.stringify(result));
        assert.equal(await page.getByText('セクション境界候補',{exact:true}).count(),1);
      }
      const meterRows=await page.locator('li').filter({hasText:/^[34]\/4（/}).allTextContents();
      for(const item of result.meters??[])assert.ok(meterRows.includes(item.meter+'（'+item.bpm+' BPM）'));
      assert.deepEqual(await snapshot(),original);
      const visible=await page.locator('li').filter({hasText:/ BPM$/}).allTextContents();
      for(const candidate of result.candidates)assert.ok(visible.includes(candidate.bpm+' BPM'));
    }
    // The suggestions are read-only until a second, explicit confirmation.
    const review=async(name,label,bar,text)=>{
      const {buffer}=files.find(f=>f.name===name);
      await page.getByLabel('BPMを調べるWAV').setInputFiles({name,mimeType:'audio/wav',buffer});
      await page.waitForFunction(()=>MusicStudioAIAssistantPanel._states.get('tempo-check')?.tempoWavAnalysis!=null);
      const field=page.locator('[data-wav-review]').filter({hasText:label}).first();
      await field.locator('input[type=number]').fill(String(bar));
      await field.locator('input[maxlength]').fill(text);
      await field.getByText('変更を確認').click();
      const approval=page.locator('.music-ai-approval');
      assert.equal(await approval.count(),1,await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('tempo-check').message));
      return approval;
    };
    assert.equal(await page.locator('[data-wav-review]').count(),0);
    const confirm=async approval=>approval.getByText('承認して実行').click();
    let approval=await review('waltz-96.wav','拍子',1,'3/4');
    await approval.getByText('取消').click();
    assert.deepEqual(await snapshot(),original);
    approval=await review('waltz-96.wav','拍子',1,'3/4');
    await page.locator('[data-wav-review] input[maxlength]').first().fill('6/8');
    await confirm(approval);
    assert.deepEqual(await snapshot(),original);
    approval=await review('waltz-96.wav','拍子',1,'3/4');
    await confirm(approval);
    const meter=await snapshot();
    assert.equal(meter.midi.timeSignature.numerator,3);
    assert.deepEqual(meter.project,original.project);
    assert.deepEqual(meter.midi.tracks,original.midi.tracks);
    assert.equal(meter.midi.tempo,109);
    await confirm(await review('meter-switch.wav','拍子',3,'4/4'));
    assert.deepEqual((await snapshot()).midi.timeSignatureMap,[{tick:2880,numerator:4,denominator:4}]);
    await confirm(await review('section-switch.wav','曲の区切り',3,'サビ'));
    const inspect=()=>page.evaluate(()=>{
      const app=MusicStudio,s=app.state.midiEditor,core=MusicStudioEditor,p=app.state.projects[0];
      const items=()=>core.projectSectionsSnapshot(s,p).items;
      const applied=items();core.undo(s);const undone=items();core.redo(s);return {applied,undone,redone:items()};
    });
    const {applied,undone,redone}=await inspect();
    assert.equal(applied[1].label,'サビ');
    assert.equal(applied[1].startTick,2880);
    assert.equal(applied[0].endTick,2880);
    assert.deepEqual(undone,[]);assert.deepEqual(applied,redone);
    const save=await page.evaluate(()=>MusicStudio.saveMidiEditor());
    assert.equal(save.ok,true,save.error);
    await page.reload();await page.waitForFunction(()=>MusicStudio.state.loaded);
    const reopened=await page.evaluate(()=>MusicStudio.indexedDbRepository().get('tempo-check'));
    assert.deepEqual(reopened.sections,applied);
    assert.equal(reopened.musicalSettings.timeSignature.numerator,3);
    assert.equal(reopened.midiData.timeSignatureMap[0].tick,2880);
    assert.deepEqual(reopened.midiData.tracks,original.midi.tracks);
    const report={date:new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo'}).format(new Date())+' JST',passed:files.length+1,failed:0,acceptedCases:[caseName,'Approved meter and section corrections survive Undo Redo and reopen','A consistent triple or quadruple accent yields a meter candidate without altering MIDI','A supported faster pulse stays above its half-time alias','Approximate meter transitions and sustained section contrast are visible without changing the stored project'],sourceHashes:{[source]:hash(readFileSync(resolve(root,source)))},runtimeHashes:Object.fromEntries(runtime.map(name=>[name,hash(readFileSync(resolve(root,name)))])),observed};
    if(process.env.NOVA_TEMPO_EVIDENCE)writeFileSync(process.env.NOVA_TEMPO_EVIDENCE,JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report,null,2));
  }finally{
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
}
main().catch(error=>{console.error(error);process.exitCode=1});
