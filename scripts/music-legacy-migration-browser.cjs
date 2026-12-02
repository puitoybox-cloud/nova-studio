'use strict';

const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {createServer} = require('node:http');
const {mkdtemp, readFile, rm, writeFile} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {extname, join, resolve, sep} = require('node:path');
const {chromium} = require('playwright');

const root = resolve(__dirname, '..');
const evidenceSource = 'scripts/music-legacy-migration-browser.cjs';
const originalCase = 'Opaque legacy dependency is blocked until its original bytes are retained, then survives an offline archive migration';
const migrationCase = 'Pre-update legacy archive restores settings, MIDI, WAV and history after a real IndexedDB transaction rollback and retry';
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
    let page = await open('source');
    const source = await page.evaluate(async () => {
      const app = MusicStudio, repo = app.indexedDbRepository();
      app.setRepository(repo);
      let project = app.makeProject({projectId:'legacy-score',projectName:'更新前の制作曲',bpm:97,key:'Dm'});
      project.midiData = {ppq:480,tempo:97,tracks:[{notes:[{note:62,start:0,duration:480}]}]};
      project.audioAssets = [{assetId:'old-plugin',name:'Legacy sampler',storage:{reference:'unknown.session'},
        decoder:{type:'unknown-format',settings:{opaque:['v0',42]}}}];
      project.productionHistory = [{id:'pre-update',type:'legacy-review',createdAt:'2026-11-19T00:00:00Z'}];
      await repo.put(project);
      await app.refresh();
      const initial = JSON.stringify(await repo.get(project.projectId));
      let blocked = '';
      try {await app.createLongWavArchive();} catch(error) {blocked=error.message;}
      if (!/external-binaries/.test(blocked) || JSON.stringify(await repo.get(project.projectId))!==initial)
        throw Error('unresolved legacy dependency did not block without mutation: '+blocked);
      const bytes = [0,255,9,13,131,42,0,73];
      const retained = await app.retainReferenceFile(project.projectId,'audioAssets',0,
        new File([new Uint8Array(bytes)],'unknown.session',{type:'application/octet-stream'}));
      if (!retained.ok) throw Error(retained.error);
      const wav = app.pcmEncodeWav({sampleRate:8000,channels:[Array.from({length:801},(_,i)=>0.125*Math.sin(i/8))]});
      app.pcmOpen(project.projectId);
      const tone = await app.pcmImportLongFile(new File([wav],'before-update.wav',{type:'audio/wav'}),project.projectId);
      if (!tone.ok) throw Error(tone.error);
      project = app.versionCapture(await repo.get(project.projectId),'更新前');
      await repo.put(project);
      await app.refresh();
      const settings = await repo.getSettings() || app.defaultSettings();
      settings.projectDefaults.bpm=97;
      await repo.putSettings(settings);
      await app.refresh();
      const archive = await app.createLongWavArchive();
      const header = await archive.slice(0,12).arrayBuffer(), view = new DataView(header);
      const size = view.getUint32(8,true);
      const manifest = JSON.parse(await archive.slice(12,12+size).text());
      delete manifest.midiHistories;
      delete manifest.vocalJournals;
      const metadata = new Blob([JSON.stringify(manifest)]);
      view.setUint32(8,metadata.size,true);
      const legacy = new Blob([header,metadata,archive.slice(12+size)]);
      return {project, bytes, wav:Array.from(new Uint8Array(wav)),
        archive:Array.from(new Uint8Array(await legacy.arrayBuffer())), blocked};
    });
    await context.close();
    page = await open('destination');
    const migrated = await page.evaluate(async bytes => {
      const app = MusicStudio, repo = app.indexedDbRepository();
      app.setRepository(repo);
      await repo.put(app.makeProject({projectId:'destination',projectName:'移行先の既存曲',bpm:122}));
      const current = app.defaultSettings();
      current.projectDefaults.bpm=122;
      await repo.putSettings(current);
      await app.refresh();
      const original = JSON.stringify(await repo.list());
      const settings = JSON.stringify(await repo.getSettings());
      const snapshot = new File([new Uint8Array(bytes)],'pre-update.nova-wav-archive');
      const preview = await app.previewLongWavArchive(snapshot);
      if (!preview.ok || JSON.stringify(await repo.list())!==original) throw Error('legacy preview failed or changed destination');
      const put = IDBObjectStore.prototype.add;
      let aborted = false, staged = [];
      IDBObjectStore.prototype.add = function(value,...args) {
        const request = put.call(this,value,...args);
        if(this.name==='longWavBinaries') staged.push(value.id);
        if(this.name==='projects' && value.productionHistory?.at(-1)?.sourceProjectId==='legacy-score'){
          const transaction=this.transaction;
          request.addEventListener('success',()=>{aborted=true;transaction.abort();});
        }
        return request;
      };
      let failed;
      try {failed=await app.restorePreviewedArchive();}
      finally {IDBObjectStore.prototype.add=put;}
      if (!aborted || failed.ok || staged.length!==2 || JSON.stringify(await repo.list())!==original ||
          JSON.stringify(await repo.getSettings())!==settings ||
          (await Promise.all(staged.map(id=>repo.getLongWav(id)))).some(Boolean)) throw Error('legacy migration rollback leaked data');
      if (!(await app.previewLongWavArchive(snapshot)).ok) throw Error('legacy archive retry preview failed');
      const result = await app.restorePreviewedArchive();
      if (!result.ok || result.projects.length!==1) throw Error(result.error || 'migration retry failed');
      const project = result.projects[0];
      return {id:project.projectId, staged:staged.length, failed:failed.error, destination:JSON.parse(original)[0]};
    },source.archive);
    await context.close();
    page = await open('destination');
    const actual = await page.evaluate(async id => {
      const app = MusicStudio, repo = app.indexedDbRepository();
      app.setRepository(repo);
      const project = await repo.get(id), destination = await repo.get('destination');
      const ref = await app.loadReferenceFile(id,'audioAssets',0);
      const wav = await app.pcmLoadLongWav(id,project.longWavAssets[0].id);
      return {project,destination,bpm:(await repo.getSettings()).projectDefaults.bpm,
        reference:Array.from(new Uint8Array(await ref.blob.arrayBuffer())),
        wav:Array.from(new Uint8Array(await wav.arrayBuffer()))};
    },migrated.id);
    assert.notEqual(actual.project.projectId,source.project.projectId);
    assert.deepEqual(actual.destination,migrated.destination);
    assert.deepEqual(actual.project.musicalSettings,source.project.musicalSettings);
    assert.deepEqual(actual.project.midiData,source.project.midiData);
    assert.deepEqual(actual.project.audioAssets[0].decoder,source.project.audioAssets[0].decoder);
    assert.deepEqual(actual.project.songVersions.checkpoints[0].snapshot.midiData,source.project.midiData);
    assert.deepEqual(actual.project.productionHistory.slice(0,-1),source.project.productionHistory);
    assert.equal(actual.project.productionHistory.at(-1).type,'archive-restore');
    assert.equal(actual.bpm,97);
    assert.deepEqual(actual.reference,source.bytes);
    assert.deepEqual(actual.wav,source.wav);
    await context.close();
    page = await open('source');
    assert.deepEqual(await page.evaluate(async id=>MusicStudio.indexedDbRepository().get(id),source.project.projectId),source.project);
    assert.deepEqual(errors,[]);
    assert.deepEqual(outside,[]);
    const hash = async file => createHash('sha256').update(await readFile(join(root,file))).digest('hex');
    const report = {passed:2,failed:0,acceptedCases:[originalCase,migrationCase],
      sourceHashes:{[evidenceSource]:await hash(evidenceSource)},
      runtimeHashes:{'music-studio.js':await hash('music-studio.js')},
      observed:{unknownDependency:source.blocked,abortedAfterStaging:migrated.staged,
        rollbackError:migrated.failed,referenceBytes:actual.reference.length,wavBytes:actual.wav.length,
        destinationRestart:true,sourceRestart:true,offline:true}};
    if(process.env.NOVA_LEGACY_MIGRATION_REPORT)
      await writeFile(process.env.NOVA_LEGACY_MIGRATION_REPORT,JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report,null,2));
  } finally {
    await context?.close();
    await new Promise(resolve=>server.close(resolve));
    await rm(work,{recursive:true,force:true});
  }
}

main().catch(error=>{console.error(error);process.exitCode=1;});
