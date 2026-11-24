# Frontend agent instructions

Read and follow this repository's [UB Mode Vue skill](.agents/skills/ub-mode-vue/SKILL.md) when changing, reviewing, or testing frontend code.

## Stack and organization

- The frontend uses Vue 3.5, Vite 8, Vue Router 5, Pinia 4, PrimeVue 4, and Vue I18n 11.
- `src/components/` contains views and reusable UI, `src/layouts/` contains application shells, `src/services/` contains API and domain operations, `src/stores/` contains Pinia state, and `src/locales/` contains the English and Spanish dictionaries.
- Put reusable Vue logic that owns reactive state or lifecycle work in `src/composables/`. Keep HTTP calls in services and presentation in components.

## State, language, and lifecycle

- Use Pinia for state shared across views. Use composables for reusable logic with Vue state or lifecycle needs; keep view-only state local.
- Keep visible text in both `src/locales/en.json` and `src/locales/es.json`, and access it through the existing translation helpers.
- Clear timers and event listeners when their owner is disposed. Ignore asynchronous results after a component unmounts or the authenticated user changes.

## Payments

- Retries and recovery must retain the original idempotency key, price, and checkout action. Do not silently turn a renewal or upgrade into a purchase.
- Laravel is authoritative for the confirmed price, payment status, and access grant. The frontend must not simulate a successful charge or grant access.

## Validation and change control

- Before delivering frontend logic changes, run `npm run lint`, `npm run format:check`, `npm test`, and `npm run build` from this directory.
- Keep changes within the requested scope. Create commits or push only when the user explicitly authorizes that action; commit approval does not authorize a push.
