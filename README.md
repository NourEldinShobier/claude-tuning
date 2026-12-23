# claude-tuning

**Claude Code uses fewer tokens and answers faster. One install, about 5 minutes.**

Works on macOS, Linux and Windows.

## Install (5 minutes)

1. Run these two commands:

   ```bash
   claude plugin marketplace add NourEldinShobier/claude-tuning
   claude plugin install claude-tuning@claude-tuning
   ```

2. Restart Claude Code.
3. Type `/claude-tuning:tune`. Claude installs and configures everything that is missing: Bun, the plugins, rtk, codebase-memory, settings and rules.
4. Restart Claude Code once more.

Done.

## You need

Setting the API keys is the only step you do yourself.

| What | Required? | Get it |
|---|---|---|
| [Bun](https://bun.sh) | Yes | Installed by `/claude-tuning:tune` if missing |
| Claude Code 2.1.274+ | For smart-jev-compact | `claude update` |
| `TYPESAFE_API_KEY` | Optional | Turns on the Jev features below. [console.typesafe.ai](https://console.typesafe.ai/settings/keys). Or use [a command](#key-from-a-command-optional) that prints it |

## What you get

**Added by `/claude-tuning:tune`:**

| Part | What it does |
|---|---|
| [rtk](https://github.com/rtk-ai/rtk) | Compresses shell output before Claude reads it: up to 90% less. Installed with its official installer if missing |
| [stash](https://github.com/NourEldinShobier/stash) | Keeps big outputs in a local search index; Claude pulls back only what it needs |
| [ponytail](https://github.com/DietrichGebert/ponytail) | Keeps code minimal |
| [i-have-adhd](https://github.com/ayghri/i-have-adhd) | Short answers that lead with the next action |
| Tool rules in `~/.claude/CLAUDE.md` | Tell Claude when to use the tools above |
| [codebase-memory](https://github.com/DeusData/codebase-memory-mcp) | Code graph; installed with its official installer if missing |
| [smart-jev-compact](https://github.com/NourEldinShobier/smart-jev-compact) (Jev) | Compaction that keeps chosen messages word for word, and compacts on its own at a finished checkpoint, not mid-task. Confirm once with `/compact-adviser auto` |
| [quicksilver](https://github.com/UditAkhourii/quicksilver) (Jev) | Jev picks the files, log lines or items that matter, so Claude reads only those |
| [toolgate](https://github.com/NourEldinShobier/toolgate) (Jev) | Stops tool calls that follow prompt-injected instructions; everything else runs |
| [DonSeTch](https://github.com/dondai44423/donsetch) and [Firecrawl Local](https://github.com/firecrawl/firecrawl) | Only if you have the [deepseek-search](https://github.com/NourEldinShobier/deepseek-search) plugin: local search and page reading that its 0.2.0+ tries before the DeepSeek API. Need npm and cargo; a missing one is skipped. The cargo build takes several minutes |
| Settings | 700k auto-compact window (only if you have none set), function hooks on (for compaction), the code-graph and rtk hooks, and auto-update for claude-tuning and stash |

Your existing settings are kept. Backups: `settings.json.bak`, `CLAUDE.md.bak`.

## Without a TypeSafe key

Everything still works:

- Compaction falls back to Claude Code's own; the adviser and quicksilver stay idle.

## Key from a command (optional)

To keep the key in a password manager instead of an environment variable, set `TYPESAFE_API_KEY_COMMAND` to a command that prints the key on stdout:

```
TYPESAFE_API_KEY_COMMAND=swm read TYPESAFE_API_KEY
TYPESAFE_API_KEY_COMMAND=op read op://vault/item/field
```

The command is used only when `TYPESAFE_API_KEY` is unset or empty. It is split on whitespace (single and double quotes group words), run without a shell, and given 3 seconds. The first line of its output, trimmed, is the key (at most 4096 characters). If the command fails, times out or prints nothing, Jev features stay off, as without a key. The key is never logged. smart-jev-compact, toolgate and quicksilver accept the same setting.

## Setup options

| Flag | Does |
|---|---|
| `--only=rtk,stash` | Installs only these |
| `--no-rules` | Leaves your CLAUDE.md alone |
| `--update-rules` | Replaces an existing tool rules block, including edits made inside it. Without it, the block is kept |

Running setup twice is safe. The second run changes nothing.

## Disable what you do not use

`/claude-tuning:prune` lists plugins and MCP servers with no use in the last 15 days of actual work. It changes nothing until you ask it to disable them, never removes anything, and turns one back on only when you ask (`on <name>`). `keep <name>` protects one. Once a week a session start makes this report in the background and the next one shows it; the hook never disables anything. Plugins with hooks are kept. It counts tool calls, skill runs, typed commands and agent types in your local logs, so use through a shell command alone is not seen, and plugins synced from claude.ai are left to your account.

The same weekly run checks the session logs with no model calls and adds a line only when something got worse: sessions start above 55k (terminal) or 75k (desktop), tool output per request or weighted tokens per session jumped week over week, or rollover did not run above 350k. `bun src/health.ts` prints the numbers. Ideas already tried and dropped are in [REJECTED.md](REJECTED.md).

## Turn things off

| To turn off | Do this |
|---|---|
| rtk for one command | Run it as `rtk bypass <command>` |
| One part | `claude plugin disable stash@stash` (or `ponytail@ponytail`, …); toolgate: delete the hooks whose command contains `toolgate` from `~/.claude/settings.json`, then `npm uninstall -g @riskaverse/toolgate` |
| All of it | `claude plugin disable claude-tuning@claude-tuning` |

## Tools we use

We copy no third-party code. Each tool installs from its own repo at a pinned version.

| Tool | What it does | Reported gain | Licence | How we use it |
|---|---|---|---|---|
| [rtk](https://github.com/rtk-ai/rtk) | Compresses shell output: git, tests, builds, docker, kubectl, package managers and more | Up to 90% less output | Apache-2.0 | Installed by setup if missing, with its hook |
| [stash](https://github.com/NourEldinShobier/stash) | Keeps big outputs and files in a local search index. Claude pulls back only what it needs. Local only: no API keys, no network. | 91 KB of git history came back as 9.7 KB (89% less) | MIT | Installed by setup; install alone: `stash@stash` |
| [ponytail](https://github.com/DietrichGebert/ponytail) | Makes Claude write the smallest code that works | 54% less code, 22% fewer tokens, 20% cheaper, 27% faster | MIT | Installed by setup |
| [i-have-adhd](https://github.com/ayghri/i-have-adhd) | Answers lead with the next action: numbered steps, no filler | No published numbers; shorter answers | MIT | Installed by setup |
| [codebase-memory-mcp](https://github.com/DeusData/codebase-memory-mcp) | Code graph: "where is X defined, who calls X" without reading whole files | 120x fewer tokens (3.4k vs 412k over 5 queries) | MIT | Installed by setup if missing |
| [smart-jev-compact](https://github.com/NourEldinShobier/smart-jev-compact) | Jev picks which messages survive compaction (kept ones stay verbatim) and a finished checkpoint to compact at; quiet output, local mode without an API key | No published token numbers; no summary drift; avoids compacting mid-task | MIT | Our fork of fast-jev-compaction + compact-adviser; installed by setup, adviser in auto mode, function hooks turned on |
| [quicksilver](https://github.com/UditAkhourii/quicksilver) | Jev filters, labels and ranks many files, log lines or items, so Claude reads only the matches | 86% fewer Claude tokens on 12 tasks, up to 20x faster | MIT | Installed by setup; the tool rules say when to use it |
| [toolgate](https://github.com/NourEldinShobier/toolgate) | Jev checks each tool call before it runs; here only for prompt injection | ~0.4 s per gated call | MIT | Fork; installed by setup with the injection-only policy |

Gains for stash were measured in this repo. Gains for the other tools come from their own READMEs and benchmarks. They measure different things, so the numbers don't add up to one total. Pinned versions are in [UPSTREAMS.md](UPSTREAMS.md).

**Services:**

| Service | Used by |
|---|---|
| [TypeSafe Jev](https://typesafe.ai) | Compaction, quicksilver, toolgate |

**Runtime:** [Bun](https://bun.sh) runs this code. Only Bun's built-ins are used: SQLite, fetch and spawn.

More detail, including pinned commits and what changes in each tool: [UPSTREAMS.md](UPSTREAMS.md).

- stash is written from scratch for this bundle. It lives in its own repo, so you can install it without this bundle.
- `bun run upstreams` shows which tools have newer releases.

To update one:

1. Read its changelog.
2. Change the version in `src/upstreams.ts`.
3. Run `bun test`.

## Develop

```bash
bun install
bun test                 # unit tests, no network
bun run typecheck
```


## Credits

- Every installed tool is credited in [UPSTREAMS.md](UPSTREAMS.md).

## Licence

[MIT](LICENSE)
