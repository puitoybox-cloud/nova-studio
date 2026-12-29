'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),vm=require('node:vm'),fs=require('node:fs');
function studio(){
  const w={TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,Blob,File,console,Intl,Date,Math,JSON,crypto,AbortController,
    location:{hash:'#music-studio'},localStorage:{getItem(){return null},setItem(){},removeItem(){}},confirm:()=>true,
    addEventListener(){},setTimeout,clearTimeout,fetch(){throw Error('unexpected network access')}};
  w.window=w;
  const ctx=vm.createContext(w);
  for(const suffix of ['-midi','-midi-parser','-editor','-external-song-import','','-audio-pipeline']){
    const path=__dirname+'/../music-studio'+suffix+'.js';
    vm.runInContext(fs.readFileSync(path,'utf8'),ctx,{filename:path});
  }
  const app=w.MusicStudio,old=app.makeProject({projectId:'original',projectName:'Test',bpm:85});
  const repo=app.memoryRepository([old]);app.setRepository(repo);app.state.projects=[old];
  const wave=(bars,rate=44100)=>{
    const left=Array.from({length:Math.round(rate*.5*bars.length)},(_,i)=>{
      const t=i/rate*2,beat=Math.floor(t),phase=t-beat;
      if(phase<.08||phase>.90)return 0;
      return bars[beat].reduce((v,p)=>v+.18*Math.sin(Math.PI*t*440*2**((p-69)/12)),0);
    });
    return new File([app.pcmEncodeWav({sampleRate:rate,channels:[left]})],'melody.wav',{type:'audio/wav'});
  };
  return {w,old,repo,app,wave,run:w.MusicStudioAudioPipeline.importWavNotes};
}
for(const [mode,instrument,bars,rate] of [
  ['monophonic','voice',[[60],[62],[64]],44100],
  ['monophonic','bass',[[40],[45],[47]],48000],
  ['polyphonic','piano',[[60,64,67],[62,65,69]],48000],
  ['polyphonic','guitar',[[55,59,62]],16000]
])test('WAV to editable MIDI: '+mode+' '+instrument+' '+rate,async()=>{
  const {w,repo,wave,run,old}=studio(),baseline=JSON.stringify(old);
  const r=await run(wave(bars,rate),{transcriptionMode:mode,transcriptionInstrument:instrument});
  assert.ok(r.ok,r.message||r.error);
  assert.notEqual(r.project.projectId,old.projectId);
  assert.equal(JSON.stringify(await repo.get(old.projectId)),baseline);
  const saved=await repo.get(r.project.projectId);
  const reopened=w.MusicStudioEditor.createSession(JSON.parse(JSON.stringify(saved)));
  const notes=JSON.parse(JSON.stringify(reopened.midiData.tracks.flatMap(t=>t.notes)));
  assert.deepEqual(notes.map(n=>n.pitch).sort(),bars.flat().sort());
  for(const [index,chord] of bars.entries())for(const pitch of chord){
    const n=notes.find(n=>n.pitch===pitch);
    assert.ok(Math.abs(n.startTick-index*480)<125&&n.durationTicks>230&&n.durationTicks<580,JSON.stringify(n));
  }
});
test('silence, malformed WAV, confirmation refusal, cancellation and changing song leave the original alone',async()=>{
  const {w,repo,wave,run,old,app}=studio(),baseline=JSON.stringify(old);
  assert.equal((await run(wave([[]]))).ok,false);
  assert.equal((await run(new File(['bad'],'bad.wav'))).ok,false);
  const file=wave([[60],[62],[64]]);
  w.confirm=()=>false;assert.ok((await run(file)).cancelled);
  w.confirm=()=>true;
  const work=run(file);w.MusicStudioAudioPipeline.cancelAudioImport();assert.ok((await work).cancelled);
  const changing=run(file);w.location.hash='#another';assert.ok((await changing).cancelled);
  assert.equal(app.state.projects.length,1);
  assert.equal(JSON.stringify(await repo.get(old.projectId)),baseline);
});
