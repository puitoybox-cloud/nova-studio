'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),profile=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'nova-handoff-'));
const errors=[],external=[];
let browser;
const server=http.createServer((req,res)=>{
  const file=new URL(req.url,'http://localhost').pathname.slice(1);
  if(!/^[\w.-]+\.(css|js|html)$/.test(file)||!fs.existsSync(path.join(root,file))){res.writeHead(404);return res.end()}
  res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');
  fs.createReadStream(path.join(root,file)).pipe(res);
});
(async()=>{try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  async function open(){
    browser=await chromium.launchPersistentContext(profile,{headless:true,executablePath:process.env.CHROME_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage']});
    const page=await browser.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror',e=>errors.push(e.message));
    await browser.route('**/*',r=>{
      if(r.request().url().startsWith(base+'/')||/^(blob:|data:)/.test(r.request().url()))return r.continue();
      external.push(r.request().url());return r.abort();
    });
    await page.goto(base+'/music-studio.html');
    await page.waitForFunction(()=>window.MusicStudio?.state.loaded);
    return page;
  }
  let page=await open();
  const id='flow-check',loc=name=>page.locator('#musicHandoff [data-'+name+']');
  const start=async()=>{await page.locator('.music-production-navigation button',{hasText:'Flow Music'}).click();await page.waitForSelector('#musicHandoff[open]')};
  await page.evaluate(async id=>{
    const a=MusicStudio,r=a.indexedDbRepository();a.setRepository(r);
    const p=a.makeProject({projectId:id,projectName:'<秘密の曲>',productionNotes:'秘密のメモ',bpm:120,midiData:{ppq:480,tracks:[{id:'piano',part:'melody',notes:[{id:'n',pitch:60,velocity:80,startTick:0,durationTicks:480}]}]}});
    await r.put(p);a.state.projects=[p];a.state.settings=a.defaultSettings();a.openMidiEditor(id);
  },id);
  await start();
  for(const width of [1440,820,390]){
    await page.setViewportSize({width,height:750});
    assert(await page.locator('#musicHandoff').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.getBoundingClientRect().right<=innerWidth));
  }
  assert.equal(await page.locator('#musicHandoff a').getAttribute('href'),'https://www.flowmusic.app/');
  assert.doesNotMatch(await loc('prompt').inputValue(),/秘密/);
  await browser.grantPermissions(['clipboard-read','clipboard-write'],{origin:base});
  await loc('task').selectOption('arrange');
  await loc('copy').click();
  await page.waitForFunction(()=>document.querySelector('#musicHandoff footer').textContent.includes('コピーしました'));
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),await loc('prompt').inputValue());
  await page.locator('#musicHandoff details').filter({has:page.locator('[data-save]')}).locator('summary').click();
  await loc('cost').fill('-1');await loc('save').click();
  assert.match(await loc('total').textContent(),/合計 0/);
  await loc('cost').fill('5');await loc('result').selectOption({label:'失敗'});await loc('save').click();
  await page.waitForFunction(()=>document.querySelector('#musicHandoff [data-total]').textContent.includes('合計 5'));
  await loc('provider').selectOption('NOVA');await loc('save').click();
  await page.waitForFunction(()=>document.querySelector('#musicHandoff [data-total]').textContent.includes('NOVA 1件'));
  assert.match(await loc('monthly').textContent(),/Flow Music.*失敗 1.*5 C/);
  await loc('scope').selectOption('all');
  assert.match(await loc('monthly').textContent(),/NOVA.*失敗 1.*0 C/);
  await loc('close').click();
  await page.setViewportSize({width:1180,height:820});
  await start();await loc('return').locator('summary').click();
  const wav=async n=>({name:'stem.wav',mimeType:'audio/wav',buffer:Buffer.from(await page.evaluate(n=>Array.from(new Uint8Array(MusicStudio.pcmEncodeWav({sampleRate:48000,channels:[Array.from({length:n},(_,i)=>.1*Math.sin(i*.1))]}))),n))});
  const first=await wav(4800),second=await wav(9600);
  await loc('wave').setInputFiles({...first,buffer:first.buffer.subarray(0,55)});
  await page.waitForFunction(()=>document.querySelector('#musicHandoff [data-info]').textContent.includes('読み込めない'));
  assert(await loc('add').isDisabled());
  await loc('original').setInputFiles(first);await loc('wave').setInputFiles(second);
  await page.waitForFunction(()=>!document.querySelector('#musicHandoff [data-add]').disabled);
  assert.match(await loc('info').textContent(),/異なります/);
  page.once('dialog',d=>d.dismiss());await loc('add').click();
  assert.equal(await page.evaluate(()=>MusicStudio.state.projects[0].pcmMix?.assets.length||0),0);
  await loc('wave').setInputFiles(first);
  await page.waitForFunction(()=>document.querySelector('#musicHandoff [data-info]').textContent.includes('一致'));
  assert.match(await loc('info').textContent(),/16 bit PCM/);
  await loc('part').fill('ピアノ');
  await loc('add').click();
  await page.waitForFunction(()=>MusicStudio.state.projects[0].pcmMix?.assets.length===1);
  await browser.close();page=await open();
  const stored=await page.evaluate(async id=>{
    const a=MusicStudio,r=a.indexedDbRepository();a.setRepository(r);await a.refresh();
    const p=await r.get(id);a.openMidiEditor(id);
    return [p.pcmMix.assets[0].name.includes('ピアノ'),p.pcmMix.assets[0].original.channels[0].length,p.productionNotes,p.midiData.tracks[0].notes[0].pitch];
  },id);
  assert.deepEqual(stored,[true,4800,'秘密のメモ',60]);
  await start();await page.waitForFunction(()=>document.querySelector('#musicHandoff [data-total]').textContent.includes('合計 5'));
  await loc('task').selectOption('lyrics');await loc('words').fill('あ');await loc('apply').click();
  await page.waitForSelector('#musicLyricsForm textarea[name=text]',{state:'attached'});
  assert.equal(await page.locator('#musicLyricsForm textarea[name=text]').inputValue(),'あ');
  assert.equal(await page.evaluate(()=>MusicStudio.state.projects[0].lyrics.versions.length),0);
  await browser.close();page=await open();
  const chord=await page.evaluate(async id=>{
    const a=MusicStudio,r=a.indexedDbRepository();a.setRepository(r);await a.refresh();a.openMidiEditor(id);
    const channel=Array.from({length:24000},(_,i)=>[60,64,67].reduce((v,p)=>v+.15*Math.sin(2*Math.PI*440*2**((p-69)/12)*i/48000),0));
    return Array.from(new Uint8Array(a.pcmEncodeWav({sampleRate:48000,channels:[channel]})));
  },id);
  const picker=page.locator('input[aria-label="端末内で採譜するWAV"]');
  await picker.waitFor({state:'attached'});
  page.once('dialog',d=>d.accept());
  await picker.setInputFiles({name:'chord.wav',mimeType:'audio/wav',buffer:Buffer.from(chord)});
  await page.waitForFunction(id=>MusicStudio.state.projects.some(p=>p.projectId!==id&&p.projectName.includes('chord')),id);
  await browser.close();page=await open();
  const persisted=await page.evaluate(async id=>{
    const a=MusicStudio,r=a.indexedDbRepository();a.setRepository(r);await a.refresh();
    const old=await r.get(id),song=a.state.projects.find(p=>p.projectId!==id&&p.projectName.includes('chord'));
    return [old.productionNotes,old.pcmMix.assets.length,song.midiData.tracks.flatMap(t=>t.notes.map(n=>n.pitch)).sort()];
  },id);
  assert.deepEqual(persisted,['秘密のメモ',1,[60,64,67]]);
  console.log('OK: offline WAV chord, confirmed MIDI in a separate song and Chromium restart');
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('OK: responsive handoff, clipboard, credits, PCM rejection, mismatch cancel, additive import, restart, draft lyrics, no external requests');
}finally{await browser?.close();server.close();fs.rmSync(profile,{recursive:true,force:true})}})().catch(e=>{console.error(e,errors,external);process.exitCode=1});
