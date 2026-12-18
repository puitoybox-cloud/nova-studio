const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium } = require('playwright');

const origin = new URL(process.env.NOVA_HARMONY_ORIGIN || 'http://127.0.0.1:8790');
assert.equal(origin.hostname, '127.0.0.1');

async function run() {
  const profile = await mkdtemp(join(tmpdir(), 'nova-auto-mix-'));
  let context;
  async function open() {
    context = await chromium.launchPersistentContext(profile, {
      executablePath: process.env.CHROME_EXECUTABLE,
      viewport: { width: 1440, height: 900 },
    });
    await context.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith(origin.origin + '/') || url.startsWith('blob:')) return route.continue();
      return route.abort();
    });
    const [page] = context.pages();
    await page.goto(new URL('/music-studio.html', origin).href);
    await page.waitForFunction(() => MusicStudio.state.loaded);
    return page;
  }
  try {
    let page = await open();
    const fixture = await page.evaluate(async () => {
      const a = MusicStudio, repo = a.indexedDbRepository(), id = 'automatic-mix';
      const compareAndPut = repo.compareAndPut;
      repo.compareAndPut = async function (project, ...args) {
        const result = await compareAndPut.call(this, project, ...args);
        if (window.dropAutoMixNotification && project.finalExportHistory?.at(-1)?.plan.autoMix) {
          window.committedMix = project.finalExportHistory.at(-1).id;
          await new Promise(() => {});
        }
        return result;
      };
      a.setRepository(repo);
      const notes = (prefix, pitches, durationTicks=360) => pitches.map((pitch, index) =>
        ({ id: prefix + index, pitch, startTick: index * 480, durationTicks, velocity: 82 }));
      let project = a.makeProject({ projectId: id, projectName: '朝の光', bpm: 100, key: 'C', midiData: {
        ppq: 480, tempo: 100, editor: { measureCount: 4 }, tracks: [
          { id: 'melody', part: 'melody', notes: notes('m', [60,62,64,67,65,64,62,60,64,65,67,69,67,65,64,60]) },
          { id: 'piano', name: 'Piano', roleAssignment: 'piano',
            notes: [[48,52,55], [53,57,60], [48,52,55], [55,59,62]].flatMap((chord, bar) =>
              chord.map((pitch, i) => ({id:'p'+bar+i, pitch, startTick:bar*1920, durationTicks:1800, velocity:65}))) },
          { id: 'bass', part: 'bass', notes: notes('b', [36,36,36,36,41,41,41,41,36,36,36,36,43,43,43,36]) },
          { id: 'drums', part: 'drums', notes: notes('d', [36,42,38,42,36,42,38,42,36,42,38,42,36,42,38,42], 120) },
        ],
      } });
      project = a.adoptLyricsAssignment(project, a.lyricsAssignmentPreview(project, {
        trackId: 'melody', fromNote: 1, toNote: 16, text: '朝の光が空を照らしてゆく',
        reading: 'ア サ ノ ヒ カ リ ガ ソ ラ ヲ テ ラ シ テ ユ ク',
      }));
      await repo.put(project);
      a.state.projects = [project];
      const lead = await a.generateLocalScoreVocal(id, project.syllableAssignments[0].id);
      if (!lead.ok) throw Error(lead.error);
      if (!a.openWorkAction('mix', id)) throw Error('Mix route did not open');
      return { id, lead: lead.assetId };
    });
    // Compare two routing recipes with identical source bytes in a single project.
    const fixed = await page.evaluate(async ({id, lead}) => {
      const a = MusicStudio;
      const harmony = await a.vocalLayerSave(id, lead, 'harmony', 4);
      if (!harmony.ok) throw Error(harmony.error);
      return harmony.assetId;
    }, fixture);
    const legacy = await page.evaluate(async ({id, lead, fixed}) => {
      const a = MusicStudio;
      const adaptive = await a.finalAutoMix(id);
      if (!adaptive.ok) throw Error(adaptive.error);
      const routes = adaptive.candidate.plan.routes.map((route, i) => ({
        ...route, gainDb: [-11,-11,-11,-14,-5,-12][i],
        balance: [0,-.12,0,0,0,.15][i],
      }));
      const original = await a.finalPreview(id, {...adaptive.candidate.plan, routes, autoMix:false, masterCompressor:undefined});
      if (!original.ok) throw Error(original.error);
      for (const [prefix, candidate] of [['Fixed', original.candidate], ['Adaptive', adaptive.candidate]]) {
        for (const file of candidate.files.filter(file => ['Mix.wav', 'Master.wav'].includes(file.name))) {
          const link = document.createElement('a');
          link.id = prefix + '-' + file.name;
          link.download = link.id;
          link.href = URL.createObjectURL(file.blob);
          document.body.append(link);
        }
      }
      return {before:original.candidate.manifest.before, after:original.candidate.manifest.after,
        adaptive:adaptive.candidate.manifest.before, master:adaptive.candidate.manifest.after};
    }, {...fixture, fixed});
    assert.equal(legacy.adaptive.clippingSamples, 0);
    assert.ok(legacy.adaptive.truePeakDb <= -2.99);
    assert.ok(legacy.adaptive.lufs > legacy.before.lufs + 3);
    const comparison = ['Fixed-Mix.wav', 'Adaptive-Mix.wav', 'Fixed-Master.wav', 'Adaptive-Master.wav'];
    if (process.env.NOVA_AUTO_MIX_OUTPUT) for (const name of comparison) {
      const download = page.waitForEvent('download');
      await page.locator('[id="' + name + '"]').evaluate(node => node.click());
      await (await download).saveAs(join(process.env.NOVA_AUTO_MIX_OUTPUT, name));
    }
    await page.evaluate(() => MusicStudio.finalInvalidate());
    const chord = await page.evaluate(async ({id, lead}) => {
      const a = MusicStudio, repo = a.indexedDbRepository();
      const result = await a.vocalLayerSave(id, lead, 'harmony', null);
      if (!result.ok) throw Error(result.error);
      const project = await repo.get(id);
      const layer = project.longWavAssets.find(asset => asset.id === result.assetId);
      const regions = layer.vocalTake.layerSource.harmonyRegions;
      const melody = project.midiData.tracks.find(track => track.id === 'melody');
      const chords = [[0,4,7], [0,5,9], [0,4,7], [2,7,11]];
      for (const note of melody.notes) {
        const at = Math.round(note.startTick / 480 * .6 * layer.sampleRate);
        const region = regions.find(r => r.first <= at && at < r.end);
        if (!region || !chords[Math.floor(note.startTick / 1920)].includes((note.pitch + region.semitones) % 12)) {
          throw Error('harmony misses the accompaniment chord at tick ' + note.startTick);
        }
      }
      const retry = await a.vocalLayerSave(id, lead, 'harmony', null);
      if (!retry.alreadySaved || retry.assetId !== layer.id) throw Error('harmony retry duplicated the take');
      return {assetId:layer.id, regions};
    }, fixture);
    assert.ok(new Set(chord.regions.map(region => region.semitones)).size > 1);
    fixture.harmony = chord.assetId;
    await page.getByText('ミキサー・自動ミックス・書き出し', { exact: true }).click();
    await page.getByRole('button', { name: '自動ミックス試聴（MIDI・主歌声・ハモリ）' }).click();
    await page.waitForFunction(() => MusicStudio.finalExport.candidate !== null, null, { timeout: 120000 });
    const observed = await page.evaluate(async ({ id, lead, harmony }) => {
      const a = MusicStudio, repo = a.indexedDbRepository(), c = a.finalExport.candidate;
      const { manifest, plan, files } = c;
      if (plan.routes.length !== 6 || plan.routes.filter(route => route.role === 'vocal').length !== 2 ||
        !plan.routes.some(route => route.key === 'wav:' + lead) || !plan.routes.some(route => route.key === 'wav:' + harmony)) throw Error('wrong auto mix sources');
      const stored = await repo.get(id);
      const stems = stored.longWavAssets.filter(asset => asset.midiRender?.sourceFingerprint);
      if (stems.length !== 4 || stems.some(asset => asset.frames === 0)) throw Error('missing audio stems');
      for (const stem of manifest.handoff.stems) {
        const file = files.find(file => file.name === stem.file);
        if (!file) throw Error('missing output stem: ' + stem.file);
        const data = new DataView(await file.blob.arrayBuffer());
        let peak = 0;
        for (let offset = 44; offset + 1 < data.byteLength; offset += 2) {
          peak = Math.max(peak, Math.abs(data.getInt16(offset, true)));
        }
        if (peak < 32) throw Error('silent output stem: ' + stem.file);
      }
      const hash = async blob => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))]
        .map(byte => byte.toString(16).padStart(2, '0')).join('');
      const hashes = {};
      for (const file of files.filter(file => ['Mix.wav', 'Master.wav'].includes(file.name))) {
        hashes[file.name] = await hash(file.blob);
        const link = document.createElement('a');
        link.id = file.name;
        link.download = file.name;
        link.href = URL.createObjectURL(file.blob);
        document.body.append(link);
      }
      if (c.waveforms['Mix.wav'].length !== 96 || c.waveforms['Master.wav'].length !== 96) throw Error('missing stereo waveform');
      const playback = await a.finalListen(id, 'Master.wav');
      if (!playback.ok) throw Error(playback.error);
      a.finalStop();
      return { hashes, before: manifest.before, after: manifest.after, sources: manifest.handoff.stems,
        leadDuration: stored.longWavAssets.find(asset => asset.id === lead).frames /
          stored.longWavAssets.find(asset => asset.id === lead).sampleRate,
        stemIds: stems.map(asset => asset.id) };
    }, fixture);
    assert.ok(observed.after.truePeakDb <= -0.99);
    assert.ok(observed.leadDuration > 8, JSON.stringify(observed));
    if (process.env.NOVA_AUTO_MIX_OUTPUT) for (const name of ['Mix.wav', 'Master.wav']) {
      const download = page.waitForEvent('download');
      await page.locator('[id="' + name + '"]').evaluate(node => node.click());
      await (await download).saveAs(join(process.env.NOVA_AUTO_MIX_OUTPUT, name));
    }
    await page.evaluate(async id => {
      const a = MusicStudio, repo = a.indexedDbRepository();
      const previous = await repo.get(id);
      const put = IDBObjectStore.prototype.put;
      try {
        IDBObjectStore.prototype.put = function (value) {
          const request = put.apply(this, arguments);
          if (this.name === 'projects' && value?.projectId === id &&
            value.finalExportHistory?.at(-1)?.plan.autoMix) {
            request.addEventListener('success', () => this.transaction.abort(), {once:true});
          }
          return request;
        };
        const failed = await a.finalSave(id);
        if (failed.ok || JSON.stringify(await repo.get(id)) !== JSON.stringify(previous)) {
          throw Error('interrupted Mix save changed the stored project');
        }
      } finally {
        IDBObjectStore.prototype.put = put;
      }
      window.dropAutoMixNotification = true;
      void a.finalSave(id);
    }, fixture.id);
    await page.waitForFunction(() => typeof window.committedMix === 'string');
    const saved = await page.evaluate(() => window.committedMix);
    await context.close();
    page = await open();
    const verified = await page.evaluate(async ({ fixture, saved, observed }) => {
      const a = MusicStudio, repo = a.indexedDbRepository();
      if (!a.openWorkAction('mix', fixture.id)) throw Error('reopen failed');
      const hash = async blob => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))]
        .map(byte => byte.toString(16).padStart(2, '0')).join('');
      async function compare(result) {
        if (!result.ok) throw Error(result.error);
        for (const file of result.candidate.files.filter(file => Object.hasOwn(observed.hashes, file.name))) {
          if (await hash(file.blob) !== observed.hashes[file.name]) throw Error('different WAV ' + file.name);
        }
      }
      const day = await a.productionDaySave(fixture.id, '2026-12-05', 'Mix listening notes');
      if (!day.ok) throw Error(day.error);
      await compare(await a.finalReplay(fixture.id, saved));
      await compare(await a.finalAutoMix(fixture.id));
      const current = await repo.get(fixture.id);
      const retry = await a.finalSave(fixture.id);
      if (!retry.alreadySaved || retry.project.finalExportHistory.at(-1).id !== saved ||
        JSON.stringify(await repo.get(fixture.id)) !== JSON.stringify(current)) throw Error('retry changed Mix history');
      // Exercise the Save as route with two real file handles, preserving the first output.
      const directory = await navigator.storage.getDirectory();
      const targets = await Promise.all(['first', 'second'].map(async name =>
        (await directory.getDirectoryHandle(name, {create:true})).getFileHandle('Master.wav', {create:true})));
      let firstDeliveryHash;
      for (const [index, handle] of targets.entries()) {
        window.showSaveFilePicker = async () => handle;
        const delivery = await a.finalDownload(fixture.id, 'Master.wav', true);
        if (!delivery.ok || !delivery.historySaved || delivery.completion !== 'file-written-verified') {
          throw Error('selected destination did not commit its file and delivery receipt');
        }
        const persistedHash = await hash(await handle.getFile());
        if (persistedHash !== observed.hashes['Master.wav']) throw Error('delivery bytes differ');
        if (index === 0) firstDeliveryHash = persistedHash;
      }
      if (await targets[0].isSameEntry(targets[1]) || await hash(await targets[0].getFile()) !== firstDeliveryHash) {
        throw Error('destination switch changed the first output');
      }
      const deliveries = (await repo.get(fixture.id)).finalExportDeliveries;
      if (deliveries.length !== 2 || deliveries[0].id === deliveries[1].id) {
        throw Error('two distinct exports require two delivery receipts');
      }
      await compare(await a.finalAutoMix(fixture.id));
      if (!(await a.finalSave(fixture.id)).alreadySaved) throw Error('export duplicated Mix preparation');
      const stems = current.longWavAssets.filter(asset => asset.midiRender?.sourceFingerprint).map(asset => asset.id);
      if (JSON.stringify(stems) !== JSON.stringify(observed.stemIds)) throw Error('retry added duplicate MIDI stems');
      const backup = await a.createLongWavArchive();
      const restored = await a.restoreLongWavArchive(backup, { settings: false });
      if (!restored.ok) throw Error(restored.error);
      const copy = restored.projects.find(project => project.projectId !== fixture.id && project.finalExportHistory?.length);
      if (!copy) throw Error('no independent restored project');
      await compare(await a.finalReplay(copy.projectId, copy.finalExportHistory.at(-1).id));
      if (JSON.stringify(copy.finalExportDeliveries) !== JSON.stringify(deliveries)) {
        throw Error('Archive changed the delivery receipts');
      }
      return { restart:true, archive:true, reusedStems:stems.length, mixRollback:true,
        lostNotificationRetryAfterDailySave:true, verifiedDestinationCount:targets.length };
    }, { fixture, saved, observed });
    console.log(JSON.stringify({ ...observed, ...verified, legacy, harmonyRegions:chord.regions }));
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
