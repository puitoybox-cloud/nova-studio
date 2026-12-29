const test=require('node:test'),assert=require('node:assert/strict');
require('../music-studio.js');
require('../music-studio-ai-composition.js');
function fixture({beats=4,bpm=120,rate=16000,length=24,sections=false,flat=false,silent=false}={}){
  const channel=Array.from({length:rate*length},(_,i)=>{
    if(silent)return 0;
    const t=i/rate,beat=t*bpm/60,dt=beat-Math.floor(beat);
    const weight=flat||Math.floor(beat)%beats?0.09:0.8;
    const pulse=weight*Math.exp(-dt*24)*Math.sin(2*Math.PI*440*t);
    const bed=sections?0.13*Math.sin(2*Math.PI*(t>=8&&t<16?1800:90)*t):0;
    return pulse+bed;
  });
  return new Blob([MusicStudio.pcmEncodeWav({sampleRate:rate,channels:[channel]})],{type:'audio/wav'});
}
const analyze=options=>MusicStudioAIComposition.analyzeWavTempo(fixture(options));
for(const beats of [3,4])for(const bpm of [100,120,150])test('MS03-A04 '+beats+'/4 '+bpm+' BPM accented PCM',async()=>{
  const result=await analyze({beats,bpm});
  assert.equal(result.meters?.find(m=>Math.abs(m.bpm-bpm)<=2)?.meter,beats+'/4',JSON.stringify(result));
});
test('MS03-A04 silence, short input and unaccented beats never force a time signature',async()=>{
  for(const options of [{silent:true},{length:3},{flat:true}]){
    const r=await analyze(options);
    assert.equal(r.meters?.length||0,0,JSON.stringify(r));
  }
});
test('MS03-A05 detects two sustained timbre transitions within one second',async()=>{
  const r=await analyze({sections:true});
  assert.equal(r.sections.length,2,JSON.stringify(r));
  assert.ok(r.sections.every(({seconds},i)=>Math.abs(seconds-[8,16][i])<=1));
});
test('MS03-A05 constant pulse and silence have no sections',async()=>{
  for(const options of [{flat:true},{silent:true}])assert.deepEqual((await analyze(options)).sections,[]);
});
test('initial release decisions reference all 25 outstanding baseline requirements exactly once',()=>{
  const ledger=require('../docs/music-studio/MACLESS_REQUIREMENTS_V1.json'),{items}=ledger.initialRelease20261229;
  const ids=new Set(ledger.requirements.map(r=>r.id));
  assert.equal(new Set(items.map(i=>i.id)).size,25);
  assert.deepEqual(['retain','flow','simplified','excluded'].map(key=>items.filter(i=>i.treatment===key).length),[13,4,2,6]);
  for(const [index,item] of items.entries()){
    assert.equal(item.number,index+1);
    assert.ok(ids.has(item.id)&&item.related.every(id=>ids.has(id)));
    assert.ok(item.related.includes(item.id.slice(0,5)+'B01'));
  }
});
