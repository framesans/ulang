// Compares stored answers locally, preserving accents, articles, and meaningful spelling.
import { normalize } from './practice.mjs';
const punctuationFree = value=>value.replace(/\p{P}/gu,'');
export function characterDiff(actual,expected) {
  const a=[...actual],b=[...expected];let start=0,end=0;
  while(start<a.length&&start<b.length&&a[start]===b[start]) start++;
  while(end<a.length-start&&end<b.length-start&&a[a.length-1-end]===b[b.length-1-end]) end++;
  return {prefix:b.slice(0,start).join(''),actual:a.slice(start,a.length-end).join(''),expected:b.slice(start,b.length-end).join(''),suffix:end?b.slice(-end).join(''):''};
}
function distance(a,b) {
  if(Math.abs(a.length-b.length)>2) return 3;
  if(a.length>500||b.length>500) return 3;
  let row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++) {
    const next=[i];for(let j=1;j<=b.length;j++) next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));
    row=next;
  }
  return row[b.length];
}
export function wordDiff(actual,expected) {
  const a=normalize(actual).split(' ').slice(0,500),b=normalize(expected).split(' ').slice(0,500);
  const dp=Array.from({length:a.length+1},()=>new Uint16Array(b.length+1));
  for(let i=0;i<=a.length;i++) dp[i][0]=i;
  for(let j=0;j<=b.length;j++) dp[0][j]=j;
  for(let i=1;i<=a.length;i++) for(let j=1;j<=b.length;j++) dp[i][j]=Math.min(dp[i-1][j]+1,dp[i][j-1]+1,dp[i-1][j-1]+(a[i-1]===b[j-1]?0:1));
  let i=a.length,j=b.length;const changes=[];
  while(i||j) {
    if(i&&j&&dp[i][j]===dp[i-1][j-1]+(a[i-1]===b[j-1]?0:1)) {
      if(a[i-1]!==b[j-1]) changes.push({kind:'Different word',actual:a[i-1],expected:b[j-1],characters:characterDiff(a[i-1],b[j-1])});
      i--;j--;
    } else if(j&&dp[i][j]===dp[i][j-1]+1) {changes.push({kind:'Missing word',actual:'',expected:b[--j]});}
    else {changes.push({kind:'Extra word',actual:a[--i],expected:''});}
  }
  return changes.reverse();
}
function compareAnswer(input,stored,{ignorePunctuation=false,language='de'}={}) {
  let actual=normalize(input),expected=normalize(stored);
  if(ignorePunctuation) {actual=normalize(punctuationFree(actual));expected=normalize(punctuationFree(expected));}
  const changes=wordDiff(actual,expected);
  if(actual===expected) return {correct:true,label:'Correct',changes};
  if(actual.toLocaleLowerCase()===expected.toLocaleLowerCase()) return {correct:false,label:'Check capitalization',changes};
  if(language==='de') {
    const article=/^(der|die|das)\s+/iu;
    if(actual.replace(article,'')===expected.replace(article,'')&&article.test(expected)) return {correct:false,label:'Incorrect article',changes};
  }
  if(distance([...actual],[...expected])<=2) return {correct:false,label:'Almost correct — check spelling',changes};
  return {correct:false,label:'Does not match the stored answer',changes};
}

// Categories describe an observed text difference, never an inferred grammar diagnosis.
export function classifyMistake(input,stored,{ignorePunctuation=false,language='de'}={}) {
  let actual=normalize(input),expected=normalize(stored);
  if(ignorePunctuation){actual=normalize(punctuationFree(actual));expected=normalize(punctuationFree(expected));}
  if(actual===expected)return 'none';
  if(actual.toLocaleLowerCase()===expected.toLocaleLowerCase())return 'capitalization';
  const accents=value=>value.normalize('NFD').replace(/\p{M}/gu,'');
  if(accents(actual)===accents(expected))return 'diacritic';
  const article=/^(der|die|das)\s+/iu;
  if(language==='de'&&article.test(expected)&&actual.replace(article,'')===expected.replace(article,''))return 'article';
  const a=actual?actual.split(' '):[],b=expected?expected.split(' '):[];
  if(a.length===b.length&&[...a].sort().join(' ')===[...b].sort().join(' '))return 'word_order';
  const subsequence=(short,long)=>{let i=0;for(const word of long)if(word===short[i])i++;return i===short.length;};
  if(a.length<b.length&&subsequence(a,b))return 'missing_word';
  if(a.length>b.length&&subsequence(b,a))return 'extra_word';
  const edits=distance([...actual],[...expected]);
  if(edits<=2)return 'spelling';
  return 'unclassified';
}
export function evaluateAnswer(input,stored,options={}){
  const result=compareAnswer(input,stored,options),category=classifyMistake(input,stored,options);
  return {...result,category,automatic_outcome:result.correct?'correct':['spelling','diacritic','capitalization'].includes(category)?'near_match':'incorrect'};
}
