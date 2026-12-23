---
name: team
description: Show what the agent team did this session, from their receipts. Lists each agent run, its items done or not done, blockers and flags. Use when the user says "team", "what did the team do", "session summary", "who did what", or wants to see agent activity.
allowed-tools: Bash, Read
---

# Team Session Summary

You are showing what agents did in this session. The source is what they returned:
each Paradigm agent ends its reply with a receipt, and a hook reads it when the agent
stops. Report from receipts and the relay, not from memory of the conversation.

## Step 1: The runs

List each agent you started in this session and the receipt it returned:

```
RECEIPT r-7f3a
item t1 done  <evidence>
item o1 notdone  <reason>
flag ledger-missing src/api/users.ts  <what>
END
```

For each run show: the agent type, the run id, how many items are `done`, `na` and
`notdone`, and each `notdone` with its reason. `notdone` with a reason is an honest
answer; show it plainly.

An agent Paradigm does not own (not one of builder, tester, reviewer, security,
designer, architect) is not asked for a receipt. Say that it returned none, not that
it failed.

## Step 2: Blockers and flags

```bash
paradigm relay
```

- A **blocker** means that work is not done. It reached this session when it was
  raised. List each open one with its code and target.
- A **flag** is a drawback the agent worked around. Identical flags are counted
  together.
- **claim-failed**: the agent said an item was done and the check of that claim
  failed (a named file did not change in the run, a named test lacks its `@covers`
  tag, a named check did not run in the agent's session). That delegation earns no
  credit. The Stop hook holds once for it; `paradigm receipt waive <run> --reason
  "<why>"` records why it stands. Only the user decides to waive.

## Step 3: Notes that were handed over

Each delivered note comes with a line in the receipt: `note <id> <applied | na why>`.
Say which notes were applied, which were answered `na`, and which were left
unreported. A note that keeps getting `na` goes quiet by itself; nothing needs doing.

## Step 4: Present

```
Team, this session
  paradigm:builder   r-7f3a  3 done, 0 na, 1 notdone
    notdone o1: <reason>
  paradigm:tester    r-91c2  2 done
  Blockers: <none | code target why>
  Flags:    <none | code target (n times)>
```

## Step 5: What is left

- each `notdone` item and each open blocker is remaining work: name it
- a medium no agent could observe (`cannot-observe`): name the agent that can judge
  it, or say the roster has none
- proposals about notes wait in `paradigm upkeep --list` for the person
