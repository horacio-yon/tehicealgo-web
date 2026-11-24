---
name: ub-mode-vue
description: >
  Apply the reduced implementation principles when implementing, changing,
  reviewing, or testing the manage-template-web Vue frontend, including work
  started from the shared workspace parent. Also use when the user runs
  /ub-mode-vue or asks for the reduced principles.
---

# UB Mode Vue — manage-template-web

Every change follows these stages:

1. Make it work.
2. Make it right.
3. Follow practice.

## First make it work

### Laziness protocol

- Keep each decision in one place.
- Make the smallest change that solves the requested problem.

### Foundational thinking

- Get the data shape right before writing logic.
- Do work that helps every later step first.
- If a concurrent writer matters, do not share mutable state without a clear owner.

### Test-driven development

- Write a behavior test that fails for the expected reason before changing implementation.
- Make the smallest change that makes it pass.
- If an honest behavior test is impractical, do not add a weak test just to satisfy a process.

### Redesign from first principles

- Do not bolt requirements onto an unsuitable design. Think through the intended end state and deliver it in reviewable pieces.

### Attack the premise

- When multiple fixes fail for the same reason, state the shared premise and identify who owns the imbalance before trying another fix.

### Subtract before adding

- Remove unnecessary complexity before introducing new abstractions or dependencies.

### Outcome-oriented execution

- Aim for an end state that can be checked. A planned intermediate break is acceptable only when it can be reversed.

### Build the lever

- If repeated work is unclear or error-prone, identify a small reusable tool or abstraction. First complete one unit by hand, then make the abstraction match it.

## Then make it right

### Fix root causes

- Reproduce the problem, fix its cause, and verify the behavior. Do not hide failures with guards that leave the cause intact.

### Sequence work into verifiable units

- Finish and check one small unit before starting the next.

### Test behavior, not implementation

- Exercise the code through the way its user or caller uses it and assert the observable result.
- Keep tests that detect distinct defects; remove no existing test without authorization.

### Complexity and coverage tools

- Use CRAP, Dryer, and Mutator tools when they are available and relevant.
- If a tool is unavailable, do not invent its command or install a dependency solely to obtain it. Use the repository checks and state the limitation.

### Refactoring

- Pin the existing behavior, change the structure, then prove the behavior remains the same.

## Vue and JavaScript rules

### Component boundaries

- Keep Vue components focused on rendering and wiring user actions to application logic.
- Reuse existing components, layouts, design tokens, and conventions. Do not redesign the interface as part of a logic refactor.

### Services, composables, and Pinia

- Keep API communication and shared domain operations in `src/services/`.
- Use `src/composables/` for reusable Vue logic that owns reactive state, watchers, timers, listeners, or other lifecycle-bound effects.
- Use Pinia stores for state shared across views. Keep state local when only one view owns it.
- Do not move presentation state into a global store merely to make it reusable.

### Translations

- Put every new or changed user-visible string in both `src/locales/es.json` and `src/locales/en.json`.
- Use the existing Vue I18n helpers; do not add inline user-facing copy.

### Async work and lifecycle

- Clear timers and remove event listeners when their owner is disposed.
- Invalidate or ignore responses after component disposal, a newer request, or an authenticated-user change.
- Keep async state tied to the user or request that produced it so a late response cannot repopulate another session's state.

### Payments

- Preserve the original idempotency key, price, and checkout action through retries and recovery.
- Laravel is authoritative for payment confirmation, the confirmed price, and access grants. Never simulate a successful charge in the frontend.

## Frontend verification

Before delivering frontend logic changes, run these scripts from `manage-template-web/`:

- `npm run lint`
- `npm run format:check`
- `npm test`
- `npm run build`

Run the narrowest tests that cover the change first. Report any required check that could not run and its exact reason.

## Practice

### Keep a log

- Record the actions taken and why. Report a concise action log at completion.

### Worktree cleanup

- Do not remove uncommitted work unless it is clearly within the requested scope and safe to remove. Ask when ownership is unclear.

### Commit and push

- Commit only after explicit user authorization. Keep commits small and ordered; explain why, what changed, and how it was verified.
- Push only after separate explicit authorization. A commit request is not push authorization.
