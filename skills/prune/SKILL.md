---
name: prune
description: Disable unused plugins and MCP servers, or turn a disabled one back on ("turn on supabase", "enable figma again", "clean up unused tools").
---

Run `bun ${CLAUDE_PLUGIN_ROOT}/src/prune.ts` and show its report. It changes nothing without `--apply`; add that only when the user asks to disable.

| User wants | Command after `bun ${CLAUDE_PLUGIN_ROOT}/src/prune.ts` |
|---|---|
| What would be disabled | (nothing) |
| Disable the listed items | `--apply` |
| Something back on | `on <name>` |
| Never disable something | `keep <name>` |

A weekly SessionStart hook makes the same report in the background and shows it once. It never disables.

Turn an item on only when the user asks for it. Pass on whether they need `/reload-plugins` or a restart.
