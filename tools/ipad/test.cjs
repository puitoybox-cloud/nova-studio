'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const base=process.cwd()+'/NOVA-iPad/';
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
