---
id: TRI-1
title: Auto-PR in agent prompt + fallback push on approve
status: in-review
priority: urgent
estimate: 2
labels:
  - github
  - t3
  - dx
assignee: agent:claude
cycleId: cycle-1
rank: 1000
files:
  - src/core/project.ts
  - src/core/github.ts
  - src/core/t3.ts
branch: tri-1-auto-pr-in-agent-prompt-fallback-push-on
t3ThreadId: mcp:4f4d6760-8024-4a02-8a47-c49f7077d86f
t3Provider: claudeAgent
t3Model: claude-opus-5-5
t3Reasoning: effort=medium
review:
  state: pending
  requestedBy: agent:claude
  requestedAt: '2026-11-26T19:48:06.873Z'
  summary: >-
    Opened PR #12 (https://github.com/roshan-c/triathlon/pull/12) from tri-1-auto-pr-in-agent-prompt-fallback-push-on
    into main. The PR contains the 8 commits that were on local main but not origin/main, plus the TRI-1 commit 9c58812.
    The code is unchanged from the previous submission: prompt PR instructions, the approve fallback that pushes and
    opens a PR, and test/agent-pr.test.ts. 21/21 tests and typecheck pass.
createdBy: Roshan
createdAt: '2026-11-26T19:18:35.555Z'
updatedAt: '2026-11-26T19:48:06.873Z'
---

Update `buildAgentPrompt` so launched T3 agents push their worktree branch and open a GitHub PR before calling `tri review request`. As a safety net, if **Approve and merge** finds a local branch with commits ahead of `main` but no PR yet, offer or automatically push and open the PR.

## Acceptance Criteria
- [x] Update buildAgentPrompt to instruct agents to push branch and open a GitHub PR before requesting review
- [x] Detect unpushed local worktree branches on approve and support pushing + opening a PR
- [x] Add unit test covering prompt instructions and fallback behavior

## Comments

### 2026-11-26T19:47:10.880Z · Roshan · 0575aeae
Sent back from review: open a github pr
