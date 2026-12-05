// Minimal client for the API behind app.zityhub.com. The API is not public: these calls mirror
// what the web app sends.
const API = 'https://api.zityhub.com/api';

export class SessionError extends Error {}

export function createClient({ cookie, fetchImpl = fetch }) {
  return async function request(method, path, body) {
    const res = await fetchImpl(API + path, {
      method,
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'app-id': 'pwa',
        origin: 'https://app.zityhub.com',
        'user-date': new Date().toISOString(),
        cookie,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (res.status === 401) throw new SessionError('ZityHub rejected the session (401): refresh ZITYHUB_COOKIE');
    const text = await res.text(); // the booking task PUT answers a plain "Accepted"
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    if (!res.ok) throw new Error(`${method} ${path} failed with ${res.status}: ${text.slice(0, 200)}`);
    return data;
  };
}
