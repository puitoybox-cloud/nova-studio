'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {createServer}=require('node:http');
const {readFileSync,writeFileSync}=require('node:fs');
const {basename,resolve,extname}=require('node:path');
const {chromium}=require('playwright');

const source='scripts/music-wav-key-browser.cjs';
const runtime=['music-studio.html','music-studio.js','music-studio-ai-composition.js','music-studio-ai-assistant-panel.js'];
const caseName='WAV key candidates include labeled major and minor and leave project and audio intact';
const root=resolve(__dirname,'..');

function fixture(root,minor,mixed,flat=false){
  const rate=24000,frames=rate*16;
  const wav=Buffer.alloc(44+frames*2);
  wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
  wav.write('data',36);wav.writeUInt32LE(frames*2,40);
  const third=minor?3:4;
  const melody=flat?[0]:[0,2,third,5,7,minor?8:9,minor?10:11,7,third,2,0,0,0];
  const chords=[[0,third,7],[5,minor?8:9,12],[7,minor?10:11,14],[0,third,7]];
  for(let i=0;i<frames;i++){
    const time=i/rate;
    const wave=pitch=>Math.sin(2*Math.PI*440*2**((pitch-69)/12)*time);
    const note=root+melody[Math.min(Math.floor(time),melody.length-1)];
    const chord=chords[Math.floor(time/4)];
    const sample=.3*wave(note)+(mixed?.12*chord.reduce((sum,pc)=>sum+wave(root+pc-12),0):0);
    wav.writeInt16LE(Math.round(sample*32767),44+i*2);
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
    const summary=page.getByText('音声の調・音階候補',{exact:true});
    const input=page.getByLabel('調を調べるWAV');
    if(!await input.isVisible())await summary.click();
    const files=[
      {name:'C-major-single.wav',key:'C',scale:'major',buffer:fixture(60,false,false)},
      {name:'D-minor-single.wav',key:'D',scale:'minor',buffer:fixture(62,true,false)},
      {name:'E-flat-major-mixed.wav',key:'Eb',scale:'major',buffer:fixture(63,false,true)},
      {name:'B-minor-mixed.wav',key:'B',scale:'minor',buffer:fixture(59,true,true)},
      {name:'single-pitch.wav',status:'insufficient',buffer:fixture(60,false,false,true)}
    ];
    if(process.env.NOVA_KEY_REFERENCE){
      files.push({name:basename(process.env.NOVA_KEY_REFERENCE),key:process.env.NOVA_KEY_REFERENCE_TONIC,scale:process.env.NOVA_KEY_REFERENCE_SCALE,buffer:readFileSync(process.env.NOVA_KEY_REFERENCE)});
    }
    const before=await page.evaluate(async()=>JSON.stringify(await MusicStudio.indexedDbRepository().get('tempo-check')));
    const observed=[];
    for(const {name,key,scale,status,buffer} of files){
      const input=page.getByLabel('調を調べるWAV');
      await input.setInputFiles({name,mimeType:'audio/wav',buffer});
      await page.waitForFunction(()=>MusicStudioAIAssistantPanel._states.get('tempo-check')?.keyWavAnalysis!=null);
      const result=await page.evaluate(()=>MusicStudioAIAssistantPanel._states.get('tempo-check').keyWavAnalysis);
      observed.push({name,key,scale,status,sha256:hash(buffer),result});
      if(key)assert.deepEqual([result.candidates[0]?.key,result.candidates[0]?.scale],[key,scale],JSON.stringify({name,result}));
      if(status)assert.equal(result.status,status,JSON.stringify({name,result}));
      assert.equal(await page.evaluate(async()=>JSON.stringify(await MusicStudio.indexedDbRepository().get('tempo-check'))),before);
      assert.equal(await page.evaluate(()=>MusicStudio.state.midiEditor.midiData.tempo),109);
      if(result.candidates.length){
        const visible=await page.locator('li').filter({hasText:/ [長短]調$/}).allTextContents();
        for(const candidate of result.candidates)assert.ok(visible.includes(candidate.key+(candidate.scale==='major'?' 長調':' 短調')));
      }
    }
    const report={date:'2026-11-29 JST',passed:files.length,failed:0,acceptedCases:[caseName],sourceHashes:{[source]:hash(readFileSync(resolve(root,source)))},runtimeHashes:Object.fromEntries(runtime.map(name=>[name,hash(readFileSync(resolve(root,name)))])),observed};
    if(process.env.NOVA_KEY_EVIDENCE)writeFileSync(process.env.NOVA_KEY_EVIDENCE,JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report,null,2));
  }finally{
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
}
main().catch(error=>{console.error(error);process.exitCode=1});
