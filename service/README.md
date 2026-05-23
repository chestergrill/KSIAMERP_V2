# service/

Cross-cutting service layer (per ADR `docs/reports/decisions/ARCHITECTURE_DECISION_2026-05.md` dual-track).

## Planned Folders

- `auth/` — authentication primitives (WebAuthn, session, signing)
- `audit/` — audit trail (append-only log)
- `rbac/` — role-based access control
- `users/` — user management
- `deploy/` — deployment helpers
- `config/` — configuration loader

## Status

Empty — fresh start 2026-05-23.

## Note

Per WU-101 ADR: cross-cutting concerns live here. Bounded contexts (gl, ar, ap, workflow, inventory) live under `src/domain/services/<module>/`.
