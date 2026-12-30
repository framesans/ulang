// Runs repeatable, credential-free generation fixtures; it never enables live API evaluation.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
if(process.argv.length>2){console.error('This evaluator supports mocked execution only. No live mode is implemented.');process.exitCode=2;}
else{
  console.log('Ulang AI evaluation: mocked orchestration + deterministic validation. No API credentials, credits or live-model language-quality claims.');
  const result=spawnSync(process.execPath,['--test','test/generation-quality.test.mjs','test/generation-api.test.mjs','test/generation-budgets.test.mjs'],{cwd:fileURLToPath(new URL('../',import.meta.url)),env:{PATH:process.env.PATH},stdio:'inherit'});
  process.exitCode=result.status??1;
  if(!process.exitCode)console.log('PASS: structural checks and fixture decisions. Actual model relevance, grammar, CEFR and translation quality remain unevaluated.');
}
