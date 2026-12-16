const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const test=require('node:test');
const panel=fs.readFileSync('music-studio-ai-assistant-panel.js','utf8');
const context={};
vm.runInNewContext(panel.replace('  root.MusicStudioAIAssistantPanel={',
  '  root.phrasing={expressiveVocalNotes,animeVocalPhrase,joinVocalPhrases,voiceAnimeExcerpt};\n  root.MusicStudioAIAssistantPanel={'),context);
const {expressiveVocalNotes,animeVocalPhrase,joinVocalPhrases,voiceAnimeExcerpt}=context.phrasing;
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

test('the excerpt retains every attack, states the hook twice and opens up the chorus without consecutive jumps',()=>{
 const source=Array.from({length:96},(_,i)=>note(i*ppq,60,300));
 const before=JSON.stringify(source),key={pc:0,mode:'major'},rows=Array(24).fill(chord);
 const line=voiceAnimeExcerpt(source,rows,key,ppq,57,77);
 assert.equal(JSON.stringify(source),before);
 assert.deepEqual(Array.from(line,n=>[n.startTick,n.velocity]),source.map(n=>[n.startTick,n.velocity]));
 assert.ok(line.every((n,i)=>n.pitch>=57&&n.pitch<=77&&(!i||Math.abs(n.pitch-line[i-1].pitch)<=7)));
 const mean=a=>a.reduce((sum,n)=>sum+n.pitch,0)/a.length;
 assert.ok(mean(line.slice(32))>mean(line.slice(0,32)));
 assert.deepEqual(line.slice(32,40).map(n=>n.pitch),line.slice(64,72).map(n=>n.pitch));
 assert.equal(line.at(-1).pitch%12,0);
 assert.equal(voiceAnimeExcerpt(source,rows.slice(1),key,ppq,57,77),source);
});

test('a protected quick turn and resolving leap keep their contour, with space for breath between phrases',()=>{
 const source=[note(0,60),note(120,62),note(240,64),note(1200,60),note(1920,72),note(2400,71),note(3840,67)];
 const line=voiceAnimeExcerpt(source,Array(24).fill(chord),{pc:0,mode:'major'},ppq,57,77);
 assert.deepEqual(Array.from(line.slice(0,6),n=>n.pitch),[60,62,64,60,72,71]);
 assert.equal(line[0].durationTicks,100);
 assert.ok(line[2].durationTicks>100);
 assert.equal(line[5].durationTicks,100);
 assert.ok(line.every((n,i)=>!i||line[i-1].startTick+line[i-1].durationTicks<=n.startTick));
 const minor=voiceAnimeExcerpt([note(0,57),note(480,60),note(960,62)],Array(24).fill({root:9,pcs:[9,0,4]}),{pc:9,mode:'minor'},ppq,57,62);
 assert.ok(minor.every(n=>[57,59,60,62].includes(n.pitch)));
});
