'use strict';
const assert=require('node:assert/strict');
const {writeFile}=require('node:fs/promises');
const cases=[
  ['凪のピアノ曲。変ロ長調、BPM 82。','水面に灯りがともる',82,'Bb'],
  ['街の灯を描く。ニ短調、テンポは96。','窓に残った星',96,'Dm'],
  ['イ短調ではなくヘ長調。BPM 104。','明日の庭へ走ろう',104,'F'],
  ['テンポは112ではなく、BPM 88。嬰ヘ短調。','白い息が夜へ溶ける',88,'F#m'],
  ['変ホ長調。テンポは101。','坂道に鐘がひびく',101,'Eb'],
  ['BPM 120は避け、BPM 74。ハ長調。','午後の机に便りを置く',74,'C'],
  ['ト長調を避け、ホ短調で。テンポは90。','欠けた月を見上げる',90,'Em'],
  ['キーはD、長音階。テンポは125。','橋を渡る青い風',125,'D'],
  ['短調の候補は選ばず、ロ長調。BPM 108。','静かな朝に口笛',108,'B'],
  ['嬰ハ短調、ＢＰＭ ８３。','帰り道がまだ見えない',83,'C#m'],
  ['速い案を取り消し、テンポは78。変イ長調。','消えそうな虹のそば',78,'Ab'],
  ['キーはGマイナーではなくイ長調。BPM 99。','届かなかった手紙を読む',99,'A']
];
async function main(){
  const base=new URL(process.env.NOVA_LYRICS_ORIGIN||'http://127.0.0.1:8878');
  assert.equal(base.hostname,'127.0.0.1');
  const status=await(await fetch(new URL('/__nova_generation/status',base))).json();
  const rows=[];
  for(const [brief,lyrics,bpm,key] of cases){
    try{
      const response=await fetch(new URL('/__nova_generation/plan',base),{method:'POST',
        headers:{Origin:base.origin,'X-Nova-Generation':status.token,'Content-Type':'application/json'},
        body:JSON.stringify({brief,lyrics}),signal:AbortSignal.timeout(75000)});
      const result=await response.json();
      rows.push({brief,lyrics,expected:{bpm,key},actual:result.plan,rawModel:result.modelPlan,model:result.model,
        error:result.error,match:response.ok&&result.plan?.bpm===bpm&&result.plan?.key===key});
    }catch(error){rows.push({brief,lyrics,expected:{bpm,key},match:false,error:error.message});}
  }
  const report={date:'2026-11-30 JST',purpose:'Local settings and explicit correction gate only',cases:rows.length,
    matchingSettings:rows.filter(row=>row.match).length,rows};
  if(process.env.NOVA_REAL_PLANNER_EVIDENCE)
    await writeFile(process.env.NOVA_REAL_PLANNER_EVIDENCE,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
