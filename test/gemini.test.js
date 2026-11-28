import test from 'node:test';
import assert from 'node:assert/strict';
import { createGeminiClient } from '../src/gemini.js';

test('Gemini transport sends authenticated JSON with a timeout', async () => {
  let sent;
  const client = createGeminiClient({ apiKey: 'test-key', fetchImpl: async (url, init) => {
    sent = { url, ...init };
    return new Response(JSON.stringify({ candidates: [] }));
  } });
  assert.deepEqual(await client.generateContent('test-model', { contents: [] }), { candidates: [] });
  assert.equal(sent.url, 'https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent');
  assert.equal(sent.headers['x-goog-api-key'], 'test-key');
  assert.equal(sent.method, 'POST');
  assert.deepEqual(JSON.parse(sent.body), { contents: [] });
  assert.ok(sent.signal instanceof AbortSignal);
});

test('Gemini transport handles HTTP, timeout and connection failures', async () => {
  for (const status of [401, 429, 500, 504]) {
    const client = createGeminiClient({ apiKey: 'test', fetchImpl: async () => new Response('secret', { status }) });
    await assert.rejects(client.generateContent('test', {}), error => {
      assert.equal(error.status, status);
      assert.equal(error.upstreamStatus, status);
      assert.ok(!error.message.includes('secret'));
      if (status === 504) assert.equal(error.timeoutSource, 'gemini_http_504');
      return true;
    });
  }
  const connectionFailure = new TypeError('secret', { cause: { code: 'ECONNRESET' } });
  for (const [error, status] of [[new DOMException('secret', 'TimeoutError'), 504], [connectionFailure, 502]]) {
    const client = createGeminiClient({ apiKey: 'test', timeout: 500, fetchImpl: async () => { throw error; } });
    await assert.rejects(client.generateContent('test', {}), result => {
      assert.equal(result.status, status);
      assert.ok(!result.message.includes('secret'));
      if (status === 504) {
        assert.equal(result.timeoutSource, 'gemini_request_timeout');
        assert.equal(result.timeoutMs, 500);
        assert.ok(result.elapsedMs >= 0);
      } else {
        assert.equal(result.upstreamFailure, 'gemini_transport');
        assert.equal(result.networkCode, 'ECONNRESET');
      }
      return true;
    });
  }
  const invalidJson = createGeminiClient({
    apiKey: 'test',
    fetchImpl: async () => new Response('not JSON'),
  });
  await assert.rejects(invalidJson.generateContent('test', {}), {
    status: 502,
    upstreamFailure: 'gemini_invalid_json',
  });
});
