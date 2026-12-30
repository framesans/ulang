// Calculates review schedules and labels without using the database or clock.
import { AGAIN_DELAY_MINUTES, MAX_INTERVAL_DAYS, MIN_EASE, STARTING_EASE } from '../config.mjs';

export const RATINGS = Object.freeze(['again', 'hard', 'good', 'easy']);
export const DAY_MS = 24 * 60 * 60 * 1000;

export function schedule(card, rating, now) {
  const {
    interval_days: previous = 0, ease = STARTING_EASE, reps = 0, lapses = 0,
  } = card;

  if (rating === 'again') {
    return {
      due_at: now + AGAIN_DELAY_MINUTES * 60 * 1000,
      interval_days: 0,
      ease: Math.max(MIN_EASE, ease - 0.20),
      reps: 0,
      lapses: lapses + 1,
    };
  }

  let days;
  let nextEase = ease;
  switch (rating) {
    case 'hard':
      days = reps === 0 ? 1 : Math.max(1, Math.round(previous * 1.2));
      nextEase = Math.max(MIN_EASE, ease - 0.15);
      break;
    case 'good':
      days = reps === 0 ? 1 : reps === 1 ? 3 : Math.round(previous * ease);
      break;
    case 'easy':
      days = reps === 0 ? 4 : Math.round(previous * ease * 1.3);
      nextEase += 0.15;
      break;
    default:
      throw new RangeError('Unknown review rating.');
  }

  const intervalDays = Math.min(days, MAX_INTERVAL_DAYS);
  return {
    due_at: now + intervalDays * DAY_MS,
    interval_days: intervalDays,
    ease: nextEase,
    reps: reps + 1,
    lapses,
  };
}

function intervalLabel(days) {
  if (days < 14) return days + 'd';
  if (days < 30) return Math.round(days / 7) + 'w';
  return Math.round(days / 30) + 'mo';
}

export function previewIntervals(card, now) {
  return Object.fromEntries(RATINGS.map(rating => {
    const next = schedule(card, rating, now);
    const label = rating === 'again' ? AGAIN_DELAY_MINUTES + 'm' : intervalLabel(next.interval_days);
    return [rating, label];
  }));
}
