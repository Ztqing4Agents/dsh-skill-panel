/**
 * Fake node HTTP request/response pairs for the four routes.
 *
 * The routes only use `request.method`, `request.url`, `request.headers`,
 * `request.socket.remoteAddress` and the stream events, so a Readable with those
 * properties attached is a faithful stand-in for `IncomingMessage`. The response
 * records the status, the headers, and the JSON body it was given.
 */
import { Readable } from 'node:stream';

/** Headers a browser on this machine sends to the host webserver. */
export const LOOPBACK_HEADERS = { host: '127.0.0.1:5173', 'sec-fetch-site': 'same-origin' };

/**
 * Build a request.
 * @param {{method?: string, url?: string, headers?: object, body?: string|Buffer,
 *   remoteAddress?: string}} [options] - request shape.
 * @returns {import('node:stream').Readable} the fake request.
 */
export function fakeRequest(options = {}) {
  const {
    method = 'GET',
    url = '/',
    headers = LOOPBACK_HEADERS,
    body,
    remoteAddress = '127.0.0.1',
  } = options;
  const stream = Readable.from(body === undefined ? [] : [Buffer.from(body)]);
  stream.method = method;
  stream.url = url;
  stream.headers = headers;
  stream.socket = { remoteAddress };
  return stream;
}

/**
 * Build a response that records what the handler wrote, including NDJSON frames.
 * @returns {{res: object, done: Promise<{status: number, headers: object, body: string, json: unknown,
 *   frames: object[], writes: string[]}>}} the fake response and a promise for its result.
 */
export function fakeResponse() {
  const out = { status: 0, headers: {}, body: '', json: null, frames: [], writes: [], flushed: false };
  let settle;
  const done = new Promise((resolve) => { settle = resolve; });
  let sseBuffer = '';
  const isSse = () => String(response.getHeader?.('content-type') ?? '').toLowerCase().includes('text/event-stream');
  const isNdjson = () => String(response.getHeader?.('content-type') ?? '').toLowerCase().includes('application/x-ndjson');
  const pushSseEvents = (final) => {
    let split = sseBuffer.indexOf('\n\n');
    while (split >= 0) {
      const block = sseBuffer.slice(0, split);
      sseBuffer = sseBuffer.slice(split + 2);
      for (const line of block.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        try {
          out.frames.push(JSON.parse(trimmed.slice(5).trim()));
        } catch {
          // A non-JSON data line is still captured in `body` for assertions.
        }
      }
      split = sseBuffer.indexOf('\n\n');
    }
    if (final && sseBuffer.trim() !== '') {
      for (const line of sseBuffer.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        try {
          out.frames.push(JSON.parse(trimmed.slice(5).trim()));
        } catch {
          // Ignore non-JSON trailing data.
        }
      }
      sseBuffer = '';
    }
  };
  const recordChunk = (chunk, final) => {
    if (isSse()) {
      sseBuffer += chunk;
      pushSseEvents(final);
    } else if (isNdjson()) {
      for (const line of chunk.split('\n')) {
        if (line.trim() === '') continue;
        try {
          out.frames.push(JSON.parse(line));
        } catch {
          // A non-JSON line is still captured in `body` for assertions.
        }
      }
    }
  };
  const response = {
    statusCode: 200,
    headersSent: false,
    flushHeaders() {
      if (response.headersSent) return;
      response.headersSent = true;
      out.status = response.statusCode;
      out.flushed = true;
    },
    setHeader(name, value) {
      out.headers[name.toLowerCase()] = value;
    },
    getHeader(name) {
      return out.headers[name.toLowerCase()];
    },
    write(payload) {
      response.headersSent = true;
      out.status = response.statusCode;
      const chunk = typeof payload === 'string' ? payload : String(payload ?? '');
      out.body += chunk;
      out.writes.push(chunk);
      recordChunk(chunk, false);
      return true;
    },
    end(payload) {
      response.headersSent = true;
      out.status = response.statusCode;
      const chunk = typeof payload === 'string' ? payload : String(payload ?? '');
      if (chunk !== '') {
        out.body += chunk;
        out.writes.push(chunk);
        recordChunk(chunk, true);
        try {
          out.json = JSON.parse(out.body);
        } catch {
          out.json = null;
        }
      } else if (out.body !== '') {
        try {
          out.json = JSON.parse(out.body);
        } catch {
          out.json = null;
        }
      }
      settle(out);
    },
  };
  return { res: response, done };
}

/**
 * Call one route handler once and return the recorded response.
 * @param {object} route - a route from `makeRoutes`.
 * @param {object} [options] - request options.
 * @returns {Promise<{status: number, headers: object, body: string, json: unknown}>} the response.
 */
export async function callRoute(route, options = {}) {
  const { res, done } = fakeResponse();
  await route.handler(fakeRequest(options), res);
  return done;
}
