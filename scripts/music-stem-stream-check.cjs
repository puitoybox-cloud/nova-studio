'use strict';
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
async function run(){
  const port=Number(process.env.NOVA_TEST_PORT);
  assert.ok(Number.isInteger(port)&&port>0&&port<65536);
  global.location={hash:'#music-studio/midi-editor/song'};
  global.confirm=()=>true;
  const send=global.fetch;
  global.fetch=(url,options)=>{
    assert.equal(url,'http://127.0.0.1:8766/process-stems');
    assert.equal(options.headers.Accept,'application/vnd.nova.stems-v1');
    return send('http://127.0.0.1:'+port+'/process-stems',options);
  };
  for(const suffix of ['-editor','-playback','-meter-map','-measure-locks','-ai-workflow','-ai-composition','-ai-assistant-ui','-ai-assistant-panel','']){
    require('../music-studio'+suffix+'.js');
  }
  const a=global.MusicStudio,p=a.makeProject({projectId:'song',projectName:'Test',bpm:120});
  p.midiData=MusicStudioEditor.normalizeMidiData({tempo:120,ppq:480,tracks:[{id:'piano',part:'melody',notes:[]}]},p);
  const baseline=JSON.stringify(p),repo=a.memoryRepository([p]),bins=new Map(),fork=repo.compareAndFork;
  repo.kind='indexeddb';repo.getLongWav=async id=>bins.get(id);
  repo.compareAndFork=async(next,id,base,guard,records)=>{
    const result=await fork(next,id,base,guard);
    for(const r of records)bins.set(r.id,r);
    return result;
  };
  a.setRepository(repo);a.state.projects=[p];a.state.settings=a.defaultSettings();a.state.loaded=true;
  a.selectedMidiProject=()=>p;
  require('../music-studio-audio-pipeline.js');
  const input=Buffer.alloc(44+48000*90*2,1);
  input.set(new Uint8Array(a.pcmEncodeWav({sampleRate:48000,channels:[[.01]]})));
  input.writeUInt32LE(input.length-8,4);input.writeUInt32LE(input.length-44,40);
  const file=new File([input],'source.wav',{type:'audio/wav'});
  const result=await MusicStudioAudioPipeline.importSeparatedAudio(file);
  assert.ok(result.ok,result.error);
  assert.equal(JSON.stringify(await repo.get('song')),baseline);
  assert.equal(bins.size,7);
  const saved=await repo.get(result.project.projectId);
  assert.equal(saved.longWavAssets.length,6);
  assert.equal(saved.integrations.logicPro.length,6);
  const hashes=new Set();
  for(const row of saved.longWavAssets){
    assert.equal(row.frames,90*48000);assert.equal(row.channels,2);assert.equal(row.sampleRate,48000);
    const data=await bins.get(row.id).blob.arrayBuffer();
    hashes.add(digest(Buffer.from(data)));
  }
  assert.equal(hashes.size,6);
  assert.equal(digest(Buffer.from(await bins.get(saved.fileReferences.at(-1).binary.id).blob.arrayBuffer())),digest(Buffer.from(input)));
  console.log('PASS: 6 x 90 s PCM stereo + unchanged source, bytes:',saved.longWavAssets.reduce((n,r)=>n+r.size,0));
}
run().catch(e=>{console.error(e);process.exitCode=1});
