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
    brief=brief.normalize('NFKC');
    const instruction=(spec||brief).replace(/([abc])メロ/gi,(_,x)=>x.toUpperCase()+'メロ');
    // Resolve lengths and absolute ranges together, in score order.
    const pattern=/(ラスサビ|イントロ|アウトロ|[ABC]メロ|間奏|サビ|2番)\s*(?:だけ|のみ)?\s*(?:は|を|で|:|=|\()?\s*(\d+)(?:\s*[~〜–-]\s*(\d+))?\s*(?:小節|bars?)\)?/gi;
    const terms=[];
    let expectedStart=1;
    for(const [,label,first,last] of instruction.matchAll(pattern)){
      if(last&&(+first!==expectedStart||+last<+first))throw Error('区間の重複・抜け・順序を確認してください。');
      const length=last?+last-first+1:+first;
      terms.push([label,length]);
      expectedStart+=length;
    }
    const residue=instruction.replace(pattern,'');
    const only=/(?:サビ|chorus)\s*(?:だけ|のみ|only)|\bonly\s+(?:the\s+)?chorus\b/i.test(instruction);
    if(!terms.length&&only){
      const count=instruction.match(/(\d+)\s*小節(?:の)?\s*サビ|chorus\s*only\s*(\d+)\s*小節/i);
      if(count)terms.push(['サビ',Number(count[1]||count[2])]);
    }
    if(spec&&(!terms.length||residue.replace(/[\s→,+/・、。()\-]/g,'')))throw Error('構成は「イントロ4小節、Aメロ8小節」のように全区間の長さを指定してください。');
    const affirmative=m=>!/^\s*(?:は|を)?\s*(?:ではなく|じゃなく|でなく|以外|避け|除く)/.test(m.input.slice(m.index+m[0].length));
    const totals=[...(spec?brief:instruction).replace(pattern,' ').matchAll(/(?<![\d.])(\d+)\s*小節(?!目|から|まで)/g)]
      .filter(affirmative).map(m=>Number(m[1]));
    const written=totals[0]??null;
    if(totals.some(n=>n!==written))throw Error('文章内の小節数が一致しません。曲全体の小節数を一つ指定してください。');
    // 分 in 8分音符, 16分休符 and 4分の3拍子 is a fraction, not minutes.
    const timePattern=/(?<![\d.])(?:(\d+(?:\.\d+)?)\s*分(?!\s*(?:音符|休符|刻み|連符|の\s*(?:\d+\s*拍子|フレーズ|リズム|刻み)))(?:\s*(?:(半)|(\d+(?:\.\d+)?)\s*秒))?|(\d+(?:\.\d+)?)\s*秒)/g;
    const times=[...brief.matchAll(timePattern)].filter(affirmative)
      .map(([,minutes,half,seconds,standalone])=>Number(minutes||0)*60+(half?30:Number(seconds||standalone||0)));
    if(input.duration!=null&&String(input.duration).trim())times.push(Number(input.duration)*(input.durationUnit==='min'?60:1));
    if(times.some(d=>!Number.isFinite(d)||d<=0))throw Error('曲の長さは正の秒数または分数で指定してください。');
    const duration=times[0]??null;
    const barSeconds=60/bpm*(input.numerator||4)*4/(input.denominator||4);
    const barsFor=d=>Math.max(1,Math.round(d/barSeconds));
    const byTime=duration===null?null:barsFor(duration);
    if(times.some(d=>barsFor(d)!==byTime))throw Error('時間の指定が一致しません。曲全体の長さを一つ指定してください。');
    const total=terms.reduce((s,t)=>s+t[1],0);
    const fixed=input.preserveBars?Number(input.bars):null;
    const bars=fixed??written??(terms.length?total:byTime??Number(input.bars??16));
    if(!Number.isSafeInteger(bars)||bars<1||bars>10000||terms.some(t=>!t[1]))throw Error('小節数は1〜10000の整数で指定してください。');
    if(written!==null&&written!==bars)throw Error('小節数の入力と文章の指定が一致しません。');
    if(terms.length&&total!==bars)throw Error(`指定は${bars}小節、構成の合計は${total}小節です。構成を変更せずに停止しました。`);
    if(byTime&&byTime!==bars)throw Error(`${duration}秒は約${byTime}小節です。指定の${bars}小節と一致しません。`);
    if(terms.length&&/(?:イントロ|[ABC]メロ|ラスサビ|サビ|間奏|アウトロ|2番)\s*(?:→|、|\+|と|$)/.test(residue.trim()))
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
    if(!instruction&&!lines.length&&!input.form&&!input.duration&&!input.preserveTracks)throw Error('作曲指示または歌詞を入力してください。');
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
    const tv=bars>=8&&(/TVサイズ|テレビサイズ/i.test(instruction)||
      bars===64&&/アニメ|オープニング|\bOP\b/i.test(instruction)&&!/フルサイズ|2番あり/.test(instruction));
    const form=layout.only?[['chorus','サビ',1]]:tv?[
      ['intro','イントロ',1/8],['verse','Aメロ',3/8],['pre','Bメロ',1/2],
      ['chorus','サビ',7/8],['outro','アウトロ',1]
    ]:bars>=32?[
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
    const roles=input.preserveTracks?input.tracks.slice():/ピアノ(だけ|のみ)/.test(instruction)?['melody','piano']:slow?['melody','piano','bass','strings']:['melody','piano','bass','drums'];
    const labels={メロディー:'melody',主旋律:'melody',ピアノ:'piano',ベース:'bass',ドラム:'drums',ギター:'guitar',シンセ:'synth',シンセサイザー:'synth',ストリングス:'strings'};
    if(!input.preserveTracks&&!/だけ|のみ/.test(instruction)){
      for(const role of ['guitar','strings','synth'])if(!roles.includes(role)&&Object.entries(labels).some(([name,r])=>r===role&&instruction.includes(name)&&!instruction.includes(name+'なし')))roles.push(role);
    }
    const counts=new Map();
    const tracks=roles.map(raw=>{
      const t=String(raw).normalize('NFKC').trim().toLowerCase(),role=labels[t]||t;
      if(!['melody','drums','bass','piano','strings','guitar','synth'].includes(role))throw Error('編成を確認してください：'+raw);
      const number=(counts.get(role)||0)+1;
      if(number>1&&['melody','bass','drums'].includes(role))throw Error('主旋律、ベース、ドラムは各1トラックで指定してください。');
      counts.set(role,number);
      const name=Object.keys(labels).find(k=>labels[k]===role);
      return {role,id:role+(number>1?'-'+number:''),name:name+(number>1?' '+number:'')};
    });
    if(!tracks.length||tracks.filter(t=>t.role!=='drums').length>15)throw Error('編成は有音程楽器15トラック以内で指定してください。');
    return newSongPlan({...input,bpm,key,bars,mood:modelSettings?.mood??input.mood,genre:modelSettings?.genre??input.genre,sections,tracks});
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
  const sectionLabels={intro:'イントロ',verse:'Aメロ',pre:'Bメロ',chorus:'サビ',interlude:'間奏',bridge:'Cメロ',final:'ラスサビ',outro:'アウトロ'};
  function sectionInstruction(input,items,measures){
    const line=input.normalize('NFKC').trim().replace(/[。!！]$/,'').replace(/\s+/g,'');
    const add=/^(?:既存の(\d+)小節を(?:維持|保持)して[、,]?)?(\d+)[~〜–-](\d+)小節(?:目)?に(イントロ|[ABC]メロ|ラスサビ|サビ|間奏|アウトロ)を追加(?:する|して)?$/.exec(line);
    if(add){
      if(add[1]&&(Number(add[1])!==measures||Number(add[2])!==measures+1))throw Error('保存する小節数と現在の曲の長さを確認してください。');
      return {action:'insert',first:Number(add[2]),last:Number(add[3]),label:add[4]};
    }
    const edit=/^(?:歌詞を維持して[、,]?)?(?:(\d+)(?:[〜~–-](\d+))?小節(?:目)?|(イントロ|[ABC]メロ|ラスサビ|サビ|間奏|アウトロ))(?:だけ|のみ)?(?:の(メロディー?|主旋律|旋律|伴奏|ベース|ドラム|ピアノ)(?:だけ|のみ)?)?を?(?:盛り上がる(?:旋律|メロディー?)に)?(?:変更|再作曲|再生成|作り直)(?:する|して|す|してください)?$/.exec(line);
    if(!edit)return null;
    const matches=items.filter(s=>(s.label||sectionLabels[s.id])===edit[3]);
    if(edit[3]&&matches.length!==1)throw Error('対象区間を特定できません。部分再作曲の開始・終了小節を指定してください。');
    const target=({'伴奏':'accompaniment','ベース':'bass','ドラム':'drums','ピアノ':'piano'})[edit[4]]||'melody';
    return {action:'rewrite',first:edit[3]?matches[0].startMeasure:Number(edit[1]),
      last:edit[3]?matches[0].endMeasure:Number(edit[2]||edit[1]),target};
  }
  function sectionRole(track){
    if(track.channel===10||track.isDrum||track.trackType==='midi-drums')return 'drums';
    return track.part||track.roleAssignment||track.id;
  }
  // Return a bar permutation. Null source bars are the only bars to compose.
  // Duplicates get fresh note IDs, moved bars keep their stable IDs.
  function sectionOrder(data,items,cmd){
    const {first,last,action,at,label,length}=cmd,count=data.editor.measureCount;
    if(![first,last].every(Number.isSafeInteger)||first<1||last<first||first>count+1||last>10000||
       (action!=='insert'&&last>count))throw Error('開始・終了小節が曲の範囲外です。');
    const bars=Array.from({length:count},(_,i)=>({from:i+1}));
    const original=items.map((row,i)=>({...row,index:i}));
    for(const row of original){
      if(!Number.isInteger(row.startMeasure)||!Number.isInteger(row.endMeasure)||row.startMeasure<1||
         row.endMeasure>count||row.startMeasure>row.endMeasure)throw Error('既存の区間と小節数が一致しません。');
      for(let i=row.startMeasure-1;i<row.endMeasure;i++){
        if(bars[i].section)throw Error('区間が重なっています。先に曲構成を確認してください。');
        bars[i].section=row;
      }
    }
    const width=last-first+1;
    let focus=first,span=width;
    if(action==='insert'){
      const id=Object.keys(sectionLabels).find(k=>sectionLabels[k]===label);
      if(!id)throw Error('追加する区間を選んでください。');
      const section={label,id};
      bars.splice(first-1,0,...Array.from({length:width},()=>({section})));
    }else if(action==='delete'){
      bars.splice(first-1,width);
      span=1;focus=Math.min(first,bars.length);
    }else if(action==='duplicate'||action==='move'){
      const selected=action==='move'?bars.splice(first-1,width):bars.slice(first-1,last).map(b=>({...b,copy:true}));
      if(!Number.isSafeInteger(at)||at<1||at>bars.length+1)throw Error('移動・複製後の先頭小節を指定してください。');
      bars.splice(at-1,0,...selected);focus=at;
    }else if(action==='resize'){
      if(!Number.isSafeInteger(length)||length<1||length>10000)throw Error('変更後の長さを指定してください。');
      if(length<width)bars.splice(first+length-1,width-length);
      if(length>width)bars.splice(last,0,...Array.from({length:length-width},()=>({section:bars[last-1].section})));
      span=length;
    }else throw Error('区間の操作を選んでください。');
    if(bars.length<4||bars.length>10000)throw Error('編集後の曲は4〜10000小節に収めてください。');
    const meter=root.MusicStudioMeterMap,sections=[],ids=new Set();
    for(let n=0;n<bars.length;){
      const row=bars[n].section;
      let end=n+1;
      while(end<bars.length&&bars[end].section===row&&bars[end].copy===bars[n].copy)end++;
      const base=row?.id||'part-'+(n+1);
      let id=base,i=1;
      while(ids.has(id))id=base+'-'+(++i);
      ids.add(id);
      const {index,...extra}=row||{};
      sections.push({...extra,id,label:row?.label||'区間',...meter.rangeToTicks(data,n+1,end)});
      n=end;
    }
    return {bars,sections,focus,span};
  }
  function sectionMutation(project,session,workspace,command,variant,modelNotes=[]){
    const editor=root.MusicStudioEditor,locks=root.MusicStudioMeasureLocks,meter=root.MusicStudioMeterMap,model=root.MusicStudioAIComposition;
    const source=session.midiData,next=clone(source),before=editor.projectSectionsSnapshot(session,project);
    const cmd=clone(command),rewrite=cmd.action==='rewrite',first=cmd.first,last=cmd.last,count=source.editor.measureCount;
    if(![0,1].includes(variant))throw Error('候補を確認してください。');
    const key=model.parseKey(session.songHarmony?.key||project.musicalSettings?.key||'C');
    const scale=(key.mode==='minor'?[0,2,3,5,7,8,10]:[0,2,4,5,7,9,11]).map(pc=>(pc+key.pc)%12);
    const symbols=model.chordsForKey(key.label,variant?[6,4,1,5,2,6,4,5]:[4,5,3,6,2,5,1,1]);
    const reviewed=new Map((workspace.harmonyReview?.rows||[]).map(r=>[r.measure,r]));
    const role=sectionRole;
    const lead=source.tracks.find(t=>role(t)==='melody');
    let focus=first,span=last-first+1,sections=null;
    const changed=new Set(),generated=new Set(),tick=i=>meter.tickAtMeasure(next,i);
    const assignments=new Map();
    for(const record of project.syllableAssignments||[]){
      if(!Array.isArray(record.assignments))continue;
      if(!assignments.has(record.trackId))assignments.set(record.trackId,new Set());
      for(const row of record.assignments)assignments.get(record.trackId).add(row.noteId);
    }
    if(rewrite){
      if(![first,last].every(Number.isSafeInteger)||first<1||last>count||last<first)throw Error('部分再作曲の小節範囲を確認してください。');
      for(let n=first;n<=last;n++)generated.add(n);
    }else{
      const order=sectionOrder(source,before.items,cmd);
      ({focus,span,sections}=order);
      const {bars}=order;
      const firstChange=bars.findIndex((b,i)=>b.from!==i+1||b.copy);
      const stable=firstChange<0?bars.length:firstChange;
      if(stable<count){
        if(['tempoMap','keySignatureMap','timeSignatureMap','markers'].some(k=>source[k]?.some(e=>e.tick>=tick(stable+1)&&e.tick!==0))||
          source.tracks.some(t=>['controlChanges','programChanges','pitchBends','unsupportedEvents'].some(k=>t[k]?.some(e=>e.tick>=tick(stable+1)&&e.tick!==0)))||
          project.longWavAssets?.length||project.pcmMix?.assets?.length||
          (workspace.harmonyReview?.rows||[]).some(r=>r.measure>stable)||
          (workspace.sectionArrangements||[]).some(r=>r.range?.endMeasure>stable))
          throw Error('移動範囲に音声・固定設定・演奏情報があります。同期を保つため末尾への追加だけ利用できます。');
        if(source.editor.loopEnabled&&source.editor.loopEnd>tick(stable+1))throw Error('ループを解除してから区間を編集してください。');
      }
      const originalTicks=Array.from({length:count+1},(_,i)=>tick(i+1));
      const positions=new Map(bars.flatMap((bar,i)=>bar.from&&!bar.copy?[[bar.from,i+1]]:[]));
      for(const track of next.tracks){
        const notes=[],grouped=new Map();
        for(const note of track.notes){
          const oldBar=meter.positionAtTick(source,note.startTick).measure;
          const dest=positions.get(oldBar);
          if(oldBar>count)throw Error('曲の長さを超える音符があります。');
          if((!dest||dest!==oldBar)&&assignments.get(track.id)?.has(note.id))throw Error('歌詞のある音符は移動・削除できません。');
          if(!grouped.has(oldBar))grouped.set(oldBar,[]);
          grouped.get(oldBar).push(note);
        }
        for(const [i,bar] of bars.entries()){
          if(!bar.from)continue;
          const shift=tick(i+1)-originalTicks[bar.from-1];
          for(const note of grouped.get(bar.from)||[]){
            const n={...note,startTick:note.startTick+shift};
            if(bar.copy)n.id=id('section-copy',[track.id,note.id,i,source.sectionEditRevision||0]);
            if(Object.hasOwn(note,'endTick'))n.endTick=note.endTick+shift;
            if(n.startTick+n.durationTicks>tick(i+2)&&bars[i+1]?.from!==bar.from+1)
              throw Error('区間の境界で音符が伸びています。音の切れ目を選んでください。');
            notes.push(n);
          }
        }
        if(JSON.stringify(track.notes)!==JSON.stringify(notes)){track.notes=notes;changed.add(track.id)}
      }
      for(const [i,bar] of bars.entries())if(!bar.from)generated.add(i+1);
      next.sectionChords=bars.map((b,i)=>b.from?source.sectionChords?.[b.from-1]??null:symbols[(i+1-focus+8)%8]);
      next.editor.measureCount=bars.length;
      next.editor.editRange={startMeasure:focus,endMeasure:focus+span-1};
      next.totalTick=tick(bars.length+1);
    }
    const targets=next.tracks.filter(t=>{
      if(rewrite){
        if(cmd.target==='accompaniment')return t.id!==lead?.id;
        if(cmd.target?.startsWith('track:'))return t.id===cmd.target.slice(6);
        return role(t)===cmd.target;
      }
      return !!t.notes.length||t.id===lead?.id;
    });
    if(!targets.length||rewrite&&cmd.target!=='accompaniment'&&targets.length!==1)throw Error('対象の楽器を一つ選択してください。');
    for(const track of targets){
      const part=role(track),melody=track.id===lead?.id,drums=part==='drums',bass=part==='bass',protectedRanges=locks.protectedRanges(source,editor,track.id);
      const inLock=(a,b)=>protectedRanges.some(r=>r.startTick<b&&a<r.endTick);
      const generatedNotes=[],byBar=new Map(),preserve=new Set();
      let prior=null,index=0;
      for(const note of track.notes){
        const bar=meter.positionAtTick(next,note.startTick).measure;
        if(!generated.has(bar))continue;
        if(!byBar.has(bar))byBar.set(bar,[]);
        byBar.get(bar).push(note);
      }
      for(const bar of generated){
        const a=tick(bar),b=tick(bar+1),len=b-a,old=byBar.get(bar)||[];
        if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||len<16)throw Error('小節境界が整数tickになりません。');
        const reviewedRow=reviewed.get(bar);
        if(reviewedRow?.locked&&(reviewedRow.startTick!==a||reviewedRow.endTick!==b))throw Error('固定コードの小節位置を確認してください。');
        const symbol=reviewedRow?.symbol||next.sectionChords?.[bar-1];
        const chord=symbol?model.ensembleChords(symbol)[0]:null;
        const pcs=chord?.pcs||scale;
        const pick=(ideal,allowed,low,high)=>{
          const choices=Array.from({length:high-low+1},(_,i)=>low+i).filter(p=>allowed.includes(p%12));
          return choices.reduce((p,q)=>Math.abs(q-ideal)<Math.abs(p-ideal)?q:p);
        };
        const pitch=(original,i)=>{
          const motif=variant?[2,5,3,-2,0,3,-2,2]:[4,2,0,2,5,4,2,-1];
          const reference=modelNotes.length?modelNotes[index%modelNotes.length].pitch:original+motif[index%8];
          const ideal=prior===null?reference:Math.max(prior-5,Math.min(prior+5,reference));
          prior=pick(ideal,i===0?pcs:scale,Math.max(12,Math.min(54,original-4)),Math.min(127,Math.max(79,original+2)));
          index++;
          return prior;
        };
        const frozen=old.some(n=>n.locked||n.startTick+n.durationTicks>b)||inLock(a,b)||
          track.notes.some(n=>n.startTick<a&&n.startTick+n.durationTicks>a);
        if(frozen){for(const n of old)preserve.add(n.id);continue}
        if(old.length&&(melody||old.some(n=>assignments.get(track.id)?.has(n.id)))){
          // Keep lyric IDs and syllable timing. Existing ties, note lengths
          // and articulation remain intact through pitch-only substitutions.
          old.forEach((n,i)=>generatedNotes.push({...n,pitch:pitch(n.pitch,i),
            velocity:Math.min(127,n.velocity+(i?4:9))}));
          continue;
        }
        const rootPC=chord?.bass??chord?.root??key.pc;
        const pulse=(step,length,p,v)=>{
          const startTick=a+Math.round(len*step/16),endTick=Math.min(b,a+Math.round(len*(step+length)/16));
          generatedNotes.push({id:id('section-note',[track.id,bar,step,p,source.sectionEditRevision||0]),pitch:p,
            startTick,durationTicks:endTick-startTick,velocity:v,locked:false});
        };
        if(drums){
          for(const step of (variant?[0,3,8,11]:[0,6,8]))pulse(step,1,36,92);
          for(const step of [4,12])pulse(step,1,38,96);
          for(let i=0;i<16;i+=2)pulse(i,1,i===14&&bar%4===0?46:42,i%4?57:70);
        }else if(bass){
          const base=36+rootPC;
          // Keep the requested slash bass rather than stacking a fifth on it.
          const response=base+(!chord?7:chord.bass===undefined?model.fifthInterval(chord):0);
          for(const step of (variant?[0,3,6,10,14]:[0,4,8,11,14]))pulse(step,step===0?2.75:1.75,step===14?response:base,85);
        }else if(melody){
          const steps=variant?[0,3,6,8,10]:[0,2,6,10,12];
          steps.forEach((step,i)=>pulse(step,(steps[i+1]??15)-step-.2,pitch(66,i),i===0?95:83));
        }else{
          const tones=chord?.pcs||[scale[0],scale[2],scale[4]];
          for(const step of (variant?[0,6,10]:[0,4,10,14]))tones.forEach((pc,i)=>pulse(step,step>=14?1.75:3.5,48+pc+(i===2?12:0),step?64:77));
        }
      }
      if(!generatedNotes.length)continue;
      track.notes=track.notes.filter(note=>preserve.has(note.id)||!generated.has(meter.positionAtTick(next,note.startTick).measure))
        .concat(generatedNotes).sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);
      changed.add(track.id);
    }
    if(rewrite&&!changed.size)throw Error('変更できる小節がありません。ロックや境界を確認してください。');
    next.sectionEditRevision=(source.sectionEditRevision||0)+1;
    locks.validateEdit(source,next,editor);
    return {midi:next,sections,first:focus,last:focus+span-1,tracks:[...changed]};
  }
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
  root.MusicStudioAIWorkflow={sectionLabels,sectionInstruction,sectionMutation,VERSION,WORKSPACE_FORMAT,signature,projectSnapshot,createWorkspace,validateWorkspace,serializeWorkspace,parseWorkspace,createSafeContext,createEditRequest,localAdapter,localCostSummary,runLocalAdapter,subsetProposal,applyEdit,rejectEdit,newSongPlan,songForm,suggestNewSong,confirmNewSongPlan,createCandidateSet,decideCandidate,japaneseEditPlan,japaneseEditAdapter,syntheticPitchAdapter};
})(typeof window!=='undefined'?window:globalThis);
