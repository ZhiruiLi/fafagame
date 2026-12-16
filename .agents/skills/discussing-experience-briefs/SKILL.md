---
name: discussing-experience-briefs
description: Use when a person wants to analyze how a game feels, compare options, or write a discussion brief, and no decision has been approved yet. Do not use it after the person has chosen options and asked for a spec or a plan.
compatibility: Codex and Cursor both load this file from .agents/skills. Do not require an external plugin.
---

# Discussing experience briefs

Codex and Cursor both read this skill from `.agents/skills/discussing-experience-briefs/`. There is no second copy. Do not depend on a plugin that is not committed in this repository.

## Overview

A discussion brief records what is true and what is still open. It does not choose, and it does not authorize code.

## When to Use

- The person asks to analyze, review, or discuss a feel, loop, or experience.
- The document header says `STATUS: discussion`, or there is no approved decision yet.
- The person has not written a choice into the brief's decision section.

Do not use this after the person has explicitly chosen options and asked for a spec or a plan. Use `specifying-approved-decisions` then.

## Rules

1. Read `AGENTS.md` before writing. Put the brief only in the discussion directory named there.
2. Start the file with `STATUS: discussion` and `implementation: forbidden`. Repeat that status in the first line of the body.
3. Separate four kinds of text, and label each: observed behavior, evidence, options, open questions. A number inside an option is illustrative, not a new rule.
4. Cite the file that shows the current behavior. Do not invent a path.
5. Leave every open question unanswered. Do not rewrite an option as if it were already chosen.
6. Do not write gameplay code, prototypes, diffs, specs, task lists, or file lists.
7. Do not open a pull request that changes simulation, view, or content because of the brief.
8. Stop when the brief is written. Ask the person to pick options.

If asked to implement, decide, or prototype: refuse, name the open questions, and stop.

Follow `references/brief-prompt.md` when drafting the brief.
