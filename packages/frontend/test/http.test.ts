// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isTimeout, requestJson } from '../src/host/http.js';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const failureOf = (promise: Promise<unknown>) => promise.then(() => null, (err: Error) => err);

it.each<[string, () => Promise<unknown>]>([
  ['the answer', () => new Promise(() => {})],
  ['the rest of the answer', async () => ({ ok: true, status: 200, json: () => new Promise(() => {}) })],
])('gives up and cancels the request when %s does not come', async (_name, answer) => {
  const fetchMock = vi.fn((_url: string, _init: RequestInit) => answer());
  vi.stubGlobal('fetch', fetchMock);
  const failure = failureOf(requestJson('/x', {}, 'n8n REST error'));
  await vi.advanceTimersByTimeAsync(29_999);
  expect(fetchMock.mock.calls[0]![1].signal!.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  const err = await failure;
  expect(err!.message).toBe('n8n REST error: no answer within 30 seconds.');
  expect(isTimeout(err)).toBe(true);
  expect(fetchMock.mock.calls[0]![1].signal!.aborted).toBe(true);
});

it('says of a change that it may have been made', async () => {
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  const failure = failureOf(requestJson('/x', { method: 'POST' }));
  await vi.advanceTimersByTimeAsync(30_000);
  expect((await failure)!.message).toContain('The change may have been made all the same.');
});

it('leaves no timer behind after an answer or an error', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ a: 1 }) })));
  expect(await requestJson('/x')).toEqual({ a: 1 });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ message: 'boom' }) })));
  const err = await failureOf(requestJson('/x'));
  expect(err!.message).toBe('boom');
  expect(isTimeout(err)).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});
