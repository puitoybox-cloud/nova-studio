'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
require('../music-studio.js');
require('../music-studio-ai-composition.js');

// Known digital pulses with a pitched bed. This is not the real-song corpus.
function signal(bpm,{rate=24000,meter=4,seconds=22,half=false,change=false}={}){
  const data=new Float32Array(rate*seconds);
  for(let i=0;i<data.length;i++){
    const t=i/rate,beat=Math.floor(t*bpm/60),phase=t-beat*60/bpm;
    const pulse=change&&beat>=32?(beat-32)%3:beat%meter;
    const accent=half?(beat%2===0?1:.58):pulse===0?1:.35;
    const kick=.55*accent*Math.sin(2*Math.PI*59*phase)*Math.exp(-34*phase);
    const f=[261.6,329.6,392,293.7][Math.floor(beat/meter)%4];
    data[i]=kick+.15*Math.sin(2*Math.PI*f*t)+.08*Math.sin(3*Math.PI*f*t);
  }
  return MusicStudio.vocalWav([data],rate).blob;
}
const analyze=blob=>MusicStudioAIComposition.analyzeWavTempo(blob);
test('fast non-integral beat periods retain the pulse and meter alongside slower aliases',async()=>{
  for(const bpm of [160,165,170,175,185]){
    const result=await analyze(signal(bpm));
    assert.ok(result.candidates.some(c=>Math.abs(c.bpm-bpm)<=2),String(bpm));
    assert.ok(result.meters.some(c=>Math.abs(c.bpm-bpm)<=2&&c.meter==='4/4'),String(bpm));
    assert.ok(result.candidates.length<=3&&result.candidates.every(c=>Number.isFinite(c.score)));
  }
});
test('slow pulse, triple meter, half-time ambiguity and a real change of accent grouping',async()=>{
  const slow=await analyze(signal(72,{rate:22050}));
  assert.ok(slow.candidates.some(c=>Math.abs(c.bpm-72)<=2));
  const triple=await analyze(signal(96,{meter:3}));
  assert.ok(triple.meters.some(c=>c.meter==='3/4'&&Math.abs(c.bpm-96)<=2));
  const half=await analyze(signal(144,{half:true}));
  assert.ok(Math.abs(half.candidates[0].bpm-144)<=2);
  assert.ok(half.candidates.some(c=>Math.abs(c.bpm-72)<=2));
  const change=await analyze(signal(120,{change:true,seconds:34}));
  assert.ok(change.meterChanges.some(c=>c.from==='4/4'&&c.to==='3/4'&&Math.abs(c.seconds-16)<=2));
});
test('short and silent input cannot produce a confident pulse',async()=>{
  assert.equal((await analyze(signal(120,{seconds:4}))).reason,'short');
  assert.equal((await analyze(MusicStudio.vocalWav([new Float32Array(80000)],8000).blob)).reason,'no-pulse');
});
