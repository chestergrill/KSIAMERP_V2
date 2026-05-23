# KX ERP v2

> Fresh start of KX ERP — bootstrapped 2026-05-23 from legacy snapshot `v0-legacy-final-20260523`.

## What This Is

A Hexagonal (Ports & Adapters) ERP built on Next.js 15 + React 19 (App Router) + MongoDB (Prisma 6 adapter).

## Inherited Foundation

| Aspect | Source |
|--------|--------|
| Architecture rules | `docs/prompts/MASTER_PROMPT.{en,th}.md` v4.21.0 |
| Module catalog (63 modules) | `docs/data/modules.yaml` |
| Spec library (66 specs) | `docs/prompts/subprompt/**` |
| Prisma schema (37 models) | `prisma/schema.prisma` |
| ADR (dual-track) | `docs/reports/decisions/ARCHITECTURE_DECISION_2026-05.md` |
| Race-prevention | `scripts/claim.ts` + `docs/schemas/claims.schema.json` |
| Agent manifests | `.claude/agents/**` + `.codex/agents/**` |

## What's Empty (Clean Slate)

- `src/` — empty (no app code)
- `service/` — empty (no legacy service layer)
- `tests/` — empty (no test suites)
- `docs/reports/CLAIMS.json` — `{"revision": 0, "claims": []}`
- `docs/reports/EXECUTION_PLAN.md` — header only
- `docs/reports/WORKLOG.md` — single bootstrap entry
- `docs/reports/evidence/` — empty (no audit trail yet)

## Legacy Reference

The prior 49K LOC + 27 WU + 1434 audit evidence files are preserved at:
- **Path**: `/Users/khomkrit/Documents/NodeJS/KSIAMERP_GPT/`
- **Tag**: `v0-legacy-final-20260523`
- **GitHub**: `chestergrill/ksiamerp-gpt` (preserved)

## Getting Started

```bash
# 1. Install dependencies (when package.json is finalized)
npm install

# 2. Set up environment
cp .env.example .env  # to be created

# 3. Connect to fresh database
# Database: ksiamerp_v2 (MongoDB, separate from legacy ksiam_db_mongo1)

# 4. Generate Prisma client
npx prisma generate

# 5. Seed (when seed.ts is adapted)
npx prisma db seed
```

## Next Steps

1. Set up new GitHub remote → `git remote add origin <url>`
2. Push initial commit
3. Adapt `package.json` for v2 (versions + deps audit)
4. Create `.env.example`
5. Plan first WU sequence in `docs/reports/EXECUTION_PLAN.md`
6. Acquire first WU via `npx tsx scripts/claim.ts acquire WU-XXX --owner=<name>`
