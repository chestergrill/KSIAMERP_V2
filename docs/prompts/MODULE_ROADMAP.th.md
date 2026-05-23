# MODULE_ROADMAP — KX ERP

VERSION: v1.1.0
DATE: 2026-05-15
SCOPE: รายการอ้างอิงหลักของโมดูล ERP ทุกตัว (P1–P3), บทบาทผู้ใช้, และ Competitive Positioning เทียบ ERP ยอดนิยม — ย้ายจาก Appendix A/B ของ MASTER PROMPT v4.19.0 (refactor v4.20.0)
COUNTERPART: [MODULE_ROADMAP.en.md](./MODULE_ROADMAP.en.md)
PARENT: [MASTER_PROMPT.th.md](./MASTER_PROMPT.th.md)

> **บทบาทไฟล์:** เอกสารนี้คือ **derived view** (human-readable) จาก [`docs/data/modules.yaml`](../data/modules.yaml) (canonical SSoT, 63 modules) — ใช้คู่กับ MASTER PROMPT (กฎ + สถาปัตยกรรม) และ `status.json` (สถานะ runtime)
>
> **กฎการอัปเดต:**
> - ⚠️ ก่อนแก้ — อ่าน [`docs/reports/PLAN_INDEX.md`](../reports/PLAN_INDEX.md) ก่อน
> - **Module data (priority/stage/domain/owners/deps/readiness)** → แก้ใน `docs/data/modules.yaml` (L2 canonical) แล้วรัน `npx tsx scripts/generate-docs.ts` regenerate
> - **Competitive Positioning §9 + role catalog §8 + slug routing §3** → แก้ในไฟล์นี้ตรง ๆ (L0/L2'-supplement)
> - **EN/TH sync** ทันทีที่แก้

---

## 1. Milestone Mapping (สอดคล้องกับ MASTER PROMPT §8)

| M | ขอบเขต | โมดูลหลัก | อ้างอิง |
|---|---|---|---|
| **M1** | Foundation & Verify | `WORKSPACE_UI`, `CONFIG_UI` (shell + menu) | [MASTER §1](./MASTER_PROMPT.th.md#sec-1) |
| **M2** | Seed Rulebook | งาน seed/reset ผ่าน DB adapter (ไม่มี UI) | [MASTER §3](./MASTER_PROMPT.th.md#sec-3) |
| **M3** | Status API/Page | `ADMIN_STATUS` | [MASTER §4](./MASTER_PROMPT.th.md#sec-4) |
| **M4** | Auth + Device Approval | `AUTH_GATEWAY`, `AUTH_PASSKEYS` | [MASTER §2.2](./MASTER_PROMPT.th.md#sec-2), [§11.3](./MASTER_PROMPT.th.md#sec-11-3) |
| **M5** | RBAC Core + Simulator | `ROLE_MANAGER`, `RBAC_SIMULATOR` | [MASTER §2.3](./MASTER_PROMPT.th.md#sec-2) |
| **M6** | Observability/Audit | `AUDIT_EXPLORER` + logger/OTEL ครบ | [MASTER §5](./MASTER_PROMPT.th.md#sec-5) |
| **M7** | Performance (CI) | LHCI + bundle budget gate (ไม่มี UI) | [MASTER §6](./MASTER_PROMPT.th.md#sec-6) |
| **M8** | Transport Bootstraps | Express/Koa/node:http shell + smoke test | [MASTER §1](./MASTER_PROMPT.th.md#sec-1) |

> _หมายเหตุ:_ `AUTH_REGISTER` อยู่ใน **P2** เพราะการสร้างบัญชีหลักทำผ่าน SYS_ADMIN เท่านั้น (self-register เป็นทางเลือก)

---

## 2. เกณฑ์ยอมรับ (Definition of Done — สรุป)

- ทุกหน้า/ทุกโมดูลต้องผ่าน `npm run typecheck` + `npm run lint`
- RBAC ใช้หลัก **deny-by-default**; มุมมอง read-only ต้องป้องกันการแก้ไข
- Server Action เรียก domain service เท่านั้น (UI ห้ามเรียก ORM โดยตรง)
- ทุกเส้นทาง mutation ต้องเรียก `auditWrite()` พร้อม context logger (`requestId`, `userId`, `ip`) + OTEL traceId ถ้ามี
- `/admin/status` ต้อง validate payload กับ schema [`docs/schemas/status.schema.json`](../schemas/status.schema.json)
- Performance: LHCI ≥ 0.90 (preset mobile) + bundle budget ผ่าน CI

---

## 3. โลจิกการสร้างเส้นทาง (Route Generation)

- **กลุ่ม SEC**: ใช้ `/admin/<slug(routeKey)>`
- **กลุ่ม domain อื่น**: ใช้ `/<group-slug>/<slug(routeKey)>` (โครงปัจจุบัน — ไม่ใช้ prefix `/app/` แล้ว)
- **`slug(x)`**: ตัวพิมพ์เล็ก + แทน `_` ด้วย `-`
- **`/auth/*`**: จุดเข้า/ออกของระบบยืนยันตัวตน
- **`/workspace`**: landing หลังเข้าสู่ระบบ (อยู่นอก group slug)

### Slug Catalog

| กลุ่ม | slug | คำอธิบาย | เส้นทางตัวอย่าง |
|---|---|---|---|
| Sales | sal | งานขาย/ลูกค้าฝั่งขาย | `/sal/so` |
| Accounts Receivable | ar | ลูกหนี้/รับชำระ | `/ar` |
| Accounts Payable | ap | เจ้าหนี้/จ่ายชำระ | `/ap` |
| Procurement | prc | จัดซื้อ/ผู้ขาย | `/prc/po` |
| Warehouse | wms | คลังสินค้า/โลจิสติกส์ | `/wms` |
| Inventory | inv | คุมสต็อก/มาสเตอร์สินค้า | `/inv`, `/inv/GoodsIssue` |
| Manufacturing | mfg | การผลิต/วางแผน | `/mfg/mrp` |
| Quality | qlt | คุณภาพ/ตรวจสอบ | _รอมีโมดูลจริง_ |
| Service | svc | งานบริการ/ภาคสนาม | `/svc/service` |
| Marketing | mkt | การตลาด/แคมเปญ/สมาชิก | _รอมีโมดูลจริง_ |
| Human Resources | hr | บุคคล/เงินเดือน | _รอมีโมดูลจริง_ |
| Analytics | ana | รายงาน/แดชบอร์ด/ข้อมูล | `/workspace` (redirect จาก `/dashboard`) |
| CRM | crm | รายชื่อผู้ติดต่อ (canonical) | `/crm` |

> **สถานะ slug ปัจจุบัน** ดูได้จาก [`docs/reports/status.json`](../reports/status.json) (สร้างด้วย `npm run status:refresh`) — ไม่ hard-code ในไฟล์นี้

---

## 4. คำอธิบายสถานะ (Legend)

- 🟢 **DONE** — มีโค้ดและเทสต์ผ่านแล้ว พร้อมใช้งาน
- 🔵 **IN DEV** — อยู่ระหว่างพัฒนา/ทดสอบ
- 🟡 **SPEC** — มีสเปกแล้ว ยังไม่เริ่มพัฒนา
- 🌗 **UI SPEC** — มีสเปกเฉพาะ UI (Control ยังไม่มี)
- 🌛 **CTRL SPEC** — มีสเปกเฉพาะ Controller (UI ยังไม่มี)
- 🔴 **BLOCKED** — ติดข้อจำกัด/รอ dependency
- ⚪️ **TBD** — ยังไม่มีสเปก

---

## 5. Priority 1 (Go-Live Critical)

> **คุณสมบัติ P1:** ต้องมีเพื่อ go-live, เสถียร/ปลอดภัย, ไม่มี dependency ค้าง, รองรับ audit/logging มาตรฐาน

### Authentication

- 🟡 SPEC `AUTH_GATEWAY` — `/authn/*` — [Spec](./subprompt/controller/AUTH_GATEWAY.th.md)
- 🟡 SPEC `AUTH_LOGIN_UI` — `/auth/login` — [Spec](./subprompt/ui/login/PROMPT_UI_LOGIN.th.md)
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

- 🌗 SPEC `WORKSPACE_UI` — `/workspace` — [Spec](./subprompt/controller/WORKSPACE_UI.th.md)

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

> **คุณสมบัติ P2:** ขยายความสามารถจาก P1; อาจมี dependency รอง; ไม่บล็อก go-live แต่เพิ่มประสิทธิภาพ/คอมพลาย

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

### CRM Aliases (ผ่าน Contact Directory)

- ⚪️ TBD `CUSTOMER_ACCOUNT` — `/crm/contact-directory?type=customer`
- ⚪️ TBD `VENDOR_ACCOUNT` — `/crm/contact-directory?type=vendor`

---

## 7. Priority 3 (Advanced Roadmap)

> **คุณสมบัติ P3:** โมดูลก้าวหน้า (วางแผน/คุณภาพ/บริการ/การตลาด/HR/Analytics); ไม่จำเป็นต่อ go-live และมักต้องการข้อมูล/การเชื่อมต่อเพิ่ม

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

## 8. สารบบบทบาทผู้ใช้ (Roles Catalog)

> **นโยบายการสร้างบัญชี:** มีเพียง **SYS_ADMIN** เท่านั้นที่สามารถสร้างบัญชีใหม่ กำหนดบทบาทเริ่มต้น เปิด/ปิดการเข้าถึง และรีเซ็ตรหัสผ่าน/Passkey

### Security (SEC)

- ⚪️ TBD `SYS_ADMIN` — ดูแลการตั้งค่าระบบ (SSO, Config UI, RBAC, running numbers, print templates, health/status, device approvals)
- ⚪️ TBD `AUDITOR` — เข้าถึงข้อมูล audit และหลักฐานคอมพลายแบบอ่านอย่างเดียว

### Sales & CRM (SAL/CRM)

- ⚪️ TBD `SALES_REP` — จัดการลูกค้าภาคสนาม, สร้าง/ติดตามคำสั่งขาย, Customer 360
- ⚪️ TBD `SALES_COORDINATOR` — กำหนดราคา, เครดิท, รายชื่อลูกค้าใน Contact Directory
- ⚪️ TBD `CS_AGENT` — รับเรื่องบริการลูกค้าและงาน Loyalty

### Service (SVC)

- ⚪️ TBD `SERVICE_DESK` — รับและติดตามเคสบริการ
- ⚪️ TBD `DISPATCHER` — จัดตารางและมอบหมายงานภาคสนาม
- ⚪️ TBD `FIELD_ENGINEER` — ปฏิบัติงานภาคสนาม, บันทึกเวลา, ปิดงาน

### Procurement (PRC)

- ⚪️ TBD `BUYER` — วงจร RFQ/PO, คัดเลือกผู้ขาย, อัปเดตแคตตาล็อก
- ⚪️ TBD `PROC_MANAGER` — อนุมัตินโยบายจัดซื้อและติดตามประสิทธิภาพผู้ขาย

### Inventory & Warehouse (INV/WMS)

- ⚪️ TBD `INVENTORY_CONTROLLER` — ตรวจนับ, ปรับสต็อก, มาสเตอร์ (UOM/Category/Attribute)
- ⚪️ TBD `WMS_SUPERVISOR` — วางแผนงานคลังขาเข้า/จัดเก็บ/หยิบ/จัดส่ง
- ⚪️ TBD `WMS_OPERATOR` — ปฏิบัติงานคลัง (รับ/หยิบ/แพ็ก/ส่ง)

### Finance (AR/AP/GL)

- ⚪️ TBD `AR_CLERK` — ใบแจ้งหนี้ลูกหนี้, รับชำระ, aging
- ⚪️ TBD `AP_CLERK` — ใบเรียกเก็บเจ้าหนี้, จ่ายเงิน, pay run
- ⚪️ TBD `ACCOUNTANT` — รายการบัญชี, แยกประเภท, งบทดลอง
- ⚪️ TBD `FINANCE_MANAGER` — ปิดงวด, อนุมัติรายการ, รายงานการเงิน
- ⚪️ TBD `TAX_ACCOUNTANT` — VAT (PP30), WHT (PND3/53), e-Tax

### Manufacturing (MFG)

- ⚪️ TBD `MFG_PLANNER` — วางแผน BOM, MPS/MRP, กำลังการผลิต

### Quality (QLT)

- ⚪️ TBD `QUALITY_ENGINEER` — แผนการตรวจสอบและเกณฑ์คุณภาพ
- ⚪️ TBD `QUALITY_INSPECTOR` — บันทึกผลตรวจสอบและรายงานข้อบกพร่อง
- ⚪️ TBD `QUALITY_MANAGER` — กำกับแผน CAPA และตัวชี้วัดคุณภาพ

### Marketing (MKT)

- ⚪️ TBD `MARKETING_MANAGER` — บริหารแคมเปญและกติกา Loyalty
- ⚪️ TBD `MARKETING_ANALYST` — สร้าง Segment และวิเคราะห์ผล

### Human Resources (HR)

- ⚪️ TBD `HR_ADMIN` — ข้อมูลพนักงานและโครงสร้างองค์กร
- ⚪️ TBD `HR_OFFICER` — คำขอลาและการอนุมัติ
- ⚪️ TBD `PAYROLL_ADMIN` — รอบจ่ายเงินเดือนและสลิป
- ⚪️ TBD `EMPLOYEE` (readOnly) — ดูข้อมูลการจ้างงานและสลิปของตนเอง

### Analytics (ANA)

- ⚪️ TBD `DATA_STEWARD` — ดูแล data catalog และตรวจคุณภาพข้อมูล
- ⚪️ TBD `ANALYST` — สร้างแดชบอร์ดและรายงาน

---

---

## 9. Competitive Positioning (เทียบ ERP ยอดนิยม 2026)

อ้างอิงจากการศึกษา 2026-05-15 — สรุปจุดเด่น/จุดด้อยของ KX ERP เทียบกับตลาด

### 9.1 ERP ยอดนิยมที่เทียบ

| ERP | กลุ่ม | ราคา/user/mo (2026) | จุดเด่นหลัก |
|---|---|---|---|
| **SAP S/4HANA** | Enterprise | $200–400 | Market leader, HANA in-memory, mature compliance, 440k+ ลูกค้า global |
| **Oracle NetSuite** | Mid–Large Cloud | $99–250 | Cloud-first, financial close best-in-class, multi-subsidiary native |
| **MS Dynamics 365** | Mid–Enterprise | BC $70 / F&O $180 | Office/Power BI/Azure integration, Copilot, AppSource |
| **Odoo** | SMB–Mid | $7.25–25 | Open-source + Enterprise, 200+ modules, POS/e-commerce bundled |
| **Acumatica** | Mid Cloud | Consumption-based | Modern UI, **ไม่นับ user**, xRP framework |
| **ERPNext** (Frappe) | SMB OSS | Free–$50 | 100% open-source GPL, real-time, GST built-in |

### 9.2 KX ERP จุดเด่น (เหนือคู่แข่ง)

- ⭐ **Passkey-first WebAuthn L3** — ไม่มี ERP ใหญ่เจ้าไหนกล้าทิ้ง password — KX เป็น first-mover
- ⭐ **AI agents 17 ตัว + OSMA preflight gate** — เหนือ Odoo/ERPNext, ตามทัน Dynamics Copilot
- ⭐ **Thai compliance built-in** (VAT/WHT/e-Tax/PDPA) — Odoo/SAP/NS ต้อง partner add-on
- ⭐ **Modern stack ที่สุด** — Next.js 15 + React 19 + Prisma 6 + MongoDB
- ⭐ **Hexagonal architecture** — composable + testable + transport-agnostic
- ⭐ **Performance gates ในตัว** — LHCI 0.90+ + bundle budget enforced in CI

### 9.3 KX ERP จุดด้อย (ที่ต้องเร่งปิด)

| Gap | ความร้ายแรง | คู่แข่งที่เด่นเรื่องนี้ | แผนปิด |
|---|---|---|---|
| ไม่มี GL/Accounting | 🔴 blocker ของ AR/AP ทั้งกลุ่ม | ทุกตัว | [`GL_ACCOUNTING_SPEC.th.md`](./subprompt/function/GL_ACCOUNTING_SPEC.th.md) v1.0.0 |
| ไม่มี Multi-company/currency | 🟠 ลูกค้ากลุ่มบริษัทใช้ไม่ได้ | NetSuite, SAP | [`MULTI_COMPANY_DESIGN.th.md`](./subprompt/function/MULTI_COMPANY_DESIGN.th.md) v1.0.0 |
| ไม่มี Workflow engine | 🟠 approval routing ขาด | Odoo, SAP, NetSuite | [`WORKFLOW_ENGINE.th.md`](./subprompt/function/WORKFLOW_ENGINE.th.md) v1.0.0 |
| ไม่มี BI/Reporting | 🟡 dashboard/analytics | Power BI, SuiteAnalytics | Phase 3 — embed Metabase/Superset |
| ไม่มี Document mgmt | 🟡 attach invoice/PO | Acumatica DMS, SAP | Phase 3 |
| ไม่มี Mobile-first UX | 🟡 field operation | Acumatica, Odoo mobile | Phase 3 — PWA |
| ESG reporting | 🟢 ใหม่ในตลาด | NetSuite roadmap | Phase 4 (first-mover ไทย) |
| **ไม่มี Fixed Asset Register + Depreciation** | 🔴 P1 นักบัญชีปฏิเสธ ERP ไม่ครบ | SAP, NetSuite, Dynamics | [WU-211](../reports/EXECUTION_PLAN.md) Phase 2 Batch D |
| **ไม่มี HR/Payroll Worker domain** | 🔴 P1 ตลาดไทยขอเยอะ | Workday, Bplus, Tigersoft TH | [WU-309](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **ไม่มี Form Studio / low-code customization** | 🟠 P2 partner channel ต้องการ | Odoo Studio, Acumatica xRP | [WU-306](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **ไม่มี Agent routing / intent classification** | 🟠 P2 UX ของ 17 agents สับสน | Copilot Studio, SAP Joule Hub | [WU-307](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **ไม่มี FSM/EAM (Field Service + Asset Mgmt)** | 🟠 P2 SVC slug ยังว่าง | IFS Cloud, Salesforce FSL | [WU-308](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **ไม่มี POS module** | 🟡 P2 retail TH ขาด | Odoo POS, NetSuite SuiteCommerce | [WU-310](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **ไม่มี Bank reconciliation + PromptPay** | 🟠 P2 Embedded fintech trend | Plaid+NS, Ramp | [WU-311](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **ไม่มี CDC / Event streaming** | 🟡 P2 Real-time ERP | SAP Event Mesh | [WU-312](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **ไม่มี Sovereign AI / Local LLM adapter** | 🟠 P2 ภาครัฐ/ธนาคารต้องการ | SAP+Mistral, Oracle+Cohere | [WU-313](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **ไม่มี SSPM / Security Posture dashboard** | 🟡 P2 SOC team ต้องการ | Adaptive Shield, AppOmni | [WU-316](../reports/EXECUTION_PLAN.md) Phase 3 Batch H |
| **ไม่มี e-Tax/e-Withholding submission runtime** | 🔴 P1 ตลาดไทย must-have | Express ERP, FlowAccount | [WU-212](../reports/EXECUTION_PLAN.md) Phase 2 Batch E |

### 9.4 Mega-Trends 2026 ที่ต้องตามให้ทัน

- **AI-driven hyper-automation** — Gartner คาด 80% ERP จะมี GenAI ภายใน 2028 → KX มี edge (agents + OSMA)
- **Composable ERP** — modular + API-first → KX hexagonal architecture พร้อม
- **System of Record → System of Action** — AI ตัดสินใจ + execute → ใช้ OSMA + workflow engine
- **Cloud-native** — Cloud ERP $47B (2025) → $117B (2030), 20%/yr growth → KX cloud-ready
- **Predictive analytics ฝังในตัว** — ❌ KX ยังไม่มี (FORECASTING_PLAYBOOK เป็น spec แต่ไม่มี runtime)
- **ESG reporting** — ❌ ไม่อยู่ใน roadmap

### 9.5 Differentiation Strategy

ระยะยาว KX จะแข่งได้ด้วย 6 moats:

1. **Passkey-first security** — ใช้ WebAuthn เป็น default + ปิด password fallback ถาวร (เป็น marketing point)
2. **AI agents เป็น product feature** — convert 17 agents จากภายในเป็น user-facing chat (เหนือ Copilot ที่เป็น single-agent)
3. **Open-source community model** — release core (ports/observability) ภายใต้ MIT/GPL → สร้าง community แบบ ERPNext
4. **Thai market depth** — ตลาดที่ SAP B1/Express/Mango ครองอยู่ — เน้น VAT/WHT/e-Tax compliance + modern UX + AI
5. **Sovereign AI / Local LLM** — รองรับ Llama/Typhoon TH / Qwen on-prem → ตอบโจทย์ภาครัฐ + ธนาคารไทย (ยังไม่มีคู่แข่งเจ้าใดทำในตลาดไทย) — WU-313 Phase 3
6. **Real-time / Event-driven ERP** — ใช้ outbox + CDC → ผูกระบบลูกค้า (POS, IoT, e-commerce) แบบ < 1s latency เหนือ Odoo/Express ที่ยัง batch-oriented — WU-312 Phase 3

### 9.6 Go-to-Market Decisions (2026-05-16, end-of-day Round 6)

- **Pricing model**: **Bundle (Zoho One style)** — $XX/user/mo bundled all modules. แย่ง SMB ไทยจาก Odoo/Express; TCO ต่ำ; growth-friendly. Per-user (SAP/NS standard) rejected for SMB segment.
- **Industry vertical (Phase 4 WU-314)**: **Retail TH** — largest TH market + pairs with POS (WU-310) + e-commerce trend
- **HR/Payroll strategy (WU-309)**: **BUILD IN-HOUSE** — Worker domain + full Thai payroll engine in KX; rejected Bplus/Tigersoft partner adapter (vendor lock-in, revenue split)
- **AUTOGEN markers**: confirmed PRESENT in REPORT.md + REPORT_th.md; WU-111 reframed to "extend generator to dual TH/EN target"

อ้างอิงเต็ม: [docs/reports/research/2026-05-15-erp-market-deep-dive.th.md](../reports/research/2026-05-15-erp-market-deep-dive.th.md)

---

**End of v1.1.0** · ดูคู่ภาษาอังกฤษ: [MODULE_ROADMAP.en.md](./MODULE_ROADMAP.en.md) · กฎสถาปัตยกรรม: [MASTER_PROMPT.th.md](./MASTER_PROMPT.th.md)
