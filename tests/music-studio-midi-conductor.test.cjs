'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../music-studio-midi-parser.js');
const parser = globalThis.MusicStudioMidiParser;
const chunk = (id, data) => {
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  return Buffer.concat([Buffer.from(id), size, Buffer.from(data)]);
};
const eot = [0xff, 0x2f, 0];
const tempo = [0xff, 0x51, 3, 7, 161, 32]; // 120 BPM
const part = (channel, name) => chunk('MTrk', [
  0, 0xff, 3, name.length, ...Buffer.from(name),
  0, 0x90 + channel - 1, 42, 76, 40, 0x80 + channel - 1, 42, 9, 8, ...eot
]);
function song({end=96, drum=10, music=true, extra=[], ppq=24}={}) {
  const tracks = [chunk('MTrk', [0, ...tempo, 0, 0xff, 0x58, 4, 4, 2, 24, 8, end, ...eot])];
  if (music) tracks.push(part(1,'Keys'),part(drum,'Drums'));
  tracks.push(...extra);
  const header = chunk('MThd',[0,1,0,tracks.length,0,ppq]);
  return parser.parseMidiFile(Buffer.concat([header,...tracks]));
}
const codes = p => p.validation.warnings.map(w=>w.code);

test('long conductor reports both lengths and preserves file EOT, note data and project shape', () => {
  const p=song(), summary=parser.summarizeMidiFile(p);
  assert.deepEqual(codes(p),['extended-meta-track']);
  assert.equal(summary.performanceEndTick,48);
  assert.equal(summary.performanceDurationSeconds,1);
  assert.equal(summary.totalTick,96);
  assert.equal(summary.estimatedDurationSeconds,2);
  const project=parser.convertParsedMidiToProjectData(p);
  assert.equal(project.totalTick,96);
  assert.equal(project.tracks[0].notes[0].endTick,40);
  assert.equal(project.tracks[0].notes[0].releaseVelocity,9);
  assert.ok(!('performanceEndTick' in project));
  assert.match(project.warnings[0],/48 tick.*96 tick/);
});
test('equal EOT and shorter conductor do not warn',()=>{
  for (const end of [0,48]) assert.deepEqual(codes(song({end})),[]);
});
test('tempo-only file has no performance duration or false warning',()=>{
  const p=song({music:false});
  assert.deepEqual(codes(p),[]);
  assert.equal(p.normalized.performanceDurationSeconds,0);
});
test('late controller track is not a metadata-only extension',()=>{
  assert.deepEqual(codes(song({extra:[chunk('MTrk',[72,0xb0,7,64,0,...eot])]})),[]);
});
test('PPQ controls seconds independently of EOT',()=>{
  assert.equal(song({ppq:48}).normalized.performanceDurationSeconds,0.5);
});
test('shared drums channel is flagged without remapping or transposing',()=>{
  const p=song({drum:1});
  assert.deepEqual(codes(p),['extended-meta-track','shared-drum-channel']);
  const project=parser.convertParsedMidiToProjectData(p);
  assert.deepEqual(project.tracks.map(t=>[t.channel,t.notes[0].channel,t.notes[0].pitch]),[[1,1,42],[1,1,42]]);
});
