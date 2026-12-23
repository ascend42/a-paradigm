# Fixture project

Run `paradigm status` to see the project. Run `paradigm frobnicate` to do nothing.

```bash
$ paradigm doctor
paradigm graduate
npx paradigm purpose validate
paradigm purpose polish
```

Output that only mentions paradigm agents in passing is not a command:

```
The report says paradigm agents are six.
```

Call `paradigm_lore_record` after a session, or `paradigm_lore({op:'record'})`.
Do not call `paradigm_lore({op:'teleport'})`.
`paradigm_ambient` (op `learn`) ran after each session.
`paradigm_assessment` held verdicts.

`paradigm agent sync` was removed in 9.0.

The hook `paradigm-stop.sh` runs at the end. The hook `paradigm-prompt-gate.sh` checks prompts.

Set `mcp.tools.legacy_listing` to list old names.
In `.paradigm/config.yaml`, `limits.maxTokens` caps a call and `limits.toolCacheTtlMs` sets the cache.

The current Paradigm version is 7.15.0.
Paradigm 7.15.0 fixed the ripple wording.
Needs Paradigm CLI v6.0.0+ installed.
