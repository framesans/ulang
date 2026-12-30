// Checks that device settings persist only the intended non-sensitive preferences.
import test from 'node:test';
import assert from 'node:assert/strict';

test('appearance and voice preferences persist locally, with validated defaults for damaged storage',async t=>{
 const storage=new Map([['recall-device-settings',JSON.stringify({theme:'bad',speed:100,pause:-1,voices:{de:'local-de',other:'bad'},identity:'private',token:'secret'})]]);
 const doc={documentElement:{dataset:{}}};
 Object.defineProperty(globalThis,'window',{value:{localStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)}},configurable:true});
 Object.defineProperty(globalThis,'document',{value:doc,configurable:true});t.after(()=>{delete globalThis.window;delete globalThis.document;});
 const {deviceSettings,saveDeviceSettings,applyAppearance}=await import('../src/frontend/scripts/utils/device-settings.js');
 assert.equal(deviceSettings().theme,'system');assert.equal(deviceSettings().speed,1);assert.equal(deviceSettings().pause,3);
 assert.deepEqual(deviceSettings().voices,{de:'local-de'});assert.equal(deviceSettings().identity,undefined);
 saveDeviceSettings({theme:'dark',reducedMotion:true,speed:0.75});applyAppearance();
 assert.deepEqual(doc.documentElement.dataset,{theme:'dark',motion:'reduced'});
 const persisted=JSON.parse(storage.get('recall-device-settings'));assert.equal(persisted.theme,'dark');assert.equal(persisted.speed,0.75);assert.equal(persisted.token,undefined);
});
