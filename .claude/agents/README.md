# Claude Code Sub-Agents — KX ERP

Project-level sub-agents (loaded อัตโนมัติ) เรียกด้วย `@<agent-name> <คำสั่ง>` หรือให้ Claude เลือกตาม `description`

Legend: 🟢 DONE · 🔵 IN DEV · 🟡 SPEC · 🌗 UI SPEC · 🌛 CTRL SPEC · ⚪️ TBD (อ้าง [MODULE_ROADMAP](../../docs/prompts/MODULE_ROADMAP.th.md))

## Builder (7)
| Agent | บทบาท | Risk |
|---|---|---|
| [erp-module-architect](erp-module-architect.md) | Scaffold โมดูล Hexagonal (รู้ dual `service/*` vs `src/domain/services/*`) | 🟡 |
| [erp-api-builder](erp-api-builder.md) | Next.js API routes adapter (รู้ service ที่พร้อม) | 🟡 |
| [erp-ui-builder](erp-ui-builder.md) | UI workspace (Server-first + Tailwind v4) | 🟢 |
| [erp-test-engineer](erp-test-engineer.md) | Vitest unit + integration (รู้ baseline fail 5 เคส) | 🟢 |
| [erp-e2e-runner](erp-e2e-runner.md) | Playwright e2e orchestration (tests/e2e/** only — boundary with erp-test-engineer); ECC-adapted per WU-404 | 🟢 |
| [erp-build-resolver](erp-build-resolver.md) | Typecheck/lint/build failure diagnosis (propose-only; scope: service/, src/domain/, src/app/, prisma/); ECC-adapted per WU-403 | 🟡 |
| [erp-security-reviewer](erp-security-reviewer.md) | auth/IAM/RBAC review (รู้ Stage 0 blockers) | 🟠 |

## Meta (1)
| Agent | บทบาท | Risk |
|---|---|---|
| [erp-doc-sync](erp-doc-sync.md) | WORKLOG/REPORT/status/MASTER/MODULE_ROADMAP/CLAIMS sync | 🟢 |

## Orchestrator (1)
| Agent | บทบาท | Risk |
|---|---|---|
| [team-lead](team-lead.md) | AI Engineer Conductor — claim → dispatch ≤4 parallel specialists → verify (Law 4) → 4-section brief | 🟡 |

## Specialist (4)
| Agent | บทบาท | Risk |
|---|---|---|
| [forecast-analyst](forecast-analyst.md) | Demand/Inv/Cash forecast (Prophet/N-BEATS/TFT + OSMA) | 🟡 |
| [compliance-officer](compliance-officer.md) | PDPA/e-Tax/ISO27001/NIST/OWASP gap+evidence | 🟠 |
| [erp-business-analyst](erp-business-analyst.md) | ERP adoption study — benchmarks/fit-gap/ROI-TCO/change mgmt/vendor eval | 🟡 |
| [tax-th-specialist](tax-th-specialist.md) | Thai tax — Revenue Code/VAT/WHT/CIT/PIT/e-Tax/e-WHT/BOI/TP | 🟠 |

## Domain Assistant (9)
| Agent | ผู้ใช้ | โมดูล (สถานะ) | Mode |
|---|---|---|---|
| [sale-assistant](sale-assistant.md) | Sales rep/manager | sal 🌗, crm ⚪️ — SOP/draft only | Advisory+R |
| [admin-assistant](admin-assistant.md) | System/HR/Office admin | admin 🟢, uac 🌗, hr ⚪️ — usable via `/api/admin/*` | Decision support 🟠 |
| [ceo-assistant](ceo-assistant.md) | CEO/COO/Board | platform status ✅ + aggregates 🌗/⚪️ | Decision support |
| [cfo-assistant](cfo-assistant.md) | CFO/Controller | ar ⚪️, ap ⚪️ — framework/calc only | Decision support 🟠 |
| [marketing-assistant](marketing-assistant.md) | Marketing | mkt ⚪️ (P3), crm ⚪️, sal 🌗 — draft/strategy | Advisory |
| [procurement-assistant](procurement-assistant.md) | Buyer/Proc manager | prc 🌗, inv 🌗, ap ⚪️ — RFQ/PO framework + TCO | Advisory |
| [warehouse-inventory-assistant](warehouse-inventory-assistant.md) | Inv controller / WMS supervisor+operator | wms 🌗, inv 🌗 — SOP+count+bin strategy | Advisory |
| [service-desk-assistant](service-desk-assistant.md) | Service desk / Dispatcher / Field engineer | svc 🌗, crm ⚪️ — ticket+SLA+dispatch | Advisory |
| [mfg-planner-assistant](mfg-planner-assistant.md) | MFG planner | mfg 🌗, inv 🌗, prc 🌗, sal 🌗 — BOM/MRP/MPS framework | Advisory |

> Assistant ตอบตรงๆ เมื่อ user ขอข้อมูลที่ต้องใช้โมดูล TBD/SPEC — ห้าม hallucinate ตัวเลข (CLAUDE.md Prohibition #3)

## หลักการร่วม
- bind [CLAUDE.md](../../CLAUDE.md) (Karpathy Laws × SRF v8.7) — ห้ามเลี่ยง
- ผูก [MASTER_PROMPT v4.20.0 Lean](../../docs/prompts/MASTER_PROMPT.th.md) · [MODULE_ROADMAP](../../docs/prompts/MODULE_ROADMAP.th.md)
- 🔒 **Claim**: ก่อน WU ใด `npx tsx scripts/claim.ts check WU-XXX` → `acquire --owner=<agent>` → commit ([CLAIMS.json](../../docs/reports/CLAIMS.json))
- Assistant ทั้งหมด: **Advisory + Read-only by default** — mutation ต้อง Human Gate
- ตอบเป็น **ภาษาไทย**

## การเพิ่ม agent ใหม่
1. สร้างไฟล์ `<name>.md` ใน folder นี้ ใช้ YAML frontmatter (`name`, `description`, `tools`, `model`)
2. สร้าง pointer ที่ `.codex/agents/<name>.md`
3. อัปเดต table ในไฟล์นี้
4. ทดสอบ `@<name>` ก่อน commit
