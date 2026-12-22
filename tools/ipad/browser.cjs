'use strict';
const assert=require('node:assert/strict');
const pw=require('playwright');
(async()=>{
  const engine=process.argv[2]||'webkit';
  const b=await pw[engine].launch(engine==='chromium'?{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}:{});
  try{
    for(const [width,height] of [[1024,680],[1194,760],[1366,930]]){
      const p=await b.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
      const errors=[];
      p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
      await p.goto('http://127.0.0.1:8133/index.html');
      await p.locator('#tone').tap({timeout:10000});
      await p.waitForFunction(()=>document.querySelector('#result').textContent.includes('聞こえ'));
      if(engine==='chromium'){
        await p.locator('#mic').tap();
        await p.locator('#ipad-check audio').waitFor({state:'visible',timeout:10000});
        assert(await p.locator('#ipad-check audio').evaluate(async a=>{await a.play();return !a.paused}));
      }
      const direction=p.locator('#ipad-check #direction');
      const compose=p.locator('#ipad-check #compose');
      await direction.fill('サビは静かに、サビは豪華に');
      await compose.tap();
      await p.locator('#ipad-check #result').filter({hasText:'矛盾'}).waitFor({timeout:5000});
      assert(await direction.isEnabled()&&await compose.isEnabled());
      assert.equal(await p.evaluate(()=>MusicStudio.state.projects.length),0);
      await direction.fill('Ｂメロは静かに、サビは豪華に');
      await compose.tap();
      const nav=p.locator('.music-production-navigation');
      await nav.waitFor({timeout:12000});
      assert.equal(await nav.locator('button').count(),7);
      for(const tab of ['MIDI','AI','Lyrics','Vocal','Mix','Mastering','Long WAV','MIDI']){
        const btn=nav.getByText(tab,{exact:true});
        const box=await btn.boundingBox();
        console.log(engine,width,tab,box);
        assert(box&&box.x>=0&&box.y>=0&&box.x+box.width<=width+1&&box.y+box.height<=height&&box.height>=44);
        await btn.tap({timeout:5000});
        await p.waitForFunction(name=>document.querySelector('.music-production-navigation [aria-current=page]')?.textContent===name,tab,{timeout:7000});
        assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      }
      const roll=p.locator('.music-piano-viewport').first();
      assert((await roll.boundingBox()).height>40);
      const archive=await p.evaluate(async()=>{
        const blob=await MusicStudio.createLongWavArchive();
        const test=await MusicStudio.previewLongWavArchive(new File([blob],'ipad.nova'));
        return {size:blob.size,ok:test.ok,error:test.error,songs:test.preview?.songs?.length};
      });
      console.log(archive);assert(archive.ok);assert.equal(archive.songs,1);
      assert.deepEqual(errors,[]);
      await p.close();
    }
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
