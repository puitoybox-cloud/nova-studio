/* Music Studio compact local-only AI Assistant panel. Optional loopback host; no external provider path. */
(function(root){
  'use strict';
  const states=new Map(),tabs=new Map(),productionPlans=new Map(),executionKey=Symbol('ai-approved-execution');
  const FAMILY_COMPONENTS=[['melody','Melody（メロディ）'],['chord','Chord / Bass（コード候補からBass）'],['section','Section（構成）'],['arrangement','Arrangement（編成metadata）'],['lyrics-structure','Lyrics（歌詞metadata）'],['continuation','Continuation（続き）']];
  const clone=value=>JSON.parse(JSON.stringify(value));
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const app=()=>root.MusicStudio,ui=()=>root.MusicStudioAIAssistantUI,ai=()=>root.MusicStudioAIWorkflow,composition=()=>root.MusicStudioAIComposition,materializer=()=>root.MusicStudioAICandidatePreview,familyPreview=()=>root.MusicStudioAIFamilyPreview,familyApply=()=>root.MusicStudioAIFamilyApply,core=()=>root.MusicStudioEditor;
  function project(id){return app()?.state.projects.find(item=>item.projectId===id)||null}
  function stateFor(project){let record=states.get(project.projectId);if(record?.revision===project.revision)return record;try{record={state:ui().createState(project,{workspace:project.aiWorkspace}),revision:project.revision,pending:false,error:'',message:''}}catch(error){record={state:null,revision:project.revision,pending:false,error:error.message,message:''}}record.harmonyAnalysis=clone(record.state?.workspace?.harmonyReview?.analysis||null);record.modelChords=record.state?.workspace?.harmonyReview?.chords;record.savedWorkspace=workspaceContent(project.aiWorkspace??null);states.set(project.projectId,record);return record}
  function targetInfo(project,session,record){const model=ui().viewModel(record.state,project,session,core()),track=core().getTrackById(session.midiData.tracks,model.target.trackId);return{model,trackName:track?.name||model.target.trackId,range:`${model.target.range.startMeasure}–${model.target.range.endMeasure}小節`,notes:model.target.selectedNoteIds.length?model.target.selectedNoteIds.join(', '):`${core().notesInRange(session,model.target.range).length} notes in range`}}
  function lastAppliedTarget(record,projectId){
    const request=record.state.workspace.requests.findLast(item=>item.kind==='edit'&&item.status==='applied'
      &&item.context?.project?.projectId===projectId&&item.provenance?.adapter?.startsWith('local-japanese-'));
    return request?.context.target||null;
  }
  function activeRequest(state){return state.workspace.requests.find(item=>item.requestId===state.activeRequestId)||null}
  const sectionOps={rewrite:'部分再作曲',insert:'区間追加',duplicate:'複製',move:'移動',delete:'削除',resize:'長さ変更'};
  function sectionControl(p,session,record){
    const items=core().projectSectionsSnapshot?.(session,p)?.items||[],selection=session.editRange||{};
    const count=session.midiData.editor?.measureCount||1,id=esc(JSON.stringify(p.projectId)),prefix='MusicStudioAIAssistantPanel.';
    const plan=record.sectionPlan,draft=record.sectionDraft||{},busy=!!record.sectionRequest;
    const field=(label,key,v,max=10000)=>`<label>${label}<input type="number" min="1" max="${max}" step="1" id="aiCut${key}" value="${esc(v)}"></label>`;
    const options=(rows,val)=>rows.map(([k,v])=>`<option value="${esc(k)}"${k===val?' selected':''}>${esc(v)}</option>`).join('');
    const button=(label,fn,arg='',disabled=false)=>`<button type="button" class="music-secondary" onclick="${prefix}${fn}(${id}${arg})" ${disabled?'disabled':''}>${label}</button>`;
    const labels=Object.values(ai().sectionLabels||{});
    const trackOptions=[['melody','主旋律のみ'],['accompaniment','伴奏のみ'],...session.midiData.tracks.map(t=>['track:'+t.id,t.name||t.id])];
    const chosen=plan?.choices[plan.variant];
    return `<details class="music-section-editor" ${plan||busy||record.sectionOpen?'open':''}><summary>部分再作曲・区間編集（全${count}小節）</summary>
      <div class="music-ai-actions" role="group" aria-label="曲構成から選択">${items.map((s,i)=>button(esc(s.label||s.id)+' '+esc(s.startMeasure)+'〜'+esc(s.endMeasure),'pickSection',','+i,busy)).join('')}</div>
      <div class="music-ai-form-grid">
        <label>操作<select id="aiCutOp">${options(Object.entries(sectionOps),draft.action)}</select></label>
        <label>再作曲する楽器<select id="aiCutTarget">${options(trackOptions,draft.target)}</select></label>
        ${field('開始小節','First',draft.first??selection.startMeasure??1)}${field('終了小節','Last',draft.last??selection.endMeasure??1)}
        <label>追加する区間<select id="aiCutLabel">${options(labels.map(v=>[v,v]),draft.label||'間奏')}</select></label>
        ${field('複製・移動後の先頭小節','At',draft.at??count+1)}${field('長さ変更後の小節数','Length',draft.length??8)}
      </div>
      <small>追加は開始〜終了小節を挿入します。部分再作曲では指定外の楽器・小節、歌詞の割付とコードを保持します。ロックを含む小節はそのまま残します。</small>
      <div class="music-ai-actions">${button('端末内で候補作成','previewSection','',busy)}
        ${(root.location?.hostname==='127.0.0.1'||root.__NOVA_GENERATION_HOST__===true)?button('SkyTNTで旋律を作り直す','previewSection',',true',busy):''}
        ${busy?button('生成を中止','rejectEdit'):''}</div>
      ${plan?`<p>${esc(plan.method)} ・ ${sectionOps[plan.command.action]} ・ ${chosen.first}〜${chosen.last}小節 ・ 編集後 ${chosen.midi.editor.measureCount}小節</p>
        <div class="music-ai-actions">${button('元を試聴','listenSection',',-1')}${plan.choices.map((c,i)=>button((i?'B':'A')+'を試聴','listenSection',','+i)).join('')}${button('試聴停止','stopGeneratedSong')}</div>
        <div class="music-ai-form-grid"><label>採用候補<select id="aiCutVariant" onchange="${prefix}chooseSection(${id},Number(this.value))">${options(plan.choices.map((c,i)=>[i,i?'B':'A']),plan.variant)}</select></label>
        ${plan.command.action==='rewrite'?field('採用開始','AdoptFirst',plan.first,chosen.last)+field('採用終了','AdoptLast',plan.last,chosen.last):''}</div>
        <div class="music-ai-actions">${button('採用内容を確認','requestEditApproval')}${button('候補を破棄','rejectEdit')}</div>`:''}
      <small>音声は変更しません。歌声は必要に応じて再生成してください。</small>
    </details>`;
  }
  function sectionInputs(){
    return {action:value('#aiCutOp'),target:value('#aiCutTarget'),first:Number(value('#aiCutFirst')),last:Number(value('#aiCutLast')),
      label:value('#aiCutLabel'),at:Number(value('#aiCutAt')),length:Number(value('#aiCutLength'))};
  }
  function pickSection(id,index){
    const {p,session}=approvalContext(id),r=stateFor(p),section=core().projectSectionsSnapshot(session,p).items[index];
    if(!section||r.sectionRequest)return;
    r.sectionDraft={...sectionInputs(),first:section.startMeasure,last:section.endMeasure,length:section.endMeasure-section.startMeasure+1};
    r.sectionOpen=true;r.sectionPlan=null;r.approval=null;app().editorStopCandidateAudition?.();refresh(id);
  }
  function chooseSection(id,variant){
    const r=states.get(id),plan=r?.sectionPlan;
    if(!plan?.choices[variant])return;
    if(plan.command.action==='rewrite'){plan.first=Number(value('#aiCutAdoptFirst'));plan.last=Number(value('#aiCutAdoptLast'))}
    plan.variant=variant;r.approval=null;refresh(id);
  }
  function sectionBaseline(p,session,r){
    return JSON.stringify([batchBaseline(p,session,r),session.songHarmony,core().projectSectionsSnapshot(session,p)]);
  }
  function verifiedSection(id,r){
    const {p,session}=approvalContext(id),plan=r.sectionPlan;
    if(!plan||plan.session!==session||plan.baseline!==sectionBaseline(p,session,r)||
      plan.instruction!==value('#musicAIInstruction').trim())throw Error('編集元または指示が変わりました。候補を作り直してください。');
    return plan;
  }
  async function listenSection(id,variant){
    const r=states.get(id);
    try{
      const plan=verifiedSection(id,r),chosen=plan.choices[variant<0?0:variant];
      if(!chosen)throw Error('試聴する候補を指定してください。');
      if(variant>=0)chooseSection(id,variant);
      const midi=variant<0?plan.session.midiData:chosen.midi;
      const last=Math.min(chosen.last,midi.editor.measureCount),first=Math.min(chosen.first,last);
      const range=root.MusicStudioMeterMap.rangeToTicks(midi,first,last);
      const result=await app().editorAuditionCandidate({tracks:midi.tracks,fullSong:true,transport:{
        ...range,ppq:midi.ppq,bpm:midi.tempo,tempoMap:midi.tempoMap}});
      if(r.sectionPlan!==plan)return;
      r.message=result.ok?`${variant<0?'元の曲':variant?'B':'A'}を試聴中 ・ ${first}〜${last}小節`:result.reason;
    }catch(error){r.message=error.message}
    refresh(id);
  }
  async function previewSection(id,useModel=false,requested=null){
    const {p,session}=approvalContext(id),r=stateFor(p);
    if(r.sectionRequest)return;
    r.editPreviewToken=null;r.approval=null;r.audioPlan=null;r.editBatch=null;r.sectionPlan=null;r.sectionOpen=true;
    const cmd=requested||sectionInputs(),instruction=value('#musicAIInstruction').trim();
    if(r.state.activeRequestId)ui().rejectActive(r.state,'Replaced by section preview');
    r.sectionDraft=cmd;r.state.instruction=instruction;app().editorStopCandidateAudition?.();
    const baseline=sectionBaseline(p,session,r),seed=72+(session.midiData.sectionEditRevision||0)*3;
    const workspace=r.state.workspace;
    try{
      let leads=[],method='端末内の編曲規則';
      if(useModel){
        const data=session.midiData;
        if(cmd.action!=='rewrite'||cmd.target!=='melody')throw Error('SkyTNTでは「部分再作曲」「主旋律のみ」を選択してください。');
        if(cmd.last>data.editor.measureCount||cmd.last<cmd.first||cmd.first<1)throw Error('対象小節が範囲外です。');
        const range=root.MusicStudioMeterMap.rangeToTicks(data,cmd.first,cmd.last);
        const timing=root.MusicStudioMeterMap.positionAtTick(data,range.startTick),key=session.songHarmony?.key||p.musicalSettings?.key||'C';
        const maxTicks=Math.min(15360,Math.round((range.endTick-range.startTick)*480/data.ppq));
        const requestId=r.sectionRequest=root.crypto.randomUUID();
        r.message='SkyTNTで主旋律の動機を生成中です。';refresh(id);
        const result=await app().localGenerationRequest('compose',{requestId,seed,events:64,max_ticks:maxTicks,
          bpm:Math.round(data.tempo),key,numerator:timing.numerator,denominator:timing.denominator,
          pitch_min:57,pitch_max:77,style:'varied',description:'明るい',genre:'pop',chords:''});
        if(states.get(id)!==r||r.sectionRequest!==requestId||app().state.midiEditor!==session)return;
        if(result.synthetic!==false||result.model!=='skytnt/midi-model-tv2o-medium'||result.candidates?.length!==3)throw Error('モデル結果を検証できません。');
        if(project(id)!==p||sectionBaseline(p,session,r)!==baseline)throw Error('生成中に編集元が変わりました。');
        leads=result.candidates.slice(0,2).map((candidate,index)=>{
          const bytes=Uint8Array.from(root.atob(candidate.midiBase64),v=>v.charCodeAt(0));
          const notes=composition().midiCandidate(bytes,{size:bytes.length,name:'phrase.mid'},{range:{startTick:0,endTick:maxTicks},key},index).importedMidi.notes;
          return generatedLeadNotes(notes);
        });
        method='SkyTNT '+result.revision+' / 動機＋端末内の編曲規則';
      }
      const choices=(['rewrite','insert'].includes(cmd.action)?[0,1]:[0])
        .map(i=>ai().sectionMutation(p,session,workspace,cmd,i,leads[i]));
      r.sectionPlan={session,baseline,command:cmd,choices,variant:0,first:choices[0].first,last:choices[0].last,instruction,method};
      r.message='候補を作成しました。試聴後に採用範囲を選択してください。';
    }catch(error){r.message='区間編集を停止しました。'+error.message}
    finally{r.sectionRequest=null;if(states.get(id)===r&&app().state.midiEditor===session)refresh(id)}
  }
  function sectionEditScope(id,r){
    const {p,session}=approvalContext(id),plan=verifiedSection(id,r),choice=plan.choices[plan.variant];
    const {action}=plan.command,next=clone(choice.midi);
    if(action==='rewrite'){
      const first=Number(value('#aiCutAdoptFirst')||plan.first),last=Number(value('#aiCutAdoptLast')||plan.last);
      if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||first>last||first<choice.first||last>choice.last)
        throw Error('採用範囲は候補内の開始・終了小節で指定してください。');
      plan.first=first;plan.last=last;
      const range=root.MusicStudioMeterMap.rangeToTicks(next,first,last);
      const inside=n=>n.startTick>=range.startTick&&n.startTick<range.endTick;
      for(const t of next.tracks)if(choice.tracks.includes(t.id)){
        const source=core().getTrackById(session.midiData.tracks,t.id);
        t.notes=source.notes.filter(n=>!inside(n)).concat(t.notes.filter(inside)).sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);
      }
      if(JSON.stringify(next.tracks)===JSON.stringify(session.midiData.tracks))throw Error('採用範囲に変更がありません。');
    }
    root.MusicStudioMeasureLocks.validateEdit(session.midiData,next,core());
    const operation=sectionOps[action],title=`${operation} ${plan.variant?'B':'A'} ・ ${plan.first}〜${plan.last}小節`;
    const before=core().projectSectionsSnapshot(session,p),sections=choice.sections?{before,after:{present:true,items:choice.sections}}:null;
    const workspace=clone(r.state.workspace);
    workspace.history.push({kind:'section-edit',operation:action,variant:plan.variant,first:plan.first,last:plan.last,tracks:choice.tracks,method:plan.method,command:clone(plan.command)});
    return {kind:'sectionEdit',target:p.projectName||id,changes:[title,
      `曲の長さ ${session.midiData.editor.measureCount} → ${next.editor.measureCount}小節`,
      ...choice.tracks.map(key=>core().getTrackById(next.tracks,key)?.name||key)],
      impact:'MIDIと曲構成をまとめて保存できます。音声素材は維持します。Undoで元に戻せます。',
      signature:JSON.stringify({baseline:plan.baseline,next,workspace,sections}),next,workspace,sections};
  }
  function applySectionEdit(id,r,current){
    const session=app().state.midiEditor,workspace=r.state.workspace;
    const changed=core().applyAtomicMidiSnapshot(session,session.midiData,current.next,
      {workspace,before:workspace,after:current.workspace,projectSections:current.sections});
    if(!changed.applied)throw Error(changed.reason);
    app().editorStopCandidateAudition?.();
    r.sectionPlan=null;r.sectionDraft=null;r.pending=true;r.state.instruction='';r.message='区間編集を反映しました。元の音声を保持しています。';
    app().repaintEditor();
  }
  function assistant(project,session,record){const info=targetInfo(project,session,record),request=activeRequest(record.state),changes=request?.proposal?.result?.changes,history=record.state.workspace.history.slice(-5).reverse(),choices=(changes?.updates||[]).map(note=>`<label><input type="checkbox" name="musicAINote" value="${esc(note.id)}" ${record.noteReviews?.get(request?.requestId)?.get(note.id)===false?'':'checked'} onchange="MusicStudioAIAssistantPanel.captureNoteReview('${esc(project.projectId)}')"> ${esc(note.id)} → ${esc(editNoteResult(note,request))}</label>`).join('');return`<div class="music-ai-context"><span>Track <b>${esc(info.trackName)}</b></span><span>Range <b>${esc(info.range)}</b></span><span>Note <b>${esc(info.notes)}</b></span></div><label class="music-ai-instruction"><span>指示（端末内・日本語の移調、強さ、長さ、音声処理。複数指示は改行で区切る。例：編曲：サビを豪華に／2小節目のコードの固定を設定する／次の工程）</span><textarea id="musicAIInstruction" rows="2" maxlength="2000" placeholder="例：「Piano」の2小節目の音を2半音下げる">${esc(record.state.instruction)}</textarea></label><small>工程をまとめる例　この範囲の制作工程：歌詞を割り付ける→Mixを調整する→Masteringで仕上げる</small><label>対象音声<input type="file" accept="audio/*,.wav,.flac" onchange="MusicStudioAIAssistantPanel.captureAudioFile('${esc(project.projectId)}',this.files[0])"></label><small>音声指示は規則解析です。「この音声をボーカルと楽器に分けて」「このピアノ音声をMIDIにして」に対応。選択ファイル全体を実モデルへ渡します。</small><div class="music-ai-actions"><button class="music-primary" type="button" onclick="MusicStudioAIAssistantPanel.previewEdit('${esc(project.projectId)}')">Preview（確認）</button><button class="music-primary" type="button" onclick="MusicStudioAIAssistantPanel.requestEditApproval('${esc(project.projectId)}')" ${request?.status==='preview'||record.audioPlan||record.editBatch?'':'disabled'}>Apply（採用）</button><button class="music-secondary" type="button" onclick="MusicStudioAIAssistantPanel.rejectEdit('${esc(project.projectId)}')" ${['requested','preview'].includes(request?.status)?'':'disabled'}>Reject</button><button class="music-secondary" type="button" onclick="MusicStudioAIAssistantPanel.requestUndoApproval('${esc(project.projectId)}')">Undo（元に戻す）</button>${record.audioContext?`<button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.cancelAudioPlan('${esc(project.projectId)}')">音声処理の取り込みを中止</button>`:''}</div><p class="music-ai-status" role="status">${esc(record.message||status(request))}</p>${record.editBatch?'<ol>'+record.editBatch.steps.map(step=>'<li>'+esc(step)+'</li>').join('')+'</ol>':''}${['edit','audio','editBatch','undo','sectionEdit'].includes(record.approval?.kind)?approvalHtml(project,record):''}${sectionControl(project,session,record)}${productionPlanHtml(project)}${productionGuide(project,session,record)}${choices?`<fieldset class="music-ai-note-choice" data-request-id="${esc(request?.requestId||'')}"><legend>部分採用するnote</legend><div class="music-ai-note-review"><button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.selectAllNotes('${esc(project.projectId)}',true)">All（全て選択）</button><button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.selectAllNotes('${esc(project.projectId)}',false)">None（選択解除）</button><span>Checked notes only（チェックした音符だけ採用）</span></div>${choices}<label><input type="checkbox" id="aiFamilyMetadataOnly" ${record.familyMetadataOnly?'checked':''} onchange="MusicStudioAIAssistantPanel.selectFamilyComponents('${esc(project.projectId)}')"> Metadata only（採用記録のみ／MIDIを変更しない）</label></fieldset>`:''}<details><summary>変更理由・provenance・履歴</summary><p>${esc(request?.reason||'User instruction / deterministic local preview')}</p><ol>${history.map(row=>`<li>${esc(row.kind)} / ${esc(row.requestId||row.setId||'local')}</li>`).join('')||'<li>履歴はまだありません。</li>'}</ol></details>`}
  const instrumentalGuide=/^(?:歌なし|器楽曲|インスト)(?:で|として)[、 ]*(?:次の工程|完成までの工程|完成WAVまでの手順)[。？?]?$/;
  const guideRequest=/^(?:(?:同じ範囲|この範囲|この曲)(?:で|の|は)[、 ]*)?(?:次は何をする|次の工程|制作の流れ|完成までの工程|曲を完成させる手順)[。？?]?$/;
  function guideTarget(project,session,record){
    if(!record.guideRequested?.scope)return null;
    const target=record.guideRequested.scope==='current'
      ? {trackId:core().currentTrackId(session),range:session.editRange}
      : lastAppliedTarget(record,project.projectId);
    const track=target&&core().getTrackById(session.midiData.tracks,target.trackId);
    const range=target?.range;
    if(!track||!range||range.startMeasure<1||range.endMeasure<range.startMeasure||range.endMeasure>session.midiData.editor.measureCount)return null;
    return {track,range};
  }
  function openGuideStep(id,action,pinnedTarget=null){
    const p=project(id),session=app().state.midiEditor;
    if(!p||session?.projectId!==id)return false;
    const record=stateFor(p);
    if(record.approval||record.editBatch||record.audioPlan||activeRequest(record.state)?.status==='preview'){
      record.message='先に表示中の候補を確認し、承認・拒否・取消を選んでください。';
      refresh(id);
      return false;
    }
    if(['song','candidates'].includes(action)){
      root.MusicStudioAIAssistantPanel.setTab(id,action);
      return true;
    }
    if(!['midi','lyrics','sing','vocal','mix','master','export'].includes(action))return false;
    if(session.dirty||record.pending||core().projectSectionsPending?.(session)){
      record.message='編集内容を保存してから、次の工程を開いてください。';
      refresh(id);
      return false;
    }
    if(action==='sing'&&!p.syllableAssignments?.length){
      record.message='先に対象トラックの歌詞を音符に割り付けて保存してください。';
      refresh(id);
      return false;
    }
    if(action==='sing')action='lyrics';
    if(action==='lyrics'&&(pinnedTarget||record.guideRequested?.scope)){
      const target=pinnedTarget||guideTarget(p,session,record);
      if(!target){
        record.message='歌詞を割り付けるトラックと小節を確認してください。';
        refresh(id);
        return false;
      }
      return app().openLyricsAssignment(id,{trackId:target.track.id,range:target.range});
    }
    return app().productionOpenAction(action,id);
  }
  const productionStageNames=new Map([
    ['MIDIを編集する','midi'],['コードと編曲を考える','candidates'],
    ['歌詞を割り付ける','lyrics'],['Sinsyで歌唱を生成する','sing'],
    ['歌唱を録音・編集する','vocal'],['Mixを調整する','mix'],
    ['Masteringで仕上げる','master'],['完成WAVを書き出す','export']
  ]);
  function planProductionStages(id,session,record,instruction){
    const match=/^(この範囲|同じ範囲)の制作工程[：:]\s*(.+)$/s.exec(instruction);
    if(!match)return false;
    productionPlans.delete(id);
    const labels=match[2].split(/\s*(?:→|\r?\n)\s*/);
    if(labels.length<2||labels.length>8||labels.some(label=>!productionStageNames.has(label)))
      throw Error('対応する工程名を2〜8件、→で区切って指定してください。');
    const target=match[1]==='この範囲'
      ? {trackId:core().currentTrackId(session),range:session.editRange}
      : lastAppliedTarget(record,id);
    if(!target?.trackId||!target.range)throw Error('対象トラックと小節範囲を選んでください。');
    const track=core().getTrackById(session.midiData.tracks,target.trackId);
    if(!track)throw Error('対象トラックを確認できません。');
    productionPlans.set(id,{target:clone({trackId:target.trackId,range:target.range}),labels,index:0});
    record.message='工程を順番に確認できます。編集・採用・保存は各画面で内容を確認して実行してください。';
    return true;
  }
  async function openNextProductionStage(id){
    const p=project(id),session=app()?.state.midiEditor;
    if(!p||session?.projectId!==id)return false;
    const record=stateFor(p),plan=productionPlans.get(id);
    if(!plan||plan.opening||plan.index>=plan.labels.length)return false;
    const track=core().getTrackById(session.midiData.tracks,plan.target.trackId);
    const range=plan.target.range;
    if(!track||range.startMeasure<1||range.endMeasure<range.startMeasure||
      range.endMeasure>session.midiData.editor.measureCount||
      core().currentTrackId(session)!==plan.target.trackId||
      JSON.stringify(session.editRange)!==JSON.stringify(range)){
      productionPlans.delete(id);
      record.message='トラックまたは小節範囲が変わりました。対象を選び直して工程を再確認してください。';
      refresh(id);
      return false;
    }
    const action=productionStageNames.get(plan.labels[plan.index]);
    plan.opening=true;
    try{
      if(!await openGuideStep(id,action,{track,range}))return false;
      plan.index+=1;
      refresh(id);
      return true;
    }finally{plan.opening=false}
  }
  function clearProductionPlan(id){
    productionPlans.delete(id);
    refresh(id);
  }
  function productionPlanHtml(project){
    const plan=productionPlans.get(project.projectId);
    if(!plan)return '';
    const id=esc(JSON.stringify(project.projectId)),range=plan.target.range;
    const rows=plan.labels.map((label,index)=>{
      const action=productionStageNames.get(label);
      const whole=['mix','master','export','vocal'].includes(action);
      return `<li>${esc(label)}${whole?'（曲全体）':''}${index<plan.index?'（画面を開きました）':''}</li>`;
    }).join('');
    return `<section aria-label="複数工程の計画"><p>${esc(project.projectName)} / ${esc(plan.target.trackId)} / ${range.startMeasure}–${range.endMeasure}小節</p><ol>${rows}</ol>
      <button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.openNextProductionStage(${id})" ${plan.index>=plan.labels.length?'disabled':''}>次の工程を開く</button>
      <button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.clearProductionPlan(${id})">工程計画を取消</button></section>`;
  }
  function productionGuide(project,session,record){
    const workspace=record.state.workspace,target=guideTarget(project,session,record);
    const hasNotes=session.midiData.tracks.some(track=>track.notes.length);
    const hasArrangement=session.midiData.tracks.some(track=>track.part!=='melody'&&track.notes.length)||workspace.sectionArrangements?.length;
    const hasLyrics=project.syllableAssignments?.some(row=>row?.format==='music-studio-lyrics-note-assignment');
    const hasVocal=project.longWavAssets?.some(asset=>asset.vocalTake);
    const hasMixSources=project.pcmMix?.assets?.length||project.longWavAssets?.some(asset=>!asset.vocalTake);
    const instrumental=record.guideRequested?.instrumental===true;
    const hasMaster=project.finalExportHistory?.length;
    const hasExport=project.finalExportDeliveries?.length;
    const steps=[
      ['song','曲を作る','曲名・テンポ・拍子・調と編成を決めて新規作成します。'],
      ['midi','メロディーを作る',hasNotes?'現在の音符を試聴し、必要な範囲を編集します。':'音符を入力するか、A/B/C候補から旋律を選びます。'],
      ['candidates','コードと編曲を考える',hasArrangement?'構成を使って伴奏候補を試聴します。':'曲をセクションに分け、コードと伴奏を検討します。'],
      ['lyrics','日本語歌詞を割り付ける',hasLyrics?'保存済みの割付を試聴し、読みとタイミングを確認します。':'歌詞の読みを音符に割り付けます。歌のない曲は次の工程に進めます。'],
      ['sing','Sinsyで歌唱を生成する','保存済みの歌詞割付から、トラックと小節範囲を確認して新しい歌声テイクを保存します。'],
      ['vocal','歌唱を録音・編集する',hasVocal?'保存済みテイクを比較し、採用するテイクと編集内容を確認します。':'対象の曲に歌を録音するか、録音ファイルを取り込みます。'],
      ['mix','音量と音のバランスを整える',hasMixSources?'Mixを再生し、各素材の音量と定位を確認します。':'必要なMIDI・音声素材をMixへ追加します。'],
      ['master','曲全体を仕上げる','Masteringで曲全体の音量とピークを整え、候補を試聴します。'],
      ['export','完成WAVを書き出す',hasExport?'保存済み書き出しがある曲です。必要なら新しい候補を作ります。':'Exportで完成候補を試聴し、書き出し先と形式を確認します。']
    ];
    const nextIndex=!hasNotes?1:!hasArrangement?2:!instrumental&&!hasLyrics?3:!instrumental&&!hasVocal?4:!hasMixSources?6:hasMaster?8:7;
    const next=record.guideRequested
      ? '<p role="status">'+esc(record.guideRequested.scope&&!target?'対象範囲を確認できません。編集対象を選び直してください。':hasExport?'書き出し履歴を確認できます。':steps[nextIndex][2])+'</p>'
      : '';
    const scope=target
      ? `<p data-ai-guide-target>${esc(project.songTitle||project.projectName)} / ${esc(target.track.name||target.track.id)}（${esc(target.track.id)}） / ${target.range.startMeasure}–${target.range.endMeasure}小節</p>`
      : `<p data-ai-guide-project>対象の曲 ${esc(project.songTitle||project.projectName)}</p>`;
    const buttons=steps.filter(([action])=>!instrumental||!['lyrics','sing','vocal'].includes(action)).map(([action,label,description])=>{
      const command=`MusicStudioAIAssistantPanel.openGuideStep(${JSON.stringify(project.projectId)},'${action}')`;
      return `<li><button type="button" class="music-secondary" onclick="${esc(command)}">${esc(label)}</button> ${esc(description)}</li>`;
    }).join('');
    return `<details class="music-ai-production-guide" ${record.guideRequested?'open':''}><summary>曲作りから完成WAVまでの工程</summary>${scope}${next}<ol>${buttons}</ol></details>`;
  }
  function undoApprovalScope(id,record){
    const {p,session}=approvalContext(id),last=session.undo.at(-1);
    if(!last)throw Error('取り消せる編集がありません。');
    return {kind:'undo',target:p.projectName||id,changes:['直前の編集を元に戻す'],
      impact:'直前の編集単位に含まれる音符・設定・制作履歴を復元します。保存すると復元内容が残ります。',
      signature:JSON.stringify({baseline:batchBaseline(p,session,record),count:session.undo.length,last})};
  }
  function approvalHtml(project,record){
    const approval=record.approval,id=esc(project.projectId);
    return `<section class="music-ai-approval" role="group" aria-label="実行前の承認"><h3>変更の承認</h3>
      <p>対象: ${esc(approval.target)}</p><ul>${approval.changes.map(change=>`<li>${esc(change)}</li>`).join('')}</ul>
      <p>影響: ${esc(approval.impact)}</p><button type="button" class="music-primary" onclick="MusicStudioAIAssistantPanel.confirmApprovedChange('${id}')">承認して実行</button>
      <button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.rejectApproval('${id}')">拒否</button>
      <button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.cancelApproval('${id}')">取消</button></section>`;
  }
  function approvalContext(id){
    const p=project(id),session=app()?.state?.midiEditor;
    if(!p||session?.projectId!==id)throw Error('対象の曲を開き直してください。');
    return {p,session};
  }
  function editNoteResult(note,request){
    const adapter=request?.provenance?.adapter||'';
    if(adapter.startsWith('local-japanese-velocity-'))return `強さ ${note.velocity}`;
    if(adapter.startsWith('local-japanese-length-'))return `長さ ${note.durationTicks} tick`;
    return `MIDI ${note.pitch}`;
  }
  function editApprovalScope(id,record){
    const {p,session}=approvalContext(id),audio=record.audioPlan;
    if(record.editBatch){
      const batch=record.editBatch;
      if(batch.session!==session||batch.baseline!==batchBaseline(p,session,record)||batch.instruction!==value('#musicAIInstruction').trim())throw Error('編集条件が変わりました。複数指示を再Previewしてください。');
      return {kind:'editBatch',target:p.projectName||id,changes:batch.steps,
        impact:'表示した全工程を一括適用します。Undoでまとめて戻せます。Saveで編集と履歴を保存します。',
        signature:JSON.stringify({baseline:batch.baseline,instruction:batch.instruction,steps:batch.steps,midi:batch.nextMidi,workspace:batch.nextWorkspace})};
    }
    const target=p.projectName||id,instruction=value('#musicAIInstruction').trim();
    if(audio){
      if(record.pending||session.dirty)throw Error('未保存の編集を保存してから音声処理を承認してください。');
      if(audio.kind==='separate'&&app().selectedMidiProject?.()?.projectId!==id)throw Error('音声を分離する対象の曲を選び直してください。');
      if(instruction!==audio.instruction||audio.file!==record.audioFile||JSON.stringify(p)!==audio.baseline)throw Error('音声指示を再Previewしてください。');
      return {kind:'audio',target:`${target} / ${audio.file.name}`,changes:[audio.kind==='separate'?'音声を分離':audio.description||'音声をMIDIへ変換'],
        impact:audio.kind==='separate'
          ?'選択音声全体を分離します。6本のStemと元音声は別バージョンへの保存を確認してから書き込みます。'
          :'選択音声全体をMIDIに変換し、新しいプロジェクトに保存します。',
        signature:JSON.stringify({project:p,midi:session.midiData,baseline:audio.baseline,instruction,mode:audio.transcriptionMode,instrument:audio.transcriptionInstrument})};
    }
    const request=activeRequest(record.state),selected=new Set(noteReviewInputs(id).filter(input=>input.checked).map(input=>input.value));
    const updates=request?.proposal?.result?.changes?.updates?.filter(note=>selected.has(note.id))||[];
    if(request?.status!=='preview'||!updates.length||updates.length!==selected.size)throw Error('承認するPreviewと選択音符を確認してください。');
    if(instruction!==record.state.instruction)throw Error('指示を再Previewしてください。');
    const track=request.context.target;
    return {kind:'edit',target:`${target} / ${track.trackId} / ${track.range.startMeasure}–${track.range.endMeasure}小節`,
      changes:updates.map(note=>`${note.id} → ${editNoteResult(note,request)}`),impact:'選択音符と編集履歴を変更します。Saveでプロジェクトへ保存できます。',
      signature:JSON.stringify({project:p,midi:session.midiData,request,updates,instruction})};
  }
  function localSongSketch(plan,draft){
    if(!draft.brief.trim()||draft.method==='blank'||!plan.tracks.some(t=>t.role==='melody'))return null;
    if(draft.method!=='auto')throw Error('指定のモデルで候補を生成するか、作曲方式を自動にしてください。');
    if(plan.signature.numerator!==4||plan.signature.denominator!==4||plan.bars>512)
      throw Error('端末内の主題展開は4/4・512小節以内です。構成だけ作る場合は「構成のみ」を選択してください。');
    const [low,high]=draft.voiceRange.split(':').map(Number);
    if(!Number.isInteger(low)||!Number.isInteger(high)||low<40||high>88||high-low<7)throw Error('歌唱音域を確認してください。');
    let seed=2166136261;
    for(const c of (draft.seed||draft.brief+plan.title))seed=Math.imul(seed^c.codePointAt(0),16777619)>>>0;
    const index=seed%5;
    const source=Array.from({length:32},()=>{
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      return {pitch:60+(seed>>>16)%12,velocity:65+(seed>>>8)%32};
    });
    const sketch=composition().themeSketch(plan,index,source,{low,high,expressive:draft.leadMode==='vocal-expressive',ppq:480});
    const notes={};
    for(const track of plan.tracks){
      const part=sketch.notes[track.role];
      if(!part?.length||part.some(n=>!Number.isFinite(n.velocity)||n.durationTicks<=0||n.startTick<0||n.startTick+n.durationTicks>plan.bars*1920))
        throw Error(track.name+'の生成結果が不正です。作成を中止しました。');
      notes[track.id]=part;
    }
    return {local:true,notes,sectionChords:sketch.chords,bars:plan.bars,chords:sketch.chords.slice(0,4).join(' '),profile:sketch.profile};
  }
  function songApprovalScope(id,record){
    const plan=record.state.newSongPreview;
    if(record.creatingSong||record.songGenerating)throw Error('新規曲を処理中です。');
    if(!plan)throw Error('新規曲のPreviewが必要です。');
    const inputs=currentSongDraft();
    if(JSON.stringify(inputs)!==record.songPreviewInput)throw Error('新規曲を再Previewしてください。');
    const generated=record.songGenerated||localSongSketch(plan,inputs);
    return {kind:'song',target:plan.title,changes:[`${plan.bpm} BPM / ${plan.signature.numerator}/${plan.signature.denominator} / ${plan.key||'調未設定'} / ${plan.bars}小節`,`編成: ${plan.tracks.map(track=>track.name).join(', ')}`,...(plan.mood?[`曲調 ${plan.mood}`]:[]),...plan.sections.map(section=>`${section.label} ${section.startMeasure}〜${section.endMeasure}小節`),
        ...(generated?[`${generated.local?"端末内・規則作曲":"SkyTNT"} / ${generated.bars}小節 / ${generated.chords}`,...Object.entries(generated.notes).map(([role,notes])=>`${role} ${notes.length}音`)]:['構成のみ（音符なし）'])],
      impact:'新しいプロジェクトを保存し、編集画面を開きます。',
      signature:JSON.stringify({plan,inputs,generated:generated||null})};
  }
  function arrangementApprovalScope(id,record){
    const {p,session}=approvalContext(id),saved=record.japanesePlan;
    if(!saved||saved.plan.instruction!==value('#aiJapaneseArrangement')||saved.workspace!==JSON.stringify(record.state.workspace)||saved.midi!==JSON.stringify(session.midiData))throw Error('編曲指示を再Previewしてください。');
    return {kind:'arrangement',target:p.projectName||id,changes:saved.plan.changes,
      impact:'指定したSectionの編曲設定を変更します。次の工程は全曲候補の生成と試聴です。',
      signature:JSON.stringify({project:p,saved})};
  }
  function sectionApprovalScope(id,record){
    const {p,session}=approvalContext(id),{range,section,after}=sectionArrangementChange(p,session,record);
    return {kind:'section',target:`${p.projectName||id} / ${range.startMeasure}–${range.endMeasure}小節`,
      changes:[`${section.name} / 密度: ${section.density}`,...section.roles.map(role=>`${role} → ${section.targets[role]||'新規トラック'}`)],
      impact:'選択小節の編曲設定を変更します。次の候補生成で使われます。Saveで保存できます。',
      signature:JSON.stringify({project:p,midi:session.midiData,workspace:record.state.workspace,after})};
  }
  function harmonyApprovalScope(id,record,kind,index){
    const {p,session}=approvalContext(id),change=harmonyChange(session,record,kind,index);
    return {kind,index,target:p.projectName||id,changes:change.changes,
      impact:'コード設定と編集履歴を更新します。次回の編曲候補生成に反映されます。Saveで保存できます。',
      signature:JSON.stringify({project:p,midi:session.midiData,workspace:record.state.workspace,after:change.after})};
  }
  function wholeSongApprovalScope(id,record,kind,options){
    const {p,session}=approvalContext(id),workspace=record.state.workspace;
    if(record.localModelBusy)throw Error('全曲生成の処理が終了してから実行してください。');
    const checkpoint=workspace.wholeSongCheckpoint;
    if(kind!=='wholeSong'&&!checkpoint)throw Error('中断地点がありません。');
    let changes,impact;
    if(kind==='wholeSong'){
      const plan=composition().wholeSongPlan(p,session,core(),workspace);
      changes=[`${options.resume?'中断地点から再開':'全曲候補を生成'} / ${plan.chunks.length}小節 / A・B・C`];
      impact=options.autoSave?'進捗ごとに中断地点と曲の編集内容を保存します。完了後は候補を試聴して採用できます。':'中断地点と候補を編集画面の作業データに追加します。';
    }else{
      changes=[`中断地点 / 完了${checkpoint.results.length} / ${checkpoint.total}小節`];
      impact=kind==='wholeSongSave'?'中断地点と現在の曲の編集内容を保存します。':'作業データから中断地点を削除します。';
    }
    return {kind,index:options,target:p.projectName||id,changes,impact,
      signature:JSON.stringify({baseline:batchBaseline(p,session,record),kind,options})};
  }
  function familyApprovalScope(id,record){
    const {p,session}=approvalContext(id),plan=record.familyApplyPlan;
    if(!plan||!record.familyApplyPreflight?.ok)throw Error('family-preflight-required');
    const current=familyApply().simulate(plan,record.state.workspace,p,session,core());
    if(!current.ok)throw Error(current.errors?.join(', ')||'family-preflight-stale');
    return {kind:'family',target:p.projectName||id,changes:familyApply().planRows(plan),
      impact:'選択した候補のMIDI・構成・採用履歴をまとめて変更します。Undoで戻せます。',
      signature:JSON.stringify({project:p,midi:session.midiData,workspace:record.state.workspace,plan})};
  }
  const approvalScopes={sectionEdit:sectionEditScope,wavReview:wavReviewScope,edit:editApprovalScope,audio:editApprovalScope,editBatch:editApprovalScope,undo:undoApprovalScope,song:songApprovalScope,section:sectionApprovalScope,
    harmony:(id,record)=>harmonyApprovalScope(id,record,'harmony'),
    harmonyLock:(id,record,index)=>harmonyApprovalScope(id,record,'harmonyLock',index),
    wholeSong:(id,record,options)=>wholeSongApprovalScope(id,record,'wholeSong',options),
    wholeSongSave:(id,record)=>wholeSongApprovalScope(id,record,'wholeSongSave'),
    wholeSongClear:(id,record)=>wholeSongApprovalScope(id,record,'wholeSongClear'),
    arrangement:arrangementApprovalScope,family:familyApprovalScope,candidate:candidateApprovalScope,arrangementWav:arrangementWavApprovalScope,arrangementWavHistory:arrangementWavHistoryApprovalScope,candidateDecision:candidateDecisionScope};
  function requestApproval(id,kind,index){
    const record=stateFor(project(id));
    try{
      const {session}=approvalContext(id);
      record.approval={...approvalScopes[kind](id,record,index),session};
      record.message='対象・変更内容・影響を確認してください。';
    }catch(error){record.approval=null;record.message=error.message}
    refresh(id);
  }
  function requestEditApproval(id){requestApproval(id,states.get(id)?.sectionPlan?'sectionEdit':'edit')}
  function requestUndoApproval(id){requestApproval(id,'undo')}
  function requestSongApproval(id){
    requestApproval(id,'song');
    const approval=root.document?.querySelector('.music-ai-approval');
    approval?.scrollIntoView?.({block:'end',inline:'nearest'});
    approval?.querySelector?.('button')?.focus?.({preventScroll:true});
  }
  function requestArrangementApproval(id){requestApproval(id,'arrangement')}
  function invalidateApprovals(){
    productionPlans.clear();
    for(const record of states.values()){
      record.editPreviewToken=null;
      record.audioPlan=null;
      record.audioContext?.abort();
      record.audioContext=null;
      record.editBatch=null;
      record.candidatePreview=null;
      record.familyApplyPreflight=null;
      if(!record.approval)continue;
      record.approval=null;
      record.message='保存先が変わりました。実行前に再承認してください。';
    }
  }
  function cancelApproval(id){
    const record=stateFor(project(id));
    record.approval=null;
    record.message='実行を取り消しました。提案は再確認できます。';
    refresh(id);
  }
  function rejectApproval(id){
    const record=stateFor(project(id)),kind=record.approval?.kind;
    if(!kind)return;
    record.approval=null;
    if(kind==='edit')return rejectEdit(id);
    if(kind==='audio')record.audioPlan=null;
    if(kind==='editBatch')record.editBatch=null;
    if(kind==='arrangement')record.japanesePlan=null;
    if(kind==='song')record.state.newSongPreview=null;
    record.message='提案を拒否しました。';
    refresh(id);
  }
  function confirmApprovedChange(id){
    const record=stateFor(project(id)),approved=record.approval;
    if(!approved)return;
    record.approval=null;
    try{
      const {session}=approvalContext(id),current=approvalScopes[approved.kind](id,record,approved.index);
      if(session!==approved.session||current.kind!==approved.kind||current.signature!==approved.signature)throw Error('操作内容が変わりました。再承認してください。');
      if(approved.kind==='sectionEdit')return applySectionEdit(id,record,current);
      if(approved.kind==='wavReview')return applyWavReview(record,session,current);
      if(approved.kind==='undo')return app().editorUndo();
      if(approved.kind==='editBatch')return applyEditBatch(id,record,session);
      if(approved.kind==='candidateDecision')return decideCandidate(id,approved.index.candidateId,approved.index.decision,executionKey);
      if(approved.kind==='arrangementWavHistory')return stepArrangementWav(id,record,approved.index);
      if(approved.kind==='arrangementWav')return saveArrangementWav(id,record,approved.index);
      if(approved.kind==='candidate')return applyCandidatePreview(id,approved.index,executionKey);
      if(approved.kind==='family')return confirmFamilyApply(id,executionKey);
      if(approved.kind==='harmony'||approved.kind==='harmonyLock')return applyHarmonyChange(id,record,session,approved);
      if(approved.kind==='wholeSong')return generateWholeSong(id,approved.index.resume,approved.index.autoSave,executionKey);
      if(approved.kind==='wholeSongSave')return saveWholeSongCheckpoint(id,executionKey);
      if(approved.kind==='wholeSongClear')return clearWholeSongCheckpoint(id,executionKey);
      if(approved.kind==='section')return saveSectionArrangement(id,executionKey);
      if(approved.kind==='song')return confirmSong(id,executionKey);
      if(approved.kind==='arrangement')return applyJapaneseArrangement(id,executionKey);
      return applyEdit(id,executionKey);
    }catch(error){record.message=`実行拒否: ${error.message}`;refresh(id)}
  }
  function status(request){if(!request)return'Previewまでは原本を変更しません。';const c=request.proposal?.result?.changes;return`${request.status} / ${request.provenance.adapter||'local'}${c?` / 更新 ${c.updates.length}・追加 ${c.adds.length}・削除 ${c.deleteNoteIds.length}`:''}`}
  const songMoods=['優しい','切ない','明るい'];
  function songMoodControls(project,record,plan){
    if(!record.songPlannerModel||!songMoods.includes(plan.mood))return '';
    if(record.songMoodExplicit)return `<span>指定した曲調 ${esc(plan.mood)}</span>`;
    return `<label>提案の曲調を確認<select aria-label="提案の曲調" onchange="MusicStudioAIAssistantPanel.chooseSongMood('${esc(project.projectId)}',this.value)" ${record.songGenerating||record.creatingSong?'disabled':''}>${songMoods.map(mood=>`<option ${mood===plan.mood?'selected':''}>${mood}</option>`).join('')}</select></label>`;
  }
  function chooseSongMood(id,mood){
    const record=states.get(id),plan=record?.state.newSongPreview;
    if(!plan||!record.songPlannerModel||record.songMoodExplicit||record.songGenerating||record.creatingSong||!songMoods.includes(mood)||app().state.midiEditor?.projectId!==id)return;
    if(JSON.stringify(currentSongDraft())!==record.songPreviewInput){
      record.message='作曲入力が変更されました。もう一度提案を作成してください。';
      refresh(id);
      return;
    }
    if(mood===plan.mood)return;
    record.state.newSongPreview=ai().newSongPlan({...plan,...plan.signature,mood});
    record.approval=null;
    record.songGenerated=null;
    record.songCandidates=null;
    app().editorStopCandidateAudition();
    record.message=`曲調を「${mood}」に変更しました。反映するには候補を生成してください。`;
    refresh(id);
  }
  function song(project,record){const draft=record.state.newSongDraft,plan=record.state.newSongPreview;return`<div class="music-ai-form-grid"><label>曲名<input id="aiSongTitle" value="${esc(draft.title||'新しい曲')}"></label><label>BPM<input id="aiSongBpm" oninput="this.dataset.userSpecified='true'" type="number" min="20" max="400" value="${esc(draft.bpm)}"></label><label>拍子<input id="aiSongMeter" value="${draft.numerator}/${draft.denominator}"></label><label>Key（調）<input id="aiSongKey" oninput="this.dataset.userSpecified='true'" value="${esc(draft.key||'C')}"></label><label>小節数<input id="aiSongBars" oninput="this.dataset.userSpecified='true'" type="number" min="1" max="10000" value="${esc(draft.bars)}"></label><label>時間指定（任意）<input id="aiSongDuration" type="number" min="0.01" step="any" placeholder="自動換算"></label><label>単位<select id="aiSongDurationUnit"><option value="sec">秒</option><option value="min">分</option></select></label><label class="music-ai-wide">曲構成（順番と長さ）<input id="aiSongForm" maxlength="1000" placeholder="イントロ4小節、Aメロ8小節、Bメロ8小節、サビ16小節"></label><label>雰囲気<input id="aiSongMood"  value="${esc(draft.mood)}"></label><label>ジャンル<input id="aiSongGenre" value="${esc(draft.genre)}"></label><label>編成<input id="aiSongTracks" oninput="this.dataset.userSpecified='true'" value="${esc(draft.tracks.join(', '))}"></label><label>作曲方式<select id="aiSongMethod"><option value="auto">自動（作曲指示ありは端末内で主題展開）</option><option value="blank">構成のみ（音符なし）</option><option value="theme">SkyTNT＋主題展開 1（4/4）</option><option value="phrase">SkyTNT 区間ごと</option></select></label><label>シード（再現用・任意）<input id="aiSongSeed" type="number" min="0" max="2147482000" placeholder="曲と指示から決定"></label><label>旋律の用途<select id="aiSongLeadMode">${[['auto','自動'],['vocal','歌唱曲'],['vocal-expressive','歌唱曲（24小節のサビと速いフレーズを活かす）'],['instrumental','インストゥルメンタル']].map(([id,label])=>`<option value="${id}"${(record.songLeadMode||'auto')===id?' selected':''}>${label}</option>`).join('')}</select></label><label>歌唱音域（MIDI 下限:上限）<input id="aiSongVoiceRange" value="${esc(record.songVoiceRange||'57:77')}" placeholder="57:77"></label><label class="music-ai-wide">参考メモ<textarea id="aiSongMemo" rows="2">${esc(draft.memo)}</textarea></label><label class="music-ai-wide">作曲指示<textarea id="aiSongBrief" rows="2" maxlength="1000" placeholder="例：切ないバラード。BPM 84。">${esc(record.songBrief||'')}</textarea></label><label class="music-ai-wide">参考歌詞<textarea id="aiSongLyrics" rows="3" maxlength="4000">${esc(record.songLyrics||'')}</textarea></label><small>指示か歌詞を入れると、作曲指示や入力欄で指定したBPM・調を保持します。未指定なら曲に合う値を提案します。</small></div><div class="music-ai-actions"><button class="music-primary" onclick="MusicStudioAIAssistantPanel.previewSong('${esc(project.projectId)}')">Preview（確認）</button>${(root.location?.hostname==='127.0.0.1'||root.__NOVA_GENERATION_HOST__===true)?`<button class="music-secondary" onclick="MusicStudioAIAssistantPanel.previewSongWithModel('${esc(project.projectId)}')" ${record.songPlanning?'disabled':''}>ローカル文章モデルで提案</button>${record.songPlanning?`<button class="music-secondary" type="button" onclick="MusicStudioAIAssistantPanel.cancelSongPlanning('${esc(project.projectId)}')">文章モデルの提案を取消</button>`:''}`:''}<button class="music-primary" onclick="MusicStudioAIAssistantPanel.requestSongApproval('${esc(project.projectId)}')" ${plan?'':'disabled'}>Confirmして新規作成</button></div><p class="music-ai-status" role="status">${esc(record.message)} ${record.songGenerating?'<progress aria-label="作曲中"></progress><span class="music-ai-song-elapsed" aria-live="off"></span>':''}</p>${plan?`<div class="music-ai-preview"><b>${esc(plan.title)}</b><span>${plan.bpm} BPM / ${plan.signature.numerator}/${plan.signature.denominator} / ${esc(plan.key||'Key未設定')} / ${plan.bars}小節 ・ 約${(plan.bars*240*plan.signature.numerator/plan.signature.denominator/plan.bpm).toFixed(2)}秒</span>${record.songPreviewInput&&JSON.parse(record.songPreviewInput).duration?'<small>時間指定を最も近い小節境界に丸めました。実際の長さを確認してください。</small>':''} ${songMoodControls(project,record,plan)}<span>Tracks: ${plan.tracks.map(track=>esc(track.name)).join(', ')}</span>${plan.sections.length?`<span>構成 ${plan.sections.map(section=>`${esc(section.label)} ${section.startMeasure}〜${section.endMeasure}小節`).join(' / ')}</span>`:''}<span>現在のProjectは上書きしません。</span></div>`:'<p class="music-ai-status">Confirm前はProjectを作成しません。</p>'}${plan&&(root.location?.hostname==='127.0.0.1'||root.__NOVA_GENERATION_HOST__===true)?`<div class="music-ai-actions"><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.generateSong('${esc(project.projectId)}')" ${record.songGenerating?'disabled':''}>SkyTNTで全曲候補を生成</button>${record.songGenerating?`<button type="button" onclick="MusicStudioAIAssistantPanel.cancelGeneratedSong('${esc(project.projectId)}')">生成を取消</button>`:''}${record.songGenerated? `<label>候補<select onchange="MusicStudioAIAssistantPanel.chooseGeneratedSong('${esc(project.projectId)}',this.value)">${record.songCandidates.map(t=>`<option ${t===record.songGenerated?'selected':''}>${t.variant}</option>`).join('')}</select></label><label>試聴の編成<select id="aiSongAuditionTracks"><option value="all">伴奏付き</option><option value="lead"${record.songAuditionTracks==='lead'?' selected':''}>メロディー単体</option></select></label>${generatedSong(record).midiData.tracks.map((track,index)=>`<label>${esc(({melody:'メロディー',piano:'ピアノ',bass:'ベース',drums:'ドラム'})[track.roleAssignment]||track.name)} 音量<input type="range" id="aiSongTrackLevel${index}" min="0" max="100" value="${record.songTrackLevels?.[index]??100}"></label>`).join('')}<label>試聴範囲<select id="aiSongAuditionPhrase"><option value="all">全曲</option>${record.songGenerated.phrases.map((phrase,i)=>`<option value="${i}">${phrase.first}〜${phrase.last}小節</option>`).join('')}</select></label><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.listenGeneratedSong('${esc(project.projectId)}')">生成曲を試聴</button><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.stopGeneratedSong('${esc(project.projectId)}')">試聴停止</button><span>${record.songGenerated.provenance?esc(record.songGenerated.provenance.profile+' ・ seed '+record.songGenerated.provenance.seed+' ・ '+record.songGenerated.revision.slice(0,8))+' / ':''}${esc(record.songGenerated.chords)} / ${record.songGenerated.bars}小節</span>`:''}</div>`:''}${record.approval?.kind==='song'?approvalHtml(project,record):''}`}
  function candidateValues(kind){const service=composition();if(!service)throw Error('ai-composition-unavailable');return service.candidateValues(kind,service.defaultContext())}
  function candidateValuesForProject(kind,project,session,generation){const service=composition();if(!service)throw Error('ai-composition-unavailable');return service.candidateValues(kind,{...service.createContext(project,session,core()),...(generation?{generation}:{} )})}
  function activeCandidateSet(record){return record.state.workspace.candidateSets.find(item=>item.setId===record.state.activeCandidateSetId)||record.state.workspace.candidateSets.at(-1)||null}
  function captureGeneration(id,strict=false){const record=stateFor(project(id));try{const seed=value('#aiGenerationSeed').trim(),register=value('#aiGenerationRegister')||'mid';record.generation=seed===''?null:composition().generationOptions({seed:Number(seed),register});return record.generation}catch(error){record.message=`生成設定拒否: ${error.message}`;if(strict)throw error;return null}}
  function generationControls(project,record,set){const g=record.generation===undefined?set?.candidates?.[0]?.value?.generation:record.generation;return`${wavTempoControls(project,record)}${arrangementWavHistoryControls(project)}<details class="music-ai-generation-controls"><summary>Local recipe（端末内の生成設定）</summary><p>規則によるMelody / Continuation候補です。実モデル作曲は別の「AI model」から実行します。Seedが空欄の場合は従来の候補を使います。</p><div class="music-ai-range"><label>Seed（再現番号）<input id="aiGenerationSeed" type="number" min="0" max="999999" step="1" value="${esc(g?.seed??'')}" onchange="${esc(`MusicStudioAIAssistantPanel.captureGeneration(${JSON.stringify(project.projectId)})`)}"></label><label>Register（音域）<select id="aiGenerationRegister" onchange="${esc(`MusicStudioAIAssistantPanel.captureGeneration(${JSON.stringify(project.projectId)})`)}">${[['mid','Mid（中央）'],['mid-high','High（高め）'],['low-mid','Low（低め）']].map(([id,title])=>`<option value="${id}" ${id===(g?.register||'mid')?'selected':''}>${title}</option>`).join('')}</select></label></div></details>`}
  const ensemblePartLabels={piano:'Piano（ピアノ）',bass:'Bass（ベース）',strings:'Strings（ストリングス）',drums:'Drums（ドラム）'};
  function ensemblePartOptions(candidate,selection){
    const available=candidate.value.ensemble.section?.roles||Object.keys(ensemblePartLabels);
    const subsets=available.reduce((groups,role)=>[...groups,...groups.map(group=>[...group,role])],[[]]);
    return subsets.filter(group=>group.length&&group.length<available.length).sort((a,b)=>a.length-b.length).map(group=>{
      const key=group.join('+'),selected=selection?.roles?.join('+')===key;
      return `<option value="${key}"${selected?' selected':''}>${group.map(role=>ensemblePartLabels[role]).join(' + ')}</option>`;
    }).join('');
  }
  function candidateSelection(candidateId){
    const rawFrom=value(`#aiFrom${candidateId}`).trim(),rawTo=value(`#aiTo${candidateId}`).trim();
    const role=value(`#aiParts${candidateId}`),roles=role&&role!=='all'?role.split('+'):null;
    if(!rawFrom&&!rawTo){
      if(!roles)return null;
      const record=states.get(app()?.state?.midiEditor?.projectId);
      const candidate=record&&activeCandidateSet(record)?.candidates.find(c=>c.candidateId===candidateId);
      if(!candidate?.value?.ensemble)return null;
      const {startMeasure,endMeasure}=candidate.value.range;
      return {startMeasure,endMeasure,roles};
    }
    const from=Number(rawFrom),to=Number(rawTo);
    if(!Number.isInteger(from)||!Number.isInteger(to)||from<1||to<from)throw Error('invalid-candidate-selection');
    return {startMeasure:from,endMeasure:to,...(roles?{roles}:{})};
  }
  function candidatePreviewText(bundle){if(!bundle)return'';if(bundle.value?.ensemble)return 'Ensemble Preview（原本変更なし） / '+(bundle.companion?.ensembleDiff||[]).map(d=>`${d.role} → ${d.replacedTrackId||d.trackId}: +${d.notes} / -${d.removed||0}`).join(' / ')+' / Note metrics（音符分布・聴感評価ではありません）: '+(bundle.companion?.performance||[]).map(m=>`${m.role}: ${m.notes} notes / MIDI ${m.pitchMin}–${m.pitchMax}${m.maxVoiceLeap===null?'':` / onset voice leap ≤${m.maxVoiceLeap} semitones`}`).join(' / ');if(bundle.type==='metadata-preview')return'Metadata Preview / 原本変更なし'+(bundle.companion?.timeline?.segments||[]).map(part=>` / Section ${part.label}: M${part.startMeasure}-${part.endMeasure} / tick ${part.startTick}-${part.endTick}`).join('')+composition().lyricsTimelineRows(bundle.companion?.timeline).map(line=>` / ${line}`).join('');const changes=bundle.result?.changes||{updates:[],adds:[],deleteNoteIds:[]};return`MIDI Preview → ${bundle.targetTrackId} / 更新 ${changes.updates.length}・追加 ${changes.adds.length}・削除 ${changes.deleteNoteIds.length} / 原本変更なし${bundle.companion?.instrumentFit?` / Sample fit（音源の音域・強さ）: ${bundle.companion.instrumentFit.changed?'調整あり':'範囲内'}`:''}`}
  function candidateEditHtml(project,candidate){
    let edits;try{edits=materializer().previewEdits(candidate.value.previewEdits)}catch(error){return`<p role="alert">${esc(error.message)}</p>`}
    const call=esc(`MusicStudioAIAssistantPanel.editCandidate(${JSON.stringify(project.projectId)},${JSON.stringify(candidate.candidateId)})`),reset=esc(`MusicStudioAIAssistantPanel.editCandidate(${JSON.stringify(project.projectId)},${JSON.stringify(candidate.candidateId)},true)`);
    return`<details data-candidate-edit="${esc(candidate.candidateId)}"><summary>Edit（候補を調整）</summary><div class="music-ai-range"><label>Transpose（半音）<input id="aiTranspose${candidate.candidateId}" type="number" min="-24" max="24" value="${edits.transpose}"></label><label>Velocity（強さ差）<input id="aiVelocity${candidate.candidateId}" type="number" min="-64" max="64" value="${edits.velocity}"></label><label>Length（音の長さ％）<input id="aiLength${candidate.candidateId}" type="number" min="25" max="200" value="${edits.lengthPercent}"></label></div><div class="music-ai-actions"><button class="music-secondary" onclick="${call}">調整をPreview</button><button class="music-secondary" onclick="${reset}">調整をリセット</button></div><small>原本への反映はApply。調整は保存対象です。</small></details>`;
  }
  function editCandidate(id,candidateId,reset=false){
    app()?.editorStopCandidateAudition?.();const p=project(id),record=stateFor(p),set=activeCandidateSet(record),candidate=set?.candidates.find(c=>c.candidateId===candidateId);
    try{
      if(!candidate||!['melody','chord','continuation'].includes(set.kind))throw Error('midi-candidate-required');
      const read=selector=>{const raw=value(selector).trim();if(!raw)throw Error('candidate-edit-required');return Number(raw)},edits=reset?null:materializer().previewEdits({transpose:read(`#aiTranspose${candidateId}`),velocity:read(`#aiVelocity${candidateId}`),lengthPercent:read(`#aiLength${candidateId}`)});
      const next=clone(candidate);if(reset)delete next.value.previewEdits;else next.value.previewEdits=edits;
      const session=app().state.midiEditor,selection=candidateSelection(candidateId),bundle=materializer().createPreview(session,core(),next,{project:p,measureRange:selection});
      // Reuse adoption preflight to reject stale/locked targets before persisting edits.
      materializer().auditionPlan(session,core(),bundle,selection);
      touch(id);candidate.value=next.value;rememberCandidatePreview(record,session,set,candidate,bundle,selection);record.familyPreview=null;record.familyApplyPlan=null;record.familyApplyPreflight=null;record.message=reset?'候補の調整をリセットしました。':'調整をPreviewしました。Listenで試聴し、Applyで採用できます。';
    }catch(error){record.message=`候補調整拒否: ${error.message}`}refresh(id,{preserveCandidateDrafts:false});
  }
  function candidatePreviewHtml(bundle){const rows=[...(bundle?.companion?.ensembleDiff||[]).map(d=>`${d.role} → ${d.replacedTrackId||d.trackId}: ${d.replacedTrackId?'置換 / ':''}+${d.notes}音 / ${d.method}`),...composition().lyricsTimelineRows(bundle?.companion?.timeline),...composition().arrangementTimelineRows(bundle?.companion?.timeline),...materializer().continuationSourceRows(bundle?.companion?.sourcePreview)];return rows.length?`<section class="music-ai-status"><p>${bundle.type==='midi-preview'?esc(candidatePreviewText(bundle)):'Metadata Preview / 原本変更なし'}</p><ul>${rows.map(row=>`<li>${esc(row)}</li>`).join('')}</ul></section>`:`<p class="music-ai-status">${esc(candidatePreviewText(bundle))}</p>`}
  function familyPreviewHtml(project,record){
    const preview=record.familyPreview;if(!preview)return'';
    const rows=familyPreview().familyRows(preview).map(row=>`<li>${esc(row)}</li>`).join('');
    const state=preview.familyMismatch?'Family ID mismatch':preview.complete?'Complete family':'Incomplete family';
    const selected=record.familyKinds||familyApply().DEFAULT_KINDS;
    const choices=FAMILY_COMPONENTS.map(([kind,label])=>`<label><input type="checkbox" name="musicAIFamilyComponent" value="${kind}" ${selected.includes(kind)?'checked':''} onchange="MusicStudioAIAssistantPanel.selectFamilyComponents('${esc(project.projectId)}')"> ${label}</label>`).join('');
    return`<div class="music-ai-preview"><b>Family ${esc(preview.variant)} Preview / ${esc(state)}</b><span>原本変更なし</span><ul>${rows}</ul><fieldset class="music-ai-note-choice"><legend>Applyするcomponent（依存不足はBLOCKED）</legend>${choices}<label><input type="checkbox" id="aiFamilyMetadataOnly" ${record.familyMetadataOnly?'checked':''} onchange="MusicStudioAIAssistantPanel.selectFamilyComponents('${esc(project.projectId)}')"> Metadata only（採用記録のみ／MIDIを変更しない）</label><label><input type="checkbox" id="aiFamilyProjectSections" ${record.familyProjectSections?'checked':''} onchange="MusicStudioAIAssistantPanel.selectFamilyComponents('${esc(project.projectId)}')"> Apply Section to Project（曲構成へ追加）</label></fieldset><div class="music-ai-range"><label>開始小節<input id="aiFamilyFrom" type="number" min="1" value="${esc(record.familyRangeInput?.from??'')}" onchange="MusicStudioAIAssistantPanel.selectFamilyComponents('${esc(project.projectId)}')"></label><label>終了小節<input id="aiFamilyTo" type="number" min="1" value="${esc(record.familyRangeInput?.to??'')}" onchange="MusicStudioAIAssistantPanel.selectFamilyComponents('${esc(project.projectId)}')"></label></div><small>Chord / Bassは既存のBass生成を利用。通常のSection・Arrangement・Lyricsは採用metadataのみ。曲構成への追加は上の明示選択が必要です。既存構成と重なる範囲は拒否します。空の小節欄は候補の全範囲。</small><div class="music-ai-actions"><button class="music-primary" onclick="MusicStudioAIAssistantPanel.createFamilyApplyPlan('${esc(project.projectId)}')">Apply Planを作成</button></div></div>`
  }
  function familyApplyHtml(project,record){
    const plan=record.familyApplyPlan;if(!plan)return'';
    const rows=familyApply().planRows(plan).map(row=>`<li>${esc(row)}</li>`).join(''),pre=record.familyApplyPreflight;
    const preflight=pre?(pre.ok?'Preflight PASS':`Preflight BLOCKED: ${pre.errors.join(', ')}`):'Preflight未実行';
    return`<div class="music-ai-preview"><b>Family Apply Plan</b><span>${esc(preflight)}</span><ul>${rows}</ul><div class="music-ai-actions"><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.preflightFamilyApply('${esc(project.projectId)}')">Preflight</button>${pre?.ok?`<button class="music-primary" onclick="MusicStudioAIAssistantPanel.requestFamilyApproval('${esc(project.projectId)}')">承認内容を確認</button>`:''}<button class="music-secondary" onclick="MusicStudioAIAssistantPanel.cancelFamilyApply('${esc(project.projectId)}')">Cancel Plan</button></div>${record.approval?.kind==='family'?approvalHtml(project,record):''}<small>Confirm前はMIDI・candidate adoptionを変更しません。</small></div>`
  }
  function instrumentAnalysisHtml(project,session){
    if(!session?.midiData)return'';
    const rows=composition().analyzeInstrumentRoles(session,core());
    return`${arrangementWavHistoryControls(project)}<details class="music-ai-generation-controls"><summary>Instrument analysis（楽器・役割分析）</summary><small>選択小節内の規則推定です。AI推論・確率ではありません。役割は自動変更しません。EditorのRole設定で修正できます。</small>${rows.map(r=>`<p>${esc(r.name)}: ${esc(r.role)} / Uncertainty（不確実性）${r.uncertainty==='high'?'高':'中'} / Ch ${esc(r.channel)}・GM ${esc(r.program)} / ${r.noteCount}音・${r.minPitch??'—'}〜${r.maxPitch??'—'} / ${r.notesPerQuarter.toFixed(2)}音/四分音符 / ${esc(r.reasons.join(' / '))}</p>`).join('')}</details>`;
  }
  function analyzeHarmony(id){
    const p=project(id),session=app()?.state?.midiEditor;if(!p||session?.projectId!==id)return;
    const record=stateFor(p);
    record.harmonyWavToken=null;
    try{record.harmonyAnalysis=composition().analyzeChords(session,core());for(const row of record.harmonyAnalysis.rows)row.estimatedSymbol=row.symbol;record.message='コード候補を確認・修正してください。未確定箇所は空欄です。';}catch(error){record.message=error.message;}
    refresh(id);
  }
  async function analyzeTempoWav(id,input,kind='tempo'){
    if(!['tempo','key'].includes(kind))return;
    const file=input?.files?.[0],p=project(id),session=app().state.midiEditor;
    if(input)input.value='';
    if(!file||!p||session?.projectId!==id)return;
    const record=stateFor(p),token={};
    const tokenField=kind+'WavToken',analysisField=kind+'WavAnalysis';
    if(kind==='tempo'){record.tempoWavSession=session;if(record.approval?.kind==='wavReview')record.approval=null;}
    record[tokenField]=token;
    record[analysisField]=null;
    const current=()=>states.get(id)===record&&record[tokenField]===token&&app().state.midiEditor===session;
    const label=kind==='key'?'調と音階':'BPM';
    record.message=`WAVの${label}を解析しています。`;
    refresh(id);
    try{
      const result=await (kind==='key'?composition().analyzeWavKey(file):composition().analyzeWavTempo(file));
      if(!current())return;
      record[analysisField]=result;
      record.message=result.candidates.length?`音声から推定した候補です。原曲を聴いて${label}を確認してください。`:
        kind==='key'?'調を判定できる音高の情報が不足しています。':
        result.reason==='short'?'BPM推定には6秒以上の音声を指定してください。':'安定した拍を検出できませんでした。';
    }catch(error){if(current())record.message=error.message;}
    finally{if(current()){record[tokenField]=null;refresh(id);}}
  }
  async function analyzeHarmonyWav(id,input){
    const file=input?.files?.[0],p=project(id),session=app()?.state?.midiEditor;
    if(input)input.value='';
    if(!file||!p||session?.projectId!==id)return;
    const record=stateFor(p),token={};
    record.harmonyWavToken=token;
    const range=JSON.stringify(session.editRange),signature=JSON.stringify(session.midiData);
    const current=()=>states.get(id)===record&&record.harmonyWavToken===token&&app()?.state?.midiEditor===session;
    record.message='WAVのコードを解析しています。';
    refresh(id);
    try{
      const analysis=await composition().analyzeWavChords(file,session,core());
      if(!current())return;
      if(JSON.stringify(session.editRange)!==range||JSON.stringify(session.midiData)!==signature)throw Error('選択範囲またはMIDIが変わりました。WAV解析をやり直してください。');
      record.harmonyAnalysis=analysis;
      for(const row of analysis.rows)row.estimatedSymbol=row.symbol;
      record.message='WAV推定を確認・修正してください。無音・推定困難箇所は空欄です。';
    }catch(error){if(current())record.message=error.message;}
    finally{if(current()){record.harmonyWavToken=null;refresh(id);}}
  }
  function harmonyChange(session,record,kind,index){
    const after=clone(record.state.workspace),previous=after.harmonyReview,analysis=record.harmonyAnalysis;
    if(kind==='harmonyLock'){
      const row=previous?.rows[index];
      if(!Number.isInteger(index)||!row?.symbol)throw Error('確認済みコードを選択してください。');
      row.locked=!row.locked;
      previous.analysis.rows[index].locked=row.locked;
      return {after,changes:[`${row.measure}小節 / ${row.symbol}の固定を${row.locked?'設定':'解除'}`]};
    }
    if(!analysis||analysis.midiSignature!==JSON.stringify(session.midiData)||JSON.stringify(analysis.range)!==JSON.stringify(composition().analyzeChords(session,core()).range))
      throw Error('MIDI・範囲が変更されました。再分析してください。');
    const symbols=analysis.rows.map((row,i)=>{
      const symbol=value('#aiHarmony'+i).trim();
      if(!symbol&&analysis.method==='wav-pitch-class-v1'&&!row.estimatedSymbol)return null;
      if(!symbol||composition().ensembleChords(symbol).length!==1)throw Error('全小節のコードを確認・入力してください。');
      return symbol;
    });
    const chords=symbols.every(Boolean)?symbols.join(' '):'';
    if(chords.length>256)throw Error('コード入力は256文字までです。');
    const rows=analysis.rows.map((row,i)=>{
      const saved=previous?.rows.find(item=>item.startTick===row.startTick&&item.endTick===row.endTick);
      if(saved?.locked&&saved.symbol!==symbols[i])throw Error('固定コードは解除してから変更してください。');
      return {...clone(row),symbol:symbols[i],estimatedSymbol:row.estimatedSymbol??null,status:!symbols[i]?'unassigned':(row.estimatedSymbol??null)===symbols[i]?'confirmed':'corrected',locked:saved?.locked===true};
    });
    after.harmonyReview={version:1,chords,analysis:{...clone(analysis),rows:clone(rows)},rows};
    return {after,changes:rows.map(row=>`${row.measure}小節 → ${row.symbol}`)};
  }
  function useHarmony(id){return requestApproval(id,'harmony')}
  function toggleHarmonyLock(id,index){return requestApproval(id,'harmonyLock',index)}
  function applyHarmonyChange(id,record,session,approved){
    const workspace=record.state.workspace,{after}=harmonyChange(session,record,approved.kind,approved.index);
    const committed=core().applyAtomicMidiSnapshot(session,session.midiData,session.midiData,{workspace,before:workspace,after});
    if(!committed.applied)throw Error(committed.reason);
    record.harmonyAnalysis=clone(after.harmonyReview.analysis);
    record.modelChords=after.harmonyReview.chords;
    record.pending=true;
    record.message=approved.kind==='harmonyLock'?'コード固定を変更しました。Saveで保存できます。':'確認済みコードを保存対象へ追加しました。Saveで保存、Undo/Redoで確認を戻せます。元MIDIは変更していません。';
    refresh(id,{preserveSettingsDrafts:false});
  }
  function generateHarmonyFollow(id){
    const p=project(id),session=app()?.state?.midiEditor;
    if(!p||session?.projectId!==id)return;
    const record=stateFor(p),editor=core(),service=composition();
    try{
      const range=service.createContext(p,session,editor).range;
      const trackIds=[...root.document.querySelectorAll('[name="aiHarmonyFollowTrack"]:checked')].map(input=>input.value);
      if(!trackIds.length)throw Error('補正対象のMIDIトラックを選択してください。');
      const rows=record.state.workspace.harmonyReview?.rows||[];
      const chords=[];
      for(let measure=range.startMeasure;measure<=range.endMeasure;measure++){
        const span=editor.measureRangeToTicks({startMeasure:measure,endMeasure:measure},session.midiData);
        const row=rows.find(r=>r.measure===measure&&r.startTick===span.startTick&&r.endTick===span.endTick);
        if(!row?.symbol)throw Error('対象の全小節でコードを確認してください。');
        chords.push(row.symbol);
      }
      const harmonyFollow={version:1,midiSignature:JSON.stringify(session.midiData),trackIds,chords:chords.join(' '),reviewSignature:JSON.stringify(rows)};
      const values=['A','B'].map(variant=>({version:1,kind:'melody',variant,range,synthetic:true,localOnly:true,harmonyFollow,
        summary:`コード追従 ${variant} / ${chords.join(' → ')}`}));
      const unique=new Map();
      for(const value of values){
        const plan=service.harmonyFollowPlan(session,editor,value);
        const signature=JSON.stringify(plan.updates);
        if(!unique.has(signature))unique.set(signature,value);
      }
      touch(id);
      ui().createCandidates(record.state,'melody',{range},[...unique.values()],{adapter:'confirmed-chord-follow-v1',reason:'Pitch-only correction from confirmed chords'});
      record.candidatePreview=null;record.candidateSelections={};record.message='コード追従候補を作成しました。試聴して採用を承認できます。';
    }catch(error){record.message=error.message;}
    refresh(id);
  }
  function wavReviewRows(analysis){
    if(!analysis)return [];
    const top=analysis.candidates?.[0]?.bpm;
    const meters=(analysis.meters||[]).filter(m=>m.bpm===top).sort((a,b)=>b.score-a.score);
    const rows=[];
    if(meters[0]&&meters[0].score>(meters[1]?.score||0)+.12)
      rows.push({kind:'meter',seconds:0,meter:meters[0].meter});
    for(const item of analysis.meterChanges||[])rows.push({kind:'meter',seconds:item.seconds,meter:item.to});
    for(const item of analysis.sections||[])rows.push({kind:'section',seconds:item.seconds});
    return rows;
  }
  function wavReviewControls(p,record){
    const data=app().state.midiEditor?.midiData,map=root.MusicStudioMeterMap,clock=root.MusicStudioPlayback;
    if(!map||!clock?.tickAtSeconds||!data)return '';
    const rows=wavReviewRows(record.tempoWavAnalysis);
    if(!rows.length)return '';
    const id=esc(JSON.stringify(p.projectId));
    return '<p>曲の先頭を0秒として現在のテンポで近い小節を表示します。開始小節と内容を直してから確認してください。</p>'+
      rows.map((row,i)=>{
        const tick=Math.round(clock.tickAtSeconds(0,row.seconds,data.ppq,data.tempoMap,data.tempo));
        const pos=map.positionAtTick(data,tick),bar=pos.measure+Number(tick-pos.measureStartTick>=pos.measureEndTick-tick);
        const meter=row.kind==='meter';
        return `<fieldset data-wav-review="${i}"><legend>${meter?'拍子':'曲の区切り'} · ${row.seconds}秒</legend>
          <label>開始小節<input id="aiWavBar${i}" type="number" min="${meter?1:2}" max="${data.editor.measureCount}" value="${bar}"></label>
          <label>${meter?'拍子':'区切り後の名前'}<input id="aiWavText${i}" maxlength="48" value="${meter?esc(row.meter):''}" placeholder="${meter?'3/4':'例　サビ'}"></label>
          <button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.reviewWav(${id},${i})">変更を確認</button>
          ${record.approval?.kind==='wavReview'&&record.approval.index===i?approvalHtml(p,record):''}</fieldset>`;
      }).join('');
  }
  function wavReviewScope(id,record,index){
    const {p,session}=approvalContext(id),data=session.midiData,map=root.MusicStudioMeterMap;
    const row=wavReviewRows(record.tempoWavAnalysis)[index];
    if(!row||record.tempoWavSession!==session||app().state.midiInput?.recording||app().state.midiInput?.starting)
      throw Error('録音を停止して対象のWAVを再解析してください。');
    const bar=Number(value('#aiWavBar'+index)),text=value('#aiWavText'+index).trim(),last=data.editor.measureCount;
    if(!Number.isInteger(bar)||bar<1||bar>last)throw Error('曲の範囲内で開始小節を指定してください。');
    const before=core().projectSectionsSnapshot(session,p);
    const scope={kind:'wavReview',index,target:p.projectName+' / 第'+bar+'小節',
      signature:JSON.stringify([p.revision,data,before,record.state.workspace,index,row,bar,text])};
    if(row.kind==='meter'){
      const parts=/^([1-9]|1[0-6])\/(1|2|4|8|16|32)$/.exec(text);
      if(!parts)throw Error('拍子を 3/4 や 6/8 の形式で入力してください。');
      if(before.items.some(item=>!Number.isInteger(item.endMeasure)||item.endMeasure>=bar))
        throw Error('確定済みの区切りと重なるため、拍子は変更できません。');
      const args=[bar,Number(parts[1]),Number(parts[2])];
      const next=core().reviewedMeterData(session,...args);
      return {...scope,args,changes:[bar+'小節から '+text+' 拍子に変更'],
        impact:'小節線を更新します。音符の位置とテンポは保持します。変更後は全'+next.editor.measureCount+'小節です。'};
    }
    if(bar<2||!text||text.length>48)throw Error('2小節目以降の開始小節と区切り後の名前を指定してください。');
    const make=(label,first,end)=>({id:root.crypto.randomUUID(),label,...map.rangeToTicks(data,first,end)});
    const items=clone(before.items);
    if(!items.length)items.push(make('冒頭',1,last));
    const at=items.findIndex(s=>s.startMeasure<bar&&s.endMeasure>=bar);
    const old=items[at];
    if(!old||old.startTick!==map.tickAtMeasure(data,old.startMeasure)||old.endTick!==map.tickAtMeasure(data,old.endMeasure+1)||
       items.some((s,i)=>i!==at&&s.startMeasure<=old.endMeasure&&s.endMeasure>=old.startMeasure))
      throw Error('既存の境界や区間と重なっています。別の小節を選んでください。');
    items.splice(at,1,{...old,...map.rangeToTicks(data,old.startMeasure,bar-1)},make(text,bar,old.endMeasure));
    return {...scope,sections:{before,after:{present:true,items}},changes:[bar+'〜'+old.endMeasure+'小節を「'+text+'」に設定'],
      impact:'曲の区切りを追加します。音符・拍子・テンポは保持します。'};
  }
  function applyWavReview(record,session,scope){
    if(scope.args)core().applyReviewedMeter(session,...scope.args);
    else{
      const workspace=record.state.workspace;
      const result=core().applyAtomicMidiSnapshot(session,session.midiData,session.midiData,
        {workspace,before:workspace,after:workspace,projectSections:scope.sections});
      if(!result.applied)throw Error(result.reason);
    }
    record.pending=true;
    record.message='反映しました。保存前に確認できます。Undoで戻せます。';
    refresh(session.projectId,{preserveWavDrafts:false});
  }

  function wavTempoControls(project,record){
    const tempo=record.tempoWavAnalysis,key=record.keyWavAnalysis;
    return `<details ${record.tempoWavToken||tempo?'open':''}><summary>音声のBPM候補</summary><p>PCM WAVの冒頭120秒、55〜200 BPMを端末内で解析します。拍の強弱から拍子を、音量と音色の変化から区切りを推定します。</p><label>BPMを調べるWAV<input type="file" accept=".wav,audio/wav" onchange="MusicStudioAIAssistantPanel.analyzeTempoWav('${esc(project.projectId)}',this)"></label>${tempo?.candidates.length?`<ul>${tempo.candidates.map(item=>`<li>${item.bpm} BPM</li>`).join('')}</ul>`:''}${tempo?.meters?.length?`<p>拍子候補</p><ul>${tempo.meters.map(item=>`<li>${item.meter}（${item.bpm} BPM）</li>`).join('')}</ul>`:''}${tempo?.meterChanges?.length?`<p>拍子の変化候補</p><ul>${tempo.meterChanges.map(item=>`<li>約${item.seconds}秒で ${item.from} → ${item.to}（${item.bpm} BPM）</li>`).join('')}</ul>`:''}${tempo?.sections?.length?`<p>セクション境界候補</p><ul>${tempo.sections.map(item=>`<li>約${item.seconds}秒</li>`).join('')}</ul>`:''}${wavReviewControls(project,record)}</details><details ${record.keyWavToken||key?'open':''}><summary>音声の調・音階候補</summary><p>PCM WAVの冒頭120秒を端末内で解析します。長音階と自然短音階を比較します。</p><label>調を調べるWAV<input type="file" accept=".wav,audio/wav" onchange="MusicStudioAIAssistantPanel.analyzeTempoWav('${esc(project.projectId)}',this,'key')"></label>${key?.status==='ambiguous'?'<p>調性が曖昧です。候補を比較してください。</p>':''}${key?.candidates.length?`<ul>${key.candidates.map(item=>`<li>${esc(item.key)} ${item.scale==='major'?'長調':'短調'}</li>`).join('')}</ul>`:''}</details>`;
  }
  function harmonyControls(project,record){
    const a=record.harmonyAnalysis;
    const follow=record.state.workspace.harmonyReview?.rows?.length
      ? `<fieldset><legend>確定コードへの追従補正</legend>${app().state.midiEditor.midiData.tracks
          .filter(t=>!core().isDrumTrack(t)&&core().resolveTrackCapabilities(t).supportsPartialEdit)
          .map(t=>`<label><input type="checkbox" name="aiHarmonyFollowTrack" value="${esc(t.id)}">${esc(t.name||t.id)}</label>`).join('')}
          <button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.generateHarmonyFollow('${esc(project.projectId)}')">追従候補を生成</button></fieldset>`:'';
    return `<details><summary>Chord analysis（コード候補・規則推定）</summary><p>複数Trackの音高・発音時間を小節ごとに比較。メロディーの重みを下げます。確信度は規則の目安で、確率ではありません。WAVは約0.25秒の区間も表示します。確認・追従補正は小節単位です。確認後はSaveでProjectへ保存します。未確認の分析は画面内のみ保持します。</p><button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.analyzeHarmony('${esc(project.projectId)}')">Analyze MIDI（選択範囲を分析・最大64小節）</button><label>WAVのコード推定（曲の先頭とWAVの先頭を合わせる）<input type="file" id="aiHarmonyWav" accept=".wav,audio/wav" onchange="MusicStudioAIAssistantPanel.analyzeHarmonyWav('${esc(project.projectId)}',this)"></label>${a?`<div class="music-ai-form-grid">${a.rows.map((r,i)=>`<label>M${r.measure} / ${esc(r.confidence)} / ${r.status==='corrected'?'Corrected（修正済）':r.status==='confirmed'?'Confirmed（確認済）':'Estimated（推定）'} / ${esc(r.candidates.map(c=>c.symbol).join(' / '))}${r.segments?`<small>${esc(r.segments.map(x=>x.startSeconds.toFixed(2)+'秒 '+(x.symbol||'—')).join(' / '))}</small>`:''}<input id="aiHarmony${i}" maxlength="8" value="${esc(r.symbol||'')}" ${r.locked?'readonly':''} placeholder="例 Cadd9 / Am7 / G7/B" onchange="MusicStudioAIAssistantPanel._states.get('${esc(project.projectId)}').harmonyAnalysis.rows[${i}].symbol=this.value">${r.status&&r.symbol?`<button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.toggleHarmonyLock('${esc(project.projectId)}',${i})">${r.locked?'Unlock（固定解除）':'Lock（固定）'}</button>`:''}</label>`).join('')}</div><button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.useHarmony('${esc(project.projectId)}')">Confirm to Chords（確認して編曲入力へ）</button>`:''}${follow}</details>`;
  }
  function sectionArrangementChange(p,session,record){
    const range=composition().createContext(p,session,core()).range,roles=['piano','bass','strings','drums'];
    const section={name:value('#aiSectionName'),density:value('#aiSectionDensity'),
      roles:roles.filter(role=>root.document.querySelector('#aiSection'+role)?.checked),
      targets:Object.fromEntries(roles.map(role=>[role,value('#aiSectionTarget'+role)]))};
    composition().bindEnsemble({importedMidi:{notes:[{}]},summary:''},{},'',section);
    const after=clone(record.state.workspace),settings=after.sectionArrangements||[];
    const sameRange=item=>JSON.stringify(item.range)===JSON.stringify(range);
    if(settings.some(item=>item.range.startTick<range.endTick&&item.range.endTick>range.startTick&&!sameRange(item)))throw Error('重なる設定は既存範囲を選択して変更してください。');
    after.sectionArrangements=[...settings.filter(item=>!sameRange(item)),{range:clone(range),...section}];
    if(after.sectionArrangements.length>64)throw Error('Section設定は64件までです。');
    return {range,section,after};
  }
  function saveSectionArrangement(id,approved){
    if(approved!==executionKey)return requestApproval(id,'section');
    const {p,session}=approvalContext(id),record=stateFor(p),workspace=record.state.workspace;
    const {after}=sectionArrangementChange(p,session,record);
    const result=core().applyAtomicMidiSnapshot(session,session.midiData,session.midiData,{workspace,before:workspace,after});
    if(!result.applied)throw Error(result.reason);
    record.pending=true;
    record.message='選択小節のSection編成を設定しました。Saveで保存。Ensemble生成時に使用します。';
    refresh(id);
  }
  function sectionArrangementControls(p,record){
    const session=app()?.state?.midiEditor;if(!session)return'';
    const range=composition().createContext(p,session,core()).range,setting=record.state.workspace.sectionArrangements?.find(item=>JSON.stringify(item.range)===JSON.stringify(range));
    return `<details><summary>Section orchestration（選択小節の規則編曲）</summary><small>範囲はEditorの開始・終了小節で指定します。コード指定時の伴奏密度・強さと楽器構成、規則ドラムの密度を変更します。AI推論によるSection解釈ではありません。</small><p>M${range.startMeasure}–${range.endMeasure}</p><label>Section（構成）<select id="aiSectionName">${[['intro','Intro（イントロ）'],['verse','Verse（Aメロ）'],['prechorus','Prechorus（Bメロ）'],['chorus','Chorus（サビ）'],['bridge','Bridge（展開）'],['interlude','Interlude（間奏）'],['outro','Outro（アウトロ）']].map(([key,label])=>`<option value="${key}" ${key===(setting?.name||'verse')?'selected':''}>${label}</option>`).join('')}</select></label><label>Density（演奏密度）<select id="aiSectionDensity">${[['sparse','Sparse（控えめ）'],['normal','Normal（標準）'],['rich','Rich（豊か）']].map(([key,label])=>`<option value="${key}" ${key===(setting?.density||'normal')?'selected':''}>${label}</option>`).join('')}</select></label>${[['piano','Piano（ピアノ）'],['bass','Bass（ベース）'],['strings','Strings（ストリングス）'],['drums','Drums（ドラム）']].map(([role,label])=>`<label><input type="checkbox" id="aiSection${role}" ${(!setting||setting.roles.includes(role))?'checked':''}>${label}<select id="aiSectionTarget${role}"><option value="">New track（新規Track）</option>${session.midiData.tracks.filter(t=>core().resolveCoreTrackRole(t)!=='melody'&&((role==='drums')===core().isDrumTrack(t))).map(t=>`<option value="${esc(t.id)}" ${setting?.targets?.[role]===t.id?'selected':''}>Replace（差し替え）: ${esc(t.name||t.id)}</option>`).join('')}</select></label>`).join('')}<small>差し替え先を明示した場合だけ、採用小節の既存音符を置換します。ロック音符・境界をまたぐ音符・他Trackは保持。A/B/C生成中は変更しません。</small><button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.saveSectionArrangement('${esc(p.projectId)}')">Set Section（設定・Undo対応）</button><p>${(record.state.workspace.sectionArrangements||[]).map(item=>`${esc(item.name)} M${item.range.startMeasure}–${item.range.endMeasure} / ${esc(item.density)} / ${esc(item.roles.join(', '))}`).join(' / ')}</p></details>`;
  }
  function localModelPerformance(record){
    const performance=record.localModelPerformance;
    if(!performance)return '';
    const {modelBytes,elapsedSeconds,loadSeconds,memoryAfter}=performance;
    const peak=memoryAfter?.processPeakRssBytes;
    if(![modelBytes,elapsedSeconds,loadSeconds,peak].every(value=>Number.isFinite(value)&&value>=0))return '';
    const mib=bytes=>(bytes/1048576).toFixed(1);
    return `<p data-ai-model-performance>モデル容量 ${mib(modelBytes)} MiB / 生成時間 ${elapsedSeconds.toFixed(2)} 秒（読込 ${loadSeconds.toFixed(2)} 秒を含む） / ホスト起動後の最大RSS ${mib(peak)} MiB</p>`;
  }
  function localModelControls(project,record){
    if(!(root.location?.hostname==='127.0.0.1'||root.__NOVA_GENERATION_HOST__===true))return'';
    return `${localModelPerformance(record)}${harmonyControls(project,record)}${sectionArrangementControls(project,record)}<details class="music-ai-japanese-arrangement"><summary>Japanese instructions（日本語の定型指示）</summary><small>例：Aメロは静かに。サビを豪華に。元のメロディーは変更しない。対象は設定済Section。対応操作：静かに／豪華に／ベースだけ作り直す／ストリングスを追加する／もう少し切なく／ピアノ中心に（ピアノのみ生成）。音高・感情理解は規則変換です。未対応文は拒否します。</small><textarea id="aiJapaneseArrangement" rows="2" maxlength="500" placeholder="Aメロは静かに。サビを豪華に。">${esc(record.japanesePlan?.plan.instruction||'')}</textarea><button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.previewJapaneseArrangement('${esc(project.projectId)}')">Preview instructions（解釈を確認）</button>${record.japanesePlan?`<ul>${record.japanesePlan.plan.changes.map(row=>`<li>${esc(row)}</li>`).join('')}</ul><button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.requestArrangementApproval('${esc(project.projectId)}')">Set instructions（設定変更の承認へ）</button>${record.approval?.kind==='arrangement'?approvalHtml(project,record):''}`:''}</details><details><summary>Whole song（全曲一括編曲）</summary><p>全小節にSectionを設定してから実行。最大256小節、小節完了ごとに中断地点を自動保存。各小節の選択Track先頭64音を入力。休符小節は元曲入力なし。1小節ずつA/B/Cを順次生成し、伴奏とドラムを規則補完します。元メロディーは保持。途中のテンポ・キー変更は小節境界のみ対応。入力Track全曲の音楽的理解・自然な接続は未受入。</p><button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.generateWholeSong('${esc(project.projectId)}')" ${record.localModelBusy?'disabled':''}>Generate whole A/B/C（全曲候補を生成）</button><button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.stopWholeSong('${esc(project.projectId)}')" ${record.wholeSongToken?'':'disabled'}>Pause（中断・完了小節を保持）</button>${record.state.workspace.wholeSongCheckpoint?`<p>Checkpoint（中断地点）: 完了${esc(record.state.workspace.wholeSongCheckpoint.results?.length||0)} / ${esc(record.state.workspace.wholeSongCheckpoint.total)}小節。完成候補ではありません。小節完了ごとに自動保存。保存失敗時はSave checkpointで再保存。</p><button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.generateWholeSong('${esc(project.projectId)}',true)" ${record.localModelBusy?'disabled':''}>Resume（続きから再開）</button><button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.saveWholeSongCheckpoint('${esc(project.projectId)}')" ${record.localModelBusy?'disabled':''}>Save checkpoint（中断地点を保存）</button><button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.clearWholeSongCheckpoint('${esc(project.projectId)}')" ${record.localModelBusy?'disabled':''}>Discard checkpoint（中断地点を取消）</button>`:''}</details><details class="music-ai-generation-controls"><summary>AI model / Remake（実モデル作曲・既存曲修正）</summary><label>Operation（操作）<select id="aiRemakeMode"><option value="new">New phrase（独立した旋律を追加）</option><option value="replace" ${record.remakeMode==='replace'?'selected':''}>Replace（選択範囲の旋律・リズムを差し替え、前後1小節も試聴）</option><option value="revise" ${record.remakeMode==='revise'?'selected':''}>Revise（元のリズムを保持して音高修正）</option><option value="ensemble" ${record.remakeMode==='ensemble'?'selected':''}>Ensemble（複数楽器・元曲保持）</option><option value="layer" ${record.remakeMode==='layer'?'selected':''}>Layer（元の音符を保持して重ねる）</option></select></label><label>旋律セクション（Replace）<select id="aiMelodySection"><option value="">指定なし</option>${[['continuation','続き'],['verse2','2番'],['final-chorus','ラスサビ'],['intro','イントロ'],['interlude','間奏'],['outro','アウトロ']].map(([key,label])=>`<option value="${key}" ${record.sectionName===key?'selected':''}>${label}</option>`).join('')}</select></label><label>旋律の参照開始小節<input id="aiMelodyReferenceFrom" type="number" min="1" step="1" value="${esc(record.referenceFrom||'')}"></label><label>旋律の参照終了小節<input id="aiMelodyReferenceTo" type="number" min="1" step="1" value="${esc(record.referenceTo||'')}"></label><small>例えば2番は1番、ラスサビは既存のサビを参照します。続きは空欄で直前の旋律を使います。</small><label>差し替え開始（秒・任意）<input id="aiReplaceStartSeconds" type="number" min="0" step="any" value="${esc(record.replaceStartSeconds||'')}"></label><label>差し替え終了（秒・任意）<input id="aiReplaceEndSeconds" type="number" min="0" step="any" value="${esc(record.replaceEndSeconds||'')}"></label><small>Replaceでは両方の秒を指定できます。空欄の場合は選択小節を使います。</small><label>Layer destination（追加先）<select id="aiRemakeDestination"><option value="">Selected track（選択中のTrack）</option>${[['piano','Piano（新規ピアノ）'],['bass','Bass（新規ベース）'],['strings','Strings（新規ストリングス）']].map(([role,label])=>`<option value="new:${role}" ${record.remakeDestination===`new:${role}`?'selected':''}>${label}</option>`).join('')}${(app().state.midiEditor?.midiData.tracks||[]).filter(t=>core().resolveCoreTrackRole(t)!=='drums'&&!core().resolveTrackCapabilities?.(t)?.supportsDrumLabels).map(t=>`<option value="${esc(t.id)}" ${record.remakeDestination===t.id?'selected':''}>${esc(t.name||t.id)}</option>`).join('')}</select></label><label>Change（修正する音符の割合）<select id="aiRemakeAmount">${[25,50,100].map(n=>`<option value="${n}" ${n===(record.remakeAmount||50)?'selected':''}>${n}%</option>`).join('')}</select></label><small>Remakeは選択Track・選択小節の先頭64音をモデルの入力に使います。生成された続きの音高を元の音符へ順番に割り当てる処理、または先頭へ戻して重ねる処理です。追加先は既存のBass・Strings等のTrackを選択できます。新規Piano/Bass/StringsはApply時に作成。音色はGM指定の規則処理で、音源は既存の簡易音源を使用し、Piano/Stringsの本物の音色は追加しません。新規BassはE1〜G3に補正します。Ensembleはコード指定時に根音ベース・和音ピアノ・近接声部ストリングスを規則生成し、規則ドラムを追加。コード未指定時は同じモデル旋律から3楽器を規則で配置。対応コード: C / Cm / C7 / Cm7 / Cmaj7 / Cdim と臨時記号。1小節1個・選択先頭から反復。独立した4楽器のAI推論ではありません。256小節まで。変更割合は修正モードだけに適用します。</small><p>SkyTNT MIDIモデル / Apache-2.0。旋律A/B/Cを生成し、既存の試聴・部分採用・保存へ送ります。BPM・拍子・Keyは現在の曲を使います。Keyと音域は推論後の音符補正、曲調は推論のサンプリング設定です。</p><div class="music-ai-range"><label>Style（曲調・変化量）<select id="aiModelStyle" ${record.localModelBusy?'disabled':''}><option value="balanced" ${record.modelStyle==='balanced'?'selected':''}>Balanced（標準）</option><option value="gentle" ${record.modelStyle==='gentle'?'selected':''}>Gentle（控えめ）</option><option value="varied" ${record.modelStyle==='varied'?'selected':''}>Varied（変化多め）</option></select></label><label>Voice range（歌唱音域）<select id="aiModelRange" ${record.localModelBusy?'disabled':''}><option value="48:84" ${record.modelRange==='48:84'?'selected':''}>Wide（C3〜C6）</option><option value="57:77" ${record.modelRange==='57:77'?'selected':''}>Female guide（A3〜F5・目安）</option><option value="28:55" ${record.modelRange==='28:55'?'selected':''}>Bass（E1〜G3）</option><option value="60:72" ${record.modelRange==='60:72'?'selected':''}>Narrow（C4〜C5）</option></select></label></div><small>歌いやすさには個人差があります。対応語は下記のみ。曲調・ジャンルは変化量への規則変換、コードは生成後の音高補正です。自然さ・ジャンル再現は保証しません。コードは選択範囲の先頭から1小節に1個、繰り返します。発音開始位置で補正し、コード指定時はKeyの音階よりコード構成音を優先します。</small><div class="music-ai-range"><label>Mood（曲調）<input id="aiModelMood" maxlength="120" placeholder="優しい / 切ない / 明るい" value="${esc(record.modelMood||'')}" ${record.localModelBusy?'disabled':''}></label><label>Genre（ジャンル）<select id="aiModelGenre" ${record.localModelBusy?'disabled':''}><option value="">指定なし</option><option value="ballad" ${record.modelGenre==='ballad'?'selected':''}>Ballad（バラード）</option><option value="pop" ${record.modelGenre==='pop'?'selected':''}>Pop（ポップ）</option></select></label><label>Chords（コード・1小節1個）<input id="aiModelChords" maxlength="256" placeholder="C Am F G7" value="${esc(record.modelChords||'')}" ${record.localModelBusy?'disabled':''}></label></div><button class="music-secondary" type="button" onclick="MusicStudioAIAssistantPanel.generateLocalModel('${esc(project.projectId)}')" ${record.localModelBusy?'disabled':''}>${record.localModelBusy?'Generating（推論中）':'Generate model A/B/C（実モデルで生成）'}</button></details>`;
  }
  function previewJapaneseArrangement(id){const p=project(id),record=stateFor(p);record.approval=null;try{const plan=composition().japaneseArrangement(value('#aiJapaneseArrangement'),record.state.workspace);record.japanesePlan={plan,workspace:JSON.stringify(record.state.workspace),midi:JSON.stringify(app().state.midiEditor.midiData)};record.message='解釈を確認してからSet instructionsを押してください。まだ設定・MIDIは変更していません。';}catch(error){record.japanesePlan=null;record.message=error.message;}refresh(id);}
  function applyJapaneseArrangement(id,approved){if(approved!==executionKey)return;const p=project(id),record=stateFor(p),session=app().state.midiEditor;try{const saved=record.japanesePlan;if(!saved||saved.workspace!==JSON.stringify(record.state.workspace)||saved.midi!==JSON.stringify(session.midiData))throw Error('指示を再確認してください。');const workspace=record.state.workspace,before=clone(workspace),after=clone(workspace);after.sectionArrangements=clone(saved.plan.settings);const result=core().applyAtomicMidiSnapshot(session,session.midiData,session.midiData,{workspace,before,after});if(!result.applied)throw Error(result.reason);record.pending=true;record.japanesePlan=null;record.message='Section設定へ反映しました。元MIDIは保持。次は全曲候補を生成して試聴します。採用・保存後はMixと完成WAV書き出しへ進めます。';refresh(id,{preserveArrangementDraft:false});}catch(error){record.message=error.message;refresh(id);}}
  // Checkpoints contain completed model responses only, never adoptable partial candidates.
  function wholeSongBinding(p,session,workspace){
    return JSON.stringify({recipe:'sequential-bar-model-plus-rule-orchestration-v1',midi:session.midiData,music:{...p.musicalSettings,bpm:Number(session.midiData.tempo)},track:core().currentTrackId(session),sections:workspace.sectionArrangements,review:workspace.harmonyReview});
  }
  function wholeSongWorkspace(workspace){const copy=clone(workspace);delete copy.wholeSongCheckpoint;delete copy.baseRevision;delete copy.updatedAt;return JSON.stringify(copy);}
  function stopWholeSong(id){const record=states.get(id);if(record){const requestId=record.wholeSongToken?.requestId;record.wholeSongToken=null;record.wholeSongAbort?.abort();if(requestId)app().localGenerationRequest('cancel-compose',{requestId}).catch(()=>{});record.message='全曲生成を中断しました。完了済み小節を保持。Save checkpointで保存し、Resumeで続きから再開できます。サーバーへも停止を要求します。実行中の単一モデル処理は終了待ちになる場合があります。';refresh(id);}}
  async function saveWholeSongCheckpoint(id,approved){
    if(approved!==executionKey)return requestApproval(id,'wholeSongSave');
    const record=states.get(id),session=app()?.state?.midiEditor;if(!record?.state?.workspace.wholeSongCheckpoint)return;
    if(session?.projectId!==id){record.message='対象の曲をOpenしてから中断地点を保存してください。';refresh(id);return;}
    if(record.localModelBusy){record.message='先にPauseを押し、処理の終了後に保存してください。';refresh(id);return;}
    const result=await app().saveMidiEditor({silent:true});
    if(states.get(id)===record){record.message=result.ok&&!result.stale&&app().state.midiEditor===session?'Checkpoint saved（中断地点を保存しました）。再Open・完全バックアップから再開できます。':'Checkpoint save failed（保存失敗）。画面内の完了済み小節を保持しています。再保存してください。';refresh(id);}
  }
  function clearWholeSongCheckpoint(id,approved){if(approved!==executionKey)return requestApproval(id,'wholeSongClear');const record=states.get(id);if(!record||record.localModelBusy)return;delete record.state.workspace.wholeSongCheckpoint;touch(id);record.message='中断地点を取り消しました。元曲・完成候補は保持しています。';refresh(id);}
  async function generateWholeSong(id,resume=false,autoSave=true,approved){
    if(approved!==executionKey)return requestApproval(id,'wholeSong',{resume,autoSave});
    let p=project(id);const session=app()?.state?.midiEditor;if(!p||session?.projectId!==id)return;
    const record=stateFor(p);if(record.localModelBusy||!(root.location?.hostname==='127.0.0.1'||root.__NOVA_GENERATION_HOST__===true))return;
    const token={},signature=JSON.stringify(session.midiData),workspace=wholeSongWorkspace(record.state.workspace),track=core().currentTrackId(session);
    let music=JSON.stringify(p.musicalSettings);
    const current=()=>record.wholeSongToken===token&&project(id)===p&&states.get(id)===record&&app().state.midiEditor===session&&JSON.stringify(session.midiData)===signature&&wholeSongWorkspace(record.state.workspace)===workspace&&JSON.stringify(p.musicalSettings)===music&&core().currentTrackId(session)===track;
    let plan,checkpoint;
    try{
      plan=composition().wholeSongPlan(p,session,core(),record.state.workspace);
      const saved=record.state.workspace.wholeSongCheckpoint,binding=wholeSongBinding(p,session,record.state.workspace);
      if(saved&&!resume)throw Error('中断地点があります。ResumeまたはDiscard checkpointを選択してください。');
      if(resume){
        if(!saved||saved.version!==1||saved.binding!==binding||saved.total!==plan.chunks.length||!Array.isArray(saved.results)||(saved.results.length>0&&(typeof saved.revision!=='string'||!saved.revision))||saved.results.length>plan.chunks.length||new root.TextEncoder().encode(JSON.stringify(saved)).byteLength>16777216)throw Error('中断地点と元曲・コード・Section・モデル条件が一致しません。元の条件へ戻すか中断地点を取り消してください。');
        checkpoint=clone(saved);
      }else checkpoint={version:1,binding,total:plan.chunks.length,results:[],status:'paused',revision:null};
    }catch(error){record.message=error.message;refresh(id);return;}
    record.wholeSongToken=token;record.localModelBusy=true;
    record.wholeSongAbort=typeof root.AbortController==='function'?new root.AbortController():null;
    const parts=[[],[],[]];
    const decode=(result,n)=>{
      const chunk=plan.chunks[n];
      if(result.model!=='skytnt/midi-model-tv2o-medium'||typeof result.revision!=='string'||!result.revision||result.synthetic!==false||result.candidates?.length!==3||(checkpoint.revision&&checkpoint.revision!==result.revision)||(chunk.modelInputNotes&&(result.sourceConditioning?.method!=='source-prefix-then-rebase-continuation'||result.sourceConditioning.notes!==chunk.modelInputNotes)))throw Error('invalid-whole-song-model-result');
      return result.candidates.map((c,i)=>{
        if(c.variant!==String.fromCharCode(65+i)||typeof c.midiBase64!=='string'||c.midiBase64.length>1400000)throw Error('invalid-whole-song-variant');
        const bytes=Uint8Array.from(root.atob(c.midiBase64),x=>x.charCodeAt(0)),file={name:c.variant+'-whole.mid',size:bytes.length};
        let v=composition().midiCandidate(bytes,file,{key:chunk.key,range:chunk.range},i,session.midiData.ppq);
        v.modelGeneration={model:result.model,revision:result.revision,seed:c.seed,...(c.samplingTrace?{sampling:{requestedSeed:c.requestedSeed,attempts:c.samplingAttempts,trace:clone(c.samplingTrace),performance:clone(c.performance||{})}}:{}),constraints:clone(c.constraints||{}),inputNotes:chunk.modelInputNotes,inputRange:clone(chunk.range),...(result.performance?{performance:clone(result.performance)}:{})};
        return composition().bindEnsemble(v,chunk.source,chunk.chords,chunk.section);
      });
    };
    try{
      // Validate all restored responses before issuing another request or publishing anything.
      for(let n=0;n<checkpoint.results.length;n++){
        if(!current())return;
        decode(checkpoint.results[n],n).forEach((v,i)=>parts[i].push(v));
        if((n+1)%4===0){
          record.message=`Restoring（保存済み小節を確認中） ${n+1}/${checkpoint.results.length}。未生成小節の推論前に検証します。`;refresh(id);
          await new Promise(resolve=>root.setTimeout?root.setTimeout(resolve,0):resolve());
          if(!current())return;
        }
      }
      record.state.workspace.wholeSongCheckpoint=clone(checkpoint);record.pending=true;
      // Commit the source and job before the first new inference, including resumed jobs.
      // Otherwise a crash during that request loses unsaved source edits or retry progress.
      if(autoSave){
        const saved=await app().saveMidiEditor({silent:true});
        if(!saved.ok)throw Error('checkpoint-save-failed: 開始前の保存に失敗。推論は開始していません。再保存してください。');
        if(record.wholeSongToken!==token||states.get(id)!==record||app().state.midiEditor!==session)return;
        if(saved.stale){record.message='開始前の保存中に編集が変わったため中断しました。条件を確認して再開してください。';return;}
        p=saved.project||project(id);music=JSON.stringify(p.musicalSettings);
        if(!current()){record.message='開始前の保存後に条件が変わったため中断しました。保存済みCheckpointを保持しています。';return;}
      }
      for(let n=checkpoint.results.length;n<plan.chunks.length;n++){
        if(!current())return;const chunk=plan.chunks[n];token.requestId='whole_'+(root.crypto?.randomUUID?.()||Date.now().toString(36)+'_'+Math.random().toString(36).slice(2));record.message=`Whole song（全曲） 完了${n}/${plan.chunks.length}小節・残り${plan.chunks.length-n}小節 / 元曲保持`;refresh(id);
        const result=await app().localGenerationRequest('compose',{requestId:token.requestId,seed:72+n*3,events:64,max_ticks:Math.floor((chunk.range.endTick-chunk.range.startTick)*480/session.midiData.ppq),bpm:chunk.bpm,key:chunk.key,numerator:chunk.numerator,denominator:chunk.denominator,pitch_min:48,pitch_max:84,style:chunk.section.density==='sparse'?'gentle':chunk.section.density==='rich'?'varied':'balanced',description:chunk.section.mood||'',genre:'',chords:chunk.chords,...(chunk.modelInputNotes?{sourceNotes:composition().remakePrompt(chunk.source,session.midiData.ppq)}:{})},{signal:record.wholeSongAbort?.signal});
        if(!current())return;
        const decoded=decode(result,n),next={...checkpoint,revision:result.revision,results:[...checkpoint.results,clone(result)]};
        if(new root.TextEncoder().encode(JSON.stringify(next)).byteLength>16777216)throw Error('checkpoint-size-limit-16MiB');
        decoded.forEach((v,i)=>parts[i].push(v));checkpoint=next;
        record.state.workspace.wholeSongCheckpoint=clone(checkpoint);record.pending=true;
        if(autoSave){
          const saved=await app().saveMidiEditor({silent:true});
          if(!saved.ok)throw Error('checkpoint-save-failed: 完了小節を画面内に保持。再保存してください。');
          if(record.wholeSongToken!==token||states.get(id)!==record||app().state.midiEditor!==session)return;
          if(saved.stale){record.message='Checkpoint保存中に編集が変わったため中断しました。元の条件を確認して再開してください。';return;}
          p=saved.project||project(id);music=JSON.stringify(p.musicalSettings);
          if(!current()){record.message='保存後に条件が変わったため中断しました。保存済みCheckpointを保持しています。';return;}
        }
      }
      if(!current())return;
      const values=parts.map((list,i)=>composition().wholeSongCandidate(plan,list,i));
      for(const v of values){
        if(!current())return;
        record.message=`Finalizing（全曲候補を検証中） ${v.variant} / A・B・C。完了済み小節は保存されています。`;refresh(id);
        await new Promise(resolve=>root.setTimeout?root.setTimeout(resolve,0):resolve());
        if(!current())return;
        materializer().createPreview(session,core(),{candidateId:v.variant,value:v},{project:p});
      }
      if(!current())return;
      touch(id);ui().createCandidates(record.state,'melody',{range:clone(plan.range)},values,{adapter:'local-whole-song-model-v1',reason:'Sequential bar inference with explicit section rule orchestration; original melody preserved'});
      delete record.state.workspace.wholeSongCheckpoint;
      record.candidatePreview=null;record.candidateSelections={};record.message='全曲A/B/Cを作成しました。小節・楽器を指定し、Preview→Listen→Applyで採用してください。伴奏は規則補完、音楽品質は未受入です。';
      if(autoSave){const saved=await app().saveMidiEditor({silent:true});if(!saved.ok)record.message='全曲候補の保存に失敗しました。候補は画面内に保持。最後の完了Checkpointから復旧できます。Saveで再保存してください。';else{p=saved.project||project(id);if(saved.stale)record.message+=' 保存中に加わった変更はSaveで再保存してください。';}}
    }catch(error){if(current())record.message=`全曲生成中断: ${error.message} / 完了済み小節を保持。Save checkpoint→Resumeで再開できます。`;}
    finally{record.localModelBusy=false;record.wholeSongToken=null;record.wholeSongAbort=null;if(states.get(id)===record&&project(id)&&app().state.midiEditor===session)refresh(id);}
  }
  async function generateLocalModel(id){
    const p=project(id),session=app()?.state?.midiEditor;
    if(!p||!session||session.projectId!==id)return{ok:false,reason:'midi-session-required'};
    const record=stateFor(p);
    if(record.localModelBusy||!(root.location?.hostname==='127.0.0.1'||root.__NOVA_GENERATION_HOST__===true))return;
    const mode=value('#aiRemakeMode')||'new',amount=Number(value('#aiRemakeAmount')||50);
    record.remakeMode=mode;record.remakeAmount=amount;
    const destination=value('#aiRemakeDestination');record.remakeDestination=destination;
    const startSeconds=value('#aiReplaceStartSeconds'),endSeconds=value('#aiReplaceEndSeconds');
    record.replaceStartSeconds=startSeconds;record.replaceEndSeconds=endSeconds;
    let remake;try{if(mode!=='new'){if(!['revise','layer','ensemble','replace'].includes(mode)||![25,50,100].includes(amount))throw Error('invalid-remake-choice');const newTrack=mode==='layer'&&destination.startsWith('new:')?composition().remakeNewTrack(session,destination.slice(4)):null;remake={source:composition().remakeSource(session,core(),{operation:mode,range:mode==='replace'&&(startSeconds||endSeconds)?composition().secondsRange(session,core(),startSeconds,endSeconds):null}),mode,amount:mode==='replace'?100:amount,destinationTrackId:newTrack?.id||(mode==='layer'?(destination||core().currentTrackId(session)):core().currentTrackId(session)),newTrack};}}catch(error){record.message=error.message;refresh(id);return}
    const sectionName=value('#aiMelodySection'),referenceFrom=value('#aiMelodyReferenceFrom'),referenceTo=value('#aiMelodyReferenceTo');
    Object.assign(record,{sectionName,referenceFrom,referenceTo});
    try{
      if(mode==='replace')remake.melodySection=composition().melodySection(session,core(),remake.source.range,sectionName,referenceFrom,referenceTo);
    }catch(error){record.message=error.message;refresh(id);return;}
    const musicSignature=JSON.stringify(p.musicalSettings);
    const signature=JSON.stringify(session?.midiData),workspace=JSON.stringify(record.state.workspace),range=JSON.stringify(session?.editRange),track=core().currentTrackId(session);
    const current=()=>project(id)===p&&JSON.stringify(p.musicalSettings)===musicSignature&&states.get(id)===record&&app().state.midiEditor===session&&JSON.stringify(session.midiData)===signature&&JSON.stringify(record.state.workspace)===workspace&&JSON.stringify(session.editRange)===range&&core().currentTrackId(session)===track;
    const modelStyle=value('#aiModelStyle')||'balanced',modelRange=remake?.newTrack?.roleAssignment==='bass'?[28,55]:(value('#aiModelRange')||'48:84').split(':').map(Number);
    const seedText=value('#aiGenerationSeed').trim(),seed=seedText===''?72:Number(seedText);
    const description=value('#aiModelMood').trim(),genre=value('#aiModelGenre'),chords=value('#aiModelChords').trim();
    const scoped=['replace','ensemble'].includes(mode);
    let scopedChords=chords;
    if(scoped){
      try{
        if(chords.length>256)throw Error('コード入力は256文字までです。');
        const currentRange=remake.source.range;
        scopedChords=composition().scopedGenerationChords(session,core(),currentRange,chords,record.state.workspace.harmonyReview);
        if(mode==='ensemble'){
          remake.chords=scopedChords;
          remake.section=clone(record.state.workspace.sectionArrangements?.find(item=>JSON.stringify(item.range)===JSON.stringify(currentRange))||null);
        }
      }catch(error){record.message=error.message;refresh(id);return;}
    }
    record.modelMood=description;record.modelGenre=genre;record.modelChords=chords;
    record.modelStyle=modelStyle;record.modelRange=modelRange.join(':');
    record.localModelPerformance=null;record.localModelBusy=true;record.message='実モデル推論中です。';refresh(id);
    try{
      const context=composition().createContext(p,session,core(),remake?.source.range.unit==='ticks'?remake.source.range:undefined);
      const span=context.range.endTick-context.range.startTick;
      const usePrevious=mode==='replace'||(mode==='ensemble'&&!remake.source.notes.length);
      const sourceNotes=!remake?[]:usePrevious
        ?composition().replacementPrompt(remake.source,session,core(),remake.melodySection?.name,remake.melodySection?.reference)
        :composition().remakePrompt(remake.source,session.midiData.ppq);
      const timing=scoped
        ?root.MusicStudioMeterMap.positionAtTick(session.midiData,context.range.startTick)
        :session.midiData.timeSignature||p.musicalSettings?.timeSignature||{numerator:4,denominator:4};
      const tempo=scoped
        ?[...(session.midiData.tempoMap||[])].sort((a,b)=>a.tick-b.tick).filter(event=>event.tick<=context.range.startTick).at(-1)
        :null;
      if(scoped){
        remake.harmony=composition().replacementHarmony(p,session,core(),context.range,scopedChords);
        remake.pitchRange=modelRange;
      }
      const result=await app().localGenerationRequest('compose',{
        seed,events:64,max_ticks:Math.floor(span*480/(session.midiData.ppq||480)),
        bpm:Math.round(tempo?.bpm||session.midiData.tempo||p.musicalSettings?.bpm||72),
        key:scoped?null:p.musicalSettings?.key||null,numerator:timing.numerator,denominator:timing.denominator,
        pitch_min:modelRange[0],pitch_max:modelRange[1],style:modelStyle,description,genre,chords:scoped?'':chords,
        ...(sourceNotes.length?{sourceNotes}:{})
      });
      if(!current())return;
      if(result.model!=='skytnt/midi-model-tv2o-medium'||result.synthetic!==false||result.candidates?.length!==3)throw Error('invalid-model-result');
      if(sourceNotes.length&&(result.sourceConditioning?.method!=='source-prefix-then-rebase-continuation'||result.sourceConditioning.notes!==sourceNotes.length))throw Error('source-conditioned-result-required');
      record.localModelPerformance=result.performance;
      if(remake)result.remake=remake;
      const files=result.candidates.map(c=>{const bytes=Uint8Array.from(root.atob(c.midiBase64),x=>x.charCodeAt(0));return new root.File([bytes],`${c.variant}-SkyTNT.mid`,{type:'audio/midi'})});
      await importMidiCandidates(id,{files,value:''},result);
      if(current())record.message='実モデルA/B/Cを生成しました。Preview→Listen→Applyで採用できます。';
    }catch(error){if(current())record.message=`実モデル生成: ${error.message}`}
    finally{record.localModelBusy=false;if(project(id)===p&&states.get(id)===record&&app().state.midiEditor===session)refresh(id)}
  }
  function candidates(project,record,session){
    const set=activeCandidateSet(record),kinds=[['melody','Melody'],['chord','Chord'],['section','Section'],['arrangement','Arrangement'],['continuation','Continuation'],['lyrics-structure','Lyrics / Melody']];
    const familyTools=`<div class="music-ai-actions"><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.generateFamilyCandidates('${esc(project.projectId)}')">Family A/B/Cを生成</button><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.previewFamily('${esc(project.projectId)}','A')">Family A Preview</button><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.previewFamily('${esc(project.projectId)}','B')">Family B Preview</button><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.previewFamily('${esc(project.projectId)}','C')">Family C Preview</button></div>`;
    return`${arrangementWavHistoryControls(project)}<details class="music-ai-generation-controls"><summary>Remake target（既存曲の対象）</summary><p>EditorのTrackと小節範囲を選んでから生成。通常のMIDI Importで複数Track・Tempo・Meterを保持します。元ファイルは変更しません。</p><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.deleteRemake('${esc(project.projectId)}')">Delete preview（選択範囲の削除候補・規則操作）</button><button class="music-secondary" onclick="MusicStudio.editorPlayMelody()">Original（元の曲を再生）</button><button class="music-secondary" onclick="MusicStudio.editorStopMelody()">Stop（停止）</button><small>削除はAIの判断ではありません。Applyするまで音符を変更しません。Undo / RedoとEditor保存を使えます。</small></details>${instrumentAnalysisHtml(project,session)}${localModelControls(project,record)}<details class="music-ai-generation-controls"><summary>MIDI output（生成済み候補を読み込む）</summary><p>端末内の別ツール等で書き出した旋律MIDIを1〜3個選択。各1 MB・4096音まで。拍位置と休符を保ち、選択範囲の先頭に配置します。Projectのテンポ・拍子・音源を使います。CC・Pitch Bend・複数演奏Trackは通常のMIDI Importをご利用ください。</p><label>MIDI candidates（候補ファイル）<input type="file" accept=".mid,.midi,audio/midi" multiple onchange="MusicStudioAIAssistantPanel.importMidiCandidates('${esc(project.projectId)}',this)"></label><small>このファイル読み込みでは生成元・モデル・素材の利用条件を判定しません。端末内の実生成には専用ホストをご利用ください。</small></details>${generationControls(project,record,set)}<div class="music-ai-candidate-tools"><label>候補の種類<select id="aiCandidateKind">${kinds.map(([id,label])=>`<option value="${id}"${id===(set?.kind||'melody')?' selected':''}>${label}</option>`).join('')}</select></label><button class="music-primary" onclick="MusicStudioAIAssistantPanel.generateCandidates('${esc(project.projectId)}')">A/B/Cを生成</button></div>${record.message?`<p class="music-ai-status music-ai-candidate-status" role="status">${esc(record.candidatePreview?.kind==='lyrics-structure'&&record.message===candidatePreviewText(record.candidatePreview)?'Lyrics Preview / 小節anchor（音符割付は未実行）':record.message)}</p>`:''}${familyTools}${familyPreviewHtml(project,record)}${familyApplyHtml(project,record)}${set?`<div class="music-ai-candidates">${set.candidates.map(candidate=>{const selection=record.candidateSelections?.[candidate.candidateId],preview=record.candidatePreview?.candidateId===candidate.candidateId?record.candidatePreview:null,details=composition().detailLines(candidate.value).map(line=>`<li>${esc(line)}</li>`).join(''),midi=['melody','chord','continuation'].includes(set.kind);return`<article><b>${candidate.candidateId} / ${esc(set.kind)}</b><p>${esc(candidate.value.summary)}</p><ul>${details}</ul><small>${esc(candidate.provenance.adapter)} / ${esc(candidate.status)}</small><div class="music-ai-range"><label>開始小節<input id="aiFrom${candidate.candidateId}" ${set.kind==='arrangement'?`oninput="MusicStudioAIAssistantPanel.clearArrangementDestination('${esc(project.projectId)}')"`: ''} type="number" min="1" value="${esc(selection?.startMeasure??candidate.value.range?.startMeasure??'')}"></label><label>終了小節<input id="aiTo${candidate.candidateId}" ${set.kind==='arrangement'?`oninput="MusicStudioAIAssistantPanel.clearArrangementDestination('${esc(project.projectId)}')"`: ''} type="number" min="1" value="${esc(selection?.endMeasure??candidate.value.range?.endMeasure??'')}"></label></div><div class="music-ai-actions"><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.previewCandidate('${esc(project.projectId)}','${candidate.candidateId}')">${midi?'MIDI Preview':'Preview'}</button>${preview?.type==='midi-preview'?`<button class="music-secondary" onclick="${esc(`MusicStudioAIAssistantPanel.auditionCandidate(${JSON.stringify(project.projectId)},${JSON.stringify(candidate.candidateId)})`)}">Listen（候補を試聴）</button><button class="music-secondary" onclick="${esc(`MusicStudioAIAssistantPanel.auditionCandidate(${JSON.stringify(project.projectId)},${JSON.stringify(candidate.candidateId)},'original')`)}">Original（元MIDIを比較）</button><button class="music-secondary" onclick="MusicStudio.editorStopCandidateAudition()">Stop（試聴停止）</button><button class="music-primary" onclick="MusicStudioAIAssistantPanel.applyCandidatePreview('${esc(project.projectId)}','${candidate.candidateId}')">PreviewをApply</button>${arrangementWavControls(project,record,candidate)}<button class="music-secondary" onclick="MusicStudioAIAssistantPanel.cancelCandidatePreview('${esc(project.projectId)}')">Preview取消</button>`:!midi?`<button class="music-primary" onclick="MusicStudioAIAssistantPanel.decideCandidate('${esc(project.projectId)}','${candidate.candidateId}','adopt')">採用記録</button>`:''}<button class="music-secondary" onclick="MusicStudioAIAssistantPanel.decideCandidate('${esc(project.projectId)}','${candidate.candidateId}','reject')">Reject</button></div>${set.kind==='lyrics-structure'?`<button class="music-secondary" onclick="MusicStudioAIAssistantPanel.inspectLyricsMelody('${esc(project.projectId)}','${candidate.candidateId}')">Melody参照を確認</button><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.listLyricsMelody('${esc(project.projectId)}','${candidate.candidateId}')">Melody参照候補を表示</button>${lyricsMelodyChoicesHtml(record,candidate,session)}${lyricsMelodyHtml(record,candidate,session)}`:''}${set.kind==='arrangement'?`<button class="music-secondary" onclick="MusicStudioAIAssistantPanel.inspectArrangementReference('${esc(project.projectId)}','${candidate.candidateId}')">Section / Chord参照を確認</button><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.inspectArrangementTracks('${esc(project.projectId)}','${candidate.candidateId}')">Role / Track対応を確認</button>${arrangementReferenceHtml(record,candidate,session)}`:''}${candidate.value.ensemble?`<label>Parts（試聴・採用する楽器）<select id="aiParts${candidate.candidateId}"><option value="all">All（全楽器）</option>${ensemblePartOptions(candidate,selection)}</select></label><small>Sectionの差し替え先を設定した楽器のみ既存Trackを置換し、それ以外は新Trackへ追加します。小節欄が空でも選択楽器のみ試聴・採用します。採用後は別の部分も再生成が必要です。</small>`:midi?candidateEditHtml(project,candidate):''}${preview?candidatePreviewHtml(preview):''}</article>`}).join('')}</div>`:'<p class="music-ai-status">候補は原本と分離して保持します。PreviewまではMIDI原本を変更しません。</p>'}`
  }
  function projectSectionsHtml(project,session){
    const current=core()?.projectSectionsSnapshot?.(session,project),items=current?.items;
    if(!Array.isArray(items)||!items.length)return'';
    return`<details class="music-ai-project-sections"><summary>Project Sections（曲構成） / ${items.length}</summary><ul>${items.map(item=>`<li>${esc(item?.label||item?.id||'Section')} / M${esc(item?.startMeasure??'?')}-${esc(item?.endMeasure??'?')} / tick ${esc(item?.startTick??'?')}-${esc(item?.endTick??'?')}</li>`).join('')}</ul></details>`;
  }
  function render(project,session){if(!ui()||!ai())return'';const record=stateFor(project),tab=tabs.get(project.projectId)||'assistant';if(record.error)return`<section class="music-ai-panel is-error"><h2>AI Assistant</h2><p>AI制作データを安全に開けません：${esc(record.error)}</p><p>ProjectとMIDIは変更していません。</p></section>`;const body=tab==='song'?song(project,record):tab==='candidates'?candidates(project,record,session):assistant(project,session,record);
    return`<section class="music-ai-panel" data-project-id="${esc(project.projectId)}"><div class="music-ai-focus"><header><div><p class="music-kicker">LOCAL-ONLY / MIDI CANDIDATES</p><h2>AI Assistant</h2></div><span class="music-ai-safe">External request 0</span></header><nav><button class="${tab==='assistant'?'music-primary':'music-secondary'}" onclick="MusicStudioAIAssistantPanel.setTab('${esc(project.projectId)}','assistant')">Assistant</button><button class="${tab==='song'?'music-primary':'music-secondary'}" onclick="MusicStudioAIAssistantPanel.setTab('${esc(project.projectId)}','song')">New Song（新しい曲）</button><button class="${tab==='candidates'?'music-primary':'music-secondary'}" onclick="MusicStudioAIAssistantPanel.setTab('${esc(project.projectId)}','candidates')">A/B/C候補</button></nav><div class="music-ai-body">${projectSectionsHtml(project,session)}${body}${['section','harmony','harmonyLock','wholeSong','wholeSongSave','wholeSongClear','candidate','candidateDecision'].includes(record.approval?.kind)?approvalHtml(project,record):''}</div></div></section>`}
  function refresh(id,{preserveCandidateDrafts=true,preserveSettingsDrafts=true,preserveWavDrafts=preserveSettingsDrafts,preserveArrangementDraft=true,preserveInstructionDraft=true}={}){
    const target=[...(root.document?.querySelectorAll?.('.music-ai-panel[data-project-id]')||[])].find(node=>node.dataset.projectId===id),
      p=project(id),s=app()?.state.midiEditor;
    if(!target||!p||!s)return;
    // Only preserve the editor's local, unsubmitted AI text fields when the
    // same tab is re-rendered. The persisted project and proposal results
    // remain controlled by their existing explicit preview/adoption paths.
    const drafts=Array.from(target.querySelectorAll?.('textarea[id],input[id],select[id]')||[])
      .filter(node=>node.id==='musicAIInstruction'||node.id==='aiJapaneseArrangement'||node.id.startsWith('aiSong')||(preserveWavDrafts&&/^aiWav/.test(node.id))||(preserveSettingsDrafts&&/^ai(?:Section|Harmony)/.test(node.id))||(preserveCandidateDrafts&&/^ai(?:Transpose|Velocity|Length)[a-zA-Z0-9_-]+$/.test(node.id)))
      .filter(node=>preserveArrangementDraft||node.id!=='aiJapaneseArrangement')
      .filter(node=>preserveInstructionDraft||node.id!=='musicAIInstruction')
      .map(node=>({id:node.id,value:node.value,checked:node.type==='checkbox'?node.checked:undefined,userSpecified:node.dataset?.userSpecified==='true'}));
    const scrollSelectors=['.music-ai-focus','.music-ai-body'];
    const scrollPositions=scrollSelectors.map(selector=>target.querySelector?.(selector)?.scrollTop||0);
    const arrangementOpen=target.querySelector?.('.music-ai-japanese-arrangement')?.open;
    const editPanels=Array.from(target.querySelectorAll?.('details[data-candidate-edit]')||[]).filter(node=>node.open).map(node=>node.dataset.candidateEdit);
    captureNoteReview(id);
    const previousRequest=target.querySelector?.('.music-ai-note-choice')?.dataset?.requestId;
    const checkedNotes=new Map(Array.from(target.querySelectorAll?.('input[name="musicAINote"]')||[]).map(node=>[node.value,node.checked]));
    target.outerHTML=render(p,s);
    const fresh=[...(root.document?.querySelectorAll?.('.music-ai-panel[data-project-id]')||[])].find(node=>node.dataset.projectId===id);
    for(const [index,selector] of scrollSelectors.entries()){
      const scroller=fresh?.querySelector?.(selector);
      if(scroller)scroller.scrollTop=scrollPositions[index];
    }
    const arrangement=fresh?.querySelector?.('.music-ai-japanese-arrangement');
    if(arrangement&&arrangementOpen!==undefined)arrangement.open=arrangementOpen;
    for(const draft of drafts){
      const node=Array.from(fresh?.querySelectorAll?.('textarea[id],input[id],select[id]')||[]).find(x=>x.id===draft.id);
      if(node&&typeof draft.value==='string')node.value=draft.value;
      if(node&&draft.checked!==undefined)node.checked=draft.checked;
      if(draft.userSpecified&&node?.dataset)node.dataset.userSpecified='true';
    }
    for(const node of Array.from(fresh?.querySelectorAll?.('details[data-candidate-edit]')||[]))
      if(editPanels.includes(node.dataset.candidateEdit))node.open=true;
    // Preserve users' note-by-note review choices on rejected adoption/error
    // repaints. Never auto-select a note that the user explicitly unchecked.
    for(const node of Array.from(fresh?.querySelectorAll?.('input[name="musicAINote"]')||[])){
      if(previousRequest===activeRequest(stateFor(p).state)?.requestId){if(checkedNotes.has(node.value))node.checked=checkedNotes.get(node.value);}
    }
  }
  function touch(id){const record=stateFor(project(id));record.pending=true;record.message='';return record}
  function batchBaseline(p,session,record){
    return JSON.stringify({project:p,midi:session.midiData,workspace:record.state.workspace,
      track:core().currentTrackId(session),range:session.editRange,noteIds:core().selectedIds(session),
      selectionTrack:session.selectionTrackId,lockedMeasures:session.lockedMeasures});
  }
  async function previewEditBatch(id,p,session,record,instruction,lines,token){
    if(lines.length>8)throw Error('一括編集は8工程までです。');
    const baseline=batchBaseline(p,session,record),staged=clone(session),state=clone(record.state),steps=[];
    const nextMidi=clone(session.midiData);
    if(staged.coordinatedTimeline)core().enableCoordinatedTimeline(staged);
    let previousTarget=lastAppliedTarget(record,id),arrangementChanged=false;
    for(const line of lines){
      const arrangement=/^編曲[:：](.+)$/.exec(line);
      if(arrangement){
        const plan=composition().japaneseArrangement(arrangement[1],state.workspace);
        if(JSON.stringify(plan.settings)===JSON.stringify(state.workspace.sectionArrangements))throw Error('変更する編曲設定を指定してください。');
        state.workspace.sectionArrangements=plan.settings;
        steps.push(`編曲設定 / ${plan.changes.join('、')}`);
        arrangementChanged=true;
        continue;
      }
      const chordLock=/^(\d+)小節目?のコードの固定を(設定|解除)する$/.exec(line);
      if(chordLock){
        const rows=state.workspace.harmonyReview?.rows;
        const index=rows?.findIndex(row=>row.measure===Number(chordLock[1]))??-1;
        if(index<0)throw Error('先に対象小節のコードを確認してください。');
        if(rows[index].locked===(chordLock[2]==='設定'))throw Error('コード固定はすでに指定した状態です。');
        const change=harmonyChange(staged,{state},'harmonyLock',index);
        state.workspace=change.after;
        steps.push(...change.changes);
        arrangementChanged=true;
        continue;
      }
      const plan=ai().japaneseEditPlan(line,session,core(),previousTarget);
      previousTarget=plan;
      const track=core().getTrackById(nextMidi.tracks,plan.trackId);
      ui().previewEdit(state,p,staged,core(),{...plan,reason:'Local Japanese MIDI edit batch'});
      const preview=await ui().runPreview(state,core(),ai().japaneseEditAdapter(plan));
      const updates=preview.proposal.result.changes.updates;
      steps.push(`${track.name||track.id}（${track.id}） / ${plan.range.startMeasure}–${plan.range.endMeasure}小節 / ${line} / ${updates.map(note=>`${note.id} → ${editNoteResult(note,preview)}`).join('、')}`);
      core().selectTrackById(staged,plan.trackId);
      staged.editRange=clone(plan.range);
      ui().applyActive(state,p,staged,core());
      const edited=core().getTrackById(staged.midiData.tracks,plan.trackId);
      track.notes=clone(edited.notes);
    }
    if(record.editPreviewToken!==token||project(id)!==p||app().state.midiEditor!==session||states.get(id)!==record||batchBaseline(p,session,record)!==baseline||value('#musicAIInstruction').trim()!==instruction)
      throw Error('編集条件が変わりました。複数指示を再Previewしてください。');
    record.editBatch={session,baseline,instruction,steps,nextMidi,nextWorkspace:state.workspace,arrangementChanged};
    record.message=`${steps.length}工程を計画しました。Applyで全工程の承認へ進みます。`;
  }
  function applyEditBatch(id,record,session){
    const batch=record.editBatch,workspace=record.state.workspace;
    const result=core().applyAtomicMidiSnapshot(session,session.midiData,batch.nextMidi,{workspace,before:workspace,after:batch.nextWorkspace});
    if(!result.applied)throw Error(result.reason);
    record.editBatch=null;
    record.pending=true;
    record.state.instruction=batch.instruction;
    record.state.activeRequestId=null;
    record.harmonyAnalysis=clone(workspace.harmonyReview?.analysis||null);
    record.modelChords=workspace.harmonyReview?.chords;
    record.message=batch.arrangementChanged
      ?'編集と編曲設定を反映しました。Saveで保存し、A/B/C候補で編曲を生成して試聴してください。'
      :'MIDI編集が完了しました。再生して確認し、Saveで保存してください。次はA/B/C候補から伴奏や歌詞構成を検討できます。';
    app().repaintEditor();
  }
  function isSongBrief(text){
    const normalized=text.normalize('NFKC');
    return !/この範囲|選択|移調|半音|変更|削除|を下げ|を上げ|再作曲|既存|作らない|作曲しない/.test(normalized)&&
      /新曲|新しい曲|作曲|アニメ.{0,12}(?:OP|ED|オープニング|主題歌)|(?:曲|楽曲)を作/i.test(normalized);
  }
  async function previewEdit(id){const p=project(id),record=stateFor(p),instruction=value('#musicAIInstruction').trim(),lines=instruction.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);record.sectionPlan=null;
    record.approval=null;record.editBatch=null;record.audioPlan=null;
    const source=app().state.midiEditor;
    if(record.state.activeRequestId&&['preview','requested'].includes(activeRequest(record.state)?.status))ui().rejectActive(record.state,'Superseded by new instruction');
    if(isSongBrief(instruction)){
      if(instruction.length>1000||record.songGenerating||record.songPlanning){
        record.message='作曲処理の完了を待ち、1000字以内で指定してください。';refresh(id);return;
      }
      root.MusicStudioAIAssistantPanel.setTab(id,'song');
      const brief=root.document?.querySelector?.('#aiSongBrief');
      if(!brief)return;
      brief.value=instruction;
      return previewSong(id);
    }
    try{
      const cmd=ai().sectionInstruction?.(instruction,core().projectSectionsSnapshot?.(source,p)?.items||[],source.midiData.editor.measureCount);
      if(cmd)return previewSection(id,false,cmd);
    }catch(error){record.message=error.message;refresh(id);return}
    if(/^(?:この範囲|同じ範囲)の制作工程[：:]/.test(instruction)){try{planProductionStages(id,app().state.midiEditor,record,instruction)}catch(error){record.message=error.message}refresh(id,{preserveInstructionDraft:false});return}if(guideRequest.test(instruction)||instrumentalGuide.test(instruction)){record.guideRequested={instrumental:instrumentalGuide.test(instruction),scope:instruction.startsWith('同じ範囲')?'approved':instruction.startsWith('この範囲')?'current':null};record.message='現在の曲に合わせた工程を表示します。';refresh(id,{preserveInstructionDraft:false});return}record.approval=null;record.editBatch=null;record.audioPlan=null;const token=record.editPreviewToken={};record.guideRequested=false;if(lines.length>1||/^(?:編曲[:：]|\d+小節目?のコードの固定を)/.test(lines[0]||'')){try{await previewEditBatch(id,p,app().state.midiEditor,record,instruction,lines,token)}catch(error){if(record.editPreviewToken!==token)return;record.message=`計画を作成できません: ${error.message}`}refresh(id);return}try{const prior=activeRequest(record.state);if(prior&&['requested','preview'].includes(prior.status))ui().rejectActive(record.state,'Superseded by new instruction');const audio=root.MusicStudioAudioPipeline?.parseAudioInstruction(instruction);if(audio){if(!record.audioFile)throw Error('対象音声を選択してください');record.audioPlan={...audio,file:record.audioFile,baseline:JSON.stringify(p),instruction};record.message=`対象 ${record.audioFile.name} / 全音声 / ${audio.model}。Apply後に実行確認。元作品を保持。`;refresh(id);return}let instrumentIntent=null;try{instrumentIntent=root.NovaLogicInstruments?.parse(instruction)}catch{}if(instrumentIntent&&app().logicInstrumentOpen){const previous=activeRequest(record.state);if(previous&&['requested','preview'].includes(previous.status))ui().rejectActive(record.state,'Instrument selection opens explicit local registry preview');return app().logicInstrumentOpen(id,instruction,core().currentTrackId(app().state.midiEditor))}const plan=ai().japaneseEditPlan(instruction,app().state.midiEditor,core(),lastAppliedTarget(record,id));const previous=activeRequest(record.state);if(previous&&['requested','preview'].includes(previous.status))ui().rejectActive(record.state,'Superseded by new instruction');touch(id);ui().setInstruction(record.state,instruction);ui().previewEdit(record.state,p,app().state.midiEditor,core(),{...plan,reason:'User approved local Japanese transpose preview'});await ui().runPreview(record.state,core(),ai().japaneseEditAdapter(plan));if(record.editPreviewToken!==token)return;record.message=`対象 ${plan.trackId} / ${plan.range.startMeasure}–${plan.range.endMeasure}小節 / ${instruction}。Applyで確認し、実行後は再生してSaveで保存してください。`}catch(error){if(record.editPreviewToken!==token)return;const previous=activeRequest(record.state);if(previous&&['requested','preview'].includes(previous.status))ui().rejectActive(record.state,'Invalid or unsupported instruction');record.message=`Preview拒否: ${error.message}`}refresh(id)}
  function noteReviewInputs(id){
    const panel=[...(root.document?.querySelectorAll?.('.music-ai-panel[data-project-id]')||[])].find(node=>node.dataset.projectId===id);
    return Array.from(panel?.querySelectorAll?.('input[name="musicAINote"]')||[]);
  }
  function captureNoteReview(id){
    const record=states.get(id);if(!record)return;
    const panel=[...(root.document?.querySelectorAll?.('.music-ai-panel[data-project-id]')||[])].find(node=>node.dataset.projectId===id);
    const requestId=panel?.querySelector?.('.music-ai-note-choice')?.dataset?.requestId;if(!requestId)return;
    record.noteReviews||=new Map();record.noteReviews.set(requestId,new Map(noteReviewInputs(id).map(note=>[note.value,note.checked])));
    // Review state belongs to the current proposal, never to another preview.
    while(record.noteReviews.size>8)record.noteReviews.delete(record.noteReviews.keys().next().value);
  }
  function selectAllNotes(id,checked){
    const notes=noteReviewInputs(id);for(const note of notes)note.checked=Boolean(checked);
    captureNoteReview(id);return notes.length;
  }
  function cancelAudioPlan(id){
    const record=states.get(id);
    if(!record?.audioContext)return;
    record.audioContext.abort();
    record.message='音声処理結果の取り込みを中止しています。';
    refresh(id);
  }
  function captureAudioFile(id,file){
    const record=states.get(id);if(!record)return;
    record.audioContext?.abort();
    record.audioFile=file;record.audioPlan=null;record.approval=null;
  }
  async function applyAudioPlan(id,record){
    const plan=record.audioPlan;record.audioPlan=null;
    if(record.audioContext)return {ok:false,busy:true};
    if(!plan||plan.file!==record.audioFile||JSON.stringify(project(id))!==plan.baseline){record.message='音声プレビューが古くなりました。';refresh(id);return {ok:false}}
    const session=app().state.midiEditor,context=record.audioContext=new root.AbortController();
    const reason=()=>record.audioContext!==context||states.get(id)!==record||app().state.midiEditor!==session||JSON.stringify(project(id))!==plan.baseline
      ?'audio-import-context-changed':null;
    const controls={signal:context.signal,reason};
    record.message='ローカルで音声を処理しています。';
    refresh(id);
    try{
      const bridge=root.MusicStudioAudioPipeline;
      const result=plan.kind==='separate'
        ?await bridge.importSeparatedAudio(plan.file,{...controls,expectedProjectId:id})
        :await bridge.importAudioFile(plan.file,{...controls,mode:'transcribe',transcriptionMode:plan.transcriptionMode,transcriptionInstrument:plan.transcriptionInstrument});
      if(record.audioContext===context)record.message=result.ok?'実処理の結果を確認してください。':result.cancelled?'音声処理結果の取り込みを中止しました。':'音声処理を採用できません：'+(result.message||result.error||'取消');
      return result;
    }finally{
      if(record.audioContext===context){record.audioContext=null;refresh(id)}
    }
  }
  function applyEdit(id,approved){
    if(approved!==executionKey){const record=stateFor(project(id));record.message='実行前に承認画面を確認してください。';refresh(id);return}
    const audioRecord=states.get(id);if(audioRecord?.audioPlan)return applyAudioPlan(id,audioRecord);
    const p=project(id),record=touch(id),notes=noteReviewInputs(id),ids=notes.filter(input=>input.checked).map(input=>input.value);
    try{
      if(!ids.length)throw Error('adoption-requires-selected-notes');
      const session=app().state.midiEditor,request=activeRequest(record.state),workspace=record.state.workspace;
      const staged=clone(session),state=clone(record.state),selection={updateIds:ids,addIds:[],deleteIds:[]};
      if(staged.coordinatedTimeline)core().enableCoordinatedTimeline(staged);
      if(request?.provenance.adapter?.startsWith('local-japanese-')){
        core().selectTrackById(staged,request.context.target.trackId);
        staged.editRange=clone(request.context.target.range);
      }
      ui().applyActive(state,p,staged,core(),selection);
      const nextMidi=clone(session.midiData),target=request.context.target.trackId;
      core().getTrackById(nextMidi.tracks,target).notes=clone(core().getTrackById(staged.midiData.tracks,target).notes);
      const result=core().applyAtomicMidiSnapshot(session,session.midiData,nextMidi,{workspace,before:workspace,after:state.workspace});
      if(!result.applied)throw Error(result.reason);
      record.state.activeRequestId=null;
      record.message='選択した提案だけをApplyしました。';app().repaintEditor()
    }catch(error){record.message=`Apply拒否: ${error.message}`;refresh(id)}
  }
  function rejectEdit(id){const record=stateFor(project(id));
    record.sectionPlan=null;
    if(record.sectionRequest){app().localGenerationRequest('cancel-compose',{requestId:record.sectionRequest}).catch(()=>{});record.sectionRequest=null}
    app().editorStopCandidateAudition?.();record.editPreviewToken=null;record.approval=null;record.audioPlan=null;record.editBatch=null;try{if(record.state.activeRequestId){ui().rejectActive(record.state,'User rejected preview');record.pending=true}record.message='Rejectしました。原本は変更していません。'}catch(error){record.message=`Reject拒否: ${error.message}`}refresh(id)}
  function value(selector){return root.document?.querySelector?.(selector)?.value||''}
  function currentSongDraft(){
    const [numerator,denominator]=value('#aiSongMeter').split('/').map(Number);
    const tracks=value('#aiSongTracks').split(/[,、，]/).map(item=>item.trim()).filter(Boolean);
    const explicit=selector=>Boolean(value(selector).trim())&&root.document?.querySelector?.(selector)?.dataset?.userSpecified==='true';
    return {title:value('#aiSongTitle'),bpm:Number(value('#aiSongBpm')),numerator,denominator,key:value('#aiSongKey'),bars:Number(value('#aiSongBars')),preserveBars:explicit('#aiSongBars'),preserveTracks:explicit('#aiSongTracks'),form:value('#aiSongForm').trim(),duration:value('#aiSongDuration'),durationUnit:value('#aiSongDurationUnit'),mood:value('#aiSongMood'),genre:value('#aiSongGenre'),memo:value('#aiSongMemo'),brief:value('#aiSongBrief'),lyrics:value('#aiSongLyrics'),preserveBpm:explicit('#aiSongBpm'),preserveKey:explicit('#aiSongKey'),method:value('#aiSongMethod')||'auto',seed:value('#aiSongSeed'),leadMode:value('#aiSongLeadMode')||'auto',voiceRange:value('#aiSongVoiceRange')||'57:77',tracks};
  }
  function prepareSongPreview(record,draft){
    record.message='';
    record.state.newSongPreview=null;
    ui().setNewSongDraft(record.state,draft);
    record.songBrief=draft.brief;
    record.songLyrics=draft.lyrics;
    record.songLeadMode=draft.leadMode;
    record.songVoiceRange=draft.voiceRange;
    record.songPlannerModel=null;
    record.approval=null;
    record.songPreviewInput=JSON.stringify(draft);
    record.songGenerated=null;
    record.songCandidates=null;
    app().editorStopCandidateAudition();
  }
  function previewSong(id){
    const record=stateFor(project(id));
    if(record.songPlanning)return;
    try{
      const draft=currentSongDraft();
      prepareSongPreview(record,draft);
      if(draft.brief.trim()||draft.lyrics.trim()||draft.form||draft.duration||draft.preserveTracks){
        record.state.newSongPreview=ai().suggestNewSong(draft,draft.brief,draft.lyrics,null,(draft.form||draft.duration||draft.preserveTracks)&&!draft.brief.trim()&&!draft.lyrics.trim()?{...draft,preserveFormSettings:true}:draft);
      }else{
        ui().previewNewSong(record.state);
      }
    }catch(error){record.songPreviewInput=null;record.message=`New Song Preview拒否: ${error.message}`}
    refresh(id);
  }
  async function previewSongWithModel(id){
    const p=project(id),record=stateFor(p),session=app().state.midiEditor;
    if(record.songPlanning||record.songGenerating||record.creatingSong||session?.projectId!==id)return;
    const draft=currentSongDraft();
    if(!draft.brief.trim()&&!draft.lyrics.trim()){
      record.message='作曲指示または参考歌詞を入力してください。';
      refresh(id);
      return;
    }
    prepareSongPreview(record,draft);
    const signature=record.songPreviewInput;
    const controller=new AbortController();
    record.songPlanning=controller;
    record.message='ローカル文章モデルで作曲指示・歌詞を解析中です。';
    refresh(id);
    const active=()=>record.songPlanning===controller&&states.get(id)===record&&
      project(id)===p&&app().state.midiEditor===session;
    const current=()=>active()&&record.songPreviewInput===signature&&JSON.stringify(currentSongDraft())===signature;
    try{
      const result=await app().localGenerationRequest('plan',{brief:draft.brief,lyrics:draft.lyrics},{signal:controller.signal});
      if(!current())return;
      if(result.provider!=='loopback'||typeof result.model!=='string')throw Error('local-planner-invalid-source');
      const plan=ai().suggestNewSong(draft,draft.brief,draft.lyrics,result.plan,draft);
      record.state.newSongPreview=plan;
      record.songPlannerModel=result.model;
      record.songMoodExplicit=Object.hasOwn(result.explicitSettings||{},'mood');
      const preserved=Object.keys(result.explicitSettings||{}).map(field=>({bpm:'BPM',tonic:'主音',scale:'スケール',genre:'ジャンル',mood:'曲調'})[field]).filter(Boolean);
      const label=composition().parseKey(plan.key).mode==='minor'?'自然短音階':'長音階';
      const duration=Number.isSafeInteger(result.elapsedMs)&&result.elapsedMs>=0?` / ${result.elapsedMs} ms`:'';
      record.message=`文章モデル ${result.model}${duration} / ${plan.bpm} BPM / ${plan.key}（${label}） / ${plan.mood} / ${plan.genre}。${preserved.length?`入力指定を保持：${preserved.join('・')}。`:''}構成と編成は規則で作成しました。`;
    }catch(error){
      if(current())record.message=error.message==='local-generation-assets-not-configured'
        ?'このアプリには日本語文章モデルがありません。文章から提案を作るには「モデル同梱版」を開いてください。通常のPreviewとSkyTNT作曲は対応する構成で使えます。'
        :error.message==='packaged-planner-startup-failed'?'日本語文章モデルを起動できません。もう一度ボタンを押してください。'
        :`文章モデルの提案を作成できません：${error.message}`;
    }finally{
      const attached=active();
      const stale=attached&&!current();
      if(record.songPlanning===controller)record.songPlanning=null;
      if(stale)record.message='作曲入力が変更されました。もう一度提案を作成してください。';
      if(attached)refresh(id);
    }
  }
  function cancelSongPlanning(id){
    const record=states.get(id),controller=record?.songPlanning;
    if(!controller)return;
    record.songPlanning=null;
    controller.abort();
    record.message='文章モデルの提案を取り消しました。';
    refresh(id);
  }
  function generatedSong(record){
    const made=ui().confirmNewSong(record.state);
    const generated=record.songGenerated||localSongSketch(record.state.newSongPreview,JSON.parse(record.songPreviewInput));
    if(!generated)return made;
    const {midiData}=made;
    if(generated.sectionChords)midiData.sectionChords=generated.sectionChords.slice();
    if(generated.provenance)midiData.compositionSource=clone(generated.provenance);
    for(const track of midiData.tracks){
      const notes=generated.notes[track.id]||generated.notes[track.roleAssignment];
      if(notes)track.notes=notes.map((note,index)=>({...note,id:`song-${track.id}-${index+1}`}));
      if(generated.leadProgram&&track.roleAssignment==='melody')track.program=generated.leadProgram;
    }
    made.projectInput.productionNotes=[made.projectInput.productionNotes,
      record.songPlannerModel?`文章モデル: ${record.songPlannerModel}`:'',
      generated.provenance?`${generated.provenance.method} / ${generated.provenance.profile} / seed ${generated.provenance.seed}`:'',
      generated.local?'端末内・規則作曲 / '+generated.profile:`SkyTNT ${generated.revision} / 候補 ${generated.variant} / ${generated.bars}小節 / ${generated.phrases.map(p=>`${p.first}–${p.last}: ${p.chords} (seed ${p.seed})`).join(' / ')}`].filter(Boolean).join('\n');
    return made;
  }
  function generatedLeadNotes(notes){
    const sorted=[...notes].sort((a,b)=>a.startTick-b.startTick||b.velocity-a.velocity||b.pitch-a.pitch);
    const lead=[];
    for(const note of sorted){
      const previous=lead.at(-1);
      if(previous?.startTick===note.startTick)continue;
      if(previous)previous.durationTicks=Math.min(previous.durationTicks,note.startTick-previous.startTick);
      lead.push({...note});
    }
    return lead;
  }
  function shapeAnimeLead(notes,phrase,chords,ppq,motif){
    const eighth=ppq/2,ticksPerBar=ppq*4,capacity=chords.length*ticksPerBar;
    const result=[];
    for(const note of notes){
      const bar=Math.floor(note.startTick/ticksPerBar);
      const protectedOpening=phrase===1&&bar<4;
      const previous=result.at(-1);
      if(!protectedOpening&&previous&&note.startTick-previous.startTick<eighth)continue;
      const chord=chords[bar];
      const downbeat=note.startTick%ticksPerBar<ppq/4;
      let pitch=note.pitch;
      if(!protectedOpening&&chord&&(downbeat||previous&&Math.abs(previous.pitch-pitch)>9)){
        const reference=previous?.pitch??pitch;
        const nearby=Array.from({length:21},(_,i)=>57+i).filter(candidate=>chord.pcs.includes(candidate%12));
        pitch=nearby.sort((a,b)=>(Math.abs(a-pitch)+.6*Math.abs(a-reference))-
          (Math.abs(b-pitch)+.6*Math.abs(b-reference)))[0]??pitch;
      }
      result.push({...note,pitch,durationTicks:protectedOpening?note.durationTicks:
        Math.min(capacity-note.startTick,Math.max(eighth*.8,note.durationTicks))});
    }
    // Reintroduce the chorus hook's rhythm and contour before the final answer.
    if(phrase===17&&motif?.length){
      const boundary=ticksPerBar*2;
      const chordTones=chords.slice(0,2);
      const reprise=motif.map(note=>{
        const chord=chordTones[Math.floor(note.startTick/ticksPerBar)];
        const pitch=chord.pcs.includes(note.pitch%12)?note.pitch:
          [note.pitch-1,note.pitch+1,note.pitch-2,note.pitch+2].find(n=>n>=57&&n<=77&&chord.pcs.includes(n%12))??note.pitch;
        return {...note,pitch,durationTicks:Math.min(note.durationTicks,boundary-note.startTick)};
      });
      const resumeTick=Math.max(boundary,reprise.at(-1).startTick+eighth);
      const firstFollowing=result.findIndex(note=>note.startTick>=resumeTick);
      result.splice(0,firstFollowing<0?result.length:firstFollowing,...reprise);
    }
    const last=result.at(-1);
    if(phrase===17&&last&&last.startTick+last.durationTicks<=capacity-2*ticksPerBar){
      const root=chords.at(-1).root;
      const tonic=Array.from({length:21},(_,i)=>57+i).filter(pitch=>pitch%12===root)
        .sort((a,b)=>Math.abs(a-last.pitch)-Math.abs(b-last.pitch))[0];
      result.push({pitch:tonic,startTick:capacity-ticksPerBar,durationTicks:ppq*3,velocity:last.velocity});
    }
    for(const [index,note] of result.entries()){
      const end=result[index+1]?.startTick??capacity;
      const breath=note.startTick+eighth<capacity&&index===result.length-1?eighth/2:0;
      note.durationTicks=Math.round(Math.min(note.durationTicks,end-note.startTick-breath));
    }
    return result;
  }
  function vocalPhrase(notes, chords, key, ppq, barTicks, low, high, precedingPitch){
    const duration=chords.length*barTicks, minimumSpacing=ppq/2;
    const scale=new Set((key.mode==='minor'?[0,2,3,5,7,8,10]:[0,2,4,5,7,9,11]).map(n=>(key.pc+n)%12));
    const available=Array.from({length:high-low+1},(_,index)=>index+low).filter(pitch=>scale.has(pitch%12));
    const result=[];
    const append=(note,connecting=false)=>{
      const previous=result.at(-1)??(Number.isFinite(precedingPitch)?{pitch:precedingPitch}:null);
      const chord=chords[Math.floor(note.startTick/barTicks)];
      const onBeat=note.startTick%barTicks<ppq*.25;
      const repeat=previous&&previous.pitch===result.at(-2)?.pitch;
      const pitches=available.filter(pitch=>!previous||Math.abs(pitch-previous.pitch)<=7);
      const target=note.pitch;
      const cost=pitch=>Math.abs(target-pitch)+(previous?Math.max(0,Math.abs(pitch-previous.pitch)-4)*2:0)+
        (repeat&&pitch===previous.pitch?6:0)+((onBeat||connecting)&&!chord?.pcs.includes(pitch%12)?3:0);
      const pitch=[...(pitches.length?pitches:available)].sort((a,b)=>cost(a)-cost(b))[0];
      result.push({...note,pitch});
    };
    const closeGap=(until,target,velocity)=>{
      let previous=result.at(-1);
      if(!previous&&until>ppq*3){
        append({startTick:ppq,durationTicks:ppq*1.5,pitch:target,velocity},true);
        previous=result.at(-1);
      }
      while(previous&&until-(previous.startTick+previous.durationTicks)>ppq*3){
        const tick=Math.min(until-ppq,Math.ceil((previous.startTick+ppq*2)/ppq)*ppq);
        if(tick-previous.startTick<minimumSpacing)break;
        append({startTick:tick,durationTicks:Math.min(ppq*1.5,until-tick-ppq/4),
          pitch:Math.round((previous.pitch+target)/2),velocity},true);
        previous=result.at(-1);
      }
    };
    for(const note of notes){
      const previous=result.at(-1);
      if(note.startTick>=duration||previous&&note.startTick-previous.startTick<minimumSpacing)continue;
      closeGap(note.startTick,note.pitch,note.velocity);
      append({...note,durationTicks:Math.max(ppq*.38,Math.min(ppq*3.5,note.durationTicks))});
    }
    const last=result.at(-1);
    if(last)closeGap(duration-ppq/2,last.pitch,last.velocity);
    return result.map((note,index)=>{
      const next=result[index+1]?.startTick??duration;
      const rest=next%barTicks===0&&next-note.startTick>=ppq?ppq*.18:ppq*.06;
      return {...note,durationTicks:Math.max(1,Math.min(Math.round(note.durationTicks),Math.floor(next-note.startTick-rest)))};
    });
  }
  function expressiveVocalNotes(raw, ppq, end, hookEnd, chords){
    const notes=[...raw].sort((a,b)=>a.startTick-b.startTick);
    const step=ppq/4, bar=ppq*4;
    let activeEnd=-1;
    const figures=new Map(), leaps=new Map();
    for(let i=1;i<notes.length-1;i++){
      const a=notes[i-1],b=notes[i],c=notes[i+1],prior=notes[i-2];
      const clear=(!prior||prior.startTick+prior.durationTicks<=a.startTick)&&
        a.startTick+a.durationTicks<=b.startTick&&b.startTick+b.durationTicks<=c.startTick&&
        c.startTick+c.durationTicks<=(notes[i+2]?.startTick??end);
      if(!clear||a.startTick<hookEnd||c.startTick>=end)continue;
      const start=Math.round(a.startTick/(2*step))*2*step;
      const shortGap=(left,right)=>Math.abs(right.startTick-left.startTick-step)<=step*.45;
      const smallMove=(left,right)=>left.pitch!==right.pitch&&Math.abs(right.pitch-left.pitch)<=4;
      if(start>=activeEnd&&start>=hookEnd&&start+3*step<=end&&Math.abs(start-a.startTick)<=step*.45&&
          shortGap(a,b)&&smallMove(a,b)&&smallMove(b,c)){
        const figure=shortGap(b,c)?[a,b,c]:[a,b];
        for(const [offset,note] of figure.entries())figures.set(start+offset*step,note);
        activeEnd=start+bar;
      }
      const jump=b.pitch-a.pitch,resolve=c.pitch-b.pitch;
      const tick=Math.round(b.startTick/(2*step))*2*step;
      if(tick%bar===0&&Math.abs(tick-b.startTick)<=step*.2&&b.durationTicks>=ppq*.75&&
          Math.abs(jump)>7&&Math.abs(jump)<=12&&Math.abs(resolve)<=3&&jump*resolve<0&&
          chords[Math.floor(tick/bar)]?.pcs.includes(b.pitch%12))leaps.set(tick,{from:a.pitch,to:b.pitch});
    }
    return {figures,leaps};
  }
  function animeVocalPhrase(notes, chords, key, ppq, low, high, first, previous, hook, expressiveRaw){
    const eighth=ppq/2, bar=ppq*4, end=chords.length*bar;
    const scale=(key.mode==='minor'?[0,2,3,5,7,8,10]:[0,2,4,5,7,9,11]).map(n=>(key.pc+n)%12);
    const pitches=Array.from({length:high-low+1},(_,i)=>low+i).filter(pitch=>scale.includes(pitch%12));
    const slots=new Map();
    const hookEnd=hook.length?2*bar:0;
    const center=low+(high-low)*(first===1?.36:first===9?.56:.65);
    for(const note of notes){
      const startTick=Math.round(note.startTick/eighth)*eighth;
      if(startTick<hookEnd||startTick>=end)continue;
      const strength=note.velocity+Math.min(15,note.durationTicks/ppq*10)-Math.abs(startTick-note.startTick)/eighth*18;
      if(!slots.has(startTick)||strength>slots.get(startTick).strength)slots.set(startTick,{...note,startTick,strength});
    }
    const expressionEnd=first===17?end-bar:end;
    const expression=expressiveRaw?expressiveVocalNotes(expressiveRaw,ppq,expressionEnd,hookEnd,chords):null;
    if(expression)for(const [startTick,note] of expression.figures)slots.set(startTick,{...note,startTick});
    const hasIntroAttack=[...slots.keys()].some(tick=>tick<=eighth);
    if(first===9&&!hasIntroAttack){
      const opening=slots.values().next().value;
      slots.set(0,{startTick:0,durationTicks:ppq,pitch:opening?.pitch??Math.round(center),velocity:89});
    }
    const ending=first===17?end-bar:null;
    if(ending!==null){
      const cadence=slots.get(ending);
      slots.set(ending,{startTick:ending,pitch:cadence?.pitch??Math.round(center),durationTicks:3*ppq,velocity:cadence?.velocity??88});
      for(const tick of slots.keys())if(tick>ending)slots.delete(tick);
    }
    const result=[];
    const append=(note,bridge=false,reprise=false)=>{
      const prior=result.at(-1)??previous;
      const chord=chords[Math.floor(note.startTick/bar)];
      const delta=pitch=>prior?Math.abs(pitch-prior.pitch):0;
      const markedLeap=expression?.leaps.get(note.startTick);
      const intentionalLeap=!bridge&&!reprise&&markedLeap&&markedLeap.to===note.pitch&&markedLeap.from===prior?.pitch&&
        pitches.includes(note.pitch)&&chord.pcs.includes(note.pitch%12);
      const nearby=pitches.filter(pitch=>delta(pitch)<=7);
      const strong=note.startTick%bar===0||note.durationTicks>=ppq*1.5;
      const tonic=note.startTick===ending;
      const answers=(nearby.length?nearby:pitches);
      const score=pitch=>Math.abs(pitch-note.pitch)*(reprise?5:1)+Math.abs(pitch-center)*(reprise?0:.48)+
        Math.max(0,delta(pitch)-3)*1.8+(pitch===prior?.pitch&&pitch===result.at(-2)?.pitch?12:0)+
        ((bridge||strong)&&!chord.pcs.includes(pitch%12)?5:0)+(tonic&&pitch%12!==chord.root?22:0);
      const expressiveStep=expression?.figures.has(note.startTick)&&pitches.includes(note.pitch)&&delta(note.pitch)<=4;
      const pitch=intentionalLeap||expressiveStep?note.pitch:answers.reduce((best,candidate)=>score(candidate)<score(best)?candidate:best);
      const accent=note.startTick%bar===0?5:note.startTick%ppq===0?1:-4;
      result.push({startTick:note.startTick,pitch,durationTicks:Math.max(eighth*.86,Math.min(ppq*3,note.durationTicks)),
        velocity:Math.max(1,Math.min(127,note.velocity+accent))});
    };
    const bridgeTo=(tick,target,velocity)=>{
      let last=result.at(-1);
      if(!last&&tick>3*ppq){
        append({startTick:ppq,durationTicks:ppq*1.75,pitch:target,velocity},true);
        last=result.at(-1);
      }
      while(last&&tick-last.startTick-last.durationTicks>3*ppq){
        const startTick=Math.min(tick-ppq,Math.ceil((last.startTick+last.durationTicks+ppq)/ppq)*ppq);
        append({startTick,durationTicks:ppq*1.5,pitch:Math.round((last.pitch+target)/2),velocity},true);
        last=result.at(-1);
      }
    };
    for(const note of hook)append(note,false,true);
    for(const note of [...slots.values()].sort((a,b)=>a.startTick-b.startTick)){
      bridgeTo(note.startTick,note.pitch,note.velocity);
      append(note);
    }
    const last=result.at(-1);
    if(last)bridgeTo(end,last.pitch,last.velocity);
    return result.map((note,index)=>{
      const next=result[index+1]?.startTick??end;
      const breath=next%(bar*2)===0&&next-note.startTick>=ppq?ppq*.22:ppq*.035;
      return {...note,durationTicks:Math.max(1,Math.min(Math.round(note.durationTicks),Math.floor(next-note.startTick-breath)))};
    });
  }
  // Voice the finished 8 + 16 bar excerpt as a line, not a sequence of
  // independent nearest notes. Do this after inference so the source motif
  // used to condition the next model request stays identical in both modes.
  function voiceAnimeExcerpt(notes,chords,key,ppq,low,high){
    const bar=4*ppq;
    if(!notes.length||chords.length!==24)return notes;
    const scale=(key.mode==='minor'?[0,2,3,5,7,8,10]:[0,2,4,5,7,9,11]).map(n=>(key.pc+n)%12);
    const pitches=Array.from({length:high-low+1},(_,i)=>low+i).filter(pitch=>scale.includes(pitch%12));
    const anchor=new Set();
    for(let i=1;i<notes.length;i++){
      if(notes[i].startTick-notes[i-1].startTick<ppq/2||Math.abs(notes[i].pitch-notes[i-1].pitch)>7){
        anchor.add(i-1);anchor.add(i);
        if(Math.abs(notes[i].pitch-notes[i-1].pitch)>7)anchor.add(i+1);
      }
    }
    // Look ahead to the cadence, keeping pitch classes or their neighbours.
    // Limit ordinary motion to a fifth and protect selected quick figures.
    function resolve(hook){
      let frontier=[{cost:0}];
      for(const [i,note] of notes.entries()){
        const pos=note.startTick/bar,measure=Math.floor(pos),chord=chords[measure];
        if(!chord)return notes;
        const crest=pos<8?.24+.17*pos/8:pos<16?.54+.08*Math.sin((pos-8)*Math.PI/4):
          .55+.16*Math.sin((pos-16)*Math.PI/8);
        const center=low+(high-low)*crest;
        const chorusStart=measure===8&&i&&notes[i-1].startTick<bar*8;
        const strong=chorusStart||note.startTick%bar===0||note.durationTicks>=ppq*1.5;
        const echo=hook?.get(note.startTick>=16*bar?note.startTick-8*bar:note.startTick);
        const next=[];
        for(const pitch of pitches){
          if(anchor.has(i)&&pitch!==note.pitch)continue;
          if(echo!==undefined&&pitch!==echo)continue;
          const distance=Math.abs(pitch-note.pitch)%12,pcDistance=Math.min(distance,12-distance);
          if(pcDistance>2&&!strong&&echo===undefined&&measure!==23)continue;
          const local=pcDistance*1.1+Math.abs(pitch-note.pitch)*.085+Math.abs(pitch-center)*(chorusStart?1.65:.65)+
            (strong&&!chord.pcs.includes(pitch%12)?6:0)+(measure===23&&pitch%12!==chord.root?25:0);
          let best;
          for(const prev of frontier){
            const delta=i?pitch-prev.pitch:0,span=Math.abs(delta);
            if(span>7&&Math.abs(note.pitch-notes[i-1].pitch)!==span)continue;
            const original=i?note.pitch-notes[i-1].pitch:0;
            const motion=(span>4?(span-4)**2*.95:0)+(original*delta<0?.9:0);
            const repeat=span===0&&i?(prev.prev?.pitch===pitch?11:original===0?2.2:4):0;
            const cost=prev.cost+local+motion+repeat;
            if(!best||cost<best.cost)best={pitch,cost,prev};
          }
          if(best)next.push(best);
        }
        if(!next.length)return null;
        frontier=next;
      }
      let node=frontier.reduce((a,b)=>a.cost<=b.cost?a:b);
      const voiced=new Array(notes.length);
      for(let i=notes.length-1;i>=0;i--){
        const note=notes[i],next=notes[i+1];
        let durationTicks=note.durationTicks;
        // Connect isolated notes within the same two-bar phrase. Preserve
        // breaths at phrase boundaries and all sixteenth-note articulations.
        if(next&&Math.floor(note.startTick/(2*bar))===Math.floor(next.startTick/(2*bar))){
          const space=next.startTick-note.startTick;
          if(space-durationTicks>ppq)durationTicks=Math.max(durationTicks,Math.min(ppq*3,Math.floor(space-ppq*.4)));
        }
        voiced[i]={...note,pitch:node.pitch,durationTicks};
        node=node.prev;
      }
      return voiced;
    }
    const first=resolve();
    if(!first)return notes;
    const hook=new Map(first.filter(note=>note.startTick>=8*bar&&note.startTick<10*bar)
      .map(note=>[note.startTick,note.pitch]));
    return resolve(hook)||first;
  }
  function leadQuality(notes,total,ppq){
    notes=[...notes].sort((a,b)=>a.startTick-b.startTick);
    let overlaps=0,largeLeaps=0,stepwise=0,fastAttacks=0,repeatRuns=0,maxGap=0,rangeMin=127,rangeMax=0,end=0;
    for(const [index,note] of notes.entries()){
      const previous=notes[index-1];
      if(previous){
        if(note.startTick<end)overlaps++;
        const interval=Math.abs(note.pitch-previous.pitch);
        if(interval>7)largeLeaps++;
        if(interval>0&&interval<=4)stepwise++;
        if(note.startTick-previous.startTick<ppq/2)fastAttacks++;
        if(note.pitch===previous.pitch&&note.pitch===notes[index-2]?.pitch)repeatRuns++;
      }
      maxGap=Math.max(maxGap,note.startTick-end);
      end=Math.max(end,note.startTick+note.durationTicks);
      rangeMin=Math.min(rangeMin,note.pitch);rangeMax=Math.max(rangeMax,note.pitch);
    }
    return {notes:notes.length,overlaps,largeLeaps,stepwise,fastAttacks,repeatRuns,
      maxGapBeats:Number((Math.max(maxGap,total-end)/ppq).toFixed(2)),range:[rangeMin,rangeMax]};
  }
  function joinVocalPhrases(notes,ppq,shortest=ppq/2){
    const lead=[];
    for(const note of notes){
      const previous=lead.at(-1);
      if(previous&&note.startTick-previous.startTick<shortest)continue;
      if(previous)previous.durationTicks=Math.min(previous.durationTicks,note.startTick-previous.startTick);
      lead.push({...note});
    }
    return lead;
  }
  async function generateThemes(record,plan,draft,midi,variants,description,low,high,current){
    const model=composition(),takes=[],bar=midi.ppq*4,span=8*bar;
    const seed=draft.seed===''?parseInt(ai().signature([plan.planId,draft.brief,draft.lyrics]).slice(6),16)%2000000000:Number(draft.seed);
    if(!Number.isSafeInteger(seed)||seed<0||seed>2147482000)throw Error('シードは0〜2147482000の整数で指定してください。');
    for(let batch=0;batch<Math.ceil(variants.length/3);batch++){
      record.message=`SkyTNTで主題を生成中（${batch+1}/${Math.ceil(variants.length/3)}）・全${plan.bars}小節を区間ごとに編曲`;
      refresh(app().state.midiEditor.projectId);
      const settings={seed:seed+1009*batch,events:96,bpm:Math.round(plan.bpm),max_ticks:span,key:plan.key||'C',
        pitch_min:low,pitch_max:high,...plan.signature,description,genre:['ballad','pop'].includes(plan.genre)?plan.genre:'',chords:''};
      const requestId=record.songRequestId=root.crypto.randomUUID();
      const result=await app().localGenerationRequest('compose',{requestId,...settings});
      record.songRequestId=null;
      if(record.songCancelled)return;
      if(!current())throw Error('入力変更のため作曲を停止しました。再確認してください。');
      if(result.model!=='skytnt/midi-model-tv2o-medium'||result.synthetic!==false||!result.revision||
         result.candidates?.map(c=>c.variant).join('')!=='ABC')throw Error('実モデルの出力を確認できません。');
      for(const [i,c] of result.candidates.entries()){
        const index=batch*3+i,variant=variants[index];
        if(!variant)break;
        const bytes=Uint8Array.from(root.atob(c.midiBase64),ch=>ch.charCodeAt(0));
        const projected=model.midiCandidate(bytes,{size:bytes.length,name:'theme.mid'},{range:{startTick:0,endTick:span},key:settings.key},i).importedMidi.notes;
        const raw=c.beforeProjection?.map(([startTick,durationTicks,pitch,velocity])=>({startTick,durationTicks,pitch,velocity})).sort((a,b)=>a.startTick-b.startTick);
        const motif=generatedLeadNotes(projected);
        if(!motif.length)throw Error('主題の音符を取得できません。');
        const options={low,high,ppq:midi.ppq,expressive:['instrumental','vocal-expressive'].includes(draft.leadMode)};
        const arranged=model.themeSketch(plan,index,motif,options);
        const notes={},phrases=[],sectionChords=arranged.chords;
        for(const track of midi.tracks){
          const part=arranged.notes[track.roleAssignment];
          if(!part)throw Error('この編成では未対応の楽器です：'+track.name);
          const copy=Number(track.id.split('-')[1]||1);
          notes[track.id]=copy===1?part:part.map(n=>({...n,pitch:n.pitch+(copy%2===0?12:-12),velocity:Math.max(20,n.velocity-15)}));
        }
        const lead=notes.melody;
        const barsWithLead=new Set(lead.map(n=>Math.floor(n.startTick/bar)));
        if(sectionChords.length!==plan.bars||barsWithLead.size!==plan.bars||
           lead.some((n,i)=>n.startTick<0||n.startTick+n.durationTicks>midi.totalTick||i&&lead[i-1].startTick+lead[i-1].durationTicks>n.startTick))
          throw Error('小節数、旋律の空白または重複を検出しました。採用を停止しました。');
        for(const section of plan.sections)for(let first=section.startMeasure;first<=section.endMeasure;first+=8){
          const last=Math.min(section.endMeasure,first+7);
          phrases.push({first,last,seed:c.seed,chords:sectionChords.slice(first-1,last).join(' '),section:section.id,method:'theme-development'});
        }
        const hook=start=>lead.filter(n=>n.startTick>=start*bar&&n.startTick<(start+2)*bar).map(n=>(n.startTick-start*bar)/midi.ppq);
        const before=leadQuality(projected,span,midi.ppq),after=leadQuality(lead,midi.totalTick,midi.ppq);
        const regular=options.expressive?leadQuality(model.themeSketch(plan,index,motif,{...options,expressive:false}).notes.melody,midi.totalTick,midi.ppq):after;
        const chorus=(plan.sections.find(s=>s.id==='chorus')?.startMeasure||1)-1;
        takes.push({variant,bars:plan.bars,sections:plan.sections,notes,phrases,sectionChords,
          chords:sectionChords.slice(0,8).join(' '),leadProgram:81,revision:result.revision,
          provenance:{model:result.model,revision:result.revision,method:'SkyTNT + NOVA Theme 1',profile:arranged.profile,settings,
            themeSeed:c.seed,variant:c.variant,themeSha256:c.sha256,seed},
          leadQuality:{raw:raw?.length?leadQuality(raw,span,midi.ppq):null,before,monophonic:leadQuality(motif,span,midi.ppq),after,regular,
            chorusHookBeats:hook(chorus),repriseHookBeats:hook(chorus+8)}});
      }
    }
    return takes;
  }
  async function generateSong(id){
    const p=project(id),record=stateFor(p),session=app().state.midiEditor,plan=record.state.newSongPreview;
    if(!plan||record.songGenerating||record.creatingSong||session?.projectId!==id)return;
    record.approval=null;
    record.songGenerated=null;
    record.songCandidates=null;
    const current=()=>project(id)===p&&states.get(id)===record&&app().state.midiEditor===session&&
      record.state.newSongPreview===plan&&JSON.stringify(currentSongDraft())===record.songPreviewInput;
    record.songGenerating=true;
    record.songCancelled=false;
    const started=root.performance?.now?.()??Date.now();
    const timer=root.setInterval?.(()=>{
      const status=root.document?.querySelector('.music-ai-song-elapsed');
      if(status&&app().state.midiEditor===session)status.textContent=Math.floor(((root.performance?.now?.()??Date.now())-started)/1000)+'秒';
    },1000);
    try{
      if(!current())throw Error('新規曲を再Previewしてください。');
      const midi=ui().confirmNewSong(record.state).midiData;
      if(!midi.tracks.some(t=>t.roleAssignment==='melody'))throw Error('編成にmelodyを追加してください。');
      const model=composition(),key=model.parseKey(plan.key||'C'),ticksPerBar=midi.totalTick/plan.bars;
      if(midi.totalTick*60/(midi.ppq*plan.bpm)>480)throw Error('メモリを保護するため1回の生成は8分までです。続きは区間追加で作成してください。');
      if(plan.bpm<30||plan.bpm>300)throw Error('SkyTNTの範囲は30〜300 BPMです。テンポを変更せずに停止しました。');
      const sections=plan.sections.length?plan.sections:[{id:'song',label:'全曲',startMeasure:1,endMeasure:plan.bars}];
      const preChorus=sections.length===2&&sections[0].id==='pre'&&sections[1].id==='chorus';
      const chorusOnly=sections.length===1&&sections[0].id==='chorus';
      const fiveCandidates=chorusOnly||preChorus;
      const animeExcerpt=preChorus&&plan.bars===24&&plan.signature.numerator===4&&plan.signature.denominator===4&&
        sections[0].endMeasure===8;
      const harmony=sections.flatMap(section=>{
        const degrees=section.id==='chorus'&&section.endMeasure-section.startMeasure===7&&key.mode!=='minor'?[1,5,6,4,1,4,2,5]:section.id==='pre'||section.id==='bridge'?[4,6,2,5]:key.mode==='minor'?[1,6,3,7]:[1,5,6,4];
        const majorChorus=preChorus&&section.id==='chorus'&&section.endMeasure-section.startMeasure===15&&key.mode!=='minor';
        const progression=model.chordsForKey(key.label,majorChorus?
          [1,5,6,4,1,4,2,5,1,5,6,3,4,2,5,1]:degrees);
        return Array.from({length:section.endMeasure-section.startMeasure+1},(_,n)=>progression[n%progression.length]);
      });
      const draft=JSON.parse(record.songPreviewInput);
      const expressive=draft.leadMode==='vocal-expressive'&&animeExcerpt;
      const vocalMode=draft.leadMode==='auto'&&/アニメ|歌唱|主題歌|[OE]P\b|ED\b/i.test(draft.brief)||draft.leadMode==='vocal'||draft.leadMode==='vocal-expressive'||draft.leadMode==='auto'&&(animeExcerpt||Boolean(draft.lyrics.trim()));
      const [low,high]=vocalMode?draft.voiceRange.split(':').map(Number):[57,77];
      if(!Number.isInteger(low)||!Number.isInteger(high)||low<40||high>88||high-low<7)
        throw Error('歌唱音域はMIDI 40〜88の範囲で、7半音以上を指定してください。');
      const comparisons=new Map();
      const variants=fiveCandidates?['A','B','C','D','E']:['A','B','C'];
      const takes=variants.map(variant=>({variant,sectionChords:harmony,notes:{melody:[]},bars:plan.bars,chords:harmony.slice(0,4).join(' '),sections,phrases:[],...(animeExcerpt?{leadProgram:81}:{})}));
      const motifs=new Map();
      const requestId=()=>root.crypto.randomUUID();
      const moodSource=record.songPlannerModel?plan.mood:record.songBrief+' '+plan.mood;
      const description=/切な|悲し/.test(moodSource)?'切ない':/明る/.test(moodSource)?'明るい':/優し|静か/.test(moodSource)?'優しい':'';
      const useThemes=draft.method==='theme'||draft.method==='auto'&&plan.signature.numerator===4&&plan.signature.denominator===4&&
        (animeExcerpt||/アニメ|主題歌|(?:OP|ED)\b/i.test(draft.brief)||plan.tracks.some(t=>['synth','guitar'].includes(t.role)));
      if(useThemes){
        if(plan.signature.numerator!==4||plan.signature.denominator!==4)throw Error('この拍子では「SkyTNT 区間ごと」を選んでください。');
        const result=await generateThemes(record,{...plan,sections},draft,midi,variants,description,low,high,current);
        if(!result||record.songCancelled)return;
        record.songCandidates=result;
        record.songGenerated=result[0];
        record.message=`SkyTNT＋主題展開 1 ・ ${plan.bars}小節 ・ ${variants.length}候補。試聴してから採用してください。`;
        return;
      }
      for(const section of sections){
        for(let first=section.startMeasure;first<=section.endMeasure;first+=8){
          if(record.songCancelled)return;
          if(!current())throw Error('作曲入力が変更されました。再Previewしてください。');
          const last=Math.min(first+7,section.endMeasure),startTick=(first-1)*ticksPerBar,endTick=last*ticksPerBar;
          const maxTicks=endTick-startTick;
          const sourceNotes=(motifs.get(section.id==='final'?'chorus':section.id==='verse2'?'verse':'previous')||[])
            .filter(note=>note.startTick+note.durationTicks<=maxTicks);
          const chords=harmony.slice(first-1,last).join(' ');
          const batchCount=fiveCandidates?2:1;
          for(let batch=0;batch<batchCount;batch++){
            record.message=`SkyTNT生成中：${section.label} ${first}〜${last}小節 / ${plan.bars}小節${fiveCandidates?` · 候補 ${batch===0?'A〜C':'D〜E'}`:''}`;
            refresh(p.projectId);
            const id=requestId();
            record.songRequestId=id;
            const result=await app().localGenerationRequest('compose',{requestId:id,seed:72+first*19+batch*1009,events:64,max_ticks:maxTicks,
              bpm:plan.bpm,key:key.label,...plan.signature,pitch_min:low,pitch_max:high,description,chords,...(['ballad','pop'].includes(plan.genre)?{genre:plan.genre}:{}),
              ...(sourceNotes.length?{sourceNotes}:{})});
            record.songRequestId=null;
            if(record.songCancelled)return;
            if(!current())throw Error('作曲入力が変更されました。再Previewしてください。');
            if(result.model!=='skytnt/midi-model-tv2o-medium'||result.synthetic!==false||
              result.candidates?.map(candidate=>candidate.variant).join('')!=='ABC')throw Error('invalid-model-result');
            if(sourceNotes.length&&result.sourceConditioning?.method!=='source-prefix-then-rebase-continuation')throw Error('source-conditioned-result-required');
            const range={startMeasure:first,endMeasure:last,startTick,endTick};
            for(const [index,candidate] of result.candidates.entries()){
              const take=takes[batch*3+index];
              if(!take)break;
              const bytes=Uint8Array.from(root.atob(candidate.midiBase64),char=>char.charCodeAt(0));
              const raw=model.midiCandidate(bytes,{size:bytes.length,name:`SkyTNT-${candidate.variant}.mid`},{range,key:key.label},index).importedMidi.notes;
              let phrase=generatedLeadNotes(raw);
              if(animeExcerpt){
                const chorusHook=take.notes.melody.filter(note=>note.startTick>=8*ticksPerBar&&note.startTick<10*ticksPerBar)
                  .map(note=>({...note,startTick:note.startTick-8*ticksPerBar}));
                const chordRows=model.ensembleChords(chords);
                if(vocalMode){
                  const comparison=comparisons.get(take.variant)||{raw:[],previous:[],regular:[]};
                  const offsetNotes=notes=>notes.map(note=>({...note,startTick:note.startTick+startTick}));
                  const oldHook=comparison.previous.filter(note=>note.startTick>=8*ticksPerBar&&note.startTick<10*ticksPerBar)
                    .map(note=>({...note,startTick:note.startTick-8*ticksPerBar}));
                  const oldShape=shapeAnimeLead(phrase,first,chordRows,midi.ppq,oldHook).filter(note=>note.durationTicks>0);
                  comparison.raw.push(...offsetNotes(raw));
                  comparison.previous.push(...offsetNotes(vocalPhrase(oldShape,chordRows,key,midi.ppq,ticksPerBar,low,high,comparison.previous.at(-1)?.pitch)));
                  comparisons.set(take.variant,comparison);
                  if(expressive){
                    const regularHook=first===17?comparison.regular.filter(note=>note.startTick>=8*ticksPerBar&&note.startTick<10*ticksPerBar)
                      .map(note=>({...note,startTick:note.startTick-8*ticksPerBar})):[];
                    const regular=animeVocalPhrase(phrase,chordRows,key,midi.ppq,low,high,first,comparison.regular.at(-1),regularHook);
                    comparison.regular.push(...offsetNotes(regular));
                  }
                  const previous=take.notes.melody.at(-1);
                  phrase=animeVocalPhrase(phrase,chordRows,key,midi.ppq,low,high,first,previous,first===17?chorusHook:[],expressive?raw:undefined);
                }else{
                  phrase=shapeAnimeLead(phrase,first,chordRows,midi.ppq,chorusHook).filter(note=>note.durationTicks>0);
                }
              }else if(vocalMode){
                const lastLead=take.notes.melody.at(-1);
                const chordRows=model.ensembleChords(chords);
                phrase=vocalPhrase(phrase,chordRows,key,midi.ppq,ticksPerBar,low,high,lastLead?.pitch);
              }
              if(!phrase.length)throw Error('生成フレーズに有効な音符がありません。');
              const offset=phrase[0].startTick;
              if(batch===0&&index===0){
                const motif=phrase.slice(0,6).map(note=>({...note,startTick:note.startTick-offset}));
                motifs.set('previous',motif);
                if(first===section.startMeasure)motifs.set(section.id,motif);
              }
              take.notes.melody.push(...phrase.map(note=>({...note,startTick:note.startTick+startTick,
                velocity:preChorus?Math.min(127,Math.max(1,note.velocity+
                  (section.id==='pre'?-9:first===section.startMeasure?5:10))):note.velocity})));
              take.revision=result.revision;
              take.phrases.push({first,last,seed:candidate.seed,chords,conditioned:sourceNotes.length>0});
            }
          }
        }
      }
      for(const take of takes){
        if(vocalMode)take.notes.melody=joinVocalPhrases(take.notes.melody,midi.ppq,expressive?midi.ppq/4:undefined);
        if(expressive){
          take.notes.melody=voiceAnimeExcerpt(take.notes.melody,model.ensembleChords(harmony.join(' ')),key,midi.ppq,low,high);
        }
        const comparison=comparisons.get(take.variant);
        if(comparison){
          const previous=joinVocalPhrases(comparison.previous,midi.ppq);
          const measure=notes=>leadQuality(notes,midi.totalTick,midi.ppq);
          const hookRhythm=first=>take.notes.melody.filter(note=>note.startTick>=first*ticksPerBar&&note.startTick<(first+2)*ticksPerBar)
            .map(note=>(note.startTick-first*ticksPerBar)/midi.ppq);
          take.leadQuality={raw:measure(comparison.raw),before:measure(previous),after:measure(take.notes.melody),
            chorusHookBeats:hookRhythm(8),repriseHookBeats:hookRhythm(16),
            ...(expressive?{regular:measure(joinVocalPhrases(comparison.regular,midi.ppq))}:{})};
        }
        const score={midiData:{...midi,tracks:midi.tracks.map(track=>track.roleAssignment==='melody'?{...track,notes:take.notes.melody}:{...track})}};
        for(const section of sections){
          const {startMeasure,endMeasure,id}=section;
          const range={startMeasure,endMeasure,startTick:(startMeasure-1)*ticksPerBar,endTick:endMeasure*ticksPerBar};
          const density=['intro','outro','verse'].includes(id)?'sparse':['chorus','final'].includes(id)?'rich':'normal';
          const arrangement={variant:take.variant==='D'?'B':take.variant==='E'?'C':take.variant,ensemble:{chords:harmony.slice(startMeasure-1,endMeasure).join(' '),section:{range,density}}};
          for(const {roleAssignment:role,id:trackId} of midi.tracks){
            if(role==='drums'){
              const notes=Array.from({length:endMeasure-startMeasure+1},(_,n)=>{
                const bar=startMeasure+n;
                const performance=animeExcerpt&&bar===16?{...arrangement,ensemble:{...arrangement.ensemble,section:{...arrangement.ensemble.section,range:{...range,endMeasure:bar}}}}:arrangement;
                const events=model.drumPerformance(performance,score,core(),bar);
                if(animeExcerpt&&[9,17,24].includes(bar))events.push({
                  pitch:49,startTick:(bar-1)*ticksPerBar,durationTicks:midi.ppq,velocity:bar===9?97:85,
                });
                return events;
              }).flat().sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);
              (take.notes[role]||=[]).push(...notes.map(note=>preChorus&&id==='pre'?
                {...note,velocity:Math.max(1,note.velocity-12)}:note));
            }else if(['piano','bass','strings'].includes(role)){
              // The existing voicer accepts 256 characters per progression.
              for(let first=startMeasure;first<=endMeasure;first+=8){
                const last=Math.min(endMeasure,first+7),span={startMeasure:first,endMeasure:last,startTick:(first-1)*ticksPerBar,endTick:last*ticksPerBar};
                const sectionProfile=animeExcerpt?{...arrangement.ensemble.section,targets:{[role]:trackId}}:arrangement.ensemble.section;
                const part={...arrangement,ensemble:{...arrangement.ensemble,section:sectionProfile,
                  chords:harmony.slice(first-1,last).join(' ')}};
                if(animeExcerpt)core().getTrackById(score.midiData.tracks,trackId).notes=take.notes[role]||[];
                const notes=model.chordEnsembleNotes(part,{range:span},score,core(),role);
                (take.notes[role]||=[]).push(...notes.map(note=>({...note,startTick:note.startTick+span.startTick})));
              }
            }
          }
        }
      }
      record.songCandidates=takes;
      record.songGenerated=takes[0];
      record.message='旋律と伴奏を生成しました。試聴してから新規作成を承認できます。';
    }catch(error){if(!record.songCancelled)record.message=`新曲生成: ${error.message}`}
    finally{root.clearInterval?.(timer);record.songGenerating=false;record.songRequestId=null;if(states.get(id)===record&&app().state.midiEditor===session)refresh(id);}
  }
  async function cancelGeneratedSong(id){
    const record=states.get(id);
    if(!record?.songGenerating)return;
    record.songCancelled=true;
    record.message='全曲生成を取り消しました。';
    if(record.songRequestId){
      try{await app().localGenerationRequest('cancel-compose',{requestId:record.songRequestId});}
      catch(error){record.message=`取消要求：${error.message}`;}
    }
    refresh(id);
  }
  function chooseGeneratedSong(id,variant){
    const record=states.get(id),take=record?.songCandidates?.find(candidate=>candidate.variant===variant);
    if(!take||JSON.stringify(currentSongDraft())!==record.songPreviewInput)return;
    app().editorStopCandidateAudition();
    record.songGenerated=take;
    record.approval=null;
    refresh(id);
  }
  async function listenGeneratedSong(id){
    const record=stateFor(project(id));
    try{
      if(!record.songGenerated||JSON.stringify(currentSongDraft())!==record.songPreviewInput)throw Error('新曲を再Previewしてください。');
      const midi=generatedSong(record).midiData;
      const scope=value('#aiSongAuditionPhrase');
      const phrase=record.songGenerated.phrases[Number(scope)];
      const fullSong=scope==='all'||!phrase;
      const barTicks=midi.totalTick/record.state.newSongPreview.bars;
      record.songAuditionTracks=value('#aiSongAuditionTracks')==='lead'?'lead':'all';
      record.songTrackLevels=midi.tracks.map((_,index)=>Math.max(0,Math.min(100,Number(value('#aiSongTrackLevel'+index)||100))));
      const tracks=midi.tracks.flatMap((track,index)=>{
        const level=record.songTrackLevels[index];
        if(!level||record.songAuditionTracks==='lead'&&track.roleAssignment!=='melody')return [];
        return [{...track,notes:track.notes.map(note=>({...note,velocity:Math.max(1,Math.round(note.velocity*level/100))}))}];
      });
      const result=await app().editorAuditionCandidate({tracks,fullSong,transport:{
        startTick:fullSong?0:(phrase.first-1)*barTicks,endTick:fullSong?midi.totalTick:phrase.last*barTicks,
        ppq:midi.ppq,bpm:midi.tempo,tempoMap:midi.tempoMap}});
      record.message=result.ok?(record.songAuditionTracks==='lead'?'生成した旋律を単体で試聴中です。':'生成した旋律と伴奏を試聴中です。'):result.reason;
    }catch(error){record.message=error.message}
    refresh(id);
  }
  function stopGeneratedSong(id){
    app().editorStopCandidateAudition();
    const record=states.get(id);
    if(record){record.message='試聴を停止しました。';refresh(id)}
  }
  async function confirmSong(id,approved){
    if(approved!==executionKey)return;
    const record=stateFor(project(id)),sourceSession=app().state.midiEditor;
    record.creatingSong=true;
    try{
      const made=generatedSong(record),created=await app().createAIProject(made);
      app().editorStopCandidateAudition();
      record.state.newSongPreview=null;
      if(app().state.midiEditor===sourceSession&&project(created.projectId))app().openMidiEditor(created.projectId);
    }catch(error){record.message=`新規作成拒否: ${error.message}`}
    finally{record.creatingSong=false;refresh(id)}
  }
  async function importMidiCandidates(id,input,modelResult=null){
    const files=Array.from(input?.files||[]);if(input)input.value='';if(!files.length)return;
    app()?.editorStopCandidateAudition?.();const p=project(id),record=stateFor(p),session=app().state.midiEditor;
    const token={};record.midiImportToken=token;
    const midiSignature=JSON.stringify(session.midiData),workspaceSignature=JSON.stringify(record.state.workspace),trackId=core().currentTrackId(session),rangeSignature=JSON.stringify(session.editRange);
    const current=()=>project(id)===p&&states.get(id)===record&&app()?.state.midiEditor===session&&record.midiImportToken===token&&JSON.stringify(session.midiData)===midiSignature&&JSON.stringify(record.state.workspace)===workspaceSignature&&core().currentTrackId(session)===trackId&&JSON.stringify(session.editRange)===rangeSignature;
    try{
      if(files.length>3||files.some(f=>f.size>1048576)||files.reduce((n,f)=>n+f.size,0)>3145728)throw Error('1 MB以下のMIDIを1〜3個選んでください。');
      const explicitRange=modelResult?.remake?.source.range;
      const context=composition().createContext(p,session,core(),explicitRange?.unit==='ticks'?explicitRange:undefined),values=[];
      for(let i=0;i<files.length;i++){
        const bytes=await files[i].arrayBuffer();if(!current())return;
        let v=composition().midiCandidate(bytes,files[i],context,i,session.midiData.ppq);
        if(modelResult?.remake?.melodySection){v.melodySection=clone(modelResult.remake.melodySection);v.summary+=` / ${v.melodySection.name}`;}
        if(modelResult?.remake?.harmony)v=composition().fitReplacementHarmony(v,modelResult.remake.harmony,modelResult.remake.pitchRange);
        if(modelResult?.remake)v=modelResult.remake.mode==='ensemble'?composition().bindEnsemble(v,modelResult.remake.source,modelResult.remake.chords||'',modelResult.remake.section||null):composition().bindRemake(v,modelResult.remake.source,modelResult.remake.mode,modelResult.remake.amount,modelResult.remake.destinationTrackId,modelResult.remake.newTrack);
        const bundle=materializer().createPreview(session,core(),{candidateId:v.variant,value:v},{project:p});
        materializer().auditionPlan(session,core(),bundle,null);
        if(modelResult){const source=modelResult.candidates[i];v.modelGeneration={model:modelResult.model,revision:modelResult.revision,seed:source.seed,...(source.samplingTrace?{sampling:{requestedSeed:source.requestedSeed,attempts:source.samplingAttempts,trace:clone(source.samplingTrace),performance:clone(source.performance||{})}}:{}),constraints:clone(source.constraints||{}),adjustedNotes:source.adjustedNotes||0};v.summary+=` / ${source.constraints?.description||''} ${source.constraints?.genre||''} ${(source.constraints?.chords||[]).join(' → ')} / ${source.constraints?.style||'balanced'} / ${source.constraints?.key||'Key自由'} / ${source.constraints?.pitchMin??48}–${source.constraints?.pitchMax??84} / ${v.importedMidi.notes.length}音 / 補正${source.adjustedNotes||0}音`;}
        if(v.replacementHarmony)v.summary+=` / キー・コード区間 ${v.replacementHarmony.windows.length} / 音高補正 ${v.replacementHarmony.adjusted}音`;
        values.push(v);
      }
      if(!current())return;
      touch(id);ui().createCandidates(record.state,'melody',{range:clone(context.range.unit==='ticks'?context.range:session.editRange),music:{key:context.key,mode:context.mode,source:'imported-midi-output'}},values,{adapter:'local-midi-output-import-v1',reason:'User supplied MIDI output; model and license origin unverified'});
      record.candidatePreview=null;record.candidateSelections={};record.familyPreview=null;record.familyApplyPlan=null;record.familyApplyPreflight=null;record.arrangementReferencePreview=null;record.lyricsMelodyChoices=null;record.lyricsMelodyPreview=null;
      record.message=`MIDI候補${values.length}個を読み込みました。Preview→Listen→Applyで採用できます。${modelResult?.remake?'選択Track・範囲の操作内容を確認してください。':'既存音符は保持します。'}`;
    }catch(error){if(current())record.message=`MIDI候補Import拒否: ${error.message}`}
    finally{if(states.get(id)===record&&record.midiImportToken===token){record.midiImportToken=null;if(project(id)===p&&app()?.state.midiEditor===session)refresh(id)}}
  }
  function deleteRemake(id){
    const p=project(id),record=stateFor(p),session=app().state.midiEditor;
    try{
      const source=composition().remakeSource(session,core(),{operation:'delete'}),v=composition().bindRemake(null,source,'delete',100);
      const preview=materializer().createPreview(session,core(),{candidateId:'A',value:v},{project:p});
      materializer().auditionPlan(session,core(),preview,null);
      touch(id);ui().createCandidates(record.state,'melody',{range:clone(session.editRange)},[v],{adapter:'structured-midi-delete-v1',reason:'Explicit selected-track deletion, deterministic; no model inference'});
      record.candidatePreview=null;record.candidateSelections={};record.familyPreview=null;record.familyApplyPlan=null;record.familyApplyPreflight=null;record.message='削除候補を作成しました。対象Track・範囲・削除数をPreviewで確認してApplyしてください。';
    }catch(error){record.message=`削除候補: ${error.message}`}refresh(id);
  }
  function generateCandidates(id){app()?.editorStopCandidateAudition?.();const record=touch(id),kind=value('#aiCandidateKind')||'melody',p=project(id),session=app().state.midiEditor;try{const generation=captureGeneration(id,true),values=candidateValuesForProject(kind,p,session,generation),context=composition().createContext(p,session,core());ui().createCandidates(record.state,kind,{range:clone(session.editRange),music:{key:context.key,mode:context.mode,source:context.source}},values,{adapter:'deterministic-composition-v1',reason:'local deterministic composition candidate'});record.arrangementReferencePreview=null;record.lyricsMelodyChoices=null;record.lyricsMelodyPreview=null;record.candidatePreview=null;record.candidateSelections={};record.message='A/B/C候補を作成しました。原本は変更していません。'}catch(error){record.message=`候補生成拒否: ${error.message}`}refresh(id)}
  function generateFamilyCandidates(id){app()?.editorStopCandidateAudition?.();const record=touch(id),p=project(id),session=app().state.midiEditor;try{if(!familyPreview())throw Error('family-preview-unavailable');const generation=captureGeneration(id,true),context={...composition().createContext(p,session,core()),...(generation?{generation}:{})};let firstSet=null;for(const kind of familyPreview().KINDS){const set=ui().createCandidates(record.state,kind,{range:clone(session.editRange),music:{key:context.key,mode:context.mode,source:context.source}},composition().candidateValues(kind,context),{adapter:'deterministic-family-v1',reason:'linked local deterministic candidate family'});if(kind==='melody')firstSet=set}if(firstSet)record.state.activeCandidateSetId=firstSet.setId;record.arrangementReferencePreview=null;record.lyricsMelodyChoices=null;record.lyricsMelodyPreview=null;record.candidatePreview=null;record.candidateSelections={};record.familyPreview=null;record.familyApplyPlan=null;record.familyApplyPreflight=null;record.message='Family A/B/Cを生成しました。まだ原本は変更していません。'}catch(error){record.message=`Family生成拒否: ${error.message}`}refresh(id)}
  function previewFamily(id,variant){const record=stateFor(project(id)),p=project(id),session=app().state.midiEditor;try{if(!familyPreview())throw Error('family-preview-unavailable');record.familyApplyPlan=null;record.familyApplyPreflight=null;record.familyPreview=familyPreview().createFamilyPreview(record.state.workspace,variant,session,core(),p,{composition:composition(),materializer:materializer()});record.message=`Family ${variant}をまとめてPreviewしました。原本は変更していません。`}catch(error){record.familyPreview=null;record.message=`Family Preview拒否: ${error.message}`}refresh(id)}
  function selectFamilyComponents(id){const record=stateFor(project(id));record.familyKinds=[...root.document.querySelectorAll('input[name="musicAIFamilyComponent"]:checked')].map(input=>input.value);const from=value('#aiFamilyFrom').trim(),to=value('#aiFamilyTo').trim();record.familyMetadataOnly=root.document.querySelector('#aiFamilyMetadataOnly')?.checked===true;record.familyProjectSections=root.document.querySelector('#aiFamilyProjectSections')?.checked===true;record.familyRangeInput={from,to};record.familyRange=from&&to?{startMeasure:Number(from),endMeasure:Number(to)}:null;record.familyApplyPlan=null;record.familyApplyPreflight=null;refresh(id)}
  function familySelection(record){const raw=record.familyRangeInput;if(!raw||(!raw.from&&!raw.to))return null;const startMeasure=Number(raw.from),endMeasure=Number(raw.to);if(!raw.from||!raw.to||!Number.isInteger(startMeasure)||!Number.isInteger(endMeasure)||startMeasure<1||endMeasure<startMeasure)throw Error('invalid-family-selection');return{startMeasure,endMeasure}}
  function createFamilyApplyPlan(id){const record=stateFor(project(id)),p=project(id),session=app().state.midiEditor;try{if(!record.familyPreview)throw Error('family-preview-required');if(!familyApply())throw Error('family-apply-unavailable');record.projectId=id;record.familyApplyPlan=familyApply().createPlan(record.state.workspace,record.familyPreview.variant,p,session,core(),{kinds:record.familyKinds||familyApply().DEFAULT_KINDS,measureRange:familySelection(record),metadataOnly:record.familyMetadataOnly===true,applyProjectSections:record.familyProjectSections===true});record.familyApplyPreflight=null;record.message='Family Apply Planを作成しました。まだ原本は変更していません。'}catch(error){record.familyApplyPlan=null;record.familyApplyPreflight=null;record.message=`Family Apply Plan拒否: ${error.message}`}refresh(id)}
  function preflightFamilyApply(id){const record=stateFor(project(id)),p=project(id),session=app().state.midiEditor;try{if(!record.familyApplyPlan)throw Error('family-apply-plan-required');record.familyApplyPreflight=familyApply().simulate(record.familyApplyPlan,record.state.workspace,p,session,core());record.message=record.familyApplyPreflight.ok?'Preflight PASS。Confirm前なので原本は変更していません。':`Preflight BLOCKED: ${record.familyApplyPreflight.errors.join(', ')}`}catch(error){record.familyApplyPreflight={ok:false,errors:[error.message],mutates:false};record.message=`Preflight拒否: ${error.message}`}refresh(id)}
  function confirmFamilyApply(id,key){const record=touch(id),p=project(id),session=app().state.midiEditor;try{if(key!==executionKey)throw Error('実行前の承認が必要です。');if(!record.familyApplyPlan||!record.familyApplyPreflight?.ok)throw Error('family-preflight-required');const result=familyApply().applyPlan(record.familyApplyPlan,record.state.workspace,p,session,core());if(!result.applied)throw Error(result.errors?.join(', ')||result.reason||'family-apply-rejected');record.familyApplyPlan=null;record.familyApplyPreflight=null;record.familyPreview=null;record.message=`Family ${result.variant}をatomic Applyしました。Undo単位 ${result.undoUnits}。`;app().repaintEditor()}catch(error){record.message=`Family Apply拒否: ${error.message}`;refresh(id)}}
  function cancelFamilyApply(id){const record=stateFor(project(id));record.familyApplyPlan=null;record.familyApplyPreflight=null;record.message='Family Apply Planを取消しました。原本は変更していません。';refresh(id)}
  function arrangementReferenceHtml(record,candidate,session){
    const saved=record.arrangementReferencePreview;if(!saved||saved.candidateId!==candidate.candidateId)return'';
    const current=saved.workspaceSignature===JSON.stringify(record.state.workspace)&&saved.midiSignature===JSON.stringify(session.midiData)&&saved.setId===activeCandidateSet(record)?.setId;
    return`<section class="music-ai-status"><p>${current?'Arrangement references（編成参照）':'参照が変更されました。再確認してください。'}</p>${current?`<ul>${composition().arrangementReferenceRows(saved.preview).map(row=>`<li>${esc(row)}</li>`).join('')}</ul>${saved.preview.trackTargets?`<label>Destination候補（既存Role / Track）<select id="aiDestinationChoice${candidate.candidateId}" onchange="MusicStudioAIAssistantPanel.clearArrangementDestination('${esc(record.state.workspace.projectId)}')"><option value="">明示選択してください</option>${saved.preview.trackTargets.map((item,index)=>`<option value="${index+1}"${saved.destinationChoice===index+1?' selected':''}>${esc(item.role)} / ${esc(item.trackId)}</option>`).join('')}</select></label><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.inspectArrangementDestination('${esc(record.state.workspace.projectId)}','${candidate.candidateId}')">Destination identityを確認</button>`:''}`:''}<button class="music-secondary" onclick="MusicStudioAIAssistantPanel.cancelArrangementReference('${esc(record.state.workspace.projectId)}')">編成参照取消</button></section>`;
  }
  function clearArrangementDestination(id){
    const record=stateFor(project(id)),saved=record.arrangementReferencePreview,verified=!!saved?.preview.destinationInspection;
    if(saved){delete saved.preview.destinationInspection;delete saved.destinationChoice}
    if(verified)record.message='Destination選択・範囲が変更されました。再確認してください。';
    // Keep the DOM choice, but immediately remove the previously verified output.
    const panel=root.document?.querySelector?.('.music-ai-panel');
    if(verified&&panel?.querySelector){const status=panel.querySelector('.music-ai-candidate-status');if(status)status.textContent=record.message}
    if(panel?.querySelectorAll)for(const row of panel.querySelectorAll('li'))if(row.textContent.startsWith('Explicit destination identity verified:'))row.remove();
  }
  function inspectArrangementDestination(id,candidateId){
    const record=stateFor(project(id)),session=app().state.midiEditor,saved=record.arrangementReferencePreview;
    try{
      if(!saved||!saved.preview.trackTargets||saved.candidateId!==candidateId)throw Error('arrangement-track-inspection-required');
      delete saved.preview.destinationInspection;delete saved.destinationChoice;
      const selection=candidateSelection(candidateId),set=activeCandidateSet(record);
      if(saved.workspaceSignature!==JSON.stringify(record.state.workspace)||saved.midiSignature!==JSON.stringify(session.midiData)||saved.setId!==set?.setId||saved.preview.timeline.range.startMeasure!==selection?.startMeasure||saved.preview.timeline.range.endMeasure!==selection?.endMeasure)throw Error('stale-arrangement-destination');
      const text=value('#aiDestinationChoice'+candidateId),choice=Number(text);
      if(!/^[1-9][0-9]*$/.test(text)||!Number.isSafeInteger(choice)||choice>saved.preview.trackTargets.length)throw Error('explicit-arrangement-destination-required');
      const candidates=set.candidates.filter(item=>item.candidateId===candidateId);
      if(candidates.length!==1)throw Error('arrangement-candidate-required');
      saved.preview=composition().arrangementDestinationPreview(candidates[0].value,record.state.workspace,session,core(),saved.preview.trackTargets[choice-1],selection);saved.destinationChoice=choice;
      record.message='Destination identityを明示確認しました。読み取り専用です。';
    }catch(error){record.message=`Destination確認拒否: ${error.message}`;record.arrangementReferencePreview=null}
    refresh(id);
  }
  function inspectArrangementTracks(id,candidateId){return inspectArrangementReference(id,candidateId,true)}
  function inspectArrangementReference(id,candidateId,inspectTracks=false){
    const record=stateFor(project(id)),session=app().state.midiEditor,set=activeCandidateSet(record);record.arrangementReferencePreview=null;
    try{
      const candidates=set?.candidates.filter(item=>item.candidateId===candidateId)||[];
      if(set?.kind!=='arrangement'||candidates.length!==1)throw Error('arrangement-candidate-required');
      const selection=candidateSelection(candidateId),preview=composition()[inspectTracks?'arrangementTrackPreview':'arrangementReferencePreview'](candidates[0].value,record.state.workspace,session,core(),selection);
      (record.candidateSelections||(record.candidateSelections={}))[candidateId]=selection;
      record.arrangementReferencePreview={candidateId,setId:set.setId,preview,workspaceSignature:JSON.stringify(record.state.workspace),midiSignature:JSON.stringify(session.midiData)};record.message='編成参照のidentityを確認しました。楽器・演奏内容は未生成です。';
    }catch(error){record.message=`編成参照拒否: ${error.message}`}
    refresh(id);
  }
  function cancelArrangementReference(id){const record=stateFor(project(id));record.arrangementReferencePreview=null;record.message='編成参照Previewを取り消しました。';refresh(id)}
  function lyricsReferenceCurrent(record,saved,session){return saved.workspaceSignature===JSON.stringify(record.state.workspace)&&saved.midiSignature===JSON.stringify(session.midiData)&&saved.lyricsSetId===activeCandidateSet(record)?.setId}
  function lyricsMelodyChoicesHtml(record,candidate,session){
    const saved=record.lyricsMelodyChoices;if(!saved||saved.candidateId!==candidate.candidateId)return'';
    if(!lyricsReferenceCurrent(record,saved,session))return`<p class="music-ai-status">参照候補が変更されました。候補を再表示してください。</p><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.cancelLyricsMelody('${esc(record.state.workspace.projectId)}')">参照候補取消</button>`;
    return`<section class="music-ai-status"><label>Melody reference（参照候補）<select id="aiMelodyChoice${candidate.candidateId}" onchange="MusicStudioAIAssistantPanel.clearLyricsMelodyChoice('${esc(record.state.workspace.projectId)}','${candidate.candidateId}')"><option value="">選択してください</option>${saved.choices.choices.map((choice,index)=>`<option value="${choice.setIndex}:${choice.candidateIndex}" ${choice.error?'disabled':''} ${saved.selectedChoice===`${choice.setIndex}:${choice.candidateIndex}`?'selected':''}>${esc(`${index+1} / ${choice.setId} / ${choice.candidateId} / ${choice.summary} / ${choice.error||choice.status}`)}</option>`).join('')}</select></label><small>この選択は参照Previewのみ。歌詞や音符の割付・採用記録は変更しません。</small><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.inspectSelectedLyricsMelody('${esc(record.state.workspace.projectId)}','${candidate.candidateId}')">選択したMelody参照を確認</button><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.cancelLyricsMelody('${esc(record.state.workspace.projectId)}')">参照候補取消</button></section>`;
  }
  function listLyricsMelody(id,candidateId){
    const record=stateFor(project(id)),session=app().state.midiEditor,set=activeCandidateSet(record);record.lyricsMelodyPreview=null;record.arrangementReferencePreview=null;record.lyricsMelodyChoices=null;
    try{
      const candidate=set?.candidates.find(item=>item.candidateId===candidateId);if(set?.kind!=='lyrics-structure'||!candidate)throw Error('lyrics-candidate-required');
      const selection=candidateSelection(candidateId),choices=composition().lyricsMelodyReferenceChoices(candidate.value,record.state.workspace,session,core(),selection);
      (record.candidateSelections||(record.candidateSelections={}))[candidateId]=selection;
      record.lyricsMelodyChoices={candidateId,lyricsSetId:set.setId,choices,workspaceSignature:JSON.stringify(record.state.workspace),midiSignature:JSON.stringify(session.midiData)};record.message='参照候補を表示しました。明示的に選択して確認してください。';
    }catch(error){record.message=`Melody参照候補表示拒否: ${error.message}`}refresh(id);
  }
  function clearLyricsMelodyChoice(id,candidateId){const record=stateFor(project(id));record.lyricsMelodyPreview=null;if(record.lyricsMelodyChoices)record.lyricsMelodyChoices.selectedChoice=value(`#aiMelodyChoice${candidateId}`);record.message='選択した候補は確認前です。';refresh(id)}
  function inspectSelectedLyricsMelody(id,candidateId){
    const record=stateFor(project(id)),session=app().state.midiEditor,saved=record.lyricsMelodyChoices;record.lyricsMelodyPreview=null;
    try{
      if(!saved||saved.candidateId!==candidateId)throw Error('lyrics-melody-choices-required');
      if(!lyricsReferenceCurrent(record,saved,session))throw Error('stale-lyrics-melody-choice');
      const chosen=value(`#aiMelodyChoice${candidateId}`),choice=saved.choices.choices.find(item=>`${item.setIndex}:${item.candidateIndex}`===chosen);
      if(!choice)throw Error('explicit-lyrics-melody-choice-required');saved.selectedChoice=chosen;if(choice.error)throw Error(choice.error);
      inspectLyricsMelody(id,candidateId,{setIndex:choice.setIndex,candidateIndex:choice.candidateIndex,workspaceSignature:saved.workspaceSignature});return;
    }catch(error){record.message=`Melody参照選択拒否: ${error.message}`}refresh(id);
  }
  function lyricsMelodyHtml(record,candidate,session){
    const saved=record.lyricsMelodyPreview;if(!saved||saved.candidateId!==candidate.candidateId)return'';
    if(!lyricsReferenceCurrent(record,saved,session))return'<p class="music-ai-status">参照が変更されました。Melody参照を再確認してください。</p>';
    return`<section class="music-ai-status"><ul>${composition().lyricsMelodyReferenceRows(saved.preview).map(row=>`<li>${esc(row)}</li>`).join('')}</ul><button class="music-secondary" onclick="MusicStudioAIAssistantPanel.cancelLyricsMelody('${esc(record.state.workspace.projectId)}')">参照Preview取消</button></section>`;
  }
  function inspectLyricsMelody(id,candidateId,explicit=null){
    const record=stateFor(project(id)),session=app().state.midiEditor,set=activeCandidateSet(record);
    record.lyricsMelodyPreview=null;
    try{
      const candidate=set?.candidates.find(item=>item.candidateId===candidateId);if(set?.kind!=='lyrics-structure'||!candidate)throw Error('lyrics-candidate-required');
      const selection=candidateSelection(candidateId),preview=composition().lyricsMelodyReferencePreview(candidate.value,record.state.workspace,session,core(),selection,explicit);
      (record.candidateSelections||(record.candidateSelections={}))[candidateId]=selection;
      record.lyricsMelodyPreview={candidateId,lyricsSetId:set.setId,preview,workspaceSignature:JSON.stringify(record.state.workspace),midiSignature:JSON.stringify(session.midiData)};record.message='Melody参照を確認しました。音符割付は未実行です。';
    }catch(error){record.message=`Melody参照確認拒否: ${error.message}`}
    refresh(id);
  }
  function cancelLyricsMelody(id){const record=stateFor(project(id));record.arrangementReferencePreview=null;record.lyricsMelodyChoices=null;record.lyricsMelodyPreview=null;record.message='参照Previewを取り消しました。';refresh(id)}
  function rememberCandidatePreview(record,session,set,candidate,bundle,selection){
    record.approval=null;
    (record.candidateSelections||(record.candidateSelections={}))[candidate.candidateId]=selection;
    record.candidatePreview=bundle;
    record.candidateApplySource={session,setId:set.setId,midi:JSON.stringify(session.midiData),selection:JSON.stringify(selection),candidate:JSON.stringify(candidate)};
  }
  function previewCandidate(id,candidateId){app()?.editorStopCandidateAudition?.();const p=project(id),record=stateFor(p),session=app().state.midiEditor,set=activeCandidateSet(record),candidate=set?.candidates.find(item=>item.candidateId===candidateId);try{if(!candidate)throw Error('candidate-required');const selection=candidateSelection(candidateId);(record.candidateSelections||(record.candidateSelections={}))[candidateId]=selection;if(!materializer())throw Error('candidate-preview-unavailable');const context=composition().createContext(p,session,core());const bundle=materializer().createPreview(session,core(),candidate,{project:p,context,measureRange:candidate.value.ensemble||['section','lyrics-structure','arrangement'].includes(set.kind)?selection:null});rememberCandidatePreview(record,session,set,candidate,bundle,selection);record.message=candidatePreviewText(record.candidatePreview)}catch(error){record.message=`候補Preview拒否: ${error.message}`;record.arrangementReferencePreview=null;record.lyricsMelodyChoices=null;record.lyricsMelodyPreview=null;record.candidatePreview=null}refresh(id)}
  async function auditionCandidate(id,candidateId,source='candidate'){
    const p=project(id),record=stateFor(p),bundle=record.candidatePreview,session=app().state.midiEditor;
    const generation=record.auditionGeneration=(record.auditionGeneration||0)+1;
    const current=()=>states.get(id)===record&&project(id)===p&&app()?.state.midiEditor===session&&record.candidatePreview===bundle&&record.auditionGeneration===generation;
    try{
      if(!bundle||bundle.candidateId!==candidateId)throw Error('candidate-preview-required');
      const selection=candidateSelection(candidateId);
      if(bundle.value?.ensemble&&record.candidateApplySource?.selection!==JSON.stringify(selection))throw Error('試聴範囲が変わりました。再Previewしてください。');
      (record.candidateSelections||(record.candidateSelections={}))[candidateId]=selection;
      const plan=materializer().auditionPlan(session,core(),bundle,selection,{source});
      if(plan.silent){app().editorStopCandidateAudition();record.message=source==='original'?'Original（元MIDI）の選択範囲は無音です。':'この候補の選択範囲は無音です。削除対象を確認してApplyできます。';refresh(id);return;}
      const result=await app().editorAuditionCandidate(plan,session);
      if(!current())return;
      record.message=result.ok?(source==='original'?'Original（元MIDI）を同じ小節範囲・テンポで試聴中。MIDI原本は変更していません。':`候補${candidateId}を試聴中。MIDI原本は変更していません。`):`試聴停止: ${result.reason}`;
    }catch(error){if(!current())return;record.message=`候補試聴拒否: ${error.message}`}
    if(current())refresh(id);
  }
  function stageCandidateAdoption(id,record,candidateId){
    const {p,session}=approvalContext(id),bundle=record.candidatePreview,source=record.candidateApplySource;
    const selection=candidateSelection(candidateId),set=activeCandidateSet(record),candidate=set?.candidates.find(item=>item.candidateId===candidateId);
    if(!bundle||bundle.candidateId!==candidateId||!source)throw Error('candidate-preview-required');
    if(source.session!==session||source.setId!==set?.setId||source.selection!==JSON.stringify(selection)
      ||source.candidate!==JSON.stringify(candidate))throw Error('候補の対象・内容が変わりました。再Previewしてください。');
    if(candidate?.value.harmonyFollow&&candidate.value.harmonyFollow.reviewSignature!==JSON.stringify(record.state.workspace.harmonyReview?.rows||[]))throw Error('確定コードが変わりました。追従候補を作り直してください。');
    if(source.midi!==JSON.stringify(session.midiData))throw Error(bundle.kind==='continuation'
      ?'stale-continuation-source-preview':'MIDIが変わりました。候補を再Previewしてください。');
    const staged=clone(session);
    if(staged.coordinatedTimeline)core().enableCoordinatedTimeline(staged);
    if(core().currentTrackId(staged)!==bundle.targetTrackId)core().selectTrackById(staged,bundle.targetTrackId);
    const applied=materializer().applyPreview(staged,core(),bundle,selection);
    return {p,session,selection,set,candidate,staged,applied};
  }
  function arrangementWavPlan(id,record,candidateId){
    const staged=stageCandidateAdoption(id,record,candidateId);
    if(!staged.candidate.value.ensemble)throw Error('実生成の編曲候補をPreviewしてください。');
    const previous=new Map(staged.session.midiData.tracks.map(track=>[track.id,JSON.stringify(track)]));
    const midi=staged.staged.midiData;
    const trackIds=midi.tracks.filter(track=>previous.get(track.id)!==JSON.stringify(track)).map(track=>track.id);
    if(!trackIds.length)throw Error('編曲の変更対象がありません。');
    const range=staged.selection?core().measureRangeToTicks(staged.selection,midi):record.candidatePreview.request.range;
    const baseId=record.arrangementWavBase||'';
    return {midi,trackIds,range,baseId};
  }
  function arrangementWavApprovalScope(id,record,candidateId){
    const plan=arrangementWavPlan(id,record,candidateId),p=project(id),base=p.longWavAssets?.find(asset=>asset.id===plan.baseId);
    if(plan.baseId&&!base)throw Error('元WAVが見つかりません。');
    return {kind:'arrangementWav',index:candidateId,target:`${p.projectName||id} / ${plan.range.startMeasure}–${plan.range.endMeasure}小節`,
      changes:[`候補${candidateId}の${plan.trackIds.length}トラックをWAV化`,base?`${base.name}の指定範囲を差し替えた別WAVを作成`:'選択範囲の編曲を新規WAVに追加'],
      impact:'元WAVとMIDIを保持します。差し替えでは固定部分と範囲外を保持します。',
      signature:JSON.stringify({p,plan,candidateId})};
  }
  function arrangementWavHistoryApprovalScope(id,record,direction){
    const p=project(id),history=app().arrangementWavHistory(p);
    const asset=direction===-1?history.undo:direction===1?history.redo:null;
    if(!asset)throw Error('操作できるWAV編曲履歴がありません。');
    return {kind:'arrangementWavHistory',index:direction,target:asset.name,
      changes:[direction===-1?'WAV編曲の採用を取り消す':'WAV編曲を再採用する'],
      impact:'元PCM・MIDIとWAV編曲の履歴を保持します。',
      signature:JSON.stringify({revision:p.revision,asset:asset.id,direction})};
  }
  async function stepArrangementWav(id,record,direction){
    const history=app().arrangementWavHistory(project(id));
    const asset=direction===-1?history.undo:history.redo;
    stopArrangementWav(record);
    const result=await app().stepArrangementWav(id,direction,asset?.id);
    stateFor(project(id)).message=result.ok?(direction===-1?'WAV編曲をUndoしました。':'WAV編曲をRedoしました。'):result.error;
    refresh(id);
    return result;
  }
  function arrangementWavHistoryControls(project){
    const history=app()?.arrangementWavHistory?.(project);
    if(!history?.undo&&!history?.redo)return '';
    const id=esc(project.projectId);
    return `<div class="music-action-row">
      <button type="button" class="music-secondary" ${history.undo?'':'disabled'} onclick="MusicStudioAIAssistantPanel.approveWavHistory('${id}',-1)">WAV編曲 Undo</button>
      <button type="button" class="music-secondary" ${history.redo?'':'disabled'} onclick="MusicStudioAIAssistantPanel.approveWavHistory('${id}',1)">WAV編曲 Redo</button>
    </div>`;
  }
  function stopArrangementWav(record){
    const audio=record.arrangementWavAudio;
    if(!audio)return;
    audio.pause();root.URL.revokeObjectURL(audio.src);record.arrangementWavAudio=null;
  }
  function chooseArrangementWavBase(id,value){
    const record=stateFor(project(id));record.arrangementWavListen=null;stopArrangementWav(record);record.arrangementWavBase=value;refresh(id);
  }
  async function listenArrangementWav(id,candidateId,side='candidate'){
    const record=stateFor(project(id));
    stopArrangementWav(record);
    app()?.editorStopCandidateAudition?.();
    const token={};record.arrangementWavListen=token;
    try{
      const {midi,range,trackIds,baseId}=arrangementWavPlan(id,record,candidateId);
      const result=side==='original'&&baseId?{ok:true,blob:await app().pcmLoadLongWav(id,baseId)}:
        await app().arrangementWav(id,midi,range,trackIds,baseId);
      if(!result.ok)throw Error(result.error);
      if(record.arrangementWavListen!==token||states.get(id)!==record||app().state.midiEditor?.projectId!==id)return;
      const audio=new root.Audio(root.URL.createObjectURL(result.blob));
      record.arrangementWavAudio=audio;
      audio.currentTime=root.MusicStudioPlayback.tickDurationSeconds(0,range.startTick,midi.ppq,midi.tempoMap,midi.tempo);
      audio.onended=()=>stopArrangementWav(record);
      await audio.play();record.message='WAV候補を試聴中です。';
    }catch(error){stopArrangementWav(record);record.message=error.message;}
    refresh(id);
  }
  async function saveArrangementWav(id,record,candidateId){
    stopArrangementWav(record);
    const {midi,range,trackIds,baseId}=arrangementWavPlan(id,record,candidateId);
    const result=await app().arrangementWav(id,midi,range,trackIds,baseId,true);
    const current=stateFor(project(id));
    current.message=!result.ok?result.error:result.acknowledgementPending?
      '編曲WAVは保存済みです。完了確認は保留中です。':result.alreadySaved?
      '前回保存した編曲WAVを確認しました。音源と履歴は増えていません。':
      '編曲を別WAVとして保存しました。Mix・Exportから選択できます。';
    refresh(id);
    return result;
  }
  function arrangementWavControls(project,record,candidate){
    if(!candidate.value.ensemble)return '';
    const id=esc(project.projectId),cid=esc(candidate.candidateId);
    const assets=app().activeLongWavAssets(project).filter(asset=>asset.sampleRate===48000&&asset.channels===2&&!asset.vocalTake);
    return `<label>WAV編曲先<select onchange="MusicStudioAIAssistantPanel.chooseArrangementWavBase('${id}',this.value)"><option value="">新規WAVに追加</option>${assets.map(asset=>`<option value="${esc(asset.id)}" ${record.arrangementWavBase===asset.id?'selected':''}>${esc(asset.name)}の範囲を差し替え</option>`).join('')}</select></label>
      <button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.listenArrangementWav('${id}','${cid}','original')" ${record.arrangementWavBase?'':'disabled'}>元WAVを試聴</button>
      <button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.listenArrangementWav('${id}','${cid}')">候補WAVを試聴</button>
      <button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.stopWavPreview('${id}')">WAV試聴停止</button>
      <button type="button" class="music-secondary" onclick="MusicStudioAIAssistantPanel.approveArrangementWav('${id}','${cid}')">WAVとして採用</button>`;
  }
  function candidateApprovalScope(id,record,candidateId){
    const {p,session,selection,set,candidate,staged,applied}=stageCandidateAdoption(id,record,candidateId);
    const range=selection?`${selection.startMeasure}–${selection.endMeasure}小節`:'候補の全範囲';
    return {kind:'candidate',index:candidateId,target:`${p.projectName||id} / ${applied.targetTrackId} / ${range}`,
      changes:[`候補${candidateId}を採用 / ${candidate.value.summary||set.kind}`,...candidateChangeRows(session.midiData,staged.midiData)],
      impact:'対象MIDIと採用履歴を更新します。Undoでまとめて戻せます。',
      signature:JSON.stringify({project:p,midi:session.midiData,workspace:record.state.workspace,selection,setId:set.setId,candidate,nextMidi:staged.midiData})};
  }
  function candidateChangeRows(before,after){
    const tracks=new Map(before.tracks.map(track=>[track.id,track]));
    return after.tracks.flatMap(track=>{
      const previous=tracks.get(track.id);
      if(previous&&JSON.stringify(previous)===JSON.stringify(track))return [];
      return [`${track.name||track.id} / ${previous?`${previous.notes.length} → `: '新規 / '}${track.notes.length}音`];
    });
  }
  function applyCandidatePreview(id,candidateId,key){
    if(key!==executionKey)return requestApproval(id,'candidate',candidateId);
    app()?.editorStopCandidateAudition?.();
    const record=stateFor(project(id));
    try{
      const {session,selection,set,staged,applied}=stageCandidateAdoption(id,record,candidateId);
      const state=clone(record.state),workspace=record.state.workspace;
      const adoption={mode:'midi-preview',targetTrackId:applied.targetTrackId};
      if(selection)adoption.measures=[selection.startMeasure,selection.endMeasure];
      ai().decideCandidate(state.workspace,set.setId,candidateId,'adopt',adoption);
      const result=core().applyAtomicMidiSnapshot(session,session.midiData,staged.midiData,{workspace,before:workspace,after:state.workspace});
      if(!result.applied)throw Error(result.reason);
      record.pending=true;
      record.arrangementReferencePreview=null;
      record.lyricsMelodyChoices=null;
      record.lyricsMelodyPreview=null;
      record.candidatePreview=null;
      record.candidateApplySource=null;
      record.message=selection?`${selection.startMeasure}–${selection.endMeasure}小節だけを${applied.targetTrackId}へ安全にApplyしました。`:`候補${candidateId}のPreviewを${applied.targetTrackId}へ安全にApplyしました。`;
      app().repaintEditor();
    }catch(error){record.message=`候補Apply拒否: ${error.message}`;refresh(id)}
  }
  function cancelCandidatePreview(id){app()?.editorStopCandidateAudition?.();const record=stateFor(project(id));record.arrangementReferencePreview=null;record.lyricsMelodyChoices=null;record.lyricsMelodyPreview=null;record.candidatePreview=null;record.message='候補Previewを取り消しました。原本は変更していません。';refresh(id)}
  function stageCandidateDecision(id,record,{candidateId,decision}){
    const {p,session}=approvalContext(id);
    const selection=candidateSelection(candidateId),set=activeCandidateSet(record);
    const candidate=set?.candidates.find(item=>item.candidateId===candidateId);
    if(!candidate||!['adopt','reject'].includes(decision))throw Error('invalid-candidate-decision');
    if(decision==='adopt'&&['lyrics-structure','arrangement'].includes(set.kind)){
      materializer().createPreview(session,core(),candidate,{project:p,measureRange:selection});
    }
    const workspace=record.state.workspace,after=clone(workspace);
    ai().decideCandidate(after,set.setId,candidateId,decision,selection?{measures:[selection.startMeasure,selection.endMeasure]}:null);
    return {p,session,selection,set,candidate,workspace,after};
  }
  function candidateDecisionScope(id,record,index){
    const {p,session,selection,set,candidate,workspace}=stageCandidateDecision(id,record,index);
    const range=selection?` / ${selection.startMeasure}–${selection.endMeasure}小節`:'';
    return {kind:'candidateDecision',index,target:`${p.projectName||id} / ${set.kind} / 候補${index.candidateId}${range}`,
      changes:[index.decision==='adopt'?'候補の採用を記録':'候補の却下を記録'],
      impact:'候補の状態と制作履歴を更新します。Undoで戻せます。',
      signature:JSON.stringify({project:p,midi:session.midiData,workspace,index,selection,setId:set.setId,candidate})};
  }
  function decideCandidate(id,candidateId,decision,key){
    const index={candidateId,decision};
    if(key!==executionKey)return requestApproval(id,'candidateDecision',index);
    app()?.editorStopCandidateAudition?.();
    const record=stateFor(project(id));
    try{
      const {session,workspace,after}=stageCandidateDecision(id,record,index);
      const result=core().applyAtomicMidiSnapshot(session,session.midiData,session.midiData,{workspace,before:workspace,after});
      if(!result.applied)throw Error(result.reason);
      record.pending=true;
      record.arrangementReferencePreview=null;
      record.lyricsMelodyChoices=null;
      record.lyricsMelodyPreview=null;
      record.candidatePreview=null;
      record.message=`候補${candidateId}の${decision==='adopt'?'採用':'却下'}を記録しました。`;
      app().repaintEditor();
    }catch(error){record.message=`候補判断拒否: ${error.message}`;refresh(id)}
  }
  function workspaceForSave(project,revision){const record=states.get(project.projectId);if(record?.pending&&record.savedWorkspace!==workspaceContent(project.aiWorkspace??null))throw Error('ai-workspace-changed-before-save');if(!record?.state||!record.pending)return project.aiWorkspace?{...clone(project.aiWorkspace),baseRevision:revision}:null;return ui().workspaceForRevision(record.state,project.projectId,revision)}
  function workspaceContent(value){if(!value)return null;const result=clone(value);delete result.baseRevision;delete result.updatedAt;return JSON.stringify(result)}
  function markSaved(project,expectedWorkspace){const record=states.get(project.projectId);if(record){const workspace=record.state.workspace,changed=expectedWorkspace&&workspaceContent(workspace)!==workspaceContent(expectedWorkspace);if(changed){workspace.baseRevision=project.revision;record.pending=true}else{const next=ui().createState(project,{workspace:project.aiWorkspace});for(const key of Object.keys(workspace))delete workspace[key];Object.assign(workspace,next.workspace);next.workspace=workspace;record.state=next;record.pending=false}record.revision=project.revision;record.savedWorkspace=workspaceContent(project.aiWorkspace??null);record.familyApplyPlan=null;record.familyApplyPreflight=null;record.familyPreview=null;record.arrangementReferencePreview=null;record.lyricsMelodyChoices=null;record.lyricsMelodyPreview=null;record.candidatePreview=null}}
  function historyChanged(id){const record=states.get(id);if(record?.state){record.approval=null;record.editBatch=null;record.state.activeRequestId=null;record.harmonyAnalysis=clone(record.state.workspace.harmonyReview?.analysis||null);record.modelChords=record.state.workspace.harmonyReview?.chords;record.pending=true;record.familyApplyPlan=null;record.familyApplyPreflight=null;record.familyPreview=null;record.arrangementReferencePreview=null;record.lyricsMelodyChoices=null;record.lyricsMelodyPreview=null;record.candidatePreview=null;record.message='MIDIとFamily採用metadataをEditor履歴から復元しました。'}}
  root.MusicStudioAIAssistantPanel={pickSection,previewSection,chooseSection,listenSection,reviewWav(id,index){requestApproval(id,'wavReview',index)},openNextProductionStage,clearProductionPlan,openGuideStep,approveWavHistory(id,direction){return requestApproval(id,'arrangementWavHistory',direction)},chooseArrangementWavBase,listenArrangementWav,stopWavPreview(id){const record=stateFor(project(id));record.arrangementWavListen=null;stopArrangementWav(record);},approveArrangementWav(id,candidateId){requestApproval(id,'arrangementWav',candidateId);},analyzeTempoWav,analyzeHarmonyWav,generateHarmonyFollow,requestEditApproval,requestUndoApproval,requestSongApproval,requestArrangementApproval,requestFamilyApproval(id){requestApproval(id,'family')},confirmApprovedChange,rejectApproval,cancelApproval,invalidateApprovals,captureAudioFile,cancelAudioPlan,saveWholeSongCheckpoint,clearWholeSongCheckpoint,previewJapaneseArrangement,applyJapaneseArrangement,generateWholeSong,stopWholeSong,saveSectionArrangement,toggleHarmonyLock,analyzeHarmony,useHarmony,deleteRemake,generateLocalModel,importMidiCandidates,editCandidate,auditionCandidate,captureGeneration,render,captureNoteReview,selectAllNotes,setTab(id,tab){const record=states.get(id);if(record)record.approval=null;app()?.editorStopCandidateAudition?.();captureNoteReview(id);tabs.set(id,tab);refresh(id)},previewEdit,applyEdit,rejectEdit,previewSong,previewSongWithModel,chooseSongMood,cancelSongPlanning,generateSong,cancelGeneratedSong,chooseGeneratedSong,listenGeneratedSong,stopGeneratedSong,confirmSong,generateCandidates,generateFamilyCandidates,previewFamily,selectFamilyComponents,createFamilyApplyPlan,preflightFamilyApply,confirmFamilyApply,cancelFamilyApply,clearArrangementDestination,inspectArrangementDestination,inspectArrangementTracks,inspectArrangementReference,cancelArrangementReference,listLyricsMelody,clearLyricsMelodyChoice,inspectSelectedLyricsMelody,inspectLyricsMelody,cancelLyricsMelody,previewCandidate,applyCandidatePreview,cancelCandidatePreview,decideCandidate,hasPending(id){return states.get(id)?.pending===true},workspaceForSave,markSaved,historyChanged,_states:states,_candidateValues:candidateValues};
})(typeof window!=='undefined'?window:globalThis);
