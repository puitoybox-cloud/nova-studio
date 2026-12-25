'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../music-studio.js');
const compare = globalThis.MusicStudio.logicMidiDifference;
function make(ppq, notes=[{}]) {
  return {ppq, tracks:[{id:'a',channel:3,notes:notes.map(n=>({
    pitch:53,startTick:ppq/3,durationTicks:ppq/2,velocity:85,...n
  }))}]};
}

test('exact fractional quarter notes compare across PPQ while legacy report keeps raw ticks',()=>{
  const d=compare(make(96),make(960));
  assert.equal(d.added,1);
  assert.equal(d.removed,1);
  assert.equal(d.timingComparable,false);
  assert.equal(d.normalized.added,0);
  assert.equal(d.normalized.removed,0);
  assert.equal(d.normalized.timingVelocityEqual,true);
});
test('one tick difference is not rounded away',()=>{
  const n=compare(make(96),make(960,[{durationTicks:481}])).normalized;
  assert.equal(n.added,1);
  assert.equal(n.timingVelocityEqual,false);
});
test('channel and pitch changes do not count as timing or velocity changes',()=>{
  const n=compare(make(96),make(96,[{channel:1,pitch:65}])).normalized;
  assert.equal(n.added,1);
  assert.equal(n.removed,1);
  assert.equal(n.timingVelocityEqual,true);
});
test('note channel overrides track channel and release velocity is compared',()=>{
  for(const change of [{channel:6},{releaseVelocity:3}]) {
    const n=compare(make(96),make(96,[change])).normalized;
    assert.equal(n.added,1);
    assert.equal(n.timingVelocityEqual,!!change.channel);
  }
});
test('duplicate notes retain multiplicity and original object is unchanged',()=>{
  const a=make(96,[{},{}]), original=JSON.stringify(a);
  const n=compare(a,make(960)).normalized;
  assert.equal(n.removed,1);
  assert.equal(n.added,0);
  assert.equal(n.timingVelocityEqual,false);
  assert.equal(JSON.stringify(a),original);
});
test('invalid PPQ or fractional ticks cannot produce a guessed result',()=>{
  assert.equal(compare(make(96),make(0)).normalized,null);
  assert.equal(compare(make(96),make(96,[{startTick:0.5}])).normalized,null);
});
