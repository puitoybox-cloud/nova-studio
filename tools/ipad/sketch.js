'use strict';
function ipadSketch(index){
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
  const title='iPad OP '+String.fromCharCode(65+index)+' '+profile;
  return {projectInput:{projectName:title,songTitle:title,bpm:170,timeSignature:'4/4',musicalSettings:{bars:24}},
    midiData:{version:1,ppq:480,tempo:170,timeSignature:signature,tracks}};
}
if(typeof module!=='undefined')module.exports=ipadSketch;
