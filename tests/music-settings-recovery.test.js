'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {webcrypto}=require('node:crypto');

function setup(){
 const w={crypto:webcrypto,Blob,console:{warn(){},error(){}},location:{hash:'#music-studio'}};
 w.window=w;
 vm.runInNewContext(fs.readFileSync('music-studio.js','utf8'),w);
 const a=w.MusicStudio,repo=a.memoryRepository();
 a.setRepository(repo);
 a.state.settings=a.defaultSettings();
 return {a,repo};
}
const copy=value=>JSON.parse(JSON.stringify(value));

test('an unreadable settings record is never treated as a new installation',async()=>{
 const {a,repo}=setup(),prior=a.defaultSettings();
 prior.projectDefaults.bpm=170;
 prior.productionManagement={models:[],revocations:[{id:'voice',at:new Date().toISOString()}],billing:{history:[],limit:0,price:0,routes:{}}};
 await repo.putSettings(prior);
 const get=repo.getSettings.bind(repo);
 repo.getSettings=async()=>{throw Error('temporary read failure')};
 await a.loadSettings();
 assert.deepEqual(copy(await get()),copy(prior));
});

test('a late settings read cannot publish another storage destination into the UI',async()=>{
 const {a,repo}=setup(),other=a.memoryRepository(),old=a.defaultSettings();
 old.projectDefaults.bpm=64;
 repo.getSettings=async()=>{a.setRepository(other);return old};
 const before=copy(a.state.settings);
 await a.loadSettings();
 assert.deepEqual(copy(a.state.settings),before);
 assert.ok(!await other.getSettings());
});

for(const via of ['settings','backup']){
 test(via+' write with settings only reconciles a lost reply, but never claims an aborted transaction',async()=>{
  const {a,repo}=setup(),before=a.defaultSettings();
  await repo.putSettings(before);
  const value=a.backupObject();value.settings.projectDefaults.bpm=170;
  const key=via==='settings'?'putSettings':'restoreMetadata',write=repo[key].bind(repo);
  const save=()=>via==='settings'?a.importSettingsText(JSON.stringify(value.settings)):a.restoreBackup(value,{projects:false});
  repo[key]=async()=>{throw Error('aborted')};
  assert.equal((await save()).ok,false);
  assert.deepEqual(copy(await repo.getSettings()),copy(before));
  repo[key]=async(...args)=>{await write(...args);throw Error('lost reply')};
  const result=await save();
  assert.equal(result.ok,true,result.message);
  assert.equal(a.state.settings.projectDefaults.bpm,170);
  assert.deepEqual(copy(a.state.settings),copy(await repo.getSettings()));
  assert.equal((await repo.list()).length,0);
 });
}
