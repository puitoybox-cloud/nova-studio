const fs=require('node:fs'),assert=require('node:assert/strict');
for(const n of ['-editor','-meter-map','-measure-locks','-midi-parser','-ai-workflow','-ai-assistant-ui','-ai-composition','-ai-assistant-panel','-playback','-midi'])require('../../music-studio'+n+'.js');
const src=fs.readFileSync(__dirname+'/../../music-studio.js','utf8');
eval(src.replace(/}\)\(typeof window/,'Object.assign(root,{archiveBinaries,longWavDigest,archiveValidateProjects,archiveMidiHistories});})(typeof window'));
(async()=>{
const f=await fs.openAsBlob(process.argv[2]),head=new DataView(await f.slice(0,12).arrayBuffer());
assert.equal(head.getUint32(0),0x4e4f5641);assert.equal(head.getUint32(4,true),1);
let at=12+head.getUint32(8,true);
const m=JSON.parse(await f.slice(12,at).text());assert.equal(m.format,'nova-long-wav-archive-v1');
const files=[...new Map(m.projects.flatMap(p=>archiveBinaries(p)).map(a=>[a.id,a])).values()];
assert.equal(files.length,m.entries.length);let wav=0;
for(const [i,a] of files.entries()){
 assert.equal(a.id,m.entries[i].id);assert.equal(a.size,m.entries[i].size);
 const b=f.slice(at,at+a.size);at+=a.size;
 assert.deepEqual(await longWavDigest(b),a.hashes);
 if(a.format!=='nova-reference-binary-v1'){
 let frames=0;for await(const chunk of MusicStudio.pcmDecodeWavStream(b)){frames+=chunk.channels[0].length;assert.equal(chunk.channels.length,a.channels);assert.equal(chunk.sampleRate,a.sampleRate)}
 assert.equal(frames,a.frames);wav++;
 }
}
assert.equal(at,f.size);console.log({projects:m.projects.length,files:files.length,wav,at});
archiveValidateProjects(m.projects);archiveMidiHistories(m.midiHistories);console.log('validated');
})().catch(e=>{console.log(e.message.slice(0,120),e.stack.split('\n')[1]);process.exitCode=1});
