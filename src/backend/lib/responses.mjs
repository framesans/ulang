// Creates API responses and handles unexpected server errors.
export function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function apiError(error) {
  console.error('Recall request failed.');
  return json({ error: 'Recall could not complete the request. Try again.' }, 500);
}
