// Ensures a local rebuild offers a guarded refresh without interrupting in-memory work.
import test from 'node:test';
import assert from 'node:assert/strict';
import { connectBuildUpdates } from '../src/frontend/scripts/utils/build-updates.js';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('new local builds never auto-reload and respect pending review/dialog guards',async t=>{
  const notice={hidden:true},button={},nodes={'build-update':notice,'reload-build':button};
  let current='first',poll,allowed=false,reloads=0;
  Object.defineProperty(globalThis,'document',{value:{getElementById:id=>nodes[id],hidden:false},configurable:true});
  Object.defineProperty(globalThis,'location',{value:{reload:()=>reloads++},configurable:true});
  t.after(()=>{delete globalThis.document;delete globalThis.location;});
  t.mock.method(globalThis,'setInterval',fn=>{poll=fn;return 1;});t.mock.method(globalThis,'clearInterval',()=>{});
  t.mock.method(globalThis,'fetch',async()=>Response.json({version:'1.3.0',build:current,development:true}));
  const stop=connectBuildUpdates(()=>allowed);await tick();assert.equal(notice.hidden,true);
  current='second';await poll();assert.equal(notice.hidden,false);assert.equal(button.disabled,true);assert.equal(reloads,0);
  button.onclick();assert.equal(reloads,0,'guard is rechecked at the moment of refresh');
  allowed=true;await poll();assert.equal(button.disabled,false);assert.equal(reloads,0);
  button.onclick();assert.equal(reloads,1);stop();
});
test('production metadata stops polling and malformed responses do not reload',async t=>{
  let poll,cleared=0,broken=true;const nodes={'build-update':{hidden:true},'reload-build':{}};
  Object.defineProperty(globalThis,'document',{value:{getElementById:id=>nodes[id],hidden:false},configurable:true});t.after(()=>delete globalThis.document);
  t.mock.method(globalThis,'setInterval',fn=>{poll=fn;return 1;});t.mock.method(globalThis,'clearInterval',()=>cleared++);
  t.mock.method(globalThis,'fetch',async()=>broken?new Response('<html>login</html>'):Response.json({version:'1.3.0',build:'production',development:false}));
  const stop=connectBuildUpdates(()=>true);await tick();assert.equal(nodes['build-update'].hidden,true);
  broken=false;await poll();assert.equal(cleared,1);assert.equal(nodes['build-update'].hidden,true);stop();
});
