import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { desired, merge, withRules, type Settings } from '../src/settings';
import { UPSTREAMS, plugins } from '../src/upstreams';
import { isBehind, tagVersion } from '../src/check-upstreams';

describe('settings merge', () => {
  const want = desired({ codebaseMemory: false });

  test('keeps existing keys and hooks, adds what is missing', () => {
    const current: Settings = { model: 'opus', env: { FOO: 'bar' }, hooks: { PreToolUse: [{ matcher: 'Write', hooks: [{ type: 'command', command: 'prettier' }] }] } };
    const { next, changes } = merge(current, want);
    expect(next.model).toBe('opus');
    expect(next.env!.FOO).toBe('bar');
    expect(next.env!.CLAUDE_CODE_ENABLE_FUNCTION_HOOKS).toBe('1');
    expect(next.env!.CLAUDE_CODE_ENABLE_FUNCTION_HOOKS).toBe('1'); // fast-jev-compaction needs it
    expect(next.env!.CLAUDE_CODE_SUBAGENT_MODEL).toBeUndefined(); // subagent limits are personal, not ours to set
    expect(next.hooks!.PreToolUse).toEqual(current.hooks!.PreToolUse);
    expect(changes.length).toBeGreaterThan(0);
  });

  test('removes Canny hooks left by 0.11.0 and keeps the others', () => {
    const canny = { hooks: [{ type: 'command', command: 'node "C:\\Users\\x\\.canny\\src\\dist\\cli.js" hook --agent claude' }] };
    const other = { matcher: 'Bash', hooks: [{ type: 'command', command: 'rtk hook claude' }] };
    const { next } = merge({ hooks: { Stop: [canny], PreToolUse: [other, canny] } }, {});
    expect(next.hooks).toEqual({ PreToolUse: [other] });
    expect(UPSTREAMS.map((u) => u.id)).not.toContain('canny');
  });

  test('is idempotent: a second merge changes nothing', () => {
    const once = merge({}, want).next;
    expect(merge(once, want).changes).toEqual([]);
  });

  test('rules block: appended once, replaced in place, the rest kept', () => {
    const mine = '# My rules\n- be brief\n';
    const once = withRules(mine, 'v1 rules');
    expect(once.startsWith('# My rules')).toBe(true);
    expect(once).toContain('v1 rules');
    expect(withRules(once, 'v1 rules')).toBe(once);
    // An existing block, possibly edited by hand, stays unless an update is asked for.
    expect(withRules(once, 'v2 rules')).toBe(once);
    const twice = withRules(once + '\n## After\n', 'v2 rules', true);
    expect(twice).toContain('v2 rules');
    expect(twice).not.toContain('v1 rules');
    expect(twice).toContain('## After');
    expect(twice.match(/claude-tuning:start/g)!.length).toBe(1);
    expect(withRules('', 'x')).toBe('<!-- claude-tuning:start -->\nx\n<!-- claude-tuning:end -->\n');
  });

  test('turns on auto-update for our marketplaces, keeping any existing source', () => {
    const current: Settings = {
      extraKnownMarketplaces: {
        stash: { source: { source: 'directory', path: 'D:/dev/stash' } },
        ponytail: { source: { source: 'github', repo: 'DietrichGebert/ponytail' } },
      },
    };
    const { next } = merge(current, want);
    const m = next.extraKnownMarketplaces as Record<string, { source: { source: string; path?: string; repo?: string }; autoUpdate?: boolean }>;
    for (const name of ['claude-tuning', 'stash']) expect(m[name]!.autoUpdate).toBe(true);
    expect(m.stash!.source).toEqual({ source: 'directory', path: 'D:/dev/stash' });
    expect(m.squeeze).toBeUndefined();
    expect(m.ponytail!.autoUpdate).toBeUndefined(); // third-party stays pinned
    expect(merge(next, want).changes).toEqual([]);
  });

  test('an auto-compact window you set is kept; an unset one gets ours', () => {
    expect(merge({ autoCompactWindow: 500_000 }, want).next.autoCompactWindow).toBe(500_000);
    expect(merge({}, want).next.autoCompactWindow).toBe(700_000);
  });

  test('hooks for a tool that is not installed are not written', () => {
    expect(Object.keys(desired({ codebaseMemory: false }).hooks ?? {})).toEqual([]);
  });
});

describe('upstreams', () => {
  test('every entry is installable: licence, version and a plugin id or install commands', () => {
    for (const u of UPSTREAMS) {
      expect(u.repo).toMatch(/^[\w.-]+\/[\w.-]+$/);
      expect(u.license.length).toBeGreaterThan(0);
      expect(u.version).toMatch(/^\d+\.\d+/);
      if (u.kind === 'plugin') expect(`${u.plugin}@${u.marketplace}`).not.toContain('undefined');
      else expect(Object.keys(u.install ?? {}).length).toBeGreaterThan(0);
    }
    expect(plugins().map((u) => u.id)).toContain('ponytail');
    expect(UPSTREAMS.some((u) => u.id === 'context7')).toBe(false);
  });

  test('rtk compresses shell output; stash is installed from its own repo; squeeze and context-mode are gone', () => {
    const ids = UPSTREAMS.map((u) => u.id);
    expect(ids).toContain('rtk');
    expect(ids).toContain('stash');
    expect(ids).not.toContain('squeeze');
    expect(ids).not.toContain('context-mode');
  });

  test('the rtk hook is added only when rtk is installed, by the path setup found', () => {
    expect(desired({ codebaseMemory: false }).hooks?.PreToolUse).toBeUndefined();
    const pre = desired({ codebaseMemory: false, rtk: 'C:/Users/x/.local/bin/rtk.exe' }).hooks!.PreToolUse!;
    expect(pre[0]).toEqual({ matcher: 'Bash|PowerShell', hooks: [{ type: 'command', command: 'C:/Users/x/.local/bin/rtk.exe hook claude' }] });
    // An existing bare `rtk hook claude` counts as the same hook.
    expect(merge({ hooks: { PreToolUse: [{ matcher: 'Bash|PowerShell', hooks: [{ type: 'command', command: 'rtk hook claude' }] }] } }, { hooks: { PreToolUse: pre } }).changes).toEqual([]);
  });

  test('the marketplace lists every plugin of ours that setup installs', async () => {
    const { readFileSync } = await import('node:fs');
    const listed = JSON.parse(readFileSync('.claude-plugin/marketplace.json', 'utf8')).plugins.map((p: { name: string }) => p.name);
    for (const id of ['stash']) expect(listed).toContain(id);
    expect(listed).not.toContain('squeeze');
    expect(listed).not.toContain('web-search');
  });

  test('no third-party code is vendored: only our own src/, skills/ and hooks/', async () => {
    const { readdirSync } = await import('node:fs');
    const files = readdirSync('src', { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
    expect(files.filter((e) => !e.name.endsWith('.ts'))).toEqual([]);
  });

  test('behind only when the upstream moved past the pin', () => {
    const u = UPSTREAMS[0]!;
    expect(isBehind(u, { version: u.version })).toBe(false);
    expect(isBehind(u, { version: '99.0.0' })).toBe(true);
    expect(isBehind({ ...u, version: '1.0', commit: 'abc1234' }, { commit: 'abc12345678' })).toBe(false);
    expect(isBehind({ ...u, version: '1.0', commit: 'abc1234' }, { commit: 'def4567' })).toBe(true);
  });

  test('release tags with a name prefix still compare by version', () => {
    expect(tagVersion('v1.2.3')).toBe('1.2.3');
    expect(tagVersion('compact-adviser-v0.1.13')).toBe('0.1.13');
    expect(tagVersion('0.6.23')).toBe('0.6.23');
  });
});

import { binPaths, hasBin, isInstalled, shellFor, versionOf } from '../src/setup';
import { tools } from '../src/upstreams';

describe('tool install', () => {
  test('a skill counts as installed only once its SKILL.md is there', async () => {
    const { isInstalled } = await import('../src/setup');
    expect(await isInstalled({ id: 'x', repo: 'a/b', license: 'MIT', kind: 'skill', version: '1', why: '', path: '.claude/skills/__none__' })).toBe(false);
  });

  test('local search tools install only beside deepseek-search, and only with their package manager', async () => {
    const { skipReason } = await import('../src/setup');
    const plugin = new Set(['deepseek-search@deepseek-search']);
    for (const id of ['donsetch', 'firecrawl-local']) {
      const u = tools().find((t) => t.id === id)!;
      expect(await skipReason(u, new Set(), async () => true)).toContain('not installed');
      expect(await skipReason(u, plugin, async () => false)).toContain(`${u.needs} not found`);
      expect(await skipReason(u, plugin, async () => true)).toBeUndefined();
    }
  });

  test('toolgate installs the injection-only policy only when none exists, then its hooks', () => {
    const u = tools().find((t) => t.id === 'toolgate')!;
    expect(u.install!.linux).toContain('[ -f ~/.toolgate/toolgate.yaml ] || cp');
    expect(u.install!.linux).toEndWith('toolgate install');
    expect(u.install!.win32).toContain("if (-not (Test-Path $p))");
    expect(u.install!.win32).toContain('codeload.github.com/NourEldinShobier/toolgate/tar.gz/');
  });

  test('every tool can be detected and installs on every platform', () => {
    for (const u of tools()) {
      // A skill is detected by its folder, everything else by its executable.
      expect(u.kind === 'skill' ? u.path : u.bin).toBeTruthy();
      const platforms = Object.keys(u.install ?? {});
      expect(platforms).toEqual(['darwin', 'linux', 'win32']);
      // A Windows installer that downloads a file puts it in %TEMP%, never in the folder setup runs in.
      if (u.install!.win32?.includes('-OutFile')) expect(u.install!.win32).toContain('$env:TEMP');
      expect(u.install!.win32 ?? '').not.toContain('.\\install.ps1');
    }
  });

  test('a tool counts as installed only when its binary runs', async () => {
    expect(await isInstalled({ id: 'x', repo: 'a/b', license: 'MIT', kind: 'cli', version: '1.0', why: '', bin: 'no-such-tool-claude-tuning' })).toBe(false);
  });

  test('version parsing reads X.Y.Z; a missing command is [0]', async () => {
    expect((await versionOf(['bun', '--version'])).length).toBe(3);
    expect(await versionOf(['no-such-tool-claude-tuning'])).toEqual([0]);
  });

  test('installers run through the platform shell', () => {
    expect(shellFor('x', 'win32').slice(0, 1)).toEqual(['powershell']);
    expect(shellFor('x', 'win32')).toContain('Bypass');
    expect(shellFor('x', 'darwin')).toEqual(['bash', '-c', 'x']);
    expect(shellFor('x', 'linux')).toEqual(['bash', '-c', 'x']);
  });

  test('installer locations cover both Windows install folders', () => {
    const win = binPaths('codebase-memory-mcp', 'win32');
    expect(win.some((p) => p.includes('Programs') && p.endsWith('codebase-memory-mcp.exe'))).toBe(true);
    expect(win.some((p) => p.includes('.local'))).toBe(true);
    expect(binPaths('codebase-memory-mcp', 'darwin')[0]).toMatch(/\.local[\\/]bin[\\/]codebase-memory-mcp$/);
  });

  test('a missing binary is reported missing', async () => {
    expect(await hasBin('no-such-tool-claude-tuning')).toBe(false);
    expect(await hasBin('bun')).toBe(true);
  });
});

import { commandName } from '../src/settings';

describe('hook identity', () => {
  test('an absolute path to the same tool is the same hook', () => {
    expect(commandName('"C:/Users/x/.local/bin/codebase-memory-mcp.exe"')).toBe('codebase-memory-mcp');
    expect(commandName('codebase-memory-mcp hook-augment')).toBe('codebase-memory-mcp');
    expect(commandName('/usr/local/bin/codebase-memory-mcp hook-augment')).toBe('codebase-memory-mcp');
  });

  test('settings already containing the tuning are left alone, whatever paths they use', () => {
    const current: Settings = {
      hooks: {
        PreToolUse: [
          { matcher: 'Grep|Glob|Bash', hooks: [{ type: 'command', command: 'C:/bin/codebase-memory-mcp.exe', args: ['hook-augment'], timeout: 5 }] },
        ],
      },
    };
    const { changes } = merge(current, { hooks: { PreToolUse: desired({ codebaseMemory: true }).hooks!.PreToolUse! } });
    expect(changes).toEqual([]);
  });
});
