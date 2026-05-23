# GL_ACCOUNTING_SPEC (TH) — Prompt เสริม

**v1.0.0** (2026-05-15) · **🟡 SPEC** (P2 — blocker ของ Finance modules ทั้งกลุ่ม) · **Parent**: [MASTER §2 + §11](../../MASTER_PROMPT.th.md) · **Related**: [MODULE_ROADMAP P2 Accounting](../../MODULE_ROADMAP.th.md)

## 1. วัตถุประสงค์
GL core รองรับ: TFAC + IFRS · double-entry + posting period control · sub-ledger (AR/AP/INV/MFG) · auditor-traceable · multi-company aware (ดู [MULTI_COMPANY_DESIGN](./MULTI_COMPANY_DESIGN.th.md))
**ถ้าไม่มี**: AR/AP สร้างไม่ได้ — posting ไม่มีปลายทาง

## 2. Chart of Accounts (CoA)
```ts
model Account {
  id String @id @default(auto()) @map("_id") @db.ObjectId
  companyId String @db.ObjectId
  code String  // "1000", "1110-01"
  nameTh String · nameEn String?
  type AccountType  // ASSET | LIABILITY | EQUITY | REVENUE | EXPENSE
  subType String?  // CURRENT_ASSET | FIXED_ASSET | ... (TFAC)
  parentId String? @db.ObjectId
  parent Account? @relation("ParentChild", fields: [parentId], references: [id])
  children Account[] @relation("ParentChild")
  isPostable Boolean @default(true)  // false = parent only
  isActive Boolean @default(true)
  taxCode String?  // VAT/WHT code
  currency String @default("THB")
  createdAt DateTime @default(now()) · updatedAt DateTime @updatedAt · version Int @default(0)
  @@unique([companyId, code]) · @@index([companyId, type])
}
enum AccountType { ASSET LIABILITY EQUITY REVENUE EXPENSE }
```

**TFAC default tree (seed, upsert by `(companyId, code)`)**:
| Code | Account | Type |
|---|---|---|
| 1000 | สินทรัพย์ | ASSET (parent) |
| 1100/1110/1120/1130 | สินทรัพย์หมุนเวียน / เงินสด / ลูกหนี้การค้า / สินค้าคงเหลือ | ASSET |
| 2000/2100/2110/2120/2130 | หนี้สิน / หมุนเวียน / เจ้าหนี้ / VAT Output / WHT | LIABILITY |
| 3000 / 4000 / 5000 | ส่วนผู้ถือหุ้น / รายได้ / ค่าใช้จ่าย | EQUITY/REVENUE/EXPENSE |

## 3. Journal Entry & Posting
```ts
model JournalEntry {
  id String @id @default(auto()) @map("_id") @db.ObjectId
  companyId String @db.ObjectId
  docNo String · date DateTime · description String
  source JournalSource  // MANUAL | AR | AP | INV | MFG | PAYROLL | SYSTEM
  sourceId String?  // ref to original doc
  status JournalStatus  // DRAFT | POSTED | REVERSED
  postedAt DateTime? · postedBy String? @db.ObjectId
  reversalOf String? @db.ObjectId
  lines JournalLine[]
  version Int @default(0) · createdAt DateTime @default(now())
  @@unique([companyId, docNo]) · @@index([companyId, date, status])
}
model JournalLine {
  id String @id @default(auto()) @map("_id") @db.ObjectId
  journalId String @db.ObjectId · accountId String @db.ObjectId
  debit Decimal @default(0) · credit Decimal @default(0)
  currency String @default("THB") · fxRate Decimal @default(1)
  description String? · costCenter String? · project String?
  @@index([accountId]) · @@index([journalId])
}
enum JournalStatus { DRAFT POSTED REVERSED }
enum JournalSource { MANUAL AR AP INV MFG PAYROLL SYSTEM }
```

**Posting rules**:
1. **Balance check**: `SUM(debit) == SUM(credit)` ใน tx เดียวกัน · 2. **Period control**: `date` ต้องอยู่ใน period status=OPEN · 3. **Account postability**: line ต้องชี้ account `isPostable=true` · 4. **Currency**: ถ้า line ≠ functional currency → ต้องมี valid `fxRate` (FxRate table) · 5. **Period close**: ปิด period → ห้าม insert/update ใน period นั้น (ยกเว้น reversal entry ใหม่ใน period ปัจจุบัน) · 6. **No deletion**: posted entry ลบไม่ได้ — reverse เท่านั้น · 7. **Audit**: ทุก post → `auditWrite({ requestId, userId, txId, retryCount, outcome, durationMs })`

**Concurrency (C3 ตาม MASTER §2.5)**: posting = append-only ledger · tx เดียว: lock period → check balance → insert lines → mark POSTED → release · idempotency key `(companyId, sourceId, source)` กัน double-post · retry ≤ 3 ครั้ง

## 4. Posting Periods
```ts
model PostingPeriod {
  id String @id @default(auto()) @map("_id") @db.ObjectId
  companyId String @db.ObjectId
  fiscalYear Int · month Int  // 1-12
  startDate DateTime · endDate DateTime
  status PeriodStatus  // OPEN | CLOSING | CLOSED | LOCKED
  closedAt DateTime? · closedBy String? @db.ObjectId
  @@unique([companyId, fiscalYear, month])
}
enum PeriodStatus { OPEN CLOSING CLOSED LOCKED }
```
**Transitions**: `OPEN → CLOSING` (start close — ห้ามรับ entry ใหม่) · `CLOSING → CLOSED` (final — เปิดได้โดย SYS_ADMIN) · `CLOSED → LOCKED` (year-end — เปิดไม่ได้)

## 5. Sub-Ledger Integration (Outbox)
AR/AP/INV/MFG **ไม่ post ตรง** ที่ GL — ส่งผ่าน outbox:
```ts
// AR posts a customer invoice → enqueue
await tx.outbox.insert({
  type: "GL_POST_REQUEST",
  payload: {
    companyId, source: "AR", sourceId: invoice.id,
    lines: [
      { accountCode: "1120", debit: 107.00 },   // AR
      { accountCode: "4000", credit: 100.00 },  // Revenue
      { accountCode: "2120", credit: 7.00 }     // VAT Output
    ],
    idempotencyKey: `AR-${invoice.id}-POST`
  }
});
// GL worker picks up, validates, posts atomic
```
Schema: [`docs/schemas/outbox_event.schema.json`](../../../schemas/outbox_event.schema.json)

## 6. RBAC
| Resource | Action | Roles | Predicate |
|---|---|---|---|
| `Account` | R | ACCOUNTANT, FINANCE_MANAGER, AUDITOR | by company |
| `Account` | CUD | FINANCE_MANAGER | by company + period OPEN |
| `JournalEntry` | R | ACCOUNTANT, FINANCE_MANAGER, AUDITOR | by company |
| `JournalEntry` | Post (manual) | ACCOUNTANT | by company + period OPEN + amount ≤ threshold |
| `JournalEntry` | Post (≥ threshold) | FINANCE_MANAGER | by company + period OPEN |
| `PostingPeriod` | Close | FINANCE_MANAGER | by company |
| `PostingPeriod` | Reopen | SYS_ADMIN | escalation only |

## 7. Reporting Endpoints (Phase 3 BI)
`/api/gl/trial-balance` (by period+company) · `/api/gl/ledger/:accountId` (date range) · `/api/gl/profit-loss` (period P&L) · `/api/gl/balance-sheet` (as of date) · `/api/gl/cash-flow` (direct/indirect)
ทุก endpoint ผ่าน `accessGate` + audit + `Cache-Control: private, max-age=60`

## 8. Acceptance
☐ CoA seed idempotent (TFAC default tree) · ☐ Unbalanced JE → reject `VAL_GL_UNBALANCED` · ☐ Post ใน closed period → reject `VAL_GL_PERIOD_CLOSED` · ☐ Reversal entry สร้างได้, link `reversalOf` · ☐ AR/AP → GL ผ่าน outbox + idempotency (double-post = no-op) · ☐ Trial balance: ทุก POSTED period → SUM(debit) == SUM(credit) ทุก account type · ☐ E2E: post → reverse → trial balance กลับเป็น 0 · ☐ Multi-currency: post USD with FxRate → THB ตรง · ☐ Audit ครบทุก post/reverse/period-close · ☐ Perf: post 1,000 entries < 5s batch; single < 200ms

## 9. Anti-Goals
❌ UPDATE/DELETE บน posted JE — reverse เท่านั้น · ❌ Skip balance check แม้ user override · ❌ Post ตรงข้าม AR/AP โดยไม่ผ่าน outbox (กัน race + dual source of truth) · ❌ Hard-code TFAC chart — seed via adapter · ❌ Round figures ทำให้ total mismatch — ใช้ Decimal ไม่ใช้ Float

## References
TFAC (สภาวิชาชีพบัญชี) · IFRS 15 (Revenue), 16 (Lease), IAS 1 (Presentation) · กรมสรรพากร VAT/WHT integration ([MASTER §11.6](../../MASTER_PROMPT.th.md#sec-11)) · Outbox pattern [MASTER §9.3](../../MASTER_PROMPT.th.md#sec-9) · C3 concurrency [MASTER §2.5](../../MASTER_PROMPT.th.md#sec-2)
