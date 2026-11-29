import { expect, test } from 'bun:test';
import { readSession, warnings, type Session } from '../src/health';
import { weekly } from '../src/prune';

const NOW = Date.parse('2026-12-20');
const DAY = 86_400_000;
const session = (daysAgo: number, over: Partial<Session> = {}): Session => ({
  entrypoint: 'cli', startedAt: NOW - daysAgo * DAY, startContext: 47_000, requests: 10, weighted: 100, toolChars: 1000, missedRollover: false, ...over,
});
const five = (daysAgo: number, over: Partial<Session> = {}) => Array.from({ length: 5 }, () => session(daysAgo, over));

test('steady weeks give no warnings', () => {
  expect(warnings([...five(1), ...five(10)], NOW)).toEqual([]);
});

test('each regression is reported', () => {
  const week = five(1, { startContext: 60_000, toolChars: 2000, weighted: 200, missedRollover: true });
  expect(warnings([...week, ...five(10)], NOW)).toEqual([
    'cli sessions start at 60k (limit 55k)',
    "tool output per request is 2.0x last week's",
    "weighted tokens per session are 2.0x last week's",
    'rollover did not run in 5 session(s) above 350k',
  ]);
});

const reply = (id: string, context: number, entrypoint = 'cli') => ({
  type: 'assistant', entrypoint, timestamp: '2026-12-19T00:00:00Z', message: { id, model: 'claude-x', usage: { input_tokens: context, output_tokens: 0 } },
});
const typed = { type: 'user', message: { content: 'go on' } };

test('a typed message after a large context is a missed rollover; a large last reply is not', () => {
  expect(readSession([reply('a', 40_000), reply('b', 360_000), typed])?.missedRollover).toBe(true);
  expect(readSession([reply('a', 40_000), typed, reply('b', 360_000)])?.missedRollover).toBe(false);
  expect(readSession([reply('a', 40_000, 'sdk-cli')])).toBeUndefined();
});

test('health warnings are shown even with nothing stale', () => {
  expect(weekly({ at: NOW, stale: [], health: ['x'] }, NOW, true).message).toBe('Weekly token check: x. Run bun src/health.ts in claude-tuning for the numbers.');
});
