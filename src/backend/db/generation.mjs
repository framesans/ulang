// Reserves AI budgets atomically and records only operational metadata, never prompts or vocabulary.
import {GENERATION_LIMITS as limits,GENERATE_RATE_LIMIT_PER_HOUR as hourly} from '../config.mjs';
import {GenerationError} from '../lib/generation/input.mjs';
const first=async stmt=>(await stmt.all()).results[0];
export const runFor=(db,owner,operation)=>first(db.prepare('SELECT * FROM generation_runs WHERE owner=? AND operation_id=?').bind(owner,operation));
export async function beginRun(db,owner,input,{ipKey,ip,hash,model,verificationModel,budget}){
  const now=Date.now(),cutoff=now-3600000,retention=now-limits.retentionDays*86400000;
  const existing=await runFor(db,owner,input.operation_id);
  if(existing)throw new GenerationError(existing.request_hash!==hash?'generation_conflict':existing.status==='running'&&existing.deadline>now?'generation_in_progress':'generation_already_ran',409);
  const id=crypto.randomUUID();
  const quota=column=>`(SELECT COUNT(*) FROM generation_calls WHERE ${column}=? AND started_at>?) + COALESCE((SELECT SUM(request_budget-upstream_requests) FROM generation_runs WHERE ${column}=? AND status='running' AND deadline>?),0)`;
  const result=await db.batch([
    db.prepare('DELETE FROM generation_runs WHERE id IN (SELECT id FROM generation_runs WHERE started_at<? ORDER BY started_at LIMIT 500)').bind(retention),
    db.prepare('DELETE FROM ai_save_receipts WHERE rowid IN (SELECT rowid FROM ai_save_receipts WHERE created_at<? ORDER BY created_at LIMIT 500)').bind(retention),
    db.prepare('DELETE FROM generate_log WHERE id IN (SELECT id FROM generate_log WHERE created_at<=? LIMIT 500)').bind(cutoff),
    db.prepare(`INSERT INTO generation_runs(id,owner,operation_id,request_hash,ip_key,mode,quality,requested_count,request_budget,model,verification_model,started_at,deadline,status)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,'running'
      WHERE (SELECT COUNT(*) FROM generation_runs WHERE owner=? AND started_at>?)<?
      AND (SELECT COUNT(*) FROM generation_runs WHERE owner=? AND status='running' AND deadline>?)<?
      AND ${quota('owner')}+?<=?
      AND ${quota('ip_key')}+(SELECT COUNT(*) FROM generate_log WHERE ip=? AND created_at>?) +?<=?
      ON CONFLICT(owner,operation_id) DO NOTHING RETURNING *`).bind(id,owner,input.operation_id,hash,ipKey,input.mode,input.quality,input.count,budget,model,verificationModel,now,now+limits.operationMs,
      owner,cutoff,limits.operationsPerHour,owner,now,limits.concurrentPerOwner,
      owner,cutoff,owner,now,budget,hourly,ipKey,cutoff,ipKey,now,ip,cutoff,budget,hourly),
  ]);
  const run=result.at(-1).results[0];
  if(!run){if(await runFor(db,owner,input.operation_id))throw new GenerationError('generation_in_progress',409);throw new GenerationError('rate_limit',429);}
  return run;
}
export async function dispatchCall(db,run,phase,model){
  const id=crypto.randomUUID(),now=Date.now();
  const [result]=await db.batch([
    db.prepare(`INSERT INTO generation_calls(id,run_id,owner,ip_key,started_at,phase,model,status)
      SELECT ?,id,owner,ip_key,?,?,?,'dispatched' FROM generation_runs WHERE id=? AND owner=? AND status='running' AND deadline>? AND upstream_requests<request_budget RETURNING id`).bind(id,now,phase,model,run.id,run.owner,now),
    db.prepare('UPDATE generation_runs SET upstream_requests=upstream_requests+1 WHERE id=? AND EXISTS(SELECT 1 FROM generation_calls WHERE id=?)').bind(run.id,id),
  ]);
  if(!result.results.length)throw new GenerationError('generation_budget',429);
  return id;
}
export async function finishCall(db,run,id,result){
  await db.batch([
    db.prepare('UPDATE generation_calls SET status=?,input_tokens=?,output_tokens=? WHERE id=? AND run_id=?').bind(result.error??'completed',result.usage?.input??null,result.usage?.output??null,id,run.id),
    db.prepare(`UPDATE generation_runs SET input_tokens=COALESCE((SELECT SUM(input_tokens) FROM generation_calls WHERE run_id=?),0),output_tokens=COALESCE((SELECT SUM(output_tokens) FROM generation_calls WHERE run_id=?),0),usage_reports=(SELECT COUNT(*) FROM generation_calls WHERE run_id=? AND input_tokens IS NOT NULL AND output_tokens IS NOT NULL) WHERE id=?`).bind(run.id,run.id,run.id,run.id),
  ]);
}
export async function finishRun(db,run,accepted,status,error=null){await db.prepare('UPDATE generation_runs SET accepted_count=?,status=?,error_category=?,duration_ms=? WHERE id=? AND owner=?').bind(accepted,status,error,Math.max(0,Date.now()-run.started_at),run.id,run.owner).run();}
export async function usageSummary(db,owner){
  const cutoff=Date.now()-limits.retentionDays*86400000;
  const [summary,calls,recent]=await db.batch([
    db.prepare(`SELECT COUNT(*) AS operations,COALESCE(SUM(accepted_count),0) AS accepted_cards,COALESCE(SUM(status='failed' OR (status='running' AND deadline<?)),0) AS failures,COALESCE(SUM(status='partial'),0) AS partial_results FROM generation_runs WHERE owner=? AND started_at>=?`).bind(Date.now(),owner,cutoff),
    db.prepare('SELECT COUNT(*) AS upstream_requests,COALESCE(SUM(input_tokens),0) AS input_tokens,COALESCE(SUM(output_tokens),0) AS output_tokens,COUNT(input_tokens) AS usage_reports FROM generation_calls WHERE owner=? AND started_at>=?').bind(owner,cutoff),
    db.prepare('SELECT id,mode,quality,requested_count,accepted_count,upstream_requests,model,verification_model,started_at,duration_ms,status,error_category,deadline FROM generation_runs WHERE owner=? AND started_at>=? ORDER BY started_at DESC,id DESC LIMIT 20').bind(owner,cutoff),
  ]);
  return {days:limits.retentionDays,...summary.results[0],...calls.results[0],recent:recent.results.map(({deadline,...row})=>({...row,status:row.status==='running'&&deadline<Date.now()?'interrupted':row.status})),saved_cards_tracked:false,cost_estimate:null};
}
