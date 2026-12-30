// Checks the origin and bounded JSON body of write requests.
import { json } from './responses.mjs';

const maxBodyBytes = 1100 * 1024;
export async function readWriteBody(request, origin) {
  if (request.headers.get('Origin') !== origin) {
    return { error: json({ error: 'Request must come from Recall.' }, 403) };
  }
  if (Number(request.headers.get('Content-Length')) > maxBodyBytes)
    return { error: json({ error: 'Request is too large.' }, 413) };
  try {
    const reader = request.body?.getReader();
    if (!reader) throw Error();
    const decoder = new TextDecoder('utf-8',{fatal:true});
    let size = 0, source = '';
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) {
        await reader.cancel();
        return { error: json({ error: 'Request is too large.' },413) };
      }
      source += decoder.decode(value,{stream:true});
    }
    const body = JSON.parse(source + decoder.decode());
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error();
    return {body};
  } catch {
    return { error: json({ error: 'Invalid request.' }, 400) };
  }
}
