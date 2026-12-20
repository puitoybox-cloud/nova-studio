'use strict';
function ipadSketch(index,instruction=''){
  const signature={numerator:4,denominator:4};
  const plan={signature,key:'C',bars:24,sections:[
    {id:'pre',startMeasure:1,endMeasure:8},
    {id:'chorus',startMeasure:9,endMeasure:24}
  ]};
  const seed=[60,62,64,67,69,67,64,62,64,65,67,72,71,69,67,64];
  const source=seed.map(pitch=>({pitch,velocity:86}));
  const {notes,profile}=MusicStudioAIComposition.themeSketch(plan,index,source,{low:57,high:76});
  const tracks=['melody','piano','bass','drums'].map((id,i)=>({
    id,name:['Melody','Piano','Bass','Drums'][i],channel:[1,2,3,10][i],
    program:[0,0,32,0][i],muted:false,
    notes:notes[id].map((n,k)=>({...n,id:id+'-'+k}))
  }));
  if(instruction.trim()){
    const clauses=instruction.split('。').map(s=>s.trim()).filter(Boolean);
    if(!clauses.length||clauses.some(s=>!/^(Bメロ|サビ)(は|を)(静かに|豪華に)$/.test(s)))
      throw Error('「Bメロは静かに」「サビは豪華に」の形で入力してください');
    const sections=plan.sections.map((range,i)=>({name:i?'chorus':'prechorus',range,roles:['piano','bass','drums']}));
    const {settings}=MusicStudioAIComposition.japaneseArrangement(instruction,{sectionArrangements:sections});
    for(const {range,density} of settings){
      if(!density)continue;
      const start=(range.startMeasure-1)*1920,end=range.endMeasure*1920;
      for(const track of tracks.slice(1)){
        track.notes=track.notes.filter(n=>{
          if(n.startTick<start||n.startTick>=end)return true;
          n.velocity=Math.max(1,Math.min(127,n.velocity+(density==='rich'?10:-18)));
          return density==='rich'||track.id!=='drums'||n.pitch===36||n.pitch===38;
        });
      }
    }
  }
  const title='iPad OP '+String.fromCharCode(65+index)+' '+profile;
  return {projectInput:{projectName:title,songTitle:title,bpm:170,timeSignature:'4/4',musicalSettings:{bars:24}},
    midiData:{version:1,ppq:480,tempo:170,timeSignature:signature,tracks}};
}
if(typeof module!=='undefined')module.exports=ipadSketch;
