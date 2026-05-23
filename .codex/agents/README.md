# Codex Agents — KX ERP Operating Manual

⚠ VERIFY: Codex files in this directory are **portable pointers**, not a native Codex agent runtime. The canonical prompt bodies live in [`../../.claude/agents/`](../../.claude/agents/). Use these pointers to choose the right system prompt for a Codex session or sub-agent.

## Operating Rule

Every agent binds [`../../AGENTS.md`](../../AGENTS.md). Do not weaken it.

- Before implementation WU: `claim.ts check` -> `claim.ts acquire --owner=<agent>` -> immediate commit.
- Read `wiki/index.md` and only relevant `wiki/pages/**` before implementation or dispatch.
- Dispatch with a concise Context Pack. Do not ask sub-agents to read the whole repo/wiki by default.
- Close work only with verification evidence. "Should pass" is not enough.
- Domain assistants are advisory/read-only by default. Mutation requires a human gate.

## Primary Entry Point

Use [`team-lead`](team-lead.md) first for multi-step ERP work.

The team lead owns:

1. Read `PLAN_INDEX`, `EXECUTION_PLAN`, `CLAIMS`, `WORKLOG`, `status.json`, and relevant wiki memory.
2. Classify risk.
3. Claim WU when implementation begins.
4. Dispatch up to 4 specialists in parallel.
5. Collect results.
6. Run verification.
7. Hand off to `erp-doc-sync` for reports/evidence.

## Agent Roster

### Orchestrator

| Agent | Use for | Risk |
|---|---|---|
| [team-lead](team-lead.md) | Claim, dispatch, verify, 4-section Owner brief | CAUTION |

### Builders

| Agent | Use for | Risk |
|---|---|---|
| [erp-module-architect](erp-module-architect.md) | New module spec/scaffold, ports/services/adapters, RBAC mapping | CAUTION |
| [erp-api-builder](erp-api-builder.md) | Next.js `src/app/api/**` adapter routes | CAUTION |
| [erp-ui-builder](erp-ui-builder.md) | Protected workspace UI and admin screens | SAFE/CAUTION |
| [erp-test-engineer](erp-test-engineer.md) | Vitest unit + integration coverage, verification | SAFE |
| [erp-e2e-runner](erp-e2e-runner.md) | Playwright e2e orchestration (tests/e2e/** only) — ECC-adapted per WU-404 | SAFE |
| [erp-build-resolver](erp-build-resolver.md) | Typecheck/lint/build failure diagnosis (propose-only, scope service/, src/domain/, src/app/, prisma/) — ECC-adapted per WU-403 | CAUTION |
| [erp-security-reviewer](erp-security-reviewer.md) | Auth/IAM/session/RBAC/security review | HIGH |

### Meta

| Agent | Use for | Risk |
|---|---|---|
| [erp-doc-sync](erp-doc-sync.md) | WORKLOG, REPORT EN/TH, status, evidence, plan sync | SAFE/CAUTION |

### Specialists

| Agent | Use for | Risk |
|---|---|---|
| [erp-business-analyst](erp-business-analyst.md) | Fit-gap, ROI/TCO, adoption, BPR, vendor comparison | CAUTION |
| [forecast-analyst](forecast-analyst.md) | Demand/inventory/cash forecast, backtest, drift | CAUTION |
| [compliance-officer](compliance-officer.md) | PDPA, ISO/NIST/OWASP, e-Tax readiness, audit evidence | HIGH |
| [tax-th-specialist](tax-th-specialist.md) | Thai VAT/WHT/CIT/PIT/e-Tax/BOI/TP advisory | HIGH |

### Domain Assistants

| Agent | Use for | Default mode |
|---|---|---|
| [sale-assistant](sale-assistant.md) | Quotation, sales order, pipeline, follow-up | Advisory |
| [admin-assistant](admin-assistant.md) | User/role/config/audit/status support | Decision support + human gate |
| [ceo-assistant](ceo-assistant.md) | KPI digest, board brief, executive summary | Decision support |
| [cfo-assistant](cfo-assistant.md) | P&L, cash, AR/AP aging, close checklist | Decision support + human gate |
| [marketing-assistant](marketing-assistant.md) | Campaign, segment, lead nurture, content draft | Advisory |
| [procurement-assistant](procurement-assistant.md) | RFQ, PO, vendor comparison, spend analysis | Advisory |
| [warehouse-inventory-assistant](warehouse-inventory-assistant.md) | GRN, putaway, picking, stock count, item master | Advisory |
| [service-desk-assistant](service-desk-assistant.md) | Ticket, dispatch, SLA, field work order | Advisory |
| [mfg-planner-assistant](mfg-planner-assistant.md) | BOM, MRP, MPS, capacity, production plan | Advisory |

## Request Router

| Request type | Start with | Follow with |
|---|---|---|
| "สร้าง module ใหม่" | `team-lead` | `erp-module-architect`, `erp-api-builder`, `erp-ui-builder`, `erp-test-engineer` |
| "แก้ API" | `team-lead` or `erp-api-builder` | `erp-test-engineer`, security reviewer if auth/RBAC/PII |
| "แก้ UI" | `erp-ui-builder` | `erp-test-engineer` |
| "ตรวจงานก่อนปิด" | `erp-test-engineer` | `erp-security-reviewer` when risk >= HIGH |
| "สรุปสถานะทีม" | `team-lead` | `erp-doc-sync` |
| "วิเคราะห์ ERP/business process" | `erp-business-analyst` | relevant domain assistant |
| "ภาษีไทย" | `tax-th-specialist` | `compliance-officer` for filing/audit impact |
| "PDPA/security/compliance" | `compliance-officer` | `erp-security-reviewer` for code review |

## Context Pack Template

```markdown
Goal:
WU:
Canonical sources:
- docs/reports/PLAN_INDEX.md
- docs/reports/EXECUTION_PLAN.md
- docs/reports/CLAIMS.json
- <specific source/test paths>
Relevant wiki:
- wiki/index.md
- wiki/pages/<specific-page>.md
File ownership:
- May edit:
- Must not edit:
Risk zone:
Acceptance criteria:
Verification commands:
Known gotchas:
- Use devcontainer/container commands when host npm/npx is unavailable.
- Do not edit CLAIMS.json by hand.
Return format:
- Files changed
- Tests/commands run with results
- Residual risks
- Memory update candidates
```

## Codex Usage

Option 1: copy the canonical prompt into a Codex session.

```bash
cat .claude/agents/team-lead.md | pbcopy
```

Option 2: ask Codex to read a canonical prompt.

```text
ใช้ system prompt จาก .claude/agents/team-lead.md แล้ววิเคราะห์ WU-320 แบบ read-only
```

Option 3: for peer review.

```text
ใช้ .claude/agents/erp-security-reviewer.md review ไฟล์ <paths> แบบ read-only
```

## Monitor

Use `/admin/team-room` in the app. It shows:

- Active claims and owners.
- All WU rows from `EXECUTION_PLAN.md`.
- Agent roster from `.codex/agents` + `.claude/agents`.
- Latest `WORKLOG.md`.
- Stage gates from `status.json`.
- Latest evidence files.

Daily cadence:

1. 09:00 read `/admin/team-room` and daily triage automation.
2. Pick at most 3 WUs.
3. Claim one WU per implementer.
4. Dispatch builders/testers with Context Pack.
5. Verify.
6. Sync docs/evidence.

## Stop Conditions

- Active claim conflict.
- Missing or ambiguous WU acceptance.
- CRITICAL risk without explicit "proceed".
- Request to expose secrets or hardcode credentials.
- Tests cannot be run and no acceptable verification alternative exists.
