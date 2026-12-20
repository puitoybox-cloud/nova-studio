'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),out=path.resolve(process.argv[2]||'NOVA-iPad');
fs.mkdirSync(out);
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
let html=read('music-studio.html');
const assets=[...html.matchAll(/(?:src|href)="\.\/([\w.-]+)\?/g)].map(m=>m[1]);
assert(assets.includes('music-studio.js')&&assets.includes('music-studio-ipad-touch.js'));
for(const f of [...assets,'music-studio-vocal-worklet.js']){
  let code=read(f);
  if(f==='music-studio.js'){
    assert(code.includes("const DB_NAME='music-studio-projects'"));
    code=code.replace("const DB_NAME='music-studio-projects'","const DB_NAME='nova-ipad-trial-01'")
      .replace('accept=".nova" onchange="MusicStudio.previewLongWavArchive','onchange="MusicStudio.previewLongWavArchive')
      .replace('music-studio-full-wav_${now().slice(0,10)}.nova','iPad_${uuid()}.nova')
      .replace(/root\.localStorage/g,'root.novaTrialStorage');
  }
  fs.writeFileSync(path.join(out,f),code);
}
for(const f of ['trial.css','trial.js','sketch.js'])fs.copyFileSync(path.join(__dirname,f),path.join(out,f));
html=html.replace('</head>',`<link rel="stylesheet" href="./trial.css">
<script>
window.novaTrialStorage={
  getItem:k=>localStorage.getItem('ipad-trial:'+k),
  setItem:(k,v)=>localStorage.setItem('ipad-trial:'+k,v),
  removeItem:k=>localStorage.removeItem('ipad-trial:'+k)
};
</script></head>`).replace('</body>',`<script src="./sketch.js"></script>
<script src="./trial.js"></script></body>`);
fs.writeFileSync(path.join(out,'index.html'),html);
