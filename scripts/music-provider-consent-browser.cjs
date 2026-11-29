'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {createServer}=require('node:http');
const {readFileSync,writeFileSync}=require('node:fs');
const {resolve,extname}=require('node:path');
const {chromium}=require('playwright');

const files=['music-studio.html','music-studio.js','music-studio-editor.js','music-studio-dynamic-track-selection.js'];
const source='scripts/music-provider-consent-browser.cjs';
const acceptedCases=[
  'project permission defaults to deny and resets across projects and reload',
  'OpenAI and Gemini show scoped payload before consent and cancel in-flight preview'
];

async function verify(browser,origin){
  const context=await browser.newContext();
  const page=await context.newPage();
  const sent=[];
  const capture=/^https:\/\/(api\.openai\.com|generativelanguage\.googleapis\.com)\//;
  await context.route('**/*',route=>{
    const request=route.request(),url=request.url();
    if(url.startsWith(origin+'/'))return route.continue();
    if(capture.test(url)&&request.method()==='POST'){
      sent.push({url,body:request.postDataJSON(),route});
      return;
    }
    return route.abort();
  });
  const open=async id=>{
    await page.evaluate(projectId=>MusicStudio.openMidiEditor(projectId),id);
    await page.waitForFunction(projectId=>MusicStudio.state.midiEditor?.projectId===projectId,id);
    await page.getByRole('button',{name:'Start Edit（編集開始）'}).click();
  };
  const checkbox=page.getByRole('checkbox',{name:/この曲から外部AI/});
  const submit=page.getByRole('button',{name:'Run Provider',exact:true});
  const fill=async provider=>{
    const form=page.locator('#partialEditProviderForm');
    await form.locator('[name=provider]').selectOption(provider);
    await form.locator('[name=model]').fill('fixture-model');
    await form.locator('[name=apiKey]').fill('fixture-key');
    await form.locator('[name=instruction]').fill('リズムを維持');
  };
  const review=async accept=>{
    const opened=page.waitForEvent('dialog');
    const click=submit.click();
    const dialog=await opened;
    const message=dialog.message();
    await (accept?dialog.accept():dialog.dismiss());
    await click;
    return message;
  };
  try{
    await page.goto(origin+'/music-studio.html');
    await page.waitForFunction(()=>MusicStudio?.state.loaded);
    await page.evaluate(async()=>{
      const app=MusicStudio,repo=app.indexedDbRepository();
      for(const id of ['consent-one','consent-two']){
        await repo.put(app.makeProject({projectId:id,projectName:id,midiData:{tracks:[
          {id:'melody',part:'melody',notes:[
            {id:'inside-note',pitch:60,startTick:0,durationTicks:120,velocity:80},
            {id:'outside-note',pitch:67,startTick:1920,durationTicks:120,velocity:80}
          ]}
        ]}}));
      }
      app.state.projects=await repo.list();
    });
    await open('consent-one');
    assert.equal(await submit.isEnabled(),false);
    assert.equal(await page.evaluate(async()=> (await MusicStudio.editorRunPartialEditProvider()).reason),'external-provider-project-blocked');
    await checkbox.check();
    await open('consent-two');
    assert.equal(await checkbox.isChecked(),false);
    assert.equal(await submit.isEnabled(),false);
    await open('consent-one');
    assert.equal(await checkbox.isChecked(),true);
    const before=await page.evaluate(()=>JSON.stringify(MusicStudio.state.midiEditor.midiData));
    for(const provider of ['openai','gemini']){
      await fill(provider);
      const rejected=await review(false);
      assert.match(rejected,/inside-note/);
      assert.match(rejected,/リズムを維持/);
      assert.doesNotMatch(rejected,/outside-note|fixture-key/);
      const previous=sent.length;
      assert.equal(await page.locator('[name=apiKey]').inputValue(),'');
      await fill(provider);
      const approved=await review(true);
      assert.equal(approved,rejected);
      await page.waitForFunction(()=>MusicStudio.state.partialEditProvider.status==='loading');
      await assertEventually(()=>sent.length===previous+1);
      assert.match(JSON.stringify(sent.at(-1).body),/inside-note/);
      assert.doesNotMatch(JSON.stringify(sent.at(-1).body),/outside-note|fixture-key/);
      const failed=page.waitForEvent('requestfailed',{predicate:req=>capture.test(req.url())});
      await page.getByRole('button',{name:'Cancel / Preview破棄',exact:true}).click();
      assert.match((await failed).failure().errorText,/ABORTED/);
      assert.equal(await page.evaluate(()=>JSON.stringify(MusicStudio.state.midiEditor.midiData)),before);
      assert.equal(await page.evaluate(()=>MusicStudio.state.partialEditSession.status),'cancelled');
      await page.getByRole('button',{name:'Start Edit（編集開始）'}).click();
    }
    await page.reload();
    await page.waitForFunction(()=>MusicStudio?.state.loaded);
    await page.evaluate(()=>MusicStudio.openMidiEditor('consent-one'));
    await checkbox.waitFor();
    assert.equal(await checkbox.isChecked(),false);
    assert.equal(await submit.isEnabled(),false);
    assert.equal(sent.length,2);
  }finally{
    await context.close();
  }
}
async function assertEventually(predicate){
  for(let i=0;i<100;i++){
    if(predicate())return;
    await new Promise(resolve=>setTimeout(resolve,20));
  }
  assert.ok(predicate(),'expected intercepted request');
}
async function main(){
  const types={'.js':'text/javascript','.html':'text/html','.css':'text/css'};
  const root=resolve(__dirname,'..');
  const server=createServer((req,res)=>{
    const file=resolve(root,'.'+new URL(req.url,'http://127.0.0.1').pathname);
    if(!file.startsWith(root+'/'))return res.writeHead(404).end();
    try{
      const bytes=readFileSync(file);
      res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'});
      res.end(bytes);
    }catch{res.writeHead(404).end()}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
    await verify(browser,`http://127.0.0.1:${server.address().port}`);
    const hash=name=>createHash('sha256').update(readFileSync(resolve(root,name))).digest('hex');
    const report={date:'2026-11-29 JST',passed:acceptedCases.length,failed:0,acceptedCases,sourceHashes:{[source]:hash(source)},runtimeHashes:Object.fromEntries(files.map(name=>[name,hash(name)]))};
    if(process.env.NOVA_PROVIDER_EVIDENCE)writeFileSync(process.env.NOVA_PROVIDER_EVIDENCE,JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report,null,2));
  }finally{
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
}
main().catch(error=>{console.error(error);process.exitCode=1});
