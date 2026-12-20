// Run against a clean standalone server on loopback. Argument is a real stereo WAV > 4 MB.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 try{
  const page=await browser.newPage();
  page.on('pageerror',e=>console.error(e));
  await page.goto('http://127.0.0.1:8783/music-studio.html');
  await page.waitForFunction(()=>MusicStudio.state.loaded);
  await page.evaluate(async()=>{
   const a=MusicStudio,repo=a.indexedDbRepository();
   a.setRepository(repo);
   const song=a.makeProject({projectId:'wave-test',projectName:'Wave test',midiData:{version:1,ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},tracks:[{id:'melody',part:'melody',channel:1,notes:[{id:'n',pitch:60,startTick:0,durationTicks:480,velocity:75}]},{id:'bass',part:'bass',channel:2,notes:[]}]}});
   await repo.put(song);a.state.projects=[song];a.openMidiEditor(song.projectId);
  });
  await page.waitForFunction(()=>document.querySelector("#novaTrackEdit")&&!MusicStudio.state.midiEditorSaveInFlight);
  await page.waitForTimeout(600);
  await page.evaluate(()=>document.getElementById('novaTrackEdit').showPopover());
  await page.locator('#novaTrackEdit button[value=right]').click({timeout:4000});
  await page.waitForFunction(()=>!MusicStudio.state.midiEditorSaveInFlight);
  assert.ok(await page.evaluate(()=>document.getElementById('novaTrackEdit').matches(':popover-open')));
  await page.evaluate(()=>document.getElementById('novaTrackEdit').hidePopover());
  for(const bpm of [170,150,120]){
   const outcome=await page.evaluate(async bpm=>{
    const a=MusicStudio;
    const edit=a.editorSetBpm(bpm,true);
    const saved=await a.prepareForShutdown();
    const project=await a.indexedDbRepository().get('wave-test');
    return [edit.ok,saved.ok,project.midiData.tempo,project.musicalSettings.bpm,!!document.querySelector('#novaTrackEdit')];
   },bpm);
   console.log(outcome);
   assert.deepEqual(outcome,[true,true,bpm,bpm,true]);
  }
  await page.locator('input[onchange*="importWaveToMix"]').first().setInputFiles(process.argv[2],{timeout:5000});
  await page.waitForFunction(()=>MusicStudio.state.projects[0]?.longWavAssets?.length===1,null,{timeout:15000});
  await page.waitForSelector('[data-saved-wave]',{state:'attached'});
  const result=await page.evaluate(async()=>{
   const a=MusicStudio,p=a.state.projects[0],asset=p.longWavAssets[0];
   const play=await a.longMixListen(p.projectId,asset.id,'Original');
   const selected=document.querySelector('[data-saved-wave]').value===asset.id;
   const quit=await a.prepareForShutdown();
   return {play:play.ok,selected,quit};
  });
  console.log(result);
  assert.ok(result.play&&result.selected&&result.quit.ok);
  await page.reload();
  await page.waitForFunction(()=>MusicStudio.state.loaded);
  const copyId=await page.evaluate(async()=>{
   const a=MusicStudio,archive=await a.createLongWavArchive();
   a.goBackup();
   const result=await a.restoreLongWavArchive(archive,{settings:false});
   if(!result.ok||!result.projects[0]?.longWavAssets?.length)throw Error(result.error||'missing restored WAV');
   return result.projects[0].projectId;
  });
  assert.notEqual(copyId,'wave-test');
  await page.getByRole('button',{name:'曲を開く',exact:true}).click({timeout:5000});
  await page.waitForFunction(id=>MusicStudio.state.midiEditor?.projectId===id,copyId,{timeout:5000});
  console.log('WAV import, selection, playback, quit, reload, archive and restored MIDI passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
