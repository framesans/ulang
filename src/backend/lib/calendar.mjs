// Derives local calendar boundaries from server time and an IANA timezone.
import { DAY_MS } from './srs.mjs';

export function studyCalendar(zone = 'UTC', now = Date.now()) {
  if (typeof zone !== 'string' || zone.length > 100) throw new RangeError('Invalid timezone');
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const calendarDate = time => {
    const parts = Object.fromEntries(format.formatToParts(time).map(part => [part.type, part.value]));
    return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  };
  const date = calendarDate(now);
  function midnight(offset) {
    const target = date + offset * DAY_MS;
    let low = target - 36 * 3600000;
    let high = target + 36 * 3600000;
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      if (calendarDate(mid) < target) low = mid;
      else high = mid;
    }
    return high;
  }
  return { start: midnight(0), end: midnight(1) - 1, midnight };
}
