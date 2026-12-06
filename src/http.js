// -----------------------------------------------------------------------------
// The one HTTP helper of the integration: GET a JSON document from WorldTides,
// with a timeout and an identifying User-Agent. The URL carries the API key
// (the documented way): it never appears in an error message nor in the logs,
// only the host does.
//
// WorldTides answers an error with an HTTP status and a JSON body
// `{ "status": 400, "error": "API key is invalid" }`: the `error` string is
// kept on the error (`apiMessage`), and the Retry-After header of a 429.
// -----------------------------------------------------------------------------

export const USER_AGENT =
  'gladys-worldtides (Gladys Assistant integration; +https://github.com/guim31/gladys-worldtides)';

export class HttpError extends Error {
  /**
   * @param {string} message
   * @param {number|null} status HTTP status, null for a network error or a bad body
   * @param {string|null} apiMessage the `error` string of WorldTides
   * @param {number|null} retryAfterMs the Retry-After header of a 429
   */
  constructor(message, status = null, apiMessage = null, retryAfterMs = null) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.apiMessage = apiMessage;
    this.retryAfterMs = retryAfterMs;
  }
}

/** Retry-After in seconds (the form WorldTides documents) or as an HTTP date. */
function retryAfter(response, now) {
  const value = response.headers?.get?.('retry-after');
  if (!value) {
    return null;
  }
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

/**
 * GET `url` and parse its JSON body.
 * @param {Function} fetchImpl fetch
 * @param {string} url
 * @param {object} [options]
 * @param {number} [options.timeoutMs]
 * @param {number} [options.now] for the Retry-After dates
 * @returns {Promise<unknown>}
 */
export async function getJson(fetchImpl, url, { timeoutMs = 30000, now = Date.now() } = {}) {
  const host = new URL(url).host;
  let response;
  try {
    response = await fetchImpl(url, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const reason =
      err?.name === 'TimeoutError' ? `no answer in ${timeoutMs / 1000} s` : err.message;
    throw new HttpError(`${host}: ${reason}`);
  }
  const text = await response.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    // An HTML error page.
  }
  // WorldTides repeats the status in the body: trust the worse of the two.
  const inBody = Number(body?.status ?? 200);
  const status = response.status !== 200 ? response.status : Number.isFinite(inBody) ? inBody : 200;
  if (status !== 200) {
    const apiMessage = typeof body?.error === 'string' ? body.error.slice(0, 200) : null;
    throw new HttpError(
      `${host}: HTTP ${status}${apiMessage ? ` (${apiMessage})` : ''}`,
      status,
      apiMessage,
      status === 429 ? retryAfter(response, now) : null,
    );
  }
  if (body === null || typeof body !== 'object') {
    throw new HttpError(`${host}: the answer is not JSON`, status);
  }
  return body;
}
