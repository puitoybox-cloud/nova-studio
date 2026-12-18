/* MS-RESTART-02: shared, dependency-free MIDI note editing model. */
(function(root){
  'use strict';
  const ASSET_VERSION='1.4.32';
  const coordinatedData=new WeakSet(),failures=new WeakMap();
  function editFailureCount(session){return failures.get(session)||0}
  function snapTick(session,tick,resolution='1/16'){const value=Math.max(0,Number(tick)||0);if(resolution==='off')return Math.round(value);if(!session.coordinatedTimeline){const step=resolution==='measure'?measureTicks(session):session.midiData.ppq*4/Number(resolution.split('/')[1]);return Math.round(value/step)*step}const pos=meterPosition(session.midiData,value),step=resolution==='measure'?pos.ticksPerMeasure:session.midiData.ppq*4/Number(resolution.split('/')[1]),nearest=resolution==='measure'?(value-pos.measureStartTick<pos.measureEndTick-value?pos.measureStartTick:pos.measureEndTick):pos.measureStartTick+Math.round((value-pos.measureStartTick)/step)*step;return Math.round(Math.max(pos.measureStartTick,Math.min(pos.measureEndTick,nearest)))}
  function nextBeatTick(session,tick){const pos=meterPosition(session.midiData,tick);return Math.min(pos.measureEndTick,pos.measureStartTick+Math.ceil((tick-pos.measureStartTick)/pos.ticksPerBeat)*pos.ticksPerBeat)}
  function meterPosition(data,tick){return root.MusicStudioMeterMap.positionAtTick(data,Math.max(0,Math.round(tick)))}
  function measureStart(session,measure){return coordinatedData.has(session.midiData)?root.MusicStudioMeterMap.tickAtMeasure(session.midiData,measure):(measure-1)*measureTicks(session)}
  function protectedNote(session,track,note){return session.coordinatedTimeline===true?root.MusicStudioMeasureLocks.isProtected(session.midiData,root.MusicStudioEditor,track.id,note):isNoteLocked(note)}
  function enableCoordinatedTimeline(session){if(!root.MusicStudioMeterMap||root.MusicStudioMeasureLocks?.TRANSACTION_REVISION!==1)throw Error('coordinated-dependency-unavailable');root.MusicStudioMeterMap.createTimeline(session.midiData);root.MusicStudioMeasureLocks.readState(session.midiData,root.MusicStudioEditor);session.coordinatedTimeline=true;coordinatedData.add(session.midiData);coordinatedData.add(session.savedMidiData);return session}
  function createCoordinatedSession(project){const session=root.MusicStudioMeasureLocks.createSession(project,root.MusicStudioEditor);enableCoordinatedTimeline(session);const data=session.midiData,end=Math.max(Number(data.totalTick)||0,...data.tracks.flatMap(t=>t.notes.map(n=>n.startTick+n.durationTicks))),inferred=end?meterPosition(data,end-1).measure:4;data.editor.measureCount=Math.max(4,Number(project?.midiData?.editor?.measureCount)||4,inferred);session.savedMidiData=clone(data);coordinatedData.add(session.savedMidiData);return session}
  const PARTS={melody:{id:'melody',name:'Melody',channel:1,program:0,pitch:60},drums:{id:'drums',name:'Drums',channel:10,program:null,pitch:36},bass:{id:'bass',name:'Bass',channel:2,program:32,pitch:36}};
  const TRACK_TYPES=Object.freeze({MIDI_MELODIC:'midi-melodic',MIDI_DRUMS:'midi-drums',AUDIO:'audio',UNKNOWN:'unknown'});
  const TRACK_ROLES=Object.freeze({UNASSIGNED:'unassigned',MELODY:'melody',DRUMS:'drums',BASS:'bass',VOCAL:'vocal',PIANO:'piano',GUITAR:'guitar',STRINGS:'strings',SYNTH:'synth',FX:'fx',OTHER:'other'});
  const CORE_TRACK_SLOTS=Object.freeze({MELODY:'melody',DRUMS:'drums',BASS:'bass'});
  const ROLE_CARDINALITY=Object.freeze({
    unassigned:Object.freeze({maxExternalAssignments:null}),melody:Object.freeze({maxExternalAssignments:1}),drums:Object.freeze({maxExternalAssignments:1}),bass:Object.freeze({maxExternalAssignments:1}),
    vocal:Object.freeze({maxExternalAssignments:null}),piano:Object.freeze({maxExternalAssignments:null}),guitar:Object.freeze({maxExternalAssignments:null}),strings:Object.freeze({maxExternalAssignments:null}),synth:Object.freeze({maxExternalAssignments:null}),fx:Object.freeze({maxExternalAssignments:null}),other:Object.freeze({maxExternalAssignments:null})
  });
  const TRACK_TYPE_VALUES=Object.freeze(Object.values(TRACK_TYPES));
  const TRACK_ROLE_VALUES=Object.freeze(Object.values(TRACK_ROLES));
  const EMPTY_CAPABILITIES=Object.freeze({canEditNotes:false,canRecordMidi:false,canPlayMidi:false,supportsPitchCorrection:false,supportsDrumLabels:false,supportsPartialEdit:false});
  const clone=value=>JSON.parse(JSON.stringify(value));
  const int=(value,min,max,fallback)=>{const number=Math.round(Number(value));return Number.isFinite(number)&&number>=min&&number<=max?number:fallback};
  const id=()=>root.crypto?.randomUUID?.()||`note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,9)}`;
  function normalizeTempoMap(items=[],initialTempo=120){const initial=Number(initialTempo),bpm=Number.isFinite(initial)&&initial>=20&&initial<=400?initial:120,byTick=new Map();for(const item of Array.isArray(items)?items:[]){const tick=Math.round(Number(item?.tick)),value=Number(item?.bpm??(Number(item?.microsecondsPerQuarter)>0?60000000/Number(item.microsecondsPerQuarter):NaN));if(Number.isInteger(tick)&&tick>=0&&Number.isFinite(value)&&value>=20&&value<=400)byTick.set(tick,{...clone(item),tick,bpm:value,microsecondsPerQuarter:Math.round(60000000/value),track:Number.isInteger(Number(item?.track))?Number(item.track):0})}const zero=byTick.get(0)||{};byTick.set(0,{...zero,tick:0,bpm,microsecondsPerQuarter:Math.round(60000000/bpm),track:Number.isInteger(Number(zero.track))?Number(zero.track):0});return[...byTick.values()].sort((a,b)=>a.tick-b.tick)}
  function normalizeNote(note={},fallback={}){return{...clone(note),id:String(note.id||id()),pitch:int(note.pitch??note.note,0,127,fallback.pitch??60),startTick:int(note.startTick??note.start,0,0x0fffffff,fallback.startTick??0),durationTicks:int(note.durationTicks??note.duration,1,0x0fffffff,fallback.durationTicks??480),velocity:int(note.velocity,1,127,fallback.velocity??100)}}
  function isNoteLocked(note){return note?.locked===true}
  function editableNotes(notes=[]){return notes.filter(note=>!isNoteLocked(note))}
  function normalizeEditRange(range={},totalMeasures=1){const total=int(totalMeasures,1,10000,1),rawStart=Number(range?.startMeasure),rawEnd=Number(range?.endMeasure),start=Number.isFinite(rawStart)?Math.round(rawStart):1,end=Number.isFinite(rawEnd)?Math.round(rawEnd):start,clampedStart=Math.max(1,Math.min(total,start)),clampedEnd=Math.max(1,Math.min(total,end));return{startMeasure:Math.min(clampedStart,clampedEnd),endMeasure:Math.max(clampedStart,clampedEnd)}}
  function measureRangeToTicks(range={},midiData={}){if(coordinatedData.has(midiData)){const normalized=normalizeEditRange(range,midiData.editor?.measureCount||1),span=root.MusicStudioMeterMap.rangeToTicks(midiData,normalized.startMeasure,normalized.endMeasure);return{...span,measureTicks:span.endTick-span.startTick}}const ppq=int(midiData?.ppq,24,9600,480),signature=midiData?.timeSignature||{numerator:4,denominator:4},numerator=int(signature.numerator,1,16,4),denominator=[1,2,4,8,16,32].includes(Number(signature.denominator))?Number(signature.denominator):4,totalMeasures=int(midiData?.editor?.measureCount,1,10000,1),normalized=normalizeEditRange(range,totalMeasures),measureTicks=ppq*4/denominator*numerator;return{...normalized,startTick:(normalized.startMeasure-1)*measureTicks,endTick:normalized.endMeasure*measureTicks,measureTicks}}
  function partialRange(range,data){
    const bounds=measureRangeToTicks(range,data);
    if(range?.unit!=='ticks')return bounds;
    const first=measureRangeToTicks({startMeasure:bounds.startMeasure,endMeasure:bounds.startMeasure},data);
    const last=measureRangeToTicks({startMeasure:bounds.endMeasure,endMeasure:bounds.endMeasure},data);
    if(!Number.isSafeInteger(range.startTick)||!Number.isSafeInteger(range.endTick)||
       range.startTick<first.startTick||range.startTick>=first.endTick||
       range.endTick<=last.startTick||range.endTick>last.endTick||range.startTick>=range.endTick)return null;
    return {...bounds,startTick:range.startTick,endTick:range.endTick,unit:'ticks'};
  }
  function notesInRange(session,range=session?.midiData?.editor?.editRange,part,trackId){const track=trackId?getTrackById(session?.midiData?.tracks,trackId):arguments.length>=3?session?.midiData?.tracks?.find(item=>item.part===part):currentTrack(session),ticks=partialRange(range,session?.midiData||{});return ticks?(track?.notes||[]).filter(note=>note.startTick>=ticks.startTick&&note.startTick<ticks.endTick):[]}
  function editableNotesInRange(session,range=session?.midiData?.editor?.editRange,part,trackId){const notes=arguments.length>=3?notesInRange(session,range,part,trackId):notesInRange(session,range),track=trackId?getTrackById(session.midiData.tracks,trackId):currentTrack(session);return notes.filter(note=>!protectedNote(session,track,note))}
  function compareRequestNotes(a,b){return a.startTick-b.startTick||a.pitch-b.pitch||String(a.id).localeCompare(String(b.id))}
  function validatePartialEditRequest(session,request){
    const errors=[],track=getTrackById(session?.midiData?.tracks,request?.trackId),semanticPart=track?resolveCoreTrackRole(track):null;
    if(!track||request?.part!==(semanticPart||null)||resolveTrackCapabilities(track).supportsPartialEdit!==true)errors.push('track');
    const range=request?.range||{},ticks=partialRange(range,session?.midiData||{}),validRange=Boolean(ticks)&&Number.isFinite(range.startTick)&&Number.isFinite(range.endTick)&&range.startTick<range.endTick&&range.startMeasure===ticks.startMeasure&&range.endMeasure===ticks.endMeasure&&range.startTick===ticks.startTick&&range.endTick===ticks.endTick;
    if(!validRange)errors.push('range');
    const targetIds=Array.isArray(request?.targetNoteIds)?request.targetNoteIds:[],lockedIds=Array.isArray(request?.lockedNoteIds)?request.lockedNoteIds:[],requestNotes=Array.isArray(request?.notes)?request.notes:[];
    if(!Array.isArray(request?.targetNoteIds)||!Array.isArray(request?.lockedNoteIds)||!Array.isArray(request?.notes))errors.push('shape');
    const unique=(values)=>new Set(values).size===values.length;
    if(!unique(targetIds)||!unique(lockedIds)||!unique(requestNotes.map(note=>note?.id)))errors.push('duplicate');
    const overlap=targetIds.some(noteId=>lockedIds.includes(noteId));if(overlap)errors.push('overlap');
    if(track&&validRange){
      const inRange=notesInRange(session,range,request.part,request.trackId),byId=new Map(inRange.map(note=>[note.id,note])),expectedTargets=inRange.filter(note=>!protectedNote(session,track,note)).map(note=>note.id),expectedLocked=inRange.filter(note=>protectedNote(session,track,note)).map(note=>note.id),sameIds=(actual,expected)=>actual.length===expected.length&&actual.every(noteId=>expected.includes(noteId));
      if(!sameIds(targetIds,expectedTargets)||targetIds.some(noteId=>!byId.has(noteId)||protectedNote(session,track,byId.get(noteId))))errors.push('targets');
      if(!sameIds(lockedIds,expectedLocked)||lockedIds.some(noteId=>!byId.has(noteId)||!protectedNote(session,track,byId.get(noteId))))errors.push('locked');
      if(!sameIds(requestNotes.map(note=>note?.id),inRange.map(note=>note.id)))errors.push('notes');
    }
    if(request?.version!==1)errors.push('version');
    return{ok:errors.length===0,errors:[...new Set(errors)]}
  }
  function createPartialEditRequest(session,options={}){if(session.coordinatedTimeline)coordinatedData.add(session.midiData);
    const track=options.trackId?getTrackById(session?.midiData?.tracks,options.trackId):currentTrack(session),part=track?resolveCoreTrackRole(track):null;
    if(!track||resolveTrackCapabilities(track).supportsPartialEdit!==true)throw Error('Partial edit request requires a valid track.');
    const ticks=partialRange(options.range??session?.editRange??session?.midiData?.editor?.editRange,session.midiData);
    if(!ticks)throw Error('Invalid partial edit range.');
    const range={startMeasure:ticks.startMeasure,endMeasure:ticks.endMeasure,startTick:ticks.startTick,endTick:ticks.endTick,...(ticks.unit?{unit:ticks.unit}:{})},source=notesInRange(session,range,part,track.id);
    if(new Set(source.map(note=>note.id)).size!==source.length)throw Error('Partial edit request contains duplicate note IDs.');
    const notes=source.map(clone).sort(compareRequestNotes),request={version:1,trackId:String(track.id),part,range,targetNoteIds:notes.filter(note=>!protectedNote(session,track,note)).map(note=>note.id),lockedNoteIds:notes.filter(note=>protectedNote(session,track,note)).map(note=>note.id),notes},validation=validatePartialEditRequest(session,request);
    if(!validation.ok)throw Error(`Invalid partial edit request: ${validation.errors.join(', ')}`);
    return request
  }
  function validProposalNote(note,range){return Boolean(note)&&typeof note==='object'&&!Array.isArray(note)&&typeof note.id==='string'&&note.id.length>0&&Number.isInteger(note.pitch)&&note.pitch>=0&&note.pitch<=127&&Number.isInteger(note.startTick)&&note.startTick>=range.startTick&&note.startTick<range.endTick&&Number.isInteger(note.durationTicks)&&note.durationTicks>=1&&Number.isInteger(note.velocity)&&note.velocity>=1&&note.velocity<=127&&!isNoteLocked(note)}
  function validatePartialEditResult(request,result){
    const errors=[],range=request?.range||{},changes=result?.changes||{},updates=Array.isArray(changes.updates)?changes.updates:[],adds=Array.isArray(changes.adds)?changes.adds:[],deleteIds=Array.isArray(changes.deleteNoteIds)?changes.deleteNoteIds:[],targets=Array.isArray(request?.targetNoteIds)?request.targetNoteIds:[],locked=Array.isArray(request?.lockedNoteIds)?request.lockedNoteIds:[],requestNotes=Array.isArray(request?.notes)?request.notes:[],targetSet=new Set(targets),lockedSet=new Set(locked),noteById=new Map(requestNotes.map(note=>[note.id,note]));
    if(result?.version!==1||request?.version!==1)errors.push('version');
    if(!result||typeof result!=='object'||Array.isArray(result)||!result.request||typeof result.request!=='object'||!result.changes||typeof result.changes!=='object'||!Array.isArray(changes.updates)||!Array.isArray(changes.adds)||!Array.isArray(changes.deleteNoteIds))errors.push('shape');
    if(!(request?.part==null||PARTS[request.part])||result?.part!==request?.part||String(result?.trackId)!==String(request?.trackId))errors.push('track');
    const validRange=Number.isInteger(range.startMeasure)&&Number.isInteger(range.endMeasure)&&Number.isFinite(range.startTick)&&Number.isFinite(range.endTick)&&range.startTick<range.endTick;
    if(!validRange||JSON.stringify(result?.range)!==JSON.stringify(range))errors.push('range');
    if(JSON.stringify(result?.request)!==JSON.stringify(request))errors.push('request');
    const updateIds=updates.map(note=>note?.id),addIds=adds.map(note=>note?.id),unique=values=>new Set(values).size===values.length;
    if(!unique(targets)||!unique(locked)||!unique(requestNotes.map(note=>note?.id))||targets.some(noteId=>lockedSet.has(noteId)))errors.push('request');
    for(const noteId of targets){const note=noteById.get(noteId);if(!note||!validProposalNote(note,range))errors.push('request')}
    for(const noteId of locked){const note=noteById.get(noteId);if(!note||!isNoteLocked(note)||!Number.isInteger(note.startTick)||note.startTick<range.startTick||note.startTick>=range.endTick)errors.push('request')}
    if(!unique(updateIds)||!unique(deleteIds)||!unique(addIds)||addIds.some(noteId=>noteById.has(noteId)))errors.push('duplicate');
    if(updateIds.some(noteId=>deleteIds.includes(noteId)))errors.push('conflict');
    for(const note of updates){if(lockedSet.has(note?.id))errors.push('locked');if(!targetSet.has(note?.id))errors.push('target');if(!validProposalNote(note,range))errors.push('update')}
    for(const noteId of deleteIds){const note=noteById.get(noteId);if(lockedSet.has(noteId))errors.push('locked');if(!targetSet.has(noteId)||!note||!validProposalNote(note,range))errors.push('target')}
    for(const note of adds)if(!validProposalNote(note,range))errors.push('add');
    return{ok:errors.length===0,errors:[...new Set(errors)]}
  }
  function createPartialEditResult(request,proposals={}){
    if(!Array.isArray(proposals?.updates??[])||!Array.isArray(proposals?.adds??[])||!Array.isArray(proposals?.deleteNoteIds??[]))throw Error('Partial edit result proposals must be arrays.');
    const requestSnapshot=clone(request),range=clone(requestSnapshot?.range||{}),order=new Map((requestSnapshot?.notes||[]).map((note,index)=>[note.id,index])),updates=clone(proposals.updates||[]).sort(compareRequestNotes),adds=clone(proposals.adds||[]).sort(compareRequestNotes),deleteNoteIds=clone(proposals.deleteNoteIds||[]).sort((a,b)=>(order.get(a)??Number.MAX_SAFE_INTEGER)-(order.get(b)??Number.MAX_SAFE_INTEGER)||String(a).localeCompare(String(b))),result={version:1,trackId:String(requestSnapshot?.trackId??''),part:requestSnapshot?.part,range,request:requestSnapshot,changes:{updates,adds,deleteNoteIds}},validation=validatePartialEditResult(requestSnapshot,result);
    if(!validation.ok)throw Error(`Invalid partial edit result: ${validation.errors.join(', ')}`);
    return result
  }
  function partialEditAINote(note,locked=false){return{id:String(note.id),pitch:note.pitch,startTick:note.startTick,durationTicks:note.durationTicks,velocity:note.velocity,locked}}
  function partialEditAIContext(options={}){const source=options?.context;if(source==null)return{};if(!source||typeof source!=='object'||Array.isArray(source))throw Error('Partial edit AI context must be an object.');const context={};if(source.tempo!==undefined){if(!Number.isFinite(source.tempo)||source.tempo<=0)throw Error('Partial edit AI context tempo is invalid.');context.tempo=source.tempo}if(source.timeSignature!==undefined){const signature=source.timeSignature;if(!signature||typeof signature!=='object'||Array.isArray(signature)||!Number.isInteger(signature.numerator)||signature.numerator<1||!Number.isInteger(signature.denominator)||signature.denominator<1)throw Error('Partial edit AI context time signature is invalid.');context.timeSignature={numerator:signature.numerator,denominator:signature.denominator}}if(source.key!==undefined){if(typeof source.key!=='string')throw Error('Partial edit AI context key is invalid.');context.key=source.key}return context}
  function createPartialEditAIInput(request,options={}){const requestSnapshot=clone(request);createPartialEditResult(requestSnapshot,{updates:[],adds:[],deleteNoteIds:[]});const targets=new Set(requestSnapshot.targetNoteIds),locked=new Set(requestSnapshot.lockedNoteIds),notes=requestSnapshot.notes||[];return{version:1,trackId:String(requestSnapshot.trackId),part:requestSnapshot.part,range:clone(requestSnapshot.range),editableNotes:notes.filter(note=>targets.has(note.id)).map(note=>partialEditAINote(note,false)).sort(compareRequestNotes),lockedNotes:notes.filter(note=>locked.has(note.id)).map(note=>partialEditAINote(note,true)).sort(compareRequestNotes),context:partialEditAIContext(options)}}
  function validPartialEditAINote(note,range){return Boolean(note)&&typeof note==='object'&&!Array.isArray(note)&&typeof note.id==='string'&&note.id.length>0&&Number.isInteger(note.pitch)&&note.pitch>=0&&note.pitch<=127&&Number.isInteger(note.startTick)&&note.startTick>=range.startTick&&note.startTick<range.endTick&&Number.isInteger(note.durationTicks)&&note.durationTicks>=1&&Number.isInteger(note.velocity)&&note.velocity>=1&&note.velocity<=127}
  function partialEditAIProposal(request,output){const errors=[],range=request?.range||{},targets=new Set(request?.targetNoteIds||[]),locked=new Set(request?.lockedNoteIds||[]),requestNotes=new Map((request?.notes||[]).map(note=>[note.id,note])),shape=output&&typeof output==='object'&&!Array.isArray(output)&&output.version===1&&Array.isArray(output.updates)&&Array.isArray(output.adds)&&Array.isArray(output.deletes);if(!shape)errors.push('invalid-output');if(output?.part!==request?.part||String(output?.trackId??'')!==String(request?.trackId??''))errors.push('invalid-track');if(JSON.stringify(output?.range)!==JSON.stringify(range))errors.push('invalid-range');const updates=shape?output.updates:[],adds=shape?output.adds:[],deletes=shape?output.deletes:[],updateIds=updates.map(note=>note?.id),addIds=adds.map(note=>note?.id),unique=values=>new Set(values).size===values.length;if(!unique(updateIds)||!unique(addIds)||!unique(deletes))errors.push('duplicate');if(updateIds.some(noteId=>deletes.includes(noteId)))errors.push('conflict');for(const note of updates){if(!validPartialEditAINote(note,range)){errors.push('invalid-note');continue}if(locked.has(note.id))errors.push('locked-target');else if(!targets.has(note.id))errors.push('unknown-target')}for(const noteId of deletes){if(typeof noteId!=='string'||!noteId){errors.push('invalid-note');continue}if(locked.has(noteId))errors.push('locked-target');else if(!targets.has(noteId))errors.push('unknown-target')}for(const note of adds){if(!validPartialEditAINote(note,range))errors.push('invalid-note');if(requestNotes.has(note?.id))errors.push('id-conflict')}const proposal={updates:updates.filter(note=>validPartialEditAINote(note,range)).map(note=>({...clone(requestNotes.get(note.id)||{}),id:note.id,pitch:note.pitch,startTick:note.startTick,durationTicks:note.durationTicks,velocity:note.velocity})),adds:adds.filter(note=>validPartialEditAINote(note,range)).map(note=>({id:note.id,pitch:note.pitch,startTick:note.startTick,durationTicks:note.durationTicks,velocity:note.velocity})),deleteNoteIds:deletes.filter(noteId=>typeof noteId==='string')};if(!errors.length){try{return{errors:[],proposal:clone(createPartialEditResult(request,proposal).changes)}}catch(_){errors.push('invalid-output')}}return{errors:[...new Set(errors)],proposal:null}}
  function validatePartialEditAIOutput(request,output){try{const requestSnapshot=clone(request),outputSnapshot=clone(output);createPartialEditResult(requestSnapshot,{updates:[],adds:[],deleteNoteIds:[]});const parsed=partialEditAIProposal(requestSnapshot,outputSnapshot);return{ok:parsed.errors.length===0,errors:clone(parsed.errors)}}catch(_){return{ok:false,errors:['invalid-output']}}}
  function parsePartialEditAIOutput(request,output){const validation=validatePartialEditAIOutput(request,output);if(!validation.ok){const error=Error(`Invalid partial edit AI output: ${validation.errors.join(', ')}`);error.code='invalid-output';error.errors=clone(validation.errors);throw error}return partialEditAIProposal(clone(request),clone(output)).proposal}
  const PARTIAL_EDIT_INTENTS=['brighter','darker','more-energy','less-energy','smoother','simpler'];
  const PARTIAL_EDIT_CONSTRAINTS=['edit-only-editable-notes','do-not-modify-locked-notes','remain-inside-range','remain-on-target-track','return-structured-changes-only'];
  function plainObject(value){if(!value||Object.prototype.toString.call(value)!=='[object Object]')return false;const prototype=Object.getPrototypeOf(value);return prototype===null||prototype?.constructor?.name==='Object'}
  function validatePartialEditInstruction(instruction){
    try{
      const errors=[],keys=['version','operation','intent','strength','preserve','text'],value=clone(instruction);
      if(!plainObject(instruction))errors.push('shape');
      if(value?.version!==1)errors.push('version');
      if(value?.operation!=='modify')errors.push('operation');
      if(!PARTIAL_EDIT_INTENTS.includes(value?.intent))errors.push('intent');
      if(!Number.isFinite(value?.strength)||value.strength<0||value.strength>1)errors.push('strength');
      if(!plainObject(value?.preserve)||Object.keys(value.preserve).some(key=>!['rhythm','contour','timing','density'].includes(key))||Object.values(value.preserve||{}).some(item=>typeof item!=='boolean'))errors.push('preserve');
      if(value?.text!==undefined&&(typeof value.text!=='string'||value.text.length<1||value.text.length>200||/[\u0000-\u001f\u007f]/.test(value.text)))errors.push('text');
      if(plainObject(value)&&Object.keys(value).some(key=>!keys.includes(key)))errors.push('unknown-field');
      return{ok:errors.length===0,errors:[...new Set(errors)]}
    }catch(_){return{ok:false,errors:['shape']}}
  }
  function createPartialEditInstruction(input={}){
    if(!plainObject(input))throw Error('Partial edit instruction input must be a plain object.');
    const preserveSource=input.preserve??{};
    if(!plainObject(preserveSource))throw Error('Partial edit instruction preserve must be a plain object.');
    const preserve={};for(const key of ['rhythm','contour','timing','density'])if(preserveSource[key]!==undefined)preserve[key]=preserveSource[key];
    const instruction={version:1,operation:input.operation??'modify',intent:input.intent,strength:input.strength??0.5,preserve};
    if(input.text!==undefined)instruction.text=typeof input.text==='string'?input.text.trim():input.text;
    const validation=validatePartialEditInstruction(instruction);if(!validation.ok)throw Error(`Invalid partial edit instruction: ${validation.errors.join(', ')}`);return clone(instruction)
  }
  function createPartialEditPromptContext(request,aiInput,instruction){
    const requestSnapshot=clone(request),inputSnapshot=clone(aiInput),instructionSnapshot=clone(instruction),instructionValidation=validatePartialEditInstruction(instructionSnapshot);
    if(!instructionValidation.ok)throw Error(`Invalid partial edit instruction: ${instructionValidation.errors.join(', ')}`);
    const expectedInput=createPartialEditAIInput(requestSnapshot,{context:inputSnapshot?.context});
    if(JSON.stringify(inputSnapshot)!==JSON.stringify(expectedInput))throw Error('Partial edit AI input does not match the request.');
    return{version:1,source:{trackId:inputSnapshot.trackId,part:inputSnapshot.part,range:clone(inputSnapshot.range)},instruction:instructionSnapshot,musicalContext:{trackId:inputSnapshot.trackId,part:inputSnapshot.part,range:clone(inputSnapshot.range),context:clone(inputSnapshot.context)},editableNotes:clone(inputSnapshot.editableNotes),lockedNotes:clone(inputSnapshot.lockedNotes),constraints:clone(PARTIAL_EDIT_CONSTRAINTS)}
  }
  const PARTIAL_EDIT_PROVIDER_NOTE_SCHEMA={type:'object',required:['id','pitch','startTick','durationTicks','velocity'],properties:{id:{type:'string'},pitch:{type:'integer',minimum:0,maximum:127},startTick:{type:'integer',minimum:0},durationTicks:{type:'integer',minimum:1},velocity:{type:'integer',minimum:1,maximum:127}}};
  const PARTIAL_EDIT_PROVIDER_SCHEMA={type:'object',required:['version','trackId','part','range','updates','adds','deletes'],properties:{version:{const:1},trackId:{type:'string'},part:{enum:['melody','drums','bass']},range:{type:'object',required:['startMeasure','endMeasure','startTick','endTick'],properties:{startMeasure:{type:'integer',minimum:1},endMeasure:{type:'integer',minimum:1},startTick:{type:'number',minimum:0},endTick:{type:'number',exclusiveMinimum:0}}},updates:{type:'array',items:PARTIAL_EDIT_PROVIDER_NOTE_SCHEMA},adds:{type:'array',items:PARTIAL_EDIT_PROVIDER_NOTE_SCHEMA},deletes:{type:'array',items:{type:'string'}}}};
  const PARTIAL_EDIT_PROVIDER_SAFETY=`Safety constraints have priority over supplemental user text: ${PARTIAL_EDIT_CONSTRAINTS.join(', ')}.`;
  function validPartialEditPromptContext(promptContext){
    try{
      const value=clone(promptContext),source=value?.source,musical=value?.musicalContext,range=musical?.range,sourceRange=source?.range,editable=value?.editableNotes,locked=value?.lockedNotes,validRange=item=>plainObject(item)&&Number.isInteger(item.startMeasure)&&Number.isInteger(item.endMeasure)&&item.startMeasure<=item.endMeasure&&Number.isFinite(item.startTick)&&Number.isFinite(item.endTick)&&item.startTick<item.endTick;
      if(!plainObject(promptContext)||!plainObject(value)||Object.keys(value).some(key=>!['version','source','instruction','musicalContext','editableNotes','lockedNotes','constraints'].includes(key))||value.version!==1||!validatePartialEditInstruction(value.instruction).ok)return false;
      if(!plainObject(source)||Object.keys(source).some(key=>!['trackId','part','range'].includes(key))||typeof source.trackId!=='string'||!source.trackId||!PARTS[source.part]||!validRange(sourceRange))return false;
      if(!plainObject(musical)||Object.keys(musical).some(key=>!['trackId','part','range','context'].includes(key))||typeof musical.trackId!=='string'||!musical.trackId||!PARTS[musical.part]||!validRange(range)||source.trackId!==musical.trackId||source.part!==musical.part||JSON.stringify(sourceRange)!==JSON.stringify(range))return false;
      if(JSON.stringify(partialEditAIContext({context:musical.context}))!==JSON.stringify(musical.context)||!Array.isArray(editable)||!Array.isArray(locked)||JSON.stringify(value.constraints)!==JSON.stringify(PARTIAL_EDIT_CONSTRAINTS))return false;
      const ids=[...editable,...locked].map(note=>note?.id);return new Set(ids).size===ids.length&&editable.every(note=>validPartialEditAINote(note,range)&&note.locked===false)&&locked.every(note=>validPartialEditAINote(note,range)&&note.locked===true)
    }catch(_){return false}
  }
  function partialEditProviderContent(promptContext){return JSON.stringify({instruction:clone(promptContext.instruction),musicalContext:clone(promptContext.musicalContext),editableNotes:clone(promptContext.editableNotes),lockedNotes:clone(promptContext.lockedNotes)})}
  function createPartialEditProviderPayload(provider,promptContext){
    if(!['openai','gemini'].includes(provider))throw Error('Unsupported partial edit provider.');
    const contextSnapshot=clone(promptContext);if(!validPartialEditPromptContext(contextSnapshot))throw Error('Invalid partial edit Prompt Context.');const content=partialEditProviderContent(contextSnapshot),schema=clone(PARTIAL_EDIT_PROVIDER_SCHEMA);
    const payload=provider==='openai'?{version:1,provider,messages:[{role:'system',content:PARTIAL_EDIT_PROVIDER_SAFETY},{role:'user',content}],structuredOutput:{name:'partial_edit_changes',schema}}:{version:1,provider,systemInstruction:{parts:[{text:PARTIAL_EDIT_PROVIDER_SAFETY}]},contents:[{role:'user',parts:[{text:content}]}],generationConfig:{responseMimeType:'application/json',responseSchema:schema}};
    const validation=validatePartialEditProviderPayload(provider,payload);if(!validation.ok)throw Error(`Invalid partial edit provider payload: ${validation.errors.join(', ')}`);return clone(payload)
  }
  function validatePartialEditProviderPayload(provider,payload){
    try{
      const errors=[],value=clone(payload);if(!['openai','gemini'].includes(provider)){errors.push('provider');return{ok:false,errors}}
      if(!plainObject(payload)||value?.version!==1||value?.provider!==provider)errors.push('shape');
      let safety,content,schema;
      if(provider==='openai'){if(!Array.isArray(value?.messages)||value.messages.length!==2||value.messages[0]?.role!=='system'||value.messages[1]?.role!=='user'||!plainObject(value?.structuredOutput)||value.structuredOutput.name!=='partial_edit_changes')errors.push('shape');safety=value?.messages?.[0]?.content;content=value?.messages?.[1]?.content;schema=value?.structuredOutput?.schema}
      else{if(!Array.isArray(value?.systemInstruction?.parts)||value.systemInstruction.parts.length!==1||!Array.isArray(value?.contents)||value.contents.length!==1||value.contents[0]?.role!=='user'||!Array.isArray(value.contents[0]?.parts)||value.contents[0].parts.length!==1||value?.generationConfig?.responseMimeType!=='application/json')errors.push('shape');safety=value?.systemInstruction?.parts?.[0]?.text;content=value?.contents?.[0]?.parts?.[0]?.text;schema=value?.generationConfig?.responseSchema}
      if(safety!==PARTIAL_EDIT_PROVIDER_SAFETY)errors.push('constraints');
      if(JSON.stringify(schema)!==JSON.stringify(PARTIAL_EDIT_PROVIDER_SCHEMA))errors.push('schema');
      try{const parsed=JSON.parse(content);if(!plainObject(parsed)||!plainObject(parsed.instruction)||!plainObject(parsed.musicalContext)||!Array.isArray(parsed.editableNotes)||!Array.isArray(parsed.lockedNotes))errors.push('content')}catch(_){errors.push('content')}
      return{ok:errors.length===0,errors:[...new Set(errors)]}
    }catch(_){return{ok:false,errors:['shape']}}
  }
  const PARTIAL_EDIT_EXECUTION_ERRORS=['provider-error','timeout','empty-response','malformed-response','provider-mismatch','invalid-output'];
  const PARTIAL_EDIT_EXECUTION_MESSAGES={
    'provider-error':'The provider did not return a usable result.',timeout:'The provider operation timed out.','empty-response':'The provider response was empty.','malformed-response':'The provider response could not be read safely.','provider-mismatch':'The response provider did not match the requested provider.','invalid-output':'The provider output did not match the partial edit output contract.'
  };
  function validProviderField(value){return typeof value==='string'&&value.length>=1&&value.length<=200&&/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*|\[[0-9]+\])*$/.test(value)}
  function validOpenAIProviderType(value){return value==='invalid_request_error'}
  function validOpenAIProviderParam(value){return validProviderField(value)&&/^(?:model|input|text|store)(?:\.|\[|$)/.test(value)}
  function validProviderRequestId(value){return typeof value==='string'&&value.length<=200&&/^req_[A-Za-z0-9_-]+$/.test(value)}
  function partialEditExecutionError(provider,code,diagnostic){
    const error={code,message:PARTIAL_EDIT_EXECUTION_MESSAGES[code]};
    if(Number.isInteger(diagnostic?.httpStatus)&&diagnostic.httpStatus>=100&&diagnostic.httpStatus<=599)error.httpStatus=diagnostic.httpStatus;
    if(['INVALID_ARGUMENT','FAILED_PRECONDITION','PERMISSION_DENIED','UNAUTHENTICATED','NOT_FOUND','RESOURCE_EXHAUSTED','INTERNAL','UNAVAILABLE'].includes(diagnostic?.providerStatus))error.providerStatus=diagnostic.providerStatus;
    if(['request-invalid','provider-precondition-failure','authentication-failure','permission-failure','model-unavailable','rate-limit','provider-server-error','provider-error'].includes(diagnostic?.category))error.category=diagnostic.category;
    if(validProviderField(diagnostic?.providerField))error.providerField=diagnostic.providerField;
    if(validOpenAIProviderType(diagnostic?.providerType))error.providerType=diagnostic.providerType;
    if(validOpenAIProviderParam(diagnostic?.providerParam))error.providerParam=diagnostic.providerParam;
    if(validProviderRequestId(diagnostic?.requestId))error.requestId=diagnostic.requestId;
    return{version:1,provider,status:'error',output:null,error}
  }
  function validPartialEditExecutionOutput(output){
    const range=output?.range;return plainObject(output)&&output.version===1&&typeof output.trackId==='string'&&output.trackId.length>0&&PARTS[output.part]&&plainObject(range)&&Number.isInteger(range.startMeasure)&&Number.isInteger(range.endMeasure)&&range.startMeasure<=range.endMeasure&&Number.isFinite(range.startTick)&&Number.isFinite(range.endTick)&&range.startTick<range.endTick&&Array.isArray(output.updates)&&Array.isArray(output.adds)&&Array.isArray(output.deletes)&&output.updates.every(note=>validPartialEditAINote(note,range))&&output.adds.every(note=>validPartialEditAINote(note,range))&&output.deletes.every(noteId=>typeof noteId==='string'&&noteId.length>0)
  }
  function partialEditExecutionNote(note){return{id:note.id,pitch:note.pitch,startTick:note.startTick,durationTicks:note.durationTicks,velocity:note.velocity}}
  function partialEditExecutionOutput(output){return{version:1,trackId:String(output.trackId),part:output.part,range:clone(output.range),updates:output.updates.map(partialEditExecutionNote),adds:output.adds.map(partialEditExecutionNote),deletes:clone(output.deletes)}}
  function createPartialEditProviderExecutionResult(provider,response){
    if(!['openai','gemini'].includes(provider))throw Error('Unsupported partial edit provider.');
    if(response==null||(typeof response==='string'&&!response.trim()))return partialEditExecutionError(provider,'empty-response');
    let wrapper=response,direct=false;
    if(typeof response==='string'){try{wrapper=JSON.parse(response);direct=true}catch(_){return partialEditExecutionError(provider,'malformed-response')}}
    if(!plainObject(wrapper))return partialEditExecutionError(provider,'malformed-response');
    if(wrapper.provider!==undefined&&wrapper.provider!==provider)return partialEditExecutionError(provider,'provider-mismatch');
    if(!direct&&wrapper.error!==undefined){if(!plainObject(wrapper.error))return partialEditExecutionError(provider,'malformed-response');return partialEditExecutionError(provider,wrapper.error.code==='timeout'?'timeout':'provider-error',wrapper.error)}
    let output=direct?wrapper:provider==='openai'?wrapper.output:wrapper.content;
    if(output==null||(typeof output==='string'&&!output.trim()))return partialEditExecutionError(provider,'empty-response');
    if(typeof output==='string'){try{output=JSON.parse(output)}catch(_){return partialEditExecutionError(provider,'malformed-response')}}
    if(!plainObject(output))return partialEditExecutionError(provider,'malformed-response');
    if(!validPartialEditExecutionOutput(output))return partialEditExecutionError(provider,'invalid-output');
    return{version:1,provider,status:'success',output:partialEditExecutionOutput(output),error:null}
  }
  function validatePartialEditProviderExecutionResult(result){
    try{
      const value=clone(result),errors=[],keys=['version','provider','status','output','error'];
      if(!plainObject(result)||Object.keys(value).some(key=>!keys.includes(key))||value.version!==1||!['openai','gemini'].includes(value.provider)||!['success','error'].includes(value.status))errors.push('shape');
      if(value.status==='success'){if(!validPartialEditExecutionOutput(value.output)||value.error!==null)errors.push('success')}
      else if(value.status==='error'){if(value.output!==null||!plainObject(value.error)||Object.keys(value.error).some(key=>!['code','message','httpStatus','providerStatus','category','providerField','providerType','providerParam','requestId'].includes(key))||!PARTIAL_EDIT_EXECUTION_ERRORS.includes(value.error?.code)||typeof value.error?.message!=='string'||value.error.message.length<1||value.error.message.length>200||/[\u0000-\u001f\u007f]/.test(value.error.message)||value.error.httpStatus!==undefined&&(!Number.isInteger(value.error.httpStatus)||value.error.httpStatus<100||value.error.httpStatus>599)||value.error.providerStatus!==undefined&&!['INVALID_ARGUMENT','FAILED_PRECONDITION','PERMISSION_DENIED','UNAUTHENTICATED','NOT_FOUND','RESOURCE_EXHAUSTED','INTERNAL','UNAVAILABLE'].includes(value.error.providerStatus)||value.error.category!==undefined&&!['request-invalid','provider-precondition-failure','authentication-failure','permission-failure','model-unavailable','rate-limit','provider-server-error','provider-error'].includes(value.error.category)||value.error.providerField!==undefined&&!validProviderField(value.error.providerField)||value.error.providerType!==undefined&&!validOpenAIProviderType(value.error.providerType)||value.error.providerParam!==undefined&&!validOpenAIProviderParam(value.error.providerParam)||value.error.requestId!==undefined&&!validProviderRequestId(value.error.requestId))errors.push('error')}
      return{ok:errors.length===0,errors:[...new Set(errors)]}
    }catch(_){return{ok:false,errors:['shape']}}
  }
  function extractPartialEditProviderOutput(result){const validation=validatePartialEditProviderExecutionResult(result);if(!validation.ok||result?.status!=='success')throw Error('Partial edit provider execution result is not successful.');return clone(result.output)}
  function validatePartialEditProviderConfig(config){
    try{
      const value=clone(config),keys=['version','provider','model'],errors=[];
      if(!plainObject(config)||Object.keys(value).some(key=>!keys.includes(key))||value.version!==1)errors.push('shape');
      if(!['openai','gemini'].includes(value?.provider))errors.push('provider');
      if(typeof value?.model!=='string'||!value.model.trim()||value.model!==value.model.trim()||/[\u0000-\u001f\u007f]/.test(value.model))errors.push('model');
      return{ok:errors.length===0,errors:[...new Set(errors)]}
    }catch(_){return{ok:false,errors:['shape']}}
  }
  function createPartialEditProviderConfig(provider,options={}){
    if(!['openai','gemini'].includes(provider))throw Error('Unsupported partial edit provider.');
    if(!plainObject(options)||typeof options.apiKey!=='string'||!options.apiKey.trim())throw Error('Partial edit provider API key is required.');
    if(typeof options.model==='string'&&/[\u0000-\u001f\u007f]/.test(options.model))throw Error('Invalid partial edit provider config: model');
    const config={version:1,provider,model:typeof options.model==='string'?options.model.trim():options.model},validation=validatePartialEditProviderConfig(config);
    if(!validation.ok)throw Error(`Invalid partial edit provider config: ${validation.errors.join(', ')}`);return clone(config)
  }
  function geminiResponseSchema(schema){
    if(Array.isArray(schema))return schema.map(geminiResponseSchema);
    if(!plainObject(schema))return schema;
    const compatible={};
    for(const[key,value]of Object.entries(schema)){
      if(key==='exclusiveMinimum')continue;
      if(key==='const'){compatible.type=Number.isInteger(value)?'integer':typeof value;continue}
      compatible[key]=geminiResponseSchema(value)
    }
    if(compatible.type===undefined&&Array.isArray(compatible.enum)&&compatible.enum.length&&compatible.enum.every(value=>typeof value==='string'))compatible.type='string';
    return compatible
  }
  function openAIResponseSchema(schema,isRoot=true){
    if(Array.isArray(schema))return schema.map(value=>openAIResponseSchema(value,false));
    if(!plainObject(schema))return schema;
    const compatible={};for(const[key,value]of Object.entries(schema))compatible[key]=openAIResponseSchema(value,false);
    if(compatible.type==='object')compatible.additionalProperties=false;
    if(isRoot&&compatible.type==='object'&&plainObject(compatible.properties?.version)&&compatible.properties.version.const===1)compatible.properties.version={type:'integer',enum:[1]};
    if(isRoot&&compatible.type==='object'&&plainObject(compatible.properties?.part)&&Array.isArray(compatible.properties.part.enum)&&compatible.properties.part.enum.every(value=>typeof value==='string'))compatible.properties.part={type:'string',enum:clone(compatible.properties.part.enum)};
    return compatible
  }
  function partialEditProviderRequest(provider,payload,model){
    if(provider==='openai')return{url:'https://api.openai.com/v1/responses',headers:{'Content-Type':'application/json',Authorization:`Bearer ${model.apiKey}`},body:{model:model.name,input:clone(payload.messages),text:{format:{type:'json_schema',name:payload.structuredOutput.name,schema:openAIResponseSchema(payload.structuredOutput.schema),strict:true}},store:false}};
    const generationConfig={responseFormat:{text:{mimeType:'APPLICATION_JSON',schema:geminiResponseSchema(payload.generationConfig.responseSchema)}}};
    return{url:`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.name)}:generateContent`,headers:{'Content-Type':'application/json','x-goog-api-key':model.apiKey},body:{systemInstruction:clone(payload.systemInstruction),contents:clone(payload.contents),generationConfig}}
  }
  function partialEditHttpError(status,details={}){
    const{providerStatus,providerField,providerType,providerParam,requestId}=details;
    const categories={INVALID_ARGUMENT:'request-invalid',FAILED_PRECONDITION:'provider-precondition-failure',UNAUTHENTICATED:'authentication-failure',PERMISSION_DENIED:'permission-failure',NOT_FOUND:'model-unavailable',RESOURCE_EXHAUSTED:'rate-limit',INTERNAL:'provider-server-error',UNAVAILABLE:'provider-server-error'},category=categories[providerStatus]??(status===401?'authentication-failure':status===403?'permission-failure':status===404?'model-unavailable':status===429?'rate-limit':status>=500&&status<=599?'provider-server-error':'provider-error');
    const diagnostic={code:'provider-error',httpStatus:status,providerStatus,category};if(validProviderField(providerField))diagnostic.providerField=providerField;if(validOpenAIProviderType(providerType))diagnostic.providerType=providerType;if(validOpenAIProviderParam(providerParam))diagnostic.providerParam=providerParam;if(validProviderRequestId(requestId))diagnostic.requestId=requestId;return diagnostic
  }
  async function partialEditGeminiHttpError(response){
    let providerStatus,providerField;
    try{const parsed=JSON.parse(await response.text()),error=parsed?.error;if(plainObject(error)&&['INVALID_ARGUMENT','FAILED_PRECONDITION','PERMISSION_DENIED','UNAUTHENTICATED','NOT_FOUND','RESOURCE_EXHAUSTED','INTERNAL','UNAVAILABLE'].includes(error.status))providerStatus=error.status;if(plainObject(error)&&Array.isArray(error.details)){for(const detail of error.details){if(!plainObject(detail)||!['type.googleapis.com/google.rpc.BadRequest','https://type.googleapis.com/google.rpc.BadRequest'].includes(detail['@type'])||!Array.isArray(detail.fieldViolations))continue;providerField=detail.fieldViolations.find(violation=>plainObject(violation)&&validProviderField(violation.field))?.field;if(providerField)break}}}catch(_){}
    return partialEditHttpError(response.status,{providerStatus,providerField})
  }
  async function partialEditOpenAIHttpError(response){
    let providerType,providerParam,requestId;
    try{const value=response.headers?.get?.('x-request-id');if(validProviderRequestId(value))requestId=value}catch(_){}
    try{const parsed=JSON.parse(await response.text()),error=parsed?.error;if(plainObject(error)){if(validOpenAIProviderType(error.type))providerType=error.type;if(validOpenAIProviderParam(error.param))providerParam=error.param}}catch(_){}
    return partialEditHttpError(response.status,{providerType,providerParam,requestId})
  }
  function partialEditProviderResponse(provider,response){
    if(provider==='openai'){
      if(response?.error!=null)return{provider,error:{code:'provider-error'}};
      const outputText=typeof response?.output_text==='string'?response.output_text:(Array.isArray(response?.output)?response.output.flatMap(item=>Array.isArray(item?.content)?item.content:[]).find(item=>item?.type==='output_text'&&typeof item.text==='string')?.text:undefined);
      return{provider,output:outputText}
    }
    if(response?.error!=null)return{provider,error:{code:'provider-error'}};
    const parts=response?.candidates?.[0]?.content?.parts,content=Array.isArray(parts)?parts.filter(part=>typeof part?.text==='string').map(part=>part.text).join(''):undefined;
    return{provider,content}
  }
  async function executePartialEditProviderRequest(provider,payload,options={}){
    if(!['openai','gemini'].includes(provider))throw Error('Unsupported partial edit provider.');
    const validation=validatePartialEditProviderPayload(provider,payload);if(!validation.ok)throw Error(`Invalid partial edit provider payload: ${validation.errors.join(', ')}`);
    if(!plainObject(options)||typeof options.apiKey!=='string'||!options.apiKey.trim())throw Error('Partial edit provider API key is required.');
    let model=options.model;if(options.config!==undefined){const configValidation=validatePartialEditProviderConfig(options.config);if(!configValidation.ok)throw Error(`Invalid partial edit provider config: ${configValidation.errors.join(', ')}`);if(options.config.provider!==provider)throw Error('Partial edit provider config does not match the provider.');if(options.model!==undefined&&options.model!==options.config.model)throw Error('Partial edit provider model does not match the config.');model=options.config.model}
    if(typeof model!=='string'||!model.trim())throw Error('Partial edit provider model is required.');
    const fetcher=options.fetch??root.fetch,Controller=options.AbortController??root.AbortController;if(typeof fetcher!=='function'||typeof Controller!=='function')throw Error('Partial edit provider transport is unavailable.');
    const timeoutMs=Number.isFinite(options.timeoutMs)&&options.timeoutMs>0?Math.min(Math.round(options.timeoutMs),120000):30000,controller=new Controller(),timer=root.setTimeout(()=>controller.abort(),timeoutMs),request=partialEditProviderRequest(provider,payload,{apiKey:options.apiKey,name:model});
    const abort=()=>controller.abort();
    options.signal?.addEventListener('abort',abort,{once:true});
    try{
      if(options.signal?.aborted)return createPartialEditProviderExecutionResult(provider,{provider,error:{code:'provider-error'}});
      const response=await fetcher(request.url,{method:'POST',headers:request.headers,body:JSON.stringify(request.body),signal:controller.signal});
      if(!response||typeof response.ok!=='boolean'||typeof response.text!=='function')return createPartialEditProviderExecutionResult(provider,{provider,error:{code:'provider-error'}});
      if(!response.ok)return createPartialEditProviderExecutionResult(provider,{provider,error:provider==='gemini'?await partialEditGeminiHttpError(response):await partialEditOpenAIHttpError(response)});
      const text=await response.text();if(!text.trim())return createPartialEditProviderExecutionResult(provider,null);
      let parsed;try{parsed=JSON.parse(text)}catch(_){return createPartialEditProviderExecutionResult(provider,'{malformed')}
      return createPartialEditProviderExecutionResult(provider,partialEditProviderResponse(provider,parsed))
    }catch(error){return createPartialEditProviderExecutionResult(provider,{provider,error:{code:error?.name==='AbortError'||controller.signal?.aborted?'timeout':'provider-error'}})}
    finally{root.clearTimeout(timer);options.signal?.removeEventListener('abort',abort)}
  }
  function partialEditLiveSmokeResult(ok,provider,model,stage,code,diagnostic){const result={ok,provider,model};if(!ok){result.stage=stage;result.code=code;if(Number.isInteger(diagnostic?.httpStatus))result.httpStatus=diagnostic.httpStatus;if(typeof diagnostic?.providerStatus==='string')result.providerStatus=diagnostic.providerStatus;if(typeof diagnostic?.category==='string')result.category=diagnostic.category;if(validProviderField(diagnostic?.providerField))result.providerField=diagnostic.providerField;if(validOpenAIProviderType(diagnostic?.providerType))result.providerType=diagnostic.providerType;if(validOpenAIProviderParam(diagnostic?.providerParam))result.providerParam=diagnostic.providerParam;if(validProviderRequestId(diagnostic?.requestId))result.requestId=diagnostic.requestId}return result}
  async function runPartialEditLiveApiSmokeTest(input={},options={}){
    const config=input?.config,provider=['openai','gemini'].includes(config?.provider)?config.provider:null,model=typeof config?.model==='string'&&!/[\u0000-\u001f\u007f]/.test(config.model)?config.model:null;
    try{
      const configValidation=validatePartialEditProviderConfig(config);if(!configValidation.ok||typeof input?.apiKey!=='string'||!input.apiKey.trim())return partialEditLiveSmokeResult(false,provider,model,'config','invalid-input');
      const configSnapshot=clone(config),session=createSession({midiData:{editor:{measureCount:4,editRange:{startMeasure:1,endMeasure:1}},tracks:[{id:'smoke-melody',part:'melody',notes:[{id:'smoke-editable',pitch:60,startTick:0,durationTicks:120,velocity:80},{id:'smoke-locked',pitch:62,startTick:120,durationTicks:120,velocity:81,locked:true}]}]}}),request=createPartialEditRequest(session),aiInput=createPartialEditAIInput(request),instruction=createPartialEditInstruction({intent:'simpler',preserve:{rhythm:true,timing:true}}),promptContext=createPartialEditPromptContext(request,aiInput,instruction),payload=createPartialEditProviderPayload(configSnapshot.provider,promptContext),execution=await executePartialEditProviderRequest(configSnapshot.provider,payload,{config:configSnapshot,apiKey:input.apiKey,fetch:options.fetch,AbortController:options.AbortController,timeoutMs:options.timeoutMs});
      if(!validatePartialEditProviderExecutionResult(execution).ok||execution.status!=='success')return partialEditLiveSmokeResult(false,provider,model,'transport',execution?.error?.code||'provider-error',execution?.error);
      const output=extractPartialEditProviderOutput(execution),validation=validatePartialEditAIOutput(request,output);if(!validation.ok)return partialEditLiveSmokeResult(false,provider,model,'validation','invalid-output');
      const proposal=(options.parseOutput??parsePartialEditAIOutput)(request,output);createPartialEditResult(request,proposal);
      return partialEditLiveSmokeResult(true,provider,model)
    }catch(_){return partialEditLiveSmokeResult(false,provider,model,'parse','invalid-output')}
  }
  function partialEditPreviewSnapshot(request,result){
    const requestSnapshot=clone(request),resultSnapshot=clone(result),beforeNotes=clone(requestSnapshot?.notes||[]).sort(compareRequestNotes),afterById=new Map(beforeNotes.map(note=>[note.id,clone(note)])),changes=resultSnapshot?.changes||{};
    for(const note of changes.updates||[])afterById.set(note.id,clone(note));
    for(const noteId of changes.deleteNoteIds||[])afterById.delete(noteId);
    for(const note of changes.adds||[])afterById.set(note.id,clone(note));
    return{version:1,trackId:String(requestSnapshot?.trackId??''),part:requestSnapshot?.part,range:clone(requestSnapshot?.range||{}),request:requestSnapshot,result:resultSnapshot,beforeNotes,afterNotes:[...afterById.values()].sort(compareRequestNotes),summary:{updated:(changes.updates||[]).length,added:(changes.adds||[]).length,deleted:(changes.deleteNoteIds||[]).length,unchanged:beforeNotes.length-(changes.updates||[]).length-(changes.deleteNoteIds||[]).length}}
  }
  function validatePartialEditPreview(request,result,preview){
    const errors=[],resultValidation=validatePartialEditResult(request,result);
    if(!resultValidation.ok)errors.push('result');
    if(!preview||typeof preview!=='object'||Array.isArray(preview)||!Array.isArray(preview?.beforeNotes)||!Array.isArray(preview?.afterNotes)||!preview?.summary||typeof preview.summary!=='object'||Array.isArray(preview.summary))errors.push('shape');
    if(preview?.version!==1)errors.push('version');
    if(preview?.part!==request?.part||String(preview?.trackId)!==String(request?.trackId))errors.push('track');
    if(JSON.stringify(preview?.range)!==JSON.stringify(request?.range))errors.push('range');
    if(JSON.stringify(preview?.request)!==JSON.stringify(request))errors.push('request');
    if(JSON.stringify(preview?.result)!==JSON.stringify(result))errors.push('result');
    if(resultValidation.ok&&JSON.stringify(preview)!==JSON.stringify(partialEditPreviewSnapshot(request,result)))errors.push('preview');
    return{ok:errors.length===0,errors:[...new Set(errors)]}
  }
  function createPartialEditPreview(request,result){
    const resultValidation=validatePartialEditResult(request,result);
    if(!resultValidation.ok)throw Error(`Invalid partial edit result: ${resultValidation.errors.join(', ')}`);
    const preview=partialEditPreviewSnapshot(request,result),validation=validatePartialEditPreview(request,result,preview);
    if(!validation.ok)throw Error(`Invalid partial edit preview: ${validation.errors.join(', ')}`);
    return preview
  }
  function applyPartialEditPreview(session,request,result,preview){
    const requestValidation=validatePartialEditRequest(session,request);
    if(!requestValidation.ok)return{applied:false,reason:'stale-project',errors:clone(requestValidation.errors)};
    const resultValidation=validatePartialEditResult(request,result);
    if(!resultValidation.ok)return{applied:false,reason:'invalid-result',errors:clone(resultValidation.errors)};
    const previewValidation=validatePartialEditPreview(request,result,preview);
    if(!previewValidation.ok)return{applied:false,reason:'invalid-preview',errors:clone(previewValidation.errors)};
    const track=getTrackById(session?.midiData?.tracks,request.trackId),currentRange=measureRangeToTicks(session?.editRange??session?.midiData?.editor?.editRange,session?.midiData||{}),range=request.range;
    if(currentTrackId(session)!==request.trackId||!track||resolveTrackCapabilities(track).supportsPartialEdit!==true)return{applied:false,reason:'stale-track'};
    if(range.unit!=='ticks'&&(currentRange.startMeasure!==range.startMeasure||currentRange.endMeasure!==range.endMeasure||currentRange.startTick!==range.startTick||currentRange.endTick!==range.endTick))return{applied:false,reason:'stale-range'};
    const currentBefore=notesInRange(session,range,request.part,request.trackId).map(clone).sort(compareRequestNotes);
    if(JSON.stringify(currentBefore)!==JSON.stringify(preview.beforeNotes))return{applied:false,reason:'stale-project'};
    const addIds=new Set(result.changes.adds.map(note=>note.id));
    for(const item of session.midiData.tracks)for(const note of item.notes||[])if(addIds.has(note.id))return{applied:false,reason:'id-conflict'};
    const outside=(track.notes||[]).filter(note=>note.startTick<range.startTick||note.startTick>=range.endTick).map(clone),finalNotes=[...outside,...clone(preview.afterNotes)].sort(compareRequestNotes),summary={updated:preview.summary.updated,added:preview.summary.added,deleted:preview.summary.deleted};
    change(session,()=>{track.notes=finalNotes;const ids=new Set(finalNotes.map(note=>note.id));session.selectedNoteIds=(session.selectedNoteIds||[]).filter(noteId=>ids.has(noteId));session.selectedNoteId=ids.has(session.selectedNoteId)?session.selectedNoteId:(session.selectedNoteIds.at(-1)||null)});
    return{applied:true,trackId:String(track.id),summary}
  }
  function createPartialEditSession(request){
    if(!request||typeof request!=='object'||Array.isArray(request)||request.version!==1)throw Error('Partial edit session requires a valid request.');
    return{version:1,id:id(),status:'created',request:clone(request),result:null,preview:null}
  }
  function attachPartialEditResult(partialSession,result){
    if(!partialSession||partialSession.version!==1||!['created','result-ready'].includes(partialSession.status))return{attached:false,reason:'invalid-state'};
    const validation=validatePartialEditResult(partialSession.request,result);
    if(!validation.ok)return{attached:false,reason:'invalid-result',errors:clone(validation.errors)};
    partialSession.result=clone(result);partialSession.preview=null;partialSession.status='result-ready';return{attached:true,status:partialSession.status}
  }
  function attachPartialEditPreview(partialSession,preview){
    if(!partialSession||partialSession.version!==1||partialSession.status!=='result-ready'||!partialSession.result)return{attached:false,reason:'invalid-state'};
    const validation=validatePartialEditPreview(partialSession.request,partialSession.result,preview);
    if(!validation.ok)return{attached:false,reason:'invalid-preview',errors:clone(validation.errors)};
    partialSession.preview=clone(preview);partialSession.status='preview-ready';return{attached:true,status:partialSession.status}
  }
  function applyPartialEditSession(session,partialSession){
    if(!partialSession||partialSession.version!==1)return{applied:false,reason:'invalid-session'};
    if(partialSession.status==='applied')return{applied:false,reason:'already-applied'};
    if(partialSession.status==='cancelled')return{applied:false,reason:'cancelled'};
    if(partialSession.status!=='preview-ready'||!partialSession.result||!partialSession.preview)return{applied:false,reason:'invalid-state'};
    const response=applyPartialEditPreview(session,partialSession.request,partialSession.result,partialSession.preview);
    if(response.applied)partialSession.status='applied';
    return clone(response)
  }
  function cancelPartialEditSession(partialSession){
    if(!partialSession||partialSession.version!==1)return{cancelled:false,reason:'invalid-session'};
    if(partialSession.status==='applied')return{cancelled:false,reason:'already-applied'};
    if(partialSession.status==='cancelled')return{cancelled:false,reason:'already-cancelled'};
    partialSession.status='cancelled';return{cancelled:true,status:partialSession.status}
  }
  function setEditRange(session,range={}){const editor=session.midiData.editor||(session.midiData.editor={}),normalized=normalizeEditRange(range,editor.measureCount);editor.editRange=normalized;session.editRange=clone(normalized);updateDirty(session);return normalized}
  function normalizeTrack(track={},partId='melody'){const part=PARTS[partId]||PARTS.melody;return{...clone(track),id:String(track.id||part.id),part:part.id,name:String(track.name||part.name),channel:int(track.channel,1,16,part.channel),program:track.program==null?part.program:int(track.program,0,127,part.program),muted:track.muted===true,notes:(Array.isArray(track.notes)?track.notes:[]).map(note=>normalizeNote(note,{pitch:part.pitch}))}}
  function trackPart(track){const explicit=String(track?.part||'').toLowerCase();if(PARTS[explicit])return explicit;if(['unassigned',...Object.keys(PARTS)].includes(track?.roleAssignment))return null;const trackId=String(track?.id||'').toLowerCase();if(PARTS[trackId])return trackId;if(track?.channel===10||track?.drumCandidate)return'drums';const name=String(track?.name||'').toLowerCase();if(name.includes('bass')||name.includes('ベース'))return'bass';if(name.includes('drum')||name.includes('ドラム'))return'drums';const program=Number(track?.program);if(Number.isInteger(program)&&program>=32&&program<=39)return'bass';if(/melody|メロディ|lead|piano|vocal/.test(name))return'melody';return null}
  function resolveCoreTrackSlot(track){if(!track||typeof track!=='object')return null;if(Object.values(CORE_TRACK_SLOTS).includes(track.part))return track.part;return Object.values(CORE_TRACK_SLOTS).includes(track.id)?track.id:null}
  function resolveTrackRole(track){return TRACK_ROLE_VALUES.includes(track?.roleAssignment)?track.roleAssignment:(resolveCoreTrackSlot(track)||TRACK_ROLES.UNASSIGNED)}
  function resolveTrackType(track){
    if(TRACK_TYPE_VALUES.includes(track?.trackType))return track.trackType;
    const coreSlot=resolveCoreTrackSlot(track);if(coreSlot===CORE_TRACK_SLOTS.DRUMS)return TRACK_TYPES.MIDI_DRUMS;if(coreSlot)return TRACK_TYPES.MIDI_MELODIC;
    if(Number(track?.channel)===10||track?.drumCandidate===true)return TRACK_TYPES.MIDI_DRUMS;
    const channel=Number(track?.channel),hasMidiData=(Number.isInteger(channel)&&channel>=1&&channel<=16)||(Number.isInteger(Number(track?.program))&&track?.program!==null)||['notes','programChanges','controlChanges','pitchBends'].some(key=>Array.isArray(track?.[key]));
    return hasMidiData?TRACK_TYPES.MIDI_MELODIC:TRACK_TYPES.UNKNOWN
  }
  function resolveTrackDisplayName(track){return typeof track?.name==='string'&&track.name.length?track.name:''}
  function resolveTrackCapabilities(track){
    const coreSlot=resolveCoreTrackSlot(track),trackType=resolveTrackType(track);
    if(coreSlot)return Object.freeze({canEditNotes:true,canRecordMidi:true,canPlayMidi:true,supportsPitchCorrection:coreSlot===CORE_TRACK_SLOTS.MELODY,supportsDrumLabels:coreSlot===CORE_TRACK_SLOTS.DRUMS,supportsPartialEdit:true});
    if(trackType===TRACK_TYPES.MIDI_MELODIC||trackType===TRACK_TYPES.MIDI_DRUMS){const drumRole=resolveTrackRole(track)===TRACK_ROLES.DRUMS;return Object.freeze({canEditNotes:true,canRecordMidi:true,canPlayMidi:true,supportsPitchCorrection:trackType===TRACK_TYPES.MIDI_MELODIC&&!drumRole,supportsDrumLabels:trackType===TRACK_TYPES.MIDI_DRUMS||drumRole,supportsPartialEdit:true})}
    return EMPTY_CAPABILITIES
  }
  function normalizeTrackClassification(track={}){const normalized=track&&typeof track==='object'&&!Array.isArray(track)?clone(track):{};if(Object.prototype.hasOwnProperty.call(normalized,'trackType')&&!TRACK_TYPE_VALUES.includes(normalized.trackType))delete normalized.trackType;return normalized}
  function resolveCoreTrackRole(track){const explicit=typeof track?.part==='string'?track.part.toLowerCase():'';if(PARTS[explicit])return explicit;const trackId=typeof track?.id==='string'?track.id.toLowerCase():'';return PARTS[trackId]?trackId:null}
  function isCoreTrack(track){return resolveCoreTrackRole(track)!==null}
  function isKnownTrack(track){return isCoreTrack(track)}
  function isDrumTrack(track){return trackPart(track)==='drums'}
  function getTrackById(tracks,id){if(typeof id!=='string'||id.trim()==='')return null;return(Array.isArray(tracks)?tracks:[]).find(track=>track?.id===id)||null}
  function validateTrackRegistry(tracks=[]){
    const source=Array.isArray(tracks)?tracks:[],issues=[],firstIndexById=new Map();
    source.forEach((track,index)=>{
      const trackId=track?.id;
      if(typeof trackId!=='string'){issues.push({type:'invalid-id',reason:trackId==null?'missing':'non-string',index,id:trackId??null});return}
      if(trackId.trim()===''){issues.push({type:'invalid-id',reason:'blank',index,id:trackId});return}
      if(firstIndexById.has(trackId))issues.push({type:'duplicate-id',id:trackId,firstIndex:firstIndexById.get(trackId),index});
      else firstIndexById.set(trackId,index)
    });
    return{ok:issues.length===0,issues,duplicateIds:[...new Set(issues.filter(issue=>issue.type==='duplicate-id').map(issue=>issue.id))],invalidIndexes:issues.filter(issue=>issue.type==='invalid-id').map(issue=>issue.index)}
  }
  function createTrackRegistry(input=[]){
    const source=Array.isArray(input)?input:Array.isArray(input?.tracks)?input.tracks:[],tracks=Object.freeze(source.slice()),validation=validateTrackRegistry(source);
    return Object.freeze({tracks,validation,getTrackById:id=>getTrackById(tracks,id)})
  }
  function resolveEditorTrack(session,trackId=session?.selectedTrackId){return getTrackById(session?.midiData?.tracks,trackId)}
  function currentTrackId(session){return resolveEditorTrack(session)?.id||session?.midiData?.tracks?.find(track=>track.part===session?.part)?.id||null}
  function createEditorContext(session,targetTrackId=currentTrackId(session)){
    const track=resolveEditorTrack(session,targetTrackId);if(!track)return null;
    const selectedId=currentTrackId(session),corePartAlias=resolveCoreTrackRole(track);
    return Object.freeze({targetTrackId:track.id,currentTrackId:track.id,selectedTrackId:selectedId,corePartAlias,trackRole:resolveTrackRole(track),trackType:resolveTrackType(track)})
  }
  function validateEditorContext(session,context,{requireSelected=true}={}){
    const targetTrackId=context?.targetTrackId,track=resolveEditorTrack(session,targetTrackId),selectedId=currentTrackId(session),errors=[];
    if(typeof targetTrackId!=='string'||!targetTrackId||!track||track.id!==targetTrackId)errors.push('target-track');
    if(context?.currentTrackId!==targetTrackId)errors.push('context-track');
    if(requireSelected&&selectedId!==targetTrackId)errors.push('stale-selection');
    return{ok:errors.length===0,errors,track:errors.includes('target-track')?null:track}
  }
  const EXTERNAL_TRACK_ROLES=['unassigned',...Object.keys(PARTS)];
  function externalReviewTracks(input=[]){const source=Array.isArray(input)?input:Array.isArray(input?.tracks)?input.tracks:[];return source.filter(track=>!track?.part&&EXTERNAL_TRACK_ROLES.includes(track?.roleAssignment)).map(track=>({id:String(track.id),name:String(track.name||'Untitled Track'),channel:Number(track.channel)||null,program:Number.isInteger(Number(track.program))?Number(track.program):null,noteCount:Array.isArray(track.notes)?track.notes.length:0,roleAssignment:track.roleAssignment}))}
  function validateExternalTrackAssignments(input=[],assignments={}){const source=Array.isArray(input)?input:Array.isArray(input?.tracks)?input.tracks:[],registry=validateTrackRegistry(source),review=externalReviewTracks(source),byId=new Map(review.map(track=>[track.id,track])),errors=[];if(!registry.ok)errors.push('invalid-track-registry');if(!assignments||typeof assignments!=='object'||Array.isArray(assignments))errors.push('invalid-assignments');const entries=assignments&&typeof assignments==='object'&&!Array.isArray(assignments)?Object.entries(assignments):[];for(const[trackId,role]of entries){if(!byId.has(trackId))errors.push('invalid-track');if(!EXTERNAL_TRACK_ROLES.includes(role))errors.push('invalid-role')}const roles=new Map();for(const track of review){const role=Object.prototype.hasOwnProperty.call(assignments||{},track.id)?assignments[track.id]:track.roleAssignment;if(role==='unassigned')continue;if(roles.has(role))errors.push('duplicate-role');else roles.set(role,track.id)}return{ok:errors.length===0,errors:[...new Set(errors)]}}
  function applyExternalTrackAssignments(session,assignments={}){const validation=validateExternalTrackAssignments(session?.midiData?.tracks,assignments);if(!validation.ok)return{applied:false,errors:validation.errors};const before=externalReviewTracks(session.midiData.tracks),requested=Object.entries(assignments),changed=requested.filter(([trackId,role])=>before.find(track=>track.id===trackId)?.roleAssignment!==role).length;if(!changed)return{applied:true,changed:0,tracks:before};change(session,()=>{for(const[trackId,role]of requested)getTrackById(session.midiData.tracks,trackId).roleAssignment=role});return{applied:true,changed,tracks:externalReviewTracks(session.midiData.tracks)}}
  function safeMeasures(value){return Array.isArray(value)?[...new Set(value.filter(measure=>Number.isInteger(measure)&&measure>=1))].sort((a,b)=>a-b):[]}
  function partState(editor={},part='melody'){const saved=editor.parts?.[part]||{},legacy=part==='melody'?editor:{};return{selectedMeasures:safeMeasures(saved.selectedMeasures??legacy.selectedMeasures),lockedMeasures:safeMeasures(saved.lockedMeasures??legacy.lockedMeasures),regenerationRequest:(saved.regenerationRequest??legacy.regenerationRequest)?clone(saved.regenerationRequest??legacy.regenerationRequest):null,generationSettings:clone(saved.generationSettings||{})}}
  function trackState(editor={},trackId,corePartAlias=null){const saved=trackId&&editor.trackStates?.[trackId],legacy=corePartAlias?partState(editor,corePartAlias):{};return{selectedMeasures:safeMeasures(saved?.selectedMeasures??legacy.selectedMeasures),lockedMeasures:safeMeasures(saved?.lockedMeasures??legacy.lockedMeasures),regenerationRequest:(saved?.regenerationRequest??legacy.regenerationRequest)?clone(saved?.regenerationRequest??legacy.regenerationRequest):null,generationSettings:clone(saved?.generationSettings??legacy.generationSettings??{})}}
  function normalizeMidiData(input={},project={}){const ppq=int(input?.ppq,24,9600,480),signature=input?.timeSignature||project?.musicalSettings?.timeSignature||{numerator:4,denominator:4},normalizedSignature={numerator:int(signature.numerator,1,16,4),denominator:[1,2,4,8,16,32].includes(Number(signature.denominator))?Number(signature.denominator):4},source=Array.isArray(input?.tracks)?input.tracks:[],tracks={},used=new Set();source.forEach((track,index)=>{const part=trackPart(track);if(part&&!tracks[part]){tracks[part]=normalizeTrack(track,part);used.add(index)}});Object.keys(PARTS).forEach(part=>{if(!tracks[part])tracks[part]=normalizeTrack({},part)});const normalizedTracks=[...Object.keys(PARTS).map(part=>tracks[part]),...source.filter((_,index)=>!used.has(index)).map(clone)],existing=clone(input?.editor||{}),transport={...(existing.transport||{}),countInEnabled:existing.transport?.countInEnabled!==false,metronomeEnabled:existing.transport?.metronomeEnabled!==false},parts={},trackStates={},measureTicks=ppq*4/normalizedSignature.denominator*normalizedSignature.numerator,noteEnd=normalizedTracks.reduce((end,track)=>Math.max(end,...(track.notes||[]).map(note=>note.startTick+note.durationTicks)),0),sourceEnd=Math.max(noteEnd,Number(input?.totalTick)||0),inferredMeasures=Math.max(4,Math.ceil(sourceEnd/measureTicks)),savedMeasures=int(existing.measureCount,4,10000,inferredMeasures),measureCount=Math.max(inferredMeasures,savedMeasures),editRange=normalizeEditRange(existing.editRange,measureCount),loopStart=Number(existing.loopStart),loopEnd=Number(existing.loopEnd),hasLoop=Number.isFinite(loopStart)&&Number.isFinite(loopEnd)&&loopStart>=0&&loopEnd>loopStart;Object.keys(PARTS).forEach(part=>{parts[part]=partState(existing,part)});normalizedTracks.forEach(track=>{trackStates[track.id]=trackState(existing,track.id,resolveCoreTrackRole(track))});return{...clone(input),version:1,ppq,tempo:Number(input?.tempo||project?.musicalSettings?.bpm||120),timeSignature:normalizedSignature,tracks:normalizedTracks,editor:{...existing,measureCount,editRange,loopEnabled:hasLoop&&existing.loopEnabled===true,loopStart:hasLoop?loopStart:null,loopEnd:hasLoop?loopEnd:null,transport,selectedMeasures:[...parts.melody.selectedMeasures],lockedMeasures:[...parts.melody.lockedMeasures],regenerationRequest:parts.melody.regenerationRequest?clone(parts.melody.regenerationRequest):null,parts,trackStates}}}
  const normalizeMidiDataWithoutTempoMap=normalizeMidiData;
  normalizeMidiData=function(input={},project={}){const midiData=normalizeMidiDataWithoutTempoMap(input,project);midiData.tempoMap=normalizeTempoMap(input?.tempoMap,midiData.tempo);return midiData};
  function editorView(editor={}){const source=editor?.view||{},zoom=int(source.zoom,1,30,1),pitchMin=source.pitchMin==null?null:int(source.pitchMin,0,126,null),pitchMax=source.pitchMax==null?null:int(source.pitchMax,1,127,null),validRange=pitchMin!=null&&pitchMax!=null&&pitchMax>pitchMin,snap=['measure','1/2','1/4','1/8','1/16','1/32'].includes(source.snap)?source.snap:'1/16',quantize=['1/4','1/8','1/16','1/32'].includes(source.quantize)?source.quantize:'1/16';return{zoom,pitchMin:validRange?pitchMin:null,pitchMax:validRange?pitchMax:null,pitchScrollTop:source.pitchScrollTop==null?null:Math.max(0,Number(source.pitchScrollTop)||0),pitchScrollLeft:Math.max(0,Number(source.pitchScrollLeft)||0),...(Number.isFinite(source.pitchScrollWidth)&&source.pitchScrollWidth>0?{pitchScrollWidth:source.pitchScrollWidth}:{}),snapEnabled:source.snapEnabled!==false,snap,quantizeEnabled:source.quantizeEnabled===true,quantize}}
  function createSession(project={}){const midiData=normalizeMidiData(project.midiData||{},project),playable=visibleMidiTracks(midiData),active=playable.find(track=>track.part==='melody')||playable[0],selectedTrackId=active?.id||'melody',melody=trackState(midiData.editor,selectedTrackId,resolveCoreTrackRole(active)),view=editorView(midiData.editor);midiData.editor.view=clone(view);return{projectId:project.projectId||'',midiData,savedMidiData:clone(midiData),projectContext:{chordProgressions:clone(project.chordProgressions||[])},songHarmony:{key:project.musicalSettings?.key??null,chordProgressions:clone(project.chordProgressions||[])},savedSongHarmony:{key:project.musicalSettings?.key??null,chordProgressions:clone(project.chordProgressions||[])},part:resolveCoreTrackRole(active)||'melody',selectedTrackId,selectionTrackId:null,editRange:clone(midiData.editor.editRange),selectedNoteId:null,selectedNoteIds:[],selectedMeasures:[...melody.selectedMeasures],lockedMeasures:[...melody.lockedMeasures],regenerationRequest:melody.regenerationRequest?clone(melody.regenerationRequest):null,candidates:{drums:null,bass:null},correctionPreview:null,transposePreview:null,noteLengthPreview:null,generatedCleanupPreview:null,correctionSettings:{key:'C',scale:'Major',guideEnabled:true},transposeSettings:{fromKey:'C',toKey:'C',target:'all',measureFrom:1,measureTo:1,direction:'shortest'},noteLengthSettings:{target:'all',measureFrom:1,measureTo:1,length:'current'},clipboard:[],undo:[],redo:[],dirty:false,playheadTick:0,view}}
  function currentTrack(session){return getTrackById(session?.midiData?.tracks,session?.selectedTrackId)||session?.midiData?.tracks?.find(track=>track.part===session.part)}
  // Runtime-only binding: metadata shares the existing Editor history, never a saved MIDI field.
  const historyWorkspaces=new WeakMap(),historyProjectSections=new WeakMap();
  function projectSectionsSnapshot(session,project=null){const bound=historyProjectSections.get(session);if(bound)return clone(bound.value);if(!project)return null;return{present:Object.hasOwn(project,'sections'),items:Object.hasOwn(project,'sections')?clone(project.sections):[]};}
  function projectSectionsSavedSnapshot(session){const bound=historyProjectSections.get(session);return bound?clone(bound.saved):null;}
  function projectSectionsPending(session){const bound=historyProjectSections.get(session);return Boolean(bound&&JSON.stringify(bound.value)!==JSON.stringify(bound.saved));}
  function markProjectSectionsSaved(session,value){const bound=historyProjectSections.get(session);if(bound&&value)bound.saved=clone(value);return session;}
  function validSectionState(value){return value&&typeof value.present==='boolean'&&Array.isArray(value.items)&&(!value.present?value.items.length===0:true);}
  function mutableHistoryWorkspace(value){return value&&typeof value==='object'&&!Object.isFrozen(value)&&!Object.isSealed(value)&&Object.isExtensible(value)&&Reflect.ownKeys(value).every(key=>{const d=Object.getOwnPropertyDescriptor(value,key);return d.configurable&&d.writable===true})}
  function restoreHistoryWorkspace(target,value){const next=clone(value);for(const key of Object.keys(target))delete target[key];Object.assign(target,next)}
  function snapshot(session){return{...(historyProjectSections.has(session)?{projectSections:clone(historyProjectSections.get(session).value)}:{}),...(historyWorkspaces.has(session)?{aiWorkspace:clone(historyWorkspaces.get(session))}:{}),songHarmony:clone(session.songHarmony),midiData:clone(session.midiData),part:session.part,selectedTrackId:session.selectedTrackId,selectionTrackId:session.selectionTrackId,selectedNoteId:session.selectedNoteId,selectedNoteIds:[...(session.selectedNoteIds||[])],selectedMeasures:[...session.selectedMeasures],lockedMeasures:[...session.lockedMeasures],regenerationRequest:session.regenerationRequest?clone(session.regenerationRequest):null,playheadTick:session.playheadTick}}
  function updateDirty(session){session.dirty=JSON.stringify(session.midiData)!==JSON.stringify(session.savedMidiData)||songHarmonyPending(session);return session.dirty}
  function markSaved(session,midiData=session.midiData){session.savedMidiData=clone(midiData);updateDirty(session);return session}
  function setLoopRange(session,start,end,enabled=true){const editor=session.midiData.editor||(session.midiData.editor={}),from=Number(start),to=Number(end);if(!Number.isFinite(from)||!Number.isFinite(to)||from<0||to<=from){editor.loopEnabled=false;editor.loopStart=null;editor.loopEnd=null}else{editor.loopStart=Math.round(from);editor.loopEnd=Math.round(to);editor.loopEnabled=enabled===true}updateDirty(session);return session}
  function setLoopEnabled(session,enabled){const editor=session.midiData.editor||(session.midiData.editor={}),valid=Number.isFinite(Number(editor.loopStart))&&Number.isFinite(Number(editor.loopEnd))&&Number(editor.loopEnd)>Number(editor.loopStart);editor.loopEnabled=enabled===true&&valid;updateDirty(session);return editor.loopEnabled}
  function restore(session,value){if(session.coordinatedTimeline){root.MusicStudioMeasureLocks.readState(value.midiData,root.MusicStudioEditor);root.MusicStudioMeterMap.createTimeline(value.midiData)}if(historyProjectSections.has(session)&&value.projectSections)historyProjectSections.get(session).value=clone(value.projectSections);if(historyWorkspaces.has(session)&&value.aiWorkspace)restoreHistoryWorkspace(historyWorkspaces.get(session),value.aiWorkspace);session.songHarmony=clone(value.songHarmony||session.songHarmony);session.projectContext.chordProgressions=clone(session.songHarmony.chordProgressions);session.songTransposePreview=null;session.midiData=clone(value.midiData);if(session.coordinatedTimeline)coordinatedData.add(session.midiData);session.editRange=clone(session.midiData.editor.editRange);session.part=value.part;session.selectedTrackId=getTrackById(session.midiData.tracks,value.selectedTrackId)?.id||session.midiData.tracks.find(track=>track.part===value.part)?.id||null;session.selectionTrackId=value.selectionTrackId===session.selectedTrackId?value.selectionTrackId:null;session.selectedNoteId=session.selectionTrackId?value.selectedNoteId:null;session.selectedNoteIds=session.selectionTrackId?[...(value.selectedNoteIds||(value.selectedNoteId?[value.selectedNoteId]:[]))]:[];session.selectedMeasures=[...value.selectedMeasures];session.lockedMeasures=[...(value.lockedMeasures||[])];session.regenerationRequest=value.regenerationRequest?clone(value.regenerationRequest):null;session.playheadTick=value.playheadTick;session.correctionPreview=null;session.transposePreview=null;session.noteLengthPreview=null;session.generatedCleanupPreview=null;updateDirty(session);return session}
  function lockDependency(){const api=root.MusicStudioMeasureLocks;if(api&&api.TRANSACTION_REVISION!==1)throw Error('unsupported-lock-dependency');return api}
  function change(session,operation,lockCommand=false,songSemitones=0){if(lockDependency()){if(session.coordinatedTimeline)coordinatedData.add(session.midiData);const before=clone(session),count=editFailureCount(session);try{session.undo.push(snapshot(session));if(session.undo.length>100)session.undo.shift();session.redo=[];operation();if(editFailureCount(session)>count)throw Error('nested-edit-rejected');const previous=clone(before.midiData),next=clone(session.midiData);if(lockCommand){for(const track of previous.tracks){const updated=getTrackById(next.tracks,track.id);for(const note of track.notes){const replacement=updated?.notes?.find(n=>n.id===note.id);if(replacement){delete note.locked;delete replacement.locked}}}}// A reviewed song transposition authorizes the independently recomputed
    // key signatures only. All timing, lock and note checks still run.
    if(songSemitones&&previous.keySignatureMap){
      previous.keySignatureMap=previous.keySignatureMap.map(item=>transposeKeySignature(item,songSemitones));
    }
    root.MusicStudioMeasureLocks.validateEdit(previous,next,root.MusicStudioEditor);session.scopedMidiRepairPreview=null;session.correctionPreview=null;session.transposePreview=null;session.noteLengthPreview=null;session.generatedCleanupPreview=null;updateDirty(session);return session}catch(error){failures.set(session,count+1);for(const key of Object.keys(session))delete session[key];Object.assign(session,before);if(session.coordinatedTimeline)coordinatedData.add(session.midiData);throw error}}session.scopedMidiRepairPreview=null;session.correctionPreview=null;session.transposePreview=null;session.noteLengthPreview=null;session.generatedCleanupPreview=null;session.undo.push(snapshot(session));if(session.undo.length>100)session.undo.shift();session.redo=[];operation();updateDirty(session);return session}
  // Meter changes have their own explicit transaction. Ordinary edits must
  // still pass validateEdit, which forbids moving musical metadata.
  function reviewedMeterData(session,bar,numerator,denominator){
    const data=session.midiData,map=root.MusicStudioMeterMap;
    if(!session.coordinatedTimeline||!Number.isInteger(bar)||bar<1||bar>data.editor.measureCount||
       !Number.isInteger(numerator)||numerator<1||numerator>16||![1,2,4,8,16,32].includes(denominator))
      throw Error('開始小節と拍子を確認してください。');
    const locks=root.MusicStudioMeasureLocks.readState(data,root.MusicStudioEditor);
    if(locks.tracks.some(t=>t.rangeLocks.length||t.legacyRanges.length||t.legacyMeasures.length)||
       data.tracks.some(t=>t.notes.some(n=>n.locked))||session.lockedMeasures?.length)
      throw Error('音符または小節が保護されているため、拍子を変更できません。');
    const next=clone(data),tick=map.tickAtMeasure(data,bar),pos=map.positionAtTick(data,tick);
    if(pos.numerator===numerator&&pos.denominator===denominator)throw Error('指定した小節はすでにこの拍子です。');
    const events=next.timeSignatureMap||[];
    if(events.some(e=>e.tick>tick))throw Error('後続の拍子変更を保護するため、最後の変更位置以降を指定してください。');
    if(bar===1){
      Object.assign(next.timeSignature,{numerator,denominator});
      if(next.editor.measureLocks)Object.assign(next.editor.measureLocks.legacyMeter,{numerator,denominator});
    }
    if(events.some(e=>e.tick===tick)){
      for(const e of events)if(e.tick===tick)Object.assign(e,{numerator,denominator});
    }else if(bar!==1)next.timeSignatureMap=[...events,{tick,numerator,denominator}];
    map.createTimeline(next);root.MusicStudioMeasureLocks.readState(next,root.MusicStudioEditor);
    let end=Number(data.totalTick)||0;
    for(const t of data.tracks)for(const note of t.notes)end=Math.max(end,note.startTick+note.durationTicks);
    if(end>0)next.editor.measureCount=Math.max(data.editor.measureCount,map.positionAtTick(next,end-1).measure);
    return next;
  }
  function applyReviewedMeter(session,...args){
    const next=reviewedMeterData(session,...args);
    session.undo.push(snapshot(session));if(session.undo.length>100)session.undo.shift();
    session.redo=[];session.midiData=next;coordinatedData.add(next);
    session.correctionPreview=null;session.transposePreview=null;session.noteLengthPreview=null;
    session.scopedMidiRepairPreview=null;session.generatedCleanupPreview=null;updateDirty(session);
  }

  function applyAtomicMidiSnapshot(session,expectedMidiData,nextMidiData,metadata=null){
    const expected=clone(expectedMidiData),next=clone(nextMidiData);
    if(!expected||!next||!Array.isArray(expected.tracks)||!Array.isArray(next.tracks))return{applied:false,reason:'invalid-atomic-snapshot'};
    if(JSON.stringify(session?.midiData)!==JSON.stringify(expected))return{applied:false,reason:'stale-project'};
    const bound=historyWorkspaces.get(session),workspace=metadata?.workspace,sections=metadata?.projectSections,sectionBinding=historyProjectSections.get(session);
    if(sections&&(!validSectionState(sections.before)||!validSectionState(sections.after)))return{applied:false,reason:'invalid-project-sections-state'};
    if(sections&&sectionBinding&&JSON.stringify(sectionBinding.value)!==JSON.stringify(sections.before))return{applied:false,reason:'stale-project-sections'};
    if(metadata&&(!mutableHistoryWorkspace(workspace)||!metadata.before||!metadata.after))return{applied:false,reason:'invalid-atomic-metadata'};
    if(metadata&&JSON.stringify(workspace)!==JSON.stringify(metadata.before))return{applied:false,reason:'stale-workspace'};
    if(metadata&&bound&&bound!==workspace)return{applied:false,reason:'history-workspace-mismatch'};
    let metadataAfter=null;try{if(metadata)metadataAfter=clone(metadata.after)}catch(error){return{applied:false,reason:'invalid-atomic-metadata'}}
    const metadataChanged=metadata&&JSON.stringify(metadata.before)!==JSON.stringify(metadataAfter);
    if(JSON.stringify(expected)===JSON.stringify(next)&&!metadataChanged&&(!sections||JSON.stringify(sections.before)===JSON.stringify(sections.after)))return{applied:true,changed:false};
    // Seed older MIDI history with the pre-transaction workspace, so Undo past
    // the first Family Apply cannot leave adopted metadata behind.
    const seed=metadata&&!bound,sectionSeed=sections&&!sectionBinding,oldUndo=session.undo,oldRedo=session.redo;
    if(sectionSeed){historyProjectSections.set(session,{value:clone(sections.before),saved:clone(sections.before)});session.undo=session.undo.map(item=>({...item,projectSections:clone(sections.before)}));session.redo=session.redo.map(item=>({...item,projectSections:clone(sections.before)}))}
    if(seed){historyWorkspaces.set(session,workspace);session.undo=session.undo.map(item=>({...item,aiWorkspace:clone(metadata.before)}));session.redo=session.redo.map(item=>({...item,aiWorkspace:clone(metadata.before)}))}
    try{
      change(session,()=>{
        session.midiData=clone(next);
        if(session.coordinatedTimeline){
          root.MusicStudioMeterMap.createTimeline(session.midiData);
          root.MusicStudioMeasureLocks.readState(session.midiData,root.MusicStudioEditor);
          coordinatedData.add(session.midiData)
        }
        session.editRange=clone(session.midiData.editor?.editRange||session.editRange);
        if(!getTrackById(session.midiData.tracks,session.selectedTrackId))session.selectedTrackId=session.midiData.tracks.find(track=>track.part===session.part)?.id||session.midiData.tracks[0]?.id||null;
        const active=getTrackById(session.midiData.tracks,session.selectedTrackId),ids=new Set((active?.notes||[]).map(note=>note.id));
        session.selectedNoteIds=(session.selectedNoteIds||[]).filter(id=>ids.has(id));
        session.selectedNoteId=ids.has(session.selectedNoteId)?session.selectedNoteId:(session.selectedNoteIds.at(-1)||null);
        session.selectionTrackId=session.selectedNoteIds.length?session.selectedTrackId:null
      });
      if(metadata)restoreHistoryWorkspace(workspace,metadataAfter);
      if(sections)historyProjectSections.get(session).value=clone(sections.after);
      return{applied:true,changed:true}
    }catch(error){if(seed)historyWorkspaces.delete(session);if(sectionSeed)historyProjectSections.delete(session);if(seed||sectionSeed){session.undo=oldUndo;session.redo=oldRedo}return{applied:false,reason:error.message}}
  }
  function savePartState(session){const editor=session.midiData.editor||(session.midiData.editor={}),parts=editor.parts||(editor.parts={}),trackStates=editor.trackStates||(editor.trackStates={}),track=resolveEditorTrack(session),corePartAlias=resolveCoreTrackRole(track),value={...(trackStates[track?.id]||{}),selectedMeasures:[...session.selectedMeasures],lockedMeasures:[...session.lockedMeasures],regenerationRequest:session.regenerationRequest?clone(session.regenerationRequest):null};if(session.coordinatedTimeline&&trackStates[track?.id]?.lockedMeasures!=null)value.lockedMeasures=clone(trackStates[track.id].lockedMeasures);if(track?.id)trackStates[track.id]=value;if(corePartAlias){parts[corePartAlias]={...(parts[corePartAlias]||{}),...clone(value),...(session.coordinatedTimeline&&parts[corePartAlias]?.lockedMeasures!=null?{lockedMeasures:clone(parts[corePartAlias].lockedMeasures)}:{})};if(corePartAlias==='melody'){editor.selectedMeasures=[...value.selectedMeasures];if(!session.coordinatedTimeline)editor.lockedMeasures=[...value.lockedMeasures];editor.regenerationRequest=value.regenerationRequest?clone(value.regenerationRequest):null}}}
  function selectPart(session,part){if(PARTS[part]){session.scopedMidiRepairPreview=null;if(part!==session.part||currentTrack(session)?.part!==part){session.correctionPreview=null;session.transposePreview=null;session.noteLengthPreview=null}savePartState(session);session.part=part;session.selectedTrackId=session.midiData.tracks.find(track=>track.part===part)?.id||session.selectedTrackId;session.selectionTrackId=null;session.selectedNoteId=null;session.selectedNoteIds=[];const value=trackState(session.midiData.editor,session.selectedTrackId,part);session.selectedMeasures=[...value.selectedMeasures];session.lockedMeasures=[...value.lockedMeasures];session.regenerationRequest=value.regenerationRequest?clone(value.regenerationRequest):null}return session}
  function selectTrackById(session,trackId){const track=getTrackById(session?.midiData?.tracks,trackId);if(!track)return false;session.scopedMidiRepairPreview=null;const role=resolveCoreTrackRole(track);if(role){selectPart(session,role);session.selectedTrackId=track.id;return true}savePartState(session);session.correctionPreview=null;session.transposePreview=null;session.noteLengthPreview=null;session.selectedTrackId=track.id;session.selectionTrackId=null;session.selectedNoteId=null;session.selectedNoteIds=[];const value=trackState(session.midiData.editor,track.id,null);session.selectedMeasures=[...value.selectedMeasures];session.lockedMeasures=[...value.lockedMeasures];session.regenerationRequest=value.regenerationRequest?clone(value.regenerationRequest):null;return true}
  function selectedIds(session){const trackId=currentTrackId(session);if(session.selectionTrackId&&session.selectionTrackId!==trackId){session.selectionTrackId=null;session.selectedNoteId=null;session.selectedNoteIds=[];return session.selectedNoteIds}const available=new Set((currentTrack(session)?.notes||[]).map(note=>note.id)),ids=(session.selectedNoteIds?.length?session.selectedNoteIds:session.selectedNoteId?[session.selectedNoteId]:[]).filter(noteId=>available.has(noteId));session.selectedNoteIds=[...new Set(ids)];session.selectedNoteId=session.selectedNoteIds.at(-1)||null;session.selectionTrackId=session.selectedNoteIds.length?trackId:null;return session.selectedNoteIds}
  function selectedNotes(session){const ids=new Set(selectedIds(session));return(currentTrack(session)?.notes||[]).filter(note=>ids.has(note.id))}
  function selectNote(session,noteId,options={}){const exists=currentTrack(session)?.notes.some(note=>note.id===noteId);if(!exists){session.selectionTrackId=null;session.selectedNoteId=null;session.selectedNoteIds=[];return session}const additive=options===true||options.additive===true||options.toggle===true,current=new Set(additive?selectedIds(session):[]);if(options.toggle===true&&current.has(noteId))current.delete(noteId);else current.add(noteId);session.selectedNoteIds=[...current];session.selectedNoteId=session.selectedNoteIds.at(-1)||null;session.selectionTrackId=session.selectedNoteIds.length?currentTrackId(session):null;return session}
  function selectAllNotes(session){session.selectedNoteIds=(currentTrack(session)?.notes||[]).map(note=>note.id);session.selectedNoteId=session.selectedNoteIds.at(-1)||null;session.selectionTrackId=session.selectedNoteIds.length?currentTrackId(session):null;return session}
  function clearNoteSelection(session){session.selectionTrackId=null;session.selectedNoteId=null;session.selectedNoteIds=[];return session}
  function addNote(session,input={}){const track=currentTrack(session),part=PARTS[session.part],last=track.notes.reduce((max,note)=>Math.max(max,note.startTick+note.durationTicks),0);return change(session,()=>{const note=normalizeNote({...input,locked:false},{pitch:part.pitch,startTick:last,durationTicks:session.midiData.ppq,velocity:100});track.notes.push(note);track.notes.sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);session.selectedNoteId=note.id;session.selectedNoteIds=[note.id]})}
  function addNotesToPart(session,partId,inputs=[]){if(!Array.isArray(inputs)||!inputs.length||!PARTS[partId])return session;const part=PARTS[partId],track=session.midiData.tracks.find(item=>item.part===partId);if(!track)return session;return change(session,()=>{const made=inputs.map(input=>normalizeNote({...input,locked:false},{pitch:part.pitch,durationTicks:session.midiData.ppq,velocity:100}));track.notes.push(...made);track.notes.sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);if(session.part===partId){session.selectedNoteIds=made.map(note=>note.id);session.selectedNoteId=made.at(-1)?.id||null}})}
  function addNotesToTrack(session,trackId,inputs=[]){if(!Array.isArray(inputs)||!inputs.length)return session;const track=getTrackById(session?.midiData?.tracks,trackId);if(!track)return session;const role=resolveCoreTrackRole(track),fallback=PARTS[role]||{};return change(session,()=>{const made=inputs.map(input=>normalizeNote({...input,locked:false},{pitch:fallback.pitch??60,durationTicks:session.midiData.ppq,velocity:100}));track.notes.push(...made);track.notes.sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);if(currentTrack(session)===track){session.selectedNoteIds=made.map(note=>note.id);session.selectedNoteId=made.at(-1)?.id||null}})}
  function addNotes(session,inputs=[]){return addNotesToPart(session,session.part,inputs)}
  function updateNote(session,noteId,patch={}){const track=currentTrack(session),index=track.notes.findIndex(note=>note.id===noteId);if(index<0||isNoteLocked(track.notes[index]))return session;return change(session,()=>{track.notes[index]=normalizeNote({...track.notes[index],...patch},track.notes[index]);track.notes.sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);session.selectedNoteId=noteId;session.selectedNoteIds=[noteId]})}
  function updateSelectedNotes(session,edit={}){const selection=selectedIds(session),ids=new Set(editableNotes(currentTrack(session).notes.filter(note=>selection.includes(note.id))).map(note=>note.id));if(!ids.size)return session;return change(session,()=>{const deltaTick=Math.round(Number(edit.deltaTick)||0),deltaPitch=Math.round(Number(edit.deltaPitch)||0),deltaDuration=Math.round(Number(edit.deltaDuration)||0);currentTrack(session).notes=currentTrack(session).notes.map(note=>{if(!ids.has(note.id))return note;const patch={};if(edit.startTick!=null)patch.startTick=Number(edit.startTick);else if(deltaTick)patch.startTick=Math.max(0,note.startTick+deltaTick);if(edit.pitch!=null)patch.pitch=Number(edit.pitch);else if(deltaPitch)patch.pitch=Math.max(0,Math.min(127,note.pitch+deltaPitch));if(edit.durationTicks!=null)patch.durationTicks=Number(edit.durationTicks);else if(deltaDuration)patch.durationTicks=Math.max(1,note.durationTicks+deltaDuration);if(edit.velocity!=null)patch.velocity=Number(edit.velocity);return normalizeNote({...note,...patch},note)}).sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);session.selectedNoteIds=[...selection];session.selectedNoteId=session.selectedNoteIds.at(-1)||null})}
  function moveSelected(session,deltaTick=0,deltaPitch=0){return updateSelectedNotes(session,{deltaTick,deltaPitch})}
  function resizeSelected(session,deltaDuration=0){return updateSelectedNotes(session,{deltaDuration})}
  function setSelectedVelocity(session,velocity){return updateSelectedNotes(session,{velocity})}
  function matchSelectedDuration(session){const notes=selectedNotes(session),reference=notes.find(note=>note.id===session.selectedNoteId)||notes[0];return reference&&notes.length>1?updateSelectedNotes(session,{durationTicks:reference.durationTicks}):session}
  function matchSelectedVelocity(session,velocity){const notes=selectedNotes(session),reference=notes.find(note=>note.id===session.selectedNoteId)||notes[0],value=Number.isFinite(Number(velocity))?Number(velocity):reference?.velocity;return reference&&notes.length>1?updateSelectedNotes(session,{velocity:value}):session}
  function deleteSelected(session){const selection=selectedIds(session),ids=new Set(editableNotes(currentTrack(session).notes.filter(note=>selection.includes(note.id))).map(note=>note.id));if(!ids.size)return session;return change(session,()=>{currentTrack(session).notes=currentTrack(session).notes.filter(note=>!ids.has(note.id));session.selectedNoteIds=selection.filter(noteId=>!ids.has(noteId));session.selectedNoteId=session.selectedNoteIds.at(-1)||null})}
  function setSelectedLock(session,locked){const ids=new Set(selectedIds(session));if(!ids.size||!currentTrack(session).notes.some(note=>ids.has(note.id)&&isNoteLocked(note)!==locked))return session;return change(session,()=>{currentTrack(session).notes=currentTrack(session).notes.map(note=>ids.has(note.id)?normalizeNote({...note,locked},note):note)},true)}
  function lockSelectedNotes(session){return setSelectedLock(session,true)}
  function unlockSelectedNotes(session){return setSelectedLock(session,false)}
  function undo(session){if(historyWorkspaces.has(session)&&!mutableHistoryWorkspace(historyWorkspaces.get(session)))return session;session.scopedMidiRepairPreview=null;session.correctionPreview=null;session.transposePreview=null;session.noteLengthPreview=null;const value=session.undo.pop();if(!value)return session;session.redo.push(snapshot(session));return restore(session,value)}
  function redo(session){if(historyWorkspaces.has(session)&&!mutableHistoryWorkspace(historyWorkspaces.get(session)))return session;session.scopedMidiRepairPreview=null;session.correctionPreview=null;session.transposePreview=null;session.noteLengthPreview=null;const value=session.redo.pop();if(!value)return session;session.undo.push(snapshot(session));return restore(session,value)}
  function copy(session){session.clipboard=selectedNotes(session).map(clone);return session}
  function insertClipboard(session,notes,targetTick){if(!notes.length)return session;const firstTick=Math.min(...notes.map(note=>note.startTick)),anchor=Math.max(0,Number(targetTick)||0);return change(session,()=>{const made=notes.map(note=>normalizeNote({...note,id:id(),startTick:anchor+note.startTick-firstTick,locked:false}));currentTrack(session).notes.push(...made);currentTrack(session).notes.sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);session.selectedNoteIds=made.map(note=>note.id);session.selectedNoteId=made.at(-1)?.id||null})}
  function paste(session,targetTick){if(!session.clipboard.length)return session;const fallback=Math.min(...session.clipboard.map(note=>note.startTick))+session.midiData.ppq;return insertClipboard(session,session.clipboard,Number.isFinite(Number(targetTick))?Number(targetTick):fallback)}
  function duplicateSelected(session){const notes=selectedNotes(session);if(!notes.length)return session;const targetTick=Math.max(...notes.map(note=>note.startTick+note.durationTicks));return insertClipboard(session,notes,targetTick)}
  function timelineMeasureTicks(session){const signature=session.midiData.timeSignature||{numerator:4,denominator:4};return session.midiData.ppq*4/signature.denominator*signature.numerator}
  function extendTimelineMeasures(session,amount=4){const add=int(amount,1,128,4);return change(session,()=>{const editor=session.midiData.editor||(session.midiData.editor={}),current=int(editor.measureCount,4,10000,4);editor.measureCount=Math.min(10000,current+add);session.midiData.totalTick=measureStart(session,editor.measureCount+1)})}
  function removeTimelineMeasures(session,amount=1){const remove=int(amount,1,128,1),editor=session.midiData.editor||(session.midiData.editor={}),current=int(editor.measureCount,4,10000,4),next=current-remove;if(next<4)return{ok:false,reason:'minimum',measureCount:current};const totalTicks=measureStart(session,next+1),blocking=(session.midiData.tracks||[]).flatMap(track=>(track.notes||[]).filter(note=>note.startTick+note.durationTicks>totalTicks).map(note=>({trackId:track.id,part:track.part,noteId:note.id,startTick:note.startTick,durationTicks:note.durationTicks})));if(blocking.length)return{ok:false,reason:'notes',measureCount:current,totalTicks,blocking};change(session,()=>{editor.measureCount=next;editor.editRange=normalizeEditRange(editor.editRange,next);session.editRange=clone(editor.editRange);session.midiData.totalTick=totalTicks;session.playheadTick=Math.min(Math.max(0,Number(session.playheadTick)||0),totalTicks);const loopStart=Number(editor.loopStart),loopEnd=Number(editor.loopEnd);if(Number.isFinite(loopStart)&&Number.isFinite(loopEnd)&&loopEnd>loopStart){if(loopStart>=totalTicks){editor.loopEnabled=false;editor.loopStart=null;editor.loopEnd=null}else editor.loopEnd=Math.min(loopEnd,totalTicks)}session.selectedMeasures=session.selectedMeasures.filter(measure=>measure<=next);if(!session.coordinatedTimeline)session.lockedMeasures=session.lockedMeasures.filter(measure=>measure<=next);for(const part of Object.keys(editor.parts||{})){const value=editor.parts[part];value.selectedMeasures=safeMeasures(value.selectedMeasures).filter(measure=>measure<=next);if(!session.coordinatedTimeline)value.lockedMeasures=safeMeasures(value.lockedMeasures).filter(measure=>measure<=next)}savePartState(session)});return{ok:true,removed:remove,measureCount:next,totalTicks}}
  function toggleMeasure(session,measure){measure=int(measure,1,10000,1);return change(session,()=>{const selected=new Set(session.selectedMeasures);selected.has(measure)?selected.delete(measure):selected.add(measure);session.selectedMeasures=[...selected].sort((a,b)=>a-b);savePartState(session)})}
  function setSelectedMeasures(session,measures){return change(session,()=>{session.selectedMeasures=safeMeasures(measures);savePartState(session)})}
  function toggleLockSelected(session){if(!session.selectedMeasures.length)return session;return change(session,()=>{const locked=new Set(session.lockedMeasures),allLocked=session.selectedMeasures.every(measure=>locked.has(measure));session.selectedMeasures.forEach(measure=>allLocked?locked.delete(measure):locked.add(measure));session.lockedMeasures=[...locked].sort((a,b)=>a-b);savePartState(session)})}
  function prepareRegeneration(session,requestedAt=new Date().toISOString()){if(!session.selectedMeasures.length)return{ok:false,reason:`${PARTS[session.part].name}の小節を選択してください。`};const locked=new Set(session.lockedMeasures),targets=session.selectedMeasures.filter(measure=>!locked.has(measure));if(!targets.length)return{ok:false,reason:'選択範囲はすべて固定されています。固定解除してから対象を指定してください。'};const request={version:1,part:session.part,selectedMeasures:[...session.selectedMeasures],lockedMeasures:[...session.lockedMeasures],targetMeasures:targets,status:'prepared',requestedAt};change(session,()=>{session.regenerationRequest=request;savePartState(session)});return{ok:true,request}}
  function measureTicks(session){const signature=session.midiData.timeSignature;return session.midiData.ppq*4/signature.denominator*signature.numerator}
  function makeDrumCandidate(session,variant='basic',measures=4){const notes=[];for(let measure=1;measure<=measures;measure++){const start=measureStart(session,measure),end=measureStart(session,measure+1),beat=position({startTick:start},session.midiData).ticksPerBeat,push=(pitch,offset,duration,velocity)=>{const tick=start+offset*beat;if(tick<end)notes.push(normalizeNote({pitch,startTick:tick,durationTicks:Math.max(1,Math.min(duration,end-tick)),velocity}))};for(let step=0;session.coordinatedTimeline?start+step*beat/2<end:step<8;step++)push(42,step/2,beat/4,step%2?72:86);[0,variant==='alternate'?1.5:2].forEach(offset=>push(36,offset,beat/2,108));[1,3].forEach(offset=>push(38,offset,beat/2,100))}return{part:'drums',variant,label:variant==='alternate'?'別パターン（シンコペーション）':'基本パターン',notes}}
  function bassPitchFromMelody(session,measure){const start=measureStart(session,measure+1),end=measureStart(session,measure+2),melody=session.midiData.tracks.find(track=>track.part==='melody'),source=melody?.notes.find(note=>note.startTick>=start&&note.startTick<end)||melody?.notes[0];return source?36+(source.pitch%12):36}
  function makeBassCandidate(session,variant='root',measures=4){const notes=[];for(let measure=1;measure<=measures;measure++){const pitch=bassPitchFromMelody(session,measure-1),start=measureStart(session,measure),end=measureStart(session,measure+1),beat=position({startTick:start},session.midiData).ticksPerBeat;if(variant==='alternate'){[0,2].forEach((offset,index)=>{const tick=start+offset*beat;if(tick<end)notes.push(normalizeNote({pitch:pitch+(index?12:0),startTick:tick,durationTicks:Math.min(beat*2,end-tick),velocity:88}))})}else notes.push(normalizeNote({pitch,startTick:start,durationTicks:end-start,velocity:88}))}return{part:'bass',variant,label:variant==='alternate'?'オクターブ別案':'ルート基礎案',context:{melodyNoteCount:session.midiData.tracks.find(track=>track.part==='melody')?.notes.length||0,chordProgressionCount:session.projectContext?.chordProgressions?.length||0},notes}}
  function setCandidate(session,part,variant){if(part==='drums')session.candidates.drums=makeDrumCandidate(session,variant);if(part==='bass')session.candidates.bass=makeBassCandidate(session,variant);return session.candidates[part]}
  function applyCandidate(session,part=session.part){const candidate=session.candidates?.[part];if(!candidate||candidate.part!==part)return session;selectPart(session,part);return change(session,()=>{const preserved=currentTrack(session).notes.filter(isNoteLocked).map(clone),generated=candidate.notes.map(note=>normalizeNote({...note,locked:false},{pitch:PARTS[part].pitch}));currentTrack(session).notes=[...preserved,...generated].sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);session.selectedNoteId=null;session.selectedNoteIds=[]})}
  // A track operation can only target one exact ID. Reordering changes display
  // and SMF order, leaving the order used by legacy lock snapshots untouched.
  function visibleMidiTracks(data){
    const imported=['standard-midi-file','external-song-midi'].includes(data.importSource?.kind);
    const removed=new Set(data.editor?.removedCoreParts||[]);
    const order=data.editor?.trackOrder;
    const list=data.tracks.filter(track=>{
      if(!resolveTrackCapabilities(track).canPlayMidi)return false;
      const placeholder=(track.id===track.part||track.removedSlot)&&!track.notes?.length&&!track.programChanges?.length&&!track.sampleInstrument&&!track.userInstrument;
      return !placeholder||(!imported&&!removed.has(track.part));
    });
    if(!list.length)return data.tracks.filter(t=>resolveTrackCapabilities(t).canPlayMidi);
    if(Array.isArray(order)){
      const positions=new Map(order.map((key,i)=>[key,i]));
      list.sort((a,b)=>(positions.get(a.id)??Infinity)-(positions.get(b.id)??Infinity));
    }
    return list;
  }
  function manageMidiTrack(session,action,options={}){
    const data=session.midiData,track=currentTrack(session),core=root.MusicStudioEditor;
    if(!track||track.id!==options.trackId||!validateTrackRegistry(data.tracks).ok)throw Error('選択トラックが変わりました。');
    const next=clone(data),editor=next.editor,item=getTrackById(next.tracks,track.id);
    const order=visibleMidiTracks(data).map(t=>t.id),position=order.indexOf(track.id);
    if(position<0)throw Error('選択中の楽器を確認してください。');
    const program=options.program;
    const name=String(options.name||'').trim().slice(0,80);
    let focus=track.id;
    if(action==='add'||action==='duplicate'){
      const duplicate=action==='duplicate',drum=duplicate?resolveTrackType(track)==='midi-drums':program===null;
      if(!duplicate&&(!name||!drum&&(!Number.isInteger(program)||program<0||program>127)))throw Error('楽器を指定してください。');
      if(duplicate&&new Set([...(track.channels||[]),...(track.notes||[]).map(n=>n.channel)].filter(Boolean)).size>1)throw Error('複数チャンネルを含むトラックは先に分割してください。');
      const occupied=new Set(next.tracks.flatMap(t=>[t.channel,...(t.channels||[])]));
      const channel=drum?10:Array.from({length:16},(_,i)=>i+1).find(c=>c!==10&&!occupied.has(c));
      if(!channel)throw Error('空きMIDIチャンネルがありません。');
      focus='instrument-'+id();
      const added=duplicate?clone(track):{name,program,notes:[]};
      delete added.part;
      Object.assign(added,{id:focus,channel,channels:[channel],roleAssignment:'unassigned',userInstrument:true,
        trackType:drum?'midi-drums':'midi-melodic',muted:false});
      if(duplicate){
        added.name=String(track.name||'楽器').slice(0,72)+'（複製）';
        for(const note of added.notes)Object.assign(note,{id:id(),trackId:focus,channel});
        for(const key of ['programChanges','controlChanges','pitchBends'])for(const e of added[key]||[])e.channel=channel;
      }
      next.tracks.push(added);
      if(editor.measureLocks)editor.measureLocks.tracks.push({trackId:focus,legacyMeasures:[],legacyRanges:[],rangeLocks:[]});
      editor.trackStates[focus]=trackState(editor,focus);
      order.splice(duplicate?position+1:order.length,0,focus);
    }else if(action==='update'){
      if(!name)throw Error('トラック名を入力してください。');
      item.name=name;item.userInstrument=true;
      if(program!==undefined&&program!==item.program){
        if(!Number.isInteger(program)||program<0||program>127||resolveTrackType(item)==='midi-drums')throw Error('音色を確認してください。');
        item.program=program;
        delete item.sampleInstrument;
        item.programChanges=[{tick:0,channel:item.channel,program}];
      }
    }else if(action==='left'||action==='right'){
      const dest=position+(action==='left'?-1:1);
      if(dest<0||dest>=order.length)throw Error('これ以上移動できません。');
      [order[position],order[dest]]=[order[dest],order[position]];
    }else if(action==='remove'){
      const locks=lockDependency();
      if(!locks||order.length<2)throw Error('最後のトラックは削除できません。');
      if(item.notes.some(isNoteLocked)||locks.protectedRanges(data,core,track.id).length)
        throw Error('固定した音符または小節があります。解除後に削除できます。');
      if(editor.measureLocks?.tracks.find(t=>t.trackId===item.id)?.legacyMeasures.length)
        throw Error('旧形式で固定したトラックは削除できません。');
      order.splice(position,1);focus=order[Math.min(position,order.length-1)];
      // The three internal slots are retained for older projects and input
      // routing, but removed slots are never exported or shown while empty.
      const role=resolveCoreTrackRole(item);
      if(role){
        editor.removedCoreParts=[...new Set([...(editor.removedCoreParts||[]),role])];
        const blank=normalizeTrack({id:item.id},role);
        next.tracks[next.tracks.indexOf(item)]={...blank,removedSlot:true};
      }else{
        // Removal is a separate, narrow transaction. Validate exactly the
        // remaining tracks with the original lock state for those tracks.
        const remove=data=>{
          data.tracks=data.tracks.filter(t=>t.id!==item.id);
          delete data.editor.trackStates[item.id];
          if(data.editor.measureLocks)data.editor.measureLocks.tracks=data.editor.measureLocks.tracks.filter(t=>t.trackId!==item.id);
        };
        const retained=clone(data);remove(retained);remove(next);
        locks.validateEdit(retained,next,core);
        editor.trackOrder=order;
        session.undo.push(snapshot(session));if(session.undo.length>100)session.undo.shift();
        session.redo=[];session.midiData=next;
        if(session.coordinatedTimeline)coordinatedData.add(next);
      }
    }else throw Error('トラックの操作を確認してください。');
    editor.trackOrder=order;
    if(session.midiData!==next){
      const result=applyAtomicMidiSnapshot(session,data,next);
      if(!result.applied)throw Error(result.reason);
    }
    selectTrackById(session,focus);
    session.generatedCleanupPreview=null;session.songTransposePreview=null;
    updateDirty(session);
    return focus;
  }
  function setTrackInstrument(session,trackId,binding){
    const track=session?.midiData?.tracks?.find(t=>t.id===trackId);if(!track)throw Error('instrument-track-missing');
    let value=null;if(binding!==null){if(binding?.version!==undefined){if(!root.MusicStudioInstruments)throw Error('instrument-module-unavailable');value=root.MusicStudioInstruments.normalize(binding)}else{if(typeof binding?.assetId!=='string'||!binding.assetId||!Number.isInteger(binding.rootPitch)||binding.rootPitch<0||binding.rootPitch>127)throw Error('invalid-instrument-binding');value={assetId:binding.assetId,rootPitch:binding.rootPitch}}}
    return change(session,()=>{if(value===null)delete track.sampleInstrument;else track.sampleInstrument=clone(value)})
  }
  function setTrackMuted(session,trackId,muted){const track=session?.midiData?.tracks?.find(item=>item.id===trackId||item.part===trackId);if(!track||track.muted===(muted===true))return session;return change(session,()=>{track.muted=muted===true})}
  function quantizeTicks(ppq,resolution){const denominator=Number(String(resolution||'').split('/')[1]);return[4,8,16,32].includes(denominator)?Math.max(1,Math.round(ppq*4/denominator)):null}
  function quantizeSelectedStarts(session,resolution='1/16',context=createEditorContext(session)){const checked=validateEditorContext(session,context);if(!checked.ok)return{ok:false,changed:false,count:0,reason:'選択中のTrackが変更されたため、Quantizeを中止しました。',errors:checked.errors};const selection=selectedIds(session);if(!selection.length)return{ok:false,changed:false,count:0,reason:'ノートを選択してください'};if(session.selectionTrackId!==context.targetTrackId)return{ok:false,changed:false,count:0,reason:'選択中のTrackが変更されたため、Quantizeを中止しました。',errors:['stale-selection']};const track=checked.track,ids=new Set(selection),notes=editableNotes(track.notes.filter(note=>ids.has(note.id)));if(!notes.length)return{ok:false,changed:false,count:0,reason:'ノートを選択してください'};const step=quantizeTicks(session.midiData.ppq,resolution);if(!step)return{ok:false,changed:false,count:notes.length,reason:'Quantize値を選択してください'};const signature=session.midiData.timeSignature||{numerator:4,denominator:4},measureTicks=session.midiData.ppq*4/Number(signature.denominator||4)*Number(signature.numerator||4),totalTicks=session.coordinatedTimeline?measureStart(session,(Number(session.midiData.editor?.measureCount)||4)+1):Math.max(measureTicks,measureTicks*(Number(session.midiData.editor?.measureCount)||4)),starts=new Map(notes.map(note=>{const maxStart=Math.max(0,totalTicks-note.durationTicks),lastGrid=Math.max(0,Math.floor(maxStart/step)*step),nearest=session.coordinatedTimeline?snapTick(session,note.startTick,resolution):Math.round(note.startTick/step)*step;if(session.coordinatedTimeline){const pos=position({startTick:maxStart},session.midiData),limit=pos.measureStartTick+Math.floor((maxStart-pos.measureStartTick)/step)*step;return[note.id,Math.max(0,Math.min(limit,nearest))]}return[note.id,Math.max(0,Math.min(lastGrid,nearest))]})),changed=notes.some(note=>starts.get(note.id)!==note.startTick);if(changed)change(session,()=>{track.notes=track.notes.map(note=>starts.has(note.id)?normalizeNote({...note,startTick:starts.get(note.id)},note):note).sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch)});return{ok:true,changed,count:notes.length,resolution,targetTrackId:context.targetTrackId}}
  const CORRECTION_KEYS=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const CORRECTION_SCALES={Major:[0,2,4,5,7,9,11],Minor:[0,2,3,5,7,8,10],Pentatonic:[0,2,4,7,9],Chromatic:[0,1,2,3,4,5,6,7,8,9,10,11]};
  function correctionKeys(){return[...CORRECTION_KEYS]}
  function correctionScalePitchClasses(key='C',scale='Major'){if(scale==='Chromatic'||!CORRECTION_SCALES[scale])return[];const rootPitch=CORRECTION_KEYS.indexOf(key),root=rootPitch<0?0:rootPitch;return CORRECTION_SCALES[scale].map(offset=>(root+offset)%12).sort((a,b)=>a-b)}
  function transposeSemitones(fromKey='C',toKey='C',direction='shortest'){const from=CORRECTION_KEYS.indexOf(fromKey),to=CORRECTION_KEYS.indexOf(toKey);if(from<0||to<0)return null;const upward=(to-from+12)%12;if(direction==='up')return upward;if(direction==='down')return upward===0?0:upward-12;return upward>6?upward-12:upward}
  function transposeOptions(input={}){const target=['all','selected','measures'].includes(input.target)?input.target:'all',direction=['shortest','up','down'].includes(input.direction)?input.direction:'shortest';return{fromKey:CORRECTION_KEYS.includes(input.fromKey)?input.fromKey:'C',toKey:CORRECTION_KEYS.includes(input.toKey)?input.toKey:'C',target,measureFrom:Number(input.measureFrom),measureTo:Number(input.measureTo),direction}}
  function transposeTargetIds(session,options,track=currentTrack(session)){const notes=editableNotes(track?.notes||[]);if(options.target==='selected'){const ids=new Set(selectedIds(session));return new Set(session.selectionTrackId===track?.id?notes.filter(note=>ids.has(note.id)).map(note=>note.id):[])}if(options.target==='measures'){const from=measureStart(session,options.measureFrom),to=measureStart(session,options.measureTo+1);return new Set(notes.filter(note=>note.startTick<to&&note.startTick+note.durationTicks>from).map(note=>note.id))}return new Set(notes.map(note=>note.id))}
  function previewTranspose(session,input={},context=createEditorContext(session)){const checked=validateEditorContext(session,context);if(!checked.ok)return{ok:false,reason:'選択中のTrackが変更されたため、移調Previewを中止しました。',errors:checked.errors};if(context.corePartAlias&&context.corePartAlias!=='melody'&&!(input.scope==='instrument'&&context.corePartAlias==='bass'))return{ok:false,reason:'このメロディー補正操作はMelody専用です。'};if(!context.corePartAlias&&!['midi-melodic','midi-drums'].includes(context.trackType))return{ok:false,reason:'キー一括移調はMelodyまたはExternal MIDI Trackで使用できます。'};const track=checked.track,options={...transposeOptions(input),...(input.scope==='instrument'?{scope:'instrument'}:{})},measureCount=Math.max(4,Number(session.midiData.editor?.measureCount)||4);if(options.target==='measures'&&(!Number.isInteger(options.measureFrom)||!Number.isInteger(options.measureTo)||options.measureFrom<1||options.measureTo<options.measureFrom||options.measureTo>measureCount))return{ok:false,reason:`小節範囲は1〜${measureCount}の範囲で、開始小節を終了小節以下にしてください。`};const targetIds=transposeTargetIds(session,options,track);if(!targetIds.size)return{ok:false,reason:options.target==='selected'?'移調するノートを選択してください。':'指定した対象に移調できるノートがありません。'};const semitones=transposeSemitones(options.fromKey,options.toKey,options.direction),originalNotes=clone(track.notes),outOfRange=originalNotes.filter(note=>targetIds.has(note.id)&&(note.pitch+semitones<0||note.pitch+semitones>127)).map(note=>({id:note.id,pitch:note.pitch,resultPitch:note.pitch+semitones,startTick:note.startTick}));if(outOfRange.length)return{ok:false,reason:`MIDI音域外になるノートがあります：${outOfRange.map(note=>`${note.id} (Note ${note.pitch} → ${note.resultPitch})`).join('、')}`,outOfRange,semitones};const transposedNotes=originalNotes.map(note=>targetIds.has(note.id)?normalizeNote({...note,pitch:note.pitch+semitones},note):clone(note)).sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);session.correctionPreview=null;session.noteLengthPreview=null;session.transposePreview={version:1,targetTrackId:context.targetTrackId,options,semitones,targetNoteIds:[...targetIds],originalNotes,transposedNotes};return{ok:true,preview:session.transposePreview}}
  function cancelTranspose(session){session.transposePreview=null;return session}
  const songTransposeProof=new WeakMap();
  function isPitchedInstrument(track){
    return !!track&&resolveTrackType(track)===TRACK_TYPES.MIDI_MELODIC&&resolveCoreTrackRole(track)!=='drums'&&
      track.roleAssignment!=='drums'&&track.isDrum!==true&&track.drumCandidate!==true&&Number(track.channel)!==10;
  }
  function songTransposeTracks(session){return(session?.midiData?.tracks||[]).filter(isPitchedInstrument)}
  function previewInstrumentTranspose(session,input={}){
    const track=currentTrack(session);
    if(!isPitchedInstrument(track))return {ok:false,reason:'音程のある楽器を選んでください。'};
    if(!CORRECTION_KEYS.includes(input.fromKey)||!CORRECTION_KEYS.includes(input.toKey)||input.fromKey===input.toKey)
      return {ok:false,reason:'異なる移調元と移調先を指定してください。'};
    return previewTranspose(session,{...input,scope:'instrument',target:'all'});
  }
  // A tempo operation has its own history entry. No arbitrary MIDI snapshot
  // can be passed through this path and the source audio stays immutable.
  function commitSongTempo(session,bpm,map){
    if(!Number.isFinite(bpm)||bpm<20||bpm>400)throw Error('invalid-song-tempo');
    const next={...session.midiData,tempo:bpm,tempoMap:normalizeTempoMap(map,bpm)};
    if(session.coordinatedTimeline){
      root.MusicStudioMeasureLocks.readState(next,root.MusicStudioEditor);
      root.MusicStudioMeterMap.createTimeline(next);
      coordinatedData.add(next);
    }
    session.undo.push(snapshot(session));if(session.undo.length>100)session.undo.shift();
    session.redo=[];session.midiData=next;
    session.songTransposePreview=session.tempoChangePreview=session.transposePreview=null;
    session.correctionPreview=session.noteLengthPreview=session.scopedMidiRepairPreview=session.generatedCleanupPreview=null;
    updateDirty(session);
  }
  function songHarmonyPending(session){return JSON.stringify(session.songHarmony)!==JSON.stringify(session.savedSongHarmony)}
  function markSongHarmonySaved(session,value){session.savedSongHarmony=clone(value);updateDirty(session)}
  const SONG_PITCHES={C:0,'C#':1,Db:1,D:2,'D#':3,Eb:3,E:4,Fb:4,'E#':5,F:5,'F#':6,Gb:6,G:7,'G#':8,Ab:8,A:9,'A#':10,Bb:10,B:11,Cb:11,'B#':0};
  function transposeSongSymbol(value,semitones){
    if(value==null||value==='')return value;
    if(typeof value!=='string')throw Error('invalid-harmony-symbol');
    // A slash in the key selector can denote enharmonic aliases; chord inversions
    // also transpose both pitch names. Roman degrees and no-chord are relative.
    if(/^(?:N\.?C\.?|[b#]?[ivIV]+(?:[0-9+°ø-]*))$/.test(value))return value;
    const pieces=value.replace(/♯/g,'#').replace(/♭/g,'b').split('/');
    return pieces.map(piece=>{const m=/^([A-G](?:#|b)?)(.*)$/.exec(piece);if(!m||SONG_PITCHES[m[1]]==null)throw Error('unsupported-harmony-symbol: '+value);return CORRECTION_KEYS[(SONG_PITCHES[m[1]]+semitones+120)%12]+m[2]}).join('/');
  }
  function transposeChordEntry(entry,semitones){
    if(typeof entry==='string')return transposeSongSymbol(entry,semitones);
    if(!entry||typeof entry!=='object'||Array.isArray(entry))throw Error('invalid-chord-entry');
    const next=clone(entry);let found=false;
    for(const field of ['chord','symbol','root','bass'])if(Object.hasOwn(next,field)){next[field]=transposeSongSymbol(next[field],semitones);found=true}
    if(Object.hasOwn(next,'chords')){if(!Array.isArray(next.chords))throw Error('unsupported-chord-list');next.chords=next.chords.map(item=>transposeChordEntry(item,semitones));found=true}
    if(!found)throw Error('unsupported-chord-entry');return next;
  }
  function transposeKeySignature(entry,semitones){
    if(!entry||!Number.isInteger(entry.sharps)||Math.abs(entry.sharps)>7||typeof entry.minor!=='boolean')throw Error('invalid-key-signature');
    const pitch=((entry.sharps*7+(entry.minor?9:0))+semitones+120)%12;
    const options=Array.from({length:15},(_,i)=>i-7).filter(n=>((n*7+(entry.minor?9:0)+120)%12)===pitch).sort((a,b)=>Math.abs(a)-Math.abs(b)||a-b);
    return {...clone(entry),sharps:options[0]};
  }
  function songTransposeSignature(session){return JSON.stringify({midiData:session.midiData,harmony:session.songHarmony})}
  function previewSongTranspose(session,input={}){
    if(session)session.songTransposePreview=null;
    if(!session||!CORRECTION_KEYS.includes(input.fromKey)||!CORRECTION_KEYS.includes(input.toKey))return{ok:false,reason:'有効な移調元・移調先Keyを指定してください。'};
    const options=transposeOptions({...input,target:'all'}),tracks=songTransposeTracks(session),semitones=transposeSemitones(options.fromKey,options.toKey,options.direction),outOfRange=[];
    if(!tracks.length)return{ok:false,reason:'移調できる旋律Trackがありません。'};
    if(semitones===0)return{ok:false,reason:'移調元と移調先が同じです。'};
    // Partial skipping of fixed notes would break whole-song harmony. Reject
    // the transaction so the user can explicitly unlock before previewing.
    if(tracks.some(track=>(track.notes||[]).some(note=>isNoteLocked(note)||protectedNote(session,track,note))))return{ok:false,reason:'固定された音符・小節があります。曲全体の移調前に固定を解除してください。'};
    try{
      const items=tracks.map(track=>{const originalNotes=clone(track.notes||[]);for(const note of originalNotes)if(!Number.isInteger(note.pitch)||note.pitch+semitones<0||note.pitch+semitones>127)outOfRange.push({trackId:String(track.id),id:note.id,pitch:note.pitch,resultPitch:note.pitch+semitones});return{trackId:String(track.id),targetNoteIds:originalNotes.map(n=>n.id),transposedNotes:originalNotes.map(note=>({...note,pitch:note.pitch+semitones}))}});
      if(outOfRange.length)return{ok:false,reason:'MIDI音域外になるため曲全体の移調を中止しました。',outOfRange,semitones};
      const harmony={...clone(session.songHarmony),key:transposeSongSymbol(session.songHarmony.key,semitones),chordProgressions:session.songHarmony.chordProgressions.map(item=>transposeChordEntry(item,semitones))},nextMidi=clone(session.midiData);
      for(const item of items)getTrackById(nextMidi.tracks,item.trackId).notes=clone(item.transposedNotes);
      const total=(nextMidi.songPitch??0)+semitones;
      if(!Number.isSafeInteger(total)||Math.abs(total)>127)throw Error('song-pitch-out-of-range');
      if(total)nextMidi.songPitch=total;
      else delete nextMidi.songPitch;
      if(nextMidi.sectionChords)nextMidi.sectionChords=nextMidi.sectionChords.map(chord=>transposeChordEntry(chord,semitones));
      if(nextMidi.keySignature)nextMidi.keySignature=transposeKeySignature(nextMidi.keySignature,semitones);
      if(nextMidi.keySignatureMap!=null){if(!Array.isArray(nextMidi.keySignatureMap))throw Error('invalid-key-map');nextMidi.keySignatureMap=nextMidi.keySignatureMap.map(item=>transposeKeySignature(item,semitones))}
      session.correctionPreview=null;session.noteLengthPreview=null;session.transposePreview=null;session.songTransposePreview={version:2,options,semitones,sourceSignature:songTransposeSignature(session),nextMidi,harmony,targetTrackIds:items.map(item=>item.trackId),targetNoteCount:items.reduce((n,item)=>n+item.targetNoteIds.length,0)};
      songTransposeProof.set(session.songTransposePreview,JSON.stringify(session.songTransposePreview));
      return{ok:true,preview:session.songTransposePreview};
    }catch(error){return{ok:false,reason:'Key・コード情報を安全に移調できません。'+error.message}}
  }
  function cancelSongTranspose(session){session.songTransposePreview=null;return session}
  function applySongTranspose(session){
    const preview=session?.songTransposePreview;if(!preview)return{ok:false,reason:'先に曲全体の移調Previewを作成してください。'};
    if(songTransposeProof.get(preview)!==JSON.stringify(preview))return{ok:false,reason:'移調Previewが変更されました。作り直してください。'};
    if(songTransposeSignature(session)!==preview.sourceSignature)return{ok:false,reason:'曲またはKey・コードが変更されました。Previewを作り直してください。'};
    try{change(session,()=>{session.midiData=clone(preview.nextMidi);session.songHarmony=clone(preview.harmony);session.projectContext.chordProgressions=clone(preview.harmony.chordProgressions);session.selectionTrackId=null;session.selectedNoteId=null;session.selectedNoteIds=[]},false,preview.semitones)}catch(error){return{ok:false,reason:error.message}}
    session.songTransposePreview=null;return{ok:true,applied:true,semitones:preview.semitones,trackCount:preview.targetTrackIds.length,noteCount:preview.targetNoteCount};
  }
  function applyTranspose(session,context=createEditorContext(session)){const preview=session.transposePreview;if(!preview)return session;const checked=validateEditorContext(session,context),errors=[...checked.errors];if(preview.targetTrackId!==context?.targetTrackId)errors.push('stale-preview');if(errors.length)return{ok:false,reason:'選択中のTrackが変更されたため、移調Previewを適用できません。',errors:[...new Set(errors)]};change(session,()=>{checked.track.notes=clone(preview.transposedNotes)});session.transposePreview=null;return session}
  const NOTE_LENGTHS={current:null,'1/1':4,'1/2':2,'1/4':1,'1/8':.5,'1/16':.25,'1/32':.125,'dotted-1/4':1.5,'dotted-1/8':.75,'dotted-1/16':.375,'triplet-1/4':2/3,'triplet-1/8':1/3,'triplet-1/16':1/6};
  function noteLengthTicks(ppq,length='current'){return Object.hasOwn(NOTE_LENGTHS,length)&&NOTE_LENGTHS[length]!=null?Math.max(1,Math.round(ppq*NOTE_LENGTHS[length])):null}
  function setSelectedNoteLength(session,length){const durationTicks=noteLengthTicks(session?.midiData?.ppq,length),notes=editableNotes(selectedNotes(session));if(durationTicks==null)return{ok:false,reason:'invalid-length',changed:false,count:0};if(!notes.length)return{ok:false,reason:'no-selection',changed:false,count:0,durationTicks};if(notes.every(note=>note.durationTicks===durationTicks))return{ok:true,changed:false,count:notes.length,durationTicks};updateSelectedNotes(session,{durationTicks});return{ok:true,changed:true,count:notes.length,durationTicks}}
  function noteLengthOptions(input={}){return{target:['all','selected','measures'].includes(input.target)?input.target:'all',measureFrom:Number(input.measureFrom),measureTo:Number(input.measureTo),length:Object.hasOwn(NOTE_LENGTHS,input.length)?input.length:'current'}}
  function noteLengthTargetIds(session,options,track=currentTrack(session)){const notes=editableNotes(track?.notes||[]);if(options.target==='selected'){const ids=new Set(selectedIds(session));return new Set(session.selectionTrackId===track?.id?notes.filter(note=>ids.has(note.id)).map(note=>note.id):[])}if(options.target==='measures'){const from=measureStart(session,options.measureFrom),to=measureStart(session,options.measureTo+1);return new Set(notes.filter(note=>note.startTick<to&&note.startTick+note.durationTicks>from).map(note=>note.id))}return new Set(notes.map(note=>note.id))}
  function previewNoteLength(session,input={},context=createEditorContext(session)){const checked=validateEditorContext(session,context);if(!checked.ok)return{ok:false,reason:'選択中のTrackが変更されたため、ノート長Previewを中止しました。',errors:checked.errors};if(context.corePartAlias&&context.corePartAlias!=='melody')return{ok:false,reason:'ノート長一括変更はMelody専用です。'};if(!context.corePartAlias&&!['midi-melodic','midi-drums'].includes(context.trackType))return{ok:false,reason:'ノート長一括変更はMelodyまたはExternal MIDI Trackで使用できます。'};const track=checked.track,options=noteLengthOptions(input),measureCount=Math.max(4,Number(session.midiData.editor?.measureCount)||4);if(options.target==='measures'&&(!Number.isInteger(options.measureFrom)||!Number.isInteger(options.measureTo)||options.measureFrom<1||options.measureTo<options.measureFrom||options.measureTo>measureCount))return{ok:false,reason:`小節範囲は1〜${measureCount}の範囲で、開始小節を終了小節以下にしてください。`};const targetIds=noteLengthTargetIds(session,options,track);if(!targetIds.size)return{ok:false,reason:options.target==='selected'?'長さを変更するノートを選択してください。':'指定した対象にノートがありません。'};const durationTicks=noteLengthTicks(session.midiData.ppq,options.length),originalNotes=clone(track.notes),changedNotes=originalNotes.map(note=>targetIds.has(note.id)&&durationTicks!=null?normalizeNote({...note,durationTicks},note):clone(note)).sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);session.correctionPreview=null;session.transposePreview=null;session.noteLengthPreview={version:2,targetTrackId:context.targetTrackId,selectionTrackId:options.target==='selected'?session.selectionTrackId:null,selectedNoteIds:options.target==='selected'?[...selectedIds(session)]:[],options,durationTicks,targetNoteIds:[...targetIds],originalNotes,changedNotes};return{ok:true,preview:session.noteLengthPreview}}
  function cancelNoteLength(session){session.noteLengthPreview=null;return session}
  function applyNoteLength(session,context=createEditorContext(session)){const preview=session.noteLengthPreview;if(!preview)return session;const checked=validateEditorContext(session,context),errors=[...checked.errors];if(preview.targetTrackId!==context?.targetTrackId)errors.push('stale-preview');if(preview.options?.target==='selected'&&(session.selectionTrackId!==preview.selectionTrackId||JSON.stringify(selectedIds(session))!==JSON.stringify(preview.selectedNoteIds)))errors.push('stale-selection');if(errors.length)return{ok:false,reason:'選択中のTrackまたはノート選択が変更されたため、ノート長Previewを適用できません。',errors:[...new Set(errors)]};change(session,()=>{checked.track.notes=clone(preview.changedNotes)});session.noteLengthPreview=null;return session}
  function correctionOptions(session,input,correctDuration=true,cleanShortOverlaps=true){session.noteLengthPreview=null;if(typeof input==='string'||input==null)return{key:'C',scale:'Chromatic',quantize:input||'1/16',strength:100,swing:0,target:'all',measureFrom:1,measureTo:1,correctDuration,cleanShortOverlaps};const source=input||{},target=['all','selected','measures'].includes(source.target)?source.target:'all',measureFrom=int(source.measureFrom,1,10000,1),measureTo=int(source.measureTo,measureFrom,10000,measureFrom);return{key:CORRECTION_KEYS.includes(source.key)?source.key:'C',scale:CORRECTION_SCALES[source.scale]?source.scale:'Major',quantize:['OFF','1/4','1/8','1/16','1/32'].includes(source.quantize)?source.quantize:'1/16',strength:int(source.strength,0,100,100),swing:int(source.swing,0,100,0),target,measureFrom,measureTo,correctDuration:source.correctDuration===true,cleanShortOverlaps:source.cleanShortOverlaps===true}}
  function nearestScalePitch(pitch,key,scale){if(scale==='Chromatic')return pitch;const rootPitch=CORRECTION_KEYS.indexOf(key),allowed=new Set(CORRECTION_SCALES[scale].map(offset=>(rootPitch+offset)%12));for(let distance=0;distance<12;distance++){const lower=pitch-distance,upper=pitch+distance;if(lower>=0&&allowed.has(lower%12))return lower;if(upper<=127&&allowed.has(upper%12))return upper}return pitch}
  function correctionTargetIds(session,options,track=currentTrack(session)){const notes=editableNotes(track?.notes||[]);if(options.target==='selected'){const ids=new Set(selectedIds(session));return new Set(session.selectionTrackId===track?.id?notes.filter(note=>ids.has(note.id)).map(note=>note.id):[])}if(options.target==='measures'){const from=measureStart(session,options.measureFrom),to=measureStart(session,options.measureTo+1);return new Set(notes.filter(note=>note.startTick<to&&note.startTick+note.durationTicks>from).map(note=>note.id))}return new Set(notes.map(note=>note.id))}
  function samePerformanceLane(a,b){if(a.pitch!==b.pitch)return false;return a.inputChannel==null||b.inputChannel==null||Number(a.inputChannel)===Number(b.inputChannel)}
  function trimShortSamePitchOverlaps(notes,ppq,options={}){
    const maxOverlapTicks=Math.max(1,Math.round(Number(options.maxOverlapTicks) || ppq/2)),maxOverlapRatio=Math.min(.5,Math.max(.01,Number(options.maxOverlapRatio)||.25)),corrected=notes.map(note=>normalizeNote(note,note)).sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch),adjustments=[];
    for(let index=0;index<corrected.length;index++){const previous=corrected[index];if(isNoteLocked(previous))continue;let next=null;for(let candidate=index+1;candidate<corrected.length;candidate++){if(samePerformanceLane(previous,corrected[candidate])){next=corrected[candidate];break}}if(!next)continue;const overlap=previous.startTick+previous.durationTicks-next.startTick,ratio=overlap/previous.durationTicks,newDuration=next.startTick-previous.startTick;if(overlap>0&&overlap<=maxOverlapTicks&&ratio<=maxOverlapRatio&&newDuration>=1){adjustments.push({noteId:previous.id,pitch:previous.pitch,overlapTicks:overlap,originalDurationTicks:previous.durationTicks,correctedDurationTicks:newDuration});previous.durationTicks=newDuration}}
    return{notes:corrected,adjustments,maxOverlapTicks,maxOverlapRatio}
  }
  function correctedNotes(notes,ppq,resolution,correctDuration=true,cleanShortOverlaps=true){const step=quantizeTicks(ppq,resolution);if(!step)throw Error('クオンタイズ解像度は1/4、1/8、1/16、1/32から選択してください。');const quantized=notes.map(note=>normalizeNote({...note,startTick:Math.max(0,Math.round(note.startTick/step)*step),durationTicks:correctDuration?Math.max(step,Math.round(note.durationTicks/step)*step):note.durationTicks},note)).sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);return cleanShortOverlaps?trimShortSamePitchOverlaps(quantized,ppq).notes:quantized}
  function generatedMidiTracks(session){return(session?.midiData?.tracks||[]).filter(track=>!resolveCoreTrackRole(track)&&['midi-melodic','midi-drums'].includes(resolveTrackType(track)))}
  function cleanupSourceSignature(tracks){return JSON.stringify(tracks.map(track=>({id:String(track.id),notes:track.notes||[]})))}
  function generatedCleanupOptions(input={}){return{quantize:['OFF','1/4','1/8','1/16','1/32'].includes(input.quantize)?input.quantize:'OFF',removeDuplicates:input.removeDuplicates!==false,cleanShortOverlaps:input.cleanShortOverlaps!==false}}
  function cleanGeneratedTrack(track,ppq,options,session){const original=clone(track.notes||[]),seen=new Map(),withoutDuplicates=[];let duplicatesRemoved=0;for(const note of original){const key=`${note.pitch}:${note.startTick}:${note.durationTicks}:${note.velocity}:${note.inputChannel??''}`,prior=seen.get(key);if(options.removeDuplicates&&prior){if(isNoteLocked(note)&&!isNoteLocked(prior.note)){withoutDuplicates[prior.index]=clone(note);seen.set(key,{note,index:prior.index})}duplicatesRemoved++;continue}seen.set(key,{note,index:withoutDuplicates.length});withoutDuplicates.push(clone(note))}const step=options.quantize==='OFF'?null:quantizeTicks(ppq,options.quantize),quantized=withoutDuplicates.map(note=>isNoteLocked(note)||!step?clone(note):normalizeNote({...note,startTick:Math.max(0,session?.coordinatedTimeline?snapTick(session,note.startTick,options.quantize):Math.round(note.startTick/step)*step)},note)),cleanup=options.cleanShortOverlaps?trimShortSamePitchOverlaps(quantized,ppq):{notes:quantized,adjustments:[]},cleanedNotes=cleanup.notes.sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch),quantizedCount=step?withoutDuplicates.filter((note,index)=>!isNoteLocked(note)&&note.startTick!==quantized[index].startTick).length:0;return{originalNotes:original,cleanedNotes,summary:{duplicatesRemoved,overlapsTrimmed:cleanup.adjustments.length,quantized:quantizedCount,notesBefore:original.length,notesAfter:cleanedNotes.length}}}
  function previewGeneratedMidiCleanup(session,input={}){const tracks=generatedMidiTracks(session);if(!tracks.length)return{ok:false,reason:'整理できるExternal MIDI Trackがありません。'};const options=generatedCleanupOptions(input),sourceSignature=cleanupSourceSignature(tracks),items=tracks.map(track=>({trackId:String(track.id),trackName:resolveTrackDisplayName(track),...cleanGeneratedTrack(track,session.midiData.ppq,options,session)})),summary=items.reduce((value,item)=>{value.tracks++;for(const key of['duplicatesRemoved','overlapsTrimmed','quantized','notesBefore','notesAfter'])value[key]+=item.summary[key];return value},{tracks:0,duplicatesRemoved:0,overlapsTrimmed:0,quantized:0,notesBefore:0,notesAfter:0});session.correctionPreview=null;session.transposePreview=null;session.noteLengthPreview=null;session.generatedCleanupPreview={version:1,options,sourceSignature,tracks:items,summary};return{ok:true,preview:session.generatedCleanupPreview}}
  function cancelGeneratedMidiCleanup(session){session.generatedCleanupPreview=null;return{ok:true,cancelled:true}}
  function applyGeneratedMidiCleanup(session){const preview=session?.generatedCleanupPreview;if(!preview)return{ok:false,reason:'先にPreviewを作成してください。'};const tracks=generatedMidiTracks(session);if(cleanupSourceSignature(tracks)!==preview.sourceSignature)return{ok:false,reason:'TrackまたはNoteが変更されたため、Previewを作り直してください。'};const byId=new Map(preview.tracks.map(item=>[item.trackId,item]));change(session,()=>{for(const track of tracks){const item=byId.get(String(track.id));if(item)track.notes=clone(item.cleanedNotes)}session.selectionTrackId=null;session.selectedNoteId=null;session.selectedNoteIds=[]});return{ok:true,applied:true,summary:clone(preview.summary)}}
  function previewCorrection(session,resolution='1/16',correctDuration=true,cleanShortOverlaps=true,context=createEditorContext(session)){const checked=validateEditorContext(session,context);if(!checked.ok)return{ok:false,reason:'選択中のTrackが変更されたため、Melody Correction Previewを中止しました。',errors:checked.errors};if(resolveTrackCapabilities(checked.track).supportsPitchCorrection!==true)return{ok:false,reason:'Melody Correctionは音程補正に対応するTrackでのみ使用できます。'};const options=correctionOptions(session,resolution,correctDuration,cleanShortOverlaps),track=checked.track,originalNotes=clone(track.notes),targets=correctionTargetIds(session,options,track);if(options.target==='selected'&&!targets.size)return{ok:false,reason:'補正するノートを選択してください。'};const step=options.quantize==='OFF'?null:quantizeTicks(session.midiData.ppq,options.quantize),amount=options.strength/100,corrected=originalNotes.map(note=>{if(!targets.has(note.id))return clone(note);let startTick=note.startTick,durationTicks=note.durationTicks,pitch=note.pitch;if(step){let quantized=session.coordinatedTimeline?snapTick(session,startTick,options.quantize):Math.round(startTick/step)*step;if(options.swing&&Math.round(quantized/step)%2===1)quantized+=Math.round(step*.5*options.swing/100);startTick=Math.max(0,Math.round(startTick+(quantized-startTick)*amount));if(options.correctDuration)durationTicks=Math.max(1,Math.round(durationTicks+(Math.max(step,Math.round(durationTicks/step)*step)-durationTicks)*amount))}const scalePitch=nearestScalePitch(pitch,options.key,options.scale);pitch=Math.max(0,Math.min(127,Math.round(pitch+(scalePitch-pitch)*amount)));return normalizeNote({...note,startTick,durationTicks,pitch},note)}).sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch),cleanup=options.cleanShortOverlaps?trimShortSamePitchOverlaps(corrected,session.midiData.ppq):{notes:corrected,adjustments:[]};session.transposePreview=null;session.correctionPreview={version:4,targetTrackId:context.targetTrackId,selectionTrackId:options.target==='selected'?session.selectionTrackId:null,selectedNoteIds:options.target==='selected'?[...selectedIds(session)]:[],resolution:options.quantize,correctDuration:options.correctDuration,cleanShortOverlaps:options.cleanShortOverlaps,options,targetNoteIds:[...targets],viewMode:'corrected',overlapAdjustments:cleanup.adjustments,originalNotes,correctedNotes:cleanup.notes};return{ok:true,preview:session.correctionPreview}}
  function cancelCorrection(session){session.correctionPreview=null;return session}
  function applyCorrection(session,context=createEditorContext(session)){const preview=session.correctionPreview;if(!preview)return session;const checked=validateEditorContext(session,context),errors=[...checked.errors];if(preview.targetTrackId!==context?.targetTrackId)errors.push('stale-preview');if(resolveTrackCapabilities(checked.track).supportsPitchCorrection!==true)errors.push('unsupported-track');if(preview.options?.target==='selected'&&(session.selectionTrackId!==preview.selectionTrackId||JSON.stringify(selectedIds(session))!==JSON.stringify(preview.selectedNoteIds)))errors.push('stale-selection');if(errors.length)return{ok:false,reason:'選択中のTrackまたはノート選択が変更されたため、Melody Correction Previewを適用できません。',errors:[...new Set(errors)]};change(session,()=>{checked.track.notes=clone(preview.correctedNotes);session.selectionTrackId=null;session.selectedNoteId=null;session.selectedNoteIds=[]});session.correctionPreview=null;return session}
  function applyScopedMidiRepair(session,repair){
    if(!repair?.ok||typeof repair.trackId!=='string'||!Array.isArray(repair.afterNotes)||typeof repair.sourceSignature!=='string')return{ok:false,reason:'invalid-preview'};
    const track=getTrackById(session?.midiData?.tracks,repair.trackId);
    if(!track||track.id!==currentTrackId(session)||JSON.stringify(track.notes)!==repair.sourceSignature)return{ok:false,reason:'stale-preview'};
    if(resolveCoreTrackRole(track)||!['midi-melodic','midi-drums'].includes(resolveTrackType(track)))return{ok:false,reason:'not-external-midi'};
    const from=repair.measureFrom,to=repair.measureTo,bar=measureTicks(session);
    if(!Number.isInteger(from)||!Number.isInteger(to)||from<1||to<from)return{ok:false,reason:'invalid-range'};
    const start=measureStart(session,from),end=measureStart(session,to+1),original=new Map(track.notes.map(note=>[note.id,note])),afterIds=new Set(),lockedMeasures=new Set(session.lockedMeasures||[]);
    const touchesLockedMeasure=note=>{if(session.coordinatedTimeline)return protectedNote(session,track,note);const first=Math.floor(note.startTick/bar)+1,last=Math.floor((note.startTick+note.durationTicks-1)/bar)+1;for(let measure=first;measure<=last;measure++)if(lockedMeasures.has(measure))return true;return false};
    for(const note of repair.afterNotes){
      if(afterIds.has(note.id))return{ok:false,reason:'duplicate-id'};
      afterIds.add(note.id);
      const before=original.get(note.id);
      if(!before)return{ok:false,reason:'unexpected-note'};
      if(!Number.isInteger(note.startTick)||!Number.isInteger(note.durationTicks)||note.durationTicks<1)return{ok:false,reason:'invalid-note'};
      if(touchesLockedMeasure(note)&&JSON.stringify(note)!==JSON.stringify(before))return{ok:false,reason:'out-of-range'};
      if((before.locked||touchesLockedMeasure(before)||before.startTick<start||before.startTick>=end||before.startTick+before.durationTicks>end)&&JSON.stringify(note)!==JSON.stringify(before))return{ok:false,reason:'out-of-range'};
      if(note.startTick<start||note.startTick>=end||note.startTick+note.durationTicks>end){if(JSON.stringify(note)!==JSON.stringify(before))return{ok:false,reason:'out-of-range'}}
      const beforeMetadata=clone(before),afterMetadata=clone(note);
      delete beforeMetadata.startTick;delete beforeMetadata.durationTicks;delete afterMetadata.startTick;delete afterMetadata.durationTicks;
      if(JSON.stringify(beforeMetadata)!==JSON.stringify(afterMetadata))return{ok:false,reason:'unexpected-note-change'};
    }
    for(const note of track.notes){if(!afterIds.has(note.id)&&(note.locked||touchesLockedMeasure(note)||note.startTick<start||note.startTick>=end||note.startTick+note.durationTicks>end))return{ok:false,reason:'out-of-range'}}
    if(JSON.stringify(track.notes)===JSON.stringify(repair.afterNotes))return{ok:true,applied:false,changes:[]};
    change(session,()=>{track.notes=clone(repair.afterNotes);session.selectionTrackId=null;session.selectedNoteId=null;session.selectedNoteIds=[]});
    return{ok:true,applied:true,changes:clone(repair.changes||[])};
  }
  function position(note,midiData){if(coordinatedData.has(midiData))return meterPosition(midiData,note.startTick);const ticksPerBeat=midiData.ppq*4/midiData.timeSignature.denominator,ticksPerMeasure=ticksPerBeat*midiData.timeSignature.numerator;return{measure:Math.floor(note.startTick/ticksPerMeasure)+1,beat:(note.startTick%ticksPerMeasure)/ticksPerBeat+1,ticksPerBeat,ticksPerMeasure}}
  root.MusicStudioEditor={manageMidiTrack,visibleMidiTracks,PARTS,TRACK_TYPES,TRACK_ROLES,CORE_TRACK_SLOTS,ROLE_CARDINALITY,createTrackRegistry,getTrackById,validateTrackRegistry,resolveEditorTrack,currentTrackId,createEditorContext,validateEditorContext,resolveTrackType,resolveTrackRole,resolveCoreTrackSlot,resolveTrackDisplayName,resolveTrackCapabilities,normalizeTrackClassification,resolveCoreTrackRole,isCoreTrack,isKnownTrack,isDrumTrack,normalizeNote,isNoteLocked,editableNotes,normalizeEditRange,measureRangeToTicks,notesInRange,editableNotesInRange,createPartialEditRequest,validatePartialEditRequest,createPartialEditResult,validatePartialEditResult,createPartialEditAIInput,parsePartialEditAIOutput,validatePartialEditAIOutput,createPartialEditInstruction,validatePartialEditInstruction,createPartialEditPromptContext,createPartialEditProviderPayload,validatePartialEditProviderPayload,createPartialEditProviderExecutionResult,validatePartialEditProviderExecutionResult,extractPartialEditProviderOutput,createPartialEditProviderConfig,validatePartialEditProviderConfig,executePartialEditProviderRequest,runPartialEditLiveApiSmokeTest,createPartialEditPreview,validatePartialEditPreview,applyPartialEditPreview,createPartialEditSession,attachPartialEditResult,attachPartialEditPreview,applyPartialEditSession,cancelPartialEditSession,setEditRange,normalizeTrack,normalizeMidiData,createSession,currentTrack,selectedIds,selectedNotes,selectPart,selectTrackById,selectNote,selectAllNotes,clearNoteSelection,addNote,addNotes,addNotesToPart,addNotesToTrack,updateNote,updateSelectedNotes,moveSelected,resizeSelected,setSelectedVelocity,matchSelectedDuration,matchSelectedVelocity,deleteSelected,lockSelectedNotes,unlockSelectedNotes,undo,redo,copy,paste,duplicateSelected,extendTimelineMeasures,removeTimelineMeasures,toggleMeasure,setSelectedMeasures,toggleLockSelected,prepareRegeneration,makeDrumCandidate,makeBassCandidate,setCandidate,applyCandidate,setTrackInstrument,setTrackMuted,quantizeTicks,quantizeSelectedStarts,correctionKeys,correctionScalePitchClasses,transposeSemitones,previewTranspose,cancelTranspose,applyTranspose,songTransposeTracks,previewSongTranspose,cancelSongTranspose,applySongTranspose,noteLengthTicks,setSelectedNoteLength,previewNoteLength,cancelNoteLength,applyNoteLength,trimShortSamePitchOverlaps,correctedNotes,previewCorrection,cancelCorrection,applyCorrection,setLoopRange,setLoopEnabled,applyReviewedMeter,reviewedMeterData,applyAtomicMidiSnapshot,songHarmonyPending,markSongHarmonySaved,projectSectionsSnapshot,projectSectionsSavedSnapshot,projectSectionsPending,markProjectSectionsSaved,updateDirty,markSaved,position,clone};
  Object.assign(root.MusicStudioEditor,{generatedMidiTracks,previewGeneratedMidiCleanup,cancelGeneratedMidiCleanup,applyGeneratedMidiCleanup,applyScopedMidiRepair});
  root.MusicStudioEditor.normalizeTempoMap=normalizeTempoMap;
  Object.assign(root.MusicStudioEditor,{isPitchedInstrument,previewInstrumentTranspose,commitSongTempo});
  Object.assign(root.MusicStudioEditor,{ASSET_VERSION,EXTERNAL_TRACK_ROLES,externalReviewTracks,validateExternalTrackAssignments,applyExternalTrackAssignments});

  const unguardedCreateSession=createSession;
  createSession=function(project={}){
    const locks=lockDependency(),data=project.midiData||{},editor=data.editor||{};
    if(editor.measureLocks&&!locks)throw Error('missing-lock-dependency');
    if(locks){
      for(const scope of [editor,...Object.values(editor.parts||{}),...Object.values(editor.trackStates||{})]){
        const values=scope?.lockedMeasures;if(values!=null&&(!Array.isArray(values)||values.some(n=>!Number.isSafeInteger(n)||n<1)))throw Error('unrecoverable-legacy-locks');
      }
      const ids=(data.tracks||[]).map(t=>t.id).filter(v=>v!=null);if(new Set(ids).size!==ids.length)throw Error('ambiguous-track-id');
    }
    const session=unguardedCreateSession(project);if(locks)locks.readState(session.midiData,root.MusicStudioEditor);return session;
  };
  root.MusicStudioEditor.createSession=createSession;
  root.MusicStudioEditor.LOCK_COMMIT_REVISION=1;
  Object.assign(root.MusicStudioEditor,{createCoordinatedSession,enableCoordinatedTimeline,editFailureCount,protectedNote,measureStart,snapTick,nextBeatTick});
  const mutationNames=['addNote','addNotes','addNotesToPart','addNotesToTrack','updateNote','updateSelectedNotes','moveSelected','resizeSelected','setSelectedVelocity','matchSelectedDuration','matchSelectedVelocity','deleteSelected','paste','duplicateSelected','applyScopedMidiRepair','applyCandidate','applyCorrection','applyTranspose','applySongTranspose','applyNoteLength','applyGeneratedMidiCleanup','applyPartialEditPreview','applyPartialEditSession','quantizeSelectedStarts','extendTimelineMeasures','removeTimelineMeasures','lockSelectedNotes','unlockSelectedNotes','setSelectedNoteLength','applyExternalTrackAssignments','toggleMeasure','setSelectedMeasures','toggleLockSelected','prepareRegeneration','undo','redo'];
  for(const name of mutationNames){const original=root.MusicStudioEditor[name];root.MusicStudioEditor[name]=function(session,...args){if(!lockDependency())return original(session,...args);const before=clone(session);if(session.coordinatedTimeline)coordinatedData.add(session.midiData);try{root.MusicStudioMeasureLocks.readState(session.midiData,root.MusicStudioEditor);const result=original(session,...args);if(result?.ok===false){failures.set(session,editFailureCount(session)+1);for(const key of Object.keys(session))delete session[key];Object.assign(session,before);if(session.coordinatedTimeline)coordinatedData.add(session.midiData)}return result}catch(error){for(const key of Object.keys(session))delete session[key];Object.assign(session,before);if(session.coordinatedTimeline)coordinatedData.add(session.midiData);return{ok:false,reason:error.message}}}}
  const legacyToggleLock=root.MusicStudioEditor.toggleLockSelected;
  root.MusicStudioEditor.toggleLockSelected=function(session){if(!session?.coordinatedTimeline)return legacyToggleLock(session);const before=clone(session),core=root.MusicStudioEditor,locks=root.MusicStudioMeasureLocks,track=core.currentTrack(session);try{const spans=session.selectedMeasures.map(measure=>root.MusicStudioMeterMap.rangeToTicks(session.midiData,measure)),ranges=locks.protectedRanges(session.midiData,core,track.id),all=spans.every(span=>ranges.some(r=>r.startTick<=span.startTick&&r.endTick>=span.endTick));for(const span of spans)(all?locks.unlockRange:locks.addRangeLock)(session,core,{trackId:track.id,startTick:span.startTick,endTick:span.endTick});if(spans.length>1){session.undo=before.undo.concat([{...snapshot(before)}]);session.redo=[]}return session}catch(error){for(const key of Object.keys(session))delete session[key];Object.assign(session,before);if(session.coordinatedTimeline)coordinatedData.add(session.midiData);return{ok:false,reason:error.message}}};
})(typeof window!=='undefined'?window:globalThis);
