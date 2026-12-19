// Keep Studio's original 800 ms release render intact. Make frame-locked
// delivery copies for picture editing, with a 30 ms fade to avoid a cut click.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const dir=process.argv[2],name='NOVA-64-A';
const plan=JSON.parse(fs.readFileSync(path.join(dir,name+'.json')));
assert.equal(plan.bars,64);
assert.deepEqual(plan.sections.map(s=>s.endMeasure),[8,24,32,56,64]);
for(const stem of ['Mix','Lead']){
 const data=fs.readFileSync(path.join(dir,name+'-'+stem+'.wav'));
 assert.equal(data.toString('ascii',8,16),'WAVEfmt ');
 assert.equal(data.readUInt16LE(20),1);
 assert.equal(data.readUInt16LE(22),2);
 assert.equal(data.readUInt32LE(24),48000);
 assert.equal(data.readUInt16LE(34),16);
 assert.equal(data.toString('ascii',36,40),'data');
 const frames=Math.round(64*4*60/170*48000),fade=1440;
 assert.ok(Math.abs((data.length-44)/4-frames-38400)<=1);
 const out=data.subarray(0,44+frames*4);
 out.writeUInt32LE(out.length-8,4);
 out.writeUInt32LE(out.length-44,40);
 for(let i=0;i<fade;i++)for(const channel of [0,2]){
   const offset=44+4*(frames-1-i)+channel;
   out.writeInt16LE(Math.round(out.readInt16LE(offset)*i/(fade-1)),offset);
 }
 fs.writeFileSync(path.join(dir,'NOVA-TV-'+stem+'.wav'),out);
}
