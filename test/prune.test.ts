import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { disable, enable, keysOf, plan, readUsage, weekly, type Item } from '../src/prune';

const dir = mkdtempSync(join(tmpdir(), 'prune-'));
const before = process.env.CLAUDE_CONFIG_DIR;
beforeAll(() => {
  process.env.CLAUDE_CONFIG_DIR = dir;
});
afterAll(() => {
  if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = before;
});

test('tool calls count for their plugin or server', () => {
  expect(keysOf('mcp__plugin_deepseek-search_deepseek__search')).toEqual(['plugin:deepseek-search']);
  expect(keysOf('mcp__claude_ai_Notion__notion-search')).toEqual(['server:claude_ai_Notion']);
  expect(keysOf('mcp__ea0864cb-4b82-496d-88b4-839e7d052f9a__notion-fetch')).toEqual(['server:claude_ai_Notion']);
  expect(keysOf('Skill', { skill: 'lightbox:replicate-screen' })).toEqual(['plugin:lightbox']);
  expect(keysOf('Read')).toEqual([]);
});

test('only items idle for 15 working days are disabled; keep list, hooks and recent re-enables survive', () => {
  const activeDays = Array.from({ length: 20 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`);
  const items: Item[] = [
    { id: 'old@m', kind: 'plugin' },
    { id: 'fresh@m', kind: 'plugin' },
    { id: 'hooked@m', kind: 'plugin', automatic: true },
    { id: 'claude.ai Supabase', kind: 'server' },
    { id: 'figcraft', kind: 'server' },
    { id: 'back', kind: 'server' },
  ];
  const usage = { activeDays, last: { 'plugin:fresh': '2026-10-06', 'server:figcraft': '2026-10-20' } };
  const got = plan(items, usage, { keep: ['claude.ai Supabase'], since: { back: '2026-10-19' } });
  expect(got.filter((v) => v.disable).map((v) => v.id)).toEqual(['old@m']);
  expect(got.find((v) => v.id === 'fresh@m')!.idleDays).toBe(14);
});

test('usage is read from session logs', async () => {
  const root = join(dir, 'projects', 'p');
  mkdirSync(root, { recursive: true });
  const line = (timestamp: string, name: string) => JSON.stringify({ timestamp, message: { content: [{ type: 'tool_use', name, input: {} }] } });
  writeFileSync(join(root, 's.jsonl'), [line('2026-10-01T10:00:00Z', 'Read'), 'not json "tool_use"', line('2026-10-03T10:00:00Z', 'mcp__figcraft__batch')].join('\n'));
  expect(await readUsage(join(dir, 'projects'), Date.parse('2026-10-04'))).toEqual({ activeDays: ['2026-10-01', '2026-10-03'], last: { 'server:figcraft': '2026-10-03' } });
});

test('disable then turn back on restores the settings', () => {
  const path = join(dir, 'settings.json');
  const start = { model: 'x', enabledPlugins: { 'a@m': true } };
  writeFileSync(path, JSON.stringify(start));
  disable([{ id: 'a@m', kind: 'plugin' }, { id: 'claude.ai Supabase', kind: 'server' }]);
  expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ model: 'x', enabledPlugins: { 'a@m': false }, deniedMcpServers: [{ serverName: 'claude.ai Supabase' }] });
  expect(enable('supabase', '2026-10-05')).toBe('claude.ai Supabase');
  expect(enable('a', '2026-10-05')).toBe('a@m');
  expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ ...start, deniedMcpServers: [] });
  expect(() => enable('nope', '2026-10-05')).toThrow('nothing disabled is called "nope"');
});

test('a session start shows a report once and asks for a new one after a week', () => {
  const day = 24 * 3600 * 1000;
  const report = { at: 0, stale: ['typesafe'] };
  expect(weekly(undefined, day, true)).toEqual({ refresh: true });
  const first = weekly(report, day, true);
  expect(first.message).toContain('typesafe. Nothing was disabled.');
  expect(first.refresh).toBe(false);
  expect(weekly(first.save, 2 * day, true)).toEqual({ refresh: false });
  expect(weekly(report, day, false)).toEqual({ refresh: false });
  expect(weekly({ at: 0, stale: [] }, 7 * day, true)).toEqual({ refresh: true });
});
