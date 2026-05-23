# Plan Index — KX ERP v2 (L0–L9)

> **Version**: v2.0.0 (fresh repo bootstrap 2026-05-23)
> **Legacy**: v1.4.3 at `KSIAMERP_GPT/docs/reports/PLAN_INDEX.md`

## Canonical Locations

| Level | Topic | File |
|-------|-------|------|
| L0 | Architecture rules | `docs/prompts/MASTER_PROMPT.{en,th}.md` v4.21.0 |
| L1 | Module catalog (machine) | `docs/data/modules.yaml` |
| L2 | Module catalog (view) | `docs/prompts/MODULE_ROADMAP.{en,th}.md` |
| L3 | Module specs | `docs/prompts/subprompt/{controller,function,security,ui}/**` |
| L4 | ADR | `docs/reports/decisions/ARCHITECTURE_DECISION_2026-05.md` |
| L5 | Execution plan (WU) | `docs/reports/EXECUTION_PLAN.md` |
| L5'' | Active claims | `docs/reports/CLAIMS.{json,md}` + `docs/schemas/claims.schema.json` |
| L6 | Race-prevention tooling | `scripts/claim.ts`, `scripts/ci/validate-claims.ts` |
| L7 | Doc generators | `scripts/generate-docs.ts`, `scripts/generate-subprompts.ts` |
| L8 | Worklog (LIFO) | `docs/reports/WORKLOG.md` |
| L9 | Status report | `docs/reports/REPORT.{md,_th.md}` |

## Agent Catalog

| Group | Path | Count |
|-------|------|-------|
| Builder + Meta + Specialist + Domain | `.claude/agents/**` | (TBD — inherited from legacy) |
| Codex variants | `.codex/agents/**` | (TBD — inherited from legacy) |

## Legacy Cross-Reference

| Aspect | Legacy Location |
|--------|-----------------|
| Prior PLAN_INDEX | `KSIAMERP_GPT/docs/reports/PLAN_INDEX.md` v1.4.3 |
| Prior WU history | `KSIAMERP_GPT/docs/reports/EXECUTION_PLAN.md` (37 WU) |
| Prior CLAIMS | `KSIAMERP_GPT/docs/reports/CLAIMS.json` (revision 32) |
| Audit evidence | `KSIAMERP_GPT/docs/reports/evidence/**` (1434 files) |
| Git tag | `KSIAMERP_GPT @ v0-legacy-final-20260523` |
