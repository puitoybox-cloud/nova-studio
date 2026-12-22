/* Music Studio deterministic composition candidate service. Local-only; no network/provider path. */
(function(root){
  'use strict';
  const VERSION=1;
  const clone=value=>JSON.parse(JSON.stringify(value));
  const integer=(value,min,max,fallback)=>Number.isSafeInteger(Number(value))&&Number(value)>=min&&Number(value)<=max?Number(value):fallback;
  const text=(value,max=200)=>String(value??'').trim().slice(0,max);
  const MAJOR_KEYS=['Cb','Gb','Db','Ab','Eb','Bb','F','C','G','D','A','E','B','F#','C#'];
  const MINOR_KEYS=['Abm','Ebm','Bbm','Fm','Cm','Gm','Dm','Am','Em','Bm','F#m','C#m','G#m','D#m','A#m'];
  const NOTE_PCS={C:0,'C#':1,Db:1,D:2,'D#':3,Eb:3,E:4,F:5,'F#':6,Gb:6,G:7,'G#':8,Ab:8,A:9,'A#':10,Bb:10,B:11,Cb:11};
  const SHARP_NAMES=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const FLAT_NAMES=['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
  const MODES={major:{intervals:[0,2,4,5,7,9,11],qualities:['','m','m','','','m','dim']},minor:{intervals:[0,2,3,5,7,8,10],qualities:['m','dim','','m','m','','']}};
  const KINDS=new Set(['melody','chord','section','arrangement','continuation','lyrics-structure']);
  function defaultContext(){return{version:VERSION,key:'C',mode:'major',range:{startMeasure:1,endMeasure:4,startTick:0,endTick:7680},trackRoles:['melody','drums','bass'],source:'default-local'};}
  function keyFromEvent(event){
    if(!event||!Number.isInteger(event.sharps)||event.sharps<-7||event.sharps>7)return null;
    return(event.minor?MINOR_KEYS:MAJOR_KEYS)[event.sharps+7]||null;
  }
  function parseKey(value){
    const raw=text(value,20);
    if(!raw)return{label:'C',tonic:'C',mode:'major',pc:0,preferFlats:false};
    const minor=/m$/i.test(raw),tonic=raw.replace(/m$/i,''),pc=NOTE_PCS[tonic];
    if(pc==null)return{label:raw,tonic:'C',mode:minor?'minor':'major',pc:0,preferFlats:/b/.test(raw)};
    return{label:raw,tonic,mode:minor?'minor':'major',pc,preferFlats:/b/.test(tonic)};
  }
  function selectedRange(session,core){
    const range=session?.editRange||session?.midiData?.editor?.editRange||{startMeasure:1,endMeasure:4};
    if(typeof core?.measureRangeToTicks==='function'){
      try{
        const ticks=core.measureRangeToTicks(range,session.midiData);
        return{startMeasure:ticks.startMeasure,endMeasure:ticks.endMeasure,startTick:ticks.startTick,endTick:ticks.endTick};
      }catch(_){}
    }
    return{startMeasure:integer(range.startMeasure,1,10000,1),endMeasure:integer(range.endMeasure,1,10000,4),startTick:0,endTick:0};
  }
  function createContext(project,session,core,range=selectedRange(session,core)){
    const events=Array.isArray(session?.midiData?.keySignatureMap)?session.midiData.keySignatureMap:[];
    const active=[...events].filter(item=>Number.isFinite(item?.tick)&&item.tick<=range.startTick).sort((a,b)=>a.tick-b.tick).at(-1);
    const fromEvent=keyFromEvent(active),projectKey=project?.musicalSettings?.key||project?.key||project?.songKey||null,parsed=parseKey(fromEvent||projectKey||'C');
    const tracks=session?.midiData?.tracks||[],roles=[...new Set(tracks.map(track=>core?.resolveCoreTrackRole?.(track)||track.roleAssignment||track.part||null).filter(Boolean))];
    const currentId=core?.currentTrackId?.(session),current=core?.getTrackById?.(tracks,currentId),canonicalMelody=tracks.find(track=>core?.resolveCoreTrackRole?.(track)==='melody'),sourceTrack=current&&core?.resolveCoreTrackRole?.(current)!=='drums'?current:canonicalMelody;
    const scale=(MODES[parsed.mode]||MODES.major).intervals,degreeForPitch=pitch=>{const pc=((Number(pitch)-parsed.pc)%12+12)%12;let best=0,distance=13;scale.forEach((value,index)=>{const next=Math.min((pc-value+12)%12,(value-pc+12)%12);if(next<distance){best=index;distance=next}});return best+1};
    const phraseForTrack=track=>{const notes=(track?.notes||[]).filter(note=>Number.isFinite(note?.startTick)&&note.startTick>=range.startTick&&note.startTick<range.endTick).sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch).slice(0,64),phrase={trackId:track?.id||null,noteCount:notes.length,notes:notes.map(note=>({id:String(note.id),pitch:Number(note.pitch),degree:degreeForPitch(note.pitch),offsetTick:note.startTick-range.startTick,durationTicks:Number(note.durationTicks),velocity:Number(note.velocity)}))};phrase.intervals=phrase.notes.slice(1).map((note,index)=>note.pitch-phrase.notes[index].pitch);phrase.fingerprint=phrase.notes.length?phrase.notes.map(note=>`${note.degree}:${note.offsetTick}:${note.durationTicks}`).join('|'):'empty';return phrase};
    const sourcePhrase=phraseForTrack(sourceTrack),melodyPhrase=sourceTrack===canonicalMelody?clone(sourcePhrase):phraseForTrack(canonicalMelody);
    return{version:VERSION,key:parsed.label,mode:parsed.mode,range,trackRoles:roles.length?roles:['melody','drums','bass'],source:fromEvent?'midi-key-map':projectKey?'project-key':'default-local',sourcePhrase,melodyPhrase};
  }
  function degreeChord(parsed,degree){
    const mode=MODES[parsed.mode]||MODES.major,index=Math.max(1,Math.min(7,degree))-1,pc=(parsed.pc+mode.intervals[index])%12,names=parsed.preferFlats?FLAT_NAMES:SHARP_NAMES;
    return names[pc]+mode.qualities[index];
  }
  function chordsForKey(key,degrees){const parsed=parseKey(key);return degrees.map(degree=>degreeChord(parsed,degree));}
  function base(kind,index,context){
    const variant=String.fromCharCode(65+index),seed=`${context.key}|${context.range.startMeasure}|${context.range.endMeasure}|${variant}${context.generation?'|'+JSON.stringify(context.generation):''}`;
    let hash=2166136261;for(const char of seed){hash^=char.charCodeAt(0);hash=Math.imul(hash,16777619)}
    const dependencies={melody:[],chord:[],section:[],arrangement:['section','chord'],continuation:['melody'],'lyrics-structure':['melody']}[kind]||[];
    return{version:VERSION,candidateMetadataVersion:1,kind,variant,synthetic:true,localOnly:true,key:context.key,source:context.source,range:clone(context.range),candidateFamily:{id:`local-family-${(hash>>>0).toString(16)}`,variant,key:context.key,range:clone(context.range),dependencies:dependencies.map(item=>({kind:item,candidateId:variant})),policy:'candidate-only'}};
  }
  function melody(index,context){
    const variants=[
      {label:'simple',contour:'stepwise',scaleDegrees:[1,2,3,2,1,3,2,1],durationUnits:[2,1,1,2,1,1,2,2],rhythm:'breathing',density:'low',register:'mid',motifBars:2,cadence:'tonic'},
      {label:'balanced',contour:'arch',scaleDegrees:[1,3,4,5,6,5,3,2],durationUnits:[1,1,2,2,1,1,1,3],rhythm:'balanced',density:'medium',register:'mid-high',motifBars:2,cadence:'open'},
      {label:'contrast',contour:'leap-and-answer',scaleDegrees:[1,5,3,6,4,2,7,1],durationUnits:[1,2,1,1,1,1,1,4],rhythm:'active',density:'high',register:'wide',motifBars:1,cadence:'resolved'}
    ][index];
    const family=base('melody',index,context),phraseEvents=variants.scaleDegrees.map((degree,eventIndex)=>({slot:eventIndex+1,degree,durationUnits:variants.durationUnits[eventIndex],phrase:eventIndex<4?1:2,role:eventIndex<4?'motif':'answer'}));
    const phrases=[{slot:1,role:'motif',eventSlots:[1,2,3,4],transform:'identity'},{slot:2,role:'answer',eventSlots:[5,6,7,8],transform:index===0?'return':index===1?'arch-answer':'contrast-answer',cadence:variants.cadence}];
    return{...family,...variants,phraseEvents,phrases,motif:{eventSlots:[1,2,3,4],repeatPolicy:index===0?'repeat-varied':index===1?'develop':'contrast'},summary:`${family.variant}: ${variants.contour} / motif→answer / ${variants.cadence} cadence`,applyPolicy:'candidate-only'};
  }
  function chord(index,context){
    const degreeSets=context.mode==='minor'?[[1,6,7,1],[1,4,6,7],[6,7,1,5]]:[[1,4,5,1],[1,6,4,5],[6,4,1,5]],degrees=degreeSets[index],progression=chordsForKey(context.key,degrees),rhythms=['one-per-bar','two-bar-anchor','turnaround'][index];
    const family=base('chord',index,context);
    return{...family,degrees,progression,harmonicRhythm:rhythms,keyPolicy:'candidate-only',bassCandidate:{candidateId:family.variant,role:'root-motion',familyId:family.candidateFamily.id},arrangementCandidateRef:{candidateId:family.variant,familyId:family.candidateFamily.id},melodyAlignment:{policy:'preview-only',sourcePhraseFingerprint:context.melodyPhrase?.fingerprint||context.sourcePhrase?.fingerprint||'empty'},summary:`${family.variant}: ${progression.join(' → ')} / ${rhythms}`,applyPolicy:'candidate-only'};
  }
  function section(index,context){
    const start=context.range.startMeasure,end=context.range.endMeasure,length=Math.max(1,end-start+1),names=['verse-shape','build-shape','contrast-shape'],plans=[
      [{label:'A',bars:Math.max(1,Math.floor(length/2))},{label:'A\'',bars:Math.max(1,length-Math.floor(length/2))}],
      [{label:'A',bars:Math.max(1,Math.ceil(length/3))},{label:'B',bars:Math.max(1,Math.ceil(length/3))},{label:'Lift',bars:Math.max(1,length-2*Math.ceil(length/3))}],
      [{label:'A',bars:Math.max(1,Math.floor(length/3))},{label:'C',bars:Math.max(1,length-Math.floor(length/3))}]
    ][index];
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<1||end<start)throw Error('invalid-section-range');
    // Keep each named part inside the explicit candidate range, even for 1–2 bars.
    let remaining=length;
    const bounded=plans.flatMap((item,index)=>{const reserve=Math.min(plans.length-index-1,Math.max(0,remaining-1)),bars=Math.min(item.bars,remaining-reserve);remaining-=bars;return bars>0?[{...item,bars}]:[]});
    const family=base('section',index,context);
    return{...family,shape:names[index],plan:bounded,arrangementCandidateRef:{candidateId:family.variant,familyId:family.candidateFamily.id},summary:`${family.variant}: ${names[index]} / ${bounded.map(item=>item.label).join(' → ')}`,applyPolicy:'metadata-only'};
  }
  function sectionTimeline(value,session,core,selection=null){
    if(value?.kind!=='section'||!Array.isArray(value.plan)||!value.plan.length)throw Error('section-plan-required');
    const source=value.range,start=source?.startMeasure,end=source?.endMeasure;
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<1||end<start)throw Error('invalid-section-range');
    const from=selection===null?start:selection?.startMeasure,to=selection===null?end:selection?.endMeasure;
    if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<start||to>end||to<from)throw Error('invalid-section-selection');
    if(typeof core?.measureRangeToTicks!=='function')throw Error('section-timeline-unavailable');
    let cursor=start;
    const segments=[];
    for(const item of value.plan){
      if(typeof item?.label!=='string'||!item.label.trim()||!Number.isSafeInteger(item.bars)||item.bars<1)throw Error('invalid-section-part');
      const last=cursor+item.bars-1;
      if(!Number.isSafeInteger(last)||last>end)throw Error('section-plan-boundary');
      const firstSelected=Math.max(cursor,from),lastSelected=Math.min(last,to);
      if(firstSelected<=lastSelected){
        const ticks=core.measureRangeToTicks({startMeasure:firstSelected,endMeasure:lastSelected},session.midiData);
        if(!Number.isSafeInteger(ticks.startTick)||!Number.isSafeInteger(ticks.endTick)||ticks.startTick<0||ticks.endTick<=ticks.startTick)throw Error('invalid-section-ticks');
        if(segments.length&&segments.at(-1).endTick!==ticks.startTick)throw Error('section-timeline-gap');
        segments.push({label:item.label,startMeasure:firstSelected,endMeasure:lastSelected,startTick:ticks.startTick,endTick:ticks.endTick,bars:lastSelected-firstSelected+1,partial:firstSelected!==cursor||lastSelected!==last});
      }
      cursor=last+1;
    }
    if(cursor!==end+1)throw Error('section-plan-gap');
    return{kind:'section-timeline-preview',segments,mutates:false};
  }
  function lyricsTimeline(value,session,core,selection=null){
    if(value?.kind!=='lyrics-structure'||!Array.isArray(value.lines)||!value.lines.length)throw Error('lyrics-lines-required');
    const source=value.range,start=source?.startMeasure,end=source?.endMeasure;
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<1||end<start)throw Error('invalid-lyrics-range');
    const from=selection===null?start:selection?.startMeasure,to=selection===null?end:selection?.endMeasure;
    if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<start||to>end||to<from)throw Error('invalid-lyrics-selection');
    if(value.lineCount!==value.lines.length||value.lines.length>256)throw Error('invalid-lyrics-line-count');
    const variant=value.candidateFamily?.variant,ref=value.melodyCandidateRef;
    if(!variant||value.linkedMelodyCandidate!==variant||ref?.candidateId!==variant||!ref.familyId||ref.familyId!==value.candidateFamily?.id)throw Error('lyrics-melody-reference-mismatch');
    if(typeof core?.measureRangeToTicks!=='function')throw Error('lyrics-timeline-unavailable');
    let lastLine=0,lastMeasure=start;
    const slots=[];
    // Existing measureSlot is an anchor, not an inferred sung duration or note assignment.
    // Validate every source line before narrowing; malformed excluded lines also fail closed.
    for(const line of value.lines){
      if(!Number.isSafeInteger(line?.line)||line.line<=lastLine||!Number.isSafeInteger(line.measureSlot)||line.measureSlot<lastMeasure||line.measureSlot>end||!Number.isSafeInteger(line.melodyPhraseSlot)||line.melodyPhraseSlot<1)throw Error('invalid-lyrics-line');
      if(!Number.isSafeInteger(line.syllableCount)||line.syllableCount<1||line.syllableCount>256||!Array.isArray(line.stress)||line.stress.length!==line.syllableCount||line.stress.some(item=>item!=='strong'&&item!=='weak'))throw Error('invalid-lyrics-stress');
      lastLine=line.line;lastMeasure=line.measureSlot;
      const ticks=core.measureRangeToTicks({startMeasure:line.measureSlot,endMeasure:line.measureSlot},session.midiData);
      if(!Number.isSafeInteger(ticks.startTick)||!Number.isSafeInteger(ticks.endTick)||ticks.startTick<0||ticks.endTick<=ticks.startTick)throw Error('invalid-lyrics-ticks');
      if(line.measureSlot>=from&&line.measureSlot<=to)slots.push({line:line.line,melodySlot:line.melodyPhraseSlot,measureSlot:line.measureSlot,startTick:ticks.startTick,endTick:ticks.endTick,syllableCount:line.syllableCount,stress:clone(line.stress),stressPolicy:value.stressPolicy});
    }
    const range=core.measureRangeToTicks({startMeasure:from,endMeasure:to},session.midiData);
    if(!Number.isSafeInteger(range.startTick)||!Number.isSafeInteger(range.endTick)||range.startTick<0||range.endTick<=range.startTick||slots.some(slot=>slot.startTick<range.startTick||slot.endTick>range.endTick))throw Error('invalid-lyrics-ticks');
    return{kind:'lyrics-anchor-timeline-preview',linkedMelodyCandidate:variant,range:clone(range),slots,alignmentPolicy:'measure-anchor-only',mutates:false};
  }
  function lyricsMelodyMatches(value,workspace){
    const ref=value.melodyCandidateRef,matches=[];
    if(!Array.isArray(workspace?.candidateSets))throw Error('invalid-lyrics-melody-workspace');
    workspace.candidateSets.forEach((set,setIndex)=>{
      if(set?.kind!=='melody')return;
      if(!Array.isArray(set.candidates))throw Error('invalid-lyrics-melody-candidates');
      set.candidates.forEach((candidate,candidateIndex)=>{
        if(candidate?.candidateId===ref.candidateId&&candidate.value?.candidateFamily?.id===ref.familyId)matches.push({set,candidate,setIndex,candidateIndex});
      });
    });
    return matches;
  }
  // Occurrence locators are runtime-only, bound to the complete workspace.
  // They allow explicit inspection even when legacy deterministic IDs repeat.
  function lyricsMelodyReferenceChoices(value,workspace,session,core,selection=null){
    lyricsTimeline(value,session,core,selection);
    const workspaceSignature=JSON.stringify(workspace),matches=lyricsMelodyMatches(value,workspace);
    if(!matches.length)throw Error('missing-lyrics-melody-reference');
    return{kind:'lyrics-melody-reference-choices',workspaceSignature,mutates:false,choices:matches.map(({set,candidate,setIndex,candidateIndex})=>{
      const locator={setIndex,candidateIndex,workspaceSignature};let error='';
      try{lyricsMelodyReferencePreview(value,workspace,session,core,selection,locator)}catch(e){error=e.message}
      return{setIndex,candidateIndex,setId:set.setId,candidateId:candidate.candidateId,summary:String(candidate.value.summary||''),status:String(candidate.status||''),error};
    })};
  }
  // Inspect abstract events only; explicit choice does not rebind stored refs.
  function lyricsMelodyReferencePreview(value,workspace,session,core,selection=null,explicit=null){
    const timeline=lyricsTimeline(value,session,core,selection),ref=value.melodyCandidateRef;
    let matches=lyricsMelodyMatches(value,workspace),choiceNumber=null;
    if(explicit!==null){
      if(!Number.isSafeInteger(explicit?.setIndex)||explicit.setIndex<0||!Number.isSafeInteger(explicit?.candidateIndex)||explicit.candidateIndex<0||typeof explicit.workspaceSignature!=='string')throw Error('invalid-lyrics-melody-choice');
      if(explicit.workspaceSignature!==JSON.stringify(workspace))throw Error('stale-lyrics-melody-choice');
      choiceNumber=matches.findIndex(item=>item.setIndex===explicit.setIndex&&item.candidateIndex===explicit.candidateIndex)+1;
      matches=matches.filter(item=>item.setIndex===explicit.setIndex&&item.candidateIndex===explicit.candidateIndex);
      if(matches.length!==1)throw Error('invalid-lyrics-melody-choice');
    }
    if(matches.length!==1)throw Error(matches.length?'ambiguous-lyrics-melody-reference':'missing-lyrics-melody-reference');
    const {set,candidate}=matches[0],melody=candidate.value;
    if(melody.kind!=='melody'||melody.variant!==ref.candidateId||melody.candidateFamily?.variant!==ref.candidateId||melody.key!==value.key||['startMeasure','endMeasure','startTick','endTick'].some(key=>melody.range?.[key]!==value.range?.[key]))throw Error('incompatible-lyrics-melody-reference');
    if(!Array.isArray(melody.phrases)||!melody.phrases.length||!Array.isArray(melody.phraseEvents)||!melody.phraseEvents.length)throw Error('invalid-lyrics-melody-phrases');
    const phrases=new Map(),events=new Map();
    for(const event of melody.phraseEvents){
      if(!Number.isSafeInteger(event?.slot)||event.slot<1||events.has(event.slot)||!Number.isSafeInteger(event.phrase)||event.phrase<1||!Number.isSafeInteger(event.degree)||event.degree<1||event.degree>7||!Number.isSafeInteger(event.durationUnits)||event.durationUnits<1)throw Error('invalid-lyrics-melody-event');
      events.set(event.slot,event);
    }
    const used=new Set();
    for(const phrase of melody.phrases){
      if(!Number.isSafeInteger(phrase?.slot)||phrase.slot<1||phrases.has(phrase.slot)||!Array.isArray(phrase.eventSlots)||!phrase.eventSlots.length)throw Error('invalid-lyrics-melody-phrase');
      for(const slot of phrase.eventSlots){
        if(!Number.isSafeInteger(slot)||used.has(slot)||!events.has(slot)||events.get(slot).phrase!==phrase.slot)throw Error('invalid-lyrics-melody-event-reference');
        used.add(slot);
      }
      phrases.set(phrase.slot,phrase);
    }
    if(used.size!==events.size)throw Error('unreferenced-lyrics-melody-event');
    // Validate excluded lines too: partial inspection must not hide bad refs.
    for(const line of value.lines)if(!phrases.has(line.melodyPhraseSlot))throw Error('missing-lyrics-melody-phrase');
    return{kind:'lyrics-melody-reference-preview',setId:set.setId,candidateId:ref.candidateId,familyId:ref.familyId,referenceChoiceNumber:choiceNumber,referenceChoice:explicit===null?null:{setIndex:explicit.setIndex,candidateIndex:explicit.candidateIndex},range:clone(timeline.range),lines:timeline.slots.map(line=>({...clone(line),eventSlots:clone(phrases.get(line.melodySlot).eventSlots),events:phrases.get(line.melodySlot).eventSlots.map(slot=>clone(events.get(slot)))})),mutates:false};
  }
  function lyricsMelodyReferenceRows(preview){
    if(preview?.kind!=='lyrics-melody-reference-preview')return[];
    return[`Melody reference verified: ${preview.candidateId} / set ${preview.setId}${preview.referenceChoice?` / explicit choice ${preview.referenceChoiceNumber}`:''} / ${preview.lines.length} Lyrics lines / M${preview.range.startMeasure}-${preview.range.endMeasure} / tick ${preview.range.startTick}-${preview.range.endTick} / abstract events only; note-syllable allocation unallocated`,...preview.lines.map(line=>`Lyrics line ${line.line}: anchor M${line.measureSlot} / tick ${line.startTick}-${line.endTick} / Melody phrase ${line.melodySlot} / event slots ${line.eventSlots.join(', ')} / degrees ${line.events.map(event=>event.degree).join(', ')} / duration units ${line.events.map(event=>event.durationUnits).join(', ')}`)];
  }
  function lyricsTimelineRows(timeline){
    if(timeline?.kind!=='lyrics-anchor-timeline-preview')return[];
    return[`Lyrics anchors: ${timeline.slots.length} / M${timeline.range.startMeasure}-${timeline.range.endMeasure} / tick ${timeline.range.startTick}-${timeline.range.endTick} / measure anchors only; note assignment unallocated; S=strong w=weak`,...timeline.slots.map(slot=>`Lyrics line ${slot.line}: anchor M${slot.measureSlot} / tick ${slot.startTick}-${slot.endTick} / ${slot.syllableCount} syllables / Melody ${timeline.linkedMelodyCandidate} phrase ${slot.melodySlot} / stress ${slot.stress.slice(0,16).map(item=>item==='strong'?'S':'w').join('')+(slot.stress.length>16?'…':'')}`)];
  }
  function arrangementTimeline(value,session,core,selection=null){
    if(value?.kind!=='arrangement')throw Error('arrangement-required');
    const start=value.range?.startMeasure,end=value.range?.endMeasure;
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<1||end<start)throw Error('invalid-arrangement-range');
    const from=selection===null?start:selection?.startMeasure,to=selection===null?end:selection?.endMeasure;
    if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<start||to>end||to<from)throw Error('invalid-arrangement-selection');
    if(!Number.isSafeInteger(value.entry)||value.entry<start||value.entry>end)throw Error('invalid-arrangement-entry');
    if(!Array.isArray(value.tracks)||!value.tracks.length||value.tracks.some(role=>typeof role!=='string'||!role.trim())||new Set(value.tracks).size!==value.tracks.length)throw Error('invalid-arrangement-tracks');
    const variant=value.candidateFamily?.variant,familyId=value.candidateFamily?.id;
    for(const ref of [value.sectionCandidateRef,value.chordCandidateRef])if(!variant||!familyId||ref?.candidateId!==variant||ref?.familyId!==familyId)throw Error('arrangement-reference-mismatch');
    if(typeof core?.measureRangeToTicks!=='function')throw Error('arrangement-timeline-unavailable');
    const resolve=(first,last)=>{
      const ticks=core.measureRangeToTicks({startMeasure:first,endMeasure:last},session.midiData);
      if(!Number.isSafeInteger(ticks.startTick)||!Number.isSafeInteger(ticks.endTick)||ticks.startTick<0||ticks.endTick<=ticks.startTick)throw Error('invalid-arrangement-ticks');
      return{startMeasure:first,endMeasure:last,startTick:ticks.startTick,endTick:ticks.endTick};
    };
    // An entry is a measure anchor. Do not infer an instrument, sounding duration,
    // MIDI notes or a sustain/entry policy when a partial window excludes it.
    const source=resolve(start,end),entry=resolve(value.entry,value.entry),range=resolve(from,to);
    if(entry.startTick<source.startTick||entry.endTick>source.endTick||range.startTick<source.startTick||range.endTick>source.endTick)throw Error('invalid-arrangement-ticks');
    const selected=value.entry>=from&&value.entry<=to;
    if(selected&&(entry.startTick<range.startTick||entry.endTick>range.endTick))throw Error('invalid-arrangement-ticks');
    return{kind:'arrangement-entry-timeline-preview',range,entryAnchors:selected?[{measureSlot:value.entry,startTick:entry.startTick,endTick:entry.endTick,tracks:clone(value.tracks)}]:[],tracks:clone(value.tracks),sectionCandidateRef:clone(value.sectionCandidateRef),chordCandidateRef:clone(value.chordCandidateRef),alignmentPolicy:'measure-entry-anchor-only',mutates:false};
  }
  // Resolve stored identities only. Do not render instruments or infer harmony.
  function arrangementReferencePreview(value,workspace,session,core,selection=null){
    const timeline=arrangementTimeline(value,session,core,selection);
    if(!Array.isArray(workspace?.candidateSets))throw Error('invalid-arrangement-reference-workspace');
    const references=[];
    for(const kind of ['section','chord']){
      const ref=value[kind+'CandidateRef'],matches=[];
      for(const set of workspace.candidateSets){
        if(set?.kind!==kind)continue;
        if(!Array.isArray(set.candidates))throw Error('invalid-arrangement-reference-candidates');
        for(const candidate of set.candidates)if(candidate?.candidateId===ref.candidateId&&candidate.value?.candidateFamily?.id===ref.familyId)matches.push({set,candidate});
      }
      if(matches.length!==1)throw Error((matches.length?'ambiguous':'missing')+'-arrangement-'+kind+'-reference');
      const {set,candidate}=matches[0],target=candidate.value;
      if(target.kind!==kind||target.variant!==ref.candidateId||target.candidateFamily?.variant!==ref.candidateId||target.key!==value.key||['startMeasure','endMeasure','startTick','endTick'].some(key=>target.range?.[key]!==value.range?.[key]))throw Error('incompatible-arrangement-'+kind+'-reference');
      // Section already has an exact structural validator. Validate its whole
      // source before a partial inspection can hide an invalid excluded part.
      const section=kind==='section'?sectionTimeline(target,session,core,selection):null;
      references.push({kind,setId:set.setId,candidateId:candidate.candidateId,familyId:ref.familyId,value:clone(target),section});
    }
    return{kind:'arrangement-reference-preview',timeline,references,mutates:false};
  }
  // Observe the existing core role contract; never select an instrument or write a binding.
  function arrangementTrackPreview(value,workspace,session,core,selection=null){
    const preview=arrangementReferencePreview(value,workspace,session,core,selection),tracks=session?.midiData?.tracks;
    if(!Array.isArray(tracks)||typeof core?.resolveCoreTrackRole!=='function')throw Error('arrangement-tracks-unavailable');
    const ids=new Set();
    for(const track of tracks){
      if(typeof track?.id!=='string'||!track.id.trim())throw Error('invalid-arrangement-track-id');
      if(ids.has(track.id))throw Error('duplicate-arrangement-track-id');
      ids.add(track.id);
    }
    // Validate every declared role even if a partial window excludes the entry.
    const trackTargets=preview.timeline.tracks.map(role=>{
      const matches=tracks.filter(track=>core.resolveCoreTrackRole(track)===role);
      if(matches.length!==1)throw Error((matches.length?'ambiguous':'missing')+'-arrangement-track-role:'+role);
      return{role,trackId:matches[0].id};
    });
    return{...preview,trackTargets};
  }
  // Explicit inspection of one already verified role/Track pair. This is not a
  // destination binding or an authorization to render/write notes.
  function arrangementDestinationPreview(value,workspace,session,core,target,selection=null){
    const preview=arrangementTrackPreview(value,workspace,session,core,selection);
    if(typeof target?.role!=='string'||typeof target?.trackId!=='string'||!target.trackId.trim())throw Error('explicit-arrangement-destination-required');
    if(!preview.trackTargets.some(item=>item.role===target.role&&item.trackId===target.trackId))throw Error('incompatible-arrangement-destination');
    return{...preview,destinationInspection:{role:target.role,trackId:target.trackId,range:clone(preview.timeline.range),policy:'existing-role-identity-only',mutates:false}};
  }
  function arrangementReferenceRows(preview){
    if(preview?.kind!=='arrangement-reference-preview')return[];
    return['Arrangement reference identities verified / instrument rendering unallocated; harmony not assessed',...arrangementTimelineRows(preview.timeline),...(preview.trackTargets?["Existing role tracks verified / read-only; no destination binding",...preview.trackTargets.map(item=>`Role ${item.role}: existing Track ID ${item.trackId}`)]:[]),...(preview.destinationInspection?[`Explicit destination identity verified: ${preview.destinationInspection.role} / Track ID ${preview.destinationInspection.trackId} / M${preview.destinationInspection.range.startMeasure}-${preview.destinationInspection.range.endMeasure} / tick ${preview.destinationInspection.range.startTick}-${preview.destinationInspection.range.endTick} / read-only; write compatibility unassessed; no destination binding`]:[]),...preview.references.flatMap(ref=>[`${ref.kind} reference: ${ref.candidateId} / set ${ref.setId} / family ${ref.familyId}`,...(ref.section?.segments||[]).map(part=>`Referenced Section ${part.label}: M${part.startMeasure}-${part.endMeasure} / tick ${part.startTick}-${part.endTick}`)])];
  }
  function arrangementTimelineRows(timeline){
    if(timeline?.kind!=='arrangement-entry-timeline-preview')return[];
    return[`Arrangement entry anchors: ${timeline.entryAnchors.length} / M${timeline.range.startMeasure}-${timeline.range.endMeasure} / tick ${timeline.range.startTick}-${timeline.range.endTick} / measure entry anchors only; instrument rendering unallocated`,...timeline.entryAnchors.map(anchor=>`Arrangement entry: M${anchor.measureSlot} / tick ${anchor.startTick}-${anchor.endTick} / roles ${anchor.tracks.join(', ')} / Section ${timeline.sectionCandidateRef.candidateId} / Chord ${timeline.chordCandidateRef.candidateId}`)];
  }
  function arrangement(index,context){
    const roles=context.trackRoles,variants=[
      {density:'low',register:'mid',dynamics:'soft',entryOffsetBars:0,focus:['melody']},
      {density:'medium',register:'low-mid',dynamics:'medium',entryOffsetBars:1,focus:['melody','bass']},
      {density:'high',register:'wide',dynamics:'strong',entryOffsetBars:0,focus:['melody','bass','drums']}
    ][index],available=variants.focus.filter(role=>roles.includes(role));
    const family=base('arrangement',index,context);
    return{...family,tracks:available.length?available:roles.slice(0,index+1),...variants,entry:context.range.startMeasure+variants.entryOffsetBars,sectionCandidateRef:{candidateId:family.variant,familyId:family.candidateFamily.id},chordCandidateRef:{candidateId:family.variant,familyId:family.candidateFamily.id},summary:`${family.variant}: ${variants.density} / ${variants.register} / ${variants.dynamics}`,applyPolicy:'metadata-only'};
  }
  function continuation(index,context){
    const variants=[
      {method:'repeat-with-space',reuseMotif:true,variation:'rhythm-light',cadence:'open'},
      {method:'sequence',reuseMotif:true,variation:'pitch-sequence',cadence:'half'},
      {method:'answer',reuseMotif:false,variation:'contrast-answer',cadence:'resolved'}
    ][index];
    const family=base('continuation',index,context),source=context.sourcePhrase||{notes:[],fingerprint:'empty'},fallback=[1,3,2,1],motif=(source.notes||[]).slice(-4).map(note=>note.degree).filter(Boolean),seed=motif.length>=2?motif:fallback;
    const degrees=index===0?[...seed,...seed]:index===1?[...seed.map(degree=>Math.min(7,degree+1)),...seed]:[...seed.slice().reverse(),...seed.slice(0,-1),1];
    const durations=(source.notes||[]).slice(-seed.length).map(note=>Math.max(1,Math.min(4,Math.round(note.durationTicks/240))));while(durations.length<seed.length)durations.push(1);
    const phraseEvents=degrees.map((degree,eventIndex)=>({slot:eventIndex+1,degree,durationUnits:durations[eventIndex%durations.length],sourceEventSlot:eventIndex%seed.length+1,transform:variants.variation}));
    return{...family,...variants,derivedFromExisting:source.noteCount>0,sourcePhrase:{trackId:source.trackId||null,noteCount:source.noteCount||0,fingerprint:source.fingerprint||'empty',intervals:clone(source.intervals||[])},phraseEvents,phrases:[{slot:1,role:'continuation',eventSlots:phraseEvents.map(event=>event.slot),cadence:variants.cadence}],summary:`${family.variant}: ${variants.method} / ${source.noteCount||0} source notes / ${variants.cadence} cadence`,applyPolicy:'candidate-only'};
  }
  function lyrics(index,context){
    const variants=[
      {section:'verse',syllableCounts:[6,6,7,6],rhymePolicy:'loose',stressPolicy:'speech-first'},
      {section:'pre-chorus',syllableCounts:[6,7,7,8],rhymePolicy:'paired',stressPolicy:'build'},
      {section:'chorus',syllableCounts:[5,5,7,5],rhymePolicy:'repeat-hook',stressPolicy:'downbeat-hook'}
    ][index];
    const family=base('lyrics-structure',index,context),lineCount=variants.syllableCounts.length,span=Math.max(1,context.range.endMeasure-context.range.startMeasure+1),lines=variants.syllableCounts.map((syllableCount,lineIndex)=>({line:lineIndex+1,syllableCount,stress:Array.from({length:syllableCount},(_,syllableIndex)=>syllableIndex===0||syllableIndex===syllableCount-1?'strong':'weak'),melodyPhraseSlot:lineIndex%2+1,measureSlot:context.range.startMeasure+Math.min(span-1,Math.floor(lineIndex*span/lineCount))}));
    return{...family,...variants,lineCount,syllableTarget:index===0?'short':index===1?'rising':'hook',lines,linkedMelodyCandidate:family.variant,melodyCandidateRef:{candidateId:family.variant,familyId:family.candidateFamily.id},summary:`${family.variant}: ${variants.section} / ${lineCount} lines / syllable+stress slots`,applyPolicy:'metadata-only'};
  }
  function generationOptions(input={}){
    const seed=input.seed??0,register=input.register??'mid';
    if(!Number.isSafeInteger(seed)||seed<0||seed>999999||!['low-mid','mid','mid-high'].includes(register))throw Error('invalid-generation-options');
    return{seed,register};
  }
  function generatedRecipe(value,context,index){
    if(!context.generation)return value;
    const settings=generationOptions(context.generation);value.generation=settings;
    if(!['melody','continuation'].includes(value.kind))return value;
    let state=(settings.seed+1+index*101)>>>0;const next=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state};
    value.register=settings.register;
    const events=value.phraseEvents.map((event,i)=>({...event,degree:i===0?event.degree:1+(event.degree-1+next()%3)%7,durationUnits:1+next()%4}));
    // Retain the original cadence and phrase slots, vary the interior motif/rhythm only.
    events[events.length-1].degree=value.phraseEvents.at(-1).degree;
    value.phraseEvents=events;value.scaleDegrees=events.map(e=>e.degree);value.durationUnits=events.map(e=>e.durationUnits);
    value.summary+=` / Local seed ${settings.seed} / ${settings.register}`;
    return value;
  }
  function candidateValues(kind,context=defaultContext()){
    if(!KINDS.has(kind))throw Error('unsupported-composition-kind');
    if(context.generation)generationOptions(context.generation);
    const safe={...defaultContext(),...clone(context),range:{...defaultContext().range,...clone(context.range||{})}};
    if(safe.generation)safe.generation=generationOptions(safe.generation);
    return[0,1,2].map(index=>generatedRecipe(kind==='melody'?melody(index,safe):kind==='chord'?chord(index,safe):kind==='section'?section(index,safe):kind==='arrangement'?arrangement(index,safe):kind==='continuation'?continuation(index,safe):lyrics(index,safe),safe,index));
  }
  // Bring an actual locally produced MIDI phrase into the existing candidate path.
  // This reads output files only: origin/model/license claims cannot be inferred from MIDI.
  function midiCandidate(bytes,file,context,index=0,ppq=480){
    if(!Number.isSafeInteger(index)||index<0||index>2)throw Error('MIDI候補は最大3個です。');
    if(!Number.isSafeInteger(ppq)||ppq<1||ppq>32767)throw Error('invalid-destination-ppq');
    if(!file||!Number.isSafeInteger(file.size)||file.size<1||file.size>1048576||! /\.(mid|midi)$/i.test(file.name||''))throw Error('1 MB以下の.mid / .midiを選んでください。');
    const length=bytes?.byteLength;if(length!==file.size)throw Error('MIDIサイズが一致しません。');
    const parser=root.MusicStudioMidiParser;if(!parser)throw Error('midi-parser-unavailable');
    const parsed=parser.parseMidiFile(bytes),n=parsed.normalized;
    if(!parsed.validation.importable||parsed.trailingBytes||n.warnings.some(w=>['unfinished-note','orphan-note-off','zero-duration','after-eot','invalid-meta'].includes(w.code)))throw Error('MIDIに未完了または不正なイベントがあります。');
    const tracks=n.tracks.filter(t=>t.notes.length);
    if(tracks.length!==1||tracks[0].drumCandidate||tracks[0].channels.length!==1)throw Error('単一の旋律Track / Channelを書き出してください。');
    const t=tracks[0];if(t.notes.length>4096)throw Error('MIDI候補は4096音までです。');
    if(n.tracks.some(t=>t.controlChanges.length||t.pitchBends.length||t.unsupportedEvents.length))throw Error('CC / Pitch Bend等を含む候補は通常のMIDI Importを使ってください。');
    const range=context?.range;
    if(!Number.isSafeInteger(range?.startTick)||!Number.isSafeInteger(range?.endTick)||range.startTick<0||range.endTick<=range.startTick)throw Error('invalid-import-range');
    const span=range.endTick-range.startTick,notes=t.notes.map(note=>{
      const startTick=Math.round(note.startTick*ppq/n.ppq),endTick=Math.round((note.startTick+note.durationTicks)*ppq/n.ppq);
      if(!Number.isSafeInteger(startTick)||!Number.isSafeInteger(endTick)||startTick<0||endTick<=startTick||endTick>span)throw Error('候補が選択範囲を超えるか、PPQ変換で音が短すぎます。');
      return{pitch:note.pitch,startTick,durationTicks:endTick-startTick,velocity:note.velocity};
    });
    return{version:1,kind:'melody',variant:String.fromCharCode(65+index),synthetic:false,localOnly:true,source:'imported-midi-output',key:context.key,range:clone(range),importedMidi:{version:1,ppq,sourcePpq:n.ppq,fileName:text(file.name,120),fileSize:file.size,sourceTrack:text(t.name,120),originVerified:false,timingPolicy:'source-beats-at-project-tempo',notes},summary:`${String.fromCharCode(65+index)}: MIDI Import / ${notes.length} notes / ${text(file.name,120)}`,applyPolicy:'candidate-only'};
  }
  // Immutable source binding: all notes and metadata remain in the project;
  // only a bounded phrase is sent to the offline model.
  function secondsRange(session,core,startText,endText){
    const start=Number(startText),end=Number(endText),data=session.midiData;
    if(!startText.trim()||!endText.trim()||!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start)
      throw Error('開始秒と終了秒を正しい順序で指定してください。');
    const playback=root.MusicStudioPlayback;
    const at=seconds=>playback.tickAtSeconds(0,seconds,data.ppq,data.tempoMap,data.tempo);
    const startTick=Math.round(at(start)),endTick=Math.round(at(end));
    const limit=core.measureRangeToTicks({startMeasure:1,endMeasure:data.editor.measureCount},data).endTick;
    if(startTick>=endTick||endTick>limit)throw Error('秒範囲を曲の範囲内に指定してください。');
    const meter=root.MusicStudioMeterMap;
    return {startMeasure:meter.positionAtTick(data,startTick).measure,endMeasure:meter.positionAtTick(data,endTick-1).measure,startTick,endTick,unit:'ticks'};
  }
  function remakeSource(session,core,options={}){
    const track=core.getTrackById(session.midiData.tracks,core.currentTrackId(session));
    if(!track||((core.resolveCoreTrackRole(track)==='drums'||core.resolveTrackCapabilities?.(track)?.supportsDrumLabels)&&options.operation!=='delete'))throw Error('remake-melodic-track-required');
    const range=options.range||selectedRange(session,core),notes=track.notes.filter(n=>n.startTick>=range.startTick&&n.startTick<range.endTick).sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);
    if((!notes.length&&!['replace','ensemble'].includes(options.operation))||notes.length>(options.operation==='delete'?4096:256))throw Error(options.operation==='delete'?'削除候補は選択範囲の1〜4096音です。範囲を狭めてください。':'Remakeは選択範囲の1〜256音です。範囲を狭めてください。');
    if(options.operation!=='ensemble'&&notes.some(n=>n.startTick+n.durationTicks>range.endTick))throw Error('remake-source-crosses-range');
    if(options.operation==='replace'){
      const request=core.createPartialEditRequest(session,{trackId:track.id,range});
      const lockedRange=session.coordinatedTimeline&&root.MusicStudioMeasureLocks.isProtected(
        session.midiData,core,track.id,{startTick:range.startTick,durationTicks:range.endTick-range.startTick});
      if(request.lockedNoteIds.length||lockedRange)throw Error('固定音符・固定区間を含む範囲は差し替えできません。');
    }
    const promptNotes=options.operation==='ensemble'
      ?notes.map(note=>({...note,durationTicks:Math.min(note.durationTicks,range.endTick-note.startTick)}))
      :notes;
    return{version:1,trackId:track.id,range:clone(range),notes:clone(promptNotes),midiSignature:JSON.stringify(session.midiData)};
  }
  function remakePrompt(source,ppq){
    if(!Number.isSafeInteger(ppq)||ppq<1)throw Error('invalid-remake-ppq');
    return source.notes.slice(0,64).map(n=>({pitch:n.pitch,velocity:n.velocity,startTick:Math.round((n.startTick-source.range.startTick)*480/ppq),durationTicks:Math.max(1,Math.round(n.durationTicks*480/ppq))}));
  }
  const MELODY_SECTIONS=['continuation','verse2','final-chorus','intro','interlude','outro'];
  function replacementPrompt(source,session,core,section='',reference=null){
    const range=source.range,span=range.endTick-range.startTick;
    const track=core.getTrackById(session.midiData.tracks,source.trackId);
    const start=reference?.startTick??Math.max(0,range.startTick-span);
    const end=Math.min(reference?.endTick??range.startTick,start+span);
    const notes=track.notes.filter(note=>note.startTick>=start&&note.startTick+note.durationTicks<=end)
      .sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch).slice(reference?0:-64);
    const prompt=remakePrompt({range:{startTick:start},notes},session.midiData.ppq);
    const limit=Math.floor(span*480/session.midiData.ppq);
    const bounded=prompt.filter(note=>note.startTick+note.durationTicks<=limit);
    if(section&&!bounded.length)throw Error('参照範囲に収まる旋律音符を指定してください。');
    return bounded;
  }
  function melodySection(session,core,target,name,first,last){
    if(!name)return null;
    if(!MELODY_SECTIONS.includes(name))throw Error('無効なセクションです。');
    const startMeasure=Number(first),endMeasure=Number(last),measureCount=session.midiData.editor.measureCount;
    if(!first&&!last&&name==='continuation')return {name,reference:null};
    if(!first||!last||!Number.isInteger(startMeasure)||!Number.isInteger(endMeasure)||startMeasure<1||endMeasure<startMeasure||endMeasure>measureCount)
      throw Error('参照する旋律の開始・終了小節を指定してください。');
    const span=core.measureRangeToTicks({startMeasure,endMeasure},session.midiData);
    if(span.startTick<target.endTick&&target.startTick<span.endTick)throw Error('参照小節は生成範囲の外に指定してください。');
    return {name,reference:{startMeasure,endMeasure,startTick:span.startTick,endTick:span.endTick}};
  }
  function scopedGenerationChords(session,core,range,text,review){
    const explicit=text!==''&&text!==review?.chords;
    const entered=explicit?text.split(/[\s,|→]+/).filter(Boolean).flatMap(ensembleChords):[];
    const reviewedByMeasure=new Map((review?.rows||[]).map(row=>[row.measure,row]));
    const symbols=[];
    let locked=false;
    for(let bar=range.startMeasure;bar<=range.endMeasure;bar++){
      const span=core.measureRangeToTicks({startMeasure:bar,endMeasure:bar},session.midiData);
      const row=reviewedByMeasure.get(bar);
      if(row?.locked&&(row.startTick!==span.startTick||row.endTick!==span.endTick))throw Error('拍子変更後の固定コードを確認してください。');
      locked ||= row?.locked===true;
      const currentRow=row?.startTick===span.startTick&&row?.endTick===span.endTick;
      const symbol=entered.length?entered[(bar-range.startMeasure)%entered.length].symbol:currentRow?row.symbol:null;
      if(row?.locked&&symbol!==row.symbol)throw Error(`${bar}小節の固定コードは変更できません。`);
      symbols.push(symbol);
    }
    if(explicit)return entered.map(chord=>chord.symbol).join(' ');
    if((text||review?.analysis?.method==='wav-pitch-class-v1')&&symbols.every(Boolean))return symbols.join(' ');
    if(locked){
      if(!symbols.every(Boolean))throw Error('固定コードを含む範囲の全小節にコードを指定してください。');
      return symbols.join(' ');
    }
    return '';
  }
  function replacementHarmony(project,session,core,range,chords){
    const symbols=chords.split(/[\s,|→]+/).filter(Boolean);
    if(chords.length>256||symbols.length>32)throw Error('invalid-replacement-chords');
    const progression=symbols.flatMap(ensembleChords);
    const context=createContext(project,session,core,range);
    const points=new Map([[0,{key:context.source==='default-local'?null:context.key,chord:null}]]);
    for(const event of session.midiData.keySignatureMap||[]){
      const key=keyFromEvent(event);
      if(key&&event.tick>range.startTick&&event.tick<range.endTick)points.set(event.tick-range.startTick,{key});
    }
    if(progression.length){
      for(let bar=range.startMeasure;bar<=range.endMeasure;bar++){
        const tick=Math.max(0,core.measureRangeToTicks({startMeasure:bar,endMeasure:bar},session.midiData).startTick-range.startTick);
        points.set(tick,{...points.get(tick),chord:progression[(bar-range.startMeasure)%progression.length]});
      }
    }
    let key=null,chord=null;
    return [...points].sort(([a],[b])=>a-b).map(([startTick,change])=>{
      if(Object.hasOwn(change,'key'))key=change.key;
      if(Object.hasOwn(change,'chord'))chord=change.chord;
      const parsed=key?parseKey(key):null;
      return{startTick,key,chord:chord?.symbol??null,pitchClasses:chord?.pcs??(parsed?MODES[parsed.mode].intervals.map(interval=>(parsed.pc+interval)%12):null)};
    });
  }
  function fitReplacementHarmony(value,harmony,[low,high]){
    const pitches=Array.from({length:high-low+1},(_,i)=>low+i);
    const windows=harmony.map(window=>({...window,allowed:pitches.filter(pitch=>!window.pitchClasses||window.pitchClasses.includes(pitch%12))}));
    if(windows.some(window=>!window.allowed.length))throw Error('指定音域にコードまたはキーの音がありません。');
    let adjusted=0;
    const notes=value.importedMidi.notes.map(note=>{
      const {allowed}=windows.findLast(window=>window.startTick<=note.startTick);
      const pitch=allowed.reduce((closest,next)=>Math.abs(next-note.pitch)<Math.abs(closest-note.pitch)?next:closest);
      if(pitch!==note.pitch)adjusted++;
      return{...note,pitch};
    });
    return{...value,importedMidi:{...value.importedMidi,notes},replacementHarmony:{windows:clone(harmony),adjusted}};
  }
  function harmonyFollowPlan(session,core,value,selection){
    const data=session.midiData,follow=value.harmonyFollow;
    if(follow?.version!==1||follow.midiSignature!==JSON.stringify(data))throw Error('MIDIが変わりました。コード追従候補を作り直してください。');
    const range=core.measureRangeToTicks(selection||value.range,data),source=value.range;
    if(range.startTick<source.startTick||range.endTick>source.endTick)throw Error('コード追従の採用範囲が候補を超えています。');
    const chords=ensembleChords(follow.chords);
    if(chords.length!==source.endMeasure-source.startMeasure+1)throw Error('小節ごとの確定コードが必要です。');
    const spans=chords.map((chord,i)=>({
      ...core.measureRangeToTicks({startMeasure:source.startMeasure+i,endMeasure:source.startMeasure+i},data),chord
    }));
    const next=clone(data),updates=[],locks=root.MusicStudioMeasureLocks;
    for(const track of next.tracks){
      if(!follow.trackIds.includes(track.id))continue;
      if(core.isDrumTrack(track)||core.resolveTrackCapabilities(track).supportsPartialEdit!==true)throw Error('旋律または伴奏のMIDIトラックを選択してください。');
      const protectedRanges=locks.protectedRanges(data,core,track.id);
      for(const note of track.notes){
        const end=note.startTick+note.durationTicks;
        if(note.startTick<range.startTick||end>range.endTick||note.locked||
           protectedRanges.some(span=>note.startTick<span.endTick&&end>span.startTick))continue;
        const span=spans.find(span=>note.startTick>=span.startTick&&end<=span.endTick);
        if(!span)continue;
        const tones=core.resolveCoreTrackRole(track)==='bass'&&span.chord.bass!==undefined?[span.chord.bass]:span.chord.pcs;
        const original=note.pitch;
        for(let distance=0;distance<=12;distance++){
          const choices=value.variant==='B'?[original+distance,original-distance]:[original-distance,original+distance];
          const pitch=choices.find(n=>n>=0&&n<=127&&tones.includes(n%12));
          if(pitch!==undefined){note.pitch=pitch;break;}
        }
        if(note.pitch!==original)updates.push(clone(note));
      }
      track.notes.sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);
    }
    if(!updates.length)throw Error('保護範囲を除くと、変更が必要な音符がありません。');
    return {midiData:next,range,updates};
  }
  // Instrument selection is explicit GM routing, never claimed as model inference.
  function remakeNewTrack(session,role){
    const presets={piano:{program:0,name:'Piano（ピアノ）'},bass:{program:32,name:'Bass（ベース）'},strings:{program:48,name:'Strings（ストリングス）'}};
    const preset=presets[role];if(!preset)throw Error('unsupported-remake-instrument');
    const tracks=session.midiData.tracks;
    if(tracks.length>=64)throw Error('arrangement-track-limit');
    const used=new Set(tracks.map(t=>t.channel)),channel=Array.from({length:16},(_,i)=>i+1).find(c=>c!==10&&!used.has(c));
    if(!channel)throw Error('no-free-midi-channel');
    let id=`arrange-${role}`,index=2;while(tracks.some(t=>t.id===id))id=`arrange-${role}-${index++}`;
    return{id,name:preset.name,trackType:'midi-melodic',roleAssignment:role,role,channel,program:preset.program,muted:false,notes:[]};
  }
  function bindRemake(value,source,mode,amount=50,destinationTrackId=source.trackId,newTrack=null){
    if(!['revise','layer','delete','replace'].includes(mode)||![25,50,100].includes(amount))throw Error('invalid-remake-operation');
    if(mode!=='delete'&&!value?.importedMidi)throw Error('remake-model-midi-required');
    const result=mode==='delete'?{version:1,kind:'melody',variant:'A',synthetic:true,localOnly:true,source:'structured-midi-delete',range:clone(source.range),summary:'Delete（選択Track・範囲の音符を削除する規則操作）',applyPolicy:'candidate-only'}:clone(value);
    if(typeof destinationTrackId!=='string'||!destinationTrackId||(mode!=='layer'&&destinationTrackId!==source.trackId))throw Error('invalid-remake-destination');
    if(newTrack&&(mode!=='layer'||newTrack.id!==destinationTrackId||newTrack.notes?.length!==0))throw Error('invalid-remake-new-track');
    result.remake={...clone(source),mode,amount,destinationTrackId,...(newTrack?{newTrack:clone(newTrack)}:{})};
    result.summary+=` / ${mode} / Track ${source.trackId} → ${destinationTrackId} / ${source.range.startMeasure}–${source.range.endMeasure}小節 / ${amount}%`;
    return result;
  }
  // Role hints are local rules, never calibrated probabilities or automatic assignments.
  function analyzeInstrumentRoles(session,core){
    const range=selectedRange(session,core),ppq=session.midiData.ppq||480;
    return(session.midiData.tracks||[]).map(track=>{
      const notes=(track.notes||[]).filter(n=>Number.isFinite(n.pitch)&&n.startTick<range.endTick&&n.startTick+n.durationTicks>range.startTick);
      const pitches=notes.map(n=>n.pitch).sort((a,b)=>a-b),median=pitches.length?pitches[Math.floor(pitches.length/2)]:null;
      const reasons=[],scores={melody:0,bass:0,harmony:0,drums:0};
      if(core.isDrumTrack?.(track)||track.channel===10){scores.drums+=10;reasons.push('Drum channel/type（打楽器チャンネル・種別）')}
      if(Number.isInteger(track.program)&&track.program>=32&&track.program<=39){scores.bass+=5;reasons.push('GM bass（GMベース音色）')}
      if(Number.isInteger(track.program)&&track.program>=48&&track.program<=55){scores.harmony+=4;reasons.push('GM strings（GMストリングス音色）')}
      if(median!==null&&median<48){scores.bass+=3;reasons.push('Low register（低音域）')}
      const starts=new Map();for(const n of notes)starts.set(n.startTick,(starts.get(n.startTick)||0)+1);
      const polyphony=starts.size?[...starts.values()].filter(n=>n>1).length/starts.size:0;
      if(polyphony>=0.3){scores.harmony+=4;reasons.push('Simultaneous notes（同時発音）')}
      if(notes.length&&polyphony<0.1&&median>=48){scores.melody+=2;reasons.push('Single-note upper line（中高音の単音列）')}
      const ranked=Object.entries(scores).sort((a,b)=>b[1]-a[1]),role=ranked[0][1]?ranked[0][0]:'unknown',uncertainty=!notes.length||ranked[0][1]-ranked[1][1]<3?'high':'medium';
      return{trackId:track.id,name:track.name||track.id,channel:track.channel??null,program:track.program??null,noteCount:notes.length,minPitch:pitches[0]??null,maxPitch:pitches.at(-1)??null,medianPitch:median,notesPerQuarter:notes.length/Math.max(1,(range.endTick-range.startTick)/ppq),simultaneousStartRatio:polyphony,role,uncertainty,reasons,assignedRole:track.roleAssignment||track.part||'unassigned',method:'local-rules-v1',range:clone(range)};
    });
  }
  // Duration-weighted pitch-class matching. Scores are heuristic, not probabilities.
  function analyzeChords(session,core){
    const range=selectedRange(session,core),roles=analyzeInstrumentRoles(session,core);
    if(range.endMeasure-range.startMeasure>=64)throw Error('chord-analysis-limit-64-bars');
    const names=['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
    const vocabulary=names.flatMap(name=>['','m','7','m7','maj7','dim','sus4'].map(q=>ensembleChords(name+q)[0]));
    const rows=[];
    for(let bar=range.startMeasure;bar<=range.endMeasure;bar++){
      const span=core.measureRangeToTicks({startMeasure:bar,endMeasure:bar},session.midiData),weights=Array(12).fill(0);
      for(const track of session.midiData.tracks||[]){
        const hint=roles.find(r=>r.trackId===track.id);
        if(hint?.role==='drums'||track.channel===10)continue;
        const role=track.roleAssignment||track.part||hint?.role;
        const weight=role==='melody'||role==='vocal'?0.25:role==='bass'?0.8:1;
        for(const n of track.notes||[]){
          if(!Number.isInteger(n.pitch)||n.pitch<0||n.pitch>127||!Number.isFinite(n.startTick)||!Number.isFinite(n.durationTicks)||n.durationTicks<=0)continue;
          const overlap=Math.max(0,Math.min(span.endTick,n.startTick+n.durationTicks)-Math.max(span.startTick,n.startTick));
          weights[n.pitch%12]+=overlap*weight;
        }
      }
      const total=weights.reduce((a,b)=>a+b,0),distinct=weights.filter(w=>w>0).length;
      const ranked=vocabulary.map(c=>({...c,score:total?c.pcs.reduce((sum,pc)=>sum+weights[pc],0)/total-0.15*c.pcs.filter(pc=>weights[pc]===0).length-0.025*(c.pcs.length-3):0})).sort((a,b)=>b.score-a.score||a.pcs.length-b.pcs.length||a.symbol.localeCompare(b.symbol));
      const best=ranked[0],margin=best.score-ranked[1].score;
      const known=total>0&&distinct>=3&&best.score>=0.75&&margin>=0.04;
      rows.push({measure:bar,startTick:span.startTick,endTick:span.endTick,symbol:known?best.symbol:null,root:known?best.root:null,confidence:known&&margin>=0.15?'high':known?'medium':'unknown',score:best.score,margin,candidates:total?ranked.slice(0,3):[],method:'duration-pitch-class-rules-v1'});
    }
    return{method:'duration-pitch-class-rules-v1',range:clone(range),midiSignature:JSON.stringify(session.midiData),rows};
  }
  function audioPitchFrame(channels,from,to,rate){
    const stride=Math.max(1,Math.floor(rate/8000)),size=Math.min(4096,Math.floor((to-from)/stride));
    if(size<256)return null;
    const samples=new Float64Array(size);
    let energy=0;
    for(let i=0;i<size;i++){
      let value=0;
      for(const channel of channels)for(let j=0;j<stride;j++)value+=channel[from+i*stride+j];
      value/=channels.length*stride;
      energy+=value*value;
      samples[i]=value*(.5-.5*Math.cos(2*Math.PI*i/(size-1)));
    }
    if(energy/size<1e-7)return null;
    const pitches=[];
    for(let pitch=36;pitch<=88;pitch++){
      const coefficient=2*Math.cos(2*Math.PI*440*2**((pitch-69)/12)*stride/rate);
      let a=0,b=0;
      for(const sample of samples){const next=sample+coefficient*a-b;b=a;a=next;}
      pitches.push(Math.sqrt(Math.max(0,a*a+b*b-coefficient*a*b)));
    }
    const peak=Math.max(...pitches),weights=Array(12).fill(0);
    let bass=null;
    pitches.forEach((power,i)=>{
      if(power<peak*.16||power<(pitches[i-1]||0)||power<(pitches[i+1]||0))return;
      const pitch=i+36;
      const fundamental=pitches[i-12]||0;
      if(fundamental>power*1.7)return;
      bass??=pitch%12;
      weights[pitch%12]=Math.max(weights[pitch%12],power);
    });
    const distinct=weights.filter(Boolean).length,total=weights.reduce((a,b)=>a+b,0);
    return {weights,bass,total,distinct};
  }
  function audioChordFrame(channels,from,to,rate,vocabulary){
    const frame=audioPitchFrame(channels,from,to,rate);
    if(!frame||frame.distinct<3)return null;
    const {weights,bass,total}=frame;
    const ranked=vocabulary.map(chord=>{
      const covered=chord.pcs.reduce((sum,pc)=>sum+weights[pc],0)/total;
      const missing=chord.pcs.filter(pc=>!weights[pc]).length;
      const score=covered-.2*missing-.018*(chord.pcs.length-3)+(bass===chord.root?.035:0);
      const symbol=chord.pcs.includes(bass)&&bass!==chord.root?chord.symbol+'/'+FLAT_NAMES[bass]:chord.symbol;
      return {...chord,symbol,score};
    }).sort((a,b)=>b.score-a.score||a.symbol.localeCompare(b.symbol)).slice(0,3);
    return ranked[0]?.score>=.66?ranked:null;
  }
  async function analyzeWavKey(file){
    if(!file||file.size>32*1024*1024)throw Error('32 MB以内のPCM WAVを指定してください。');
    const chroma=Array(12).fill(0),bassVotes=Array(12).fill(0);
    const tail=[];
    let frames=0,rate=0,usable=0;
    for await(const chunk of root.MusicStudio.pcmDecodeWavStream(file)){
      rate=chunk.sampleRate;
      const count=Math.min(chunk.channels[0].length,rate*120-frames);
      const frame=audioPitchFrame(chunk.channels,0,count,rate);
      if(frame){
        const {weights,bass,total}=frame;
        if(total>0){
          for(let pc=0;pc<12;pc++)chroma[pc]+=weights[pc]/total;
          if(bass!==null)bassVotes[bass]++;
          tail.push(bass);
          if(tail.length>6)tail.shift();
          usable++;
        }
      }
      frames+=count;
      if(frames>=rate*120)break;
      await new Promise(resolve=>root.setTimeout(resolve,0));
    }
    const seconds=rate?frames/rate:0;
    if(usable<8||chroma.filter(x=>x>=usable*.035).length<3)
      return {seconds,status:'insufficient',candidates:[]};
    const candidates=[];
    for(let rootNote=0;rootNote<12;rootNote++){
      const pitch=interval=>chroma[(rootNote+interval)%12]/usable;
      for(const [mode,scale] of Object.entries(MODES)){
        const membership=scale.intervals.reduce((sum,interval)=>sum+pitch(interval),0);
        const triad=pitch(0)+pitch(mode==='major'?4:3)+pitch(7);
        const tonicTrail=tail.filter(note=>note===rootNote).length/tail.length;
        const score=membership+.18*triad+.16*pitch(0)+.18*bassVotes[rootNote]/usable+.17*tonicTrail;
        candidates.push({key:FLAT_NAMES[rootNote],scale:mode,score});
      }
    }
    candidates.sort((a,b)=>b.score-a.score);
    const difference=candidates[0].score-candidates[1].score;
    return {seconds,status:difference<.13?'ambiguous':'candidate',candidates:candidates.slice(0,3)};
  }
  function wavMeterCandidates(flux,hopsPerSecond,bpm){
    if(!bpm)return [];
    const period=60*hopsPerSecond/bpm;
    const radius=Math.max(1,Math.floor(period*.10));
    const onsets=new Float64Array(flux.length);
    for(let i=0;i<flux.length;i++){
      let peak=0;
      for(let j=Math.max(0,i-radius);j<=Math.min(flux.length-1,i+radius);j++)peak=Math.max(peak,flux[j]);
      onsets[i]=peak;
    }
    let best=[],weight=0;
    for(let phase=0;phase<period;phase++){
      const beats=[];
      for(let pos=phase;pos<onsets.length;pos+=period)beats.push(onsets[Math.round(pos)]??0);
      const mean=beats.reduce((sum,value)=>sum+value,0)/beats.length;
      if(mean>weight){best=beats;weight=mean;}
    }
    if(best.length<12||weight===0)return [];
    const candidates=[];
    for(const beatsPerBar of [3,4]){
      const bars=Math.floor(best.length/beatsPerBar);
      if(bars<4)continue;
      const first=Array(beatsPerBar).fill(0),second=Array(beatsPerBar).fill(0);
      const split=Math.floor(bars/2);
      for(let bar=0;bar<bars;bar++){
        const target=bar<split?first:second;
        const beats=best.slice(bar*beatsPerBar,(bar+1)*beatsPerBar);
        const total=beats.reduce((a,b)=>a+b,0);
        if(total)beats.forEach((beat,phase)=>{target[phase]+=beat/total;});
      }
      const strongest=list=>list.indexOf(Math.max(...list));
      if(strongest(first)!==strongest(second))continue;
      const peak=strongest(first);
      const prominence=(values,divisor)=>(values[peak]-Math.max(...values.filter((_,i)=>i!==peak)))*beatsPerBar/divisor;
      const score=Math.min(prominence(first,split),prominence(second,bars-split));
      if(score>=.09)candidates.push({meter:beatsPerBar+'/4',score});
    }
    return candidates.sort((a,b)=>b.score-a.score);
  }
  function wavMeterChanges(flux,hopsPerSecond,bpm){
    const window=Math.round(20*60*hopsPerSecond/bpm);
    const step=Math.round(window/4);
    let previous=null,stable=null;
    const changes=[];
    for(let center=window>>1;center+Math.ceil(window/2)<=flux.length;center+=step){
      const meters=wavMeterCandidates(flux.slice(center-(window>>1),center+Math.ceil(window/2)),hopsPerSecond,bpm);
      const meter=meters[0]?.score>(meters[1]?.score??0)+.12?meters[0].meter:null;
      if(meter&&meter===previous?.meter){
        if(stable&&stable.meter!==meter){
          const seconds=(stable.center+previous.center)/(2*hopsPerSecond);
          changes.push({seconds:Number(seconds.toFixed(1)),from:stable.meter,to:meter,bpm});
        }
        stable={meter,center};
      }
      previous={meter,center};
    }
    return changes;
  }
  function wavSectionBoundaries(bands,hopsPerSecond){
    const block=Math.round(hopsPerSecond),features=[];
    for(let start=0;start+block<=bands.length;start+=block){
      const sum=[0,0];
      for(let i=start;i<start+block;i++){
        sum[0]+=bands[i][0];
        sum[1]+=bands[i][1];
      }
      features.push(sum.map(value=>value/block));
    }
    const contrast=[];
    const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
    for(let i=3;i+3<=features.length;i++){
      const before=features.slice(i-3,i),after=features.slice(i,i+3);
      const mean=group=>[0,1].map(band=>group.reduce((sum,row)=>sum+row[band],0)/group.length);
      const left=mean(before),right=mean(after);
      if(Math.max(Math.hypot(...left),Math.hypot(...right))<.25)continue;
      const difference=distance(left,right);
      const drift=Math.max(...before.map(row=>distance(row,left)),...after.map(row=>distance(row,right)));
      if(difference>=.45&&difference>drift*1.45)contrast.push({index:i,score:difference-drift});
    }
    const selected=[];
    for(const point of contrast.sort((a,b)=>b.score-a.score)){
      if(selected.every(other=>Math.abs(other.index-point.index)>=6))selected.push(point);
    }
    return selected.sort((a,b)=>a.index-b.index).map(point=>({seconds:Number((point.index*block/hopsPerSecond).toFixed(1))}));
  }
  async function analyzeWavTempo(file){
    if(!file||file.size>32*1024*1024)throw Error('32 MB以内のPCM WAVを指定してください。');
    const limitSeconds=120,envelope=[],bands=[];
    let frame=0,sampleRate=0,hop=0,levels=[],previous=[],low=[],samples=0;
    for await(const chunk of root.MusicStudio.pcmDecodeWavStream(file)){
      if(!sampleRate){
        sampleRate=chunk.sampleRate;
        hop=Math.round(sampleRate/100);
        low=Array(chunk.channels.length).fill(0);
        levels=[0,0];
      }
      const alpha=1-Math.exp(-2*Math.PI*160/sampleRate);
      const count=Math.min(chunk.channels[0].length,sampleRate*limitSeconds-frame);
      for(let i=0;i<count;i++){
        for(const [channel,pcm] of chunk.channels.entries()){
          const signal=pcm[i];
          low[channel]+=alpha*(signal-low[channel]);
          levels[0]+=low[channel]**2;
          levels[1]+=(signal-low[channel])**2;
        }
        frame++;
        if(++samples!==hop)continue;
        const log=levels.map(power=>Math.log1p(100*Math.sqrt(power/(hop*low.length))));
        if(previous.length)envelope.push(log.reduce((sum,value,j)=>sum+Math.max(0,value-previous[j]),0));
        bands.push(log);
        previous=log;
        samples=0;levels.fill(0);
      }
      if(frame>=sampleRate*limitSeconds)break;
      await new Promise(resolve=>root.setTimeout(resolve,0));
    }
    if(!sampleRate||frame<sampleRate*6)return {candidates:[],reason:'short',seconds:sampleRate?frame/sampleRate:0};
    const seconds=frame/sampleRate,hopsPerSecond=sampleRate/hop;
    const sections=wavSectionBoundaries(bands,hopsPerSecond);
    const strength=envelope.reduce((sum,x)=>sum+x,0)/envelope.length;
    if(strength<.006)return {candidates:[],reason:'no-pulse',seconds,sections};
    const flux=envelope.map(x=>Math.max(0,x-strength));
    const scoreAt=lag=>{
      let product=0,left=0,right=0;
      for(let i=lag;i<flux.length;i++){
        const a=flux[i],b=flux[i-lag];
        product+=a*b;left+=a*a;right+=b*b;
      }
      return left&&right?product/Math.sqrt(left*right):0;
    };
    const min=Math.floor(60*hopsPerSecond/200),max=Math.ceil(60*hopsPerSecond/55);
    const scores=[];
    const correlation=lag=>scores[lag]??(scores[lag]=scoreAt(lag));
    const peaks=[];
    for(let lag=min;lag<=max;lag++){
      const [left,score,right]=[lag-1,lag,lag+1].map(correlation);
      if(score<.12||score<left||score<=right)continue;
      const offset=.5*(left-right)/(left-2*score+right);
      // Pool evidence over 1–4 beats before truncating the candidate list.
      // A single 10 ms hop is coarse at fast tempi; longer lags refine the period.
      const period=lag+offset;
      let support=0,total=0,weight=0;
      for(let beat=1;beat<=4;beat++){
        const center=Math.round(beat*period);
        let k=center;
        for(let j=center-1;j<=center+1;j++)if(correlation(j)>correlation(k))k=j;
        const peak=correlation(k),before=correlation(k-1),after=correlation(k+1);
        support+=peak;
        const curvature=2*peak-before-after;
        if(curvature<=0||peak<before||peak<after)continue;
        const fine=k+.5*(after-before)/curvature;
        total+=fine*beat*peak;
        weight+=beat*beat*peak;
      }
      const bpm=Number((60*hopsPerSecond/(weight?total/weight:period)).toFixed(1));
      if(bpm<55||bpm>200)continue;
      // Beat subdivisions can yield a second plausible tempo. Leave the
      // choice to the listener when multiple periodicities are present.
      peaks.push({bpm,score:(support+score)/5});
    }
    peaks.sort((a,b)=>b.score-a.score||b.bpm-a.bpm);
    const candidates=[];
    for(const peak of peaks){
      if(peak.score<peaks[0].score*.65||candidates.length===3)break;
      if(candidates.every(item=>Math.abs(item.bpm-peak.bpm)>2))candidates.push(peak);
    }
    // A lag with a strong half-lag can be a half-time alias of an audible pulse.
    // Keep both candidates and prefer the faster pulse only when it also fits well.
    const leading=candidates[0];
    const doubleIndex=leading?candidates.findIndex(({bpm,score})=>Math.abs(bpm-2*leading.bpm)<=2&&score>=leading.score*.82):-1;
    if(doubleIndex>0)candidates.unshift(...candidates.splice(doubleIndex,1));
    return {
      candidates,reason:candidates.length?'candidate':'no-pulse',seconds,sections,
      meters:candidates.flatMap(({bpm})=>wavMeterCandidates(flux,hopsPerSecond,bpm).map(meter=>({...meter,bpm}))),
      meterChanges:candidates.length?wavMeterChanges(flux,hopsPerSecond,candidates[0].bpm):[]
    };
  }
  async function analyzeWavChords(file,session,core){
    if(!file||file.size>32*1024*1024)throw Error('32 MB以内のPCM WAVを指定してください。');
    const range=selectedRange(session,core),data=session.midiData,midiSignature=JSON.stringify(data);
    if(range.endMeasure-range.startMeasure>=64)throw Error('chord-analysis-limit-64-bars');
    const playback=root.MusicStudioPlayback;
    const seconds=tick=>playback.tickDurationSeconds(0,tick,data.ppq,data.tempoMap,data.tempo);
    const spans=Array.from({length:range.endMeasure-range.startMeasure+1},(_,i)=>{
      const measure=range.startMeasure+i;
      const span=core.measureRangeToTicks({startMeasure:measure,endMeasure:measure},data);
      return {measure,startTick:span.startTick,endTick:span.endTick};
    });
    const endTime=seconds(range.endTick);
    if(endTime>120)throw Error('WAVコード解析は曲の開始から120秒までです。');
    let rate,channels,offset=0;
    for await(const chunk of root.MusicStudio.pcmDecodeWavStream(file)){
      if(!rate){rate=chunk.sampleRate;channels=Array.from({length:chunk.channels.length},()=>new Float32Array(Math.min(Math.ceil(endTime*rate),Math.floor(file.size/(2*chunk.channels.length)))));}
      const count=Math.min(chunk.channels[0].length,channels[0].length-offset);
      chunk.channels.forEach((channel,i)=>channels[i].set(channel.slice(0,count),offset));
      offset+=count;
      if(offset>=channels[0].length)break;
    }
    if(!offset)throw Error('WAVに音声がありません。');
    const vocabulary=FLAT_NAMES.flatMap(name=>['','m','7','m7','maj7','dim','sus4','add9','madd9','9','m9','maj9','7b9','7#11','13'].map(q=>ensembleChords(name+q)[0]));
    const method='wav-pitch-class-v1';
    const rows=[];
    for(const span of spans){
      const startSeconds=seconds(span.startTick),endSeconds=seconds(span.endTick),segments=[],votes=new Map();
      const windows=Math.max(1,Math.ceil((endSeconds-startSeconds)/.25));
      for(let i=0;i<windows;i++){
        const from=startSeconds+(endSeconds-startSeconds)*i/windows,to=startSeconds+(endSeconds-startSeconds)*(i+1)/windows;
        const candidates=audioChordFrame(channels,Math.round(from*rate),Math.min(offset,Math.round(to*rate)),rate,vocabulary);
        const symbol=candidates?.[0].symbol??null;
        if(symbol){
          const prev=votes.get(symbol);
          votes.set(symbol,{count:(prev?.count||0)+1,candidates});
        }
        if(segments.at(-1)?.symbol===symbol)segments.at(-1).endSeconds=to;
        else segments.push({startSeconds:from,endSeconds:to,symbol});
      }
      const best=[...votes.values()].sort((a,b)=>b.count-a.count||b.candidates[0].score-a.candidates[0].score)[0];
      const candidates=best?.candidates??[],winner=candidates[0],margin=winner?winner.score-candidates[1].score:0;
      rows.push({...span,symbol:winner?.symbol??null,root:winner?.root??null,confidence:winner?'medium':'unknown',score:winner?.score??0,margin,candidates,segments,method});
      await new Promise(resolve=>root.setTimeout(resolve,0));
    }
    return {method,range,midiSignature,rows};
  }
  const CHORD_INTERVALS={
    '':[0,4,7],m:[0,3,7],dim:[0,3,6],aug:[0,4,8],sus2:[0,2,7],sus4:[0,5,7],
    '7':[0,4,7,10],m7:[0,3,7,10],maj7:[0,4,7,11],m7b5:[0,3,6,10],dim7:[0,3,6,9],
    add9:[0,4,7,14],madd9:[0,3,7,14], '9':[0,4,7,10,14],m9:[0,3,7,10,14],maj9:[0,4,7,11,14],
    '7b9':[0,4,7,10,13],'7#9':[0,4,7,10,15],'7#11':[0,4,7,10,18],'13':[0,4,7,10,14,21]
  };
  function ensembleChords(text){
    if(typeof text!=='string'||text.length>256)throw Error('invalid-ensemble-chords');
    const symbols=text.trim().split(/[\s,|→]+/).filter(Boolean);
    return symbols.map(symbol=>{
      const match=/^([A-G][#b]?)([a-z0-9#]*)(?:\/([A-G][#b]?))?$/.exec(symbol);
      if(!match||!Object.hasOwn(NOTE_PCS,match[1])||!Object.hasOwn(CHORD_INTERVALS,match[2])||(match[3]&&!Object.hasOwn(NOTE_PCS,match[3])))
        throw Error('invalid-ensemble-chord: '+symbol);
      const root=NOTE_PCS[match[1]],pcs=CHORD_INTERVALS[match[2]].map(interval=>(root+interval)%12);
      return match[3]?{symbol,root,pcs,bass:NOTE_PCS[match[3]]}:{symbol,root,pcs};
    });
  }
  // The third entry in every chord formula is its fifth (including dim/aug).
  const fifthInterval=chord=>(chord.pcs[2]-chord.root+12)%12;
  // Ordered voicings minimize total voice motion without crossing voices.
  // This is deterministic orchestration, not additional model inference.
  function performanceVoicing(pcs,low,high,previous,spread=false,bass=null){
    const size=pcs.length,choices=Array.from({length:high-low+1},(_,i)=>low+i).filter(n=>pcs.includes(n%12));
    let best=null,bestCost=Infinity;
    function visit(start,pitches,used){
      if(pitches.length===size){
        const span=pitches.at(-1)-pitches[0];
        const motion=pitches.reduce((sum,n,i)=>sum+Math.abs(n-(previous[i]??(size===1?36:52+i*5))),0);
        const spacing=spread?Math.abs(span-19)*5:span>19?12:0;
        const cost=motion+spacing;
        if(cost<bestCost){bestCost=cost;best=pitches.slice();}return;
      }
      for(let i=start;i<=choices.length-(size-pitches.length);i++){
        const pc=choices[i]%12,bit=1<<pc;
        if((used&bit)||(!pitches.length&&bass!==null&&pc!==bass))continue;
        visit(i+1,[...pitches,choices[i]],used|bit);
      }
    }
    visit(0,[],0);if(!best)throw Error('ensemble-voicing-range');return best;
  }
  function drumPerformance(value,session,core,bar){
    const span=core.measureRangeToTicks({startMeasure:bar,endMeasure:bar},session.midiData),ppq=session.midiData.ppq;
    if(!Number.isSafeInteger(ppq)||ppq<1)throw Error('invalid-ensemble-timing');
    const density=value.ensemble.section?.density||'normal',variant=value.variant,notes=[];
    const meter=root.MusicStudioMeterMap.positionAtTick(session.midiData,span.startTick);
    const compound=meter.denominator>=8&&meter.numerator>=6&&meter.numerator%3===0;
    const subdivisions=compound?1:2;
    const unit=Math.max(1,meter.ticksPerBeat/subdivisions);
    const pulse=compound?3:subdivisions;
    const endSection=value.ensemble.section?.range?.endMeasure,fill=density!=='sparse'&&bar===endSection;
    for(let step=0;step<meter.numerator*subdivisions;step++){
      const tick=span.startTick+Math.round(step*unit);
      if(tick>=span.endTick)break;
      const nextTick=span.startTick+Math.round((step+1)*unit);
      const add=(pitch,velocity)=>notes.push({pitch,startTick:tick,durationTicks:Math.min(Math.max(1,Math.round(unit/4)),span.endTick-tick),velocity});
      const onPulse=step%pulse===0,beat=Math.floor(step/pulse);
      if(density!=='sparse'||onPulse)add(42,onPulse?61:48);
      if(onPulse&&beat%2===0)add(36,beat===0?91:82);
      if(!compound&&density==='rich'&&variant==='B'&&step%4===3&&nextTick<span.endTick)add(36,82);
      if(onPulse&&beat%2===1)add(38,80);
      if(fill&&tick>=Math.max(span.startTick+unit,span.endTick-meter.ticksPerBeat*pulse/subdivisions)&&!onPulse)add(variant==='C'?45:50,68+(step%3)*4);
    }
    return notes;
  }
  function chordEnsembleNotes(value,source,session,core,role){
    const chords=ensembleChords(value.ensemble.chords||'');if(!chords.length)return null;
    const notes=[],ppq=session.midiData.ppq;
    const target=core.getTrackById(session.midiData.tracks,value.ensemble.section?.targets?.[role]),prior=(target?.notes||[]).filter(n=>n.startTick<source.range.startTick).sort((a,b)=>b.startTick-a.startTick||a.pitch-b.pitch),lastStart=prior[0]?.startTick,previous=prior.filter(n=>n.startTick===lastStart).map(n=>n.pitch).sort((a,b)=>a-b);
    const melody=session.midiData.tracks.find(t=>core.resolveCoreTrackRole(t)==='melody');
    if(!Number.isSafeInteger(ppq)||ppq<1||!['piano','bass','strings'].includes(role))throw Error('invalid-ensemble-timing');
    for(let bar=source.range.startMeasure;bar<=source.range.endMeasure;bar++){
      const span=core.measureRangeToTicks({startMeasure:bar,endMeasure:bar},session.midiData),chord=chords[(bar-source.range.startMeasure)%chords.length];
      const melodyPitches=(melody?.notes||[]).filter(n=>n.startTick<span.endTick&&n.startTick+n.durationTicks>span.startTick).map(n=>n.pitch).sort((a,b)=>a-b),ceiling=melodyPitches.length?Math.max(59,melodyPitches[0]-3):84;
      const bass=chord.bass??chord.root;
      const pcs=role==='bass'?[bass]:chord.bass===undefined?chord.pcs:[...new Set([bass,...chord.pcs])];
      const low=role==='bass'?28:chord.bass===undefined?48:40;
      const high=role==='bass'?55:Math.min(role==='strings'?79:84,Math.max(ceiling,pcs.length>4||chord.bass!==undefined?low+23:low));
      const pitches=performanceVoicing(pcs,low,high,previous,role!=='bass'&&value.variant==='B',chord.bass??null);
      previous.splice(0,previous.length,...pitches);
      const density=value.ensemble.section?.density||'normal',factor=density==='sparse'?2:density==='rich'?0.5:1;
      const meter=root.MusicStudioMeterMap.positionAtTick(session.midiData,span.startTick);
      const compound=meter.denominator>=8&&meter.numerator>=6&&meter.numerator%3===0;
      const pulse=meter.ticksPerBeat*(compound?3:1);
      const arpeggio=role==='piano'&&value.variant==='C';
      const stride=role==='strings'?span.endTick-span.startTick:Math.max(1,(arpeggio&&compound?meter.ticksPerBeat:role==='bass'||arpeggio?pulse:pulse*2)*factor);
      for(let index=0;span.startTick+Math.round(index*stride)<span.endTick;index++){
        const tick=span.startTick+Math.round(index*stride);
        const step=Math.min(span.endTick-tick,Math.round((index+1)*stride)-Math.round(index*stride));
        for(const [voice,pitch] of pitches.entries()){
          if(arpeggio&&voice!==index%pitches.length)continue;
          const offset=role==='piano'&&value.variant==='B'?Math.floor(voice*step/(pitches.length*2)):0;
          const onset=tick+offset;
          const baseVelocity=(role==='strings'?58:role==='bass'?82:68)+(density==='sparse'?-12:density==='rich'?8:0);
          const blend=Math.min(1,(tick-source.range.startTick)/Math.max(1,ppq*2));
          const accent=role==='strings'?voice*2:index%2===0?2:-4;
          const velocity=Math.round(prior.length?prior[0].velocity*(1-blend)+baseVelocity*blend:baseVelocity)+accent;
          // Rich bass alternates chord root and fifth; the downbeat stays on the root.
          let rendered=pitch;
          if(role==='bass'&&chord.bass===undefined&&(density==='rich'||value.variant==='B')&&index%2===1){
            rendered=pitch+fifthInterval(chord);
            if(rendered>55)rendered-=12;
          }
          notes.push({pitch:rendered,startTick:onset-source.range.startTick,durationTicks:Math.max(1,Math.min(Math.round(step*(role==='strings'?1:arpeggio?0.7:0.9)),span.endTick-onset)),velocity:Math.max(1,Math.min(127,velocity))});
          if(notes.length>4096)throw Error('ensemble-note-limit');
        }
      }
    }
    return notes;
  }
  function bindEnsemble(value,source,chords='',section=null){
    ensembleChords(chords);
    if(!value?.importedMidi?.notes?.length)throw Error('ensemble-model-notes-required');
    if(section?.targets&&(typeof section.targets!=='object'||Array.isArray(section.targets)||Object.entries(section.targets).some(([role,id])=>!['piano','bass','strings','drums'].includes(role)||typeof id!=='string'||id.length>200)||new Set(Object.values(section.targets).filter(Boolean)).size!==Object.values(section.targets).filter(Boolean).length))throw Error('invalid-section-targets');
    if(section){if(!['intro','verse','prechorus','chorus','bridge','interlude','outro'].includes(section.name)||!['sparse','normal','rich'].includes(section.density)||!Array.isArray(section.roles)||!section.roles.length||new Set(section.roles).size!==section.roles.length||section.roles.some(r=>!['piano','bass','strings','drums'].includes(r)))throw Error('invalid-ensemble-section');}
    const result=clone(value);result.ensemble={version:1,source:clone(source),roles:['piano','bass','strings','drums'],chords,...(section?{section:clone(section)}:{}),method:'model-phrase-plus-rule-orchestration-v1'};
    result.summary+=' / Ensemble（ピアノ・ベース・ストリングス・規則ドラム）';return result;
  }
  // Explicit section coverage; no inferred labels, gaps, or automatic adoption.
  function wholeSongPlan(project,session,core,workspace){
    const end=session.midiData.editor?.measureCount,settings=workspace?.sectionArrangements;
    if(!Number.isSafeInteger(end)||end<1||end>256)throw Error('whole-song-limit-256-bars');
    if(!Array.isArray(settings)||!settings.length)throw Error('全小節にSectionを設定してください。');
    const ordered=clone(settings).sort((a,b)=>a.range.startMeasure-b.range.startMeasure),chunks=[];
    let cursor=1;const midiSignature=JSON.stringify(session.midiData);
    for(const setting of ordered){
      const r=setting.range;
      if(!Number.isSafeInteger(r?.startMeasure)||!Number.isSafeInteger(r?.endMeasure)||r.startMeasure!==cursor||r.endMeasure<cursor||r.endMeasure>end)throw Error('Sectionの重複・空白・曲外範囲を修正してください。');
      const actual=core.measureRangeToTicks(r,session.midiData);
      if(actual.startTick!==r.startTick||actual.endTick!==r.endTick)throw Error('拍子変更後のSectionを再設定してください。');
      bindEnsemble({importedMidi:{notes:[{}]},summary:''},{},'',setting);
      // One bar per inference keeps meter/key/tempo changes bounded and auditable.
      for(let bar=r.startMeasure;bar<=r.endMeasure;bar++){
        const range=core.measureRangeToTicks({startMeasure:bar,endMeasure:bar},session.midiData),copy={...session,editRange:{startMeasure:bar,endMeasure:bar}};
        const context=createContext(project,copy,core),track=core.getTrackById(session.midiData.tracks,core.currentTrackId(session)),source={version:1,trackId:track?.id,range:clone(range),midiSignature:midiSignature,notes:(track?.notes||[]).filter(n=>n.startTick<range.endTick&&n.startTick+n.durationTicks>range.startTick).sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch).slice(0,64).map(n=>({...clone(n),startTick:Math.max(n.startTick,range.startTick),durationTicks:Math.min(n.startTick+n.durationTicks,range.endTick)-Math.max(n.startTick,range.startTick)}))},meter=root.MusicStudioMeterMap.positionAtTick(session.midiData,range.startTick);
        const tempo=[...(session.midiData.tempoMap||[])].filter(e=>e.tick<=range.startTick).sort((a,b)=>a.tick-b.tick).at(-1);
        const changes=[...(session.midiData.tempoMap||[]),...(session.midiData.keySignatureMap||[])].filter(e=>e.tick>range.startTick&&e.tick<range.endTick);
        if(changes.length)throw Error('小節途中のテンポ・キー変更は全曲モデル生成未対応です。');
        if(!track||core.isDrumTrack(track))throw Error('whole-song-melodic-source-required');
        const review=workspace.harmonyReview;
        if(review&&review.analysis?.midiSignature!==midiSignature)throw Error('コード確認を更新してください。');
        const chord=review?.analysis?.rows?.find(row=>row.measure===bar)?.symbol||'';
        ensembleChords(chord);
        chunks.push({range,source,section:clone(setting),key:context.key,bpm:Math.round(tempo?.bpm||session.midiData.tempo||72),numerator:meter.numerator,denominator:meter.denominator,chords:chord,modelInputNotes:Math.min(64,source.notes.length)});
      }
      cursor=r.endMeasure+1;
    }
    if(cursor!==end+1)throw Error('全小節にSectionを設定してください。');
    return{version:1,range:core.measureRangeToTicks({startMeasure:1,endMeasure:end},session.midiData),midiSignature:midiSignature,chunks,method:'sequential-bar-model-plus-rule-orchestration'};
  }
  function japaneseArrangement(instruction,workspace){
    if(typeof instruction!=='string'||instruction.length>500)throw Error('invalid-arrangement-instruction');
    const clauses=instruction.trim().split(/[。\n;；]+/).map(s=>s.trim()).filter(Boolean);
    if(!clauses.length)throw Error('対応する定型指示を入力してください。');
    const settings=clone(workspace.sectionArrangements||[]),changes=[];
    for(const clause of clauses){
      if(clause==='元のメロディーは変更しない'){changes.push('全曲編曲は伴奏のみ。元メロディーTrackは差し替え禁止。');continue;}
      const match=/^(Aメロ|Bメロ|サビ|イントロ|間奏|アウトロ)(?:は|を|の)(静かに|豪華に|ベースだけ作り直す|ストリングスを追加する|もう少し切なく|ピアノ中心に)$/.exec(clause);
      if(!match)throw Error('未対応・曖昧な指示です。対象Sectionと定型表現を指定してください。');
      const name=({Aメロ:'verse',Bメロ:'prechorus',サビ:'chorus',イントロ:'intro',間奏:'interlude',アウトロ:'outro'})[match[1]],targets=settings.filter(s=>s.name===name);
      if(!targets.length)throw Error('対象Sectionがありません。先に小節範囲を設定してください。');
      for(const setting of targets){
        const op=match[2];if(op==='静かに')setting.density='sparse';
        else if(op==='豪華に')setting.density='rich';
        else if(op==='ベースだけ作り直す'){if(!setting.targets?.bass)throw Error('既存Bassの差し替え先を設定してください。');setting.roles=['bass'];}
        else if(op==='ストリングスを追加する'){setting.roles=['strings'];setting.targets={strings:''};}
        else if(op==='もう少し切なく')setting.mood='切ない';
        else if(op==='ピアノ中心に')setting.roles=['piano'];
        changes.push(`M${setting.range.startMeasure}–${setting.range.endMeasure} ${match[1]}: ${op} / ${setting.density} / ${setting.roles.join(', ')}${setting.mood?' / '+setting.mood:''}`);
      }
    }
    return{version:1,instruction,settings,changes,method:'finite-japanese-arrangement-commands',mutates:false};
  }
  function wholeSongCandidate(plan,parts,index){
    if(!plan?.chunks?.length||parts.length!==plan.chunks.length||parts.some(p=>!p?.ensemble||p.ensemble.wholeSong))throw Error('incomplete-whole-song');
    const value=clone(parts[0]);value.variant=String.fromCharCode(65+index);value.range=clone(plan.range);
    value.ensemble.source.range=clone(plan.range);value.ensemble.source.midiSignature=plan.midiSignature;
    // Store the original MIDI signature once, rather than once per bar.
    // Readers hydrate this reference only after checking the parent signature.
    const compact=parts.map(part=>{const p=clone(part);if(p.ensemble.source.midiSignature!==plan.midiSignature)throw Error('stale-whole-song-part');delete p.ensemble.source.midiSignature;return p;});
    value.ensemble.wholeSong={version:2,method:plan.method,parts:compact};
    value.summary=`${value.variant}: Whole song（全曲） / ${parts.length}小節を順次モデル生成・規則編曲 / 元メロディー保持`;
    return value;
  }
  function detailLines(value){
    if(!value||!value.kind)return[];
    if(value.harmonyFollow)return [value.harmonyFollow.chords,'選択MIDIトラックの音高を補正。時刻・長さ・強さは保持。'];
    if(value.ensemble?.wholeSong)return ['全曲候補 / 1小節ずつ順次モデル推論。各小節の選択Track先頭64音まで入力。',...value.ensemble.wholeSong.parts.map(p=>`M${p.range.startMeasure}: ${p.ensemble.section.name} / ${p.ensemble.section.density} / 入力${Math.min(64,p.ensemble.source.notes.length)}音 / ${p.ensemble.chords||'コード未指定'} / 伴奏・ドラムは規則補完${p.modelGeneration?.performance&&Number.isFinite(p.modelGeneration.performance.elapsedSeconds)?` / A/B/C total（3候補計） ${p.modelGeneration.performance.elapsedSeconds.toFixed(2)}s・ONNX ${p.modelGeneration.performance.onnxCalls?.base||0}+${p.modelGeneration.performance.onnxCalls?.token||0} calls`:''}`),'音楽品質・聴感は未受入。Preview→Listen→小節・楽器を指定してApply。'];
    if(value.ensemble)return[...(value.ensemble.chords?[`コード連動（規則処理）: ${value.ensemble.chords} / 根音ベース・和音ピアノ・近接声部ストリングス。1小節1コード。`]:[]),value.ensemble.chords?'Piano・Bass・Strings: 指定コードの規則伴奏。音高・リズムはAI推論ではありません。':'Piano: モデル出力を配置 / Bass・Strings: モデル出力の音高を規則で音域・密度調整','Drums: 拍子に沿う規則パターン。AIドラム推論ではありません。','元曲は保持。楽器・小節を選び、試聴してから一括採用。全パートの自然さは未受入。'];
    if(value.remake)return[`Track ${value.remake.trackId} / M${value.range.startMeasure}–${value.range.endMeasure}`,value.remake.mode==='delete'?'規則による削除候補・AI判断ではありません':value.remake.mode==='revise'?`モデル出力の音高を元音符へ対応・変更対象 ${value.remake.amount}%（時刻・長さ・強さを保持）`:'モデル出力を指定Trackへ追加する候補・元音符保持','Tempo・Meterを保持。追加先は既存Trackまたは新規Piano/Bass/Strings。音色指定は規則処理。複数楽器一括生成・自由文の完全理解は未対応。', 'Preview → Listen → Apply。未採用の元音符は保存データに残ります。'];
    if(value.source==='imported-midi-output')return[`File ${value.importedMidi?.fileName||''}`,`Notes ${value.importedMidi?.notes?.length||0}`,`Source PPQ ${value.importedMidi?.sourcePpq} → ${value.importedMidi?.ppq}`, '拍位置を保持・Projectのテンポ/拍子/音源を使用', '生成モデル・素材ライセンスはMIDIから確認できません'];
    const family=`Family ${value.candidateFamily?.variant||value.variant}`;
    if(value.kind==='melody')return[`Key ${value.key}`,`Motif → answer / ${value.cadence}`,`Degrees ${value.scaleDegrees.join('–')}`,`Rhythm ${value.rhythm}`,family];
    if(value.kind==='chord')return[`Key ${value.key}`,value.progression.join(' → '),`Bass root-motion ${value.bassCandidate?.candidateId}`,`Melody alignment Preview only`,family];
    if(value.kind==='section')return[`Shape ${value.shape}`,value.plan.map(item=>`${item.label} ${item.bars} bars`).join(' / '),`Arrangement ${value.arrangementCandidateRef?.candidateId}`,family];
    if(value.kind==='arrangement')return[`Tracks ${value.tracks.join(', ')||'none'}`,`Register ${value.register}`,`Dynamics ${value.dynamics}`,`Section/Chord ${value.sectionCandidateRef?.candidateId}`,family];
    if(value.kind==='continuation')return[`Method ${value.method}`,`Source notes ${value.sourcePhrase?.noteCount||0}`,`Variation ${value.variation}`,`Cadence ${value.cadence}`,family];
    return[`Section ${value.section}`,`${value.lineCount} lines / ${value.lines?.map(line=>line.syllableCount).join('-')} syllables`,`Stress ${value.stressPolicy}`,`Linked melody ${value.linkedMelodyCandidate}`,family];
  }
  // A sampled motif supplies pitch contour, accents and rhythmic variation.
  // Plan the form in bars first. Model silence or an early EOS cannot shorten it.
  const themeProfiles=[
    {name:'跳ねる八分・上行',pre:[2,3,4,5,6,3,4,5],hook:[4,5,3,6,2,5,1,1],tail:[4,5,6,1,2,4,5,1],
      beats:[[0,2,3,4,6],[0,1,3,5],[0,2,3,5,6,7],[0,3,4]],shape:[0,2,5,4,2,0,-2,0],kick:[0,3,4,6],bass:[0,2,3,4,6],keys:[0,3,6]},
    {name:'裏拍・問いかけ',pre:[6,5,4,1,2,3,4,5],hook:[6,4,1,5,6,3,4,5],tail:[6,4,5,1,4,2,5,1],
      beats:[[0,1,2,5,7],[1,3,4,6],[0,1,3,4,5,7],[1,2,4]],shape:[4,2,-1,2,0,-2,-4,0],kick:[0,3,5,7],bass:[0,1,3,5,7],keys:[1,3,5,7]},
    {name:'ロングトーン・分散和音',pre:[4,1,2,6,4,3,2,5],hook:[1,5,6,3,4,1,2,5],tail:[1,5,6,4,2,3,4,1],
      beats:[[0,3,4],[0,2,4,5,6],[0,2,5,6],[0,4]],shape:[-2,1,4,3,1,0,-2,-3],kick:[0,4,7],bass:[0,3,4,7],keys:[0,1,2,3,4,5,6,7]},
    {name:'下降動機・四つ打ち',pre:[2,5,3,6,4,1,2,5],hook:[4,3,6,5,4,1,2,5],tail:[4,3,6,5,2,4,5,1],
      beats:[[0,2,4,5,7],[0,2,3,4,5,6],[0,1,2,4,6],[0,2,5]],shape:[5,3,1,-2,0,3,2,0],kick:[0,2,4,6],bass:[0,1,2,3,4,5,6,7],keys:[0,2,4,6]},
    {name:'シンコペーション・応答',pre:[6,3,4,1,4,6,2,5],hook:[1,3,4,5,3,6,2,5],tail:[1,3,4,6,4,5,1,1],
      beats:[[0,1,3,6],[0,2,3,5,7],[0,3,4,6,7],[0,1,4]],shape:[0,-2,2,5,3,1,-2,2],kick:[0,1,4,7],bass:[0,1,3,4,7],keys:[0,3,4,7]}
  ];
  function themeSketch(plan,index,source,{low,high,expressive=false,ppq=480}){
    const profile=themeProfiles[index],key=parseKey(plan.key||'C');
    if(!profile||!source.length||plan.signature.numerator!==4||plan.signature.denominator!==4)throw Error('主題か拍子を確認してください。');
    const scale=MODES[key.mode].intervals.map(n=>(n+key.pc)%12);
    const pitches=Array.from({length:high-low+1},(_,i)=>low+i).filter(n=>scale.includes(n%12));
    const centre=(low+high)/2,bar=ppq*4,step=ppq/2,lead=[],chords=[],rows=[];
    const targets=new Map(),sketches=[];
    const sourceAt=i=>source[i%source.length];
    const register=(pc,near)=>near+((pc-near+126)%12)-6;
    for(const section of plan.sections){
      const role=section.id.split('-')[0],size=section.endMeasure-section.startMeasure+1;
      const chorus=['chorus','final'].includes(role),pre=role==='pre',quiet=['verse','verse2','intro','outro'].includes(role);
      const sequence=chorus?profile.hook:pre?profile.pre:role==='bridge'||role==='interlude'?[6,3,4,1,2,6,4,5]:[1,5,6,4,3,6,2,5];
      for(let j=0;j<size;j++){
        const b=section.startMeasure-1+j,finalBar=b===plan.bars-1;
        const tail=chorus&&size>=12&&j>=size-8;
        let degree=(tail?profile.tail:sequence)[j%8];
        if(!chorus&&!pre&&role!=='outro'&&j%8<4)degree=sequence[(j+2*index)%8];
        if(pre&&j===size-1)degree=5;
        if(finalBar)degree=1;
        const symbol=degreeChord(key,degree),chord=ensembleChords(symbol)[0];
        chords.push(symbol);
        const endLine=j%4===3||j===size-1;
        const opening=chorus&&j%8<2&&size>=4;
        const material=opening?j%8:(b+Math.floor(j/4)*3);
        const motif=sourceAt(material*5);
        const styleIndex=(j%4+(pre?1:quiet?2:0))%4;
        let beats=profile.beats[styleIndex].slice();
        if(!opening&&j%4===2&&motif.pitch%2===0)beats=profile.beats[(styleIndex+1)%4].slice();
        if(quiet&&beats.length>3)beats.splice(1,1);
        // Leave room for the answer before the hook returns.
        if(chorus&&!opening&&!endLine&&j%8===6)beats=[0,3,4];
        if(role==='intro'&&!endLine)beats=profile.beats[j%2].slice();
        if(endLine)beats=finalBar?[0,2]:pre&&j===size-1?[0,1,3,4]:[0,2,3,5];
        if(expressive&&!endLine&&!opening&&j%4===2&&beats[0]===0&&beats[1]>=1)beats.splice(1,0,.5);
        const lift=chorus?(tail?3.3:2.1)+(opening?0:[0,0,1,-1,-2,0,2,1][j%8]):pre?-4+6*(j+1)/size:quiet?-3:-1;
        const row={b,role,chord,chorus,quiet,j,endLine,finalBar,tail};
        rows.push(row);
        const phraseStart=lead.length;
        for(const [k,pos] of beats.entries()){
          const n=material*5+k,raw=sourceAt(n),next=beats[k+1]??8;
          const contour=profile.shape[(Math.round(pos)+2*(j%4))%8];
          const chroma=register(raw.pitch%12,Math.round(centre))-centre;
          const target=centre+lift+contour*.84+chroma*.43;
          const prev=lead.at(-1)?.pitch;
          const strong=k===0||next-pos>=2||pos===4;
          const ending=finalBar&&k===beats.length-1;
          const anchor=opening?targets.get(j%8+'-'+k):null;
          const delta=Math.sign(raw.pitch-sourceAt(n+source.length-1).pitch);
          const cost=p=>{
            const interval=prev==null?0:p-prev,absolute=Math.abs(interval);
            return Math.abs(target-p)+Math.max(0,absolute-4)*1.8+
              (absolute>7&&!expressive?28:0)+(p===prev?(lead.at(-2)?.pitch===p?10:2):0)+
              (chord.pcs.includes(p%12)?0:strong?6:.4)+(Math.sign(interval)===delta?0:.85)+
              (ending&&p%12!==key.pc?12:0)+(anchor!=null?Math.abs(p-anchor)*3:0);
          };
          const pitch=pitches.reduce((best,p)=>cost(p)<cost(best)?p:best);
          if(opening&&j<2&&!targets.has(j+'-'+k))targets.set(j+'-'+k,pitch);
          const length=(next-pos)*step;
          const breath=next===8&&endLine&&!finalBar?Math.min(length*.5,step):0;
          const gap=ending?0:Math.round(Math.min(ppq*.07,length*.09)+breath);
          const velocity=Math.min(118,Math.round(67+(chorus?13:pre?j/size*9:0)+(strong?6:0)+raw.velocity*.12));
          lead.push({startTick:b*bar+Math.round(pos*step),durationTicks:Math.round(length)-gap,pitch,velocity});
        }
        sketches.push({measure:b+1,from:phraseStart,to:lead.length});
      }
    }
    const notes={melody:lead,piano:[],drums:[],bass:[],guitar:[],strings:[],synth:[]};
    let voicing=[];
    for(const {b,role,chord,chorus,quiet,j,endLine,finalBar,tail} of rows){
      const at=b*bar,build=role==='intro'&&j>=4;
      const energy=chorus?(tail?12:8):build?1:quiet?-9:0;
      const add=(role,pos,dur,pitch,vel)=>notes[role].push({startTick:at+Math.round(pos*step),
        durationTicks:Math.min(Math.round(step*dur),bar-Math.round(step*pos)),pitch,velocity:Math.max(1,Math.min(124,Math.round(vel+energy)))});
      const inversions=chord.pcs.map((pc,i)=>{
        let base=register(pc,54);
        return [base,...[1,2].map(k=>base+(chord.pcs[(i+k)%3]-pc+12)%12)];
      });
      const travel=v=>v.reduce((s,p,k)=>s+Math.abs(p-(voicing[k]??(52+k*4))),0);
      voicing=inversions.sort((a,b)=>travel(a)-travel(b))[0];
      const bass=register(chord.root,40),approach=register(rows[b+1]?.chord.root??key.pc,bass+2);
      const pulses=finalBar?[0]:build?profile.bass:quiet?[0,4,6]:endLine?[0,3,4,6,7]:profile.bass;
      for(const [i,pos] of pulses.entries()){
        const end=pulses[i+1]??8;
        const fifth=i%3===2&&pos!==4,octave=chorus&&pos===4&&j%2===1;
        const p=pos===7&&endLine?approach:fifth?bass+fifthInterval(chord):octave?bass+12:bass;
        add('bass',pos,(end-pos)*(pos%2?.78:.94),p,87+(pos===0?7:0)-i%3*3);
      }
      const keys=finalBar?[0]:quiet?[0,3,6]:endLine?[0,3,4]:profile.keys;
      for(const [i,pos] of keys.entries()){
        const dur=((keys[i+1]??8)-pos)*(index===1?.65:.9);
        const arp=index===2||quiet&&!endLine;
        const line=arp?[voicing[[0,1,2,1,0,2,1,2][i]]+(i>=4?12:0)]:voicing;
        for(const pitch of line)add('piano',pos,dur,pitch,68+(pos===0?5:0)-i%3*4);
        if(chorus&&pos===0&&index!==2)add('piano',pos,dur,voicing[2]+12,61);
      }
      for(const [i,pitch] of voicing.entries()){
        add('strings',0,7.8,pitch+12,48+i*4);
        for(const pos of (finalBar?[0]:[0,3,4,7]))add('guitar',pos+i*.045,finalBar?7.4:.72,pitch,65-i*4);
      }
      for(const pos of (finalBar?[0]:[0,2,3,5,6]))add('synth',pos,finalBar?7.7:.88,voicing[(pos+b)%3]+12,62);
      const kicks=finalBar?[0]:build?profile.kick:quiet?[0,4]:endLine?[0,3,4]:profile.kick;
      for(const pos of kicks)add('drums',pos,.45,36,96-(pos%2)*15);
      if(chorus&&j%8===0||finalBar)add('drums',0,2.5,49,87);
      if(finalBar)continue;
      for(const pos of (quiet&&index===2?[4]:[2,6]))add('drums',pos,.44,38,92);
      for(let pos=0;pos<8;pos+=quiet&&!build?2:1){
        if(endLine&&pos>=6)break;
        add('drums',pos,.32,pos===7&&j%2===1?46:tail?51:42,54+(pos%2===0?10:-4)+(j+pos)%4);
      }
      if(endLine){
        const fill=([ [50,47,43],[38,50,45],[47,45,41],[50,38,47],[45,43,41] ])[index];
        fill.forEach((pitch,i)=>add('drums',6.5+i*.5,.36,pitch,72+i*8));
      }else if(j%4===2)add('drums',5.5,.3,38,43);
    }
    for(const part of Object.values(notes))part.sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);
    return {notes,chords,profile:profile.name,sketches};
  }
  root.MusicStudioAIComposition=Object.freeze({VERSION,fifthInterval,themeSketch,analyzeWavKey,analyzeWavTempo,analyzeWavChords,harmonyFollowPlan,MELODY_SECTIONS:Object.freeze(MELODY_SECTIONS),melodySection,secondsRange,performanceVoicing,drumPerformance,japaneseArrangement,wholeSongPlan,wholeSongCandidate,analyzeChords,ensembleChords,chordEnsembleNotes,analyzeInstrumentRoles,bindEnsemble,remakeNewTrack,remakeSource,remakePrompt,replacementPrompt,scopedGenerationChords,replacementHarmony,fitReplacementHarmony,bindRemake,defaultContext,midiCandidate,generationOptions,keyFromEvent,parseKey,chordsForKey,createContext,candidateValues,sectionTimeline,lyricsTimeline,lyricsTimelineRows,lyricsMelodyReferenceChoices,lyricsMelodyReferencePreview,lyricsMelodyReferenceRows,arrangementTimeline,arrangementTimelineRows,arrangementReferencePreview,arrangementTrackPreview,arrangementDestinationPreview,arrangementReferenceRows,detailLines});
})(typeof window!=='undefined'?window:globalThis);
