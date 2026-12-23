/**
 * Every third-party piece this setup installs, pinned to the version we tested with.
 * Nothing here is vendored: each tool is fetched from its own source, so its licence and
 * updates stay with its author. `bun run upstreams` reports newer releases (src/check-upstreams.ts).
 */

export type Platform = 'darwin' | 'linux' | 'win32';

export interface Upstream {
  /** Short id used in reports and flags. */
  id: string;
  repo: string;
  /** SPDX id, or 'none' when the project declares no licence (then we can only install, never copy). */
  license: string;
  kind: 'plugin' | 'cli' | 'mcp' | 'skill';
  /** Claude Code marketplace and plugin id, for `kind: 'plugin'`. */
  marketplace?: string;
  plugin?: string;
  /** Version and commit this setup was tested against. */
  version: string;
  commit?: string;
  /** Why it is in the set. */
  why: string;
  /** What claude-tuning changes about it, if anything. */
  ours?: string;
  /** The tool's official install command per platform, for `kind: 'cli' | 'mcp'`; setup runs it when the tool is missing. A platform left out is not supported. */
  install?: Partial<Record<Platform, string>>;
  /** Plugin options passed to `claude plugin install --config KEY=VALUE`. */
  config?: Record<string, string>;
  /** Executable name; setup treats the tool as installed when it runs. */
  bin?: string;
  /** Plugin id this tool only serves; setup leaves the tool out unless that plugin is installed. */
  forPlugin?: string;
  /** Package manager the install command runs; setup skips the tool when it is missing. */
  needs?: 'npm' | 'cargo';
  /** For `kind: 'skill'`: folder under the home directory; installed when its SKILL.md exists. */
  path?: string;
}

const TOOLGATE = 'eb57dc7e228323411cd29eb2ad46932fcd8b565b';
/** The GitHub tarball, not a git dependency: npm's git install can leave a dangling symlink in node_modules. The fork ships dist/, so no build scripts run. */
const toolgateNpm = `npm install -g https://codeload.github.com/NourEldinShobier/toolgate/tar.gz/${TOOLGATE}`;

const DEEPSEEK_SEARCH = 'deepseek-search@deepseek-search';
const everywhere = (command: string): Record<Platform, string> => ({ darwin: command, linux: command, win32: command });

export const UPSTREAMS: Upstream[] = [
  {
    id: 'stash',
    repo: 'NourEldinShobier/stash',
    license: 'MIT',
    kind: 'plugin',
    marketplace: 'stash',
    plugin: 'stash',
    version: '0.3.0',
    commit: 'aebecb356fceee4f21fe59a2990fbd9570fd7af2',
    why: 'MCP server that keeps big outputs and files in a local search index and returns only what Claude asks for. Local only.',
    ours: 'Separate repo so it can be installed alone.',
  },
  {
    id: 'ponytail',
    repo: 'DietrichGebert/ponytail',
    license: 'MIT',
    kind: 'plugin',
    marketplace: 'ponytail',
    plugin: 'ponytail',
    version: '5.3.3',
    commit: '7801d061243d7b753bad0e0b3c057cd250b11755',
    why: 'Pushes the agent to the simplest solution that works, and to reuse what the repo already has.',
  },
  {
    id: 'i-have-adhd',
    repo: 'ayghri/i-have-adhd',
    license: 'MIT',
    kind: 'plugin',
    marketplace: 'i-have-adhd',
    plugin: 'i-have-adhd',
    version: '0.4.1',
    commit: '1ecea1993b7fce257ffbd686c070948b5e07eda6',
    why: 'Answers lead with the next action, numbered steps, no preamble. Shorter output is also cheaper output.',
  },
  {
    id: 'smart-jev-compact',
    repo: 'NourEldinShobier/smart-jev-compact',
    license: 'MIT',
    kind: 'plugin',
    marketplace: 'smart-jev-compact',
    plugin: 'smart-jev-compact',
    version: '0.5.2',
    commit: '8a63c317e4ef1934aaa3dc2894c2b1939be2a3d4',
    why: 'One plugin for compaction: Jev picks which messages survive (kept ones stay word for word, dropped results are saved to files), and the built-in adviser compacts at a finished checkpoint instead of mid-task. Quiet by default, with a no-API-key local mode. Needs Claude Code 2.1.274+, Node 22+ and TYPESAFE_API_KEY (or TYPESAFE_API_KEY_COMMAND).',
    ours: 'Our fork of tamaratran/fast-jev-compaction with kunchenguid/compact-adviser merged in; both upstreams are tracked in its UPSTREAM.lock.json. Setup installs it with the adviser in auto mode; run /compact-adviser auto once to confirm. Turns on the function hooks it needs.',
    config: { adviserMode: 'auto' },
  },
  {
    id: 'quicksilver',
    repo: 'UditAkhourii/quicksilver',
    license: 'MIT',
    kind: 'plugin',
    marketplace: 'quicksilver',
    plugin: 'quicksilver',
    version: '0.1.0',
    commit: '5d6fe5cd4f9d9a9d086a81c797e59b77c0724043',
    why: 'Skill that hands bulk judgment calls (which files matter, which log lines are failures, labels for many items, ranking) to Jev, so Claude reads only the shortlist. 86% fewer Claude tokens on its 12-task benchmark. Needs Node 18+ and TYPESAFE_API_KEY (or TYPESAFE_API_KEY_COMMAND).',
    ours: 'The tool rules tell Claude when to reach for it.',
  },
  {
    id: 'rtk',
    repo: 'rtk-ai/rtk',
    license: 'Apache-2.0',
    kind: 'cli',
    version: '1.1.0',
    commit: '753a3b0e939f2e4490fc24e3a1984010f40a103c',
    why: 'Compresses shell output (git, tests, builds, docker, kubectl, package managers and more) before it reaches the model. Up to 90% less output.',
    ours: 'Setup installs rtk-oss, the Apache-2.0 edition (hooks and every command filter; the full edition adds a BUSL-1.1 compression engine), with its official installer, and adds its Claude Code hook (rtk hook claude) for Bash and PowerShell.',
    install: {
      darwin: 'curl -fsSL https://raw.githubusercontent.com/rtk-ai/rtk/refs/heads/master/install.sh | RTK_EDITION=oss sh',
      linux: 'curl -fsSL https://raw.githubusercontent.com/rtk-ai/rtk/refs/heads/master/install.sh | RTK_EDITION=oss sh',
      win32: "$d = Join-Path $env:USERPROFILE '.local\\bin'; New-Item -ItemType Directory -Force $d | Out-Null; $z = Join-Path $env:TEMP 'rtk.zip'; $x = Join-Path $env:TEMP 'rtk-oss'; irm https://github.com/rtk-ai/rtk/releases/download/v1.1.0/rtk-oss-x86_64-pc-windows-msvc.zip -OutFile $z; Expand-Archive $z -DestinationPath $x -Force; Copy-Item (Join-Path $x 'rtk.exe') $d -Force",
    },
    bin: 'rtk',
  },
  {
    id: 'codebase-memory',
    repo: 'DeusData/codebase-memory-mcp',
    license: 'MIT',
    kind: 'mcp',
    version: '0.12.1',
    commit: 'a7158ac2f48ca646b4527341b76f930f2aeff87e',
    why: 'Code graph for structural questions (where is X defined, who calls X) without grepping whole files into context.',
    ours: 'The setup writes the rule that the graph misses callers with indirect types, so counts are confirmed with a text search.',
    install: {
      darwin: 'curl -fsSL https://raw.githubusercontent.com/DeusData/codebase-memory-mcp/main/install.sh | bash',
      linux: 'curl -fsSL https://raw.githubusercontent.com/DeusData/codebase-memory-mcp/main/install.sh | bash',
      win32: "$f = Join-Path $env:TEMP 'cbm-install.ps1'; irm https://raw.githubusercontent.com/DeusData/codebase-memory-mcp/main/install.ps1 -OutFile $f; Unblock-File $f; & $f",
    },
    bin: 'codebase-memory-mcp',
  },
  {
    id: 'toolgate',
    repo: 'NourEldinShobier/toolgate',
    license: 'MIT',
    kind: 'cli',
    version: '0.18.0',
    commit: TOOLGATE,
    why: "Jev checks each tool call before it runs. Configured here to stop only prompt injection: calls that follow instructions from a web page, file or tool output instead of the user's task. Needs TYPESAFE_API_KEY (or TYPESAFE_API_KEY_COMMAND).",
    ours: 'Fork of RiskAverseTech/toolgate (see its UPSTREAM.lock.json): built-in risk questions can be turned off, dist/ is committed so it installs from GitHub, and the doctor works on Windows. Setup installs the injection-only policy (when ~/.toolgate/toolgate.yaml is missing) and its Claude Code hooks.',
    install: {
      darwin: `${toolgateNpm} && mkdir -p ~/.toolgate && { [ -f ~/.toolgate/toolgate.yaml ] || cp "$(npm root -g)/@riskaverse/toolgate/examples/injection-only.yaml" ~/.toolgate/toolgate.yaml; } && toolgate install`,
      linux: `${toolgateNpm} && mkdir -p ~/.toolgate && { [ -f ~/.toolgate/toolgate.yaml ] || cp "$(npm root -g)/@riskaverse/toolgate/examples/injection-only.yaml" ~/.toolgate/toolgate.yaml; } && toolgate install`,
      win32: `${toolgateNpm}; if ($?) { $d = Join-Path $env:USERPROFILE '.toolgate'; New-Item -ItemType Directory -Force $d | Out-Null; $p = Join-Path $d 'toolgate.yaml'; if (-not (Test-Path $p)) { Copy-Item (Join-Path (npm root -g) '@riskaverse/toolgate/examples/injection-only.yaml') $p }; toolgate install }`,
    },
    bin: 'toolgate',
  },
  {
    id: 'donsetch',
    repo: 'dondai44423/donsetch',
    license: 'AGPL-3.0',
    kind: 'cli',
    version: '5.8.0',
    why: 'Local web search that deepseek-search 0.2.0+ tries before the DeepSeek API. Installed only when the deepseek-search plugin is.',
    // The first run downloads the program itself.
    install: {
      darwin: 'npm install -g donsetch@5.8.0 && donsetch --version',
      linux: 'npm install -g donsetch@5.8.0 && donsetch --version',
      win32: 'npm install -g donsetch@5.8.0; if ($?) { donsetch --version }',
    },
    bin: 'donsetch',
    forPlugin: DEEPSEEK_SEARCH,
    needs: 'npm',
  },
  {
    id: 'firecrawl-local',
    repo: 'firecrawl/firecrawl',
    license: 'AGPL-3.0',
    kind: 'cli',
    version: '0.1.1',
    why: 'Local page reading that deepseek-search 0.2.0+ tries before the DeepSeek API. Installed only when the deepseek-search plugin is; cargo builds it, which takes minutes.',
    install: everywhere('cargo install firecrawl-local --version 0.1.1 --locked'),
    bin: 'firecrawl-local',
    forPlugin: DEEPSEEK_SEARCH,
    needs: 'cargo',
  },
];

export const byId = (id: string) => UPSTREAMS.find((u) => u.id === id);
export const plugins = () => UPSTREAMS.filter((u) => u.kind === 'plugin');
export const tools = () => UPSTREAMS.filter((u) => u.kind !== 'plugin');
