'use strict';

const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {mkdtemp, readFile, rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {extname, join, resolve, sep} = require('node:path');
const {chromium} = require('playwright');

const root = resolve(__dirname, '..');
const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css'};

async function main() {
  const server = createServer(async (req, res) => {
    const file = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(root + sep)) {res.writeHead(404).end();return;}
    try {res.writeHead(200, {'Content-Type':types[extname(file)] || 'application/octet-stream'}).end(await readFile(file));}
    catch {res.end();}
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const work = await mkdtemp(join(tmpdir(),'nova-legacy-'));
  const outside = [], errors = [];
  let context;
  async function open(profile) {
    context = await chromium.launchPersistentContext(join(work,profile),{
      headless:true, executablePath:process.env.CHROME_EXECUTABLE
    });
    await context.route('**/*', route => {
      if (route.request().url().startsWith(origin+'/')) return route.continue();
      if (!/^(blob|data):/.test(route.request().url())) outside.push(route.request().url());
      return route.abort();
    });
    const page = context.pages()[0];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin+'/music-studio.html');
    await page.waitForFunction(() => MusicStudio.state.loaded);
    return page;
  }
  try {
    let page=await open('source');
    const source=await page.evaluate(async()=>{
      const a=MusicStudio,r=a.indexedDbRepository();
      a.setRepository(r);
      let p=a.makeProject({projectId:'material',projectName:'素材原本',key:'Dm',bpm:97,
        midiData:{ppq:480,tempo:97,totalTick:3840,timeSignature:{numerator:4,denominator:4},
          tracks:[{id:'melody',part:'melody',channel:1,name:'Melody',notes:[{id:'a',pitch:62,startTick:0,durationTicks:480,velocity:80},
            {id:'b',pitch:65,startTick:1920,durationTicks:480,velocity:80}]}]}});
      p=a.pcmImport(p,{sampleRate:8000,channels:[Array.from({length:20000},(_,i)=>.1*Math.sin(i/29))]},'元PCM');
      await r.put(p);await a.refresh();
      const pcm=p.pcmMix.assets[0],wav=a.pcmEncodeWav(pcm.original);
      a.pcmOpen(p.projectId);
      const attached=await a.pcmImportLongFile(new File([wav],'original.wav'),p.projectId);
      if(!attached.ok)throw Error(attached.error);
      const references=[
        ['original.wave','audio/wav',Array.from(new Uint8Array(wav))],
        ['original.aiff','audio/aiff',Array.from(Uint8Array.from(atob('Rk9STQAAAD5BSUZGQ09NTQAAABIAAQAAAAgAEEAL+gAAAAAAAABTU05EAAAAGAAAAAAAAAAAAAAFawoyDcUPtg/NDgUKlA=='),c=>c.charCodeAt(0)))],
        ['original.caf','audio/x-caf',Array.from(Uint8Array.from(atob('Y2FmZgABAABkZXNjAAAAAAAAACBAv0AAAAAAAGxwY20AAAAAAAAAAgAAAAEAAAABAAAAEGNoYW4AAAAAAAAADABkAAEAAAAAAAAAAGluZm8AAAAAAAAAGQAAAAFlbmNvZGVyAExhdmY2MS43LjEwMwBkYXRhAAAAAAAAABQAAAAAAAAFawoyDcUPtg/NDgUKlA=='),c=>c.charCodeAt(0)))]
      ];
      for(const [name,type,bytes] of references){
        const file=new File([new Uint8Array(bytes)],name,{type});
        if(!a.inspectAudioReference(file).ok)throw Error('reference type rejected: '+name);
        const kept=await a.retainReferenceFile(p.projectId,'fileReferences',-1,file);
        if(!kept.ok)throw Error(kept.error);
      }
      const before=await r.get(p.projectId);
      const cancelled=new AbortController();cancelled.abort();
      const calls=[
        await a.materialCaptureAudio(p.projectId,{assetId:attached.assetId,name:'範囲外',startFrame:20000,endFrame:20001}),
        await a.materialCaptureAudio(p.projectId,{assetId:attached.assetId,name:'取消',signal:cancelled.signal})
      ];
      if(calls.some(x=>x.ok)||JSON.stringify(await r.get(p.projectId))!==JSON.stringify(before))
        throw Error('a failed material capture wrote to the project');
      const add=IDBObjectStore.prototype.add;
      for(const cancel of [true,false]){
        const controller=new AbortController();
        let staged;
        IDBObjectStore.prototype.add=function(record,...args){
          const op=add.call(this,record,...args);
          if(this.name==='longWavBinaries'){
            staged=record.id;
            if(cancel)controller.abort();
            else this.transaction.abort();
          }
          return op;
        };
        try{
          const attempt=await a.materialCaptureAudio(p.projectId,{assetId:attached.assetId,
            name:'中断',signal:controller.signal});
          if(attempt.ok||!staged||await r.getLongWav(staged)||JSON.stringify(await r.get(p.projectId))!==JSON.stringify(before))
            throw Error('interrupted material save leaked metadata or bytes');
        }finally{IDBObjectStore.prototype.add=add}
      }
      for(const [name,opts] of [['全体',{}],['WAV範囲',{startFrame:16380,endFrame:16420}],['PCM範囲',{assetId:pcm.id,startFrame:4,endFrame:12}]]){
        const result=await a.materialCaptureAudio(p.projectId,{assetId:attached.assetId,name,...opts});
        if(!result.ok)throw Error(result.error);
      }
      for(const [name,opts] of [['MIDI全体',{}],['MIDI範囲',{startTick:1920,endTick:3840}]]){
        const result=await a.materialCapture(p.projectId,{name,...opts});
        if(!result.ok)throw Error(result.error);
      }
      const saved=await r.get(p.projectId), archive=await a.createLongWavArchive();
      const read=async id=>Array.from(new Uint8Array(await (await a.pcmLoadLongWav(p.projectId,id)).arrayBuffer()));
      const files=await Promise.all(saved.longWavAssets.map(asset=>read(asset.id)));
      const materialJson=a.materialExport(p.projectId).text;
      const midiFiles=saved.materialLibrary.map(item=>Array.from(MusicStudioMidi.createMidiFile(item.midiData).bytes));
      return {before,saved,materialJson,midiFiles,references,archive:Array.from(new Uint8Array(await archive.arrayBuffer())),files,
        clips:[[16380,16420],[4,12]].map(([start,end])=>Array.from(new Uint8Array(a.pcmEncodeWav({sampleRate:8000,
          channels:pcm.original.channels.map(c=>c.slice(start,end))}))))};
    });
    assert.deepEqual(source.saved.midiData,source.before.midiData);
    assert.deepEqual(source.saved.pcmMix,source.before.pcmMix);
    assert.deepEqual(source.files[0],source.files[1]);
    assert.deepEqual(source.files.slice(2),source.clips);
    assert.equal(source.saved.materialLibrary.length,2);
    assert.equal(source.saved.materialLibrary[1].midiData.tracks[0].notes[0].startTick,0);
    await context.close();
    page=await open('source');
    assert.deepEqual(await page.evaluate(()=>MusicStudio.indexedDbRepository().get('material')),source.saved);
    await context.close();
    page=await open('destination');
    const copy=await page.evaluate(async ({archive,materialJson,midiFiles,files})=>{
      const a=MusicStudio;
      const restored=await a.restoreLongWavArchive(new Blob([new Uint8Array(archive)]),{settings:false});
      if(!restored.ok)throw Error(restored.error);
      const p=restored.projects[0];
      const references=await Promise.all(p.fileReferences.map(async (_,i)=>{
        const file=await a.loadReferenceFile(p.projectId,'fileReferences',i);
        return Array.from(new Uint8Array(await file.blob.arrayBuffer()));
      }));
      const readImport=async (bytes,i)=>{
        const checked=await a.inspectMidiFile(new File([new Uint8Array(bytes)],'material-'+i+'.mid',{type:'audio/midi'}));
        if(!checked.ok)throw Error('MIDI material inspection failed');
        const imported=await a.saveMidiImport('new');
        if(!imported.ok)throw Error(imported.error||imported.message);
        return imported.project.midiData.tracks.flatMap(track=>track.notes.map(note=>[note.pitch,note.startTick]));
      };
      const midi=[];
      for(const [i,bytes] of midiFiles.entries())midi.push(await readImport(bytes,i));
      const material=await a.materialImport(p.projectId,new File([materialJson],'materials.json',{type:'application/json'}));
      if(!material.ok||material.count!==2)throw Error(material.error||'material JSON import failed');
      const section=await a.materialCreate(p.projectId,p.materialLibrary[1].id,{bpm:110,targetKey:'Em'});
      if(!section.ok)throw Error(section.error);
      const json=await a.exportProject(section.project.projectId);
      const imported=await a.importText(json.text);
      if(!imported.ok)throw Error(imported.error||imported.message);
      const wavProject=await a.importText(json.text);
      if(!wavProject.ok)throw Error(wavProject.error||wavProject.message);
      a.pcmOpen(wavProject.project.projectId);
      const wavRoundTrips=[];
      for(const [i,bytes] of files.slice(1).entries()){
        const loaded=await a.pcmImportLongFile(new File([new Uint8Array(bytes)],'material-'+i+'.wav'),wavProject.project.projectId);
        if(!loaded.ok)throw Error(loaded.error);
        const saved=await a.pcmLoadLongWav(wavProject.project.projectId,loaded.assetId);
        wavRoundTrips.push(Array.from(new Uint8Array(await saved.arrayBuffer())));
      }
      return {p,references,midi,section:section.project,projectJson:imported.project,wavRoundTrips,
        files:await Promise.all(p.longWavAssets.map(async asset=>
          Array.from(new Uint8Array(await (await a.pcmLoadLongWav(p.projectId,asset.id)).arrayBuffer()))))};
    },source);
    assert.deepEqual(copy.files,source.files);
    assert.deepEqual(copy.wavRoundTrips,source.files.slice(1));
    assert.deepEqual(copy.references,source.references.map(row=>row[2]));
    assert.deepEqual(copy.midi,[[[62,0],[65,1920]],[[65,0]]]);
    assert.deepEqual(copy.section.musicalSettings,copy.projectJson.musicalSettings);
    assert.deepEqual(copy.section.midiData.tracks,copy.projectJson.midiData.tracks);
    assert.equal(copy.projectJson.musicalSettings.bpm,110);
    assert.equal(copy.projectJson.musicalSettings.key,'Em');
    assert.deepEqual(copy.p.midiData,source.saved.midiData);
    assert.deepEqual(copy.p.pcmMix,source.saved.pcmMix);
    assert.deepEqual(copy.p.materialLibrary,source.saved.materialLibrary);
    assert.deepEqual(copy.p.musicalSettings,source.saved.musicalSettings);
    const receipts=copy.p.productionHistory.filter(event=>event.type==='audio-material-capture');
    assert.deepEqual(receipts.map(event=>event.assetId),copy.p.longWavAssets.slice(1).map(asset=>asset.id));
    assert.deepEqual(receipts.map(event=>[event.startFrame,event.endFrame,event.bpm,event.key]),[[0,20000,97,'Dm'],[16380,16420,97,'Dm'],[4,12,97,'Dm']]);
    assert.deepEqual(errors,[]);
    assert.deepEqual(outside,[]);
    console.log(JSON.stringify({wholeWavByteMatch:true,clips:2,midiMaterials:2,sourceUnchanged:true,
      restart:true,separateProfile:true,restoredAssets:copy.files.length,retainedReferences:copy.references.length,standaloneMidi:copy.midi.length,standaloneWav:copy.wavRoundTrips.length,projectJson:true,cancelledAndInvalidNoWrites:true,transactionRollback:true}));
  } finally {
    await context?.close();
    await new Promise(resolve=>server.close(resolve));
    await rm(work,{recursive:true,force:true});
  }
}

main().catch(error=>{console.error(error);process.exitCode=1;});
