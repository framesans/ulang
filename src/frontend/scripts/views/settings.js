// Edits account learning goals and device-only appearance and local speech settings.
import { aiUsagePanel } from '../components/ai-usage.js';
import { appVersion } from '../../../shared/version.mjs';
import { api,readBuildInfo } from '../api.js';
import { $,announce } from '../utils/dom.js';
import { element,button } from '../components/elements.js';
import { deviceSettings,saveDeviceSettings } from '../utils/device-settings.js';
import { speech,speeds,voiceHelp } from '../audio/speech.js';
import { modeNames } from '../../../shared/practice.mjs';
import { languageName } from './home.js';
let unsubscribe,version=0;
function selectField(label,values,current) {
  const wrap=element('label',label),select=element('select');
  for(const [value,name] of values) select.append(new Option(name,value));
  select.value=String(current);wrap.append(select);return {wrap,input:select};
}
function numberField(label,value,min,max) {
  const wrap=element('label',label),input=element('input');Object.assign(input,{type:'number',value,min,max,required:true,step:1});wrap.append(input);return {wrap,input};
}
function checkField(label,checked,change) {
  const wrap=element('label',undefined,'check-row'),input=element('input');input.type='checkbox';input.checked=checked;input.onchange=()=>change(input.checked);wrap.append(input,label);return wrap;
}
export async function renderSettings() {
  unsubscribe?.();const current=++version;
  const prefs=await api('preferences');if(current!==version)return;
  const settings=deviceSettings(),root=$('settings-page');root.replaceChildren();
  root.append(element('h1','Settings'),element('p','Learning goals, audio, appearance and backups.','intro'));
  const layout=element('div',undefined,'settings-grid'),learning=element('form',undefined,'panel');learning.append(element('h2','Learning'),element('p','Saved to your account. Shared across all your decks and devices.','section-copy'));
  const fields={};
  for(const [key,label,min,max] of [['new_cards_per_day','New cards per day',0,100],['daily_review_goal','Daily review goal',1,500],['practice_size','Default practice session size',1,100]]) {
    const field=numberField(label,prefs[key],min,max);fields[key]=field.input;learning.append(field.wrap);
  }
  for(const [key,label,values] of [['practice_order','Practice order',[['random','Randomized'],['original','Original order']]],['practice_mode','Default practice mode',Object.entries(modeNames)]]) {
    const field=selectField(label,values,prefs[key]);fields[key]=field.input;learning.append(field.wrap);
  }
  const zone=element('label','Learning timezone'),zoneInput=element('input');zoneInput.value=prefs.time_zone;zoneInput.required=true;fields.time_zone=zoneInput;zone.append(zoneInput);learning.append(zone,element('p','IANA timezone, e.g. Europe/Berlin. Daily limits reset at midnight here. Existing due times remain unchanged.','small'));
  const status=element('p',undefined,'error');status.setAttribute('role','status');
  const save=element('button','Save learning settings','primary');save.type='submit';learning.append(status,save);
  learning.onsubmit=async event=>{
    event.preventDefault();save.disabled=true;status.textContent='Saving…';
    const values=Object.fromEntries(Object.entries(fields).map(([key,input])=>[key,input.type==='number'?input.valueAsNumber:input.value]));
    try {await api('preferences',values);status.className='success';status.textContent='Learning settings saved.';}
    catch(error) {status.className='error';status.textContent=error.message;}finally {save.disabled=false;}
  };
  const device=element('div',undefined,'settings-stack'),audio=element('section',undefined,'panel');audio.append(element('h2','Audio'),element('p','Local device voices only. Vocabulary never goes to an external speech service.','section-copy'));
  const audioStatus=element('p',undefined,'small');audioStatus.setAttribute('role','status');
  const voices=element('div');
  function voiceControls() {
    voices.replaceChildren();
    for(const [code,name] of Object.entries(languageName)) {
      const available=speech().localVoices(code);
      const automatic=speech().voiceFor(code),saved=deviceSettings().voices[code];
      const describe=voice=>voice.name+' ('+voice.lang+')';
      const label=automatic?'Automatic · '+describe(automatic):'No local voice';
      const field=selectField(name+' voice',[['',label],...available.map(voice=>[voice.voiceURI,describe(voice)])],available.some(voice=>voice.voiceURI===saved)?saved:'');
      field.input.disabled=!available.length;
      field.input.onchange=()=>saveDeviceSettings({voices:{...deviceSettings().voices,[code]:field.input.value}});
      voices.append(field.wrap);
      if(!available.length) voices.append(element('p','No local '+name+' voice. '+voiceHelp,'small'));
      const test=button('Test '+name+' voice',async()=>{
        const result=await speech().speak({de:'Der Schiedsrichter pfeift das Spiel an.',en:'Hello. Time for a little practice.',id:'Halo. Saatnya berlatih.'}[code],code,{speed:deviceSettings().speed,preferred:deviceSettings().voices[code]});
        audioStatus.textContent=result.status==='ended'?'Voice test complete.':result.message??'Playback stopped.';
      });test.disabled=!available.length;voices.append(test);
    }
  }
  voiceControls();unsubscribe=speech().subscribe(voiceControls);audio.append(voices);
  const speed=selectField('Speech speed',speeds.map(value=>[value,value+'×']),settings.speed);speed.input.onchange=()=>saveDeviceSettings({speed:Number(speed.input.value)});audio.append(speed.wrap);
  const slow=selectField('Slow pronunciation',[[0.6,'0.6×'],[0.75,'0.75×']],settings.slowSpeed);slow.input.onchange=()=>saveDeviceSettings({slowSpeed:Number(slow.input.value)});audio.append(slow.wrap);
  audio.append(checkField('Automatically pronounce visible prompts',settings.autoSpeak,value=>saveDeviceSettings({autoSpeak:value})));
  const pause=numberField('Hands-free pause (seconds)',settings.pause,1,10);pause.input.onchange=()=>{if(pause.input.checkValidity())saveDeviceSettings({pause:pause.input.valueAsNumber});};audio.append(pause.wrap,audioStatus,button('Stop audio',()=>speech().stop()));
  const appearance=element('section',undefined,'panel');appearance.append(element('h2','Appearance'));
  const theme=selectField('Color theme',[['light','Light'],['dark','Dark'],['system','System']],settings.theme);theme.input.onchange=()=>saveDeviceSettings({theme:theme.input.value});appearance.append(theme.wrap,checkField('Reduce motion',settings.reducedMotion,value=>saveDeviceSettings({reducedMotion:value})));
  const data=element('section',undefined,'panel');data.append(element('h2','Data management'),element('p','Inspect or clear practice history, export a full v2 backup, recover an empty library, or merge legacy JSON/CSV vocabulary.','section-copy'),button('Open Data Management',()=>$('data-management').click()),element('p','Full v2 backups include account learning goals. Typed answers and recordings are never stored in history. Device voices and appearance stay on this device.','small'));
  device.append(appearance,audio,data,aiUsagePanel());layout.append(learning,device);root.append(layout);
  const about=element('p','Ulang '+appVersion+' · Build information unavailable.','app-version');root.append(about);
  void readBuildInfo().then(info=>{if(current===version)about.textContent='Ulang '+info.version+' · Build '+info.build+' · Learn. Repeat. Remember.';}).catch(()=>{});
  announce('');
}
export function leaveSettings(){version++;unsubscribe?.();unsubscribe=null;}
