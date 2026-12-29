/* Local-only audio -> stems -> MIDI bridge for Music Studio. */
(function(root){
  'use strict';

  const VERSION='1.0.16';
  const ENDPOINT='http://127.0.0.1:8766';
  const REQUIRED_PIPELINE_REVISION=2;
  const MAX_AUDIO_BYTES=500*1024*1024;
  const MAX_MIDI_BYTES=64*1024*1024;
  const AUDIO_EXTENSIONS=new Set(['wav','wave','mp3','aif','aiff','caf','m4a','flac','ogg']);
  const AUDIO_ACCEPT='audio/wav,audio/x-wav,audio/mpeg,audio/aiff,audio/x-aiff,audio/x-caf,audio/mp4,audio/flac,audio/ogg,.wav,.wave,.mp3,.aif,.aiff,.caf,.m4a,.flac,.ogg';
  const MIDI_ACCEPT='audio/midi,audio/x-midi,.mid,.midi';
  let installed=false;
  let processing=false;
  let originalImport=null;
  let observer=null;

  // Incremental SHA-256 (FIPS 180-4). Fixed state: 64-byte block + 64 words.
  const HASH_CHUNK=65536;
  const SHA_K=new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
  class StreamingSHA256 {
    constructor(){this.h=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);this.w=new Uint32Array(64);this.block=new Uint8Array(64);this.used=0;this.length=0}
    compress(){
      const w=this.w,b=this.block,r=(x,n)=>(x>>>n)|(x<<(32-n));
      for(let i=0;i<16;i++)w[i]=((b[i*4]<<24)|(b[i*4+1]<<16)|(b[i*4+2]<<8)|b[i*4+3])>>>0;
      for(let i=16;i<64;i++){const x=w[i-15],y=w[i-2];w[i]=(w[i-16]+(r(x,7)^r(x,18)^(x>>>3))+w[i-7]+(r(y,17)^r(y,19)^(y>>>10)))>>>0}
      let [a,c,d,e,f,g,h,j]=this.h;
      for(let i=0;i<64;i++){const t=(j+(r(f,6)^r(f,11)^r(f,25))+((f&g)^(~f&h))+SHA_K[i]+w[i])>>>0,u=((r(a,2)^r(a,13)^r(a,22))+((a&c)^(a&d)^(c&d)))>>>0;j=h;h=g;g=f;f=(e+t)>>>0;e=d;d=c;c=a;a=(t+u)>>>0}
      const v=this.h;v[0]=(v[0]+a)>>>0;v[1]=(v[1]+c)>>>0;v[2]=(v[2]+d)>>>0;v[3]=(v[3]+e)>>>0;v[4]=(v[4]+f)>>>0;v[5]=(v[5]+g)>>>0;v[6]=(v[6]+h)>>>0;v[7]=(v[7]+j)>>>0;
    }
    update(bytes){this.length+=bytes.length;for(let i=0;i<bytes.length;){const n=Math.min(64-this.used,bytes.length-i);this.block.set(bytes.subarray(i,i+n),this.used);this.used+=n;i+=n;if(this.used===64){this.compress();this.used=0}}}
    finish(){const length=this.length;this.block[this.used++]=128;if(this.used>56){this.block.fill(0,this.used);this.compress();this.used=0}this.block.fill(0,this.used,56);const view=new DataView(this.block.buffer);view.setUint32(56,Math.floor(length/0x20000000));view.setUint32(60,(length*8)>>>0);this.compress();return Array.from(this.h,x=>x.toString(16).padStart(8,'0')).join('')}
  }
  // Only native immutable Blob/File bytes are accepted. Never trust an overridden
  // size/slice/arrayBuffer or a filename. Snapshot is also the actual upload body.
  const blobProto=root.Blob?.prototype;
  const blobSlice=blobProto?.slice,blobRead=blobProto?.arrayBuffer;
  const blobSize=blobProto&&Object.getOwnPropertyDescriptor(blobProto,'size')?.get;
  const artifactReceipts=new WeakMap();
  let hashBusy=false,hashCache=null,hashEpoch=0;
  function invalidateArtifactHash(){hashCache=null;++hashEpoch}
  function artifactCheck(file,receipt,context){
    const record=artifactReceipts.get(receipt);
    if(!record||record.used||record.file!==file||record.epoch!==hashEpoch||blobSize.call(file)!==receipt.byteLength||
      file.size!==receipt.byteLength||["session","request","processingContract"].some(key=>record.context[key]!==context[key])||record.context.currentArtifact!==context.currentArtifact||context.currentArtifact&&context.currentArtifact()!==file)throw Error('stale-replaced-or-replayed-artifact-receipt');
    return record;
  }
  async function hashBrowserArtifact(file,{signal,check=()=>{},currentArtifact,session=null,request=null,processingContract=null,expectedIdentity=null,onChunk}={}){
    if(hashBusy)throw Error('artifact-hash-occupied');
    if(!blobSlice||!blobRead||!blobSize)throw Error('native-blob-hashing-unavailable');
    const size=blobSize.call(file);
    if(!Number.isSafeInteger(size)||size<0||size>MAX_AUDIO_BYTES||file.size!==size)throw Error('artifact-size-mismatch');
    const epoch=hashEpoch,context={session,request,processingContract,currentArtifact};
    const guard=()=>{check();if(signal?.aborted)throw Error('Abort');if(epoch!==hashEpoch||file.size!==size||blobSize.call(file)!==size||currentArtifact&&currentArtifact()!==file)throw Error('artifact-replaced')};
    guard();hashBusy=true;
    try{
      const snapshot=blobSlice.call(file,0,size);
      let digest,chunks=0;
      if(hashCache?.file===file&&hashCache.size===size&&hashCache.epoch===epoch)digest=hashCache.digest;
      else{
        const sha=new StreamingSHA256();
        for(let start=0;start<size;start+=HASH_CHUNK){guard();const end=Math.min(start+HASH_CHUNK,size);const bytes=new Uint8Array(await blobRead.call(blobSlice.call(snapshot,start,end)));guard();if(bytes.length!==end-start)throw Error('artifact-size-mismatch');sha.update(bytes);chunks++;onChunk?.({byteLength:bytes.length,offset:start});guard();if(chunks%16===0&&root.setTimeout){await new Promise(resolve=>root.setTimeout(resolve,0));guard()}}
        digest=sha.finish();guard();hashCache={file,size,epoch,digest};
      }
      const identity={digest,byteLength:size};
      if(expectedIdentity&&identityText(identity)!==identityText(expectedIdentity))throw Error('artifact-digest-or-size-mismatch');
      const receipt=Object.freeze({format:'NOVA_BROWSER_ARTIFACT_IDENTITY',version:1,...identity,session,request,processingContract,chunkBytes:HASH_CHUNK,chunks,status:'OBSERVED'});
      artifactReceipts.set(receipt,{file,snapshot,context,epoch,used:false});return receipt;
    }catch(error){invalidateArtifactHash();throw error}finally{hashBusy=false}
  }
  function consumeBrowserArtifact(file,receipt,context={session:null,request:null,processingContract:null,currentArtifact:undefined}){
    const record=artifactCheck(file,receipt,context);record.used=true;return record.snapshot;
  }

  function extension(name=''){
    const match=String(name).toLowerCase().match(/\.([a-z0-9]+)$/);
    return match?.[1]||'';
  }

  function isAudioFile(file){
    if(!file)return false;
    const ext=extension(file.name),mime=String(file.type||'').toLowerCase();
    if(ext==='mid'||ext==='midi'||/midi/.test(mime))return false;
    return AUDIO_EXTENSIONS.has(ext)||mime.startsWith('audio/');
  }

  function decodeBase64(value=''){
    if(typeof value!=='string'||value.length===0||value.length>Math.ceil(MAX_MIDI_BYTES/3)*4+4||!/^[A-Za-z0-9+/]*={0,2}$/.test(value)||value.length%4!==0){
      throw Error('ローカル音声処理のMIDIデータが不正、または64 MiBを超えています。');
    }
    const binary=root.atob?root.atob(value):Buffer.from(value,'base64').toString('binary');
    if((root.btoa?root.btoa(binary):Buffer.from(binary,'binary').toString('base64'))!==value){
      throw Error('ローカル音声処理のMIDIデータが不正です。');
    }
    if(binary.length>MAX_MIDI_BYTES)throw Error('ローカル音声処理のMIDIデータが64 MiBを超えています。');
    const bytes=new Uint8Array(binary.length);
    for(let index=0;index<binary.length;index++)bytes[index]=binary.charCodeAt(index);
    return bytes;
  }

  function assertMidiHeader(bytes){
    const invalid=()=>{throw Error('ローカル音声処理の結果が有効なMIDIファイルではありません。元の曲は変更していません。')};
    if(bytes.length<22||bytes[0]!==0x4d||bytes[1]!==0x54||bytes[2]!==0x68||bytes[3]!==0x64||
      bytes[4]!==0||bytes[5]!==0||bytes[6]!==0||bytes[7]!==6)invalid();
    const format=(bytes[8]<<8)|bytes[9],trackCount=(bytes[10]<<8)|bytes[11],division=(bytes[12]<<8)|bytes[13];
    if(format>2||trackCount===0||(format===0&&trackCount!==1)||division===0)invalid();
    let offset=14;
    for(let track=0;track<trackCount;track++){
      if(offset+8>bytes.length||bytes[offset]!==0x4d||bytes[offset+1]!==0x54||
        bytes[offset+2]!==0x72||bytes[offset+3]!==0x6b)invalid();
      const size=(bytes[offset+4]*0x1000000)+(bytes[offset+5]<<16)+(bytes[offset+6]<<8)+bytes[offset+7];
      offset+=8+size;
      if(offset>bytes.length)invalid();
    }
  }

  function safeMidiName(value){
    const leaf=String(value||'').replace(/\\/g,'/').split('/').pop().replace(/[\u0000-\u001f\u007f]/g,'').trim();
    const stem=leaf.replace(/\.(?:mid|midi)$/i,'').replace(/[^\p{L}\p{N} ._()\[\]-]/gu,'_').slice(0,160).trim();
    return `${stem||'audio_stems'}.mid`;
  }

  function makeMidiFile(bytes,name){
    const blob=new Blob([bytes],{type:'audio/midi'});
    if(typeof root.File==='function')return new root.File([blob],name,{type:'audio/midi',lastModified:Date.now()});
    blob.name=name;blob.lastModified=Date.now();return blob;
  }

  function statusElement(){
    const section=root.document?.querySelector?.('.music-external-import');
    if(!section)return null;
    let target=section.querySelector?.('#externalAudioPipelineStatus');
    if(!target){
      target=root.document.createElement('p');
      target.id='externalAudioPipelineStatus';
      target.className='music-external-import-status';
      section.appendChild(target);
    }
    return target;
  }

  function setStatus(message,kind='info'){
    const target=statusElement();
    if(!target)return;
    target.textContent=message;
    target.dataset.kind=kind;
    target.setAttribute('role',kind==='error'?'alert':'status');
  }

  function parseAudioInstruction(text){
    const value=String(text||'').normalize('NFKC').trim().replace(/[。.!！]$/,'');
    if(/^(この音声|この曲|選択した音声)を(ボーカルと楽器に分けて|6つのStemに分けて|6ステムに分離して)$/.test(value))return {kind:'separate',model:'htdemucs_6s'};
    const request=/^(この音声|選択した音声|この(ピアノ|歌声|ギター|ベース)(?:音声)?)を(?:(単音|和音)で)?MIDIにして$/i.exec(value);
    if(request){
      const [, ,instrumentLabel,modeLabel]=request;
      const instrument=Object.keys(TRANSCRIPTION_INSTRUMENTS).find(key=>TRANSCRIPTION_INSTRUMENTS[key]===instrumentLabel);
      return {kind:'transcribe',model:'basic-pitch',
        transcriptionMode:modeLabel==='単音'?'monophonic':'polyphonic',
        ...(instrument?{transcriptionInstrument:instrument}:{}),
        description:`${instrumentLabel||'音声'}を${modeLabel||'和音'}でMIDIに変換`};
    }
    return null;
  }
  const TRANSCRIPTION_INSTRUMENTS={piano:'ピアノ',voice:'歌声',guitar:'ギター',bass:'ベース'};
  const SEPARATION_MODEL_STATUS={
    ready:'検証済みのローカルモデルを使用できます。',
    'license-unavailable':'音源分離モデルの取得・配布許諾を確認中のため、初回導入は現在利用できません。',
    'invalid-cache':'ローカルモデルのハッシュが一致しません。',
    'helper-dependency-unavailable':'ローカルAudio HelperにDemucsがありません。',
    'packaged-unavailable':'この配布版では音源分離モデルを利用できません。'
  };
  const STEM_STREAM_TYPE='application/vnd.nova.stems-v1';
  async function readStemStream(response,file,signal,check){
    const reader=response.body.getReader();
    let buf=new Uint8Array(0);
    // Read exactly n bytes regardless of network packet boundaries.
    async function take(n){
      const out=new Uint8Array(n);
      for(let pos=0;pos<n;){
        check();
        if(!buf.length){
          const {done,value}=await reader.read();check();
          if(done)throw Error('truncated-stem-stream');
          buf=value;
        }
        const count=Math.min(n-pos,buf.length);
        out.set(buf.subarray(0,count),pos);pos+=count;buf=buf.subarray(count);
      }
      return out;
    }
    try{
      const length=new DataView((await take(4)).buffer).getUint32(0);
      if(!length||length>16384)throw Error('invalid-stem-header');
      const meta=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await take(length)));
      const roles=['vocals','drums','bass','guitar','piano','other'];
      if(meta?.ok!==true||meta.pipelineRevision!==REQUIRED_PIPELINE_REVISION||meta.localOnly!==true||
        meta.strictRuntime!==false||meta.model!=='htdemucs_6s'||!Array.isArray(meta.audioStems)||
        meta.audioStems.length!==6)throw Error('invalid-stem-response');
      const {frames,channels,sampleRate,byteLength}=meta.audioStems[0];
      if(!Number.isSafeInteger(frames)||frames<1||![1,2].includes(channels)||sampleRate!==48000||
        byteLength!==44+frames*channels*2||byteLength*6>512*1024*1024)throw Error('invalid-stem-stream-size');
      for(const [i,row] of meta.audioStems.entries()){
        if(row.name!==roles[i]||row.fileName!==roles[i]+'.wav'||!/^[a-f0-9]{64}$/.test(row.sha256)||
          row.frames!==frames||row.channels!==channels||row.sampleRate!==sampleRate||row.byteLength!==byteLength)
          throw Error('stem-timeline-mismatch');
      }
      if((await hashBrowserArtifact(file,{signal,check})).digest!==meta.sourceSha256)throw Error('stem-source-mismatch');
      const entries=[];
      for(const row of meta.audioStems){
        const parts=[],sha=new StreamingSHA256();
        for(let pos=0;pos<byteLength;){
          const chunk=await take(Math.min(262144,byteLength-pos));
          if(!pos){
            const header=new DataView(chunk.buffer);
            if(header.getUint32(0)!==0x52494646||header.getUint32(4,true)!==byteLength-8||header.getUint32(8)!==0x57415645||
              header.getUint32(12)!==0x666d7420||header.getUint32(16,true)!==16||header.getUint16(20,true)!==1||
              header.getUint16(22,true)!==channels||header.getUint32(24,true)!==sampleRate||
              header.getUint32(28,true)!==sampleRate*channels*2||header.getUint16(32,true)!==channels*2||
              header.getUint16(34,true)!==16||header.getUint32(36)!==0x64617461||header.getUint32(40,true)!==byteLength-44)
              throw Error('invalid-stem-stream-wav');
          }
          sha.update(chunk);parts.push(new Blob([chunk]));pos+=chunk.length;
          if(parts.length%16===0&&root.setTimeout)await new Promise(resolve=>root.setTimeout(resolve,0));
          check();
        }
        if(sha.finish()!==row.sha256)throw Error('stem-digest-mismatch');
        const blob=new Blob(parts,{type:'audio/wav'});blob.name=row.fileName;
        entries.push({file:blob,role:row.name,trackId:'demucs-'+root.crypto.randomUUID()});
        setStatus('分離した音源を確認中　'+entries.length+' / 6');
      }
      if(buf.length||!(await reader.read()).done)throw Error('extra-stem-stream-bytes');
      check();
      return {entries,sourceSha256:meta.sourceSha256};
    }finally{await reader.cancel()}
  }

  async function readLegacyStems(response,file,signal,check){
      // Bound the response before parsing JSON (six WAVs total <=24 MiB).
      const reader=response.body.getReader(),chunks=[];let total=0;
      try{for(;;){const {value,done}=await reader.read();check();if(done)break;total+=value.length;if(total>34*1024*1024)throw Error('stem-response-budget');chunks.push(value)}}finally{await reader.cancel()}
      const payload=JSON.parse(await new Blob(chunks).text());check();
      const roles=['vocals','drums','bass','guitar','piano','other'];
      if(!payload.ok||payload.strictRuntime!==false||payload.model!=='htdemucs_6s'||payload.audioStems?.length!==6)throw Error('invalid-stem-response');
      const hash=async blob=>Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
      if((await hashBrowserArtifact(file,{signal,check})).digest!==payload.sourceSha256)throw Error('stem-source-mismatch');
      const entries=[];let size=0,reference=null;
      for(let i=0;i<6;i++){
        const stem=payload.audioStems[i];if(typeof stem.wavBase64!=='string'||stem.wavBase64.length>32*1024*1024||stem.name!==roles[i]||stem.fileName!==roles[i]+'.wav'||!/^[a-f0-9]{64}$/.test(stem.sha256||''))throw Error('invalid-stem-identity');
        const bytes=decodeBase64(stem.wavBase64);size+=bytes.length;
        if(size>24*1024*1024||bytes.length!==stem.byteLength)throw Error('stem-byte-budget');
        const blob=new Blob([bytes],{type:'audio/wav'});blob.name=stem.fileName;
        if(await hash(blob)!==stem.sha256)throw Error('stem-digest-mismatch');
        const format=JSON.stringify([stem.frames,stem.sampleRate,stem.channels]);if(reference!==null&&reference!==format)throw Error('stem-timeline-mismatch');reference=format;
        entries.push({file:blob,role:stem.name,trackId:'demucs-'+root.crypto.randomUUID()});check();
      }
      return {entries,sourceSha256:payload.sourceSha256};
  }

  let stemController=null, midiController=null;
  async function importSeparatedAudio(file,options={}){
    const api=root.MusicStudio,project=api?.selectedMidiProject?.();
    if(processing||!project)return {ok:false,error:'project-required-or-processing'};
    if(options.expectedProjectId!==undefined&&options.expectedProjectId!==project.projectId)return {ok:false,error:'stem-cancelled-or-source-changed'};
    if(localSession||bootstrapState!=='LEGACY_UNVERIFIED')return {ok:false,error:'packaged-stem-receipt-not-supported'};
    if(!isAudioFile(file)||!file.size||file.size>MAX_AUDIO_BYTES)return {ok:false,error:'invalid-audio-input'};
    const baseline=JSON.stringify(project),id=project.projectId,route=root.location?.hash;
    if(options.signal?.aborted)return {ok:false,cancelled:true};
    if(!root.confirm?.('Demucs htdemucs_6sで6本のStemを生成します。元音声を保持し、結果を確認してから別バージョンへ保存します。実行しますか？'))return {ok:false,cancelled:true};
    processing=true;stemController=new AbortController();
    const controller=stemController,signal=controller.signal,abort=()=>controller.abort();
    options.signal?.addEventListener('abort',abort,{once:true});
    if(options.signal?.aborted)abort();
    const reason=()=>root.location?.hash!==route||options.reason?.()||api.selectedMidiProject?.()?.projectId!==id||JSON.stringify(api.state.projects.find(p=>p.projectId===id))!==baseline
      ?'stem-cancelled-or-source-changed':null;
    const check=()=>{if(signal.aborted||reason())throw Error('stem-cancelled-or-source-changed')};
    try{
      check();
      setStatus('Demucsで分離中です。Cancelで結果の受取と採用を中止できます。');
      const response=await root.fetch(`${ENDPOINT}/process-stems`,{method:'POST',signal,headers:{'Accept':STEM_STREAM_TYPE,'Content-Type':file.type||'application/octet-stream','X-Nova-Audio-Pipeline':'1','X-Nova-File-Name':encodeURIComponent(file.name)},body:file});
      check();if(!response.ok)throw Error(await parseError(response));
      const {entries,sourceSha256}=response.headers?.get?.('Content-Type')===STEM_STREAM_TYPE
        ?await readStemStream(response,file,signal,check)
        :await readLegacyStems(response,file,signal,check);
      check();
      if(!root.confirm?.('Vocals / Drums / Bass / Guitar / Piano / Other の6本を生成しました。元音声と一緒に別バージョンへ保存しますか？')){
        setStatus('6本の保存を取り消しました。');return {ok:false,cancelled:true};
      }
      check();const result=await api.logicImportStemReturns(entries,id,{signal,reason,separatedAudio:true,model:'htdemucs_6s',sourceSha256,sourceFile:file});
      if(!result.ok)throw Error(result.error);if(!result.refreshPending)setStatus('6本のStemと元音声を別バージョンへ保存しました。音声編集・Mix画面で確認できます。','success');return result;
    }catch(error){
      if(signal.aborted){if(!reason())setStatus('音声処理結果の取り込みを中止しました。');return {ok:false,cancelled:true}}
      const messages={
        'stem-transfer-limit-24MiB-use-shorter-input':'旧版のAudio Helperでは6本の合計が24 MiBまでです。更新したHelperを起動してください。',
        'stem-stream-budget':'6本の合計が512 MiBを超えます。短い区間に分けてください。',
        'stem-stream-insufficient-storage':'一時ファイルを作成する空き容量が足りません。',
        'stem-timeline-mismatch':'6本の長さや形式が揃っていません。',
        'stem-digest-mismatch':'音源データが一致しません。再度お試しください。',
        'truncated-stem-stream':'6本の受け取りが途中で止まりました。再度お試しください。'
      };
      if(!reason())setStatus(messages[error.message]||error.message,'error');
      return {ok:false,error:error.message};
    }finally{options.signal?.removeEventListener('abort',abort);processing=false;stemController=null}
  }
  function cancelSeparatedAudio(){stemController?.abort()}
  function cancelAudioImport(){
    if(!midiController)return false;
    midiController.abort();
    return true;
  }

  // Independent in-app PCM analysis. No helper calls, model receipts or AI scores.
  function noteSpectrum(rate,instrument,mono){
    const [low,high]={piano:[21,108],voice:[36,96],guitar:[40,88],bass:[23,67]}[instrument];
    const size=2**Math.round(Math.log2(rate*(instrument==='bass' ? .34 : .19)));
    const hop=size/4,real=new Float64Array(size),imag=new Float64Array(size);
    const window=new Float64Array(size),reverse=new Uint32Array(size);
    const cos=new Float64Array(size/2),sin=new Float64Array(size/2);
    for(let i=0;i<size;i++){
      window[i]=.5-.5*Math.cos(2*Math.PI*i/size);
      reverse[i]=(reverse[i>>1]>>1)|((i&1)?size/2:0);
      if(i<size/2){cos[i]=Math.cos(2*Math.PI*i/size);sin[i]=-Math.sin(2*Math.PI*i/size)}
    }
    function peaks(samples){
      imag.fill(0);
      for(let i=0;i<size;i++)real[reverse[i]]=samples[i]*window[i];
      for(let span=2;span<=size;span*=2){
        const half=span/2;
        for(let base=0;base<size;base+=span)for(let i=base,k=0;i<base+half;i++,k+=size/span){
          const j=i+half,r=real[j]*cos[k]-imag[j]*sin[k],v=real[j]*sin[k]+imag[j]*cos[k];
          real[j]=real[i]-r;imag[j]=imag[i]-v;real[i]+=r;imag[i]+=v;
        }
      }
      const end=Math.min(size/2-2,Math.ceil(440*2**((high-68)/12)*size/rate)),found=[];
      for(let i=0;i<=end+1;i++)real[i]=Math.hypot(real[i],imag[i])*4/size;
      for(let i=2;i<=end;i++){
        const a=real[i-1],b=real[i],c=real[i+1];
        if(b<.004||b<=a||b<c)continue;
        const hz=(i+.5*(a-c)/(a-2*b+c))*rate/size;
        const pitch=Math.round(69+12*Math.log2(hz/440));
        if(pitch>=low&&pitch<=high)found.push({pitch,hz,level:b});
      }
      found.sort((a,b)=>b.level-a.level);
      const kept=[];
      for(const peak of found){
        if(peak.level<found[0].level*.23)break;
        if(kept.some(k=>{
          const ratio=peak.hz/k.hz;
          return k.pitch===peak.pitch||(ratio>1.9&&ratio<8.1&&Math.abs(ratio-Math.round(ratio))<.036&&peak.level<k.level*.75);
        }))continue;
        kept.push(peak);
        if(kept.length===(mono?1:6))break;
      }
      return kept;
    }
    return {size,hop,peaks};
  }

  async function wavNoteCandidate(file,mode,instrument,check){
    if(!['monophonic','polyphonic'].includes(mode)||!Object.hasOwn(TRANSCRIPTION_INSTRUMENTS,instrument))throw Error('採譜方式を確認してください。');
    if(!/\.wav$/i.test(file.name)||!file.size||file.size>MAX_AUDIO_BYTES)throw Error('500 MiB以下のPCM WAVを選んでください。');
    const notes=[],active=new Map();
    let rate,spectrum,samples,filled,frames=0,center=0,steps=0;
    function finish(pitch,position){
      const item=active.get(pitch);active.delete(pitch);
      if(item.hits<2)return;
      const startTick=Math.round(item.start*960/rate),endTick=Math.round(position*960/rate);
      if(endTick<=startTick)return;
      if(notes.length>=100000)throw Error('音符が多すぎます。短い区間を選んでください。');
      notes.push({id:'note-'+notes.length,pitch,startTick,durationTicks:endTick-startTick,
        velocity:Math.max(1,Math.min(127,Math.round(120*Math.sqrt(item.level))))});
    }
    function analyze(){
      const peaks=spectrum.peaks(samples),boundary=Math.max(0,center-spectrum.hop/2);
      for(const pitch of active.keys())if(!peaks.some(p=>p.pitch===pitch))finish(pitch,boundary);
      for(const {pitch,level} of peaks){
        const item=active.get(pitch)||{start:boundary,hits:0,level:0};
        item.hits++;item.level=Math.max(item.level,level);active.set(pitch,item);
      }
      samples.copyWithin(0,spectrum.hop);filled-=spectrum.hop;center+=spectrum.hop;
    }
    for await(const block of root.MusicStudio.pcmDecodeWavStream(file)){
      check();
      if(!spectrum){
        rate=block.sampleRate;spectrum=noteSpectrum(rate,instrument,mode==='monophonic');
        samples=new Float32Array(spectrum.size);filled=spectrum.size/2;
      }
      const [left,right]=block.channels;
      frames+=left.length;
      if(frames>rate*600)throw Error('端末内の簡易採譜は10分までです。');
      for(let i=0;i<left.length;i++){
        samples[filled++]=right?(left[i]+right[i])*.5:left[i];
        if(filled===spectrum.size){
          analyze();
          if(++steps%24===0){await new Promise(resolve=>root.setTimeout(resolve,0));check()}
        }
      }
    }
    while(center<frames){samples.fill(0,filled);filled=spectrum.size;analyze()}
    for(const pitch of active.keys())finish(pitch,frames);
    if(!notes.length)throw Error('音符を検出できませんでした。楽器がはっきり聞こえるWAVでお試しください。');
    notes.sort((a,b)=>a.startTick-b.startTick||a.pitch-b.pitch);
    const bytes=root.MusicStudioMidi.createMidiFile({version:1,ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},
      tracks:[{id:'wav-notes',name:'WAV '+instrument,channel:1,program:{piano:0,voice:53,guitar:24,bass:33}[instrument],notes}]}).bytes;
    assertMidiHeader(bytes);
    return {bytes,count:notes.length};
  }

  async function importWavNotes(file,{transcriptionInstrument='piano',transcriptionMode='polyphonic',signal}={}){
    const api=root.MusicStudio;
    if(processing||!originalImport)return {ok:false,busy:true};
    const snapshot=()=>JSON.stringify([root.location?.hash,api.selectedMidiProject?.()]);
    const song=snapshot(),review=JSON.stringify(api.state?.externalSongImport);
    const changed=()=>song!==snapshot()?'audio-import-context-changed':null;
    const controller=new root.AbortController(),cancel=()=>controller.abort();
    const check=()=>{
      if(controller.signal.aborted||changed()||review!==JSON.stringify(api.state?.externalSongImport))throw Error('cancelled');
    };
    signal?.addEventListener('abort',cancel,{once:true});
    if(signal?.aborted)cancel();
    processing=true;midiController=controller;
    try{
      check();setStatus('この端末で音符を検出しています…');
      const {bytes,count}=await wavNoteCandidate(file,transcriptionMode,transcriptionInstrument,check);
      check();
      if(!root.confirm?.(count+'音の候補を検出しました。時間を保つため仮の120 BPM・4/4で新しい曲に保存します。続けますか？')){
        setStatus('採譜を取り消しました。');return {ok:false,cancelled:true};
      }
      check();
      const result=await originalImport(makeMidiFile(bytes,safeMidiName(file.name.replace(/\.wav$/i,'')+'_wav_'+transcriptionMode+'.mid')),
        {signal:controller.signal,reason:changed});
      if(!result.ok&&!result.cancelled)setStatus(result.message||'MIDIを取り込めません。','error');
      return result;
    }catch(error){
      if(controller.signal.aborted||error.message==='cancelled'){
        if(!changed())setStatus('採譜を取り消しました。');
        return {ok:false,cancelled:true};
      }
      setStatus('簡易採譜を完了できません。'+error.message,'error');return {ok:false,error:error.message};
    }finally{
      signal?.removeEventListener('abort',cancel);midiController=null;processing=false;
    }
  }

  function enhanceExternalInput(){
    const input=root.document?.querySelector?.('#externalSongMidiImport');
    if(!input)return false;
    input.accept=`${MIDI_ACCEPT},${AUDIO_ACCEPT}`;
    input.dataset.audioPipeline='local';
    input.title='MIDIまたは音声ファイルを選択します。音声はMac内のローカル処理でStem分離してMIDI化します。';
    const section=input.closest?.('.music-external-import');
    if(section&&!section.querySelector?.('[data-audio-pipeline-help]')){
      const help=root.document.createElement('p');
      help.dataset.audioPipelineHelp='true';
      help.className='music-external-import-status';
      help.textContent='音声（MP3 / WAVなど）はMac内でStem分離 → Audio-to-MIDI → Track Reviewへ進みます。外部AI APIへ音声は送信しません。';
      section.appendChild(help);
      const label=root.document.createElement('label');label.textContent='Separate WAV（6 Stemを音声で保存）';
      const picker=root.document.createElement('input');picker.type='file';picker.accept=AUDIO_ACCEPT;picker.setAttribute('aria-label','分離する音声');picker.onchange=()=>{const file=picker.files?.[0];picker.value='';if(file)importSeparatedAudio(file)};label.appendChild(picker);section.appendChild(label);
      picker.disabled=true;
      const modelStatus=root.document.createElement('p');
      modelStatus.setAttribute('role','status');
      modelStatus.textContent='初回利用時に音源分離モデルの導入状況を確認してください。';
      const checkModel=root.document.createElement('button');
      checkModel.type='button';checkModel.textContent='音源分離モデルの導入状況を確認';
      checkModel.onclick=async()=>{
        const controller=new AbortController();
        const timer=root.setTimeout(()=>controller.abort(),5000);
        checkModel.disabled=true;picker.disabled=true;modelStatus.textContent='ローカルモデルを確認中…';
        try{
          const result=await checkSeparationModel(controller.signal);
          modelStatus.textContent=Object.hasOwn(SEPARATION_MODEL_STATUS,result.state)
            ?SEPARATION_MODEL_STATUS[result.state]:'音源分離モデルの状態を取得できません。';
          picker.disabled=result.state!=='ready';
        }catch(_){
          modelStatus.textContent='Audio Helperに接続できません。Intel検証版では別途起動が必要です。起動済みの場合は接続元の許可とポート8766を確認してください。';
        }finally{
          root.clearTimeout(timer);checkModel.disabled=false;
        }
      };
      section.append(checkModel,modelStatus);
      const cancel=root.document.createElement('button');cancel.type='button';cancel.textContent='Cancel audio processing（結果の取り込みを中止）';cancel.onclick=()=>{cancelSeparatedAudio();cancelAudioImport()};section.appendChild(cancel);
      const instrumentLabel=root.document.createElement('label');instrumentLabel.textContent='採譜する楽器';
      const instrument=root.document.createElement('select');instrument.setAttribute('aria-label','採譜する楽器');
      for(const [value,text] of Object.entries(TRANSCRIPTION_INSTRUMENTS)){
        const option=root.document.createElement('option');option.value=value;option.textContent=text;instrument.appendChild(option);
      }
      instrumentLabel.appendChild(instrument);section.appendChild(instrumentLabel);
      const modeLabel=root.document.createElement('label');modeLabel.textContent='採譜の変換方式';
      const mode=root.document.createElement('select');mode.setAttribute('aria-label','採譜の変換方式');
      for(const [value,text] of [['polyphonic','和音を保持'],['monophonic','単音に整理']]){
        const option=root.document.createElement('option');option.value=value;option.textContent=text;mode.appendChild(option);
      }
      modeLabel.appendChild(mode);section.appendChild(modeLabel);
      const wavLabel=root.document.createElement('label');wavLabel.textContent='WAVを端末内で簡易採譜（試験版）';
      const wav=root.document.createElement('input');wav.type='file';wav.accept='.wav,audio/wav';
      wav.setAttribute('aria-label','端末内で採譜するWAV');
      wav.onchange=()=>{
        const file=wav.files?.[0];wav.value='';
        if(file)importWavNotes(file,{transcriptionMode:mode.value,transcriptionInstrument:instrument.value});
      };
      wavLabel.appendChild(wav);section.appendChild(wavLabel);
      const hint=root.document.createElement('small');
      hint.textContent='単独の楽器向け。10分以内のPCM WAVを解析します。倍音や速い連打は誤検出する場合があります。確認後に別の曲として保存します。';
      section.appendChild(hint);
      const directLabel=root.document.createElement('label');directLabel.textContent='Audio to MIDI（Basic Pitch・実験版）';
      const direct=root.document.createElement('input');direct.type='file';direct.accept=AUDIO_ACCEPT;direct.setAttribute('aria-label','MIDIに変換する音声');direct.onchange=()=>{const file=direct.files?.[0];direct.value='';if(file&&root.confirm?.('Basic Pitchで音声をMIDI候補へ変換します。Track Reviewで確認・採用してください。和音・複数楽器では誤検出が増える場合があります。'))importAudioFile(file,{mode:'transcribe',transcriptionMode:mode.value,transcriptionInstrument:instrument.value})};directLabel.appendChild(direct);section.appendChild(directLabel);
    }
    return true;
  }

  // Only retry a read-only availability check. Never resend a user's track.
  async function checkSeparationModel(signal){
    for(const delay of [0,350,900]){
      if(delay)await new Promise(resolve=>root.setTimeout(resolve,delay));
      if(signal.aborted)throw Error('model-status-timeout');
      let response;
      try{
        response=await root.fetch(ENDPOINT+'/separation-model',{signal,cache:'no-store'});
      }catch(error){
        if(signal.aborted||delay===900)throw error;
        continue;
      }
      if(!response.ok)throw Error('model-status-unavailable');
      return response.json();
    }
  }
  async function parseError(response){
    try{const data=await response.json();return String(data?.message||data?.error||`Local audio pipeline error (${response.status})`)}catch(_){return`Local audio pipeline error (${response.status})`}
  }

  let expectedHelperIdentity=null;
  let bootstrapEpoch=0,bootstrapState='LEGACY_UNVERIFIED';
  async function bootstrapIdentity(envelope,controls={}){
    const epoch=++bootstrapEpoch;
    bootstrapState='PENDING'; expectedHelperIdentity=null;
    const check=()=>{const why=controls.signal?.aborted?'Abort':controls.reason?.();if(why)throw Error(why);if(epoch!==bootstrapEpoch)throw Error('stale')};
    try{
      check();
      if(!root.MusicStudioDistributionIdentity?.bootstrap||!envelope?.manifest||!envelope?.trust||typeof envelope.runtimeConfigText!=='string')throw Error('missing-trusted-bootstrap-envelope');
      const binding=await root.MusicStudioDistributionIdentity.bootstrap(envelope.manifest,envelope.trust,{...controls,runtimeConfigText:envelope.runtimeConfigText});check();
      const result=await binding.verify({connectIdentity},controls);check();
      configureIdentity(binding.expected);bootstrapState='VERIFIED';return result;
    }catch(error){if(epoch===bootstrapEpoch){expectedHelperIdentity=null;bootstrapState='BLOCKED'}throw error}
  }
  const usedLocalSessions=new Set();
  let localController=null,localHeartbeat=null,localSession=null,localExpiresAt=0;
  async function bootstrapLocal(handoff,controls={}){
    bootstrapState='BLOCKED';expectedHelperIdentity=null;localSession=null;++bootstrapEpoch;
    const fail=code=>{throw Error(code)};
    let notify=async()=>{};
    try{
      const h=JSON.parse(JSON.stringify(handoff));
      const origin=root.location?.origin;
      if(h?.format!=='NOVA_LOCAL_BROWSER_HANDOFF'||h.version!==1||h.origin!==origin||
          !/^http:\/\/127\.0\.0\.1:[1-9][0-9]*$/.test(origin||'')||
          !['nonce','session','manifestDigest','runtimeConfigDigest','helperIdentityDigest'].every(k=>/^[a-f0-9]{64}$/.test(h[k]))||
          typeof h.buildRevision!=='string'||!h.buildRevision||!Number.isSafeInteger(h.expiresAt)||
          h.expiresAt<=Date.now()||h.expiresAt>Date.now()+300000||usedLocalSessions.has(h.session))fail('invalid-stale-or-replayed-local-handoff');
      usedLocalSessions.add(h.session);
      localController=new AbortController();
      const signal=controls.signal||localController.signal;
      const sha256=controls.sha256||async function(bytes){return Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')};
      const canonical=root.MusicStudioDistributionIdentity?.canonical;if(!canonical)fail('missing-distribution-bootstrap');
      const check=()=>{if(signal.aborted||h.expiresAt<=Date.now())fail('expired-or-cancelled-local-bootstrap')};
      notify=async state=>{await root.fetch(origin+'/lifecycle',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({state,session:h.session,nonce:h.nonce}),keepalive:true}).then(response=>{if(!response.ok)fail('lifecycle-acknowledgement-failed')})};
      check();
      const response=await root.fetch(origin+'/bootstrap-envelope',{method:'POST',headers:{'X-Nova-Session':h.session,'X-Nova-Nonce':h.nonce},body:'',signal,cache:'no-store'});
      if(!response.ok)fail('local-envelope-unavailable');
      const text=await response.text();if(new TextEncoder().encode(text).length>1024*1024)fail('local-envelope-budget');
      const value=JSON.parse(text);check();
      if(value.format!=='NOVA_LOCAL_BROWSER_ENVELOPE'||value.version!==1||value.origin!==origin||value.session!==h.session||value.nonce!==h.nonce||value.expiresAt!==h.expiresAt)fail('local-envelope-session-mismatch');
      const binding={buildRevision:h.buildRevision,manifestDigest:h.manifestDigest,runtimeConfigDigest:h.runtimeConfigDigest,helperIdentityDigest:h.helperIdentityDigest};
      if(canonical(value.binding)!==canonical(binding))fail('local-envelope-anchor-mismatch');
      const envelope=value.envelope;
      for(const [key,bytes] of [['manifestDigest',canonical(envelope.manifest)],['runtimeConfigDigest',envelope.runtimeConfigText],['helperIdentityDigest',canonical(envelope.manifest.helper)]]){
        if(await sha256(new TextEncoder().encode(bytes))!==h[key])fail('local-envelope-digest-mismatch:'+key);check();
      }
      if(envelope.manifest.buildRevision!==h.buildRevision||canonical(envelope.trust)!==canonical({buildRevision:h.buildRevision,manifestDigest:h.manifestDigest}))fail('local-envelope-build-mismatch');
      await notify('BROWSER_READY');check();
      const result=await bootstrapIdentity(envelope,{...controls,signal,sha256,lifecycleSession:h.session});check();
      await notify('IDENTITY_VERIFIED');localSession=h.session;localExpiresAt=h.expiresAt;
      if(root.setInterval)localHeartbeat=root.setInterval(()=>notify('BROWSER_READY').catch(()=>stopLocal()),10000);
      root.addEventListener?.('pagehide',()=>stopLocal(h),{once:true});
      return {...result,processingEligible:true,publicationEligible:false};
    }catch(error){bootstrapState='BLOCKED';expectedHelperIdentity=null;localSession=null;++bootstrapEpoch;localController?.abort();await notify('FAILED').catch(()=>{});throw error}
  }
  function stopLocal(h){
    invalidateArtifactHash();
    localController?.abort();if(localHeartbeat)root.clearInterval?.(localHeartbeat);localHeartbeat=null;
    bootstrapState='BLOCKED';expectedHelperIdentity=null;localSession=null;++bootstrapEpoch;
    if(h)root.navigator?.sendBeacon?.(h.origin+'/lifecycle',new Blob([JSON.stringify({state:'STOPPED',session:h.session,nonce:h.nonce})],{type:'application/json'}));
  }
  function bootstrapStatus(){return {status:bootstrapState,mode:bootstrapState==='LEGACY_UNVERIFIED'?'LEGACY':'STRICT'}}

  function configureIdentity(expected){
    if(expected===null){expectedHelperIdentity=null;++bootstrapEpoch;bootstrapState='LEGACY_UNVERIFIED';return}
    if(expected?.version!==1||expected.pipelineRevision!==2||expected.protocolVersion!==1||typeof expected.runtimeVersion!=='string'||!['sourceDigest','requirementsDigest','identityModuleDigest'].every(k=>/^[a-f0-9]{64}$/.test(expected[k])))throw Error('invalid-helper-identity-contract');
    expectedHelperIdentity=JSON.parse(JSON.stringify(expected));
    ++bootstrapEpoch;bootstrapState='PENDING_HEALTH';
  }
  function identityText(value){
    if(Array.isArray(value))return '['+value.map(identityText).join(',')+']';
    if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+identityText(value[key])).join(',')+'}';
    return JSON.stringify(value);
  }
  function validateIdentity(payload,expected){
    const actual=payload?.runtimeIdentity;
    if(payload?.ok!==true||payload.localOnly!==true||payload.pipelineRevision!==expected.pipelineRevision||payload.sourceDigest!==expected.sourceDigest||payload.version!==1||actual?.version!==1)throw Error('helper-identity-mismatch');
    for(const key of ['protocolVersion','runtimeVersion','requirementsDigest','identityModuleDigest'])if(actual[key]!==expected[key])throw Error('helper-identity-mismatch:'+key);
    if(expected.models!==undefined&&(actual.modelInventory?.status!=='VERIFIED'||identityText(actual.modelInventory.entries)!==identityText(expected.models)))throw Error('model-inventory-mismatch');
    if(expected.dependencyObserverDigest!==undefined&&actual.dependencyObserverDigest!==expected.dependencyObserverDigest)throw Error('helper-identity-mismatch:dependencyObserverDigest');
    if(expected.dependencies!==undefined&&(actual.dependencyInventory?.status!=='VERIFIED'||identityText(actual.dependencyInventory.entries)!==identityText(expected.dependencies)))throw Error('dependency-inventory-mismatch');
    if(expected.architectures!==undefined&&!expected.architectures.includes(actual.architecture))throw Error('unsupported-runtime');
    if(expected.actualInventory){
      const inventory=actual.actualInventory, required=expected.actualInventory;
      if(inventory?.inventoryVersion!==2||inventory.mode!=='STRICT'||inventory.status!=='VERIFIED'||inventory.artifactClosure!=='VERIFIED'||inventory.complete!==true||inventory.processingEligible!==true)throw Error('actual-runtime-inventory-unverified');
      if(required.runtimeEvidenceDigest||inventory.runtimeClosureVersion!==undefined||inventory.runtimeEvidence!==undefined){
        const evidence=inventory.runtimeEvidence;
        if(inventory.runtimeClosureVersion!==1||!evidence||evidence.contractDigest!==required.runtimeEvidenceDigest||evidence.complete!==true||evidence.network?.native!=='ENFORCED'||evidence.nativeClosure?.complete!==true||evidence.dynamicImports?.complete!==true||evidence.codec?.complete!==true||evidence.largeArtifacts?.complete!==true)throw Error('actual-native-runtime-evidence-unverified');
        // This version has no authenticated native-network containment receipt adapter.
        // Claimed booleans/strings cannot unlock strict processing.
        throw Error('native-network-receipt-adapter-unavailable');
      }
      if(!expected.architectures.includes(inventory.architecture))throw Error('unsupported-runtime');
      for(const kind of ['models','dependencies']){
        const entries=inventory[kind];
        if(!Array.isArray(entries)||entries.some(e=>e.status!==(kind==='models'?'LOADED_VERIFIED_FILE':'VERIFIED_ARTIFACT')))throw Error('actual-runtime-inventory-unverified:'+kind);
        const ordered=list=>[...list].sort((a,b)=>a.id.localeCompare(b.id));
        if(identityText(ordered(entries.map(e=>e.identity)))!==identityText(ordered(required[kind])))throw Error('actual-runtime-inventory-mismatch:'+kind);
      }
      if(identityText(inventory.assets)!==identityText(required.assets))throw Error('offline-asset-inventory-mismatch');
      if(!Array.isArray(inventory.native)||identityText(inventory.native)!==identityText(required.native))throw Error('native-inventory-unverified');
    }
    return true;
  }
  async function connectIdentity({expected=expectedHelperIdentity,signal,reason=()=>null,endpoint=ENDPOINT,lifecycleSession}={}){
    if(endpoint!==ENDPOINT)throw Error('non-local-endpoint');
    if(!expected)throw Error('helper-identity-unconfigured');
    const check=()=>{const why=signal?.aborted?'Abort':reason();if(why)throw Error(why)};check();
    const response=await root.fetch(`${ENDPOINT}/health`,{signal,cache:'no-store'});check();if(!response.ok)throw Error('health-unavailable');
    const payload=await response.json();check();
    if(payload.host!=='127.0.0.1'||payload.port!==8766)throw Error('non-local-endpoint');
    if(lifecycleSession&&payload.lifecycleSession!==lifecycleSession)throw Error('stale-helper-session');
    validateIdentity(payload,expected);return payload;
  }
  async function validateProcessingReceipt(payload,{session,request,input,inventory,sha256}={}){
    const receipt=payload?.processingReceipt,binding=receipt?.binding;
    const digest=sha256||async function(bytes){return Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')};
    const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([key])=>!['cache','processingCalls'].includes(key)).map(([key,item])=>[key,stable(item)])):value;
    const hash=value=>digest(new TextEncoder().encode(identityText(value)));
    if(!/^[a-f0-9]{64}$/.test(session||'')||!/^[a-f0-9]{64}$/.test(request||'')||
      receipt?.format!=='NOVA_PROCESSING_RECEIPT'||receipt.version!==1||receipt.complete!==true||
      receipt.status!=='VERIFIED'||receipt.processingEligible!==true||receipt.publicationEligible!==false||
      binding?.session!==session||binding.request!==request||identityText(binding.input)!==identityText(input))throw Error('invalid-processing-receipt-binding');
    const evidence=inventory?.runtimeEvidence||{};
    const identities={inventoryRevision:stable(inventory),modelIdentity:inventory?.models||[],codecIdentity:evidence.codec||{},
      nativeIdentity:Object.fromEntries(['mappedNative','dynamicNativeGraph','transitiveNativeObservation','nativeClosure','scopedNativeLoads'].map(key=>[key,evidence[key]??null])),networkIdentity:evidence.network||{}};
    for(const [key,value] of Object.entries(identities))if(binding[key]!==await hash(value))throw Error('stale-processing-receipt:'+key);
    const required=['decoder','resample','model','inference','stem','encoder','result'];
    if(!Array.isArray(receipt.stages)||receipt.stages.length!==required.length||required.some(stage=>{
      const entries=receipt.stages.filter(entry=>entry.stage===stage);
      return entries.length!==1||!(entries[0].status==='VERIFIED'||stage==='resample'&&entries[0].status==='NOT_APPLICABLE');
    })||receipt.nativeClosureComplete!==true||receipt.networkContainment!=='CONTAINED'||
      !Array.isArray(receipt.blockedBy)||receipt.blockedBy.length)throw Error('partial-processing-receipt');
    const output=decodeBase64(payload.midiBase64);
    if(receipt.output?.byteLength!==output.length||receipt.output?.digest!==await digest(output))throw Error('processing-output-identity-mismatch');
    return true;
  }

  async function processAudioLocally(file,options={}){
    if(['PENDING','BLOCKED'].includes(bootstrapState))throw Error('strict-bootstrap-incomplete');
    if(options.mode==='transcribe'&&localSession)throw Error('packaged-direct-transcription-receipt-not-supported');
    const localEpoch=bootstrapEpoch,localSignal=localController?.signal;
    const expected=options.expected||expectedHelperIdentity;
    const check=()=>{const why=localSession&&localExpiresAt<=Date.now()?'expired-local-session':options.signal?.aborted||localSignal?.aborted?'Abort':localSignal&&bootstrapEpoch!==localEpoch?'stale':options.reason?.();if(why)throw Error(why)};check();
    const health=expected?await connectIdentity({...options,expected,...(localSession?{lifecycleSession:localSession}:{})}):null;
    check();
    if(typeof file?.size==='number'&&(file.size<=0||file.size>MAX_AUDIO_BYTES)){
      throw Error('音声ファイルは空でない500 MiB以下のファイルを選んでください。');
    }
    let request=null,input=null,authorization=null,artifact=null,upload=file,artifactContext=null;
    if(localSession){
      if(!root.crypto?.getRandomValues||!root.crypto?.subtle)throw Error('processing-identity-unavailable');
      request=Array.from(root.crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
      artifactContext={session:localSession,request,processingContract:health.runtimeIdentity.actualInventory.runtimeEvidence?.contractDigest??null,currentArtifact:options.currentArtifact};
      artifact=await hashBrowserArtifact(file,{...artifactContext,signal:options.signal,check});
      input={digest:artifact.digest,byteLength:artifact.byteLength};
      check();
      const owner=root.__NOVA_OWNED_PROCESSING;
      if(typeof owner?.authorize!=='function'||typeof owner?.accept!=='function')throw Error('missing-swift-processing-authorization');
      const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([key])=>!['cache','processingCalls'].includes(key)).map(([key,item])=>[key,stable(item)])):value;
      const expectedInventory=Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(identityText(stable(health.runtimeIdentity.actualInventory))))),x=>x.toString(16).padStart(2,'0')).join('');
      authorization=await owner.authorize({request,input,expectedInventory,processingContract:health.runtimeIdentity.actualInventory.runtimeEvidence?.contractDigest});
      check();
      if(authorization?.session!==localSession||authorization?.request!==request||!/^[a-f0-9]{64}$/.test(authorization?.ticket||''))throw Error('foreign-processing-authorization');
    }
    check();
    if(localSession)upload=consumeBrowserArtifact(file,artifact,artifactContext);
    const transcriptionMode=options.mode==='transcribe'?options.transcriptionMode:null;
    if(transcriptionMode&&!['monophonic','polyphonic'].includes(transcriptionMode))throw Error('invalid-transcription-mode');
    const transcriptionInstrument=options.mode==='transcribe'?options.transcriptionInstrument:null;
    if(transcriptionInstrument&&!Object.hasOwn(TRANSCRIPTION_INSTRUMENTS,transcriptionInstrument))throw Error('invalid-transcription-instrument');
    let response;
    try{response=await root.fetch(`${ENDPOINT}/${options.mode==='transcribe'?'transcribe':'process'}`,{
      method:'POST',
      signal:options.signal,
      headers:{
        'Content-Type':String(file.type||'application/octet-stream'),
        'X-Nova-Audio-Pipeline':'1',
        'X-Nova-File-Name':encodeURIComponent(String(file.name||'audio-input')),
        ...(transcriptionMode?{'X-Nova-Transcription-Mode':transcriptionMode}:{}),
        ...(transcriptionInstrument?{'X-Nova-Transcription-Instrument':transcriptionInstrument}:{}),
        ...(localSession?{'X-Nova-Session':localSession,'X-Nova-Request':request,'X-Nova-Authorization':authorization.ticket}:{})
      },
      body:upload
    })}catch(error){
      check();
      throw Error('MacのローカルAudio Helperに接続できません。START_AUDIO_PIPELINE.commandを起動し、127.0.0.1:8766の接続を確認してください。',{cause:error});
    }
    check();if(!response.ok)throw Error(await parseError(response));
    const payload=await response.json();check();
    if(expected)validateIdentity(payload,expected);
    if(localSession){await validateProcessingReceipt(payload,{session:localSession,request,input,inventory:health.runtimeIdentity.actualInventory});check()}
    if(payload?.pipelineRevision!==REQUIRED_PIPELINE_REVISION){
      throw Error('別の版のAudio Helperが応答しています。以前のHelperをその配布フォルダのSTOP_AUDIO_PIPELINE.commandで停止し、今回の製品HEADと一致するHelperソースを起動してください。');
    }
    if(!payload?.ok||!payload?.midiBase64)throw Error(String(payload?.message||'ローカル音声処理のMIDI結果を受け取れませんでした。'));
    if(localSession){const accepted=await root.__NOVA_OWNED_PROCESSING.accept({midiBase64:payload.midiBase64});check();if(accepted?.accepted!==true)throw Error('owned-output-not-accepted')}
    if(options.mode==='transcribe'){
      if(payload.model!=='basic-pitch'||payload.localOnly!==true||!Array.isArray(payload.stems)||payload.stems.length)throw Error('invalid-direct-transcription-result');
      if(transcriptionInstrument&&payload.transcriptionInstrument!==transcriptionInstrument)throw Error('transcription-instrument-mismatch');
      if(transcriptionMode&&payload.transcriptionMode!==transcriptionMode)throw Error('transcription-mode-mismatch');
      if(payload.transcriptionMode!==undefined){
        const d=payload.detection;
        if(!['monophonic','polyphonic'].includes(payload.transcriptionMode)||
          !Number.isSafeInteger(d?.noteCount)||d.noteCount<1||
          !Number.isInteger(d.minimumVelocity)||!Number.isInteger(d.maximumVelocity)||
          d.minimumVelocity<1||d.maximumVelocity>127||d.maximumVelocity<d.minimumVelocity)
          throw Error('invalid-transcription-detection');
      }
      if(payload.noteScores!==undefined&&(!Array.isArray(payload.noteScores)||
        payload.noteScores.length>Math.min(payload.detection?.noteCount??0,100000)||
        payload.noteScores.some(row=>!Array.isArray(row)||row.length!==4||
          !Number.isSafeInteger(row[0])||row[0]<0||!Number.isSafeInteger(row[1])||row[1]<=row[0]||
          !Number.isInteger(row[2])||row[2]<0||row[2]>127||!Number.isFinite(row[3])||row[3]<0||row[3]>1)))
        throw Error('invalid-transcription-note-scores');
      const artifact=await hashBrowserArtifact(file,{signal:options.signal,check});
      if(artifact.digest!==payload.sourceSha256)throw Error('transcription-source-mismatch');
      check();
    }
    return payload;
  }

  async function importAudioFile(file,options={}){
    const api=root.MusicStudio;
    if(!api||typeof originalImport!=='function')return{ok:false,message:'Music StudioのImport機能を読み込めません。'};
    if(processing)return{ok:false,busy:true,message:'音声をStem分離・MIDI化しています。'};
    // The helper may run for minutes. Bind its result to the review and project
    // visible when conversion began, not whichever song is open when it ends.
    const selectionAvailable=typeof api.selectedMidiProject==='function';
    const selected=selectionAvailable?api.selectedMidiProject():null;
    const projectSnapshot=JSON.stringify(selected??null),reviewSnapshot=JSON.stringify(api.state?.externalSongImport??null);
    const routeSnapshot=typeof root.location?.hash==='string'?root.location.hash:null;
    const sourceChanged=()=>routeSnapshot!==null&&root.location?.hash!==routeSnapshot||
      selectionAvailable&&JSON.stringify(api.selectedMidiProject()??null)!==projectSnapshot;
    const staleContext=()=>{
      if(JSON.stringify(api.state?.externalSongImport??null)!==reviewSnapshot)return true;
      return sourceChanged();
    };
    let importerStarted=false;
    processing=true;
    const controller=typeof root.AbortController==='function'?new root.AbortController():null;
    midiController=controller;
    const abort=()=>controller?.abort();
    options.signal?.addEventListener('abort',abort,{once:true});
    if(options.signal?.aborted)abort();
    const signal=controller?.signal||options.signal;
    const direct=options.mode==='transcribe';
    setStatus(direct?'Basic Pitchで直接MIDIへ変換しています。':'ローカルAudio HelperでStem分離とMIDI変換を実行しています。');
    try{
      const payload=await processAudioLocally(file,{...options,signal,reason:()=>staleContext()?'audio-import-context-changed':options.reason?.()}),bytes=decodeBase64(payload.midiBase64),midiName=safeMidiName(direct&&payload.transcriptionMode?`${String(file.name||'audio').replace(/\.[^.]+$/,'')}_${options.transcriptionInstrument?options.transcriptionInstrument+'_':''}${payload.transcriptionMode}.mid`:payload.midiFileName||`${String(file.name||'audio').replace(/\.[^.]+$/,'')}_stems.mid`);
      assertMidiHeader(bytes);
      const midiFile=makeMidiFile(bytes,midiName);
      if(staleContext()||options.reason?.())throw Error('audio-import-context-changed');
      if(signal?.aborted)throw Error('Abort');
      setStatus(direct?'MIDIへの変換が完了しました。Track Reviewへ取り込みます。':`分離完了：${Array.isArray(payload.stems)?payload.stems.join(' / ')||'Stem':'Stem'}。Music StudioへTrackとして取り込みます。`);
      importerStarted=true;
      const transcription=direct&&payload.transcriptionMode?{
        sourceFileName:String(file.name||''),sourceSha256:payload.sourceSha256,model:payload.model,
        mode:payload.transcriptionMode,detection:payload.detection,noteScores:payload.noteScores,
        ...(options.transcriptionInstrument?{instrument:options.transcriptionInstrument}:{})
      }:null;
      const result=await originalImport(midiFile,{signal,transcription,reason:()=>sourceChanged()?'audio-import-context-changed':options.reason?.()});
      const {midiBase64:unusedMidiBytes,...pipelineMetadata}=payload;
      if(result?.ok&&!result.refreshPending){
        setStatus(direct?'Basic PitchのMIDIをTrack Reviewへ取り込みました。':'Stem MIDIをTrack Reviewへ取り込みました。','success');
        const {audioPipelineError:previousError,...reviewState}=api.state.externalSongImport||{};
        api.state.externalSongImport={...reviewState,audioPipeline:{sourceFileName:String(file.name||''),midiFileName:midiName,stems:Array.isArray(payload.stems)?payload.stems.slice():[],bpm:payload.bpm??null,localOnly:true,...(direct?{model:payload.model,sourceSha256:payload.sourceSha256,confidenceAvailable:payload.noteScores?.length>0}:{})}};
      }else if(!result?.ok&&!result?.cancelled){
        setStatus(String(result?.message||'Stem MIDIのTrack Reviewへの取り込みを確認できませんでした。'),'error');
      }
      return{...(result||{ok:false,message:'MIDI取り込み結果を確認できませんでした。'}),audioPipeline:pipelineMetadata};
    }catch(error){
      if(!importerStarted&&signal?.aborted){
        if(!staleContext())setStatus('音声処理結果の取り込みを中止しました。');
        return {ok:false,cancelled:true};
      }
      const stale=!importerStarted&&staleContext(),failure=stale?Error('audio-import-context-changed'):error;
      const message=failure?.message||String(failure);
      if(!stale&&api.state){
        const previous=api.state.externalSongImport||{};
        const failure=`音声のStem分離 / MIDI化に失敗しました：${message}`;
        api.state.externalSongImport=Array.isArray(previous.tracks)&&previous.tracks.length
          ?{...previous,audioPipelineError:failure}
          :{...previous,status:'error',message:failure};
      }
      if(!stale)setStatus(`音声のStem分離 / MIDI化に失敗しました：${message}`,'error');
      return{ok:false,error:failure,message};
    }finally{options.signal?.removeEventListener('abort',abort);midiController=null;processing=false}
  }

  let transcriptionReference=null;

  function releaseTranscriptionReference(){
    if(!transcriptionReference)return;
    const {audio,url,menu,onToggle,button}=transcriptionReference;
    button.disabled=true;
    menu?.removeEventListener('toggle',onToggle);
    audio.pause();
    audio.hidden=true;
    audio.removeAttribute('src');
    audio.load();
    root.URL.revokeObjectURL(url);
    transcriptionReference=null;
  }

  async function loadTranscriptionReference(input){
    return openTranscriptionReference(input.closest('[data-transcription-reference]'),input.files?.[0],input);
  }

  async function loadStoredTranscriptionReference(button,index){
    const review=button.closest('[data-transcription-reference]');
    try{
      const saved=await root.MusicStudio.loadReferenceFile(review.dataset.projectId,'fileReferences',index);
      return await openTranscriptionReference(review,new root.File([saved.blob],saved.name,{type:saved.type}),null);
    }catch(_){
      if(review.isConnected)review.querySelector('[role="status"]').textContent='保存済みの元音声を確認できませんでした。';
      return false;
    }
  }

  let transcriptionReferenceRequest=0;
  async function openTranscriptionReference(review,file,input){
    if(!review?.isConnected)return false;
    const request=++transcriptionReferenceRequest;
    releaseTranscriptionReference();
    const audio=review.querySelector('audio'),status=review.querySelector('[role="status"]'),
      button=review.querySelector('[data-transcription-play]');
    status.textContent='';
    if(!file)return false;
    status.textContent='元音声を照合しています。';
    const menu=review.closest('details');
    const check=()=>{
      if(request!==transcriptionReferenceRequest||!review.isConnected||(input&&input.files?.[0]!==file)||(menu&&!menu.open))
        throw Error('transcription-reference-changed');
    };
    try{
      if(!isAudioFile(file)||!file.size||file.size>MAX_AUDIO_BYTES)throw Error('transcription-reference-size');
      const artifact=await hashBrowserArtifact(file,{check});check();
      if(artifact.digest!==review.dataset.transcriptionReference){
        status.textContent='変換に使った元音声と一致しません。';
        return false;
      }
      const url=root.URL.createObjectURL(file);
      const onToggle=()=>{
        if(menu.open)return;
        if(input)input.value='';
        status.textContent='';
        releaseTranscriptionReference();
      };
      menu?.addEventListener('toggle',onToggle);
      transcriptionReference={audio,url,menu,onToggle,button,review,status,file};
      button.disabled=false;
      audio.src=url;
      audio.hidden=false;
      status.textContent='元音声を確認しました。';
      return true;
    }catch(error){
      if(request===transcriptionReferenceRequest&&review.isConnected){
        if(error.message==='transcription-reference-changed'){
          if(input?.files?.[0]===file)input.value='';
          status.textContent='';
        }else status.textContent='元音声を確認できませんでした。';
      }
      return false;
    }
  }

  function previewTranscriptionCleanup(button){
    const section=button.closest('[data-transcription-cleanup]'),output=section.querySelector('[data-transcription-diff]');
    const review=section.parentElement.querySelector('[data-transcription-reference]'),app=root.MusicStudio;
    output.replaceChildren();
    try{
      if(transcriptionReference?.review!==review)throw Error('元音声を開いて照合してください。');
      const reference=transcriptionReference;
      const {token,changes}=app.previewTranscriptionCleanup(review.dataset.projectId,
        section.querySelector('[name="rawTrack"]').value,section.querySelector('[name="grid"]').value);
      const summary=root.document.createElement('p');
      summary.textContent=`開始位置の変更 ${changes.length}音。音高・長さ・音符数は保持します。`;
      output.append(summary);
      if(!changes.length)return;
      const list=root.document.createElement('ol');
      for(const change of changes){
        const row=root.document.createElement('li');
        row.textContent=`MIDI音高 ${change.pitch} · ${change.before} → ${change.after} tick`;
        list.append(row);
      }
      output.append(list);
      const approve=root.document.createElement('button'),cancel=root.document.createElement('button');
      approve.type=cancel.type='button';
      approve.textContent='差分を承認して別MIDIトラックに保存';
      cancel.textContent='整理を取り消す';
      output.append(approve,cancel);
      cancel.onclick=()=>output.replaceChildren();
      approve.onclick=async()=>{
        if(reference!==transcriptionReference||!output.isConnected){
          output.textContent='元音声を選び直して差分を確認してください。';
          return;
        }
        approve.disabled=cancel.disabled=true;
        const result=await app.approveTranscriptionCleanup(token,reference.file);
        if(output.isConnected)output.textContent=result.ok?'整理済みMIDIと元音声を保存しました。':result.error;
      };
    }catch(error){output.textContent=error.message;}
  }

  async function auditionTranscription(button,trackId,raw){
    const panel=button.closest('.music-external-track-review');
    const status=panel.querySelector('[data-transcription-reference] [role="status"]');
    transcriptionReference?.audio.pause();
    const result=await root.MusicStudio.auditionTranscriptionTrack(trackId,raw);
    if(status?.isConnected)status.textContent=result.ok?(raw?'生の採譜を再生しています。':'整理済みMIDIを再生しています。'):
      (result.error||'MIDIを試聴できませんでした。');
  }

  async function playTranscriptionReferenceNote(button){
    const reference=transcriptionReference;
    if(!reference||reference.button!==button||!button.isConnected)return false;
    const {audio,status,review}=reference,app=root.MusicStudio,session=app.state.midiEditor;
    const project=app.state.projects.find(item=>item.projectId===session?.projectId);
    const track=root.MusicStudioEditor?.currentTrack(session);
    const note=track?.notes.find(item=>item.id===session.selectedNoteId);
    if(!note||project?.importSource?.transcription?.sourceSha256!==review.dataset.transcriptionReference){
      status.textContent='MIDIエディターで比較する音符を選択してください。';
      return false;
    }
    const midi=session.midiData;
    const seconds=root.MusicStudioPlayback.tickDurationSeconds(0,note.startTick,midi.ppq,midi.tempoMap,midi.tempo);
    if(!Number.isFinite(audio.duration)||seconds>=audio.duration){
      status.textContent='元音声の読み込み完了と音符の位置を確認してください。';
      return false;
    }
    try{
      app.editorStopCandidateAudition();
      audio.currentTime=seconds;
      await audio.play();
      if(reference!==transcriptionReference)return false;
      status.textContent=`元音声 ${seconds.toFixed(2)} 秒から再生しています。`;
      return true;
    }catch(_){
      if(reference===transcriptionReference)status.textContent='元音声を再生できませんでした。';
      return false;
    }
  }

  function install(){
    const api=root.MusicStudio;
    if(installed||!api||typeof api.importExternalSongFile!=='function')return false;
    originalImport=api.importExternalSongFile.bind(api);
    api.importExternalSongFile=function(file){return isAudioFile(file)?importAudioFile(file):originalImport(file)};
    root.addEventListener?.('pagehide',releaseTranscriptionReference);
    api.audioStemMidiPipeline={VERSION,ENDPOINT,parseAudioInstruction,importAudioFile,importWavNotes,importSeparatedAudio,cancelSeparatedAudio,cancelAudioImport,loadTranscriptionReference,playTranscriptionReferenceNote,loadStoredTranscriptionReference,previewTranscriptionCleanup,auditionTranscription,hashBrowserArtifact,consumeBrowserArtifact,invalidateArtifactHash,isAudioFile,processAudioLocally,bootstrapIdentity,bootstrapLocal,stopLocal,bootstrapStatus,configureIdentity,connectIdentity,validateIdentity,validateProcessingReceipt,enhanceExternalInput,assertMidiHeader};
    installed=true;
    enhanceExternalInput();
    if(root.MutationObserver&&root.document?.body){
      observer=new root.MutationObserver(()=>{
        if(transcriptionReference&&!transcriptionReference.audio.isConnected)releaseTranscriptionReference();
        enhanceExternalInput();
      });
      observer.observe(root.document.body,{childList:true,subtree:true});
    }
    return true;
  }

  function installWhenReady(attempt=0){
    if(install())return;
    if(attempt<240)root.setTimeout?.(()=>installWhenReady(attempt+1),50);
  }

  root.MusicStudioAudioPipeline=Object.freeze({checkSeparationModel,VERSION,ENDPOINT,parseAudioInstruction,importAudioFile,importWavNotes,importSeparatedAudio,cancelSeparatedAudio,cancelAudioImport,loadTranscriptionReference,playTranscriptionReferenceNote,loadStoredTranscriptionReference,previewTranscriptionCleanup,auditionTranscription,hashBrowserArtifact,consumeBrowserArtifact,invalidateArtifactHash,isAudioFile,processAudioLocally,bootstrapIdentity,bootstrapLocal,stopLocal,bootstrapStatus,configureIdentity,connectIdentity,validateIdentity,validateProcessingReceipt,enhanceExternalInput,assertMidiHeader,install});
  if(root.__NOVA_LOCAL_HANDOFF||root.location?.hash?.startsWith('#nova-local=')){
    bootstrapState='BLOCKED';
    try{
      const handoff=root.__NOVA_LOCAL_HANDOFF||JSON.parse(new URLSearchParams(root.location.hash.slice('#nova-local='.length)).get('handoff'));
      root.history?.replaceState(null,'',root.location.pathname);
      bootstrapLocal(handoff).catch(()=>{});
    }catch(_){bootstrapState='BLOCKED'}
  }
  installWhenReady();
})(typeof window!=='undefined'?window:globalThis);
