const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const plain=x=>JSON.parse(JSON.stringify(x));
function setup(){const w={console,Date,Math,JSON,setTimeout,clearTimeout};w.window=w;for(const f of ['meter-map','instruments','editor','playback','ai-composition','ai-candidate-preview',''])vm.runInNewContext(fs.readFileSync(f?`music-studio-${f}.js`:'music-studio.js','utf8'),w);const a=w.MusicStudio,e=w.MusicStudioEditor,c=w.MusicStudioAIComposition,m=w.MusicStudioAICandidatePreview,p=a.makeProject({projectId:'audition',midiData:{ppq:480,tempo:120,editor:{measureCount:4,editRange:{startMeasure:1,endMeasure:2}},tracks:[{id:'melody',part:'melody',notes:[]}]}}),s=e.createSession(p);a.state.projects=[p];a.state.midiEditor=s;const value=c.candidateValues('melody',c.createContext(p,s,e))[0],bundle=m.createPreview(s,e,{candidateId:'A',value},{project:p});return{w,a,e,c,m,p,s,bundle}}
test('audition matches adopted notes and partial boundaries without mutating original or Undo',()=>{const{e,m,s,bundle}=setup(),before=plain(s),range={startMeasure:1,endMeasure:1},plan=m.auditionPlan(s,e,bundle,range),copy=plain(s);m.applyPreview(copy,e,bundle,range);assert.deepEqual(plain(plan.tracks[0].notes),plain(e.currentTrack(copy).notes));assert.deepEqual(plain(s),before);assert.equal(plan.transport.startTick,0);assert.equal(plan.transport.endTick,1920);assert.ok(plan.tracks[0].notes.every(n=>n.startTick+n.durationTicks<=1920))});
test('audition rejects stale notes and invalid selection without changing editor',()=>{const{e,m,s,bundle}=setup();assert.throws(()=>m.auditionPlan(s,e,bundle,{startMeasure:4,endMeasure:4}),/invalid-preview-selection/);e.addNote(s,{pitch:62,startTick:0,durationTicks:120,velocity:80});const before=plain(s);assert.throws(()=>m.auditionPlan(s,e,bundle),/stale|rejected/);assert.deepEqual(plain(s),before)});
for(const existing of [false,true])test(`Continuation register reaches actual MIDI for ${existing?'existing':'new'} notes`,()=>{const{e,m,c,p,s}=setup();if(existing)e.addNote(s,{pitch:60,startTick:0,durationTicks:120,velocity:80});const context=c.createContext(p,s,e),values=['low-mid','mid-high'].map(register=>c.candidateValues('continuation',{...context,generation:{seed:72,register}})[0]),notes=values.map(value=>{const b=m.createPreview(s,e,{candidateId:'A',value},{project:p});return[...b.result.changes.adds,...b.result.changes.updates]});assert.ok(notes[0].length);assert.deepEqual(notes[1].map(n=>n.pitch),notes[0].map(n=>n.pitch+24))});
function audio(w,{defer=false,missing=false}={}){const runs=[];let resolve;w.MusicStudioAudio={createSynth(){const run={stops:0,disposed:0,plans:[],unlock:()=>defer?new Promise(r=>resolve=r):Promise.resolve(true),setSampleBank(){},stopPlayback(){run.stops++},dispose(){run.disposed++},playTracks(tracks,transport){run.plans.push(plain({tracks,transport}));return{ok:true,noteCount:tracks[0].notes.length,durationMs:10000,missingSampleCount:missing?1:0}}};runs.push(run);return run}};return{runs,unlock(){resolve(true)}}}
test('audition uses scheduler and normal Stop disposes its private sound without editor changes',async()=>{const{w,a,e,m,s,bundle}=setup(),fake=audio(w),before=plain(s),plan=m.auditionPlan(s,e,bundle);assert.equal((await a.editorAuditionCandidate(plan,s)).ok,true);assert.deepEqual(plain(s),before);assert.equal(fake.runs[0].plans.length,1);a.editorStopMelody(false,false);assert.equal(fake.runs[0].disposed,1);a.editorStopCandidateAudition();assert.equal(fake.runs[0].disposed,1)});
for(const action of ['stop','edit','switch'])test(`pending audio unlock cannot play after ${action}`,async()=>{const{w,a,e,m,s,bundle}=setup(),fake=audio(w,{defer:true}),pending=a.editorAuditionCandidate(m.auditionPlan(s,e,bundle),s);if(action==='stop')a.editorStopCandidateAudition();if(action==='edit')e.addNote(s,{pitch:62,startTick:0,durationTicks:120,velocity:80});if(action==='switch')a.state.midiEditor=e.createSession(a.state.projects[0]);fake.unlock();assert.equal((await pending).ok,false);assert.equal(fake.runs[0].plans.length,0);assert.equal(fake.runs[0].disposed,1)});
test('missing sample fails closed and MIDI recording cannot start an audition',async()=>{const{w,a,e,m,s,bundle}=setup(),fake=audio(w,{missing:true}),plan=m.auditionPlan(s,e,bundle);await assert.rejects(a.editorAuditionCandidate(plan,s),/sample/);assert.equal(fake.runs[0].disposed,1);a.state.midiInput.recording=true;await assert.rejects(a.editorAuditionCandidate(plan,s),/busy/);assert.equal(fake.runs.length,1)});

for(const kind of ['MIDI','vocal'])test(`${kind} recording request releases a running audition before admission`,async()=>{const{w,a,e,m,s,bundle}=setup(),fake=audio(w);await a.editorAuditionCandidate(m.auditionPlan(s,e,bundle),s);if(kind==='MIDI'){a.state.midiInput.stopping=true;await a.editorStartMidiRecording()}else{a.state.dirty=true;await a.vocalStart('audition')}assert.equal(fake.runs[0].disposed,1)});

test('original comparison uses the same bounded transport and never adopts candidate notes',()=>{
 const{e,m,s,bundle}=setup(),before=plain(s),range={startMeasure:1,endMeasure:1};
 const candidate=m.auditionPlan(s,e,bundle,range),original=m.auditionPlan(s,e,bundle,range,{source:'original'});
 assert.deepEqual(plain(original.transport),plain(candidate.transport));assert.equal(original.silent,true);
 assert.equal(original.tracks[0].notes.length,0);assert.ok(candidate.tracks[0].notes.length);assert.deepEqual(plain(s),before);
 assert.throws(()=>m.auditionPlan(s,e,bundle,range,{source:'invalid'}),/invalid-audition-source/);
 e.addNote(s,{pitch:67,startTick:0,durationTicks:480,velocity:80});
 assert.throws(()=>m.auditionPlan(s,e,bundle,range,{source:'original'}),/stale|rejected/);
});

test('new layer destination can compare original before that track exists',()=>{
 const source=fs.readFileSync('tests/music-studio-ai-midi-candidate-import.test.js','utf8').split('\ntest(')[0],f=new Function('require',source+'\nreturn fixture();')(require);
 f.s.midiData.tracks[0].notes[0].startTick=1920;
 const value=f.C.midiCandidate(f.data,f.file,f.context,0,480),instrument=f.C.remakeNewTrack(f.s,'strings');
 const layer=f.C.bindRemake(value,f.C.remakeSource(f.s,f.core),'layer',100,instrument.id,instrument),bundle=f.P.createPreview(f.s,f.core,{candidateId:'A',value:layer},{project:f.p}),before=plain(f.s);
 const original=f.P.auditionPlan(f.s,f.core,bundle,null,{source:'original'}),candidate=f.P.auditionPlan(f.s,f.core,bundle);
 assert.equal(original.tracks.some(t=>t.id===instrument.id),false);assert.equal(candidate.tracks.some(t=>t.id===instrument.id),true);assert.deepEqual(plain(original.transport),plain(candidate.transport));assert.deepEqual(plain(f.s),before);
});

test('a same-route status paint preserves audition until the MIDI context changes',async()=>{
  const {w,a,e,m,s,bundle}=setup();
  const route='music-studio/midi-editor/audition';
  a.renderRoute(route);
  const fake=audio(w);
  assert.equal((await a.editorAuditionCandidate(m.auditionPlan(s,e,bundle),s)).ok,true);
  a.renderRoute(route);
  assert.equal(fake.runs[0].disposed,0);
  e.addNote(s,{pitch:62,startTick:0,durationTicks:120,velocity:80});
  a.renderRoute(route);
  assert.equal(fake.runs[0].disposed,1);
});
