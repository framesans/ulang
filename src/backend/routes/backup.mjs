// Provides authenticated download, preview and confirmed merge operations.
import { readBackupSnapshot, applyImport } from '../db/backup.mjs';
import { validateBackup, ImportError, MAX_BACKUP_BYTES, byteLength } from '../lib/backup-format.mjs';
import { csvPage } from '../db/backup-export.mjs';
import { backupLimits, MAX_TRANSFER_BYTES } from '../lib/backup-v2.mjs';
import { csvBackup, serializeCSV, serializeCSVRows } from '../lib/csv.mjs';
import { digest, planImport } from '../lib/backup-plan.mjs';
import { json } from '../lib/responses.mjs';

function download(text,extension) {
  const stamp = new Date().toISOString().slice(0,19).replace('T','-').replaceAll(':','');
  return new Response(text,{headers:{
    'Content-Type':extension==='json'?'application/json; charset=utf-8':'text/csv; charset=utf-8',
    'Content-Disposition':'attachment; filename="recall-backup-'+stamp+'.'+extension+'"',
    'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
  }});
}
const handle = error => {
  if (error instanceof ImportError) return json({error:error.message,code:'invalid_import'},error.status);
  throw error;
};

export async function exportData(db,owner,params) {
  try {
    if(params.get('format')==='csv')return await exportVocabulary(db,owner,params.get('deck')??'');
    const {data} = await readBackupSnapshot(db,owner);
    const backup={app:'recall-flashcards',version:1,exported_at:Date.now(),...data};
    validateBackup(backup);
    return download(JSON.stringify(backup),'json');
  } catch(error) { return handle(error); }
}

export function csvTemplate() {
  return download(serializeCSV([['German','de','en','der Apfel','apple','Ich esse einen Apfel.','I eat an apple.','Plural: Äpfel']]),'csv');
}

export async function importData(db,owner,body,commit) {
  try {
    const snapshot=await readBackupSnapshot(db,owner);
    let incoming,errors=[];
    if (body.format==='json') incoming=validateBackup(body.data);
    else if (body.format==='csv') {
      const target=body.target_deck_id ? snapshot.data.decks.find(deck=>deck.id===body.target_deck_id) : null;
      if (body.target_deck_id && !target) return json({error:'Destination deck unavailable.'},404);
      ({data:incoming,errors}=csvBackup(body.data,target,Date.now()));
    } else throw new ImportError('Choose JSON or CSV.');
    const revision=await digest(JSON.stringify([owner,snapshot.version,body.format,body.target_deck_id ?? null,body.data]));
    const plan=await planImport(owner,incoming,snapshot.data,{csv:body.format==='csv',errors});
    const result={summary:plan.summary,crossDeckWarnings:plan.crossDeckWarnings,details:plan.details,errors:plan.errors,revision};
    if (!commit) return json(result);
    if (body.confirmed!==true || body.revision!==revision)
      return json({code:'stale_preview',error:'The preview is outdated. Preview again before restoring.'},409);
    try { await applyImport(db,owner,snapshot.version,plan.changes); }
    catch {
      return json({code:'import_not_applied',error:'Import could not be completed. Preview again to verify the current library before retrying.'},409);
    }
    return json({...result,committed:true});
  } catch(error) { return handle(error); }
}

// Streams only vocabulary pages; scheduled and practice history never enter this query path.
async function exportVocabulary(db,owner,deck){
  if(deck){const {results}=await db.prepare('SELECT id FROM decks WHERE owner=? AND id=?').bind(owner,deck).all();if(!results.length)return json({error:'Deck unavailable.'},404);}
  const {results:[count]}=await db.prepare("SELECT COUNT(*) AS count FROM cards c JOIN decks d ON d.id=c.deck_id WHERE d.owner=? AND (?='' OR d.id=?)").bind(owner,deck,deck).all();
  if(count.count>backupLimits.cards)throw new ImportError('CSV export supports up to 10000 cards per file. Select a smaller deck.',413);
  let cursor='',revision,bytes=0,first=true;
  const encoder=new TextEncoder();
  const stream=new ReadableStream({async pull(controller){
    try{
      const page=await csvPage(db,owner,deck,cursor);
      if(revision!==undefined&&revision!==page.revision)throw new Error('Library changed during CSV export.');revision=page.revision;
      const csv=(first?serializeCSV([]):'')+serializeCSVRows(page.rows.map(row=>[row.name,row.source_lang,row.target_lang,row.front,row.back,row.example,row.example_translation,row.note]));
      first=false;const chunk=encoder.encode(csv);bytes+=chunk.length;
      if(bytes>MAX_TRANSFER_BYTES)throw new Error('CSV exceeds 128 MiB.');
      controller.enqueue(chunk);cursor=page.rows.at(-1)?.id??cursor;
      if(page.rows.length<100)controller.close();
    }catch(error){controller.error(error);}
  }});
  return new Response(stream,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="ulang-vocabulary.csv"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
