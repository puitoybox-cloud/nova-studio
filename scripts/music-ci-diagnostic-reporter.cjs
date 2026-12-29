'use strict';
// Keep all Node test cases and their exit status. Print bounded diagnostics so
// a large binary/archive assertion cannot make the CI log uninspectable.
const {inspect,isDeepStrictEqual}=require('node:util');
const short=x=>inspect(x,{depth:1,maxArrayLength:4,maxStringLength:160,breakLength:100,compact:true}).slice(0,400);
function differences(a,b,path='$',out=[],depth=0){
 if(out.length>=6||Object.is(a,b))return out;
 if(depth>12||a==null||b==null||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b)){
  out.push(path+': actual='+short(a)+' expected='+short(b));return out;
 }
 if(isDeepStrictEqual(a,b))return out;
 const keys=new Set([...Object.keys(a),...Object.keys(b)]);
 if(!keys.size){out.push(path+': actual='+short(a)+' expected='+short(b));return out}
 for(const key of keys){
  if(out.length>=6)break;
  const p=path+'.'+key;
  if(!Object.hasOwn(a,key)||!Object.hasOwn(b,key)){out.push(p+': actual='+short(a[key])+' expected='+short(b[key]));continue}
  differences(a[key],b[key],p,out,depth+1);
 }
 return out;
}
module.exports=async function* (source){
 for await(const {type,data} of source){
  if(type==='test:pass'&&!data.skip&&!data.todo)yield 'PASS '+data.name+'\n';
  if(type==='test:fail'){
   const error=data.details?.error,reason=error?.cause||error;
   yield 'FAIL '+data.name+' ('+(data.file||'')+':'+(data.line||'')+')\n';
   yield '  '+String(reason?.message||reason||'failure').replace(/\n.*/s,'').slice(0,500)+'\n';
   if(reason&&'actual' in reason&&'expected' in reason)for(const difference of differences(reason.actual,reason.expected))yield '  '+difference+'\n';
   for(const line of String(reason?.stack||error?.stack||'').split('\n').filter(s=>/\bat\b/.test(s)).slice(0,8))yield '  '+line.slice(0,500)+'\n';
  }
  if(type==='test:summary'&&data.counts)yield 'SUMMARY '+JSON.stringify(data.counts)+'\n';
 }
};
