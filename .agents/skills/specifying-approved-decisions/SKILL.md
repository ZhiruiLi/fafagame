---
name: specifying-approved-decisions
description: Use when a person has explicitly chosen options in a decision note and asks for a design spec or an implementation plan. Do not use it while questions are still open.
compatibility: Codex and Cursor both load this file from .agents/skills. Do not require an external plugin.
---

# Specifying approved decisions

Codex and Cursor both read this skill from `.agents/skills/specifying-approved-decisions/`. There is no second copy. Do not depend on a plugin that is not committed in this repository.

## Overview

Turn a human's written choice into a spec, then a plan. Each is its own file. Neither file is permission to edit the game.

## When to Use

- A discussion brief's 结论 section names the chosen options in the person's words.
- The person asks for a spec, a design, or an implementation plan from that choice.

Do not use this while questions are still open, or when the person only said the direction sounds good. Go back to `discussing-experience-briefs`.

## Rules

1. Read `AGENTS.md`. Proceed only if the brief's 结论 names what was chosen. Otherwise stop and list what is still open.
2. Do not edit the discussion into a spec. Link to it.
3. Write the spec at the spec path from `AGENTS.md`. It contains behavior, numbers, non-goals, and checks a person can observe. It contains no tasks, file lists, or checkboxes.
4. The spec's open-question section is empty. If a blocking question remains, stop and ask. Do not pick an answer.
5. Write the plan as a third file at the plan path from `AGENTS.md`. It names files, interfaces, order of work, and exact check commands. It contains no game code.
6. Do not change simulation, view, or content while writing the spec or the plan.
7. Implement only after all three are true: the spec is approved, the plan has been reviewed, and `AGENTS.md` points at that spec as the current one.
8. Stop after the plan. Ask the person to approve it before any implementation.

Follow `references/spec-plan-prompt.md`.
