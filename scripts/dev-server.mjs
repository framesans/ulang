// Runs one local Worker process; the watcher restarts it after source changes.
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { loadEnvFile } from 'node:process';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import './build.mjs';

try {
  loadEnvFile(new URL('../.dev.vars', import.meta.url));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const { assets } = await import('../dist/server/index.js');
const { createWorker } = await import('../dist/server/backend/worker.mjs');
// Production uses the default Worker entry point, which never enables this option.
const worker = createWorker(assets, { allowDevAuth: true });
mkdirSync(new URL('../.local/', import.meta.url), { recursive: true });
const sqlite = new DatabaseSync(new URL('../.local/recall.sqlite', import.meta.url));
const migrationFolder = new URL('../drizzle/', import.meta.url);
const migrations = readdirSync(migrationFolder).filter(name => /^\d+_.+\.sql$/.test(name)).sort();

function transaction(action) {
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    sqlite.exec('COMMIT');
    return result;
  } catch (error) {
    sqlite.exec('ROLLBACK');
    throw error;
  }
}

transaction(() => {
  const { user_version: version } = sqlite.prepare('PRAGMA user_version').get();
  for (const [index, migration] of migrations.slice(version).entries()) {
    sqlite.exec(readFileSync(new URL(migration, migrationFolder), 'utf8'));
    sqlite.exec('PRAGMA user_version = ' + (version + index + 1));
  }
});

const DB = {
  prepare(sql) {
    const statement = sqlite.prepare(sql);
    return {
      bind(...values) {
        return {
          all: () => ({ results: statement.all(...values) }),
          run: () => ({ meta: statement.run(...values) }),
        };
      },
    };
  },
  batch(statements) {
    return transaction(() => statements.map(statement => statement.all()));
  },
};

const workerEnv = {
  DB,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  OPENAI_MODEL: process.env.OPENAI_MODEL,
  OPENAI_VERIFY_MODEL: process.env.OPENAI_VERIFY_MODEL,
  AI_ENHANCED_ENABLED: process.env.AI_ENHANCED_ENABLED,
  ACCESS_TEAM_DOMAIN: process.env.ACCESS_TEAM_DOMAIN,
  ACCESS_AUD: process.env.ACCESS_AUD,
  DEV_AUTH_USER: process.env.DEV_AUTH_USER?.trim(),
};

if (workerEnv.DEV_AUTH_USER) {
  console.warn('Ulang local development: DEV_AUTH_USER is active and bypasses Cloudflare Access.');
}

const port = Number(process.env.RECALL_PORT ?? 8765);
const hosts = new Set(['localhost', '127.0.0.1'].map(host => host + ':' + port));
const server=createServer(async (req, res) => {
  if (!hosts.has(req.headers.host)) {
    res.writeHead(400).end('Invalid host');
    return;
  }
  try {
    const headers = req.headers;
    const options = { method: req.method, headers };
    if (req.method === 'POST' || req.method === 'PATCH') {
      options.body = Readable.toWeb(req);
      options.duplex = 'half';
    }
    const url = new URL('http://' + req.headers.host);
    let response = await worker.fetch(new Request(url.origin + req.url, options), workerEnv);
    if(req.url==='/build-info.json'&&response.ok) {
      response=new Response(JSON.stringify({...await response.json(),development:true}),{headers:response.headers});
    }
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error('Ulang local request failed.');
    res.writeHead(500).end('Ulang could not complete the request.');
  }
}).listen(port, '127.0.0.1', () => console.log('Ulang is running at http://localhost:' + port));

// Finish in-flight requests before closing SQLite and releasing the port.
let closing=false;
function close(){if(closing)return;closing=true;server.close(()=>{sqlite.close();process.exitCode=0;});server.closeIdleConnections();}
process.on('SIGTERM',close);process.on('SIGINT',close);
server.on('error',error=>{console.error(error.code==='EADDRINUSE'?'Ulang: the local port is already in use. Stop that server or set RECALL_PORT.':'Ulang: local server failed to start.');sqlite.close();process.exitCode=1;});
