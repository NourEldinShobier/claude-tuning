#!/usr/bin/env bun
/**
 * Weekly token check over the local session logs. No model calls. Prints only what got worse.
 *
 *   bun src/health.ts    the numbers and any warnings
 */
import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { configDir } from './settings';

const WEEK_MS = 7 * 24 * 3600 * 1000;
/** Median first-request context allowed per entrypoint; measured 47k (terminal) and 63k (desktop) on 2026-11-29. */
export const START_LIMIT: Record<string, number> = { cli: 55_000, 'claude-desktop': 75_000 };
/** The 2026-11-29 cleanup and rollover install: older sessions are not judged by either. */
const START_FROM = Date.parse('2026-11-30');
/** Rollover hands off at 300k after a reply; the margin covers one long turn. */
const ROLLOVER_MISS = 350_000;
/** Week-over-week growth that counts as a jump, and the fewest sessions per week to compare. */
const TOOL_JUMP = 1.3;
const SESSION_JUMP = 1.5;
const MIN_SESSIONS = 5;
const MIN_STARTS = 3;

export type Session = {
  entrypoint: string;
  startedAt: number;
  startContext: number;
  requests: number;
  /** List-price ratios: cache read 0.1, cache write 1.25, output 5. */
  weighted: number;
  toolChars: number;
  /** A typed message arrived after the context had passed ROLLOVER_MISS. */
  missedRollover: boolean;
};

const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;
const k = (n: number) => `${Math.round(n / 1000)}k`;

export function warnings(sessions: Session[], now: number): string[] {
  const out: string[] = [];
  const week = sessions.filter((s) => s.startedAt > now - WEEK_MS);
  const before = sessions.filter((s) => s.startedAt <= now - WEEK_MS && s.startedAt > now - 2 * WEEK_MS);
  for (const [entrypoint, limit] of Object.entries(START_LIMIT)) {
    const starts = week.filter((s) => s.entrypoint === entrypoint && s.startedAt >= START_FROM).map((s) => s.startContext);
    if (starts.length >= MIN_STARTS && median(starts) > limit) out.push(`${entrypoint} sessions start at ${k(median(starts))} (limit ${k(limit)})`);
  }
  if (week.length >= MIN_SESSIONS && before.length >= MIN_SESSIONS) {
    const perRequest = (v: Session[]) => v.reduce((n, s) => n + s.toolChars, 0) / v.reduce((n, s) => n + s.requests, 0);
    const tool = perRequest(week) / perRequest(before);
    if (tool > TOOL_JUMP) out.push(`tool output per request is ${tool.toFixed(1)}x last week's`);
    const cost = median(week.map((s) => s.weighted)) / median(before.map((s) => s.weighted));
    if (cost > SESSION_JUMP) out.push(`weighted tokens per session are ${cost.toFixed(1)}x last week's`);
  }
  const missed = week.filter((s) => s.missedRollover && s.startedAt >= START_FROM).length;
  if (missed) out.push(`rollover did not run in ${missed} session(s) above ${k(ROLLOVER_MISS)}`);
  return out;
}

/** One transcript's main thread, or undefined when it is not an interactive session. */
export function readSession(lines: Iterable<any>): Session | undefined {
  let s: Session | undefined;
  let toolChars = 0;
  let over = false;
  const seen = new Set<string>();
  for (const o of lines) {
    if (o.isSidechain) continue;
    const content = o.message?.content;
    if (o.type === 'user') {
      const results = Array.isArray(content) ? content.filter((b: any) => b?.type === 'tool_result') : [];
      for (const b of results) toolChars += JSON.stringify(b.content ?? '').length;
      const typed = !results.length && !o.isMeta && !o.isCompactSummary && o.origin?.kind !== 'task-notification';
      if (typed && over && s) s.missedRollover = true;
      continue;
    }
    const u = o.message?.usage;
    if (o.type !== 'assistant' || !u || !/^claude/.test(o.message.model ?? '') || seen.has(o.message.id)) continue;
    seen.add(o.message.id);
    const read = u.cache_read_input_tokens ?? 0;
    const write = u.cache_creation_input_tokens ?? 0;
    const input = u.input_tokens ?? 0;
    const context = read + write + input;
    if (!context) continue;
    if (!s) {
      if (!(o.entrypoint in START_LIMIT)) return undefined;
      s = { entrypoint: o.entrypoint, startedAt: Date.parse(o.timestamp), startContext: context, requests: 0, weighted: 0, toolChars: 0, missedRollover: false };
    }
    s.requests++;
    s.weighted += input + 0.1 * read + 1.25 * write + 5 * (u.output_tokens ?? 0);
    over = context > ROLLOVER_MISS;
  }
  if (s) s.toolChars = toolChars;
  return s;
}

export async function readSessions(root = join(configDir(), 'projects'), now = Date.now()): Promise<Session[]> {
  if (!existsSync(root)) return [];
  const out: Session[] = [];
  // Only <project>/<session>.jsonl: deeper files are subagents.
  for (const project of readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.includes('AppData-Local-Temp'))) { // temp folders hold test runs
    for (const name of readdirSync(join(root, project.name)).filter((n) => n.endsWith('.jsonl'))) {
      const file = join(root, project.name, name);
      if (statSync(file).mtimeMs < now - 2 * WEEK_MS) continue;
      const lines: any[] = [];
      for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
        try {
          lines.push(JSON.parse(line));
        } catch {} // a line cut off by a crash
      }
      const s = readSession(lines);
      if (s) out.push(s);
    }
  }
  return out;
}

if (import.meta.main) {
  const sessions = await readSessions();
  const now = Date.now();
  const week = sessions.filter((s) => s.startedAt > now - WEEK_MS);
  console.log(`${week.length} sessions this week, ${sessions.length - week.length} older.`);
  for (const e of Object.keys(START_LIMIT)) {
    const v = week.filter((s) => s.entrypoint === e).map((s) => s.startContext);
    if (v.length) console.log(`${e}: median start ${k(median(v))} (n=${v.length})`);
  }
  console.log(warnings(sessions, now).join('\n') || 'No warnings.');
}
