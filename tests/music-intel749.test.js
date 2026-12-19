const test=require('node:test'),assert=require('node:assert/strict');
for(const name of ['meter-map','measure-locks','editor','ai-workflow','ai-composition'])require('../music-studio-'+name+'.js');
const ai=global.MusicStudioAIWorkflow,core=global.MusicStudioEditor,model=global.MusicStudioAIComposition;
const form='イントロ4小節、Aメロ12小節、Bメロ8小節、サビ16小節、間奏4小節、Cメロ8小節、ラスサビ8小節、アウトロ4小節';
const input={bpm:170,key:'C',bars:64,preserveBars:true,numerator:4,denominator:4};
test('whole form survives local and model previews including embedded prechorus + chorus',()=>{
 for(const settings of [null,{genre:'pop',key:'D',bpm:150}]){
  const plan=ai.suggestNewSong(input,'BPM170 Cメジャー 90秒 '+form,'',settings);
  assert.equal(plan.bars,64);
  assert.deepEqual(plan.sections.map(x=>x.id),['intro','verse','pre','chorus','interlude','bridge','final','outro']);
  assert.equal(ai.confirmNewSongPlan(plan).midiData.totalTick,122880);
  assert.throws(()=>ai.suggestNewSong(input,'Bメロ16小節＋サビ16小節','',settings),/合計/);
 }
 assert.equal(ai.songForm({duration:5,durationUnit:'min'},'',170).bars,213);
});
test('theme continues through the last bar and varies all parts without doubling a lead onset',()=>{
 const plan=ai.suggestNewSong({...input,bars:24},'Bメロ8小節、サビ16小節','');
 const takes=Array.from({length:5},(_,i)=>model.themeSketch(plan,i,[60,67,64,69,62].map(pitch=>({pitch,velocity:86})),{low:57,high:77}));
 for(const t of takes){
  assert.equal(t.chords.length,24);
  assert.equal(new Set(t.notes.melody.map(n=>Math.floor(n.startTick/1920))).size,24);
  assert.ok(t.notes.melody.every((n,i,a)=>!i||n.startTick>=a[i-1].startTick+a[i-1].durationTicks));
 }
 for(const key of ['melody','bass','piano','drums'])assert.equal(new Set(takes.map(t=>JSON.stringify(t.notes[key].map(n=>[n.pitch,n.startTick])))).size,5);
 assert.equal(new Set(takes.map(t=>t.chords.join())).size,5);
});
function fixture(){
 const plan=ai.suggestNewSong({...input,bars:32},'BPM170 Cメジャー Bメロ16小節＋サビ16小節','');
 const {projectInput,midiData}=ai.confirmNewSongPlan(plan);
 for(const t of midiData.tracks)t.notes=Array.from({length:32},(_,j)=>({id:t.id+j,pitch:t.id==='drums'?36:60,startTick:1920*j,durationTicks:480,velocity:88}));
 midiData.sectionChords=Array(32).fill('C');
 const p={...projectInput,midiData,revision:1,musicalSettings:{bpm:170,key:'C'}};
 return {p,s:core.createCoordinatedSession(p)};
}
test('local 33–40 interlude is additive and chorus edit keeps accompaniment and prefix',()=>{
 const {p,s}=fixture();
 for(const text of ['既存の32小節を維持して33〜40小節に間奏を追加する','サビだけを盛り上がる旋律に変更する']){
 const cmd=ai.sectionInstruction(text,p.sections,32);
 const result=ai.sectionMutation(p,s,{},cmd,0);
 assert.equal(result.midi.editor.measureCount,cmd.action==='insert'?40:32);
 for(const track of s.midiData.tracks){
 const next=result.midi.tracks.find(t=>t.id===track.id);
 const keep=cmd.action==='insert'||track.id!=='melody'?32:16;
 assert.deepEqual(next.notes.slice(0,keep),track.notes.slice(0,keep));
 }
 }
});
test('C D C, tempo undo/redo and independent bass transposition',()=>{
 const {s}=fixture();
 core.selectTrackById(s,'drums');
 for(const [fromKey,toKey] of [['C','D'],['D','C']]){
 const result=core.previewSongTranspose(s,{fromKey,toKey});assert.ok(result.ok,result.reason);
 assert.ok(core.applySongTranspose(s).ok);
 assert.equal(s.midiData.sectionChords[0],toKey);
 assert.equal(core.currentTrack(s).notes[0].pitch,36);
 }
 assert.equal(s.midiData.songPitch||0,0);
 core.commitSongTempo(s,150,s.midiData.tempoMap);core.undo(s);assert.equal(s.midiData.tempo,170);
 core.redo(s);assert.equal(s.midiData.tempo,150);
 core.selectTrackById(s,'bass');assert.ok(core.previewInstrumentTranspose(s,{fromKey:'C',toKey:'D'}).ok);
 core.applyTranspose(s);assert.equal(core.currentTrack(s).notes[0].pitch,62);
});
test('TV form uses one verse and respects contiguous Japanese measure ranges',()=>{
 const expected=[[1,8],[9,24],[25,32],[33,56],[57,64]];
 for(const brief of ['TVサイズ 90秒','アニメOP 64小節','イントロ：1～8小節、Aメロ9～24小節、Bメロ25～32小節、サビ33～56小節、アウトロ57～64小節']){
   const plan=ai.suggestNewSong(input,'170 BPM '+brief,'');
   assert.deepEqual(plan.sections.map(s=>[s.startMeasure,s.endMeasure]),expected);
   assert.deepEqual(plan.sections.map(s=>s.id),['intro','verse','pre','chorus','outro']);
 }
 assert.throws(()=>ai.songForm(input,'イントロ1〜8小節、サビ8〜64小節',170),/重複/);
 assert.throws(()=>ai.songForm(input,'イントロ1〜8小節、サビ10〜64小節',170),/抜け/);
});
