'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
for(const name of ['meter-map','measure-locks','editor','ai-workflow','ai-composition'])require('../music-studio-'+name+'.js');
const ai=global.MusicStudioAIWorkflow,model=global.MusicStudioAIComposition;
const motif=[60,67,64,69,62].map(pitch=>({pitch,velocity:86}));
const form=key=>ai.suggestNewSong({bars:24,preserveBars:true},'BPM170 キー'+key+' Bメロ8小節、サビ16小節','');

test('all five themes voice the actual fifth and retain the next-root pickup into a new phrase',()=>{
  for(const key of ['Am','Dm','G#m','Ebm','C']){
    const plan=form(key);
    assert.equal(plan.key,key);
    let altered=0,perfect=0,pickups=0;
    for(let i=0;i<5;i++){
      const take=model.themeSketch(plan,i,motif,{low:57,high:77});
      const harmony=take.chords.map(symbol=>model.ensembleChords(symbol)[0]);
      for(const {startTick,pitch} of take.notes.bass){
        const bar=Math.floor(startTick/1920),chord=harmony[bar];
        if((bar+1)%4===0&&startTick%1920===1680){
          assert.equal(pitch%12,harmony[bar+1].root);
          pickups++;
        }else if(pitch%12!==chord.root){
          const fifth=(pitch-chord.root)%12;
          assert.equal(fifth,chord.symbol.endsWith('dim')?6:7,key+' / '+'ABCDE'[i]+' / '+(bar+1)+' / '+chord.symbol);
          if(fifth===6)altered++;
          else perfect++;
        }
      }
    }
    assert.ok(perfect>0&&pickups>0);
    if(key.endsWith('m'))assert.ok(altered>0);
    else assert.equal(altered,0);
  }
});
test('bass-only rewrites follow altered chords and explicit slash bass, without changing other tracks',()=>{
  const {projectInput,midiData}=ai.confirmNewSongPlan(form('Am'));
  const symbols=['Bdim','Edim7','Bm7b5','Caug','Em','C','C/E','G/B'];
  midiData.sectionChords=[...symbols,...symbols,...symbols];
  for(const t of midiData.tracks)t.notes=Array.from({length:24},(_,i)=>({
    id:t.id+i,pitch:t.id==='drums'?36:60,startTick:1920*i,durationTicks:480,velocity:88
  }));
  const p={...projectInput,midiData,revision:1,musicalSettings:{bpm:170,key:'Am'}};
  const s=global.MusicStudioEditor.createCoordinatedSession(p),before=structuredClone(s.midiData);
  const command={action:'rewrite',target:'bass',first:1,last:8};
  for(const variant of [0,1]){
    const next=ai.sectionMutation(p,s,{},command,variant).midi;
    const notes=next.tracks.find(t=>t.id==='bass').notes;
    const pulse=tick=>notes.filter(n=>n.startTick<8*1920&&n.startTick%1920===tick).map(n=>n.pitch%12);
    assert.deepEqual(pulse(0),[11,4,11,0,4,0,4,11]);
    assert.deepEqual(pulse(1680),[5,10,5,8,11,7,4,11]);
    for(const t of before.tracks){
      const untouched=next.tracks.find(n=>n.id===t.id).notes;
      if(t.id==='bass')assert.deepEqual(untouched.filter(n=>n.startTick>=8*1920),t.notes.slice(8));
      else assert.deepEqual(untouched,t.notes);
    }
    assert.deepEqual(next.sectionChords,before.sectionChords);
    assert.deepEqual(s.midiData,before);
  }
});
