// Verifies dashboard actions, real count rendering, safe text and legacy URLs.
import test from 'node:test';
import assert from 'node:assert/strict';
class Node {
  constructor(tag='div'){this.tag=tag;this.children=[];this.dataset={};this.hidden=false;this.style={setProperty(){}};this.text='';}
  set textContent(value){this.text=String(value);this.children=[];}
  get textContent(){return this.text+this.children.map(child=>child.textContent).join('');}
  set innerHTML(_){throw new Error('Untrusted HTML must not be used.');}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.text='';this.children=children;}
  setAttribute(){}
}
function flatten(node){return [node,...node.children.flatMap(flatten)];}
test('Today requests summaries only, uses the right primary action and handles an empty library',async t=>{
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id);};
  Object.defineProperty(globalThis,'document',{value:{getElementById:get,createElement:tag=>new Node(tag),querySelectorAll:()=>[]},configurable:true});t.after(()=>delete globalThis.document);
  const base={decks:1,cards:42,completed:8,due_count:12,later_count:4,new_count:3,preferences:{daily_review_goal:30},recent_decks:[{id:'one',name:'<script>Untrusted</script>',source_lang:'de',target_lang:'en',card_count:42,due_count:12,new_count:3}],forecast:[{start:Date.now(),count:4}],time_zone:'Europe/Berlin',next_scheduled_at:Date.now()+600000};
  let response=base;const paths=[];
  t.mock.method(globalThis,'fetch',async path=>{paths.push(path);if(path==='/api/session')return Response.json({identity:'owner'});if(path.startsWith('/api/dashboard?'))return Response.json(response);throw new Error('Unexpected request '+path);});
  const {renderHome}=await import('../src/frontend/scripts/views/home.js');await renderHome();
  const root=get('home-page');assert.match(root.textContent,/Continue learning · 15/);assert.match(root.textContent,/<script>Untrusted<\/script>/);
  assert.equal(flatten(root).find(node=>node.className?.includes('learning-action')).href,'/study');
  assert.ok(paths.every(path=>path==='/api/session'||path.startsWith('/api/dashboard?')));
  response={...base,due_count:0,new_count:0};await renderHome();assert.equal(flatten(root).find(node=>node.className?.includes('learning-action')).href,'/practice');
  assert.equal(flatten(root).find(node=>node.textContent==='Scheduled review (SRS)').href,'/study');
  response={...base,cards:0,decks:0};await renderHome();assert.match(root.textContent,/Create your first deck/);assert.doesNotMatch(root.textContent,/due now/);
  assert.equal(flatten(root).find(node=>node.textContent==='Scheduled review (SRS)').href,'/study');
});
test('legacy deck and study URLs and modern refresh routes resolve consistently',async t=>{
  const {routeLocation}=await import('../src/frontend/scripts/navigation.js');
  Object.defineProperty(globalThis,'location',{value:new URL('https://recall.test/?deck=one'),configurable:true,writable:true});t.after(()=>delete globalThis.location);
  assert.equal(routeLocation().page,'decks');assert.equal(routeLocation().deck,'one');
  globalThis.location=new URL('https://recall.test/#study?deck=one');assert.equal(routeLocation().page,'study');assert.equal(routeLocation().deck,'one');
  globalThis.location=new URL('https://recall.test/study');assert.equal(routeLocation().page,'study');assert.equal(routeLocation().deck,null);
  globalThis.location=new URL('https://recall.test/practice?mode=typing&difficult=true');assert.equal(routeLocation().mode,'typing');assert.equal(routeLocation().difficult,true);
  globalThis.location=new URL('https://recall.test/decks?scope=all');assert.equal(routeLocation().globalOnly,true);
  globalThis.location=new URL('https://recall.test/settings#main');assert.equal(routeLocation().page,'settings');
  globalThis.location=new URL('https://recall.test/insights');assert.equal(routeLocation().page,'insights');
});

test('Insights displays actual weekly counts and an honest empty state',async t=>{
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id);};
  Object.defineProperty(globalThis,'document',{value:{getElementById:get,createElement:tag=>new Node(tag),querySelectorAll:()=>[]},configurable:true});t.after(()=>delete globalThis.document);
  let data={completed:2,time_zone:'UTC',forecast:[],activity:[{start:Date.now(),count:2,unique_cards:1,again:1,hard:0,good:1,easy:0}]};
  t.mock.method(globalThis,'fetch',async()=>Response.json(data));
  const {renderInsights}=await import('../src/frontend/scripts/views/insights.js');await renderInsights();
  assert.match(get('insights-page').textContent,/2review events/);assert.match(get('insights-page').textContent,/1days with reviews/);
  data={...data,completed:0,activity:[]};await renderInsights();assert.match(get('insights-page').textContent,/Your first review will appear here/);
  assert.equal(flatten(get('insights-page')).find(node=>node.textContent==='Start scheduled review').href,'/study');
});
