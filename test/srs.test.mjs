// Checks the rating rules and preview labels using a fixed review time.
import assert from 'node:assert/strict';
import test from 'node:test';
import { AGAIN_DELAY_MINUTES, MAX_INTERVAL_DAYS, MIN_EASE, STARTING_EASE } from '../src/backend/config.mjs';
import { DAY_MS, previewIntervals, schedule } from '../src/backend/lib/srs.mjs';

const now = Date.UTC(2026, 11, 10, 12);
const fresh = Object.freeze({ interval_days: 0, ease: STARTING_EASE, reps: 0, lapses: 0 });

test('Again on a new card schedules a minutes-long delay', () => {
  assert.deepEqual(schedule(fresh, 'again', now), {
    due_at: now + AGAIN_DELAY_MINUTES * 60_000,
    interval_days: 0,
    ease: STARTING_EASE - 0.20,
    reps: 0,
    lapses: 1,
  });
});

for (const [rating, days, ease] of [
  ['hard', 1, STARTING_EASE - 0.15],
  ['good', 1, STARTING_EASE],
  ['easy', 4, STARTING_EASE + 0.15],
]) {
  test(rating + ' on a new card sets its first interval', () => {
    assert.deepEqual(schedule(fresh, rating, now), {
      due_at: now + days * DAY_MS, interval_days: days, ease, reps: 1, lapses: 0,
    });
  });
}

test('repeated Good reviews grow from one to three to eight days', () => {
  let card = fresh;
  for (const [index, days] of [1, 3, 8, 20].entries()) {
    card = schedule(card, 'good', now);
    assert.equal(card.interval_days, days);
    assert.equal(card.reps, index + 1);
    assert.equal(card.ease, STARTING_EASE);
    assert.equal(card.due_at, now + days * DAY_MS);
  }
});

test('Again resets a long interval and increments existing lapses', () => {
  const next = schedule({ ...fresh, interval_days: 180, reps: 9, lapses: 2 }, 'again', now);
  assert.equal(next.due_at, now + AGAIN_DELAY_MINUTES * 60_000);
  assert.equal(next.interval_days, 0);
  assert.equal(next.reps, 0);
  assert.equal(next.lapses, 3);
});

test('Again and Hard never lower ease below the minimum', () => {
  for (const rating of ['again', 'hard']) {
    assert.equal(schedule({ ...fresh, ease: MIN_EASE + 0.01 }, rating, now).ease, MIN_EASE);
  }
});

test('Hard, Good, and Easy cap long intervals', () => {
  for (const rating of ['hard', 'good', 'easy']) {
    const next = schedule({ ...fresh, interval_days: 365, reps: 10 }, rating, now);
    assert.equal(next.interval_days, MAX_INTERVAL_DAYS);
    assert.equal(next.due_at, now + MAX_INTERVAL_DAYS * DAY_MS);
  }
});

test('previews use minutes, days, weeks, and months', () => {
  assert.deepEqual(previewIntervals(fresh, now), {
    again: AGAIN_DELAY_MINUTES + 'm', hard: '1d', good: '1d', easy: '4d',
  });
  assert.equal(previewIntervals({ ...fresh, reps: 2, interval_days: 12 }, now).hard, '2w');
  assert.equal(previewIntervals({ ...fresh, reps: 3, interval_days: 48 }, now).good, '4mo');
});
