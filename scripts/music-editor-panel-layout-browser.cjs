const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve, sep } = require('node:path');
const { chromium } = require('playwright');

const base = 'http://music-studio.test';
const root = resolve(__dirname, '..');
const route = base + '/music-studio.html#music-studio/midi-editor/panel-layout';

async function open(profile, viewport, touch) {
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROME_EXECUTABLE,
    viewport,
    hasTouch: touch,
    isMobile: touch,
  });
  try {
    await context.route('**/*', async request => {
      const { origin, pathname } = new URL(request.request().url());
      const file = resolve(root, '.' + pathname);
      if (origin !== base || !file.startsWith(root + sep)) return request.abort();
      try { await request.fulfill({ path: file }); }
      catch (_) { await request.fulfill({ status: 404, body: 'Not found' }); }
    });
    const [page] = context.pages();
    await page.goto(base + '/music-studio.html');
    await page.waitForFunction(() => MusicStudio.state.loaded);
    return { context, page };
  } catch (error) {
    await context.close();
    throw error;
  }
}

async function seed(page) {
  await page.evaluate(async () => {
    const project = MusicStudio.makeProject({
      projectId: 'panel-layout',
      projectName: 'Panel layout',
      midiData: { ppq: 480, tempo: 120, tracks: [{ id: 'melody', part: 'melody',
        notes: [{ id: 'original', pitch: 60, startTick: 0, durationTicks: 480, velocity: 90 }] }] },
    });
    await MusicStudio.indexedDbRepository().put(project);
  });
}

async function dimensions(page) {
  return page.evaluate(() => {
    const piano = document.querySelector('.music-piano-viewport').getBoundingClientRect();
    return { height: Math.round(piano.height), width: Math.round(piano.width), bottom: piano.bottom,
      windowHeight: innerHeight, pageHeight: document.documentElement.scrollHeight,
      pageTop: scrollY };
  });
}

async function check(viewport, touch = false) {
  const profile = await mkdtemp(join(tmpdir(), 'nova-panels-'));
  let context;
  try {
    let session = await open(profile, viewport, touch);
    context = session.context;
    let page = session.page;
    await seed(page);
    await page.reload();
    await page.waitForFunction(() => MusicStudio.state.loaded);
    await page.goto(route);
    const aiButton = page.getByRole('button', { name: 'AI（AI作曲）', exact: true });
    const closeMode = page.getByRole('button', { name: '制作画面を閉じてMIDIへ戻る' });
    const tools = page.locator('[data-editor-panel="tools"]');
    const toggle = panel => panel.locator(':scope > summary').click();
    const full = await dimensions(page);
    assert.ok(full.height >= 100, JSON.stringify({ viewport, full }));
    assert.equal(await page.locator('.music-ai-panel').count(), 0);
    await aiButton.click();
    const aiScroll = page.locator('[data-music-mode-panel]');
    const instruction = page.locator('#musicAIInstruction');
    await instruction.fill('選択した旋律を編集する');
    await closeMode.click();
    assert.equal(await instruction.inputValue(), '選択した旋律を編集する');
    await instruction.fill('');
    // A wide workspace can fit the complete AI panel. Use a shorter
    // window to exercise independent scrolling even when it fits at rest.
    const compactViewport = { ...viewport, height: Math.min(viewport.height, 580) };
    await page.setViewportSize(compactViewport);
    if (!await tools.evaluate(panel => panel.open)) await toggle(tools);
    const row = tools.locator('.music-editor-bottom');
    const frame = row.locator('.music-section-frame').first();
    const handle = frame.locator('[data-resize=width]');
    const width = (await frame.boundingBox()).width;
    await handle.press('ArrowRight');
    assert.equal((await frame.boundingBox()).width,width+8);
    const scroll = frame.locator('.music-section-scroll');
    for (const panel of [aiScroll,scroll]) {
      const box = await panel.boundingBox();
      await panel.evaluate(node => { node.scrollTop = 0; });
      assert.ok(box.y >= 0 && box.y + box.height <= compactViewport.height + 1, JSON.stringify({ compactViewport, box }));
      await page.mouse.move(box.x + box.width / 2, box.y + box.height - 10);
      await page.mouse.wheel(0, 600);
      await page.waitForFunction(selector => document.querySelector(selector).scrollTop > 0,
        panel === aiScroll ? '[data-music-mode-panel]' : '.music-editor-bottom .music-section-scroll', { timeout: 3500 });
      assert.equal(await page.evaluate(() => scrollY), 0);
    }
    await page.setViewportSize(viewport);
    await closeMode.click();
    await toggle(tools);
    const closed = await dimensions(page);
    assert.ok(closed.height > full.height, JSON.stringify({ full, closed }));
    assert.ok(closed.bottom <= closed.windowHeight);
    assert.equal(closed.pageHeight, closed.windowHeight);
    if (!touch) {
      await aiButton.click();
      await page.getByRole('button', { name: 'A/B/C候補', exact: true }).click();
      await page.selectOption('#aiCandidateKind', 'melody');
      await page.getByRole('button', { name: 'A/B/Cを生成', exact: true }).click();
      const cards = page.locator('.music-ai-candidates article');
      await cards.first().waitFor();
      const candidates = await cards.allTextContents();
      assert.equal(candidates.length, 3);
      await closeMode.click();
      await aiButton.click();
      assert.deepEqual(await cards.allTextContents(), candidates);
      await closeMode.click();
      const point = await page.evaluate(() => {
        const roll = document.querySelector('.music-piano-roll');
        const viewport = document.querySelector('.music-piano-viewport');
        const rowHeight = roll.clientHeight / 128;
        const { left, width } = roll.getBoundingClientRect();
        viewport.scrollTop = 64 * rowHeight;
        const tick = 960;
        return { x: left + width * tick / Number(roll.dataset.totalTicks),
          y: roll.getBoundingClientRect().top + 70.5 * rowHeight,
          pitch: 57, tick, scrollTop: viewport.scrollTop };
      });
      await page.mouse.dblclick(point.x, point.y);
      const notes = () => page.evaluate(() => MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes);
      assert.ok((await notes()).some(note => note.pitch === point.pitch && note.startTick === point.tick));
      await page.waitForFunction(top => document.querySelector('.music-piano-viewport').scrollTop === top, point.scrollTop);
      await page.getByRole('button', { name: '戻る（元に戻す）' }).click();
      assert.equal((await notes()).length, 1);
      await page.getByRole('button', { name: '進む（やり直す）' }).click();
      assert.ok((await notes()).some(note => note.pitch === point.pitch && note.startTick === point.tick));
      const rowHeight = await page.locator('.music-piano-roll').evaluate(node => node.clientHeight / 128);
      const inserted = page.locator('.music-midi-note[data-pitch="57"]');
      const initial = (await notes()).find(note => note.pitch === 57);
      const noteBox = await inserted.boundingBox();
      await page.mouse.move(noteBox.x + 3, noteBox.y + noteBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(noteBox.x + 3, noteBox.y + noteBox.height / 2 - rowHeight, { steps: 5 });
      await page.mouse.up();
      await page.waitForFunction(id => MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes
        .some(note => note.id === id && note.pitch === 58), initial.id);
      await page.waitForFunction(() => !MusicStudio.state.midiEditorSaveInFlight && !MusicStudio.state.midiEditorSaveTimer);
      const handle = page.locator('.music-midi-note[data-pitch="58"] .music-note-resize');
      await handle.waitFor({ state: 'visible' });
      const resize = await handle.boundingBox();
      await page.mouse.move(resize.x + resize.width / 2, resize.y + resize.height / 2);
      await page.mouse.down();
      await page.mouse.move(resize.x + resize.width / 2 + 35, resize.y + resize.height / 2, { steps: 5 });
      await page.mouse.up();
      await page.waitForFunction(initial => MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes
        .some(note => note.id === initial.id && note.durationTicks > initial.durationTicks), initial);
    }
    await page.evaluate(async () => {
      MusicStudio.editorAddNote();
      const saved = await MusicStudio.saveMidiEditor({ silent: true });
      if (!saved.ok) throw new Error('MIDI edit did not save');
    });
    await page.waitForFunction(() =>
      localStorage.getItem('nova.musicStudio.editorPanels.v1.tools') === 'closed');
    await context.close();
    session = await open(profile, viewport, touch);
    context = session.context;
    page = session.page;
    await page.goto(route);
    await page.locator('.music-piano-viewport').waitFor();
    assert.deepEqual(await page.locator('[data-editor-panel]').evaluateAll(panels =>
      Object.fromEntries(panels.map(panel => [panel.dataset.editorPanel, panel.open]))),
    { tools: false, workspace: false, 'screen-guide': false });
    const pitches = await page.evaluate(() => MusicStudioEditor.currentTrack(MusicStudio.state.midiEditor).notes.map(note => note.pitch));
    assert.equal(pitches.length, touch ? 2 : 3);
    if (!touch) assert.ok(pitches.includes(58));
    assert.ok(pitches.includes(60));
    await page.goto(base + '/music-studio.html#music-studio/ai-editor/panel-layout');
    const songPanel = page.locator('.music-ai-panel');
    await songPanel.getByRole('button', { name: 'New Song（新しい曲）', exact: true }).click();
    await songPanel.locator('#aiSongBrief').fill('切ない旋律。140 BPM、Cメジャー');
    await songPanel.getByRole('button', { name: 'Preview（確認）', exact: true }).click();
    assert.ok((await songPanel.locator('.music-ai-preview').first().textContent()).includes('140 BPM / 4/4 / C /'));
    await songPanel.getByRole('button', { name: 'Confirmして新規作成', exact: true }).click();
    const approval = songPanel.getByRole('group', { name: '実行前の承認' });
    await approval.getByRole('button', { name: '取消', exact: true }).click();
    assert.equal(await approval.count(), 0);
    assert.equal(await page.evaluate(() => scrollY), 0);
    assert.equal(await page.evaluate(async () => (await MusicStudio.indexedDbRepository().list()).length), 1);
    return { viewport, touch, full, closed, reopened: true, approvalCancelled: true };
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
}

async function checkZoom() {
  const profile = await mkdtemp(join(tmpdir(), 'nova-piano-zoom-'));
  const viewport = { width: 1440, height: 900 };
  let session;
  try {
    session = await open(profile, viewport, false);
    let page = session.page;
    await page.evaluate(async () => {
      const project = MusicStudio.makeProject({
        projectId: 'panel-layout', projectName: 'Piano zoom',
        midiData: { ppq: 480, tempo: 120, editor: { measureCount: 24, view: { zoom: 3, pitchScrollLeft: 2112 } }, tracks: [
          { id: 'melody', part: 'melody', notes: [{id:'late',pitch:60,startTick:42240,durationTicks:480,velocity:80}] },
        ] },
      });
      await MusicStudio.indexedDbRepository().put(project);
    });
    await page.reload();
    await page.waitForFunction(() => MusicStudio.state.loaded);
    await page.goto(route);
    const scroller = () => page.locator('.music-piano-scroll');
    const position = async (minimumWidth = 0) => {
      const settled = await page.waitForFunction(minimum => {
        const element = document.querySelector('.music-piano-scroll');
        if (!element || element.scrollWidth <= minimum || !element.dataset.scrollReady) return false;
        return {
          fraction: element.scrollLeft / element.scrollWidth,
          offset: element.scrollLeft,
          width: element.scrollWidth,
          zoom: MusicStudio.state.midiEditor.view.zoom,
          barWidth: document.querySelector('.music-measure').getBoundingClientRect().width,
          noteWidth: document.querySelector('[data-note-id="late"]').getBoundingClientRect().width,
          ruler: document.querySelector('.music-piano-header-scroll').scrollLeft,
          scrollbar: document.querySelector('.music-piano-scrollbar').scrollLeft,
        };
      }, minimumWidth);
      return settled.jsonValue();
    };
    const migrated = await position();
    assert.ok(Math.abs(migrated.fraction - .5) < .001, JSON.stringify(migrated));
    await scroller().evaluate(element => {
      element.scrollLeft = Math.floor(element.scrollWidth / 2);
      element.dispatchEvent(new Event('scroll'));
    });
    const before = await position();
    assert.ok(before.fraction > .4, JSON.stringify(before));
    await page.evaluate(() => MusicStudio.editorZoom(1));
    const after = await position(before.width);
    assert.equal(before.zoom, 3);
    assert.equal(after.zoom, 4);
    for (const field of ['width','barWidth','noteWidth']) {
      assert.ok(Math.abs(after[field] / before[field] - 4 / 3) < .01, JSON.stringify({ field, before, after }));
    }
    assert.ok(Math.abs(after.fraction - before.fraction) < .001, JSON.stringify({before,after}));
    assert.equal(after.ruler, after.offset);
    // The horizontal scrollbar may differ by a CSS pixel due to rounding.
    assert.ok(Math.abs(after.scrollbar - after.offset) <= 1);
    await page.waitForFunction(async expected => {
      const project = await MusicStudio.indexedDbRepository().get('panel-layout');
      const view = project?.midiData?.editor?.view;
      return view?.zoom === expected.zoom && view.pitchScrollLeft === expected.offset && view.pitchScrollWidth === expected.width;
    }, after);
    await session.context.close();
    session = await open(profile, viewport, false);
    page = session.page;
    await page.goto(route);
    assert.deepEqual(await position(before.width), after);
    return {zoom:after.zoom,offset:after.offset,reopened:true};
  } finally {
    await session?.context.close();
    await rm(profile, { recursive: true, force: true });
  }
}

(async () => {
  const results = [];
  for (const [viewport, touch] of [
    [{ width: 1440, height: 900 }, false],
    [{ width: 1024, height: 768 }, true],
    [{ width: 390, height: 844 }, true],
  ]) results.push(await check(viewport, touch));
  results.push(await checkZoom());
  console.log(JSON.stringify(results, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
