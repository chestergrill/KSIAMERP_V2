# FIXED_ASSET_SPEC (TH) — Prompt เสริม

**v1.0.0** (2026-05-16) · **🟡 SPEC** (P1 — Batch D; gated by WU-203 AR/AP) · **Parent**: [MASTER §2 + §11](../../MASTER_PROMPT.th.md) · **Related**: [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md) · [MULTI_COMPANY_DESIGN](./MULTI_COMPANY_DESIGN.th.md) · [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md)

> **Status**: draft (review pending) · **Source**: `docs/reports/research/2026-05-15-erp-market-deep-dive.th.md` §3.1 (SAP Universal Journal lesson) + WU-211 acceptance criteria

---

## 1. วัตถุประสงค์

Fixed Asset module รองรับ:
- **Asset Register**: บันทึกทรัพย์สินถาวร (tangible + intangible sub-feature) พร้อม lifecycle ครบ (ซื้อ → ใช้งาน → ด้อยค่า/ตีราคา → จำหน่าย)
- **Depreciation Runtime**: คำนวณและบันทึกค่าเสื่อมราคารายเดือนอัตโนมัติ → post ไปยัง GL ผ่าน outbox
- **IFRS 16 Right-of-Use Asset**: sub-feature บันทึกสินทรัพย์สิทธิการใช้จากสัญญาเช่า (ขอบเขตจำกัด — ดู §9)

**ถ้าไม่มี**: ทีมบัญชีต้องคำนวณค่าเสื่อมราคาด้วย spreadsheet นอกระบบ → reconcile ยาก + audit trail หาย + trial balance ผิด

### 1.1 Scope

| ในขอบเขต | นอกขอบเขต |
|---|---|
| Tangible assets (Building/Machinery/Vehicle/IT/Furniture) | การประเมินมูลค่าอสังหาริมทรัพย์เพื่อการลงทุน |
| Intangible assets (sub-feature — software license/patent) | Group consolidation elimination สำหรับ IC asset transfer |
| IFRS 16 right-of-use (ขอบเขตพื้นฐาน) | Complex lease modification / sublease |
| 4 วิธีค่าเสื่อมราคา (SL/DB/UOP/SYD) | Tax depreciation (ดู §9 — store แยก ไม่ post GL) |
| Asset disposal / impairment / revaluation | Real estate appraisal workflow |
| Thai RD asset register report (พรบ.บัญชี §17) | IFRS 40 Investment Property measurement |

### 1.2 Relationship ระหว่างโมดูล

```
Procurement (prc) ──→ [GR posted] ──→ Asset.create(acquisitionCost)
AP (WU-203) ──────→ [Invoice paid] ──→ trigger capitalization check
Fixed Asset ──────→ GL_POST_REQUEST outbox ──→ GL (WU-201/203)
Fixed Asset ──────→ WorkflowInstance ──→ WORKFLOW_ENGINE (WU-205)
                     (dispose/impair/revalue ต้องผ่าน approval)
```

---

## 2. Domain Model

> **Money representation**: `BigInt` (หน่วย satang = THB × 100) ตาม WU-201 decision. ห้ามใช้ `Float` หรือ `Decimal` สำหรับ amount field ใน Asset module.
> `companyId` required ทุก model (row-level isolation ตาม MULTI_COMPANY_DESIGN §2).

### 2.1 AssetCategory

```prisma
model AssetCategory {
  id                  String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId           String   @db.ObjectId
  code                String   // "BLDG", "MACH", "VEH", "IT", "FURN", "INTG"
  nameTh              String
  nameEn              String?
  parentId            String?  @db.ObjectId
  parent              AssetCategory?  @relation("CategoryTree", fields: [parentId], references: [id])
  children            AssetCategory[] @relation("CategoryTree")
  defaultUsefulLifeMonths  Int       // เช่น 240 = 20 ปี
  defaultDepreciationMethod DepreciationMethod @default(STRAIGHT_LINE)
  defaultSalvageRateBps Int @default(0) // basis points เช่น 1000 = 10%
  glAssetAccountCode  String   // Account code ใน CoA เช่น "1600"
  glAccumDeprecCode   String   // Accumulated depreciation account เช่น "1690"
  glDeprecExpenseCode String   // Depreciation expense account เช่น "5600"
  isActive            Boolean  @default(true)
  createdAt           DateTime @default(now())
  updatedAt           DateTime @updatedAt
  createdBy           String   @db.ObjectId
  updatedBy           String   @db.ObjectId
  @@unique([companyId, code])
  @@index([companyId, parentId])
}

enum DepreciationMethod {
  STRAIGHT_LINE          // เส้นตรง (SL)
  DECLINING_BALANCE      // ยอดคงเหลือลดลง (DB)
  UNITS_OF_PRODUCTION    // หน่วยการผลิต (UOP)
  SUM_OF_YEARS_DIGITS    // ผลรวมจำนวนปี (SYD)
}
```

**Default categories (seed, upsert by `(companyId, code)`)**:

| Code | nameTh | Useful Life | Method | GL Asset | GL AccumDeprec |
|---|---|---|---|---|---|
| BLDG | อาคาร | 480 เดือน (40 ปี) | SL | 1610 | 1619 |
| MACH | เครื่องจักร | 120 เดือน (10 ปี) | SL | 1620 | 1629 |
| VEH | ยานพาหนะ | 60 เดือน (5 ปี) | DB | 1630 | 1639 |
| IT | อุปกรณ์ IT | 36 เดือน (3 ปี) | SL | 1640 | 1649 |
| FURN | เครื่องตกแต่ง | 60 เดือน (5 ปี) | SL | 1650 | 1659 |
| INTG | สินทรัพย์ไม่มีตัวตน | 60 เดือน (5 ปี) | SL | 1660 | 1669 |

### 2.2 Asset

```prisma
model Asset {
  id                  String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId           String   @db.ObjectId
  assetCode           String   // "IT-2026-001" — format ตาม naming convention ของบริษัท
  name                String
  description         String?
  categoryId          String   @db.ObjectId
  category            AssetCategory @relation(fields: [categoryId], references: [id])
  acquisitionDate     DateTime // วันที่ซื้อ / วันที่ตั้งทุน
  acquisitionCost     BigInt   // satang
  salvageValue        BigInt   @default(0) // satang — มูลค่าซาก
  usefulLifeMonths    Int      // อายุการใช้งาน (เดือน)
  depreciationMethod  DepreciationMethod
  inServiceDate       DateTime // วันที่เริ่มใช้งาน (เริ่มนับค่าเสื่อม)
  location            String?  // สถานที่ตั้ง
  custodian           String?  @db.ObjectId // userId ผู้ดูแล
  serialNumber        String?
  poReference         String?  // อ้างอิง PO (จาก prc module)
  apInvoiceId         String?  @db.ObjectId // อ้างอิง AP invoice (จาก WU-203)
  status              AssetStatus @default(ACTIVE)
  currency            String   @default("THB")
  fxRate              BigInt   @default(10000) // basis points เช่น 10000 = rate 1.0000; ใช้เมื่อ currency ≠ THB
  // UOP method เพิ่มเติม
  totalProductionUnits BigInt? // สำหรับ UNITS_OF_PRODUCTION เท่านั้น
  // Revaluation tracking
  isRevaluationModel  Boolean  @default(false)
  revaluedCost        BigInt?  // ราคาทุนหลัง revalue ล่าสุด
  // Audit
  createdAt           DateTime @default(now())
  updatedAt           DateTime @updatedAt
  createdBy           String   @db.ObjectId
  updatedBy           String   @db.ObjectId
  version             Int      @default(0) // optimistic concurrency

  depreciations       AssetDepreciation[]
  disposals           AssetDisposal[]
  impairments         AssetImpairment[]
  revaluations        AssetRevaluation[]
  leaseAsset          LeaseAsset?

  @@unique([companyId, assetCode])
  @@index([companyId, status])
  @@index([companyId, categoryId])
  @@index([inServiceDate])
}

enum AssetStatus {
  ACTIVE
  DISPOSED
  IMPAIRED        // ด้อยค่าบางส่วน (ยังใช้งานอยู่)
  FULLY_DEPRECIATED
  UNDER_REPAIR
  HELD_FOR_SALE   // ถือไว้เพื่อขาย (IFRS 5)
  INACTIVE
}
```

### 2.3 AssetDepreciation

```prisma
model AssetDepreciation {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  assetId         String   @db.ObjectId
  asset           Asset    @relation(fields: [assetId], references: [id])
  companyId       String   @db.ObjectId
  period          String   // "2026-05" (YYYY-MM)
  amount          BigInt   // satang — ค่าเสื่อมราคาสำหรับงวดนี้
  accumulated     BigInt   // satang — ยอดสะสมรวมถึงงวดนี้
  bookValue       BigInt   // satang — มูลค่าตามบัญชีหลังหักค่าเสื่อม
  unitsProduced   BigInt?  // สำหรับ UOP method
  journalEntryId  String?  @db.ObjectId // link ไปยัง GL JournalEntry
  outboxEventId   String?  // idempotency: track outbox event ที่ส่งไป GL
  status          DeprecStatus @default(PENDING)
  reversalOf      String?  @db.ObjectId // กรณี reversal
  createdAt       DateTime @default(now())
  createdBy       String   @db.ObjectId // "SYSTEM" หรือ userId

  @@unique([assetId, period]) // idempotency: 1 asset 1 period = 1 record
  @@index([companyId, period])
  @@index([status])
}

enum DeprecStatus { PENDING POSTED REVERSED }
```

### 2.4 AssetDisposal

```prisma
model AssetDisposal {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  assetId         String   @db.ObjectId
  asset           Asset    @relation(fields: [assetId], references: [id])
  companyId       String   @db.ObjectId
  disposalDate    DateTime
  proceeds        BigInt   // satang — รายได้จากการขาย/จำหน่าย (0 ถ้าทิ้ง)
  gainLoss        BigInt   // satang — กำไร(+)/ขาดทุน(-) จากการจำหน่าย (computed)
  reason          DisposalReason
  description     String?
  journalEntryId  String?  @db.ObjectId
  outboxEventId   String?
  idempotencyKey  String   @unique // "DISPOSAL-{assetId}-{disposalDate}"
  workflowInstanceId String? @db.ObjectId // approval workflow ref
  approvedBy      String?  @db.ObjectId
  approvedAt      DateTime?
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  createdBy       String   @db.ObjectId
  updatedBy       String   @db.ObjectId

  @@index([companyId, disposalDate])
}

enum DisposalReason { SOLD SCRAPPED DONATED STOLEN TRANSFERRED WRITE_OFF }
```

### 2.5 AssetImpairment

```prisma
model AssetImpairment {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  assetId         String   @db.ObjectId
  asset           Asset    @relation(fields: [assetId], references: [id])
  companyId       String   @db.ObjectId
  impairmentDate  DateTime
  amount          BigInt   // satang — มูลค่าที่ด้อยค่า
  recoverable     BigInt   // satang — มูลค่าที่คาดได้รับคืน (IAS 36)
  reason          String
  journalEntryId  String?  @db.ObjectId
  outboxEventId   String?
  idempotencyKey  String   @unique // "IMPAIR-{assetId}-{impairmentDate}"
  workflowInstanceId String? @db.ObjectId
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  createdBy       String   @db.ObjectId
  updatedBy       String   @db.ObjectId

  @@index([companyId, impairmentDate])
}
```

### 2.6 AssetRevaluation

```prisma
model AssetRevaluation {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  assetId         String   @db.ObjectId
  asset           Asset    @relation(fields: [assetId], references: [id])
  companyId       String   @db.ObjectId
  revalDate       DateTime
  previousCost    BigInt   // satang — ราคาทุนก่อน revalue
  newCost         BigInt   // satang — ราคาทุนหลัง revalue
  gainLoss        BigInt   // satang — ผลต่าง (+ = อัพ, - = ลด)
  method          RevalModel
  appraisalSource String?  // ชื่อผู้ประเมิน / อ้างอิง
  journalEntryId  String?  @db.ObjectId
  outboxEventId   String?
  idempotencyKey  String   @unique // "REVAL-{assetId}-{revalDate}"
  workflowInstanceId String? @db.ObjectId
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  createdBy       String   @db.ObjectId
  updatedBy       String   @db.ObjectId

  @@index([companyId, revalDate])
}

enum RevalModel { COST_MODEL REVALUATION_MODEL }
```

### 2.7 LeaseAsset (IFRS 16 — sub-feature)

```prisma
// IFRS 16 Right-of-Use Asset
// ⚠ VERIFY: ตรวจสอบรายละเอียด IFRS 16 calculation กับ compliance-officer ก่อน impl จริง
model LeaseAsset {
  id                      String   @id @default(auto()) @map("_id") @db.ObjectId
  assetId                 String   @unique @db.ObjectId
  asset                   Asset    @relation(fields: [assetId], references: [id])
  companyId               String   @db.ObjectId
  leaseStartDate          DateTime
  leaseEndDate            DateTime
  leaseTermMonths         Int
  monthlyLeasePayment     BigInt   // satang
  discountRateBps         Int      // basis points เช่น 500 = 5.00% per annum
  rouInitial              BigInt   // satang — ROU asset มูลค่าเริ่มต้น (PV of lease payments)
  rouAccumulatedDeprec    BigInt   @default(0) // satang — ค่าเสื่อมสะสม ROU
  liabilityBalance        BigInt   // satang — ยอดหนี้สินตามสัญญาเช่าคงเหลือ
  isShortTerm             Boolean  @default(false) // exempt IFRS 16 (< 12 เดือน)
  isLowValue              Boolean  @default(false) // exempt IFRS 16 (< USD 5,000)
  createdAt               DateTime @default(now())
  updatedAt               DateTime @updatedAt
  createdBy               String   @db.ObjectId
  updatedBy               String   @db.ObjectId

  @@index([companyId, leaseEndDate])
}
```

---

## 3. Service Contracts (Ports)

> Architecture: **Dual-track** ตาม WU-101 ADR — module นี้เป็น Phase 2+ ใหม่ → วางที่ `src/domain/services/asset/` (Hexagonal target) + port ที่ `src/domain/ports/asset.ts`. ถ้าทีมยังไม่ approve migration → ใช้ `service/asset/` ตาม legacy pattern แทน ห้ามสร้างทั้งสองที่พร้อมกัน (flag ก่อน claim WU-211).

### 3.1 Port definition (`src/domain/ports/asset.ts`)

```typescript
// ห้าม import Prisma ใน file นี้ — interface เท่านั้น

export interface CreateAssetInput {
  companyId: string;
  assetCode: string;
  name: string;
  categoryId: string;
  acquisitionDate: Date;
  acquisitionCost: bigint;        // satang
  salvageValue: bigint;           // satang
  usefulLifeMonths: number;
  depreciationMethod: DepreciationMethod;
  inServiceDate: Date;
  location?: string;
  custodian?: string;
  serialNumber?: string;
  poReference?: string;
  apInvoiceId?: string;
  currency?: string;
  fxRate?: bigint;                // basis points
  idempotencyKey: string;         // caller ต้องส่งมา กัน duplicate
}

export interface UpdateAssetInput {
  assetId: string;
  companyId: string;
  name?: string;
  location?: string;
  custodian?: string;
  serialNumber?: string;
  version: number;                // optimistic concurrency
  idempotencyKey: string;
}

export interface DisposeAssetInput {
  assetId: string;
  companyId: string;
  disposalDate: Date;
  proceeds: bigint;               // satang
  reason: DisposalReason;
  description?: string;
  idempotencyKey: string;
  workflowInstanceId?: string;
}

export interface ImpairAssetInput {
  assetId: string;
  companyId: string;
  impairmentDate: Date;
  amount: bigint;                 // satang
  recoverable: bigint;            // satang
  reason: string;
  idempotencyKey: string;
  workflowInstanceId?: string;
}

export interface RevalueAssetInput {
  assetId: string;
  companyId: string;
  revalDate: Date;
  newCost: bigint;                // satang
  method: RevalModel;
  appraisalSource?: string;
  idempotencyKey: string;
  workflowInstanceId?: string;
}

export interface AssetResult {
  assetId: string;
  assetCode: string;
  status: AssetStatus;
  journalEventId?: string;        // outbox event ID — caller ใช้ track GL posting
}

export interface AssetService {
  create(input: CreateAssetInput): Promise<AssetResult>;
  update(input: UpdateAssetInput): Promise<AssetResult>;
  dispose(input: DisposeAssetInput): Promise<AssetResult>;
  impair(input: ImpairAssetInput): Promise<AssetResult>;
  revalue(input: RevalueAssetInput): Promise<AssetResult>;
  getAsset(assetId: string, companyId: string): Promise<Asset | null>;
  listAssets(companyId: string, filter: AssetFilter): Promise<AssetListResult>;
}
```

### 3.2 DepreciationRunner

```typescript
export interface RunDepreciationInput {
  companyId: string;
  period: string;              // "YYYY-MM"
  assetIds?: string[];         // ถ้าไม่ระบุ = รันทุก ACTIVE asset ใน company
  dryRun?: boolean;            // คำนวณแต่ไม่ post — ใช้ preview
  idempotencyKey: string;      // "DEPREC-{companyId}-{period}" กัน double-run
}

export interface DepreciationRunResult {
  period: string;
  companyId: string;
  assetsProcessed: number;
  totalAmount: bigint;         // satang รวม
  outboxEventIds: string[];    // GL_POST_REQUEST events ที่ enqueue แล้ว
  skipped: { assetId: string; reason: string }[];
  errors: { assetId: string; error: string }[];
}

export interface DepreciationRunner {
  // idempotent: เรียกซ้ำด้วย period เดิม = no-op (return ผลเดิม)
  run(input: RunDepreciationInput): Promise<DepreciationRunResult>;
  // reversal: ยกเลิกค่าเสื่อมของ period (ต้องทำก่อน period close)
  reverse(companyId: string, period: string, reason: string): Promise<DepreciationRunResult>;
}
```

### 3.3 LeaseAccrualService

```typescript
// ⚠ VERIFY: IFRS 16 amortization schedule calculation — ตรวจสอบ effective interest method
export interface LeasePaymentInput {
  leaseAssetId: string;
  companyId: string;
  paymentDate: Date;
  amount: bigint;              // satang — actual payment
  period: string;              // "YYYY-MM"
  idempotencyKey: string;
}

export interface LeaseAccrualService {
  // บันทึกการชำระค่าเช่า + แยก principal/interest + update liability balance
  recordPayment(input: LeasePaymentInput): Promise<{ journalEventId: string }>;
  // คำนวณ ROU depreciation สำหรับงวด (เรียกพร้อม DepreciationRunner)
  amortize(companyId: string, period: string, idempotencyKey: string): Promise<{ journalEventId: string }>;
  // สร้าง amortization schedule ทั้งอายุสัญญา (ใช้ preview)
  generateSchedule(leaseAssetId: string): Promise<AmortizationScheduleRow[]>;
}
```

---

## 4. GL Integration

> Pattern เดียวกับ AR/AP (WU-203): **ไม่ post GL ตรง** — ส่งผ่าน outbox event `GL_POST_REQUEST` เสมอ. Schema: `docs/schemas/outbox_event.schema.json`. GL worker validate + post atomic.

### 4.1 Depreciation Posting

ทุกเดือน `DepreciationRunner.run()` enqueue:

```typescript
// DR Depreciation Expense / CR Accumulated Depreciation
await tx.outbox.insertMany(
  deprecRecords.map(rec => ({
    type: "GL_POST_REQUEST",
    payload: {
      companyId: rec.companyId,
      source: "ASSET_DEPREC",
      sourceId: rec.id,
      idempotencyKey: `ASSET-DEPREC-${rec.assetId}-${rec.period}`,
      lines: [
        { accountCode: rec.category.glDeprecExpenseCode, debit: rec.amount },
        { accountCode: rec.category.glAccumDeprecCode,   credit: rec.amount }
      ]
    }
  }))
);
```

### 4.2 Asset Disposal

กรณี disposal มี 3 scenarios:

```
// Book Value = originalCost − AccumulatedDepreciation − AccumulatedImpairment

// Case A: Gain (proceeds > book value)
DR Cash/AR         proceeds
DR Accum Deprec    accumulated_depreciation
DR Accum Impair    accumulated_impairment
  CR Asset Account   original_cost
  CR Gain on Disposal  (proceeds − book_value)  // account 4810

// Case B: Loss (proceeds < book value)
DR Cash/AR         proceeds
DR Accum Deprec    accumulated_depreciation
DR Accum Impair    accumulated_impairment
DR Loss on Disposal  (book_value − proceeds)   // account 5810
  CR Asset Account   original_cost

// Case C: Scrap (proceeds = 0)
DR Accum Deprec    accumulated_depreciation
DR Loss on Disposal  book_value
  CR Asset Account   original_cost
```

idempotencyKey: `ASSET-DISPOSAL-{assetId}-{disposalDate}`

### 4.3 Impairment Posting

```
// IAS 36 — บันทึกส่วนที่ด้อยค่า
DR Impairment Loss (5820)   amount
  CR Accumulated Impairment (16X9)  amount

idempotencyKey: "ASSET-IMPAIR-{assetId}-{impairmentDate}"
```

### 4.4 Revaluation Posting

```
// Upward revaluation (REVALUATION_MODEL — IAS 16)
DR Asset Account             (newCost − previousCost)
  CR Revaluation Surplus (OCI, 3200)   (newCost − previousCost)

// Downward revaluation (ลบมูลค่า — P&L first, then OCI reversal)
DR Revaluation Surplus (ถ้ามียอดเหลืออยู่)
DR Impairment Loss (ส่วนที่เกิน OCI)
  CR Asset Account            (previousCost − newCost)

idempotencyKey: "ASSET-REVAL-{assetId}-{revalDate}"
```

### 4.5 IFRS 16 Lease Postings

```
// Initial recognition (วันที่เริ่มสัญญา)
DR ROU Asset (1680)          rouInitial
  CR Lease Liability (2310)    rouInitial

// Monthly: Interest accrual + Principal reduction
DR Interest Expense (5310)   interest_portion      // effective interest method
DR Lease Liability (2310)    principal_portion
  CR Cash / Bank (1110)        monthly_payment

// Monthly: ROU Depreciation (ผ่าน DepreciationRunner)
DR Depreciation Expense (5600)  rouInitial / leaseTermMonths
  CR Accum Deprec ROU (1689)    same

// ⚠ VERIFY: Lease modification (บอกเลิกก่อนกำหนด / เพิ่ม term) — ต้องคำนวณ remeasurement
```

### 4.6 FX Assets

ถ้า `asset.currency ≠ THB`:
- `acquisitionCost` เก็บทั้งต้นฉบับ (FX) + converted (THB) ณ วัน acquisition
- ค่าเสื่อมราคาคำนวณจาก THB cost เสมอ (ไม่ revalue ค่าเสื่อม)
- Revaluation: ใช้ closing rate ณ period-end ตาม MULTI_COMPANY_DESIGN §3 (FxRateType.CLOSING)

---

## 5. RBAC

| Resource | Action | Roles | Predicate |
|---|---|---|---|
| `Asset` | `asset:read` | ACCOUNTANT, FINANCE_MANAGER, AUDITOR, ASSET_CUSTODIAN | by `companyId` + per-category filter (ดู §5.1) |
| `Asset` | `asset:write` (create/update) | ASSET_ACCOUNTANT, FINANCE_MANAGER | by `companyId` |
| `AssetDepreciation` | `asset:deprec:run` | ASSET_ACCOUNTANT | by `companyId` + period OPEN |
| `AssetDisposal` | `asset:dispose` | SENIOR_ACCOUNTANT (+ workflow approval ≥ ฿50,000) | by `companyId` |
| `AssetImpairment` | `asset:impair` | SENIOR_ACCOUNTANT (+ workflow approval เสมอ) | by `companyId` |
| `AssetRevaluation` | `asset:revalue` | FINANCE_MANAGER (+ workflow approval เสมอ) | by `companyId` |
| `Asset` | `asset:read` (all companies) | AUDITOR | by `consolidationGroup` |
| `AssetDepreciation` | `asset:deprec:reverse` | FINANCE_MANAGER + SYS_ADMIN | by `companyId` + period ยังไม่ LOCKED |

RBAC rules เพิ่มใน `service/rbac/rbacService.ts`:

```typescript
// เพิ่ม rules ใหม่ (ปัจจุบัน 19 rules)
{ resource: "Asset",           action: "read",       roles: ["ACCOUNTANT","FINANCE_MANAGER","AUDITOR","ASSET_CUSTODIAN"] },
{ resource: "Asset",           action: "write",      roles: ["ASSET_ACCOUNTANT","FINANCE_MANAGER"] },
{ resource: "AssetDepreciation", action: "run",      roles: ["ASSET_ACCOUNTANT"] },
{ resource: "AssetDisposal",   action: "create",     roles: ["SENIOR_ACCOUNTANT","FINANCE_MANAGER"] },
{ resource: "AssetImpairment", action: "create",     roles: ["SENIOR_ACCOUNTANT","FINANCE_MANAGER"] },
{ resource: "AssetRevaluation", action: "create",    roles: ["FINANCE_MANAGER"] },
```

### 5.1 Per-Category Restriction

ผู้ใช้บางส่วนเห็นได้เฉพาะบาง category:

```typescript
// predicate ตาม UserCompanyAccess + optional categoryFilter JSON field
where: {
  companyId: ctx.companyId,
  ...(ctx.assetCategoryFilter
    ? { category: { code: { in: ctx.assetCategoryFilter } } }
    : {})
}
// ตัวอย่าง: IT_ADMIN เห็นเฉพาะ categoryFilter: ["IT"]
```

---

## 6. Audit Trail

> ทุก state change ของ Asset module → `auditWrite()` ตาม MASTER §2.4 pattern

### 6.1 Events ที่ต้อง Audit

| Event | Trigger | Fields ที่บันทึก |
|---|---|---|
| `ASSET_CREATED` | create | assetCode, acquisitionCost, categoryId, companyId |
| `ASSET_UPDATED` | update | before/after JSON diff (ยกเว้น audit fields) |
| `ASSET_DEPRECIATED` | run depreciation | period, amount, accumulated, journalEntryId |
| `ASSET_DEPREC_REVERSED` | reversal | period, originalAmount, reason, actorId |
| `ASSET_DISPOSED` | dispose | disposalDate, proceeds, gainLoss, reason, workflowInstanceId |
| `ASSET_IMPAIRED` | impair | impairmentDate, amount, recoverable, workflowInstanceId |
| `ASSET_REVALUED` | revalue | revalDate, previousCost, newCost, gainLoss, workflowInstanceId |
| `DEPREC_RUN_STARTED` | DepreciationRunner.run | period, companyId, assetCount |
| `DEPREC_RUN_COMPLETED` | DepreciationRunner.run | period, totalAmount, outboxEventIds |

### 6.2 Depreciation Reversal Procedure

กรณีค่าเสื่อมบันทึกผิด (wrong method / wrong amount):

```
1. ตรวจสอบ: period ต้องยังไม่ CLOSED (OPEN หรือ CLOSING เท่านั้น)
2. DepreciationRunner.reverse(companyId, period, reason)
   → ทุก AssetDepreciation ใน period: status POSTED → REVERSED
   → สร้าง reversing JE ผ่าน outbox (DR/CR สลับ)
   → audit log: ASSET_DEPREC_REVERSED
3. แก้ไขสาเหตุ (method / cost) → รัน DepreciationRunner.run() ใหม่
4. ถ้า period CLOSED แล้ว → ต้องขอ SYS_ADMIN reopen period (GL §4) ก่อน
```

---

## 7. Tests

### 7.1 Depreciation Calculation Contract Tests

```typescript
describe("Depreciation methods", () => {
  // STRAIGHT_LINE
  it("SL: monthly amount = (cost − salvage) / usefulLifeMonths", () => {
    // cost=120,000, salvage=0, life=24 → monthly=5,000 (BigInt: 500000n satang)
  });
  it("SL: leap year Feb = same amount as other months (full-month convention)", () => {});
  it("SL: salvage = cost → depreciation = 0 every month", () => {});
  it("SL: last month amount = remaining book value (rounding reconcile)", () => {});

  // DECLINING_BALANCE
  it("DB: year 1 rate = (1/usefulLife) × 2; year 2 switches to SL when SL > DB", () => {
    // ⚠ VERIFY: Double-declining balance switch-over logic
  });
  it("DB: accumulated never exceeds (cost − salvage)", () => {});

  // UNITS_OF_PRODUCTION
  it("UOP: monthly = (cost − salvage) × (unitsThisMonth / totalUnits)", () => {});
  it("UOP: zero units produced → zero depreciation that month", () => {});

  // SUM_OF_YEARS_DIGITS
  it("SYD: year 1 rate = life / SYD; year n rate = (life − n + 1) / SYD", () => {
    // life=4: SYD=10; yr1=4/10, yr2=3/10, yr3=2/10, yr4=1/10
  });

  // Property-based (fast-check หรือ jest-each)
  it("ALL methods: SUM(all months depreciation) = cost − salvage (within 1 satang rounding)", () => {
    // รัน 4 methods × หลาย combinations ของ cost/salvage/life
  });
  it("ALL methods: no month produces negative depreciation", () => {});
  it("ALL methods: accumulated never exceeds (cost − salvage)", () => {});
});
```

### 7.2 E2E Integration Test

```
Scenario: Full lifecycle — acquire → depreciate 12 months → dispose → reconcile GL

1. POST /api/asset/master (acquisitionCost=1,200,000 THB, SL, life=12, salvage=0)
   → assetCode assigned, status=ACTIVE
2. Loop month=1..12: POST /api/asset/depreciation/run?period=2026-{MM}&companyId=...
   → each run: outbox event enqueued → GL worker posts JE
   → month 12: status=FULLY_DEPRECIATED, accumulated=1,200,000 THB, bookValue=0
3. POST /api/asset/disposal (proceeds=50,000 THB, reason=SOLD)
   → gainLoss=+50,000 THB (GL: DR Cash 50k, DR AccumDeprec 1.2M, CR Asset 1.2M, CR Gain 50k)
4. GET /api/gl/trial-balance?period=2026-12
   → Asset account net = 0 · AccumDeprec = 0 · Gain = 50,000
   → SUM(debit) == SUM(credit) ✅
5. GET /api/asset/master/:id → status=DISPOSED
```

### 7.3 Idempotency Tests

```typescript
it("Double-run same period: second call returns same result, no duplicate JE", async () => {
  await runner.run({ companyId, period: "2026-05", idempotencyKey: "DEPREC-X-2026-05" });
  await runner.run({ companyId, period: "2026-05", idempotencyKey: "DEPREC-X-2026-05" });
  const records = await prisma.assetDepreciation.count({ where: { companyId, period: "2026-05" } });
  expect(records).toBe(activeAssetCount); // ไม่เพิ่ม
});

it("Disposal with same idempotencyKey: second call = no-op", async () => {});
```

---

## 8. Acceptance Criteria (WU-211)

> Mirror จาก EXECUTION_PLAN.md WU-211 + เพิ่มเติม

### 8.1 Functional (จาก WU-211)

☐ Asset master CRUD: create asset พร้อม code, cost, useful life, salvage, method<br>
☐ Monthly depreciation run → สร้าง AssetDepreciation record + enqueue `GL_POST_REQUEST` outbox<br>
☐ Asset disposal flow: คำนวณ gain/loss → post GL entries ครบ (cash + accum deprec + asset + gain/loss)<br>
☐ Impairment flow: บันทึก impairment loss → post GL<br>
☐ Revaluation flow: upward (→ OCI) และ downward (→ P&L) → post GL<br>
☐ IFRS 16 ROU asset: initial recognition + monthly amortization + payment recording<br>
☐ Asset register report ตามมาตรฐาน RD (Thai พรบ.บัญชี §17) — ดู §8.3

### 8.2 Technical

☐ DepreciationRunner idempotent: double-run same period = no-op (ตรวจ unique `[assetId, period]`)<br>
☐ All mutation paths มี idempotencyKey<br>
☐ Outbox pattern: GL posting ไม่อยู่ใน application transaction เดียวกัน<br>
☐ RBAC: `asset:dispose` / `asset:impair` / `asset:revalue` ต้องผ่าน workflow approval (WU-205)<br>
☐ Per-category restriction: predicate บน `categoryId`<br>
☐ Audit trail ครบทุก event ตาม §6.1<br>
☐ `npm run typecheck` pass (ไม่มี error ใหม่)<br>
☐ Contract tests (4 depreciation methods + property-based) pass<br>
☐ E2E lifecycle test pass (acquire → 12 months → dispose → GL reconcile)

### 8.3 Thai RD Asset Register Report (พรบ.บัญชี §17)

⚠ VERIFY: ตรวจสอบรูปแบบรายงานกับ compliance-officer subprompt หรือ ป.พ.พ. §17 ก่อน implement

รายงานต้องแสดง:
- รหัสทรัพย์สิน, ชื่อทรัพย์สิน, ประเภท
- วันที่ได้มา, ราคาทุน (THB)
- วิธีคิดค่าเสื่อมราคา, อายุการใช้งาน, อัตราค่าเสื่อม (% ต่อปี)
- ค่าเสื่อมราคาสะสมต้นปี, ค่าเสื่อมงวด, ค่าเสื่อมสะสมปลายงวด
- มูลค่าตามบัญชีสุทธิ (Net Book Value)
- หมายเหตุ (dispose/impair)

Endpoint: `GET /api/asset/reports/rd-register?companyId=&period=&format=json|xlsx`

### 8.4 Month-End Close Checklist

```
1. ล็อค period ป้องกันรายการใหม่ (PostingPeriod → CLOSING)
2. รัน DepreciationRunner.run(period, companyId) — ตรวจ dryRun ก่อน
3. รัน LeaseAccrualService.amortize(period) (ถ้ามี ROU assets)
4. ตรวจ outbox: ทุก GL_POST_REQUEST status=PROCESSED (ไม่มี PENDING ค้าง)
5. สร้าง asset register report → review กับ team
6. Reconcile: GL trial balance (Asset accounts) ตรงกับ AssetDepreciation.accumulated sum
7. ปิด period → CLOSED
8. เก็บ evidence ใน docs/reports/evidence/asset/{YYYY-MM}/month-close/
```

---

## 9. Open Questions / Decisions Needed

### 9.1 Capitalization Threshold (ต้องการ decision)

**คำถาม**: บันทึกเป็น Asset เริ่มต้นที่ราคาเท่าไร?

**Recommendation**: ฿10,000 ตาม Thai RD guideline (กรมสรรพากร)

⚠ VERIFY: ตรวจสอบว่า RD กำหนด threshold อย่างเป็นทางการหรือเป็นแนวปฏิบัติทั่วไป — ควรอ้างอิง พรบ.บัญชี + กรมสรรพากร ฉบับล่าสุด

รายการต่ำกว่า threshold → บันทึกเป็น Expense ทันที (ไม่สร้าง Asset record); อาจสร้าง "memo item" แยก (ไม่ post GL)

**Owner**: CFO / Finance Director ของ client

### 9.2 Tax Depreciation vs Book Depreciation (ต้องการ decision)

**คำถาม**: Thai Revenue Code อนุญาต method ที่ต่างจาก book depreciation ได้ (เช่น ค่าเสื่อมทางภาษีเร็วกว่า) จะจัดการอย่างไร?

**Recommendation**:
- `Asset.depreciationMethod` = book depreciation (post to GL)
- เพิ่ม field `taxDepreciationMethod` + `taxUsefulLifeMonths` แยก (ไม่ post GL)
- คำนวณ tax depreciation แยกใน report สำหรับ ภ.ง.ด.50/51 (เข้า WU-212 e-Tax scope)
- ความแตกต่าง = Temporary difference → Deferred Tax (Phase 3 scope)

⚠ VERIFY: ตรวจสอบประมวลรัษฎากร มาตรา 65 ทวิ + กฎกระทรวง ฉบับที่ 145 (หรือล่าสุด) เรื่ออัตราค่าเสื่อมทางภาษีก่อนนำไปใช้

**Owner**: Tax accountant / compliance-officer agent

### 9.3 Inter-Company Asset Transfer (ต้องการ decision)

**คำถาม**: การโอนทรัพย์สินระหว่างบริษัทใน group ทำได้ไหม และจัดการ GL อย่างไร?

**Recommendation**: Defer ไป Phase 3 — MULTI_COMPANY_DESIGN §4 ระบุ `InterCoTransaction.type=TRANSFER` ไว้แล้ว แต่ implementation ซับซ้อน (elimination + gain/loss on IC transfer)

ถ้าต้องการเร่ง → ทำเป็น manual journal workaround ก่อน + flag ใน UI

**Owner**: architect + product owner

### 9.4 IFRS 16 Scope (ต้องการ decision)

**คำถาม**: IFRS 16 sub-feature มี scope กว้างมาก — ควรทำ full IFRS 16 (lease modification, sublease, sale-and-leaseback) หรือ basic only?

**Recommendation**: WU-211 ทำ basic only (initial recognition + monthly amortization + simple termination). Full IFRS 16 → แยกเป็น WU ใหม่ใน Phase 3

⚠ VERIFY: LeaseAccrualService.amortize ใช้ effective interest method — ตรวจสอบ calculation กับ IFRS 16 IE8 example ก่อน implement

**Owner**: technical lead + IFRS consultant (ถ้ามี)

### 9.5 Declining Balance Rate

⚠ VERIFY: `DECLINING_BALANCE` — ระบบใช้ double-declining (2/life) หรือ 1.5× หรือ อัตราที่ user กำหนด? ต้องกำหนดก่อน implement เพื่อให้ test cases ถูกต้อง

### 9.6 Small Items Below Capitalization Threshold

รายการต่ำกว่า threshold (เช่น เครื่องคิดเลข, เก้าอี้ราคาถูก) → บันทึกเป็น Expense ผ่าน AP ปกติ ไม่สร้าง Asset record. ถ้า client ต้องการ track inventory ของ small items → ใช้ WMS module (ไม่ใช่ Fixed Asset).

---

## References

- **Cross-references**: [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md) · [MULTI_COMPANY_DESIGN](./MULTI_COMPANY_DESIGN.th.md) · [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md)
- **Standards**: IAS 16 (Property, Plant & Equipment) · IAS 36 (Impairment) · IFRS 5 (Held for Sale) · IFRS 16 (Leases) · TFAC TFRS for PAEs/NPAEs
- **Thai regulations**: พรบ.บัญชี พ.ศ.2543 §17 · ประมวลรัษฎากร มาตรา 65 ทวิ · กฎกระทรวง ฉบับที่ 145
- **Source research**: `docs/reports/research/2026-05-15-erp-market-deep-dive.th.md` §3.1 (SAP Universal Journal) + §8 (WU yaml)
- **WU**: WU-211 (implementation) · WU-203 (AR/AP — depends_on) · WU-205 (Workflow — approval hooks) · WU-212 (e-Tax — tax deprec report)
- **ADR**: `docs/reports/decisions/ARCHITECTURE_DECISION_2026-05.md` (dual-track service layer)
- **Outbox schema**: `docs/schemas/outbox_event.schema.json`

---

> **Version**: v1.0.0 · **Date**: 2026-05-16 · **Status**: draft (review pending)
> **Author**: erp-module-architect · **Do NOT implement until WU-211 claimed via `scripts/claim.ts acquire`**
