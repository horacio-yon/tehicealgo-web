# Frontend agent instructions

## Skills

Read and follow the relevant repository and globally installed skills according to the task:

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
| GSAP Skills (global) | Advanced animations, transitions, microinteractions, and motion design. |

- Load only the skills relevant to the current task.
- Follow their workflows and consult referenced resources when needed.
- Combine skills when a task involves multiple disciplines.
- Repository-specific requirements take precedence over generic skill recommendations.
- UB Mode Vue remains mandatory when changing, reviewing, or testing frontend code.
- Do not load unrelated skills unnecessarily.
- Report any required skill that is unavailable.

## Stack and organization

- The frontend uses Vue 3.5, Vite 8, Vue Router 5, Pinia 4, PrimeVue 4, and Vue I18n 11.
- `src/core/` contains application infrastructure such as API, routing, theme, and i18n.
- Translations live in `src/core/locales/`.
- `src/features/<feature>/` owns feature-specific views, components, services, styles, and tests.
- `src/shared/` is for modules intentionally reused across features.
- `src/layouts/` contains application shells.
- Keep stateful Vue logic with its owning feature, using a feature-local `composables/` folder when it is shared within that feature.
- Keep HTTP calls in services and presentation in components.
- Prefer existing architectural patterns before introducing new abstractions.
- Avoid premature abstractions, unnecessary complexity, and duplicated logic.
- Keep components focused, cohesive, and maintainable.

## UI/UX and design system

- Preserve Te hice algo as the product name and maintain the established visual language.
- Inspect existing components, layouts, styles, and design tokens before introducing new UI.
- Reuse existing components and tokens instead of creating parallel design systems.
- Use the relevant design skills to inform decisions, not to replace the existing visual identity without approval.
- Maintain visual consistency across pages, components, and interaction states.
- Support both light and dark themes.
- Ensure responsive layouts, accessible contrast, keyboard navigation, and visible focus states.
- Use semantic HTML and accessible component patterns.
- Ensure interactive elements provide clear visual feedback.
- Prefer existing PrimeVue components when they satisfy the design and functionality requirements.
- Customize components through the established theme and styling mechanisms.
- Do not introduce new UI frameworks, styling libraries, or dependencies without approval.

## Visual quality standards

- Aim for polished, premium, production-ready interfaces.
- Maintain a distinctive, warm, and emotionally engaging product identity.
- Avoid generic AI-generated design patterns and repetitive layouts.
- Establish a clear visual hierarchy and balanced composition.
- Use intentional typography, whitespace, alignment, and proportion.
- Maintain consistent spacing, button sizes, border radii, and iconography.
- Avoid excessive gradients, shadows, borders, cards, and decorative elements.
- Avoid unnecessary nesting of cards inside cards.
- Avoid excessive use of pills, badges, and oversized headings.
- Use color intentionally to communicate hierarchy, meaning, and interaction states.
- Prioritize clear primary and secondary actions.
- Make important information easy to scan and understand.
- Design loading, empty, error, success, disabled, active, hover, and focus states where applicable.
- Prevent unexpected layout shifts and visual overflow.
- Use meaningful microinteractions that provide visual feedback.
- Prefer quality, clarity, and personality over unnecessary visual complexity.
- Do not sacrifice usability for visual aesthetics.
- Preserve visual consistency in both light and dark themes.
- Do not redesign unrelated sections without approval.

## Animation and motion design

- Prefer CSS transitions and Vue Transition for simple UI interactions.
- Use GSAP for complex sequences, advanced microinteractions, and coordinated animations.
- Load only the relevant official GSAP skills:
  - `gsap-core`: Core animations and easing.
  - `gsap-timeline`: Coordinated animation sequences.
  - `gsap-frameworks`: Vue integration and lifecycle management.
  - `gsap-performance`: Animation performance optimization.
  - `gsap-scrolltrigger`: Scroll-driven animations.
  - `gsap-plugins`: Advanced animation effects.
  - `gsap-utils`: Animation utilities.
- Integrate GSAP correctly with Vue 3 Composition API.
- Scope component animations using `gsap.context()` where appropriate.
- Clean up animations, timelines, and ScrollTriggers when components unmount.
- Prefer transforms and opacity whenever possible.
- Avoid unnecessary layout recalculations and expensive rendering operations.
- Respect `prefers-reduced-motion`.
- Prevent animation conflicts during rapid user interactions.
- Avoid animations that delay or block essential actions.
- Use appropriate durations, easing curves, and stagger effects.
- Prioritize smooth, elegant, purposeful, and meaningful motion.
- Use motion to reinforce visual hierarchy, guide attention, and communicate state changes.
- Avoid excessive animations and unnecessary visual effects.
- Ensure decorative animations do not interfere with user interaction.
- Preserve accessibility, responsiveness, and performance.
- Do not introduce additional animation libraries without approval.

## UI/UX implementation workflow

For significant UI/UX changes:

1. Inspect the existing implementation, components, and design system.
2. Identify visual, interaction, and usability problems.
3. Load the relevant design and implementation skills.
4. Define the design direction, visual hierarchy, and interaction behavior.
5. Implement changes using existing components, tokens, and architectural patterns.
6. Inspect the rendered result using browser tooling when available.
7. Refine visual inconsistencies, animations, and responsive behavior.
8. Verify loading, empty, error, success, and interaction states where applicable.
9. Run the required validation checks.
10. Report changes, validation results, and remaining limitations.

When browser tooling is available:

- Validate representative desktop, tablet, and mobile viewport sizes.
- Verify both light and dark themes.
- Inspect spacing, alignment, typography, overflow, and visual hierarchy.
- Test relevant user interactions and navigation flows.
- Check browser console errors and warnings.
- Verify animations and reduced-motion behavior when applicable.
- Capture screenshots when useful for evaluating significant visual changes.
- Refine identified visual issues before delivering the implementation.

Do not consider a UI task complete solely because the code compiles.

Report any visual validation that could not be performed.

## State, language, and lifecycle

- Use Pinia for state shared across views.
- Use composables for reusable logic with Vue state or lifecycle needs.
- Keep view-only state local.
- Avoid unnecessary global state.
- Keep visible text in both `src/core/locales/en.json` and `src/core/locales/es.json`, and access it through the existing translation helpers.
- Avoid hardcoded user-facing text.
- Consider differences in translated text lengths when implementing layouts.
- Clear timers, subscriptions, observers, and event listeners when their owner is disposed.
- Ignore asynchronous results after a component unmounts or the authenticated user changes.
- Prevent stale asynchronous responses from overwriting newer state.
- Handle asynchronous loading, success, and failure states explicitly.
- Prevent unintended duplicate submissions.

## Payments

- Retries and recovery must retain the original idempotency key, price, and checkout action.
- Do not silently turn a renewal or upgrade into a purchase.
- Laravel is authoritative for the confirmed price, payment status, and access grant.
- The frontend must not simulate a successful charge or grant access.
- Do not treat client-side state as proof of payment or authorization.
- Prevent accidental duplicate checkout submissions while preserving legitimate retries.
- Handle pending, failed, cancelled, and confirmed payment states according to backend responses.
- Do not modify payment contracts, pricing rules, or access-grant behavior without explicit approval.

## Validation and change control

- Before delivering frontend logic changes, run the following commands from this directory:

  ```bash
  npm run lint
  npm run format:check
  npm test
  npm run build
  ```
- For visual-only changes, run the relevant validation commands and verify the affected UI.
- Add or update tests when behavior changes.
- Prefer testing observable behavior rather than implementation details.
- Report validation failures and any checks that could not be completed.
- Do not claim that validation passed unless it was actually executed successfully.
- Keep changes within the requested scope.
- Preserve unrelated existing changes.
- Do not perform unrelated refactoring without approval.
- Do not weaken existing tests, validation rules, or security checks to make changes pass.
- Do not introduce new dependencies without approval.
- Do not expose credentials, tokens, or sensitive information.
- Create commits or push only when the user explicitly authorizes that action.
- Commit approval does not authorize a push.

## Delivery expectations

When completing a task, provide a concise summary of:

- Implemented changes.
- Relevant technical and design decisions.
- Skills used.
- Validation commands executed and their results.
- Visual validation performed, when applicable.
- Remaining issues, risks, or limitations.

Do not claim completion of work that has not been implemented or verified.
