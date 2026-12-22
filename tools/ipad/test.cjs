'use strict';
const {test,after}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
// node --test also discovers this file on fresh Mac CI checkouts. Never
// require or overwrite a developer's existing NOVA-iPad build.
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'nova-ipad-test-'));
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const base=path.join(tmp,'NOVA-iPad')+path.sep;
execFileSync(process.execPath,[path.join(__dirname,'build.cjs'),base],{cwd:tmp});
for(const f of ['music-studio-midi','music-studio-midi-parser','music-studio-ai-composition','music-studio'])require(base+f+'.js');
const sketch=require(base+'sketch.js');
test('package assets and separate database',()=>{
  assert.equal(MusicStudio.DB_NAME,'nova-ipad-trial-01');
  const html=fs.readFileSync(base+'index.html','utf8');
  for(const [,file] of html.matchAll(/(?:src|href)="\.\/([^"?]+)/g))assert(fs.existsSync(base+file),file);
  for(const f of fs.readdirSync(base))if(f.endsWith('.js'))new vm.Script(fs.readFileSync(base+f,'utf8'),{filename:f});
});
const leads=new Set();
for(let i=0;i<5;i++)test('24 bars / MIDI round trip '+i,()=>{
  const {projectInput,midiData}=sketch(i);
  const project=MusicStudio.makeProject({...projectInput,midiData});
  assert(MusicStudio.validateProject(project).valid);
  assert.equal(project.musicalSettings.bars,24);
  assert.equal(project.musicalSettings.bpm,170);
  const notes=midiData.tracks[0].notes;
  for(let b=0;b<24;b++)assert(notes.some(n=>Math.floor(n.startTick/1920)===b));
  assert(notes.every((n,j)=>n.startTick+n.durationTicks<=(notes[j+1]?.startTick??24*1920)));
  leads.add(JSON.stringify(notes));assert.equal(leads.size,i+1);
  const saved=MusicStudioMidi.createMidiFile(midiData);
  const parsed=MusicStudioMidiParser.parseMidiFile(saved.bytes);
  assert(parsed.validation.importable);
  assert.deepEqual(parsed.normalized.tracks.slice(1).map(t=>t.noteCount),midiData.tracks.map(t=>t.notes.length));
});
test('48 kHz stereo Mix analysis / master / WAV',async()=>{
  const s=MusicStudio,rate=48000;
  const signal={sampleRate:rate,channels:[440,660].map(f=>Array.from({length:rate},(_,i)=>.09*Math.sin(i*2*Math.PI*f/rate)))};
  const pcm=s.pcmSpatial(signal,{balance:.15,width:.9});
  const metrics=await s.mixMeasure([pcm]);assert.equal(metrics.frames,rate);
  const before=await s.masterMeasure([pcm]),plan=s.masterGainPlan(before,-14,-1);
  const audio=s.pcmDecodeWav(s.pcmEncodeWav(s.pcmGain(pcm,plan.gainDb)));
  const after=await s.masterMeasure([audio]);
  assert(Math.abs(after.lufs+14)<.05);assert(after.truePeakDb<=-1);
});
test('touch scroll / pen passthrough / pinch',()=>{
  const events={},scroll={scrollLeft:50},view={scrollTop:50,querySelector:()=>scroll};
  const target={closest:s=>s.includes('viewport')?view:s==='.music-piano-roll'?target:null};
  const window={document:{addEventListener:(k,f)=>events[k]=f},matchMedia:()=>({matches:true})};
  vm.runInNewContext(fs.readFileSync(base+'music-studio-ipad-touch.js','utf8'),{window});
  const send=(event,x,y,type='touch')=>{
    let stopped=false;
    events['pointer'+event]({pointerType:type,target,pointerId:1,clientX:x,clientY:y,preventDefault:()=>stopped=true});
    return stopped;
  };
  assert(!send('down',20,20,'pen'));
  for(const [x,y] of [[30,0],[0,30]]){assert(send('down',30,30));send('move',x,y);send('up',x,y)}
  assert.equal(view.scrollTop,80);assert.equal(scroll.scrollLeft,80);
  assert(window.MusicStudioIPadTouch.zoomSteps(100,170)>0);
  assert(window.MusicStudioIPadTouch.zoomSteps(170,100)<0);
});
test('shared core and trial .nova both ways, in-memory adapter only',async()=>{
  const trial=MusicStudio;
  require('../../music-studio.js');
  const core=MusicStudio;
  assert.notEqual(core.DB_NAME,trial.DB_NAME);
  for(const [from,to] of [[core,trial],[trial,core]]){
    const {projectInput,midiData}=sketch(0);
    const song=from.makeProject({...projectInput,midiData});
    const wav=from.pcmEncodeWav({sampleRate:48000,channels:[Array.from({length:4800},(_,i)=>.1*Math.sin(i*.1))]});
    const id=crypto.randomUUID(),hashes=[require('node:crypto').createHash('sha256').update(Buffer.from(wav)).digest('hex')];
    song.longWavAssets=[{id,name:'tone.wav',size:wav.byteLength,frames:4800,sampleRate:48000,channels:1,hashes}];
    const adapter=(api,rows)=>{
      const db=api.memoryRepository(rows);
      return Object.assign(db,{kind:'indexeddb',getLongWav:async()=>({id,hashes,blob:new Blob([wav])}),
        async restoreLongArchive(projects,records,settings,guard){
          guard();assert.equal(records.length,1);assert.notEqual(records[0].id,id);assert.deepEqual(await records[0].blob.arrayBuffer(),wav);for(const p of projects)await db.put(p);
        }});
    };
    from.setRepository(adapter(from,[song]));
    const blob=await from.createLongWavArchive();
    const db=adapter(to,[song]);to.setRepository(db);
    const file=new File([blob],'sample.nova');
    const preview=await to.previewLongWavArchive(file);
    assert(preview.ok,preview.error);assert.equal(preview.preview.songs[0].tracks,4);
    assert.equal((await db.list()).length,1);
    const result=await to.restoreLongWavArchive(file,{settings:false});
    assert(result.ok,result.error);
    const list=await db.list();
    assert.equal(list.length,2);
    assert.deepEqual(await db.get(song.projectId),song);
    assert.deepEqual(list.find(p=>p.projectId!==song.projectId).midiData,midiData);
    assert.equal((await to.previewLongWavArchive(file.slice(0,60))).ok,false);
  }
});
test('Japanese arrangement preserves lead and rejects ambiguity',()=>{
  const a=sketch(1).midiData.tracks,b=sketch(1,'Bメロは静かに。サビは豪華に').midiData.tracks;
  assert.deepEqual(a[0],b[0]);assert(b[3].notes.length<a[3].notes.length);
  assert(b[1].notes.at(-1).velocity>a[1].notes.at(-1).velocity);
  assert.throws(()=>sketch(1,'いい感じに'));
});
test('Japanese full-width B, punctuation and repetition preserve all five results',()=>{
  for(let i=0;i<5;i++){
    const expected=sketch(i,'Bメロは静かに。サビは豪華に');
    assert.deepEqual(sketch(i,'Ｂメロ を 静かに、サビは豪華に。\nサビを豪華に'),expected);
    const before=sketch(i).midiData.tracks,only=sketch(i,'サビは静かに').midiData.tracks;
    assert.deepEqual(before[0],only[0]);
    const pre=tracks=>tracks.map(t=>t.notes.filter(n=>n.startTick<8*1920));
    assert.deepEqual(pre(before),pre(only));
    assert(only[3].notes.length<before[3].notes.length);
  }
});
test('conflicting section requests are rejected before the next valid attempt',()=>{
  assert.throws(()=>sketch(1,'サビは豪華に、サビを静かに'),/サビの指示が矛盾/);
  assert.throws(()=>sketch(1,'Ｂメロは静かに。Bメロを豪華に'),/Bメロの指示が矛盾/);
  assert.throws(()=>sketch(1,'、。'));
  assert.equal(sketch(1,'サビは豪華に').midiData.tracks.length,4);
});
test('vocal worklet captures 3s of synthetic input; pause excludes samples',()=>{
  const messages=[];let Processor;
  vm.runInNewContext(fs.readFileSync(base+'music-studio-vocal-worklet.js','utf8'),{
    sampleRate:48000,AudioWorkletProcessor:class{port={postMessage:m=>messages.push(m)}},
    registerProcessor:(name,c)=>Processor=c});
  const w=new Processor(),send=data=>w.port.onmessage({data});
  const input=[[new Float32Array(128).fill(.25)]];
  send('start');w.process(input);send('pause');w.process(input);send('resume');
  for(let i=1;i<1125;i++)w.process(input);
  send('stop');assert.equal(messages.at(-1).frames,144000);
  assert.equal(messages.filter(m=>m.type==='pcm').reduce((n,m)=>n+m.samples.length,0),144000);
});
test('failed microphone retry preserves the last recording and releases tracks',async()=>{
  const el=new Map(),events={},revoked=[];
  let stopped=0,capture=0;
  const get=key=>{
    if(!el.has(key))el.set(key,{pause(){},removeAttribute(attr){delete this[attr]}});
    return el.get(key);
  };
  const dialog={
    querySelector:get,querySelectorAll:()=>[get('#mic'),get('#direction')],
    showModal(){},addEventListener:(type,handler)=>events[type]=handler
  };
  const stream={getTracks:()=>[{stop(){stopped++}}]};
  class MediaRecorder{
    start(){
      if(capture===3)throw Error('start failed');
      this.ondataavailable({data:new Blob(['trial'])});
      this.onstop();
    }
  }
  const globals={
    Blob,window:{addEventListener(){},MediaRecorder},MediaRecorder,
    URL:{createObjectURL:()=>'blob:'+capture,revokeObjectURL:url=>revoked.push(url)},
    setTimeout,clearTimeout,document:{createElement:()=>dialog,body:{append(){}}},
    MusicStudio:{DB_NAME:'nova-ipad-trial-01',state:{}},
    innerWidth:1024,innerHeight:680,isSecureContext:true,navigator:{mediaDevices:{
      async getUserMedia(){
        if(++capture===2)throw Object.assign(Error(),{name:'NotAllowedError'});
        return stream;
      }
    }}
  };
  await vm.runInNewContext(fs.readFileSync(base+'trial.js','utf8'),globals);
  const mic=get('#mic'),audio=get('audio');
  await mic.onclick();
  assert.equal(audio.src,'blob:1');
  await mic.onclick();
  assert.match(get('#result').textContent,/マイクの使用/);
  assert.equal(mic.disabled,false);
  await mic.onclick();
  assert.equal(audio.src,'blob:1');assert.equal(audio.hidden,false);
  assert.deepEqual(revoked,[]);assert.equal(stopped,2);
  await mic.onclick();
  assert.equal(audio.src,'blob:4');assert.equal(stopped,3);
  assert.deepEqual(revoked,['blob:1']);
  events.close();
  assert.deepEqual(revoked,['blob:1','blob:4']);assert.equal(audio.hidden,true);
});
