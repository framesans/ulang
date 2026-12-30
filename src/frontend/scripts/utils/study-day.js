// Sends the device timezone so the Worker can compute the current local day.
export const studyTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
export const studyDayQuery = () => '?' + new URLSearchParams({ time_zone: studyTimezone() });
