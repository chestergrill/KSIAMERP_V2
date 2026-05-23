# MODULE_ROADMAP — KX ERP

VERSION: v1.1.0
DATE: 2026-05-15
SCOPE: Canonical catalog of all ERP modules (P1–P3), user roles, and Competitive Positioning vs popular ERPs — migrated from Appendix A/B of MASTER PROMPT v4.19.0 (refactor v4.20.0)
COUNTERPART: [MODULE_ROADMAP.th.md](./MODULE_ROADMAP.th.md)
PARENT: [MASTER_PROMPT.en.md](./MASTER_PROMPT.en.md)

> **Role of this file:** **Derived view** (human-readable) from [`docs/data/modules.yaml`](../data/modules.yaml) (canonical SSoT, 63 modules). Used alongside MASTER PROMPT (rules + architecture) and `status.json` (runtime state).
>
> **Update policy:**
> - ⚠️ Before editing — read [`docs/reports/PLAN_INDEX.md`](../reports/PLAN_INDEX.md) first
> - **Module data (priority/stage/domain/owners/deps/readiness)** → edit `docs/data/modules.yaml` (L2 canonical) then run `npx tsx scripts/generate-docs.ts` to regenerate
> - **Competitive Positioning §9 + role catalog §8 + slug routing §3** → edit this file directly (L0/L2'-supplement)
> - **EN/TH sync** immediately on any edit

---

## 1. Milestone Mapping (aligned with MASTER PROMPT §8)

| M | Scope | Key modules | Reference |
|---|---|---|---|
| **M1** | Foundation & Verify | `WORKSPACE_UI`, `CONFIG_UI` (shell + menu) | [MASTER §1](./MASTER_PROMPT.en.md#sec-1) |
| **M2** | Seed Rulebook | DB-adapter seed/reset (non-UI) | [MASTER §3](./MASTER_PROMPT.en.md#sec-3) |
| **M3** | Status API/Page | `ADMIN_STATUS` | [MASTER §4](./MASTER_PROMPT.en.md#sec-4) |
| **M4** | Auth + Device Approval | `AUTH_GATEWAY`, `AUTH_PASSKEYS` | [MASTER §2.2](./MASTER_PROMPT.en.md#sec-2), [§11.3](./MASTER_PROMPT.en.md#sec-11-3) |
| **M5** | RBAC Core + Simulator | `ROLE_MANAGER`, `RBAC_SIMULATOR` | [MASTER §2.3](./MASTER_PROMPT.en.md#sec-2) |
| **M6** | Observability/Audit | `AUDIT_EXPLORER` + logger/OTEL wiring | [MASTER §5](./MASTER_PROMPT.en.md#sec-5) |
| **M7** | Performance (CI) | LHCI + bundle budget gate (non-UI) | [MASTER §6](./MASTER_PROMPT.en.md#sec-6) |
| **M8** | Transport Bootstraps | Express/Koa/node:http shells + smoke test | [MASTER §1](./MASTER_PROMPT.en.md#sec-1) |

> _Note:_ `AUTH_REGISTER` sits in **P2** — primary account provisioning happens via SYS_ADMIN (self-registration is optional).

---

## 2. Definition of Done (summary)

- Every page/module must pass `npm run typecheck` + `npm run lint`.
- RBAC follows **deny-by-default**; read-only views must prevent edits.
- Server Actions delegate to domain services only (UI may not call ORM directly).
- Every mutation path calls `auditWrite()` with context logger (`requestId`, `userId`, `ip`) and OTEL traceId if present.
- `/admin/status` validates payload against [`docs/schemas/status.schema.json`](../schemas/status.schema.json).
- Performance: LHCI ≥ 0.90 (mobile preset) + bundle budget passes in CI.

---

## 3. Route Generation Logic

- **SEC group**: `/admin/<slug(routeKey)>`
- **Other domain groups**: `/<group-slug>/<slug(routeKey)>` (current convention — `/app/` prefix retired)
- **`slug(x)`**: lowercase + replace `_` with `-`
- **`/auth/*`**: auth entry/exit
- **`/workspace`**: post-login landing (outside group slug)

### Slug Catalog

| Group | slug | Description | Example Path |
|---|---|---|---|
| Sales | sal | Sales/Customer Relations | `/sal/so` |
| Accounts Receivable | ar | Receivables/Payments | `/ar` |
| Accounts Payable | ap | Payables/Disbursements | `/ap` |
| Procurement | prc | Purchasing/Vendors | `/prc/po` |
| Warehouse | wms | Warehouse/Logistics | `/wms` |
| Inventory | inv | Stock Control/Item Master | `/inv`, `/inv/GoodsIssue` |
| Manufacturing | mfg | Production/Planning | `/mfg/mrp` |
| Quality | qlt | Quality/Inspection | _Awaiting actual module_ |
| Service | svc | Service/Field Operations | `/svc/service` |
| Marketing | mkt | Marketing/Campaigns/Loyalty | _Awaiting actual module_ |
| Human Resources | hr | HR/Payroll | _Awaiting actual module_ |
| Analytics | ana | Reports/Dashboards/Data | `/workspace` (redirect from `/dashboard`) |
| CRM | crm | Contact Directory (canonical) | `/crm` |

> **Current slug status**: see [`docs/reports/status.json`](../reports/status.json) (regenerated via `npm run status:refresh`). Not hard-coded here.

---

## 4. Status Legend

- 🟢 **DONE** — code shipped, tests pass
- 🔵 **IN DEV** — under development/test
- 🟡 **SPEC** — spec ready, dev not started
- 🌗 **UI SPEC** — UI spec only (controller pending)
- 🌛 **CTRL SPEC** — controller spec only (UI pending)
- 🔴 **BLOCKED** — blocked by constraint/dependency
- ⚪️ **TBD** — no spec yet

---

## 5. Priority 1 (Go-Live Critical)

> **P1 traits:** required for go-live, stable/secure, no outstanding dependencies, standard audit/logging support.

### Authentication

- 🟡 SPEC `AUTH_GATEWAY` — `/authn/*` — [Spec](./subprompt/controller/AUTH_GATEWAY.en.md)
- 🟡 SPEC `AUTH_LOGIN_UI` — `/auth/login` — [Spec](./subprompt/ui/login/PROMPT_UI_LOGIN.en.md)
- ⚪️ TBD `AUTH_PASSKEYS` — `/auth/passkeys`

### Security & Admin

- ⚪️ TBD `ADMIN_STATUS` — `/admin/status`
- ⚪️ TBD `USER_LIST` — `/admin/user-list`
- ⚪️ TBD `ROLE_MANAGER` — `/admin/role-manager`
- ⚪️ TBD `RBAC_SIMULATOR` — `/admin/rbac-simulator`
- ⚪️ TBD `SSO_CONFIG` — `/admin/sso-config`
- ⚪️ TBD `AUDIT_EXPLORER` — `/admin/audit-explorer`
- ⚪️ TBD `DEVICE_MGMT` — `/admin/device-mgmt`

### Shell UI

- 🌗 SPEC `WORKSPACE_UI` — `/workspace` — [Spec](./subprompt/controller/WORKSPACE_UI.en.md)

### Core ERP Settings

- ⚪️ TBD `CONFIG_UI` — `/admin/config`
- ⚪️ TBD `UOM_MASTER` — `/admin/uom-master`
- ⚪️ TBD `RUNNING_NUMBER_MGMT` — `/admin/running-number`
- ⚪️ TBD `PRINTING_FORM_MGMT` — `/admin/printing-forms`
- ⚪️ TBD `PRODUCT_CATEGORY` — `/inv/product-category`
- ⚪️ TBD `ATTRIBUTE_SET` — `/inv/attribute-set`

### Sales / CRM (Core)

- ⚪️ TBD `SO_LIST` — `/sal/so-list`
- ⚪️ TBD `CUSTOMER_360` — `/sal/customer-360`
- ⚪️ TBD `CONTACT_DIRECTORY` — `/crm/contact-directory` (canonical contacts)

### Warehouse (WMS)

- ⚪️ TBD `INBOUND_QUEUE` — `/wms/inbound-queue`
- ⚪️ TBD `GRN_ENTRY` — `/wms/grn-entry`
- ⚪️ TBD `PUTAWAY_BOARD` — `/wms/putaway-board`
- ⚪️ TBD `OUTBOUND_PICKING` — `/wms/outbound-picking`
- ⚪️ TBD `PACKING_STATION` — `/wms/packing-station`
- ⚪️ TBD `SHIPPING_CONSOLE` — `/wms/shipping-console`

### Inventory Control & Master Data

- ⚪️ TBD `COUNT_SCHEDULE` — `/inv/count-schedule`
- ⚪️ TBD `VARIANCE_POSTING` — `/inv/variance-posting`
- ⚪️ TBD `ITEM_MASTER` — `/inv/item-master`
- ⚪️ TBD `BARCODE_LABELS` — `/inv/barcode-labels`

### Finance (AR/AP)

- ⚪️ TBD `AR_INVOICE_LIST` — `/ar/ar-invoice-list`
- ⚪️ TBD `AR_RECEIPT_LIST` — `/ar/ar-receipt-list`
- ⚪️ TBD `AP_BILL_LIST` — `/ap/ap-bill-list`
- ⚪️ TBD `AP_PAYRUN` — `/ap/ap-payrun`

---

## 6. Priority 2 (Supporting Enhancements)

> **P2 traits:** extend P1; may have secondary dependencies; not go-live blockers but improve performance/compliance.

### Authentication (Optional)

- ⚪️ TBD `AUTH_REGISTER` — `/auth/register`

### Core ERP Settings

- ⚪️ TBD `UOM_CONVERSION` — `/inv/uom-conversion`

### Accounting (GL & Tax)

- ⚪️ TBD `GL_CHART_OF_ACCOUNTS` — `/admin/gl/chart-of-accounts`
- ⚪️ TBD `GL_JOURNAL_ENTRY` — `/gl/journal-entry`
- ⚪️ TBD `GL_LEDGER` — `/gl/ledger`
- ⚪️ TBD `GL_TRIAL_BALANCE` — `/gl/trial-balance`
- ⚪️ TBD `GL_POSTING_PERIODS` — `/admin/gl/posting-periods`
- ⚪️ TBD `GL_PERIOD_CLOSING` — `/gl/period-closing`
- ⚪️ TBD `TAX_VAT_PP30` — `/tax/vat-pp30`
- ⚪️ TBD `TAX_WHT_PND3_53` — `/tax/wht-pnd3-53`
- ⚪️ TBD `TAX_ETAX_CONFIG` — `/admin/tax/etax-config`

### Master Data — Sales / Procurement / MFG

- ⚪️ TBD `PRICE_LIST` — `/sal/price-list`
- ⚪️ TBD `VENDOR_ITEM_CATALOG` — `/prc/vendor-item-catalog`
- ⚪️ TBD `BOM_MASTER` — `/mfg/bom-master`

### CRM Aliases (via Contact Directory)

- ⚪️ TBD `CUSTOMER_ACCOUNT` — `/crm/contact-directory?type=customer`
- ⚪️ TBD `VENDOR_ACCOUNT` — `/crm/contact-directory?type=vendor`

---

## 7. Priority 3 (Advanced Roadmap)

> **P3 traits:** advanced modules (planning/quality/service/marketing/HR/analytics); not required for go-live, typically need extra data/integrations.

### Manufacturing (MFG)

- ⚪️ TBD `MRP_PLANNER` — `/mfg/mrp-planner`
- ⚪️ TBD `MPS_BOARD` — `/mfg/mps-board`
- ⚪️ TBD `CAPACITY_VIEW` — `/mfg/capacity-view`

### Quality (QLT)

- ⚪️ TBD `INSPECTION_PLAN` — `/qlt/inspection-plan`
- ⚪️ TBD `INSPECTION_ENTRY` — `/qlt/inspection-entry`
- ⚪️ TBD `NC_LIST` — `/qlt/nc-list`
- ⚪️ TBD `CAPA_PLAN` — `/qlt/capa-plan`

### Service / PSA (SVC)

- ⚪️ TBD `TICKET_LIST` — `/svc/ticket-list`
- ⚪️ TBD `CASE_DETAIL` — `/svc/case-detail`
- ⚪️ TBD `SCHEDULE_BOARD` — `/svc/schedule-board`
- ⚪️ TBD `SLA_MONITOR` — `/svc/sla-monitor`
- ⚪️ TBD `MY_WORK_ORDERS` — `/svc/my-work-orders`
- ⚪️ TBD `PARTS_ISSUE_RETURN` — `/svc/parts-issue-return`
- ⚪️ TBD `FIELD_TIME_ENTRY` — `/svc/field-time-entry`

### Marketing & Loyalty (MKT)

- ⚪️ TBD `CAMPAIGN_DESIGNER` — `/mkt/campaign-designer`
- ⚪️ TBD `SEGMENTATION` — `/mkt/segmentation`
- ⚪️ TBD `LOYALTY_RULES` — `/mkt/loyalty-rules`
- ⚪️ TBD `REDEMPTION` — `/mkt/redeem`

### Human Resources (HR)

- ⚪️ TBD `EMPLOYEE_MASTER` — `/hr/employee-master`
- ⚪️ TBD `TIME_LEAVE` — `/hr/time-leave`
- ⚪️ TBD `PAYROLL_RUN` — `/hr/payroll-run`
- ⚪️ TBD `PAYSLIPS` — `/hr/payslips`

### Analytics & Data (ANA)

- ⚪️ TBD `DASHBOARD_BUILDER` — `/ana/dashboard-builder`
- ⚪️ TBD `DATA_CATALOG` — `/ana/data-catalog`
- ⚪️ TBD `DQ_MONITOR` — `/ana/dq-monitor`

---

## 8. Roles Catalog

> **Account provisioning policy:** Only **SYS_ADMIN** can create accounts, assign default roles, enable/disable access, or reset passwords/passkeys.

### Security (SEC)

- ⚪️ TBD `SYS_ADMIN` — System settings (SSO, Config UI, RBAC, running numbers, print templates, health/status, device approvals)
- ⚪️ TBD `AUDITOR` — Read-only access to audit data and compliance evidence

### Sales & CRM (SAL/CRM)

- ⚪️ TBD `SALES_REP` — Field customer management, sales orders, Customer 360
- ⚪️ TBD `SALES_COORDINATOR` — Pricing, credit, Contact Directory entries
- ⚪️ TBD `CS_AGENT` — Customer service and loyalty cases

### Service (SVC)

- ⚪️ TBD `SERVICE_DESK` — Service case intake and tracking
- ⚪️ TBD `DISPATCHER` — Field scheduling and assignment
- ⚪️ TBD `FIELD_ENGINEER` — Field execution, time tracking, closeout

### Procurement (PRC)

- ⚪️ TBD `BUYER` — RFQ/PO lifecycle, vendor selection, catalog updates
- ⚪️ TBD `PROC_MANAGER` — Approves procurement policy and tracks vendor performance

### Inventory & Warehouse (INV/WMS)

- ⚪️ TBD `INVENTORY_CONTROLLER` — Counts, adjustments, master data (UOM/Category/Attribute)
- ⚪️ TBD `WMS_SUPERVISOR` — Plans inbound/putaway/pick/ship
- ⚪️ TBD `WMS_OPERATOR` — Receives, picks, packs, ships

### Finance (AR/AP/GL)

- ⚪️ TBD `AR_CLERK` — Receivables, receipts, aging
- ⚪️ TBD `AP_CLERK` — Payables, payments, pay run
- ⚪️ TBD `ACCOUNTANT` — Journal entries, ledger, trial balance
- ⚪️ TBD `FINANCE_MANAGER` — Period close, approvals, financial reporting
- ⚪️ TBD `TAX_ACCOUNTANT` — VAT (PP30), WHT (PND3/53), e-Tax

### Manufacturing (MFG)

- ⚪️ TBD `MFG_PLANNER` — BOM, MPS/MRP, capacity planning

### Quality (QLT)

- ⚪️ TBD `QUALITY_ENGINEER` — Inspection plans and criteria
- ⚪️ TBD `QUALITY_INSPECTOR` — Inspection records and defect reports
- ⚪️ TBD `QUALITY_MANAGER` — CAPA oversight and quality metrics

### Marketing (MKT)

- ⚪️ TBD `MARKETING_MANAGER` — Campaign and loyalty rule management
- ⚪️ TBD `MARKETING_ANALYST` — Segmentation and performance analysis

### Human Resources (HR)

- ⚪️ TBD `HR_ADMIN` — Employee data and org structure
- ⚪️ TBD `HR_OFFICER` — Leave requests and approvals
- ⚪️ TBD `PAYROLL_ADMIN` — Payroll runs and payslip publication
- ⚪️ TBD `EMPLOYEE` (readOnly) — View own employment data and payslips

### Analytics (ANA)

- ⚪️ TBD `DATA_STEWARD` — Data catalog stewardship and quality monitoring
- ⚪️ TBD `ANALYST` — Dashboard and analytics report authoring

---

---

## 9. Competitive Positioning (vs popular ERPs in 2026)

Based on 2026-05-15 market research — KX ERP strengths/weaknesses vs market.

### 9.1 Reference ERPs

| ERP | Segment | Price/user/mo (2026) | Key strength |
|---|---|---|---|
| **SAP S/4HANA** | Enterprise | $200–400 | Market leader, HANA in-memory, mature compliance, 440k+ global customers |
| **Oracle NetSuite** | Mid–Large Cloud | $99–250 | Cloud-first, best-in-class financial close, native multi-subsidiary |
| **MS Dynamics 365** | Mid–Enterprise | BC $70 / F&O $180 | Office/Power BI/Azure integration, Copilot, AppSource |
| **Odoo** | SMB–Mid | $7.25–25 | Open-source + Enterprise, 200+ modules, POS/e-commerce bundled |
| **Acumatica** | Mid Cloud | Consumption-based | Modern UI, **no user count**, xRP framework |
| **ERPNext** (Frappe) | SMB OSS | Free–$50 | 100% open-source GPL, real-time, GST built-in |

### 9.2 KX ERP Strengths (vs competition)

- ⭐ **Passkey-first WebAuthn L3** — no major ERP dares drop passwords — KX is first-mover
- ⭐ **17 AI agents + OSMA preflight gate** — ahead of Odoo/ERPNext, catching up with Dynamics Copilot
- ⭐ **Thai compliance built-in** (VAT/WHT/e-Tax/PDPA) — Odoo/SAP/NS need partner add-ons
- ⭐ **Most modern stack** — Next.js 15 + React 19 + Prisma 6 + MongoDB
- ⭐ **Hexagonal architecture** — composable + testable + transport-agnostic
- ⭐ **Performance gates baked-in** — LHCI 0.90+ + bundle budget enforced in CI

### 9.3 KX ERP Gaps (to close)

| Gap | Severity | Competitors strong here | Closure plan |
|---|---|---|---|
| No GL/Accounting | 🔴 blocks all AR/AP work | All competitors | [`GL_ACCOUNTING_SPEC.th.md`](./subprompt/function/GL_ACCOUNTING_SPEC.th.md) v1.0.0 |
| No Multi-company/currency | 🟠 group customers can't use | NetSuite, SAP | [`MULTI_COMPANY_DESIGN.th.md`](./subprompt/function/MULTI_COMPANY_DESIGN.th.md) v1.0.0 |
| No Workflow engine | 🟠 no approval routing | Odoo, SAP, NetSuite | [`WORKFLOW_ENGINE.th.md`](./subprompt/function/WORKFLOW_ENGINE.th.md) v1.0.0 |
| No BI/Reporting | 🟡 dashboard/analytics | Power BI, SuiteAnalytics | Phase 3 — embed Metabase/Superset |
| No Document mgmt | 🟡 attach invoice/PO | Acumatica DMS, SAP | Phase 3 |
| No mobile-first UX | 🟡 field operation | Acumatica, Odoo mobile | Phase 3 — PWA |
| ESG reporting | 🟢 new in market | NetSuite roadmap | Phase 4 (TH first-mover) |
| **No Fixed Asset Register + Depreciation** | 🔴 P1 accountants reject incomplete ERP | SAP, NetSuite, Dynamics | [WU-211](../reports/EXECUTION_PLAN.md) Phase 2 Batch D |
| **No HR/Payroll Worker domain** | 🔴 P1 high demand in Thai market | Workday, Bplus, Tigersoft TH | [WU-309](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **No Form Studio / low-code customization** | 🟠 P2 partner channel needs this | Odoo Studio, Acumatica xRP | [WU-306](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **No Agent routing / intent classification** | 🟠 P2 UX confusion across 17 agents | Copilot Studio, SAP Joule Hub | [WU-307](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **No FSM/EAM (Field Service + Asset Mgmt)** | 🟠 P2 SVC slug is empty | IFS Cloud, Salesforce FSL | [WU-308](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **No POS module** | 🟡 P2 retail TH gap | Odoo POS, NetSuite SuiteCommerce | [WU-310](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **No Bank reconciliation + PromptPay** | 🟠 P2 Embedded fintech trend | Plaid+NS, Ramp | [WU-311](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **No CDC / Event streaming** | 🟡 P2 Real-time ERP | SAP Event Mesh | [WU-312](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **No Sovereign AI / Local LLM adapter** | 🟠 P2 Government/bank segment | SAP+Mistral, Oracle+Cohere | [WU-313](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **No SSPM / Security Posture dashboard** | 🟡 P2 SOC team requirement | Adaptive Shield, AppOmni | [WU-316](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **No e-Tax/e-Withholding submission runtime** | 🔴 P1 Thai market must-have | Express ERP, FlowAccount | [WU-212](../reports/EXECUTION_PLAN.md) Phase 2 Batch E |

### 9.4 2026 Mega-Trends to Track

- **AI-driven hyper-automation** — Gartner: 80% of ERPs with GenAI by 2028 → KX has edge (agents + OSMA)
- **Composable ERP** — modular + API-first → KX hexagonal architecture ready
- **System of Record → System of Action** — AI decides + executes → use OSMA + workflow engine
- **Cloud-native** — Cloud ERP $47B (2025) → $117B (2030), 20%/yr → KX cloud-ready
- **Embedded predictive analytics** — ❌ KX not yet (FORECASTING_PLAYBOOK is spec only, no runtime)
- **ESG reporting** — ❌ not on roadmap

### 9.5 Differentiation Strategy

Six long-term moats for KX:

1. **Passkey-first security** — WebAuthn default + permanently disable password fallback (marketing angle)
2. **AI agents as product feature** — convert 17 internal agents to user-facing chat (above single-agent Copilot)
3. **Open-source community model** — release core (ports/observability) under MIT/GPL → community like ERPNext
4. **Thai market depth** — capture market currently held by SAP B1/Express/Mango — VAT/WHT/e-Tax compliance + modern UX + AI
5. **Sovereign AI / Local LLM** — support Llama/Typhoon TH / Qwen on-prem → serves government + Thai banking sector (no Thai ERP competitor has done this yet) — WU-313 Phase 3
6. **Real-time / Event-driven ERP** — outbox + CDC → connect customer systems (POS, IoT, e-commerce) at < 1s latency, ahead of batch-oriented Odoo/Express — WU-312 Phase 3

### 9.6 Go-to-Market Decisions (2026-05-16, end-of-day Round 6)

- **Pricing model**: **Bundle (Zoho One style)** — $XX/user/mo bundled across all modules. Targets SMB segment displaced from Odoo/Express; low TCO; growth-friendly. Per-user model (SAP/NS standard) rejected for SMB segment.
- **Industry vertical (Phase 4 WU-314)**: **Retail TH** — largest TH market + pairs with POS (WU-310) + e-commerce trend
- **HR/Payroll strategy (WU-309)**: **BUILD IN-HOUSE** — Worker domain + full Thai payroll engine inside KX; partner adapter (Bplus/Tigersoft) rejected due to vendor lock-in and revenue split
- **AUTOGEN markers**: confirmed PRESENT in REPORT.md + REPORT_th.md; WU-111 reframed to "extend generator to dual TH/EN target"

Full reference: [docs/reports/research/2026-05-15-erp-market-deep-dive.th.md](../reports/research/2026-05-15-erp-market-deep-dive.th.md)

---

**End of v1.1.0** · See Thai edition: [MODULE_ROADMAP.th.md](./MODULE_ROADMAP.th.md) · Architecture rules: [MASTER_PROMPT.en.md](./MASTER_PROMPT.en.md)
