---
name: verifying-finished-work
description: Use when you are about to claim work is done, fixed, or passing, or you are about to commit, push, or open a pull request. Also use when a session is ending after code changed.
compatibility: Codex and Cursor both load this file from .agents/skills. Do not require an external plugin.
---

# Verifying finished work

Codex and Cursor both read this skill from `.agents/skills/verifying-finished-work/`. There is no second copy. Do not depend on a plugin that is not committed in this repository.

## Overview

A completion claim is the command output from this turn. The summary is not evidence.

## When to Use

- You are about to say the work is done, fixed, or passing.
- You are about to commit, push, or open a pull request.
- Code changed and the session is about to stop.

## Rules

1. Read `AGENTS.md`. Pick the command from its 验证 section. Simulation and content changes need `npm test`. View, platform, debug, scripts, config, hook, and workflow changes need `npm run check`. A UI behavior change also needs the changed flow exercised in a browser, or an explicit statement that the browser was not run.
2. Run that command in this turn. Read the exit code and the failure summary. A remembered run, a partial run, or "it should pass" is not a result.
3. State the claim with the command and the result you just read. If the command failed, say what failed and do not commit or push.
4. If you cannot run the command, say that and stop. Do not describe the work as finished.
5. Before the claim, read the diff against the requested behavior. A test that only restates the new implementation does not prove the behavior.
6. `.husky/pre-commit`, `.husky/pre-push`, `.cursor/hooks.json`, and `.github/workflows/check.yml` are the backstop. They do not replace reading the result.
