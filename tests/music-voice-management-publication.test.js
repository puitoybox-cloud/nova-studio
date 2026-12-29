'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const plain=x=>JSON.parse(JSON.stringify(x));
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}}
class FixtureFormData{
 constructor(form){this.fields=form?.fields||{}}
 get(key){return this.getAll(key)[0]??null}
 getAll(key){const v=this.fields[key];return v===undefined?[]:Array.isArray(v)?v:[v]}
 has(key){return this.getAll(key).length>0}
}
async function fixture(){
 const w={console,Date,Math,JSON,Intl,Blob,FormData:FixtureFormData,ArrayBuffer,DataView,Uint8Array,Float32Array,TextEncoder,TextDecoder,crypto:webcrypto,location:{hash:'#music-studio'}};
 w.window=w;vm.runInNewContext(fs.readFileSync('music-studio.js','utf8'),w);
 const a=w.MusicStudio,p=a.makeProject({projectId:'voice-project',projectName:'Fixture'});
 p.audioAssets=[{id:'recording',name:'Synthetic test reference'}];
 const repo=a.memoryRepository([p]);repo.kind='indexeddb';
 const settings=a.defaultSettings();settings.productionManagement={models:[{id:'model',name:'Voice',engine:'local-fixture',materials:[],consent:null}],revocations:[],billing:{limit:0,price:0,routes:{},history:[]}};
 await repo.putSettings(settings);a.setRepository(repo);a.state.projects=[p];a.state.settings=plain(settings);
 const markers=new Map(),write=repo.putSettings.bind(repo);
 repo.putSettings=async(value,options)=>{await write(value,options);if(options?.managementReceipt)markers.set(options.managementReceipt.id,plain(options.managementReceipt))};
 repo.pendingManagement=async action=>[...markers.values()].filter(x=>x.id.startsWith('pending-management:'+action+':'));
 const ack=deferred(),entered=deferred();let block=true,fail=false;
 repo.acknowledgeManagement=async id=>{if(block){entered.resolve();await ack.promise;block=false}if(fail){fail=false;throw Error('lost acknowledgement')}markers.delete(id)};
 const submit=(action,fields)=>a.submitManagement({preventDefault(){},target:{elements:[],fields}},action,'model');
 const consent=()=>submit('voice-consent',{projectId:'voice-project',reference:'synthetic consent fixture',scope:['train'],confirmed:'on'});
 const material=()=>submit('voice-material',{asset:JSON.stringify(['voice-project','recording'])});
 return{a,repo,markers,entered,ack,consent,material,fail:()=>{fail=true}};
}
test('consent is not published as an actionable UI state while its durable acknowledgement is pending',async()=>{
 const f=await fixture(),task=f.consent();await f.entered.promise;
 try{
  assert.equal(f.a.managedVoicePermission('model','train',await f.repo.getSettings(),'voice-project'),true);
  assert.equal(f.a.managedVoicePermission('model','train',f.a.state.settings,'voice-project'),false);
  assert.equal(f.a.state.settings.productionManagement.models[0].consent,null);
 }finally{f.ack.resolve();await task}
 assert.equal(f.a.managedVoicePermission('model','train',f.a.state.settings,'voice-project'),true);
 await f.material();
 assert.equal((await f.repo.getSettings()).productionManagement.models[0].materials.length,1);
 assert.equal(f.a.state.settings.productionManagement.models[0].materials.length,1);
 assert.equal(f.markers.size,0);
});
test('failed acknowledgement publishes the durable consent once, then identical retry clears only its receipt',async()=>{
 const f=await fixture();f.fail();const task=f.consent();await f.entered.promise;f.ack.resolve();await task;
 const saved=plain(await f.repo.getSettings());assert.equal(f.markers.size,1);
 assert.deepEqual(plain(f.a.state.settings),saved);
 await f.consent();assert.deepEqual(plain(await f.repo.getSettings()),saved);assert.equal(f.markers.size,0);
 assert.equal(f.a.managedVoicePermission('model','train',f.a.state.settings,'other-project'),false);
});

test('an unacknowledged recording reference is recovered without a second registration and cannot authorize analysis',async()=>{
 const f=await fixture();f.fail();const task=f.material();await f.entered.promise;f.ack.resolve();await task;
 const saved=plain(await f.repo.getSettings()),material=saved.productionManagement.models[0].materials[0];
 assert.ok(material.id);assert.equal(f.markers.size,1);
 await f.material();assert.deepEqual(plain(await f.repo.getSettings()),saved);assert.equal(f.markers.size,0);
 assert.equal(f.a.managedVoicePermission('model','train',f.a.state.settings,'voice-project'),false);
 const result=await f.a.analyzeVoiceMaterial('model',material.id);assert.equal(result.ok,false);
 assert.deepEqual(plain(await f.repo.getSettings()),saved);
});
test('a concurrent revocation during consent acknowledgement is never replaced by stale UI permission',async()=>{
 const f=await fixture(),task=f.consent();await f.entered.promise;
 const revoked=plain(await f.repo.getSettings());
 revoked.productionManagement.revocations.push({id:'model',at:'2026-12-29T02:00:00.000Z'});
 await f.repo.putSettings(revoked);f.ack.resolve();await task;
 assert.equal(f.a.managedVoicePermission('model','train',await f.repo.getSettings(),'voice-project'),false);
 assert.equal(f.a.managedVoicePermission('model','train',f.a.state.settings,'voice-project'),false);
 assert.deepEqual(plain(f.a.state.settings),revoked);
 assert.deepEqual(plain(await f.repo.getSettings()),revoked);
});
test('a failed settings recheck cannot expose a new voice permission after acknowledgement',async()=>{
 const f=await fixture(),task=f.consent();await f.entered.promise;
 const read=f.repo.getSettings.bind(f.repo);
 f.repo.getSettings=async()=>{throw Error('temporary read failure after commit')};
 f.ack.resolve();await task;
 assert.equal(f.a.managedVoicePermission('model','train',f.a.state.settings,'voice-project'),false);
 assert.equal(f.a.managedVoicePermission('model','train',await read(),'voice-project'),true);
 f.repo.getSettings=read;await f.a.loadSettings();
 assert.equal(f.a.managedVoicePermission('model','train',f.a.state.settings,'voice-project'),true);
});
