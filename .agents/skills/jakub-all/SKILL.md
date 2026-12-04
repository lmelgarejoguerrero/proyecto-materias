---
name: jakub-all
description: >-
  Invokes the full jakubkrehel/skills interface pack in one shot. Use when the
  user says jakub-all, all jakub skills, todas las skills de interfaces, run all
  better-* skills, or wants one command that loads every interface review skill
  together.
disable-model-invocation: true
---

# jakub-all

One entry point for the whole `jakubkrehel/skills` review pack. Do not ask which
skill to run unless the request is clearly a different workflow (see **Other
skills**).

## Default: full interface review

1. Load and follow `better-interface` as the orchestrator.
2. From there, load every domain skill in this order and complete each review
   before consolidating:

   1. `better-accessibility`
   2. `better-layout`
   3. `better-writing`
   4. `better-typography`
   5. `better-colors`
   6. `better-ui`
   7. `better-motion`

3. Produce **one** ranked report in `better-interface`'s format. Never emit
   seven separate reports.

## Change / PR / uncommitted scope

If the user names a branch, pull request, commit range, or uncommitted changes:

1. Load and follow `interface-review` first (scope + classification).
2. Hand the scoped surfaces to `better-interface` and finish as above.

## Scope when the user is vague

If they only said “run all” / “jakub-all” with no target:

- Prefer the current screen, route, or feature open in the workspace.
- If that is unclear, ask once for the path, URL, or flow — then run the full
  pack. Do not invent a scope.

## Other skills (only when named)

Do **not** auto-run these as part of `jakub-all`. Switch only if the user
explicitly asks for that job:

| Skill | When |
| --- | --- |
| `explain-interface` | Explain how a live URL or screenshot was built |
| `break` | Stress-test one component under every scenario |
| `state-machine` | Render every product state of one component |
| `variant` | Build multiple design variants to pick from |
| `build-design` | Implement UI from Figma or a design image |
| `afk` | Work through improvements while the user is away |
| `upskill` | Propose new skills/hooks from past sessions |

## Done when

- Every available `better-*` skill was loaded (or marked `Not reviewed` with the
  skill name).
- One consolidated verdict exists.
- No source was edited unless the user also asked to implement the findings.
