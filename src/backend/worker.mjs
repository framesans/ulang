// Sends each request to the page or API handler for its path.
import { backupV2 } from './routes/backup-v2.mjs';
import { activeTransfer } from './db/backup-transfer.mjs';
import { practiceHistory } from './routes/practice-history.mjs';
import { usageSummary } from './db/generation.mjs';
import { enhancedEnabled } from './lib/generation/pipeline.mjs';
import { publicConfig } from './config.mjs';
import { authenticate } from './lib/auth.mjs';
import { readWriteBody } from './lib/api-request.mjs';
import { serveAsset } from './lib/assets.mjs';
import { apiError, json } from './lib/responses.mjs';
import { deleteCard, moveCards, saveCard } from './routes/cards.mjs';
import { createDeck, deleteDeck, renameDeck } from './routes/decks.mjs';
import { generateCards, saveBulkCards,recheckGeneratedCards } from './routes/import-cards.mjs';
import { digest } from './lib/backup-plan.mjs';
import { exportData, csvTemplate, importData } from './routes/backup.mjs';
import { learningPreferences, initializeLearning, todayDashboard, searchVocabulary, practiceSelection } from './routes/learning.mjs';
import { getLibrary } from './routes/library.mjs';
import { listStudyDecks, reviewCard, studyDeck, undoLastReview, getCurrentCard } from './routes/study.mjs';

const postRoutes = new Map([
  ['/api/decks', createDeck],
  ['/api/decks/delete', deleteDeck],
  ['/api/cards', saveCard],
  ['/api/cards/delete', deleteCard],
  ['/api/cards/move', moveCards],
  ['/api/reviews/undo', undoLastReview],
]);

export function createWorker(assets, { allowDevAuth = false } = {}) {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      const path = url.pathname;
      // Only the loopback runner opts into the development identity.
      const owner = (allowDevAuth && env.DEV_AUTH_USER) || await authenticate(request, env, ctx);
      if (!owner) return json({ error: 'Cloudflare Access authentication required.' }, 401);

      const asset = serveAsset(request.method, path, assets);
      if (asset) return asset;
      if (request.method === 'GET' && path === '/api/config') return json({...publicConfig,enhancedEnabled:enhancedEnabled(env)});

      try {
        const db = env.DB;
        let writeBody;
        if(['POST','PATCH'].includes(request.method)){const parsed=await readWriteBody(request,url.origin);if(parsed.error)return parsed.error;writeBody=parsed.body;}
        const session = request.headers.get('X-Recall-Session');
        if (session && session !== await digest(owner)) return json({code:'identity_changed',error:'The signed-in account changed. Sign in as the original account before retrying.'},409);
        if(path.startsWith('/api/')&&!path.startsWith('/api/data/v2/')&&path!=='/api/session'){
          const transfer=await activeTransfer(db,owner);
          if(transfer&&['restoring','cancelling'].includes(transfer.status))return json({error:'Full backup recovery is in progress. Open Data Management to resume or cancel it.',code:'restore_in_progress'},409);
        }
        if (request.method === 'GET') {
          if (path.startsWith('/api/data/v2/')) return await backupV2(db,owner,path.slice(13),undefined,url.searchParams);
          if (path.startsWith('/api/practice/')) return await practiceHistory(db,owner,path.slice(14),undefined,url.searchParams);
          if (path === '/api/data/export') return await exportData(db, owner, url.searchParams);
          if (path === '/api/data/template') return csvTemplate();
          if (path === '/api/session') return json({ identity: await digest(owner) });
          const cardRoute=path.match(/^\/api\/cards\/([^/]+)$/);
          if(cardRoute) return await getCurrentCard(db,owner,cardRoute[1]);
          if (path === '/api/ai/usage') return json(await usageSummary(db,owner));
          if (path === '/api/preferences') return await learningPreferences(db, owner);
          if (path === '/api/dashboard') return await todayDashboard(db, owner, url.searchParams);
          if (path === '/api/vocabulary') return await searchVocabulary(db, owner, url.searchParams);
          if (path === '/api/practice') return await practiceSelection(db, owner, url.searchParams);
          if (path === '/api/study') return await studyDeck(db, owner, null, url.searchParams);
          if (path === '/api/library') return await getLibrary(db, owner);
          if (path === '/api/decks') return await listStudyDecks(db, owner, url.searchParams);
          const studyRoute = path.match(/^\/api\/decks\/([^/]+)\/study$/);
          if (studyRoute) return await studyDeck(db, owner, studyRoute[1], url.searchParams);
        }
        if (request.method === 'PATCH') {
          const deckRoute = path.match(/^\/api\/decks\/([^/]+)$/);
          if (deckRoute) {
            const body=writeBody;
            return await renameDeck(db, owner, deckRoute[1], body);
          }
        }
        if (request.method === 'POST') {
          const body=writeBody;
          if (path.startsWith('/api/data/v2/')) return await backupV2(db,owner,path.slice(13),body);
          if (path.startsWith('/api/practice/')) return await practiceHistory(db,owner,path.slice(14),body);
          if (path === '/api/preferences/initialize') return await initializeLearning(db,owner,body);
          if (path === '/api/preferences') return await learningPreferences(db, owner, body);
          if (path === '/api/data/preview' || path === '/api/data/restore') return await importData(db, owner, body, path.endsWith('/restore'));
          const handler = postRoutes.get(path);
          if (handler) return await handler(db, owner, body);
          const reviewRoute = path.match(/^\/api\/cards\/([^/]+)\/review$/);
          if (reviewRoute) return await reviewCard(db, owner, reviewRoute[1], body);
          const deckRoute = path.match(/^\/api\/decks\/([^/]+)\/(generate|cards\/bulk|cards\/preview)$/);
          if (deckRoute) {
            const [, deckId, action] = deckRoute;
            const deckHandler = action === 'generate' ? generateCards : action==='cards/preview'?recheckGeneratedCards:saveBulkCards;
            return await deckHandler(db, owner, body, { deckId, request, env });
          }
        }
        return json({ error: 'Route not found.' }, 404);
      } catch (error) {
        return apiError(error);
      }
    },
  };
}
