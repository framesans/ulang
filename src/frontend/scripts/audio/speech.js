// Speaks only with an explicitly selected local voice, and cancels stale playback.
export const languageTags = {de:'de-DE',en:'en-US',id:'id-ID'};
export const speeds = [0.6,0.75,1,1.25];
export const voiceHelp = 'Install a voice for this language in your device’s speech settings, then reload Ulang. Only voices reported as local are used.';
function locale(value) {
  try { return Intl.getCanonicalLocales(String(value??'').replaceAll('_','-'))[0]??''; }
  catch { return ''; }
}
export function createSpeech({synthesis=globalThis.speechSynthesis,Utterance=globalThis.SpeechSynthesisUtterance,setTimer=setTimeout,clearTimer=clearTimeout}={}) {
  let voices=[],active=null,last=null,generation=0;
  const subscribers=new Set();
  const available=Boolean(synthesis&&Utterance);
  function discover() {
    const previous=voices.map(voice=>voice.voiceURI+'|'+voice.lang).join('\n');
    try { voices=available?synthesis.getVoices().filter(voice=>voice.localService===true):[]; }
    catch { voices=[]; }
    if(previous!==voices.map(voice=>voice.voiceURI+'|'+voice.lang).join('\n')) {
      for(const listener of subscribers) listener();
    }
  }
  function localVoices(language) {
    const base=locale(language).split('-')[0];
    return base?voices.filter(voice=>locale(voice.lang).split('-')[0]===base):[];
  }
  function voiceFor(language,preferred) {
    const matching=localVoices(language),code=locale(language);
    const chosen=preferred&&matching.find(voice=>voice.voiceURI===preferred);
    if(chosen)return chosen;
    const tag=languageTags[code]??code;
    const exact=matching.filter(voice=>locale(voice.lang)===tag);
    // macOS may list character voices ahead of the standard German voice.
    if(tag==='de-DE') {
      const anna=exact.find(voice=>/^Anna\b/i.test(voice.name));
      if(anna)return anna;
    }
    return exact.find(voice=>voice.default)??exact[0]??matching[0];
  }
  function stop() {
    generation++;
    if(active) { clearTimer(active.timer);active.resolve({status:'cancelled'});active=null; }
    if(available) { try { synthesis.cancel(); } catch { /* The browser may have suspended speech. */ } }
  }
  function speak(text,language,{speed=1,preferred}={}) {
    stop();discover();
    const voice=voiceFor(language,preferred);
    if(!available||!voice) return Promise.resolve({status:'unavailable',message:voiceHelp});
    if(!String(text??'').trim()) return Promise.resolve({status:'empty'});
    last={text,language,options:{speed,preferred}};
    const token=generation;
    return new Promise(resolve=>{
      const utterance=new Utterance(String(text));
      utterance.voice=voice;utterance.lang=locale(voice.lang);utterance.rate=speeds.includes(Number(speed))?Number(speed):1;
      function finish(result) {
        if(token!==generation||!active) return;
        clearTimer(active.timer);active=null;resolve(result);
      }
      utterance.onend=()=>finish({status:'ended'});
      utterance.onerror=()=>finish({status:'error',message:'Audio stopped. Tap Play to try again.'});
      // Some mobile browsers suspend speech without an event; never advance silently.
      const timer=setTimer(()=>{if(token!==generation||!active)return;finish({status:'error',message:'Audio paused by the browser. Tap Play or Resume.'});stop();},Math.min(120000,10000+String(text).length*300));
      active={resolve,timer};
      try {synthesis.speak(utterance);} catch {finish({status:'error',message:'Audio could not start. Tap Play again.'});}
    });
  }
  synthesis?.addEventListener?.('voiceschanged',discover);
  discover();
  return {speak,stop,available,localVoices,voiceFor,refresh:discover,
    replay:()=>last?speak(last.text,last.language,last.options):Promise.resolve({status:'empty'}),
    subscribe(listener){subscribers.add(listener);return()=>subscribers.delete(listener);},
    dispose(){stop();subscribers.clear();synthesis?.removeEventListener?.('voiceschanged',discover);},
  };
}
let instance;
export const speech = () => instance??=createSpeech();
