PROMPT_ID: ui.login.page.en
VERSION: v0.1.0
STOP_AT_STAGE: 0

SCOPE
- Define the UI/UX specification for `/auth/login` (client component) aligned with the “Midnight Slate + Pastel Accent” theme in `ui/theme/UI_THEME.th.md`.
- Keep all business/security rules in the backend (`AUTH_GATEWAY`); this prompt covers View concerns only (layout, components, interactions, accessibility, client-side state orchestration).
- Document how the UI triggers server actions that proxy to `AUTH_GATEWAY` so every policy (passkey, rate-limit, device approval) is enforced centrally.

PRE-READS
- `docs/prompts/subprompt/controller/AUTH_GATEWAY.en.md` — enforcement rules for authentication/session/rate limit.
- `docs/prompts/subprompt/controller/ui/theme/UI_THEME.th.md` — color, typography, glassmorphism tokens.
- `docs/reports/evidence/auth-gate/2025-10-06/passkey-policy/README.md` — passkey review behaviour and UX messages.
- `docs/prompts/subprompt/controller/ui/PROMPT_UI_SHELL.md` — shell structure and post-login navigation handoff.

VIEW & SERVER ACTION CONTRACT
- Security delegation: all authentication, session, and rate-limit logic remains in `AUTH_GATEWAY`; this prompt dictates how the UI renders responses and triggers allowed actions.
- Server action bridge:  
  - Permitted actions: `LoginWithPasswordAction`, `getAuthenticationOptions`, `PassKeyCheckAction`, `registerWebAuthnAction` — each forwards payloads to `AUTH_GATEWAY` (`/authn/options`, `/authn/verify`) and relays the raw result.  
  - Surface every constraint from `AUTH_GATEWAY`: passkey-first policy, device approval states (`PENDING`, `REVIEW_REQUIRED`, `REJECTED`), retry headers (`X-KX-Retry-After-Ms`, `X-KX-Rate-Tier`), degraded banners.  
  - Reuse shared dispatchers (`authDispatchers.login`, `auditLog`) to propagate `requestId`/telemetry; never replicate enforcement on the client.  
  - Post-login navigation must still invoke `accessGateClient.preload`, using decision metadata supplied by `AUTH_GATEWAY` (role, onboarding tasks).
- Error-message mapping (sanitise responses to avoid account enumeration):
  - `INVALID_CREDENTIALS`, `ACCOUNT_NOT_FOUND` → Display unified copy “Incorrect username or password” with a “Forgot password” CTA and Tooltip carrying the `requestId`.
  - `ACCOUNT_LOCKED`, `DEVICE_PENDING`, `DEVICE_REVIEW_REQUIRED` → Yellow banner with status badge; show “Contact administrator” CTA (mailto/phone). When session hint `isApprover=true`, surface a secondary CTA linking to `/admin/passkey-review`.
  - `DEVICE_REJECTED` → Red banner describing the rejection plus a “Request new approval” button that calls `requestDeviceReviewAction`.
  - `RATE_LIMITED` → Countdown derived from `retryAfterMs`; temporarily disable submit/passkey buttons without revealing the tier.
  - `UPSTREAM_DEGRADED`, `TEMPORARY_ACCESS_REQUIRED` → System status banner, hide dependent features, and surface emergency contact info.
- View blueprint:  
  - **Hero Panel** — Glass card, 28 px radius (desktop)/22 px (≤540 px), centred (max-width 480 px desktop / 360 px mobile) with logo, tagline, diagnostics slot, language toggle (EN/TH), and help link.  
  - **Credential Stack** — Username/password inputs plus passkey CTA in a single vertical stack. Username hint “Corporate email or employee ID”; password field with show/hide, `Enter` submit, helper policy text; passkey CTA as primary gradient button with secondary ghost “Choose another account” when conditional UI is active.  
  - **Policy & Alert Region** — Glass alert container for policy errors (`REVIEW_REQUIRED`, `REJECTED`), rate-limit status, or pending device notifications (fed from store/intents).  
  - **Support Footer** — “Need help? Contact Service Desk + phone/link” with icon and muted styling on translucent background.  
  - **Floating label input** — Labels start overlapped like placeholders; on focus/value they transition (≥0.2 s) to the border, shrink, and highlight (reserve padding for the floated state, set border to `rgba(255,255,255,0.4)` and label accent such as `#9FD3FF`).  
  - **Message slot** — Hidden border/text when idle (transparent placeholder space). On error/alert, display message with bold border + subtle background tint per mapping.  
  - **Primary button state** — `Sign in` button default blue; on press show “Validating access” with red background ≥800 ms while checking, then switch to green “Signing you in” ≥800 ms once the token is received.

Designed UI (Mockup Summary)
- Panel stays centred via a flex container (`min-height:100vh`) with ~64 px top/bottom padding on desktop.
- Element order when idle: Logo → “Welcome” headline → Username field → Password field → transparent message slot → `Sign in` button.
- Floating labels animate from inside the inputs to the border on focus/value, shrinking in size while the border adopts the active colour.
- `Sign in` button cycles through three visible states (default blue, red “Validating access”, green “Signing you in”), each displayed for at least 800 ms so users perceive progress.
- Input column ~360 px wide; inputs are transparent with 1.5 px bottom border and drop-shadow on focus, labels float (top:50% → -6 px, scale 0.72) without background, toggle button uses outline eye SVG and switches to a glance-right icon when the password is visible.
- Message slot (48 px) remains transparent until status data arrives, then applies the mapped pastel border/background for rate-limit, pending device, degraded, etc.
- Form behaviour: when verification starts, the `Sign in` button remains disabled for the entire `isVerifying` → `success` sequence; the button text progresses through “Validating access” with a red gradient (≥800 ms), then “Signing you in” with a green gradient (≥800 ms), and finally “เข้าสู่ระบบสำเร็จ” before redirect; error responses apply the `error-shake` animation to the form block; the password toggle updates `aria-pressed` and swaps to a glance-right eye icon when revealing the password; once success is dispatched, add `page-fade-out` to fade the screen prior to navigation.

COMPONENT GUIDELINES (DEPENDENCY-LESS)
- Break down components by responsibility: `LoginHero`, `LoginForm`, `PasskeyCTA`, `LoginAlerts`, `SupportFooter`, `LanguageToggle`.
- UI hooks such as `useLoginAccessibility()` or `usePasskeyAutoFocus()` live in `src/app/(public)/auth/login/hooks/`, receive state via selectors from `loginStore`, and avoid direct service imports.
- Consume the shared reducer/state machine from `packages/application/auth` via context or prop injection; do not duplicate the backend rules on the client.
- All strings must support i18n (TH/EN) via a shared dictionary module (`loginCopy.ts`); avoid hard-coded literals.

INTERACTION & ACCESSIBILITY
- Conditional UI: when `autofill_ready` is true, focus the username field and hide the passkey button until the sheet appears.
- Keyboard-first: tab order → Username → Password → Passkey CTA → Primary Submit → Support links → Language toggle; support reverse navigation with `Shift+Tab`.
- Focus visible: border `rgba(213,18,62,0.78)` plus glow per theme token.
- Screen reader: mark the Policy & Alert Region `aria-live="polite"`; passkey button should announce “Sign in with Passkey (recommended)”.
- Error state: invalid password triggers a subtle 150 ms shake; honour `prefers-reduced-motion` to disable animation.

RESPONSIVENESS & DEVICE HANDLING
- Mobile ≤540px: reduce radius to 22px, padding 24px, position logo above the form, and make CTAs full width.
- Desktop ≥960px: optional hero illustration (blur blob) behind the panel; adjust shadow tokens from the theme.
- Unsupported browsers (no passkey): show info card (light blue) with “Use password” fallback and link to Chrome/Edge guidance.

UI TESTING
- Storybook/Playwright visuals: capture at least six states (default, passkey ready, password fallback, policy review required, rate limit locked, unsupported browser).
- Accessibility scan: run `@playwright/test` with `axe-core` or `npm run perf:lhci`; target Accessibility ≥95 before merge.
- Playwright scenario for `RATE_LIMITED` must assert that submit/passkey controls stay disabled until the `retryAfterMs` countdown ends.
- Contract/visual regression should confirm `INVALID_CREDENTIALS` and `ACCOUNT_NOT_FOUND` share identical messaging snapshots.
- Translation parity: unit snapshot ensuring TH/EN dictionaries share the same keys (`expect(translation.th.keys).toMatchObject(translation.en.keys)`).

EVIDENCE & TEST GROUPINGS
- Functional UI coverage: Storybook visual diffs and Playwright happy-path runs (passkey success, password fallback, pending-device banner) stored under `docs/reports/evidence/auth-login/<date>/ui`.
- Controller ↔ Gateway integration: Server-action contract tests validating headers (`X-KX-Retry-After-Ms`), error codes, and redirect payloads, logged in `docs/reports/evidence/auth-login/<date>/controller`, including assertions for countdown behaviour.
- Security & resilience: Playwright/contract scenarios that trigger tier-0 lock, infrastructure degraded mode, temporary access, plus audit samples (requestId/deviceId) referencing `AUTH_GATEWAY`, ensuring no message discloses account-specific details.
- Reporting hygiene: Update `docs/reports/WORKLOG.md`, `docs/reports/TODO.md`, and `docs/reports/REPORT*.md` whenever tests run or evidence is captured.

CONSTRAINTS & DUPLICATION GUARD
- Do not replicate any rule from `AUTH_GATEWAY`; render strictly based on the response/published headers.
- Preserve policy/accessibility behaviour, and coordinate with Security for any passkey-flow change.

> After completing Stage 0 preparation (spec + evidence plan), print **STOP HERE**.
