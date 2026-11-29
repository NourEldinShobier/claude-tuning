# Rejected token-saving ideas

Check this list before proposing one again. Reopen an idea only when its "Reopen if" happens.

| Idea | Decided | Why not | Reopen if |
|---|---|---|---|
| Jev skill picking | 2026-11-08, again 2026-11-29 | Removed in 0.26.0: Claude Code picks skills well enough. A 0.5% skill list budget passed 15/15 three times. | The skill benchmark fails at the current budget |
| Outline before Read | 2026-11-29 | At most 5.4% of tool-result characters (561 of 13,454 reads) | Whole-file reads of code never edited later pass 15% of tool output |
| 100k or 200k compaction limit | 2026-11-29 | Test runs lost facts or stopped early | Compaction keeps all task rules in a rerun of that test |
| Gateway that rewrites Anthropic requests | 2026-11-29 | Nour's decision | Nour asks |
| Merging GitNexus into codebase-memory | 2026-11-29 | Keep codebase-memory | codebase-memory stops meeting a need |
| Routing the desktop Code tab through Claude Split | 2026-11-29 | Blocked (anthropics/claude-code#97574); terminal only | That issue is fixed and Nour wants desktop |
