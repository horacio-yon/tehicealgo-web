# Frontend agent instructions

## Skills

Read and follow the relevant repository skills according to the task:

| Skill | When to use |
|---|---|
| [UB Mode Vue](.agents/skills/ub-mode-vue/SKILL.md) | Changing, reviewing, or testing frontend code. |
| [UI/UX Pro Max](.agents/skills/ui-ux-pro-max/SKILL.md) | UI/UX design, visual audits, accessibility, responsive layouts, and usability improvements. |
| [Design](.agents/skills/design/SKILL.md) | Design tasks requiring coordination across multiple design disciplines. |
| [Design System](.agents/skills/design-system/SKILL.md) | Design tokens, typography, colors, spacing, and component consistency. |
| [UI Styling](.agents/skills/ui-styling/SKILL.md) | Styling, visual refinement, and UI component implementation. |
| [Brand](.agents/skills/brand/SKILL.md) | Brand identity, logos, and visual communication. |
| [Banner Design](.agents/skills/banner-design/SKILL.md) | Promotional banners and marketing assets. |
| [Slides](.agents/skills/slides/SKILL.md) | Presentation and slide-related tasks. |

- Load only the skills relevant to the current task.
- Follow their workflows and consult referenced resources when needed.
- Combine skills when a task involves multiple disciplines.
- Repository-specific requirements take precedence over generic skill recommendations.
- UB Mode Vue remains mandatory when changing, reviewing, or testing frontend code.

## Stack and organization

- The frontend uses Vue 3.5, Vite 8, Vue Router 5, Pinia 4, PrimeVue 4, and Vue I18n 11.
- `src/core/` contains application infrastructure such as API, routing, theme, and i18n; translations live in `src/core/locales/`.
- `src/features/<feature>/` owns feature-specific views, components, services, styles, and tests. `src/shared/` is for modules intentionally reused across features, and `src/layouts/` contains application shells.
- Keep stateful Vue logic with its owning feature, using a feature-local `composables/` folder when it is shared within that feature. Keep HTTP calls in services and presentation in components.

## UI/UX and design system

- Preserve Te hice algo as the product name and maintain the established visual language.
- Inspect existing components, layouts, styles, and design tokens before introducing new UI.
- Reuse existing components and tokens instead of creating parallel design systems.
- Use the relevant design skills to inform decisions, not to replace the existing visual identity without approval.
- Maintain visual consistency across pages, components, and interaction states.
- Support both light and dark themes.
- Ensure responsive layouts, accessible contrast, keyboard navigation, and visible focus states.
- Prefer subtle, purposeful animations and respect reduced-motion preferences.
- Do not introduce new UI frameworks, styling libraries, or dependencies without approval.
- When browser tooling is available, visually validate UI changes at representative desktop, tablet, and mobile viewport sizes. Report any visual validation that could not be performed.

## State, language, and lifecycle

- Use Pinia for state shared across views. Use composables for reusable logic with Vue state or lifecycle needs; keep view-only state local.
- Keep visible text in both `src/core/locales/en.json` and `src/core/locales/es.json`, and access it through the existing translation helpers.
- Clear timers and event listeners when their owner is disposed. Ignore asynchronous results after a component unmounts or the authenticated user changes.

## Payments

- Retries and recovery must retain the original idempotency key, price, and checkout action. Do not silently turn a renewal or upgrade into a purchase.
- Laravel is authoritative for the confirmed price, payment status, and access grant. The frontend must not simulate a successful charge or grant access.

## Validation and change control

- Before delivering frontend logic changes, run `npm run lint`, `npm run format:check`, `npm test`, and `npm run build` from this directory.
- For visual-only changes, run the relevant validation commands and verify the affected UI.
- Report validation failures and any checks that could not be completed.
- Keep changes within the requested scope.
- Create commits or push only when the user explicitly authorizes that action; commit approval does not authorize a push.
