'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync('music-studio-ai-assistant-panel.js','utf8');
test('AI refresh preserves only unsubmitted instruction, arrangement and new-song fields, not adoption state',()=>{
 assert.match(source,/target\.querySelectorAll\?\.\('textarea\[id\],input\[id\],select\[id\]'\)/);
 assert.match(source,/node\.id==='musicAIInstruction'\|\|node\.id==='aiJapaneseArrangement'\|\|node\.id\.startsWith\('aiSong'\)/);
 assert.match(source,/target\.outerHTML=render\(p,s\)/);
 assert.match(source,/if\(node&&typeof draft\.value==='string'\)node\.value=draft\.value/);
 assert.doesNotMatch(source,/data-editor-panel="assistant"/);
 assert.doesNotMatch(source,/localStorage\.setItem|fetch\(/);
});
