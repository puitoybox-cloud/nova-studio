/* Music Studio local-first AI workflow foundation. No network or provider credentials. */
(function(root){
  'use strict';
  const VERSION=1,WORKSPACE_FORMAT='music-studio-ai-workspace',ALLOWED_KINDS=new Set(['edit','new-song','melody','chord','section','arrangement','continuation','lyrics-structure']);
  const clone=value=>JSON.parse(JSON.stringify(value));
  const plain=value=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
  const text=(value,max=4000)=>String(value??'').trim().slice(0,max);
  const integer=(value,min,max,fallback)=>Number.isSafeInteger(Number(value))&&Number(value)>=min&&Number(value)<=max?Number(value):fallback;
  function stable(value){if(Array.isArray(value))return value.map(stable);if(plain(value))return Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])]));return value}
  function signature(value){let hash=2166136261;for(const char of JSON.stringify(stable(value))){hash^=char.charCodeAt(0);hash=Math.imul(hash,16777619)}return`fnv1a-${(hash>>>0).toString(16).padStart(8,'0')}`}
  function id(prefix,seed){return`${prefix}-${signature(seed).slice(6)}`}
  function projectSnapshot(project){return{projectId:String(project.projectId),revision:integer(project.revision,1,Number.MAX_SAFE_INTEGER,1),schemaVersion:String(project.schemaVersion||''),musicalSettings:clone(project.musicalSettings||{}),midiSignature:signature(project.midiData||null)}}
  function validateProject(project){if(!plain(project)||typeof project.projectId!=='string'||!project.projectId||!Number.isSafeInteger(project.revision)||project.revision<1)throw Error('invalid-project');if(!plain(project.midiData)||!Array.isArray(project.midiData.tracks))throw Error('invalid-midi-data');return project}
  function createWorkspace(project,options={}){validateProject(project);return{format:WORKSPACE_FORMAT,version:VERSION,projectId:project.projectId,baseRevision:project.revision,createdAt:text(options.createdAt||'local-session',100),updatedAt:text(options.createdAt||'local-session',100),status:'idle',requests:[],candidateSets:[],history:[]}}
  function validateWorkspace(value){const errors=[];if(!plain(value)||value.format!==WORKSPACE_FORMAT||value.version!==VERSION)errors.push('format');if(typeof value?.projectId!=='string'||!value.projectId)errors.push('project');if(!Number.isSafeInteger(value?.baseRevision)||value.baseRevision<1)errors.push('revision');for(const key of ['requests','candidateSets','history'])if(!Array.isArray(value?.[key]))errors.push(key);if(!['idle','preview','applied','rejected'].includes(value?.status))errors.push('status');if(Array.isArray(value?.requests)&&value.requests.some(r=>r?.provenance?.costAttempts!==undefined))try{localCostSummary(value)}catch(e){errors.push(e.message)}return{ok:errors.length===0,errors:[...new Set(errors)]}}
  function serializeWorkspace(value){const checked=validateWorkspace(value);if(!checked.ok)throw Error(`invalid-workspace:${checked.errors.join(',')}`);return JSON.stringify(clone(value))}
  function parseWorkspace(json,project){let value;try{value=JSON.parse(json)}catch(_){throw Error('invalid-workspace-json')}const checked=validateWorkspace(value);if(!checked.ok)throw Error(`invalid-workspace:${checked.errors.join(',')}`);validateProject(project);if(value.projectId!==project.projectId||value.baseRevision!==project.revision)throw Error('stale-workspace');return clone(value)}
  function trackContext(session,core,options={}){const trackId=String(options.trackId||core.currentTrackId(session)||''),track=core.getTrackById(session.midiData.tracks,trackId);if(!track)throw Error('invalid-track');const range=options.range||session.editRange||session.midiData.editor?.editRange||{startMeasure:1,endMeasure:1},ticks=core.measureRangeToTicks(range,session.midiData),selected=options.noteIds||core.selectedIds(session);return{trackId,part:core.resolveCoreTrackRole(track),trackType:core.resolveTrackType(track),range:{startMeasure:ticks.startMeasure,endMeasure:ticks.endMeasure,startTick:ticks.startTick,endTick:ticks.endTick},selectedNoteIds:[...new Set(selected.map(String))].sort(),trackSignature:signature(track.notes)}}
  function createSafeContext(project,session,core,options={}){validateProject(project);if(session.projectId!==project.projectId)throw Error('project-session-mismatch');const target=trackContext(session,core,options);return{version:VERSION,project:projectSnapshot(project),target,music:{ppq:session.midiData.ppq,tempo:session.midiData.tempo,timeSignature:clone(session.midiData.timeSignature),tempoMap:clone(session.midiData.tempoMap||[]),timeSignatureMap:clone(session.midiData.timeSignatureMap||[]),keySignatureMap:clone(session.midiData.keySignatureMap||[]),markers:clone(session.midiData.markers||[])}}}
  function createEditRequest(workspace,project,session,core,input={}){if(!validateWorkspace(workspace).ok)throw Error('invalid-workspace');const context=createSafeContext(project,session,core,input),partial=core.createPartialEditRequest(session,{trackId:context.target.trackId,range:context.target.range}),instruction=text(input.instruction,2000);if(!instruction)throw Error('instruction-required');const seed={context,instruction,partial},baseId=id('edit',seed),used=new Set(workspace.requests.map(item=>item.requestId));let requestId=baseId;for(let attempt=2;used.has(requestId);attempt++)requestId=baseId+'-'+attempt;const request={version:VERSION,requestId,kind:'edit',status:'requested',instruction,reason:text(input.reason,500),context,partialRequest:partial,sourceSnapshot:{project:projectSnapshot(project),trackNotes:clone(partial.notes)},provenance:{adapter:null,mode:'local-only',createdAt:text(input.createdAt||'local-session',100)},proposal:null,preview:null,decision:null};workspace.requests.push(request);workspace.status='idle';return clone(request)}
  function localAdapter(adapter){if(adapter?.cost!==undefined&&(adapter.cost?.amount!==0||adapter.cost?.mode!=='local'))throw Error('paid-or-unverified-cost-forbidden');if(!plain(adapter)||!['synthetic','local'].includes(adapter.kind)||typeof adapter.generate!=='function')throw Error('unsafe-adapter');for(const key of ['url','endpoint','apiKey','fetch','network'])if(adapter[key]!=null)throw Error('network-adapter-forbidden');return Object.freeze({id:text(adapter.id||adapter.kind,100),kind:adapter.kind,generate:adapter.generate})}
  function localCostSummary(workspace,month=new Date().toISOString().slice(0,7)){
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('cost-month-invalid');const result={month,scope:'recorded-local-midi-edits-only',paidExecutionEnabled:false,monthlyPaidLimit:0,apiCharge:0,attempts:0,completed:0,failed:0,cancelled:0,running:0,untrackedRequests:0,providers:{local:0}};
    for(const request of workspace?.requests||[]){const attempts=request?.provenance?.costAttempts;if(!Array.isArray(attempts)){result.untrackedRequests++;continue}for(const a of attempts){if(a?.format!=='nova-local-cost-v1'||a.amount!==0||a.provider!=='local'||!['completed','failed','cancelled','running'].includes(a.status)||typeof a.startedAt!=='string'||!Number.isFinite(Date.parse(a.startedAt))||new Date(a.startedAt).toISOString()!==a.startedAt||typeof a.adapter!=='string'||!a.adapter|| (a.status!=='running'&&(!Number.isFinite(Date.parse(a.finishedAt))||new Date(a.finishedAt).toISOString()!==a.finishedAt||a.finishedAt<a.startedAt)))throw Error('cost-record-invalid');if(a.startedAt.slice(0,7)===month){result.attempts++;result[a.status]++;result.providers.local++;}}}return result;
  }
  async function runLocalAdapter(workspace,requestId,adapter,core){
    if(!validateWorkspace(workspace).ok)throw Error('invalid-workspace');const safe=localAdapter(adapter),request=workspace.requests.find(item=>item.requestId===requestId);if(!request||request.status!=='requested')throw Error('request-not-runnable');
    const attempts=request.provenance.costAttempts||(request.provenance.costAttempts=[]);if(!Array.isArray(attempts)||attempts.length>=64||attempts.some(a=>a.status==='running'))throw Error('cost-attempt-capacity-or-running');
    const cost={format:'nova-local-cost-v1',provider:'local',adapter:safe.id,startedAt:new Date().toISOString(),amount:0,status:'running'};attempts.push(cost);
    const source=()=>JSON.stringify({instruction:request.instruction,context:request.context,partialRequest:request.partialRequest,sourceSnapshot:request.sourceSnapshot}),baseline=source();
    try{const raw=await safe.generate(clone({instruction:request.instruction,context:request.context,partialRequest:request.partialRequest}));if(!validateWorkspace(workspace).ok||workspace.requests.filter(r=>r.requestId===requestId).length!==1||!workspace.requests.includes(request)||source()!==baseline)throw Error('generation-source-changed');if(request.status!=='requested')throw Error('request-cancelled-or-superseded');const result=core.createPartialEditResult(request.partialRequest,raw),preview=core.createPartialEditPreview(request.partialRequest,result);request.proposal={result,signature:signature(result)};request.preview=preview;request.status='preview';request.provenance.adapter=safe.id;workspace.status='preview';cost.status='completed';cost.finishedAt=new Date().toISOString();return clone(request)}
    catch(e){cost.status=request.status==='requested'?'failed':'cancelled';throw e}finally{cost.finishedAt=cost.finishedAt||new Date().toISOString()}
  }
  function subsetProposal(request,selection={}){if(request.status!=='preview'||!request.proposal)throw Error('preview-required');const changes=request.proposal.result.changes,updates=new Set(selection.updateIds||changes.updates.map(note=>note.id)),adds=new Set(selection.addIds||changes.adds.map(note=>note.id)),deletes=new Set(selection.deleteIds||changes.deleteNoteIds),proposal={updates:changes.updates.filter(note=>updates.has(note.id)),adds:changes.adds.filter(note=>adds.has(note.id)),deleteNoteIds:changes.deleteNoteIds.filter(noteId=>deletes.has(noteId))};return proposal}
  function applyEdit(workspace,requestId,project,session,core,selection){const request=workspace.requests.find(item=>item.requestId===requestId);if(!request||request.status!=='preview')throw Error('preview-required');if(signature(projectSnapshot(project))!==signature(request.sourceSnapshot.project))throw Error('stale-project');const current=core.getTrackById(session.midiData.tracks,request.context.target.trackId);if(!current||signature(current.notes)!==request.context.target.trackSignature)throw Error('stale-track');const result=selection?core.createPartialEditResult(request.partialRequest,subsetProposal(request,selection)):request.proposal.result,preview=core.createPartialEditPreview(request.partialRequest,result),before=signature(session.midiData),applied=core.applyPartialEditPreview(session,request.partialRequest,result,preview);if(applied?.applied!==true)throw Error(`apply-rejected:${applied?.reason||'protected'}`);request.status='applied';request.decision={kind:'apply',partial:Boolean(selection),resultSignature:signature(result)};workspace.status='applied';workspace.history.push({eventId:id('history',{requestId,before,result}),kind:'edit-applied',requestId,beforeSignature:before,afterSignature:signature(session.midiData),provenance:clone(request.provenance)});return{ok:true,request:clone(request),applied}}
  function rejectEdit(workspace,requestId,reason='user-rejected'){const request=workspace.requests.find(item=>item.requestId===requestId);if(!request||!['requested','preview'].includes(request.status))throw Error('request-not-rejectable');request.status='rejected';request.decision={kind:'reject',reason:text(reason,500)};workspace.status='rejected';workspace.history.push({eventId:id('history',{requestId,reason}),kind:'edit-rejected',requestId,reason:text(reason,500)});return clone(request)}
  function newSongPlan(input={}){const numerator=integer(input.numerator,1,16,4),denominator=[1,2,4,8,16,32].includes(Number(input.denominator))?Number(input.denominator):4,bars=integer(input.bars,1,10000,16),bpm=Number(input.bpm);if(!Number.isFinite(bpm)||bpm<20||bpm>400)throw Error('invalid-bpm');const plan={version:VERSION,kind:'new-song',status:'preview',title:text(input.title,200)||'Untitled',bpm,signature:{numerator,denominator},key:text(input.key,20)||null,bars,mood:text(input.mood,200),genre:text(input.genre,200),memo:text(input.memo,2000),tracks:(Array.isArray(input.tracks)&&input.tracks.length?input.tracks:['melody','drums','bass']).map((item,index)=>({id:text(item.id||item,100)||`track-${index+1}`,role:text(item.role||item,100)||'unassigned',name:text(item.name||item,200)||`Track ${index+1}`})),sections:(Array.isArray(input.sections)?input.sections:[]).map((item,index)=>({id:text(item.id,100)||`section-${index+1}`,label:text(item.label,100)||`Section ${index+1}`,startMeasure:integer(item.startMeasure,1,bars,1),endMeasure:integer(item.endMeasure,1,bars,bars),adopted:false}))};plan.planId=id('song',plan);return plan}
  // Explicit measures describe the complete form. Never promote a matched
  // substring (e.g. Bメロ + サビ inside a longer brief) to the whole piece.
  function songForm(input,brief,bpm){
    const names={'イントロ':'intro','Aメロ':'verse','Bメロ':'pre','サビ':'chorus','間奏':'interlude','Cメロ':'bridge','ラスサビ':'final','アウトロ':'outro','2番':'verse2'};
    const spec=text(input.form,1000).normalize('NFKC');
    const instruction=(spec||brief).replace(/([abc])メロ/gi,(_,x)=>x.toUpperCase()+'メロ');
    const pattern=/(ラスサビ|イントロ|アウトロ|[ABC]メロ|間奏|サビ|2番)\s*(?:だけ|のみ)?\s*(?:は|を|で|:|=|\()?\s*(\d{1,5})\s*(?:小節|bars?)\)?/gi;
    const terms=[...instruction.matchAll(pattern)].map(m=>[m[1],Number(m[2])]);
    const residue=instruction.replace(pattern,'');
    const only=/(?:サビ|chorus)\s*(?:だけ|のみ|only)|\bonly\s+(?:the\s+)?chorus\b/i.test(instruction);
    if(!terms.length&&only){
      const count=instruction.match(/(\d+)\s*小節(?:の)?\s*サビ|chorus\s*only\s*(\d+)\s*小節/i);
      if(count)terms.push(['サビ',Number(count[1]||count[2])]);
    }
    if(spec&&(!terms.length||residue.replace(/[\s→,+/・、。()\-]/g,'')))throw Error('構成は「イントロ4小節、Aメロ8小節」のように全区間の長さを指定してください。');
    const stated=brief.replace(pattern,'').match(/(?:全体で|全|合計|計|長さは)?\s*(\d{1,5})\s*小節(?!目|から|まで)/);
    const seconds=brief.match(/(?:(\d+)\s*分\s*(?:(\d+(?:\.\d+)?)\s*秒)?|(\d+(?:\.\d+)?)\s*秒)/);
    const duration=input.duration?Number(input.duration)*(input.durationUnit==='min'?60:1):
      seconds?Number(seconds[1]||0)*60+Number(seconds[2]||seconds[3]||0):null;
    if(duration!==null&&(!Number.isFinite(duration)||duration<=0))throw Error('曲の長さは正の秒数または分数で指定してください。');
    const barSeconds=60/bpm*(input.numerator||4)*4/(input.denominator||4);
    const byTime=duration===null?null:Math.max(1,Math.round(duration/barSeconds));
    const total=terms.reduce((s,t)=>s+t[1],0);
    const written=stated?Number(stated[1]):null;
    const fixed=input.preserveBars&&!input.duration?Number(input.bars):null;
    const bars=fixed??written??(terms.length?total:byTime??Number(input.bars??16));
    if(!Number.isSafeInteger(bars)||bars<1||bars>10000||terms.some(t=>!t[1]))throw Error('小節数は1〜10000の整数で指定してください。');
    if(written!==null&&written!==bars)throw Error('小節数の入力と文章の指定が一致しません。');
    if(terms.length&&total!==bars)throw Error(`指定は${bars}小節、構成の合計は${total}小節です。構成を変更せずに停止しました。`);
    if(byTime&&byTime!==bars)throw Error(`${duration}秒は約${byTime}小節です。指定の${bars}小節と一致しません。`);
    if(terms.length&&/(?:イントロ|[ABC]メロ|ラスサビ|サビ|間奏|アウトロ)\s*(?:→|、|\+|と)\s*(?:イントロ|[ABC]メロ|ラスサビ|サビ|間奏|アウトロ)/.test(residue))
      throw Error('長さが不明な区間があります。構成欄に各区間の小節数を指定してください。');
    const seen={},sections=[];
    let start=1;
    for(const [label,length] of terms){
      const role=names[label],visit=seen[role]=(seen[role]||0)+1;
      sections.push({id:visit===1?role:role+'-'+visit,label,startMeasure:start,endMeasure:start+length-1});
      start+=length;
    }
    return {bars,seconds:bars*barSeconds,duration,sections,only};
  }
  function suggestNewSong(input,brief,lyrics,modelSettings=null,{preserveFormSettings=false,preserveBpm=preserveFormSettings,preserveKey=preserveFormSettings}={}){
    const instruction=text(brief,1000).normalize('NFKC').replaceAll('♭','b').replaceAll('♯','#');
    const lines=text(lyrics,4000).split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
    if(!instruction&&!lines.length&&!input.form&&!input.duration)throw Error('作曲指示または歌詞を入力してください。');
    const negated=/^\s*(?:は|を|も|には|に)?\s*(?:避け|外し|使わ|しない|しません|ではなく|でなく|じゃなく|以外|不可|禁止|ではない|でない|じゃない)/;
    const suffix=match=>instruction.slice(match.index+match[0].length);
    const approximate=/^\s*(?:以上|以下|未満|前後|くらい|ぐらい|程度|ほど|台|から|[~〜～]|[-–]\s*\d)/;
    const tempoMatches=[...instruction.matchAll(/(?:\bBPM|テンポ)\s*(?:[:=はを]|の)?\s*(\d{1,3})(?![\d.])|(?<![\d.])(\d{1,3})\s*BPM\b/gi)]
      .filter(match=>!approximate.test(suffix(match))&&!/(?:約|およそ|だいたい)\s*$/.test(instruction.slice(0,match.index)));
    const keyMatches=[...instruction.matchAll(/(?:key|キー|調)\s*[:=はを]?\s*([A-G][#b]?)\s*(major|minor|maj|min|m|メジャー|マイナー|長調|短調)?(?![a-z#])|\b([A-G][#b]?)\s*(major|minor|メジャー|マイナー|長調|短調)|(嬰|変)?([ハニホヘトイロ])\s*(長調|短調)/gi)];
    // A trailing exclusion applies to every adjacent setting joined by と or 及び.
    const ordered=[...tempoMatches,...keyMatches].sort((a,b)=>b.index-a.index);
    const excluded=new Set();
    const conjunction=/^\s*(?:と|および|及び|ならびに)\s*$/;
    for(const [index,match] of ordered.entries()){
      const following=ordered[index-1];
      if(negated.test(suffix(match))||
        (excluded.has(following)&&conjunction.test(instruction.slice(match.index+match[0].length,following.index)))){
        excluded.add(match);
      }
    }
    const affirmative=match=>!excluded.has(match);
    const explicitTempo=tempoMatches.filter(affirmative).at(-1);
    const explicitKey=keyMatches.filter(affirmative).at(-1);
    const tempoOf=match=>Number(match[1]||match[2]);
    const keyOf=match=>{
      const tonic=match[6]?'CDEFGAB'['ハニホヘトイロ'.indexOf(match[6])]+({嬰:'#',変:'b'}[match[5]]||''):match[1]||match[3];
      const scale=match[2]||match[4]||match[7]||'';
      return tonic[0].toUpperCase()+tonic.slice(1).toLowerCase()+(/^(m|min|minor|マイナー|短調)$/i.test(scale)?'m':'');
    };
    const excludedTempos=new Set(tempoMatches.filter(match=>!affirmative(match)).map(tempoOf));
    const excludedKeys=new Set(keyMatches.filter(match=>!affirmative(match)).map(keyOf));
    const dark=/切な|寂し|悲し|暗く|マイナー/.test(instruction)||(!/明る|メジャー/.test(instruction)&&lines.some(line=>/涙|別れ|孤独|さよなら/.test(line)));
    const slow=modelSettings?modelSettings.genre==='ballad':/ゆっくり|バラード|静か/.test(instruction);
    const fast=/速く|アップテンポ|疾走/.test(instruction);
    const characters=lines.reduce((count,line)=>count+[...line.replace(/[\s、。！？,.!?]/g,'')].length,0);
    const dense=characters>=lines.length*14&&lines.length>0;
    const defaultBpm=(fast?144:slow?76:dark?90:112)+(dense?8:0);
    const proposedBpm=preserveBpm?input.bpm:modelSettings?.bpm??defaultBpm;
    const proposedKey=preserveKey?(input.key??null):modelSettings?.key??(dark?'Am':'C');
    const bpm=explicitTempo?tempoOf(explicitTempo):[proposedBpm,defaultBpm,104,84,120]
      .find(value=>!excludedTempos.has(Number(value)));
    const key=explicitKey?keyOf(explicitKey):[proposedKey,dark?'Am':'C',dark?'Dm':'G',dark?'Em':'F']
      .find(value=>!excludedKeys.has(value));
    if(bpm===undefined||key===undefined)throw Error('指定された除外条件に合うテンポまたは調を提案できません。');
    const layout=songForm(input,instruction,bpm),bars=layout.bars;
    const form=layout.only?[['chorus','サビ',1]]:bars>=32?[
      ['intro','イントロ',.0625],['verse','Aメロ',.1875],['pre','Bメロ',.25],['chorus','サビ',.375],
      ['verse2','2番',.625],['bridge','間奏',.75],['final','ラスサビ',.9375],['outro','アウトロ',1]
    ]:bars<4?[['verse','Aメロ',1]]:bars<12?[['verse','Aメロ',.5],['chorus','サビ',1]]:[
      ['intro','イントロ',.125],['verse','Aメロ',.5],['chorus','サビ',.875],['outro','アウトロ',1]
    ];
    let startMeasure=1;
    const sections=layout.sections.length?layout.sections:form.map(([id,label,end])=>{
      const endMeasure=Math.floor(bars*end);
      const section={id,label,startMeasure,endMeasure};
      startMeasure=endMeasure+1;
      return section;
    });
    const roles=input.preserveTracks?input.tracks:/ピアノ(だけ|のみ)/.test(instruction)?['melody','piano']:slow?['melody','piano','bass','strings']:['melody','piano','bass','drums'];
    const names={melody:'メロディー',piano:'ピアノ',bass:'ベース',strings:'ストリングス',drums:'ドラム'};
    return newSongPlan({...input,bpm,key,bars,mood:modelSettings?.mood??input.mood,genre:modelSettings?.genre??input.genre,sections,tracks:roles.map(role=>({id:role,role,name:names[role]||role}))});
  }
  function tracksForNewSong(tracks){
    const programs=new Map([['piano',0],['bass',32],['strings',48],['guitar',25],['synth',81]]);
    let melodicChannel=1;
    return tracks.map(track=>{
      if(melodicChannel===10)melodicChannel++;
      const channel=track.role==='drums'?10:Math.min(16,melodicChannel++);
      return {id:track.id,name:track.name,
        part:['melody','drums','bass'].includes(track.role)?track.role:null,roleAssignment:track.role,channel,
        ...(programs.has(track.role)?{program:programs.get(track.role)}:{}),notes:[]};
    });
  }
  function confirmNewSongPlan(plan,options={}){if(!plain(plan)||plan.version!==VERSION||plan.kind!=='new-song'||plan.status!=='preview')throw Error('invalid-new-song-plan');const ppq=integer(options.ppq,24,9600,480),ticksPerMeasure=ppq*4/plan.signature.denominator*plan.signature.numerator,projectId=text(options.projectId,200)||id('project',plan),createdAt=text(options.createdAt||'local-session',100);return{projectInput:{projectId,projectName:plan.title,songTitle:plan.title,bpm:plan.bpm,timeSignature:`${plan.signature.numerator}/${plan.signature.denominator}`,key:plan.key,productionNotes:[plan.mood,plan.genre,plan.memo].filter(Boolean).join('\n'),sections:clone(plan.sections),instruments:clone(plan.tracks)},midiData:{version:1,ppq,tempo:plan.bpm,timeSignature:clone(plan.signature),tempoMap:[{tick:0,bpm:plan.bpm,microsecondsPerQuarter:Math.round(60000000/plan.bpm),track:0}],timeSignatureMap:[{tick:0,...clone(plan.signature),track:0}],totalTick:Math.round(ticksPerMeasure*plan.bars),editor:{measureCount:plan.bars},tracks:tracksForNewSong(plan.tracks)},aiOrigin:{version:VERSION,planId:plan.planId,mode:'local-confirmed',createdAt}}}
  function createCandidateSet(workspace,kind,context,candidates,options={}){if(!ALLOWED_KINDS.has(kind)||kind==='edit'||kind==='new-song')throw Error('invalid-candidate-kind');if(!Array.isArray(candidates)||candidates.length<1||candidates.length>26)throw Error('invalid-candidates');const set={version:VERSION,setId:id('candidates',{kind,context,candidates}),kind,status:'preview',context:clone(context||{}),candidates:candidates.map((value,index)=>({candidateId:String.fromCharCode(65+index),status:'available',value:clone(value),provenance:{adapter:text(options.adapter||'synthetic',100),mode:'local-only',reason:text(options.reason,500)}})),adopted:[]};workspace.candidateSets.push(set);return clone(set)}
  function decideCandidate(workspace,setId,candidateId,decision,selection=null){const set=workspace.candidateSets.find(item=>item.setId===setId),candidate=set?.candidates.find(item=>item.candidateId===candidateId);if(!candidate||!['adopt','reject'].includes(decision))throw Error('invalid-candidate-decision');candidate.status=decision==='adopt'?'adopted':'rejected';if(decision==='adopt')set.adopted.push({candidateId,selection:clone(selection),value:selection==null?clone(candidate.value):null});set.status=set.candidates.some(item=>item.status==='available')?'preview':'decided';workspace.history.push({eventId:id('history',{setId,candidateId,decision,selection}),kind:`candidate-${decision}`,setId,candidateId,selection:clone(selection)});return clone(candidate)}
  // Strict local grammar: every character must belong to a supported command.
  // Track names are quoted to avoid silently guessing between similarly named parts.
  function japaneseEditPlan(instruction,session,core,previousTarget=null){
    if(typeof instruction!=='string'||instruction.length>2000)throw Error('unsupported-instruction');
    let rest=instruction.trim().replace(/[。！!]$/,'');
    let trackId=core.currentTrackId(session),range=clone(session.editRange),selected=false;
    if(rest.startsWith('同じ範囲の')){
      if(!previousTarget)throw Error('同じ範囲を指定する前に、対象トラックと小節を確認してください。');
      trackId=previousTarget.trackId;
      range=clone(previousTarget.range);
      rest=rest.slice('同じ範囲の'.length);
    }
    const named=rest.match(/^「([^」]+)」(?:の|を)/);
    if(named){const aliases={piano:'ピアノ',melody:'メロディー',bass:'ベース',drums:'ドラム',strings:'ストリングス',guitar:'ギター',synth:'シンセ'};
      const canonical=v=>{const x=String(v||'').normalize('NFKC').trim().toLowerCase();return aliases[x]||x};
      const matches=session.midiData.tracks.filter(t=>[t.name,t.id,t.roleAssignment,t.part].some(v=>canonical(v)===canonical(named[1])));if(matches.length!==1)throw Error('指示のTrackを一意に確認できません。Track名を確認してください。');trackId=matches[0].id;rest=rest.slice(named[0].length);}
    const bars=rest.match(/^(\d+)(?:[〜～–-](\d+))?小節目?(?:の|を)/);
    if(bars){range={startMeasure:Number(bars[1]),endMeasure:Number(bars[2]||bars[1])};rest=rest.slice(bars[0].length);}
    if(rest.startsWith('選択した音を')){selected=true;rest=rest.slice('選択した音を'.length);}else rest=rest.replace(/^(?:音符|音)(?:を|の)/,'');
    const pitch=rest.match(/^(半音|全音|1オクターブ|[1-9][0-9]?半音)(上げる|下げる)$/);
    const velocity=rest.match(/^(?:強さ|ベロシティ)を([1-9][0-9]?)(上げる|下げる)$/);
    const length=rest.match(/^長さを([1-9][0-9]{0,2})[%％]にする$/);
    if(!pitch&&!velocity&&!length)throw Error('未対応の指示です。例：「Piano」の2小節目の音を2半音下げる。');
    const track=core.getTrackById(session.midiData.tracks,trackId);
    if(!track||(pitch&&(core.resolveTrackType(track)==='midi-drums'||core.resolveCoreTrackRole(track)==='drums')))throw Error('pitched-track-required');
    let edit;
    if(pitch){
      const amount={'半音':1,'全音':2,'1オクターブ':12}[pitch[1]]||Number(pitch[1].replace('半音',''));
      if(amount>24)throw Error('transpose-range');
      edit={operation:'transpose',semitones:amount*(pitch[2]==='上げる'?1:-1)};
    }else if(velocity){
      const amount=Number(velocity[1]);
      if(amount>64)throw Error('velocity-range');
      edit={operation:'velocity',velocityDelta:amount*(velocity[2]==='上げる'?1:-1)};
    }else{
      const amount=Number(length[1]);
      if(amount<25||amount>200)throw Error('length-percent-range');
      edit={operation:'length',lengthPercent:amount};
    }
    const count=session.midiData.editor?.measureCount;if(!Number.isSafeInteger(range?.startMeasure)||!Number.isSafeInteger(range?.endMeasure)||range.startMeasure<1||range.endMeasure<range.startMeasure||range.endMeasure>count)throw Error('指示の小節範囲を確認してください。');
    const ticks=core.measureRangeToTicks(range,session.midiData);
    if(selected&&session.selectionTrackId&&session.selectionTrackId!==trackId)throw Error('selection-track-mismatch');
    const noteIds=selected?core.selectedIds(session):null;
    if(selected&&!noteIds.length)throw Error('音符を選択してください。');
    return{trackId,range,noteIds,endTick:ticks.endTick,...edit,instruction};
  }
  function japaneseEditAdapter(plan){
    const snapshot=clone(plan);
    const amount=snapshot.semitones??snapshot.velocityDelta??snapshot.lengthPercent;
    return localAdapter({id:`local-japanese-${snapshot.operation||'transpose'}-${amount}`,kind:'local',generate:({partialRequest,context})=>{
      if(context.target.trackId!==snapshot.trackId)throw Error('instruction-target-changed');
      const selected=snapshot.noteIds&&new Set(snapshot.noteIds),notes=partialRequest.notes.filter(n=>partialRequest.targetNoteIds.includes(n.id)&&(!selected||selected.has(n.id)));
      if(!notes.length)throw Error('no-editable-target-notes');
      return{updates:notes.map(n=>{if(snapshot.operation==='length'){
          const durationTicks=Math.max(1,Math.round(n.durationTicks*snapshot.lengthPercent/100));
          if(n.startTick+durationTicks>snapshot.endTick)throw Error('指定小節範囲を越える音符があります。');
          return {...n,durationTicks};
        }
        if(snapshot.operation==='velocity'){
          const velocity=n.velocity+snapshot.velocityDelta;
          if(velocity<1||velocity>127)throw Error('velocity-out-of-midi-range');
          return {...n,velocity};
        }
        const pitch=n.pitch+snapshot.semitones;if(pitch<0||pitch>127)throw Error('transpose-out-of-midi-range');return{...n,pitch}}),adds:[],deleteNoteIds:[]};
    }});
  }
  function syntheticPitchAdapter(semitones=1){const delta=integer(semitones,-24,24,1);return localAdapter({id:`synthetic-pitch-${delta}`,kind:'synthetic',generate:({partialRequest})=>({updates:partialRequest.notes.filter(note=>partialRequest.targetNoteIds.includes(note.id)).map(note=>({...note,pitch:Math.max(0,Math.min(127,note.pitch+delta))})),adds:[],deleteNoteIds:[]})})}
  root.MusicStudioAIWorkflow={VERSION,WORKSPACE_FORMAT,signature,projectSnapshot,createWorkspace,validateWorkspace,serializeWorkspace,parseWorkspace,createSafeContext,createEditRequest,localAdapter,localCostSummary,runLocalAdapter,subsetProposal,applyEdit,rejectEdit,newSongPlan,songForm,suggestNewSong,confirmNewSongPlan,createCandidateSet,decideCandidate,japaneseEditPlan,japaneseEditAdapter,syntheticPitchAdapter};
})(typeof window!=='undefined'?window:globalThis);
