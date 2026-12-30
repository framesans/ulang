// Reads and saves owner-scoped learning preferences; voices stay on the device.
import { preferenceDefaults } from '../lib/preferences.mjs';
export async function getPreferences(db, owner) {
  const { results:[row] } = await db.prepare('SELECT new_cards_per_day,daily_review_goal,practice_size,practice_order,practice_mode,time_zone FROM learning_preferences WHERE owner=?').bind(owner).all();
  return {...preferenceDefaults,...row,initialized:Boolean(row)};
}
export async function savePreferences(db, owner, changes) {
  const fields = Object.keys(changes);
  if (!fields.length) return getPreferences(db,owner);
  // Field names only come from the validator's fixed allowlist.
  const { results:[row] } = await db.prepare(`INSERT INTO learning_preferences(owner,${fields.join(',')})
    VALUES (?,${fields.map(()=>'?').join(',')}) ON CONFLICT(owner) DO UPDATE SET
    ${fields.map(field=>field+'=excluded.'+field).join(',')}
    RETURNING new_cards_per_day,daily_review_goal,practice_size,practice_order,practice_mode,time_zone
  `).bind(owner,...fields.map(field=>changes[field])).all();
  return {...row,initialized:true};
}

// First initialization wins if two devices open Recall simultaneously.
export async function initializePreferences(db,owner,timeZone) {
  await db.prepare('INSERT INTO learning_preferences(owner,time_zone) VALUES (?,?) ON CONFLICT(owner) DO NOTHING').bind(owner,timeZone).run();
  return getPreferences(db,owner);
}
