// Defines account learning defaults and validates settings before storage.
import { studyCalendar } from './calendar.mjs';
export const practiceModes = ['flashcards','reverse','typing','articles','listening','dictation','cloze','shadowing','hands-free'];
export const preferenceDefaults = Object.freeze({
  new_cards_per_day:10, daily_review_goal:30, practice_size:10,
  practice_order:'random', practice_mode:'flashcards', time_zone:'UTC',
});
export function validatePreferences(body) {
  const values = {};
  for (const [key, value] of Object.entries(body)) {
    if (!Object.hasOwn(preferenceDefaults,key)) throw new Error('Unknown learning setting.');
    const limits = {new_cards_per_day:[0,100],daily_review_goal:[1,500],practice_size:[1,100]}[key];
    if (limits && (!Number.isInteger(value) || value < limits[0] || value > limits[1]))
      throw new Error(key.replaceAll('_',' ')+' must be between '+limits[0]+' and '+limits[1]+'.');
    if (key === 'practice_order' && !['random','original'].includes(value)) throw new Error('Choose a valid practice order.');
    if (key === 'practice_mode' && !practiceModes.includes(value)) throw new Error('Choose a valid practice mode.');
    if (key === 'time_zone') {
      try { studyCalendar(value); } catch { throw new Error('Choose a valid IANA timezone.'); }
    }
    values[key] = value;
  }
  return values;
}
