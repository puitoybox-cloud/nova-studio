'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),vm=require('node:vm'),fs=require('node:fs');
const hash=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const type='application/vnd.nova.stems-v1';
async function submit(fault){
  const project={projectId:'song'},calls=[];
  const api={state:{projects:[project]},selectedMidiProject:()=>project,importExternalSongFile(){},logicImportStemReturns(entries,id,options){
    calls.push({entries,id,options});return {ok:true};
  }};
  const source=Buffer.from('source'),file=new File([source],'original.wav',{type:'audio/wav'});
  const wav=Buffer.alloc(52);wav.write('RIFF');wav.writeUInt32LE(44,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);
  wav.writeUInt16LE(1,20);wav.writeUInt16LE(2,22);wav.writeUInt32LE(48000,24);wav.writeUInt32LE(192000,28);
  wav.writeUInt16LE(4,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(8,40);
  if(fault==='wav')wav[22]=1;
  const audioStems=['vocals','drums','bass','guitar','piano','other'].map(name=>({name,fileName:name+'.wav',
    sha256:hash(wav),channels:2,sampleRate:48000,frames:2,byteLength:wav.length}));
  if(fault==='order')audioStems.reverse();
  if(fault==='timing')audioStems[3].frames++;
  if(fault==='size')for(const row of audioStems){row.frames=30000000;row.byteLength=44+4*row.frames}
  const header=Buffer.from(JSON.stringify({ok:true,localOnly:true,strictRuntime:false,model:'htdemucs_6s',
    pipelineRevision:2,sourceSha256:hash(fault==='source'?'another':source),audioStems}));
  const length=Buffer.alloc(4);length.writeUInt32BE(fault==='header'?20000:header.length);
  let buffer=Buffer.concat([length,header,...Array(6).fill(wav)]);
  if(fault==='truncated')buffer=buffer.subarray(0,-1);
  if(fault==='extra')buffer=Buffer.concat([buffer,Buffer.alloc(1)]);
  if(fault==='digest')buffer[buffer.length-1]++;
  let confirmations=0;
  const w={MusicStudio:api,Blob,File,Uint8Array,TextDecoder,AbortController,crypto,setTimeout,location:{hash:'#song'},
    confirm(){confirmations++;return fault!=='decline'||confirmations===1},
    fetch:async(url,options)=>{
      assert.equal(options.headers.Accept,type);
      let pos=0;
      return new Response(new ReadableStream({pull(c){
        if(pos===buffer.length)return c.close();
        if(pos>header.length&&fault==='cancel')w.MusicStudioAudioPipeline.cancelSeparatedAudio();
        if(pos>header.length&&fault==='changed')w.location.hash='#another';
        const end=Math.min(buffer.length,pos+13);c.enqueue(buffer.subarray(pos,end));pos=end;
      }}),{headers:{'Content-Type':type}});
    }};
  w.window=w;
  vm.runInNewContext(fs.readFileSync(__dirname+'/../music-studio-audio-pipeline.js','utf8'),w);
  const result=await w.MusicStudioAudioPipeline.importSeparatedAudio(file);
  return {result,calls,file};
}
test('six stems arrive across arbitrary packet boundaries before a single commit',async()=>{
  const {result,calls,file}=await submit();
  assert.ok(result.ok,result.error);assert.equal(calls.length,1);
  assert.equal(calls[0].entries.length,6);assert.equal(calls[0].options.sourceFile,file);
  assert.equal(calls[0].options.model,'htdemucs_6s');
});
for(const fault of ['header','order','size','timing','source','wav','truncated','extra','digest','cancel','changed','decline']){
  test('stem stream never commits after '+fault,async()=>{
    const {calls,result}=await submit(fault);
    assert.equal(calls.length,0);assert.equal(result.ok,false);
  });
}
