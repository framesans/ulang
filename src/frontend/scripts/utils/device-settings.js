// Persists only non-sensitive display and speech preferences on this device.
const defaults = {theme:'system',reducedMotion:false,speed:1,slowSpeed:0.6,autoSpeak:false,pause:3,voices:{}};
let memory;
export function deviceSettings() {
  if (!memory) {
    try {
      const saved=JSON.parse(globalThis.window?.localStorage?.getItem('recall-device-settings')??'{}');
      memory={...defaults};
      if(saved&&typeof saved==='object') {
        if(['light','dark','system'].includes(saved.theme))memory.theme=saved.theme;
        for(const key of ['speed','slowSpeed'])if([0.6,0.75,1,1.25].includes(saved[key]))memory[key]=saved[key];
        for(const key of ['reducedMotion','autoSpeak'])if(typeof saved[key]==='boolean')memory[key]=saved[key];
        if(Number.isInteger(saved.pause)&&saved.pause>=1&&saved.pause<=10)memory.pause=saved.pause;
        memory.voices=Object.fromEntries(['de','en','id'].filter(key=>typeof saved.voices?.[key]==='string').map(key=>[key,saved.voices[key]]));
      }
    }
    catch { memory={...defaults}; }
  }
  return memory;
}
export function saveDeviceSettings(values) {
  memory={...deviceSettings(),...values};
  try { globalThis.window?.localStorage?.setItem('recall-device-settings',JSON.stringify(memory)); } catch { /* Settings still work in this tab. */ }
  applyAppearance();
  return memory;
}
export function applyAppearance() {
  const settings=deviceSettings();
  if (!globalThis.document?.documentElement) return;
  document.documentElement.dataset.theme=settings.theme;
  document.documentElement.dataset.motion=settings.reducedMotion?'reduced':'system';
}
