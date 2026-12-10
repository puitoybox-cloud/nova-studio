const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const test=require('node:test');
const panel=fs.readFileSync('music-studio-ai-assistant-panel.js','utf8');
const context={};
vm.runInNewContext(panel.replace('  root.MusicStudioAIAssistantPanel={',
  '  root.phrasing={expressiveVocalNotes,animeVocalPhrase,joinVocalPhrases};\n  root.MusicStudioAIAssistantPanel={'),context);
const {expressiveVocalNotes,animeVocalPhrase,joinVocalPhrases}=context.phrasing;
const ppq=480,bar=1920;
const chord={root:0,pcs:[0,4,7]};
const chords=[chord,chord];
const note=(startTick,pitch,durationTicks=100)=>({startTick,pitch,durationTicks,velocity:90});

test('a short grid-aligned stepwise figure survives and overlapping raw notes cannot qualify',()=>{
 const raw=[note(0,60),note(120,62),note(240,64),note(960,67)];
 const shaped=animeVocalPhrase(raw,chords,{mode:'major',pc:0},ppq,57,77,1,null,[],raw);
 assert.deepEqual(Array.from(shaped.slice(0,3),n=>[n.startTick,n.pitch]),[[0,60],[120,62],[240,64]]);
 assert.equal(joinVocalPhrases(shaped,ppq,120).filter(n=>n.startTick<=240).length,3);
 assert.ok(shaped.every((n,i)=>i===0||shaped[i-1].startTick+shaped[i-1].durationTicks<=n.startTick));
 const overlap=[note(0,60,160),...raw.slice(1)];
 assert.equal(expressiveVocalNotes(overlap,ppq,bar*2,0,chords).figures.size,0);
 const duplicate=[note(0,65),...raw];
 assert.equal(expressiveVocalNotes(duplicate,ppq,bar*2,0,chords).figures.size,0);
});

test('a sustained chord-tone jump with contrary resolution can keep an octave',()=>{
 const raw=[note(1680,60,180),note(1920,72,420),note(2400,71,220)];
 assert.ok(expressiveVocalNotes(raw,ppq,bar*2,0,chords).leaps.has(bar));
 const ordinary=animeVocalPhrase(raw,chords,{mode:'major',pc:0},ppq,57,77,1,null,[]);
 const expressive=animeVocalPhrase(raw,chords,{mode:'major',pc:0},ppq,57,77,1,null,[],raw);
 assert.ok(ordinary.find(n=>n.startTick===bar).pitch<72);
 assert.equal(expressive.find(n=>n.startTick===bar).pitch,72);
 const unresolved=[...raw.slice(0,2),note(2400,74)];
 assert.equal(expressiveVocalNotes(unresolved,ppq,bar*2,0,chords).leaps.size,0);
});
