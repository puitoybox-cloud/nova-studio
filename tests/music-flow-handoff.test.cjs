'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function setup(mode='midi-editor'){
  const out=[],events=[],urls=new Set(),records=[];
  const ctx=vm.createContext({console,crypto,Blob,File,TextEncoder,TextDecoder,structuredClone,Event,setTimeout,clearTimeout,
    URL:{createObjectURL(file){urls.add(file.name);return file.name},revokeObjectURL(name){urls.delete(name)}},
    location:{hash:'#music-studio/'+mode+'/test'},addEventListener(){},removeEventListener(){},confirm:()=>false,
    navigator:{clipboard:{writeText:text=>out.push(text)}},fetch(){throw Error('unexpected-network')}});
  for(const name of ['-editor','-playback','-meter-map','-measure-locks','-ai-workflow','-ai-composition','-ai-assistant-ui','-ai-assistant-panel','']){
    vm.runInContext(fs.readFileSync(__dirname+'/../music-studio'+name+'.js','utf8'),ctx);
  }
  const a=ctx.MusicStudio,p=a.makeProject({projectId:'test',projectName:'<img src=x>',productionNotes:'secret notes',bpm:120});
  p.midiData=ctx.MusicStudioEditor.normalizeMidiData({tempo:120},p);
  const repo=a.memoryRepository([p]);a.setRepository(repo);a.state.projects=[p];a.state.settings=a.defaultSettings();
  const field={value:'',focus(){},dispatchEvent(e){events.push(e.type)}};
  const form={elements:{text:field}};
  const nodes=new Map();
  const dialog={setAttribute(){},showModal(){this.open=true},close(){this.open=false},remove(){},querySelector(key){
    if(!nodes.has(key))nodes.set(key,{value:'',files:[],focus(){},select(){},pause(){},load(){},removeAttribute(){},parentElement:{}});
    return nodes.get(key);
  }};
  const el=k=>dialog.querySelector('[data-'+k+']');
  ctx.indexedDB={open(){
    const req={result:{transaction(){
      const tx={objectStore:()=>({add:row=>records.push(row),index:()=>({getAll:song=>({result:records.filter(row=>row.song===song)})})})};
      queueMicrotask(()=>tx.oncomplete());return tx;
    },close(){}}};
    queueMicrotask(()=>req.onsuccess());return req;
  }};
  ctx.document={body:{dataset:{},append(){}},createElement(){return dialog},querySelectorAll(){return []},
    querySelector(k){return k==='#musicLyricsForm'&&ctx.location.hash.includes('lyrics-notes')?form:null}};
  ctx.setView=route=>{ctx.location.hash='#'+route;a.renderRoute(route)};
  ctx.setView(ctx.location.hash.slice(1));
  a.openMusicHandoff('test');
  assert.equal(dialog.open,true);
  return {ctx,el,dialog,out,records,urls,repo,a,p,events,field};
}
test('seven production screens expose manual handoff with an isolated fixed destination',async()=>{
  for(const mode of ['midi-editor','ai-editor','lyrics-notes','vocal','mixing-workspace','mixing-master','mixing-long-master']){
    const {ctx,dialog,out,el,a}=setup(mode);
    assert.match(a.renderRoute(ctx.location.hash.slice(1)),/MusicStudio.openMusicHandoff/);
    assert.match(dialog.innerHTML,/https:\/\/www.flowmusic.app\/" rel="noopener noreferrer"/);
    assert.doesNotMatch(dialog.innerHTML,/<img|secret notes/);
    await el('copy').onclick();assert.match(out[0],/120 BPM/);assert.doesNotMatch(out[0],/secret notes|<img/);
    ctx.location.hash='#music-studio';await el('copy').onclick();assert.equal(out.length,1);
  }
});
test('paste lyrics enters a draft, protects existing text and leaves saved lyrics unchanged',async()=>{
  const {el,p,events,field,dialog}=setup('lyrics-notes');
  field.value='原詞';el('task').value='fixedLyrics';el('task').onchange();assert.match(el('prompt').value,/原詞/);
  el('words').value='別の歌詞';el('words').oninput();assert.match(el('match').textContent,/異なります/);
  await el('apply').onclick();assert.equal(field.value,'原詞');assert.ok(dialog.open);
  field.value='';await el('apply').onclick();assert.equal(field.value,'別の歌詞');assert.equal(p.lyrics.versions.length,0);assert.deepEqual(events,['input']);
});
test('reject damaged file and mismatch on cancel, add a valid WAV separately and release both previews',async()=>{
  const {el,a,repo,p,urls,dialog}=setup();
  const wav=(name,n)=>new File([a.pcmEncodeWav({sampleRate:48000,channels:[Array(n).fill(0.125)]})],name,{type:'audio/wav'});
  const before=JSON.stringify(p.midiData);
  el('wave').files=[new File(['truncated'],'bad.wav')];await el('wave').onchange();assert.equal(el('add').disabled,true);
  el('original').files=[wav('original.wav',4800)];el('wave').files=[wav('stem.wav',9600)];await el('wave').onchange();
  assert.equal(urls.size,2);await el('add').onclick();assert.equal((await repo.get('test')).pcmMix,undefined);
  el('wave').files=[wav('stem.wav',4800)];await el('wave').onchange();assert.match(el('info').textContent,/一致/);
  await el('add').onclick();
  const saved=await repo.get('test');assert.equal(dialog.open,false,dialog.querySelector('footer').textContent);
  assert.equal(urls.size,0);assert.equal(saved.pcmMix.assets.length,1);assert.match(saved.pcmMix.assets[0].name,/Flow Music/);
  assert.equal(JSON.stringify(saved.midiData),before);assert.equal(saved.productionNotes,'secret notes');
});
test('manual usage distinguishes unsuccessful requests and local edits without logging content',async()=>{
  const {el,records}=setup();
  el('cost').valueAsNumber=-1;await el('save').onclick();assert.equal(records.length,0);
  el('provider').value='Flow Music';el('result').value='キャンセル';el('cost').valueAsNumber=5;
  await el('save').onclick();
  el('provider').value='NOVA';el('provider').onchange();assert.equal(el('cost').value,'0');
  el('cost').valueAsNumber=0;await el('save').onclick();assert.equal(records.length,2);
  assert.match(el('total').textContent,/NOVA 1件 ・ Flow Music 1件 .*合計 5/);
  assert.doesNotMatch(JSON.stringify(records),/<img|secret notes|120 BPM/);
});
test('receive from MIDI moves to the matching song lyrics form without altering saved text',async()=>{
  const {ctx,el,field,dialog,repo}=setup();
  el('words').value='ひかり';await el('apply').onclick();
  assert.equal(ctx.location.hash,'#music-studio/lyrics-notes/test');
  assert.equal(field.value,'ひかり');assert.equal(dialog.open,false);
  assert.equal((await repo.get('test')).lyrics.versions.length,0);
});
test('reject a song change while inspecting audio and do not reuse an earlier selection',async()=>{
  const {ctx,el,a,repo,urls}=setup();
  const file=new File([a.pcmEncodeWav({sampleRate:48000,channels:[Array(4800).fill(.12)]})],'test.wav');
  el('wave').files=[file];const work=el('wave').onchange();ctx.location.hash='#music-studio';await work;
  assert.equal(el('add').disabled,true);assert.equal(urls.size,0);
  await el('add').onclick();assert.equal((await repo.get('test')).pcmMix,undefined);
});
test('NOVA selection opens the local editor for the requested task without a provider call',async()=>{
  const {ctx,el,dialog}=setup();
  el('task').value='lyrics';el('task').onchange();await el('local').onclick();
  assert.equal(ctx.location.hash,'#music-studio/lyrics-notes/test');assert.equal(dialog.open,false);
});
