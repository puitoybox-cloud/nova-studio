// Real browser checks for shared production navigation; no physical-device claim.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const server=http.createServer((req,res)=>{const file=path.resolve(root,new URL(req.url,'http://localhost').pathname.slice(1)||'music-studio.html');if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'application/octet-stream');fs.createReadStream(file).pipe(res)});
(async()=>{let browser;try{await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});const report=[];
for(const width of [1440,1180,820,390]){const context=await browser.newContext({viewport:{width,height:820},hasTouch:width===1180}),page=await context.newPage(),errors=[],external=[];page.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text())});page.on('pageerror',e=>errors.push(e.message));await context.route('**/*',r=>{if(r.request().url().startsWith(base+'/')||/^(data:|blob:)/.test(r.request().url()))return r.continue();external.push(r.request().url());return r.abort()});await page.goto(base+'/music-studio.html');await page.waitForFunction(()=>MusicStudio.state.loaded);await page.evaluate(async()=>{const a=MusicStudio,p=a.makeProject({projectId:'production-tabs',projectName:'制作画面切替',midiData:{ppq:480,tempo:72,editor:{measureCount:24},tracks:[{id:'melody',part:'melody',notes:[{id:'n',pitch:60,startTick:0,durationTicks:480,velocity:80}]},{id:'piano',name:'Piano',roleAssignment:'piano',trackType:'midi-melodic',notes:[{id:'p',pitch:67,startTick:0,durationTicks:480,velocity:80}]}]}});await a.indexedDbRepository().put(p);a.state.projects=[p];a.openWorkAction('midi',p.projectId)});await page.waitForSelector('.music-production-navigation');const screens=[];
await page.locator('.music-editor-tools-panel > summary').click();
for(const [index,name]of ['midi-editor','ai-editor','lyrics-notes','vocal','mixing-workspace','mixing-master','mixing-long-master','mixing-export'].entries()){if(name==='mixing-export'){
  await page.locator('.music-editor-export-menu > summary').click();
  await page.locator('[data-export-workspace]').click();
}else await page.locator('.music-production-navigation button').nth(index).click();await page.waitForFunction(route=>location.hash===`#music-studio/${route}/production-tabs`,name);await page.waitForTimeout(100);assert.equal(await page.locator('.music-production-navigation [aria-current="page"],.music-editor-export-menu > summary[aria-current="page"]').count(),1);
// Keep the seven routes in order. The extra handoff opens a dialog on the current route.
const navigation=page.locator('.music-production-navigation');
const modes=['MIDI','AI','Lyrics','Vocal','Mix','Mastering','Long WAV'];
assert.deepEqual(await navigation.locator(':scope > button').allTextContents(),[...modes,'Flow Music']);
assert.deepEqual(await navigation.locator(':scope > button:not([aria-haspopup])').allTextContents(),modes);
const handoff=navigation.locator(':scope > button[aria-haspopup="dialog"]');
assert.equal(await handoff.count(),1);
assert.equal(await handoff.textContent(),'Flow Music');
assert.equal(await handoff.getAttribute('aria-current'),null);
await handoff.click();
const modal=page.locator('#musicHandoff[open]');
await modal.waitFor({state:'visible'});
assert.equal(await modal.locator('[data-song]').textContent(),'制作画面切替');
await modal.locator('[data-close]').click();
await modal.waitFor({state:'detached'});
assert.equal(await page.evaluate(()=>location.hash),`#music-studio/${name}/production-tabs`);
assert.equal(await page.locator('.music-editor-topbar > .music-editor-import-menu + .music-editor-export-menu').count(),1);
assert.equal(await page.locator('.music-editor-import [onclick*="performMidiExport"]').count(),0);
assert.equal(await page.locator('.music-editor-export input[type=file]').count(),0);if(name==='midi-editor'){
  const positions=await page.evaluate(()=>['.music-editor-chrome','.music-production-navigation','.music-editor-layout','.music-production-transport','.music-part-tabs','.music-editor-tools-panel','.music-workspace','.music-production-guide'].map(selector=>document.querySelector(selector).getBoundingClientRect().top));
  assert.deepEqual(positions,[...positions].sort((a,b)=>a-b));
  assert.equal(await navigation.locator(':scope > button').count(),8);
  assert.equal(await page.locator('.music-ai-panel').count(),0);
  const geometry=()=>page.locator('.music-production-navigation').boundingBox();
  const initial=await geometry();
  const tracks=page.locator('.music-part-tab-list [aria-pressed].music-part-tab');
  assert.equal(await tracks.count(),4);
  for(let track=0;track<await tracks.count();track++){
    await tracks.nth(track).click();
    assert.deepEqual(await geometry(),initial);
    if(width===1440)await page.screenshot({path:`verification/music-production-track-${track}.png`});
  }
  await tracks.first().click();
}if(name==='lyrics-notes'){
  const form=page.locator('#musicLyricsForm');
  await form.locator('[name="trackId"]').selectOption('melody');
  await form.locator('[name="text"]').fill('あ');
  await form.locator('[name="reading"]').fill('あ');
  await form.getByRole('button',{name:'Preview（割付を確認）'}).click();
  assert.equal(await page.evaluate(async()=>(await MusicStudio.prepareForShutdown()).reason),'unadopted-input-pending');
  await page.locator('.music-mode-close').click();
  assert.equal(await page.evaluate(()=>location.hash),'#music-studio/lyrics-notes/production-tabs');
  await form.getByRole('button',{name:'Cancel（未保存の割付を取消）'}).click();
  assert.equal(await page.evaluate(async()=>(await MusicStudio.prepareForShutdown()).ok),true);
  await page.evaluate(()=>MusicStudio.clearNotice());
  assert.equal(await page.evaluate(async()=>(await MusicStudio.indexedDbRepository().get('production-tabs')).syllableAssignments.length),0);
  // Simulate a slow durable save finishing while the user clicks the Vocal tab.
  await page.evaluate(()=>{
    const app=MusicStudio,repo=app.indexedDbRepository(),write=repo.compareAndPut.bind(repo);
    repo.compareAndPut=async(...args)=>{
      await new Promise(resolve=>{window.releaseNavigationSave=resolve});
      repo.compareAndPut=write;
      return write(...args);
    };
    app.setRepository(repo);
    app.editorAddNote();
  });
  await page.waitForFunction(()=>typeof window.releaseNavigationSave==='function');
  await page.locator('.music-production-navigation button').nth(3).click();
  assert.equal(await page.evaluate(()=>location.hash),'#music-studio/lyrics-notes/production-tabs');
  await page.evaluate(()=>window.releaseNavigationSave());
  await page.waitForFunction(()=>location.hash==='#music-studio/vocal/production-tabs');
  await page.locator('.music-production-navigation button').nth(2).click();
  await page.waitForFunction(()=>location.hash==='#music-studio/lyrics-notes/production-tabs');
  assert.equal(await page.evaluate(async()=>{
    const project=await MusicStudio.indexedDbRepository().get('production-tabs');
    return project.midiData.tracks.find(track=>track.id==='melody').notes.length;
  }),2);
}
if(name!=='midi-editor'){
  const order=await page.evaluate(()=>['.music-editor-chrome','.music-production-navigation','[data-music-mode-panel]','.music-production-transport','.music-part-tabs','.music-editor-tools-panel','.music-workspace','.music-production-guide']
    .map(selector=>document.querySelector(selector).getBoundingClientRect().top));
  assert.deepEqual(order,[...order].sort((a,b)=>a-b));
  assert.equal(await page.locator('.music-mode-close').count(),1);
}
const metrics=await page.evaluate(()=>{
  const rows=['.music-production-navigation','.music-production-transport','.music-part-tabs'].map(selector=>{
    const element=document.querySelector(selector),rect=element.getBoundingClientRect();
    return {height:rect.height,wrap:getComputedStyle(element).flexWrap,
      buttonHeight:[...element.querySelectorAll('button')].map(button=>button.getBoundingClientRect().height)};
  });
  return {horizontalOverflow:document.documentElement.scrollWidth>innerWidth+1,
    documentHeight:document.documentElement.scrollHeight,viewportHeight:innerHeight,rows};
});
assert.equal(metrics.horizontalOverflow,false,`${width}:${name}`);
assert.equal(metrics.documentHeight,metrics.viewportHeight,`${name} ${width}`);
for(const row of metrics.rows){
  assert.equal(row.wrap,'nowrap',JSON.stringify({width,name,row}));
  assert.ok(row.height>=28&&row.height<=34,JSON.stringify({width,name,row}));
  assert.ok(row.buttonHeight.every(height=>height>=28&&height<=32),JSON.stringify({width,name,row}));
}
assert.equal(await page.locator('.music-editor-tools-panel').evaluate(el=>el.open),false);
const midi=page.locator('.music-midi-input-menu > summary');
await midi.click();
const popup=page.locator('.music-midi-input-popover');
await popup.waitFor({state:'visible'});
const box=await popup.boundingBox();
assert.ok(box&&box.x>=0&&box.x+box.width<=width&&box.y>=0&&box.y+box.height<=820,JSON.stringify({width,name,box}));
await popup.getByRole('button',{name:'× Close（閉じる）'}).click();
await popup.waitFor({state:'hidden'});
if(name==='ai-editor')assert.equal(await page.locator('.music-ai-focused .music-ai-focus').count(),1);
screens.push({route:name,...metrics});await page.screenshot({path:`verification/music-production-tabs-${width}-${index}.png`,fullPage:true});
if(name!=='midi-editor'){
  const track=await page.locator('.music-part-tab-list [aria-pressed="true"].music-part-tab').getAttribute('aria-label');
  await page.locator('.music-mode-close').click();
  await page.waitForFunction(()=>location.hash==='#music-studio/midi-editor/production-tabs');
  assert.equal(await page.locator('.music-part-tab-list [aria-pressed="true"].music-part-tab').getAttribute('aria-label'),track);
}}assert.deepEqual(errors,[]);assert.deepEqual(external,[]);report.push({width,screens,errors,external});await context.close()}
fs.writeFileSync(path.join(root,'verification/music-production-tabs-browser.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));}finally{await browser?.close();await new Promise(r=>server.close(r))}})().catch(e=>{console.error(e);process.exitCode=1});
