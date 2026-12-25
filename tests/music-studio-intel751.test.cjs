const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function load(){
 const ctx=vm.createContext({console,setTimeout,structuredClone,crypto,Blob,TextEncoder,TextDecoder,URL,performance});
 for(const name of ['-editor','-playback','-meter-map','-measure-locks','-ai-workflow','-ai-composition','-ai-assistant-ui','-ai-assistant-panel','','-dynamic-track-playback']){
   let src=fs.readFileSync(__dirname+'/../music-studio'+name+'.js','utf8');
   const names=name===''?'ensureEditor,playMelodySegment,editorBottomBar,renderVocalHarmony,scoreVocalReturnView':name==='-ai-assistant-panel'?'localSongSketch,isSongBrief,generatedSong':name==='-dynamic-track-playback'?'setPlayhead':'';
   if(names)src=src.replace(/}\)\(typeof window/, 'Object.assign(root,{'+names+'});})(typeof window');
   vm.runInContext(src,ctx,{filename:name||'studio'});
 }
 return ctx;
}
function setup(){
 const c=load(),a=c.MusicStudio,e=c.MusicStudioEditor,p=a.makeProject({projectName:'Intel test',bpm:100});
 p.midiData=e.normalizeMidiData({tempo:100,tempoMap:[{tick:0,bpm:100},{tick:3840,bpm:150}]},p);
 const repo=a.memoryRepository([p]);a.setRepository(repo);a.state.projects=[p];
 const session=c.ensureEditor(p.projectId);
 const elements=Object.fromEntries(Object.entries({projectName:p.projectName,status:p.status,timeSignature:'4/4',bpm:'130',key:'C'}).map(([k,value])=>[k,{value}]));
 c.document={querySelector:q=>q==='#musicProjectForm'?{elements}:null,querySelectorAll:()=>[]};
 return {c,a,e,p,repo,session};
}
test('settings 100 → 130 → loop autosave → reopen preserves initial and later tempos',async()=>{
 const {c,a,e,p,repo,session}=setup();
 const result=await a.saveCurrentProject(p.projectId,true);assert.ok(result.ok,result.message);
 const s=c.ensureEditor(p.projectId);assert.notEqual(s,session);assert.equal(s.midiData.tempo,130);
 e.setLoopRange(s,0,1920,true);assert.ok((await a.saveMidiEditor({silent:true})).ok);
 const saved=await repo.get(p.projectId);assert.equal(saved.musicalSettings.bpm,130);
 const reopened=e.createSession(saved);assert.equal(reopened.midiData.tempoMap[0].bpm,130);
 assert.equal(reopened.midiData.tempoMap[1].bpm,150);assert.equal(reopened.midiData.editor.loopEnabled,true);
});
test('stale autosave cannot overwrite another writer',async()=>{
 const {a,e,p,repo,session}=setup();
 p.midiData.tempo=p.musicalSettings.bpm=130;await repo.put(p);e.setLoopRange(session,0,1920,true);
 assert.equal((await a.saveMidiEditor({silent:true})).ok,false);
 assert.equal((await repo.get(p.projectId)).musicalSettings.bpm,130);assert.ok(session.dirty);
});
test('external selection respects editable targets and focused input',()=>{
 const c=load(),a=c.MusicStudio;let plays=0;
 a.__dynamicTrackSelectionInstalled=true;a.resolveCurrentTrackSelection=()=>({kind:'external',capabilities:{canPlayMidi:true}});
 assert.ok(c.MusicStudioDynamicTrackPlayback.install(a,c.MusicStudioEditor));a.editorToggleMelodyPlayback=()=>plays++;
 const input={closest:()=>true};c.document={activeElement:null};
 a.editorHandleShortcut({key:' ',target:input});c.document.activeElement=input;a.editorHandleShortcut({key:' '});
 c.document.activeElement=null;a.editorHandleShortcut({key:' ',isComposing:true});assert.equal(plays,0);
 a.editorHandleShortcut({key:' '});assert.equal(plays,1);
});
test('external playhead updates tick output',()=>{
 const {c,session}=setup(),position={};c.document.querySelector=q=>q.includes('position')?position:null;
 c.setPlayhead(session,123.7);assert.equal(position.textContent,'124 tick');
});
test('loop wraps, cancels old frame and stops on request change',()=>{
 const {c,a,e,session}=setup(),audio=a.state.melodyAudio;
 e.setLoopRange(session,0,1920,true);session.midiData.editor.transport.metronomeEnabled=false;
 const calls=[];let timer;c.setTimeout=fn=>{timer=fn;return 1};
 audio.synth={stopPlayback(){},context:{currentTime:0},playTracks(){return {ok:true,noteCount:1,secondsPerTick:.001}}};
 c.MusicStudioPlayback={...c.MusicStudioPlayback,schedulePlaybackTracks(s,t,r){calls.push(r.startTick);return {ok:true,noteCount:1,secondsPerTick:.001}}};
 c.playMelodySegment(session,[{id:'melody',notes:[]}],500,1920,audio.playRequest,true);timer();timer();audio.playRequest++;timer();
 assert.deepEqual(calls,[500,0,0]);
});
test('Japanese OP brief produces a complete bounded local arrangement with no host',()=>{
 const c=load(),brief='明るく疾走感のあるアニメOPを作って。BPM170、64小節';
 assert.ok(c.isSongBrief(brief));assert.ok(!c.isSongBrief('アニメOPのメロディを2半音上げる'));
 const draft={brief,method:'auto',voiceRange:'57:77',numerator:4,denominator:4,title:'test',bpm:120,bars:16};
 const plan=c.MusicStudioAIWorkflow.suggestNewSong(draft,brief,'');
 assert.equal(plan.bars,64);assert.equal(plan.bpm,170);
 const rec={state:{newSongPreview:plan},songPreviewInput:JSON.stringify(draft)};
 const made=c.generatedSong(rec);
 for(const role of ['melody','drums','bass','piano']){
 const notes=made.midiData.tracks.find(t=>t.roleAssignment===role).notes;
 assert.ok(notes.length);assert.ok(notes.every(n=>n.startTick+n.durationTicks<=122880));
 }
 assert.equal(made.midiData.totalTick,122880);assert.equal(made.midiData.sectionChords.length,64);
 assert.equal(c.localSongSketch(plan,{...draft,method:'blank'}),null);
});
test('harmony DSP renders only selected regions and retains original PCM',async()=>{
 const c=load(),input=Float32Array.from({length:48000},(_,i)=>.4*Math.sin(i*2*Math.PI*220/48000)),before=input.slice();
 const output=await c.renderVocalHarmony(input,48000,[{first:4800,end:43200,semitones:4}],()=>{});
 assert.deepEqual(input,before);assert.equal(output.length,input.length);assert.ok(output.every(Number.isFinite));
 assert.ok(output.subarray(0,4800).every(v=>!v)&&output.subarray(43200).every(v=>!v));
 assert.ok(output.some(v=>v>.1));assert.ok(output.some((v,i)=>i>5000&&i<43000&&Math.abs(v-input[i])>.1));
});
test('project save and independent reopen preserve full Japanese arrangement',async()=>{
 const {c,a,e,p,repo}=setup(),brief='明るいアニメOP、BPM170、64小節',draft={brief,method:'auto',voiceRange:'57:77',numerator:4,denominator:4,title:'OP',bpm:120,bars:16};
 const plan=c.MusicStudioAIWorkflow.suggestNewSong(draft,brief,'');
 const made=c.generatedSong({state:{newSongPreview:plan},songPreviewInput:JSON.stringify(draft)});
 const saved=await a.createAIProject(made),reopened=e.createSession(await repo.get(saved.projectId));
 assert.equal(reopened.midiData.tempo,170);assert.equal(reopened.midiData.editor.measureCount,64);
 for(const role of ['melody','drums'])assert.ok(reopened.midiData.tracks.find(t=>t.part===role).notes.length);
 assert.equal((await repo.get(p.projectId)).musicalSettings.bpm,100);
});
