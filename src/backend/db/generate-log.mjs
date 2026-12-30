// Records generation attempts and enforces a rolling hourly limit per IP.
import { GENERATE_RATE_LIMIT_PER_HOUR } from '../config.mjs';

export async function claimGenerationSlot(db, ip) {
  const now = Date.now();
  const cutoff = now - 60 * 60 * 1000;
  // The conditional insert keeps concurrent requests from claiming the same slot.
  const [, result] = await db.batch([
    db.prepare('DELETE FROM generate_log WHERE created_at <= ?').bind(cutoff),
    db.prepare(`
      INSERT INTO generate_log (id, ip, created_at)
      SELECT ?, ?, ?
      WHERE (SELECT COUNT(*) FROM generate_log WHERE ip = ? AND created_at > ?) < ?
      RETURNING id
    `).bind(crypto.randomUUID(), ip, now, ip, cutoff, GENERATE_RATE_LIMIT_PER_HOUR),
  ]);
  return result.results.length === 1;
}
