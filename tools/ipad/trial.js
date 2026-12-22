'use strict';
(async()=>{
  const d=document.createElement('dialog');
  d.id='ipad-check';
  d.innerHTML=`<h1>Music Studio　iPad 体験版</h1>
  <p>横向きでお試しください。検証用の保存領域を使います。</p>
  <output id="info"></output>
  <div id="ipad-pad">ここを指や Apple Pencil でなぞる</div>
  <button id="tone">テスト音</button><button id="mic">3秒録音</button>
  <audio controls hidden></audio>
  <output role="status" id="result">起動中…</output>
  <p>端末内で作曲　Bメロ8小節 ＋ サビ16小節<br>170 BPM・4楽器・ルール方式</p>
  <label>伴奏の定型指示（任意）<br><input id="direction" maxlength="60" placeholder="Bメロは静かに。サビは豪華に"></label><br>
  <select aria-label="作曲パターン"><option>A　跳ねる八分</option><option>B　裏拍</option><option>C　ロングトーン</option><option>D　四つ打ち</option><option>E　応答</option></select>
  <button class="start" id="compose">新しい曲を作る</button><br>
  <button id="scale">音階で始める</button><button id="backup">バックアップ</button><button id="home">ホームへ</button>`;
  document.body.append(d);
  const el=s=>d.querySelector(s),say=t=>el('#result').textContent=t;
  const lock=v=>d.querySelectorAll('button,select,input').forEach(b=>b.disabled=v);
  let url,ctx;
  function clear(){
    const a=el('audio');a.pause();a.hidden=true;a.removeAttribute('src');
    if(url)URL.revokeObjectURL(url);
    url=null;
  }
  d.addEventListener('close',()=>{clear();ctx?.close().catch(()=>{})});
  d.oncancel=e=>{if(el('#mic').disabled)e.preventDefault()};
  d.showModal();lock(true);
  const info=()=>el('#info').textContent=innerWidth+' × '+innerHeight+'　'+
    (isSecureContext?'安全な接続':'localhost で開いてください')+'　'+
    (navigator.mediaDevices?.getUserMedia&&window.MediaRecorder?'録音APIあり':'簡易録音不可');
  info();window.addEventListener('resize',info);
  const pad=el('#ipad-pad');
  pad.onpointerdown=pad.onpointermove=e=>{
    if(e.buttons)pad.textContent=({touch:'指',pen:'ペン',mouse:'マウス'})[e.pointerType]+'　筆圧 '+e.pressure.toFixed(2);
  };
  function action(id,fn){
    el('#'+id).onclick=async()=>{lock(true);try{await fn()}catch(e){say('確認が必要です　'+e.message)}finally{lock(false)}};
  }
  action('tone',async()=>{
    ctx??=new AudioContext();await ctx.resume();
    const osc=ctx.createOscillator(),gain=ctx.createGain();
    osc.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(.06,ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.55);
    osc.start();osc.stop(ctx.currentTime+.6);say('短い音が聞こえたか確認してください');
  });
  action('mic',async()=>{
    if(!isSecureContext||!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)
      throw Error('録音には対応ブラウザで localhost または HTTPS 接続が必要です');
    el('audio').pause();say('マイクの許可を待っています');
    let stream;
    try{stream=await navigator.mediaDevices.getUserMedia({audio:true})}
    catch(e){
      if(e.name==='NotAllowedError')throw Error('マイクの使用が許可されていません。サイトのマイク設定を確認してから再試行してください');
      throw e;
    }
    try{
      const rec=new MediaRecorder(stream),chunks=[];
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{if(rec.state!=='inactive')rec.stop()},3000);
        rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
        rec.onstop=()=>{clearTimeout(timer);resolve()};
        rec.onerror=e=>{clearTimeout(timer);reject(e.error||Error('録音エラー'))};
        try{rec.start()}catch(e){clearTimeout(timer);reject(e);return}
        say('録音中… 3秒で停止します');
      });
      if(!chunks.length)throw Error('音声データなし');
      const next=URL.createObjectURL(new Blob(chunks,{type:rec.mimeType||chunks[0].type}));
      clear();url=next;
      el('audio').src=url;el('audio').hidden=false;say('▶ で確認できます。画面を閉じると破棄します');
    }finally{stream.getTracks().forEach(t=>t.stop())}
  });
  action('home',()=>d.close());
  action('backup',()=>{d.close();MusicStudio.goBackup()});
  async function open(p){
    if(!p?.projectId)throw Error('新規曲を保存できません');
    d.close();MusicStudio.openMidiEditor(p.projectId);
  }
  action('scale',async()=>open(await MusicStudio.createMidiTestProject()));
  action('compose',async()=>open(await MusicStudio.createAIProject(ipadSketch(el('select').selectedIndex,el('#direction').value))));
  try{
    await MusicStudio.ready;
    if(MusicStudio.DB_NAME!=='nova-ipad-trial-01')throw Error('検証用データベースの設定を確認してください');
    if(MusicStudio.state.persistenceUnavailable)throw Error('一時保存のみです。Safariの通常タブで開き直してください');
    lock(false);say('準備できました。音量を下げてからお試しください');
  }catch(e){say('起動エラー　'+e.message)}
})();
