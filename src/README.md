# src/

Application code root (Next.js App Router).

## Structure (planned per MASTER_PROMPT v4.21.0)

```
src/
├── app/
│   ├── (protected)/      # auth-gated routes (workspace, admin, modules)
│   ├── (public)/         # public routes (login, setup, marketing)
│   └── api/              # route handlers (adapters → domain services)
├── domain/
│   ├── ports/            # interfaces
│   └── services/         # bounded contexts (gl, ar, ap, workflow, ...)
├── components/           # shared UI
└── lib/                  # utilities (auth, config, format, ...)
```

## Status

Empty — fresh start 2026-05-23.

## Legacy Reference

Prior 360 TS/TSX files at `KSIAMERP_GPT/src/`.
