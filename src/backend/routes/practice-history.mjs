// Exposes bounded practice-history operations behind the Worker's existing authentication.
import { json } from '../lib/responses.mjs';
import { PracticeError,fields,requireValue,sessionInput,attemptInput,uuid } from '../lib/practice-history.mjs';
import { startSession,sessionFor,recordAttempt,finishSession,historyPage,practiceSummary,clearHistory } from '../db/practice.mjs';
import { getPreferences } from '../db/preferences.mjs';
import { studyCalendar } from '../lib/calendar.mjs';
export async function practiceHistory(db,owner,path,body,params=new URLSearchParams()){
  try{
    const now=Date.now();
    if(body!==undefined){
      if(path==='sessions')return json(await startSession(db,owner,sessionInput(body),now),201);
      if(path==='clear'){fields(body,['confirmation']);requireValue(body.confirmation==='CLEAR PRACTICE HISTORY','Confirm clearing practice history.');return json(await clearHistory(db,owner));}
      const match=/^sessions\/([^/]+)\/(attempts|finish)$/.exec(path);
      if(!match||!uuid(match[1]))throw new PracticeError('Practice route not found.',404);
      const session=await sessionFor(db,owner,match[1]);
      if(!session)throw new PracticeError('Practice session not found.',404);
      if(match[2]==='attempts')return json(await recordAttempt(db,owner,session,attemptInput(body,session.mode),now));
      fields(body,['status']);requireValue(['completed','abandoned'].includes(body.status),'Choose completed or abandoned.');
      return json(await finishSession(db,owner,session.id,body.status,now));
    }
    if(['history','mistakes','sessions'].includes(path)){
      const limit=Number(params.get('limit')??50);requireValue(Number.isInteger(limit)&&limit>=1&&limit<=100,'Page size must be 1–100.');
      let cursor=[8640000000000000,'~'];
      if(params.has('cursor')){try{cursor=JSON.parse(params.get('cursor'));}catch{throw new PracticeError('Invalid history cursor.');}}
      requireValue(Array.isArray(cursor)&&cursor.length===2&&Number.isSafeInteger(cursor[0])&&cursor[0]>=0&&typeof cursor[1]==='string'&&cursor[1].length<=100,'Invalid history cursor.');
      return json(await historyPage(db,owner,{limit,cursor,mistakes:path==='mistakes',sessions:path==='sessions'}));
    }
    if(path==='summary'){
      const days=Number(params.get('days')??7);requireValue(Number.isInteger(days)&&days>=1&&days<=366,'Choose 1–366 days.');
      const prefs=await getPreferences(db,owner),calendar=studyCalendar(prefs.time_zone,now);
      return json({...await practiceSummary(db,owner,calendar.midnight(1-days),now),time_zone:prefs.time_zone});
    }
    throw new PracticeError('Practice route not found.',404);
  }catch(error){if(error instanceof PracticeError)return json({error:error.message,code:error.code},error.status);throw error;}
}
