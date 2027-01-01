# Te hice algo frontend

Vue client for Te hice algo. All user-facing copy is translated into Spanish and English; Spanish is the default. Technical documentation and identifiers use English.

## Resume checkpoint

The latest work adds an authenticated customer workspace, standalone visual editing, and ZIP/HTML template upload
with editable JSON configuration. The existing public site and PrimeVue administration remain.

The frontend tests and production build have been run after the template upload/editor changes. The backend suite also
passes. Browser checks cover selected interactions and viewports; they do not provide full cross-browser end-to-end
coverage.

## Stack

- Vue 3.5, Vite 8, Vue Router 5.5 and Pinia 4.1.
- PrimeVue 4.5.5, Aura through `@primeuix/themes` 1.2.5, and PrimeIcons 7.0.0.
- Vue I18n 11.4, with persisted language and light/dark preferences.
- Laravel Sanctum SPA authentication through sessions, HttpOnly cookies and CSRF protection. The frontend does not use Bearer authentication tokens.

## Running tests

Run the full frontend suite with `npm test`. Browser-heavy tests can also run one test file at a time with `npm run test:serial`; this keeps the same tests and assertions while reducing simultaneous Chromium load. In Windows PowerShell, invoke it as `npm.cmd run test:serial`.

## Seasonal public theme

`VITE_APP_SEASON` selects the public landing season without changing the original design or business logic:

| Value | Public experience |
| --- | --- |
| `default` | Original Te hice algo hero and shared header. This is the fallback. |
| `christmas` | Christmas hero and seasonal details on the shared public header. |
| `auto` | Christmas from December 1 through December 31, using `America/Lima`; original design the rest of the year. |

Set the value in the frontend environment (`.env.local` for local work or the deployment build environment). Restart Vite after changing a local environment file. Production deployments must set the value before running the frontend build and redeploy the resulting assets; Vite embeds `VITE_*` values into the bundle. Unknown values resolve to `default`. Seasonal translations live in `src/core/locales/`, and Christmas-only artwork and motion are loaded only while that variant is active. The light/dark preference remains an independent setting.

PrimeVue dependencies use the pinned MIT versions already selected for this project. Do not replace them with a different major version to resolve a license warning.

## Routes and layouts

Vue Router uses history URLs without a hash. Production hosting must serve the SPA entry point for application routes.

| Route | Purpose |
| --- | --- |
| `/dashboard` | Customer workspace and real account statistics |
| `/dashboard/templates` | Owned personalized projects |
| `/dashboard/explore` | Available catalog and access options |
| `/dashboard/publications` | Published projects |
| `/dashboard/purchases` | Verified purchase history |
| `/dashboard/downloads` | Download history |
| `/dashboard/subscription` | Current subscription and expiration |
| `/dashboard/settings` | Persisted preferences and account actions |
| `/editor/projects/:id` | Standalone visual project editor |
| `/admin/templates` | Existing administrative template management and version uploads |

`UserDashboardLayout` is independent of the administration layout and public landing. It includes responsive navigation, breadcrumbs, account identity, role, active plan, language selection and theme controls. The editor has its own full-screen layout.

Authentication guards restore the current session before protected navigation. Authenticated visitors to login are redirected into the application. Session expiration clears account-specific workspace state; late responses from the previous session cannot repopulate that state.

## Implemented workspace

- Server-provided statistics for available, personalized, purchased and published templates.
- Grid/list presentation, search, filters, pagination, empty states and loading states.
- Actual authenticated thumbnail images when generated; explicit unavailable states when the renderer is disabled. Decorative images do not stand in for rendered templates.
- Actions driven by backend permissions: open/edit, preview, publish/unpublish and download.
- Project creation pins an immutable source version. Personal changes are stored as independent revisions.
- Unique-subdomain publication of saved revisions, with conflict and validation feedback.
- Real authenticated ZIP downloads and purchase/download history.
- Premium access dialogs explicitly identify that checkout is not configured. No simulated purchase grants access.

Roles, active subscriptions and verified individual purchases are separate concepts. Laravel remains authoritative for all access decisions. A Platinum role label alone does not grant an active Platinum subscription.

## Visual editor

The editor loads the real template in an isolated, sandboxed iframe and exposes properties defined by its JSON schema. Supported fields include text, colors and images. Live preview is debounced; saving appends a revision and uses optimistic concurrency to reject stale updates.

Image uploads are sent to the backend for validation and recoding, then remain private to the project. Packaged and uploaded images can be selected without modifying the original template. Publication and download use saved revisions. Unsaved changes are guarded when leaving the editor.

Preview messages are accepted only from the current iframe and known editable property keys. Preview URLs must match the configured isolated origin and cannot point to the application host. Parent frame restrictions and the server sandbox policy provide complementary controls.

## Administrator template files and JSON configuration

The template form accepts a validated ZIP or standalone HTML file. ZIP entrypoints resolve to root
`index.html`/`index.htm` or the only HTML file. Select an entrypoint if multiple candidates exist.

Standalone HTML cannot include sibling assets. Local or remote CSS, script, image, font, and other resource references
require a ZIP. The form accepts an editable-property JSON array using the `data-editable` contract. The backend detects
root `editable-schema.json` and uses it as the uploaded configuration.

Administrators can edit the latest version's JSON, save it without rewriting source files, restore the upload
configuration, and preview saved values in the isolated iframe. Definitions use `key`, `label`, `type`, and `default`,
with optional color `property`. HTML targets use `data-editable="key"`. Only text, hexadecimal color, and packaged
image values are applied.

## Code map

- `src/shared/stores/workspace.js`: account overview, refresh and logout-safe state.
- `src/shared/services/workspace.js`: workspace, project, preview, publication, upload and download integration.
- `src/core/api.js`: shared cookie/CSRF requests, multipart uploads and authenticated downloads.
- `src/features/editor/`: customer navigation, template actions, thumbnails, publication dialog, editor properties and activity history.
- `src/core/locales/`: English and Spanish workspace and editor labels, feedback, statuses and validation messages.
- `src/shared/styles/workspace.css`: workspace and editor styles using the existing administration design tokens.

Keep API calls in the service layer and access decisions in Laravel. Reuse the current layouts, services and translations rather than creating another application.

## Backend and local environment

See [the backend README](../manage_template/README.md) for the API, data model, preview/publication configuration, security limits and renderer deployment requirements. OpenAPI is maintained in the backend at `public/openapi.json`.

For local setup, migration and seeder commands, feature flags, and the three development listeners, see the [local development guide](../manage_template/docs/DESARROLLO_LOCAL.md).

The development frontend is normally served at `http://localhost:5173`, the application API at `http://localhost:8000`, and isolated previews at `http://127.0.0.1:8001`. The isolated host requires its own application listener and must remain separate from the authenticated application origin. No application listener or worker was started during the final documentation pass.

For local Culqi card tokenization, put `VITE_CULQI_PUBLIC_KEY=pk_test_...` in the ignored frontend `.env.local`. Keep `sk_test_...` only in Laravel's local environment. The pricing page shows a card action only when the backend reports the confirmed price and checkout offer as available; checkout and real charges remain disabled by default. This Culqi card flow does not enable independent Yape; hosted Yape through Mercado Pago Checkout Pro Orders is separate and uses Laravel's `MERCADOPAGO_HOSTED_YAPE_ENABLED` flag.

Published local addresses use `{subdomain}.sites.localhost:8001` by default. Local hostname resolution and production DNS/TLS must be configured for the corresponding environment. Do not change existing environment files without checking their current settings.

## Demo data

Existing local seeders define `admin@manage-template.test` and `demo@manage-template.test`, with password `123456`. These are development-only credentials.

The optional backend `WorkspaceDemoSeeder` defines additional Gold and Platinum demo accounts, 30-day demo subscriptions, a real Studio Starter template package and a personalized demo project. It is restricted to local/testing environments, does not create payments or public sites, and has not been applied to the application database during this work. Refer to the backend README for details.

## Verification status

After the template upload/editor changes, the frontend suite passed 18 tests and the production build succeeded.
Browser-based responsive and end-to-end verification remains outstanding.

That build result predates the current catalog-card redesign and does not validate this working tree. The affected
serial browser suite (4 tests), lint, formatting check, and `git diff --check` passed for the catalog changes. The
production build remains pending until the deployment's definitive HTTPS origin is configured in
`VITE_PUBLIC_SITE_URL`; then run `npm run build`.

Manual review should cover session restoration, ES/EN and themes, mobile navigation, role/plan restrictions, template version upload, project creation, live property/image editing, stale-save conflicts, publication, isolated previews and authenticated downloads. Missing renderer output must display an unavailable state rather than a decorative fallback.

## Remaining work and limitations

- The external isolated thumbnail renderer is prepared but disabled by default. Actual Chromium rendering has not been verified. No Docker, browser binaries or renderer dependencies were installed.
- Checkout, provider-verified payment webhooks, recurring billing and renewal management remain incomplete. Do not present the purchase history implementation as a completed payment integration.
- Broader administrator user/permission/payment/subscription management still requires completion; existing admin template management remains functional.
- Saved revisions exist in the backend, but a complete revision browsing/restoration interface remains pending.
- Production preview/publication hosting, isolated worker provisioning and actual browser verification remain pending.

Both project READMEs are handoff checkpoints. Preserve the documented limitations; browser-based verification remains
outstanding.
