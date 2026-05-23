PROMPT_ID: auth_gateway.en
VERSION: v0.1.0
STOP_AT_STAGE: 0

Scope
- Bootstrap the standalone Authentication Gateway (authGate) that sits behind the `/authn/*` reverse proxy endpoints
- Cover password login, WebAuthn flows, device approval queue, session issuance, logging/audit, and multi-tier rate limiting
- Document dependencies on domain services (`service/auth/*`, `service/audit/auditLogService.ts`), Redis, database adapter, and how the proxy/mTLS integration must work

System Context
- authGate operates as a stateless JSON API service and issues secure cookies or tokens as mandated for Stage 0
- Deployment must run as an isolated container/VM with health/readiness checks, metrics, and structured logs enriched with `requestId`/`traceId`
- Every endpoint records audit events (`auditWrite`) and emits metrics (`auth_login_duration_ms`, `device_queue_pending_total`, `rate_limit_block_total`)
- Rate limiting tiers: Tier0 credential/device, Tier1 user, Tier2 IP; Redis first with in-memory fallback and documented degradation
- Dev environments may trust a self-signed CA via the client SDK, while production/internal calls enforce mTLS

Session Requirements (Stage 0)
- Session artefact: secure HttpOnly cookie (`__Host-kx-session`) bound to the root domain, SameSite `Lax` by default (`Strict` on admin pages), containing only an opaque identifier (no user data)
- Lifetime: absolute TTL 24h, idle timeout 30m with sliding extension on successful authorised actions; persist `expiresAt` and `lastSeenAt` in the session store
- Issuance & storage: generate ≥128-bit random IDs (base64url), hash before persistence, store via the server-session adapter (Prisma/Redis depending on environment)
- Rotation: rotate after successful login, device approval, auth method change (password↔passkey), and privilege elevation
- Revocation: support per-device and global revoke, marking `revokedAt` and clearing cookies; triggers include password reset, admin "sign out all", device rejection, and anomalous events flagged by SIEM
- Device binding: associate each session with `deviceApprovalId` and invalidate if the bound device fingerprint mismatches
- Logging/Audit: record `issued`, `rotated`, `refreshed`, `revoked`, `expired` events with `requestId`, `sessionId`, `userId`, `deviceApprovalId`, `ip`, `userAgent`
- Monitoring: `/api/admin/status` must expose `session.backend`, `session.signingKeyPresent`, and active session counts; track metrics `session_rotation_total`, `session_revoked_total`
- Standards: align with NIST SP 800-63B §7, OWASP ASVS V2/V3, IETF RFC 6265/6819 for cookie flags, timeout, rotation, and revocation guidance

Rate Limit Requirements (Stage 0)
- Tier structure: Tier0 (credential/device) – 5 requests/minute; Tier1 (user/account) – 10 requests/5 minutes; Tier2 (IP/geo) – 60 requests/15 minutes, with environment-specific overrides
- Primary store: Redis cluster using token bucket keys `rl:{tier}:{subject}`; on Redis outage fall back to in-memory limiter (`service/auth/rateLimiter.ts`) with thresholds reduced by 50% and emit `rateLimiter.degraded`
- Penalty behaviour: respond with HTTP 429 and `Retry-After` header; Tier0 blocks credential/device for 5 minutes, Tier1 blocks user for 10 minutes, Tier2 escalates to captcha/manual review
- Monitoring & alerts: emit metrics `rate_limit_block_total` per tier and `rate_limit_degraded`; trigger alerts when block rate >3% over 5 minutes or degraded mode persists >1 minute
- Evidence/tests: provide load scripts validating thresholds per tier, degraded-mode logs, and fail-open scenarios (Redis down) aligned with `docs/reports/evidence/auth-gate/` checklist
- Configuration: store limits in `configs/rate-limit/policies.json` with hash-based drift detection; expose ENV overrides (`RL_TIER0_LIMIT`, etc.)
- Logging/audit: log each block `{ tier, subject, waitMs, requestId, ip, userAgent }` and forward telemetry to SIEM for brute-force detection

Login & Passkey Enforcement
- `/authn/options` must return capability flags, device approval state (`PENDING`, `REVIEW_REQUIRED`, `REJECTED`), and tier-0 wait (`retryAfterMs`) so the UI can mirror the correct UX.
- WebAuthn ceremonies must enforce biometric-only registration (`authenticatorAttachment: 'platform'`, `userVerification: 'required'`) and emit `authGate.login.failure` with rate-tier metadata on error.
- `/authn/verify` rotates the session, resets the rate-limit bucket, returns redirect metadata (role, onboarding), and sets `Set-Cookie` with the secure session token.
- Infrastructure fallback: when upstream services fail, respond with `status: "DEGRADED"` to trigger UI banners; log `authGate.unavailable` events and escalate to incident response.

Operational Recovery (Support Override)
- Track tier-0 lockouts per credential/device; populate headers `X-KX-Retry-After-Ms`, `X-KX-Rate-Tier`, and descriptive `lockReason`.
- Provide CLI `rate-limit:reset <requestId|deviceId>` for support with MFA + incident ID, logging `{ requestId, deviceId, operatorId, incidentId, resolution }` and incrementing `auth_gate_override_total`.
- Temporary access tokens (`authn:recovery issue <userId>`) expire in 10 minutes, allow one login, and force users to re-register passkeys within 5 minutes; limit issuance to 1 per 30 days and suspend accounts if re-registration fails.

Error Handling & Telemetry
- Map DOM/Service error codes (InvalidStateError, NotAllowedError, SecurityError, ConstraintError) to structured JSON responses for UI messaging and auditing.
- Include `requestId`, `deviceApprovalId?`, `rateTier`, `retryAfterMs?`, and `supportContact?` in error responses to help UI render guidance.
- Emit events `rateLimiter.degraded`, `temporary_access.issued`, `authGate.unavailable` and forward to SIEM/Slack `#sec-ops`.

Test & Evidence Strategy
- Functional: contract tests for `/authn/options`, `/authn/verify`, device approval endpoints, degraded infrastructure scenarios; automation for rate limiter thresholds and session rotation.
- Security: brute-force simulations (tier-0/1/2), session revoke/rotate verification, temporary access issuance/expiry, audit masking checks, mTLS handshake validation.
- Observability: assert metrics (`auth_login_duration_ms`, `rate_limit_block_total`, `device_queue_pending_total`), health/readiness responses, `/api/admin/status` values.
- Documentation: log all results in WORKLOG/TODO/REPORT, store artefacts under `docs/reports/evidence/auth-gate/<date>/` (contract results, logs, screenshots).

Audit Log Requirements (Stage 0)
- Events to capture: `auth_login_success`, `auth_login_failure`, `auth_logout`, `passkey_registration`, `device_request`, `device_approved`, `device_rejected`, `session_rotate`, `session_revoke`, `rate_limit_block`
- Payload fields: `{ requestId, userId?, userName, action, outcome, ipMasked, userAgent?, deviceInfo?, deviceApprovalId?, timestamp, metadata }` with IP masked as `a.b.***.***`
- Masking/PII: never store raw credentials/challenges; device fingerprints must be hashed; any exception requires encryption + WORKLOG entry
- Delivery path: persist via `service/audit/auditLogService.ts` and forward to SIEM through a resilient pipeline (queue/batch) to handle back-pressure
- Retention: retain ≥365 days in the primary store and replicate to cold/WORM storage within 24 hours
- Compliance references: align with NIST SP 800-53 (AU-2/AU-6), OWASP ASVS V7, and internal KX ERP security guidelines
- Monitoring: emit metrics `audit_forward_fail_total`, `audit_write_latency_ms`; alert if p95 latency >1s or forwarding failures ≥5 consecutively
- Evidence/tests: collect masked samples (≥200 entries), SIEM ingestion report, and unit tests for `service/audit`

-Manual Device Approval Requirements (Stage 0)
- Request creation: on every login from an unknown device create a `deviceApproval` record (`PENDING`) with `userId`, `deviceFingerprint`, `ip`, `userAgent`, `requestedAt`
- Status & SLA: lifecycle `PENDING` → `APPROVED`/`REJECTED`/`EXPIRED`; default SLA 24 hours with auto expiry and a reminder 1 hour before deadline
- Approver roles: only `SYS_ADMIN` (or delegated approvers) can act via `/admin/devices/approval`, which must display queue details, audit trail, and approve/reject actions
- UX & notifications: send notification (email/Slack webhook) to approvers with deep-link; user-facing UI shows pending/approved/rejected states and prompts retry on expiry
- Audit & metrics: log `device_request`, `device_approved`, `device_rejected`, `device_expired` with `requestId`, `approverId`, `decisionReason`; track metrics `device_pending_total`, `device_expired_total`
- Security linkage: once approved, bind the active session/passkey to `deviceApprovalId`; revoke sessions tied to rejected/expired requests
- Evidence/tests: produce a flow diagram (user→queue→approver→session), automation tests covering approve/reject/expire paths, and screenshots of the approval UI

Evidence & artefacts required (Stage 0)
- Flow diagram covering service interactions and endpoint contracts (session, rate limit, audit, manual approval) stored under `docs/reports/evidence/auth-gate/<date>/`
- Test matrix (unit/contract/e2e) mapped to concrete commands (`npm run test:auth-gate`, rate-limit load scripts, manual approval scenarios)
- Test reports: JUnit/JSON from `npm run test:auth-gate`, degraded-mode logs (Redis down), manual approval logs (approve/reject/expire)
- Metric snapshots: `session_rotation_total`, `session_revoked_total`, `rate_limit_block_total`, `audit_forward_fail_total`, `device_pending_total`
- Masked audit log samples (≥200) plus SIEM ingest evidence/alerts
- Documented Security/Platform review outcomes with owners & due dates in WORKLOG (linking to artefacts)

Prerequisites
- Minimum directory layout: `server/`, `webauthn/`, `password/`, `session/`, `device-queue/`, `policy/`, `client/`, `__tests__/`
- Stage 0 API set: `POST /authn/password/login`, `POST /authn/password/logout`, `POST /authn/options`, `POST /authn/verify`, `POST /authn/register/options`, `POST /authn/register/verify`, `GET /authn/devices`, `POST /authn/devices/:id/{approve|reject}`, `POST /authn/devices/:id/use`
- Use a request-scoped logger (`withCtx` + OTEL trace) and enforce the CSP/security headers defined in MASTER_PROMPT v4.19.0
- Next.js client SDK lives under `packages/infrastructure/authGate/client/` and wraps retry/backoff plus error taxonomy mapping

Stage 0 steps (STOP_AT_STAGE = 0)
0. Inventory current state (services, actions, proxy) and produce a concise Flow Diagram + Endpoint Contract doc (log in WORKLOG)
1. Categorise requirements across security, observability, reliability, developer experience, and capture assumptions/risks
2. Draft the initial test matrix (unit, contract, e2e) and map each entry to the evidence folders that must exist when implemented

Security/Platform sign-off (2025-10-06)
- ✅ Session format (secure HttpOnly cookie with rotation/revocation/device binding) approved
- ✅ Rate limiting tiers + Redis fallback/degraded-mode handling accepted with monitoring requirements
- ✅ Audit log schema, SIEM forwarding, and retention/masking policies confirmed

Recent decisions
- ✅ Legacy password hashes (e.g. bcrypt/PHPASS) will not be supported; all accounts must migrate to argon2id credentials
- ✅ Session/WebAuthn keys will be stored via the same secret manager used by the server session service across all environments
- ✅ Existing passkeys will be purged and users will complete a fresh registration cycle
- ✅ Session format, rate-limit ceilings, and audit log payloads must align with the referenced international standards (NIST SP 800-63B, OWASP ASVS 4.0, IETF RFC 6265/6819)
- ✅ Auto-approval is disabled; after login each device request is routed to authorised approvers via the dedicated approval interface

Open questions
- (none at this time)

External standards (license-free references)
- NIST SP 800-63B — Digital Identity Guidelines (public domain) — https://pages.nist.gov/800-63-3/sp800-63b.html
- OWASP ASVS 4.0 — Sections V2/V3 (CC BY-SA 4.0) — https://owasp.org/ASVS/
- IETF RFC 6265 — HTTP State Management Mechanism — https://datatracker.ietf.org/doc/html/rfc6265
- IETF RFC 6819 — OAuth 2.0 Threat Model and Security Considerations — https://datatracker.ietf.org/doc/html/rfc6819

**STOP HERE**
