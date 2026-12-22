'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
for(const name of ['meter-map','measure-locks','editor','ai-workflow','ai-composition'])require('../music-studio-'+name+'.js');
const ai=global.MusicStudioAIWorkflow;
const input={bpm:120,bars:16,numerator:4,denominator:4};
const plan=(brief,options={},settings=null)=>ai.suggestNewSong({...input,...options},'BPM120 '+brief,'',settings);

test('rhythmic notation must not become a song duration',()=>{
  for(const notation of ['8分音符','付点16分休符','８分の６拍子','16分のフレーズ','8分刻み','16分音符の連打']){
    const meter=notation.includes('拍子')?{numerator:6,denominator:8}:{};
    assert.equal(plan(notation,meter).bars,16,notation);
    assert.equal(plan(notation+' 90秒',meter).bars,meter.numerator?60:45,notation);
  }
  assert.equal(plan('全24小節、16分音符を使う').bars,24);
  assert.equal(plan('4分の3拍子 1分30秒',{numerator:3}).bars,60);
});
test('Japanese half-minutes, fractions and equivalent durations survive the MIDI handoff',()=>{
  for(const brief of ['３分半','3.5分','3分30秒','210秒','3分30秒（210秒）']){
    for(const settings of [null,{genre:'pop',bpm:90,key:'Dm'}]){
      const song=plan(brief,{},settings);
      assert.equal(song.bars,105,brief);
      assert.equal(ai.confirmNewSongPlan(song).midiData.totalTick,105*1920);
    }
  }
  assert.equal(plan('3分間').bars,90);
  assert.equal(plan('3分の曲').bars,90);
});
test('conflicting manual duration and measures are never silently discarded',()=>{
  assert.throws(()=>plan('アニメOP',{duration:'90',preserveBars:true,bars:64}),/一致/);
  assert.throws(()=>plan('90秒',{duration:'3',durationUnit:'min'}),/一致/);
  assert.throws(()=>plan('90秒、180秒'),/一致/);
  assert.throws(()=>plan('32小節、合計64小節'),/一致/);
  assert.equal(plan('32小節ではなく64小節').bars,64);
  assert.equal(plan('90秒ではなく1分半').bars,45);
  assert.equal(plan('1分半',{duration:'90',preserveBars:true,bars:45}).bars,45);
  assert.throws(()=>plan('0秒'),/正の/);
  assert.throws(()=>plan('アニメOP',{duration:0}),/正の/);
  assert.throws(()=>plan('100016小節'),/10000/);
});
test('combine counts and contiguous intervals without dropping sections',()=>{
  const form='イントロ4小節、Aメロ5〜12小節、Bメロ4小節、サビ17〜32小節';
  for(const song of [plan(form),plan('全32小節',{form})]){
    assert.deepEqual(song.sections.map(s=>[s.id,s.startMeasure,s.endMeasure]),
      [['intro',1,4],['verse',5,12],['pre',13,16],['chorus',17,32]]);
  }
  assert.throws(()=>plan('イントロ4小節、サビ4〜8小節'),/重複/);
  assert.throws(()=>plan('イントロ→Aメロ8小節→サビ16小節'),/長さ/);
  assert.throws(()=>plan('Aメロ8小節＋サビ'),/長さ/);
  assert.equal(plan('Bメロ8小節＋サビ16小節。サビは豪華に').bars,24);
});
test('short commands resolve exactly one section and retain ambiguity and negation guards',()=>{
  const items=plan('Aメロ8小節、サビ8小節').sections;
  const parse=brief=>ai.sectionInstruction(brief,items,16);
  for(const brief of ['サビだけ再作曲','サビのみ作り直して','歌詞を維持して、サビの主旋律だけ再生成','９～１６小節の旋律を再作曲してください。']){
    assert.deepEqual(parse(brief),{action:'rewrite',first:9,last:16,target:'melody'},brief);
  }
  assert.equal(parse('サビのドラムのみ再生成').target,'drums');
  assert.equal(parse('サビの伴奏だけ再作曲').target,'accompaniment');
  assert.equal(parse('サビのドラムだけ変えないで'),null);
  assert.equal(parse('サビだけ再作曲しない'),null);
  assert.throws(()=>ai.sectionInstruction('サビだけ再作曲',plan('サビ8小節、サビ8小節').sections,16),/特定/);
});
test('both chorus previews preserve the source, prefix, instruments, lyrics, locked notes and chords',()=>{
  const song=plan('Aメロ8小節、サビ8小節'),{projectInput,midiData}=ai.confirmNewSongPlan(song);
  for(const t of midiData.tracks)t.notes=Array.from({length:16},(_,i)=>({
    id:t.id+i,pitch:t.id==='drums'?36:60,startTick:1920*i,durationTicks:480,velocity:88,locked:i===10
  }));
  midiData.sectionChords=Array(16).fill('C');
  const p={...projectInput,midiData,revision:1,musicalSettings:{bpm:120,key:'C'},
    syllableAssignments:[{trackId:'melody',assignments:[{noteId:'melody9',syllable:'き'}]}]};
  const s=global.MusicStudioEditor.createCoordinatedSession(p);
  const before=structuredClone(s.midiData),project=structuredClone(p);
  const cmd=ai.sectionInstruction('歌詞を維持して、サビの主旋律だけ再作曲',p.sections,16);
  for(const variant of [0,1]){
    const next=ai.sectionMutation(p,s,{},cmd,variant).midi;
    for(const t of before.tracks){
      const notes=next.tracks.find(n=>n.id===t.id).notes;
      if(t.id!=='melody'){assert.deepEqual(notes,t.notes);continue}
      assert.deepEqual(notes.slice(0,8),t.notes.slice(0,8));
      assert.deepEqual(notes[10],t.notes[10]);
      assert.notDeepEqual(notes,t.notes);
      const timing=({id,startTick,durationTicks})=>({id,startTick,durationTicks});
      assert.deepEqual(notes.map(timing),t.notes.map(timing));
    }
    assert.deepEqual(next.sectionChords,before.sectionChords);
    assert.deepEqual(s.midiData,before);
    assert.deepEqual(p,project);
  }
});
