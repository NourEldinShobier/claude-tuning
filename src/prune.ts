#!/usr/bin/env bun
/**
 * Disables (never removes) plugins and MCP servers that went unused for IDLE_DAYS days of actual work.
 * Report only by default. Turns something back on only when asked.
 *
 *   bun src/prune.ts                 what would be disabled
 *   bun src/prune.ts --apply         disable it
 *   bun src/prune.ts on <name>       turn it back on
 *   bun src/prune.ts keep <name>     never disable it
 *   bun src/prune.ts weekly          SessionStart hook: reports once a week, never disables
 */
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { readSessions, warnings } from './health';
import { configDir, settingsPath } from './settings';

export const IDLE_DAYS = 15;
/** Logs older than this are not read. */
const LOOKBACK_MS = 90 * 24 * 3600 * 1000;
/** Plugins that do their work without a tool call even when they ship no hooks file. */
const ALWAYS_KEEP = ['claude-tuning'];

export type Item = {
  /** `name@marketplace` for plugins; the MCP server's name otherwise. */
  id: string;
  kind: 'plugin' | 'server';
  /** Works through hooks, so call counts miss it. */
  automatic?: boolean;
};
export type State = { keep: string[]; since: Record<string, string> };
export type Usage = { activeDays: string[]; last: Record<string, string> };
export type Verdict = Item & { lastUsed?: string; idleDays: number; disable: boolean; why: string };

export const short = (id: string) => id.split('@')[0]!;
/** The form a name takes inside `mcp__<server>__<tool>`. */
const slug = (name: string) => name.replace(/[^A-Za-z0-9_-]/g, '_');
export const usageKey = (i: Item) => (i.kind === 'plugin' ? `plugin:${short(i.id)}` : `server:${slug(i.id)}`);

/** The usage keys one tool call or typed command counts for. */
export function keysOf(tool: string, input: Record<string, any> = {}): string[] {
  const mcp = /^mcp__(.+?)__(.+)$/.exec(tool);
  if (mcp) {
    const server = mcp[1]!;
    // plugin_<plugin>_<server>; plugin names use hyphens, so the first underscore ends the plugin name.
    if (server.startsWith('plugin_')) return [`plugin:${server.slice(7).split('_')[0]}`];
    // The desktop app names connectors by UUID; the tool prefix (`notion-search`) is then the only clue.
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(server)) return [`server:${server}`];
    const prefix = mcp[2]!.split('-')[0]!;
    return [`server:claude_ai_${prefix.charAt(0).toUpperCase()}${prefix.slice(1)}`];
  }
  const ref = tool === 'Skill' ? input.skill : tool === 'Agent' ? input.subagent_type : tool === 'command' ? input.name : undefined;
  return typeof ref === 'string' && ref.includes(':') ? [`plugin:${ref.split(':')[0]}`] : [];
}

export function plan(items: Item[], usage: Usage, state: State, idle = IDLE_DAYS): Verdict[] {
  return items.map((item) => {
    const lastUsed = usage.last[usageKey(item)];
    // Idle time starts at the last use, or at the day it was turned back on, whichever is later.
    const from = [lastUsed, state.since[item.id]].filter(Boolean).sort().at(-1) ?? '';
    const idleDays = usage.activeDays.filter((d) => d > from).length;
    const kept = state.keep.includes(item.id) ? 'on your keep list' : ALWAYS_KEEP.includes(short(item.id)) ? 'always kept' : item.automatic ? 'works through hooks' : '';
    const disable = !kept && idleDays >= idle;
    const why = kept || (disable ? `unused for ${idleDays} working days` : lastUsed ? `used ${lastUsed}` : `${idleDays} of ${idle} idle days`);
    return { ...item, lastUsed, idleDays, disable, why };
  });
}

// ---- reading this machine ----

const readJson = (p: string): any => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {});
const statePath = () => join(configDir(), 'claude-tuning-prune.json');
const claudeJson = () => (process.env.CLAUDE_CONFIG_DIR ? join(configDir(), '.claude.json') : join(homedir(), '.claude.json'));

export async function readUsage(root = join(configDir(), 'projects'), now = Date.now()): Promise<Usage> {
  const days = new Set<string>();
  const last: Record<string, string> = {};
  if (!existsSync(root)) return { activeDays: [], last };
  const files = (readdirSync(root, { recursive: true }) as string[])
    .filter((f) => f.endsWith('.jsonl'))
    .map((f) => join(root, f))
    .filter((f) => statSync(f).mtimeMs > now - LOOKBACK_MS);
  const use = (key: string, day: string) => {
    if (day > (last[key] ?? '')) last[key] = day;
  };
  for (const file of files) {
    for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
      if (!line.includes('"tool_use"') && !line.includes('<command-name>')) continue;
      let j: any;
      try {
        j = JSON.parse(line);
      } catch {
        continue; // a line cut off by a crash
      }
      const day = String(j.timestamp ?? '').slice(0, 10);
      if (!day || Date.parse(day) < now - LOOKBACK_MS) continue;
      const content = j.message?.content;
      if (typeof content === 'string' && j.type === 'user') {
        const cmd = /^\s*(?:<command-message>[\s\S]*?<\/command-message>\s*)?<command-name>\/?([\w:.-]+)/.exec(content);
        if (cmd) for (const k of keysOf('command', { name: cmd[1] })) use(k, day);
      }
      if (!Array.isArray(content)) continue;
      for (const b of content) {
        if (b?.type !== 'tool_use') continue;
        days.add(day);
        for (const k of keysOf(b.name, b.input)) use(k, day);
      }
    }
  }
  return { activeDays: [...days].sort(), last };
}

const denied = (s: any): string[] => (s.deniedMcpServers ?? []).map((d: any) => d.serverName);

/** Enabled plugins, user MCP servers and the claude.ai connectors that are still allowed. */
function enabledItems(connectors: string[]): Item[] {
  const settings = readJson(settingsPath());
  const installed = readJson(join(configDir(), 'plugins', 'installed_plugins.json')).plugins ?? {};
  const plugins = Object.entries(settings.enabledPlugins ?? {})
    // Synced plugins are managed in the claude.ai account.
    .filter(([id, on]) => on === true && !id.endsWith('@synced'))
    .map(([id]): Item => {
      const dir = installed[id]?.[0]?.installPath;
      const hooks = !!dir && (existsSync(join(dir, 'hooks', 'hooks.json')) || !!readJson(join(dir, '.claude-plugin', 'plugin.json')).hooks);
      return { id, kind: 'plugin', automatic: hooks };
    });
  const off = denied(settings);
  const servers = [...Object.keys(readJson(claudeJson()).mcpServers ?? {}), ...connectors].filter((n) => !off.includes(n));
  return [...plugins, ...servers.map((id): Item => ({ id, kind: 'server' }))];
}

/** claude.ai connectors are configured in the account, so only `claude mcp list` knows them. */
function listConnectors(): string[] {
  const p = Bun.spawnSync(['claude', 'mcp', 'list'], { stdout: 'pipe', stderr: 'ignore', timeout: 120_000 });
  if (p.exitCode !== 0) console.error('Could not list claude.ai connectors; they are left as they are.');
  return [...p.stdout.toString().matchAll(/^(claude\.ai [^:\n]+):/gm)].map((m) => m[1]!);
}

function saveSettings(change: (s: any) => void) {
  const path = settingsPath();
  const s = readJson(path);
  if (existsSync(path)) copyFileSync(path, `${path}.bak-before-prune`);
  change(s);
  writeFileSync(path, JSON.stringify(s, null, 2) + '\n');
}

const loadState = (): State => ({ keep: [], since: {}, ...readJson(statePath()) });
const saveState = (s: State) => {
  mkdirSync(configDir(), { recursive: true });
  writeFileSync(statePath(), JSON.stringify(s, null, 2) + '\n');
};

export function disable(items: Item[]) {
  if (!items.length) return;
  saveSettings((s) => {
    for (const i of items) {
      if (i.kind === 'plugin') s.enabledPlugins[i.id] = false;
      else s.deniedMcpServers = [...(s.deniedMcpServers ?? []), { serverName: i.id }];
    }
  });
}

/** Finds a disabled plugin or server by full or short name, case ignored. Returns its id. */
export function enable(name: string, today: string): string {
  const s = readJson(settingsPath());
  const offPlugins = Object.entries(s.enabledPlugins ?? {}).filter(([, on]) => on === false).map(([id]) => id);
  const off = [...offPlugins, ...denied(s)];
  const want = name.toLowerCase();
  const hits = off.filter((id) => [id, short(id), id.replace(/^claude\.ai /, '')].some((x) => x.toLowerCase() === want));
  if (!hits.length) throw new Error(`nothing disabled is called "${name}". Disabled: ${off.join(', ') || 'nothing'}`);
  if (hits.length > 1) throw new Error(`"${name}" matches ${hits.join(', ')}; use the full name`);
  const id = hits[0]!;
  saveSettings((next) => {
    if (offPlugins.includes(id)) next.enabledPlugins[id] = true;
    else next.deniedMcpServers = next.deniedMcpServers.filter((d: any) => d.serverName !== id);
  });
  const state = loadState();
  state.since[id] = today;
  saveState(state);
  return id;
}

// ---- weekly report ----

export type Report = { at: number; stale: string[]; health?: string[]; shown?: boolean };
const WEEK_MS = 7 * 24 * 3600 * 1000;
const reportPath = () => join(configDir(), 'claude-tuning-prune-report.json');

/** What a session start does with the last report: a line to show once, and whether to make a new one. */
export function weekly(report: Report | undefined, now: number, canShow: boolean): { message?: string; save?: Report; refresh: boolean } {
  const refresh = !report || now - report.at >= WEEK_MS;
  const health = report?.health ?? [];
  if (!report || (!report.stale.length && !health.length) || report.shown || !canShow) return { refresh };
  const message = [
    report.stale.length && `Weekly cleanup report: unused for ${IDLE_DAYS} working days: ${report.stale.join(', ')}. Nothing was disabled. Run /claude-tuning:prune to see the report or disable them.`,
    health.length && `Weekly token check: ${health.join('; ')}. Run bun src/health.ts in claude-tuning for the numbers.`,
  ].filter(Boolean).join('\n');
  return { message, save: { ...report, shown: true }, refresh };
}

function runWeekly() {
  const saved = readJson(reportPath());
  // Headless runs would use up the one showing without anybody seeing it.
  const canShow = ['cli', 'claude-desktop'].includes(process.env.CLAUDE_CODE_ENTRYPOINT ?? '');
  const now = Date.now();
  const { message, save, refresh } = weekly(saved.at ? saved : undefined, now, canShow);
  if (save) writeFileSync(reportPath(), JSON.stringify(save));
  if (refresh) {
    // Reading the logs takes a minute or more, so it runs detached. Stamping first stops a second session starting it too.
    writeFileSync(reportPath(), JSON.stringify({ stale: [], ...saved, ...save, at: now }));
    spawn(process.execPath, [import.meta.path, 'refresh'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }
  if (message) console.log(JSON.stringify({ systemMessage: message }));
}

const currentVerdicts = async (usage: Usage) => plan(enabledItems(listConnectors()), usage, loadState());

async function main() {
  const [cmd, name] = process.argv.slice(2);
  const today = new Date().toISOString().slice(0, 10);
  if (cmd === 'weekly') return runWeekly();
  if (cmd === 'refresh') {
    const stale = (await currentVerdicts(await readUsage())).filter((v) => v.disable).map((v) => short(v.id));
    const health = warnings(await readSessions(), Date.now());
    writeFileSync(reportPath(), JSON.stringify({ at: Date.now(), stale, health } satisfies Report));
    return;
  }
  if (cmd === 'on' && name) {
    console.log(`Turned on ${enable(name, today)}. Run /reload-plugins for a plugin; restart Claude Code for an MCP server or connector.`);
    return;
  }
  if (cmd === 'keep' && name) {
    const hit = enabledItems(listConnectors()).find((i) => i.id === name || short(i.id) === name);
    if (!hit) throw new Error(`nothing enabled is called "${name}"; use the name from the report`);
    const state = loadState();
    state.keep = [...new Set([...state.keep, hit.id])];
    saveState(state);
    console.log(`Keeping ${hit.id}.`);
    return;
  }
  if (cmd && cmd !== '--apply') throw new Error('use: prune.ts [--apply] | on <name> | keep <name>');
  const usage = await readUsage();
  const verdicts = await currentVerdicts(usage);
  const stale = verdicts.filter((v) => v.disable);
  const kept = verdicts.filter((v) => !v.disable);
  console.log(`${usage.activeDays.length} working days found in the logs. Limit: ${IDLE_DAYS} idle working days.\n`);
  console.log(`${cmd ? 'Disabled' : 'Would disable'} (${stale.length}):`);
  for (const v of stale) console.log(`  ${v.id} (${v.lastUsed ? `last used ${v.lastUsed}` : 'no use found'})`);
  console.log(`\nKept (${kept.length}):`);
  for (const v of kept) console.log(`  ${v.id}: ${v.why}`);
  if (cmd === '--apply') disable(stale);
  else if (stale.length) console.log('\nNothing changed. Add --apply to disable, or `keep <name>` first.');
}

if (import.meta.main) await main().catch((e) => (console.error(e.message), process.exit(1)));
