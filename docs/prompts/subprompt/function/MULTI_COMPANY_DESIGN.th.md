# MULTI_COMPANY_DESIGN (TH) — Prompt เสริม

**v1.0.0** (2026-05-15) · **🟡 SPEC** (P2 — โครงพื้นฐานสำหรับ Thai SME กลุ่มบริษัท/สาขา) · **Parent**: [MASTER §2 + §11](../../MASTER_PROMPT.th.md) · **Related**: [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md)

## 1. วัตถุประสงค์
Multi-tenancy layer: หลายบริษัทใน deployment เดียว · multi-currency native (THB base + FX) · inter-company tx (loan/sale/expense allocation) · strict data isolation (RBAC + row predicate)
**Competitor parity**: NetSuite + SAP เด่นเรื่องนี้ — KX ต้องมี
**ถ้าไม่มี**: ลูกค้ากลุ่มบริษัทต้อง deploy หลาย instance (operational cost สูง, sync ยาก)

## 2. Company Hierarchy
```ts
model Company {
  id String @id @default(auto()) @map("_id") @db.ObjectId
  code String @unique  // "KX01", "KX-TH-BKK"
  legalNameTh String · legalNameEn String?
  taxId String  // 13 หลัก กรมสรรพากร
  taxBranchCode String @default("00000")  // VAT branch
  type CompanyType  // HEADQUARTERS | SUBSIDIARY | BRANCH | DIVISION
  parentId String? @db.ObjectId
  parent Company? @relation("ParentChild", fields: [parentId], references: [id])
  children Company[] @relation("ParentChild")
  functionalCurrency String @default("THB")
  reportingCurrency String @default("THB")
  fiscalYearStart Int @default(1)  // เดือนเริ่มปีบัญชี (1=Jan, 10=Oct)
  isActive Boolean @default(true)
  consolidationGroup String?  // rollup key
  address Json? · vatType VatType @default(STANDARD)
  createdAt DateTime @default(now()) · updatedAt DateTime @updatedAt · version Int @default(0)
  @@index([parentId]) · @@index([consolidationGroup])
}
enum CompanyType { HEADQUARTERS SUBSIDIARY BRANCH DIVISION }
enum VatType { STANDARD ZERO_RATED EXEMPT NON_REGISTERED }
```

**Tenancy**: single-deployment, multi-tenant (1 MongoDB cluster + 1 Next.js app); data isolation = ทุก business collection มี `companyId` index

**User access** (1 user → หลาย company):
```ts
model UserCompanyAccess {
  id String @id @default(auto()) @map("_id") @db.ObjectId
  userId String @db.ObjectId · companyId String @db.ObjectId · roleId String @db.ObjectId
  isDefault Boolean @default(false)
  grantedAt DateTime @default(now()) · grantedBy String @db.ObjectId · revokedAt DateTime?
  @@unique([userId, companyId]) · @@index([companyId])
}
```

## 3. Currency Management
```ts
model FxRate {
  id String @id @default(auto()) @map("_id") @db.ObjectId
  fromCurrency String  // "USD"
  toCurrency String  // "THB"
  rate Decimal  // 35.4521
  rateType FxRateType  // SPOT | AVERAGE | CLOSING | BUDGET
  effectiveDate DateTime
  source String  // "BOT" | "KASIKORN" | "MANUAL"
  isActive Boolean @default(true) · createdAt DateTime @default(now())
  @@unique([fromCurrency, toCurrency, rateType, effectiveDate]) · @@index([effectiveDate])
}
enum FxRateType { SPOT AVERAGE CLOSING BUDGET }
```
**Sources**: BOT รายวัน free official (<https://www.bot.or.th/en/statistics/exchange-rate.html>) · Bank quote (commercial — KBank/SCB) · Manual override (budget rate)

**Conversion rules**:
1. ทุก tx เก็บ original currency + amount (ไม่ convert eager)
2. Conversion เกิดที่: posting → GL ใน functional currency (SPOT ณ tx date); reporting → reporting currency (avg/closing ตาม policy)
3. **Realized FX g/l**: ตอน settle (เช่น AR receipt) → post account 4900/5900; **Unrealized**: ตอน period close → revalue open AR/AP
4. **Rounding**: Banker's rounding (round half to even) — ใช้ Decimal.js / Prisma Decimal

## 4. Inter-Company Transactions
| Type | ตัวอย่าง | Auto-elimination |
|---|---|:---:|
| IC loan | บริษัทแม่ → ลูก | ✅ consolidated |
| IC sale | A ขาย B | ✅ revenue/COGS |
| Expense allocation | ค่าใช้จ่ายส่วนกลางแบ่งสาขา | ✅ IC AR/AP |
| Transfer fixed asset | ย้ายเครื่องจักร | ⚠️ asset reclass |

**Auto-balancing**: tx ใน A + counterparty=B → JE ใน A (debit/credit) + **mirror entry** ใน B (สลับ) ผ่าน outbox · IC account `1990` (IC Receivable) / `2990` (IC Payable) · check `SUM(IC_AR by company) = SUM(IC_AP by counterparty)` ใน consolidation group
```ts
model InterCoTransaction {
  id String @id @default(auto()) @map("_id") @db.ObjectId
  groupKey String  // consolidation group
  initiatorCompany String @db.ObjectId · counterCompany String @db.ObjectId
  type ICType  // LOAN | SALE | EXPENSE | TRANSFER
  amount Decimal · currency String
  initiatorEntryId String @db.ObjectId · counterEntryId String? @db.ObjectId
  status ICStatus  // PENDING | MATCHED | RECONCILED | UNBALANCED
  matchedAt DateTime?
  @@index([groupKey, status])
}
enum ICType { LOAN SALE EXPENSE TRANSFER }
enum ICStatus { PENDING MATCHED RECONCILED UNBALANCED }
```

## 5. Consolidation
**Process**: 1. period close ทุก company → status=CLOSED · 2. `consolidationService.runConsolidation(groupKey, period)`: aggregate trial balance ทุก company · convert to reporting currency (closing สำหรับ B/S, avg สำหรับ P&L) · eliminate IC AR↔AP + IC revenue/COGS · output consolidated trial balance + P&L + Balance Sheet · 3. เก็บ snapshot ใน `ConsolidationResult` (immutable) · 4. audit: ทุก elimination มี source (tx ID) trace ได้

**Endpoints**: `/api/gl/consolidated/trial-balance?group=...&period=...` · `/api/gl/consolidated/p-and-l?...` · `/api/gl/consolidated/balance-sheet?...&asOf=...`

## 6. Row-Level Security (predicate)
ตาม MASTER §2.3:
```ts
// Default predicate สำหรับทุก resource ที่มี companyId
const userCompanies = await getUserAccessibleCompanies(userId);
where: { companyId: { in: userCompanies } }
```
**Special**: `AUDITOR` (read-only all in org) · `GROUP_FINANCE_MANAGER` (R/W in `consolidationGroup` with approval) · `SYS_ADMIN` (bypass — แต่ audit ละเอียด)

## 7. Acceptance
☐ User 2+ company → switch ใน UI ผ่าน company selector (default จาก `isDefault`) · ☐ List view filter ตาม companyId — ห้าม leak ข้าม company · ☐ FX rate seed จาก BOT (manual import) · ☐ Tx currency ≠ functional → post + แสดง original + converted · ☐ Period close: realized + unrealized FX revaluation auto · ☐ IC auto-mirror: post A → outbox → post B < 30s · ☐ Consolidated trial balance: IC AR/AP eliminate ครบ + audit trace · ☐ Perf: switch company < 500ms; consolidated report 5 companies < 3s · ☐ E2E: gain/loss scenario (USD 100 → THB 35 → settle 36) → realized gain THB 100 ที่ 4900

## 8. Anti-Goals
❌ Hard-code currency ใน code — Decimal + currency column ทุก money field · ❌ Cache rate ใน app memory — DB query ทุก post (latest + auditable) · ❌ Cross-company post โดยไม่มี IC entry · ❌ Skip elimination at consolidation — unbalanced → flag ก่อน publish · ❌ Single companyId per user · ❌ Float for amount — Decimal only (precision 4-6 หลัก)

## 9. Migration Path (จาก single-tenant)
1. Add `companyId` ในทุก business collection (nullable ก่อน) · 2. Backfill: assign existing rows ให้ `KX_DEFAULT` company · 3. Make required + index · 4. Update queries: `where: { companyId: ctx.companyId }` · 5. Update RBAC: + company predicate · 6. Update UI: company selector ใน app shell
Reversible script per collection — ดู MASTER §3 Rulebook

## References
IFRS 10 (Consolidated FS) · IAS 21 (FX Effects) · TFAC TFRS for NPAEs/PAEs · BOT FX API (link ด้านบน) · กรมสรรพากร tax ID + branch · [MASTER §2.5 C3 collaboration](../../MASTER_PROMPT.th.md#sec-2) · [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md)
