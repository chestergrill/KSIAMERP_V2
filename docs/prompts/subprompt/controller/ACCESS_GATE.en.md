PROMPT_ID: access_gate.en
VERSION: v0.1.0
STOP_AT_STAGE: 0

Scope
- Bootstrap the Authorization Gateway (accessGate) behind `/authz/*`, enforcing deny-by-default RBAC/ABAC policies
- Cover policy engine, caching (Redis + in-memory fallback), simulator endpoints, metrics/audit, integration with authGate-issued sessions/roles, and contingency plans
- Enumerate dependencies: `service/rbac/rbacService.ts`, navigation metadata (`src/lib/config/appNavigation.ts`), session payload structure, and any registry data impacting entitlements

System Context
- accessGate exposes a RESTful JSON API, must respond within 50 ms on cache hits, and logs each request with `requestId`, `userId`, `resource`, `action`, `decision`, `policyVersion`
- Policy evaluation tiers: static deny, RBAC table, ABAC predicate, risk policy, post-hook masking—with evidence required for each tier
- Support policy versioning and cache invalidation (pub/sub or webhook) and emit metrics `authz_cache_hit_rate`, `authz_decision_seconds`
- Provide simulation mode (`/authz/simulate`) for the RBAC Simulator UI while flagging audit entries as simulation traffic
- Internal callers must use mTLS with IP allowlists; dev environments may rely on client SDK trust of self-signed CA only

Prerequisites
- Minimal directory layout: `server/`, `policy-engine/`, `adapters/`, `cache/`, `client/`, `__tests__/`
- Stage 0 API set: `POST /authz/check`, `POST /authz/simulate`, `GET /authz/policy/version`, `POST /authz/cache/invalidate`
- Enforce error taxonomy (`AUTH_DENY`, `AUTHZ_POLICY_ERROR`, `AUTHZ_CACHE_DEGRADED`, …) and translate deny to HTTP 403, dependency failures to 424
- Client SDK under `packages/infrastructure/accessGate/client/` must support batching, retry, circuit breaker, and map responses to boolean decisions with predicate messaging

Stage 0 steps (STOP_AT_STAGE = 0)
0. Inventory the current role → resource mapping and predicate hints (from docs) and log identified gaps in WORKLOG
1. Draft the Policy Data Model (subject, resource, action, context) plus class diagram for policy engine/cache/fallback layers
2. Define the initial test matrix (unit, contract, integration) and note evidence folders that must exist once implemented

Review topics with Security / Compliance
- Source of truth for role assignments (session payload vs directory service) and sync cadence
- Resource/action scope requiring ABAC predicates and how predicate definitions are stored/audited
- Cache invalidation mechanism (pub/sub, webhook) and logging/approval requirements
- Error/decision masking rules for internal API/UI consumers

Open questions
- Do we need to honour legacy data-level RBAC contracts or can we start with a greenfield policy model?
- How will policy snapshots be promoted across environments (dev/staging/prod) without drift?
- What is the fallback decision (deny-all vs cached-allow) when both cache and policy engine are unavailable?

**STOP HERE**
