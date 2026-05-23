# BANK_REC_SPEC (TH) — Prompt เสริม

**v1.0.0** (2026-05-16) · **🟡 SPEC** (P2 — Batch H; gated by WU-207 AP) · **Parent**: [MASTER §2 + §11](../../MASTER_PROMPT.th.md) · **Related**: [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md) · [POS_SPEC](./POS_SPEC.th.md) · [ETAX_SPEC](./ETAX_SPEC.th.md) · [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md)

> **Status**: draft (review pending) · **Source**: `docs/reports/research/2026-05-15-erp-market-deep-dive.th.md` §4.2.2 (Embedded fintech trend) + WU-311 acceptance criteria + autonomous v1 scope decision 2026-05-16

---

## 1. วัตถุประสงค์

Bank Reconciliation + PromptPay Payment Rail module รองรับ:

- **Bank Statement Reconciliation**: นำเข้า bank statement → จับคู่อัตโนมัติกับ GL cash account (AP payment, AR receipt, ค่าธรรมเนียมธนาคาร) → รายงาน Reconciliation + เสนอ Variance Journal Entry
- **Import Formats (v1)**: CSV (generic + bank-specific column mapping), MT940 (SWIFT standard), iBank XML (Bangkok Bank proprietary)
- **PromptPay Outbound Payment Rail**: รัน AP payment batch → สร้าง PromptPay request → ส่งไปยัง 1 ธนาคาร (TBD — ดู §12) → track status → อัปเดต AP

**ถ้าไม่มี**: ทีมบัญชีต้อง reconcile bank statement ด้วย spreadsheet นอกระบบ → ใช้เวลาหลายชั่วโมงต่อเดือน + error-prone + ไม่มี audit trail → ผ่าน Gate 1 Finance ไม่ได้

### 1.1 Scope v1

| ในขอบเขต (v1) | นอกขอบเขต (defer) |
|---|---|
| Manual import CSV / MT940 / iBank XML | Real-time bank API feed (v2 — ต้องเลือกธนาคารก่อน) |
| Auto-match ด้วย reference + amount + date tolerance | Multi-bank simultaneous API (v2) |
| Manual review queue สำหรับ unmatched | SWIFT MT103 outbound (international wire — v3) |
| Variance Journal Proposal → GL | Cheque processing (ไทยเปลี่ยนมา e-payment; defer indefinitely) |
| PromptPay outbound: 1 ธนาคาร (TBD) | Multi-currency bank account (defer Phase 4) |
| AR receipt matching | Fraud detection ML (ใช้ z-score alert เบื้องต้น; full ML v3) |
| AP payment matching | Real-time bank balance inquiry API |
| Reconciliation period lock | Card payment rail (ดู POS_SPEC — PCI-DSS scope) |
| 5 pre-built CSV column mappings (BBL/KBANK/SCB/KTB/TMB) + custom | Custom formula-based matching |

**Scope decision (autonomous 2026-05-16)**: v1 ใช้ manual import เพราะ API ของธนาคารไทยแต่ละแห่งต่างกันมาก (auth method, endpoint, format) — unblock reconciliation flow ก่อน; เลือกธนาคาร PromptPay v1 ก่อน implement API

### 1.2 Relationship ระหว่างโมดูล

```
CSV / MT940 / iBank XML upload
        │
        ▼
BankStatementService.import() ──→ [STATEMENT_IMPORTED] outbox
        │
        ▼
BankMatchEngine.bulkMatch() ──────────────────────────────┐
        │                                                  │
        ├──→ AP (WU-207): AP payment ref match             │
        ├──→ AR (WU-206): AR receipt ref match             │
        └──→ GL_DIRECT: bank fee / interest                │
                                                           ▼
                                              MatchResult (MATCHED/PARTIAL/UNMATCHED)
                                                           │
                                                           ▼
BankReconciliationService.complete() ──→ VarianceJournalService.propose()
        │                                        │
        │                                        ▼
        │                              GL_POST_REQUEST outbox ──→ GL (WU-203)
        │
        └──→ [RECONCILIATION_COMPLETED] outbox ──→ WU-312 CDC (BI ingestion)
                                                ──→ WU-301 BI (aging dashboard)

AP payment run (WU-207)
        │
        ▼
PromptPayOutboundService.submitPayment()
        │
        ├──→ Bank API (TBD: KBANK / SCB / BBL / KTB)
        │         └──→ confirmation → update APPayment.status
        └──→ AuditService (ทุก outbound request)
```

---

## 2. Domain Model

> **Money representation**: `BigInt` (หน่วย satang = THB × 100) ตาม WU-201 decision. ห้ามใช้ `Float` หรือ `Decimal` สำหรับ amount field ทุกตัวใน bank-rec module.
> `companyId` required ทุก model (row-level isolation ตาม MULTI_COMPANY_DESIGN §2).
> sign convention: `amount > 0` = เงินเข้า (credit บัญชีธนาคาร), `amount < 0` = เงินออก (debit บัญชีธนาคาร)

### 2.1 BankAccount

```prisma
model BankAccount {
  id              String        @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String        @db.ObjectId
  accountNumber   String        // เลขที่บัญชีธนาคาร
  bankCode        ThBankCode    // BBL | KBANK | SCB | KTB | TMB | BAY | GSB | BAAC | TTB | LHBANK | CIMBT | TISCO | KIATNAKIN | ICBCT | TBANK
  accountName     String        // ชื่อบัญชี
  accountType     BankAccountType @default(CURRENT)
  currency        String        @default("THB")
  glAccountId     String        @db.ObjectId // link to GL Account (cash/bank account)
  openingBalance  BigInt        @default(0)  // satang — ยอดยกมา
  status          BankAccountStatus @default(ACTIVE)
  // PromptPay config
  promptPayId     String?       // เบอร์โทร 10 หลัก หรือ เลขนิติบุคคล 13 หลัก
  promptPayType   PromptPayIdType? // PHONE | NID13 | TAX_ID
  // Bank API credentials (encrypted at rest — ห้าม log)
  bankApiConfigId String?       @db.ObjectId // ref to BankApiConfig (vault)
  createdAt       DateTime      @default(now())
  updatedAt       DateTime      @updatedAt
  createdBy       String        @db.ObjectId
  updatedBy       String        @db.ObjectId

  statements      BankStatement[]
  reconciliations BankReconciliation[]

  @@unique([companyId, accountNumber, bankCode])
  @@index([companyId, status])
  @@index([glAccountId])
}

enum ThBankCode {
  BBL    // ธนาคารกรุงเทพ
  KBANK  // ธนาคารกสิกรไทย
  SCB    // ธนาคารไทยพาณิชย์
  KTB    // ธนาคารกรุงไทย
  TMB    // ธนาคารทหารไทยธนชาต (TTB)
  TTB    // ธนาคารทหารไทยธนชาต
  BAY    // ธนาคารกรุงศรีอยุธยา
  GSB    // ธนาคารออมสิน
  BAAC   // ธกส.
  LHBANK // ธนาคารแลนด์ แอนด์ เฮ้าส์
  CIMBT  // ธนาคาร ซีไอเอ็มบี ไทย
  TISCO  // ธนาคารทิสโก้
  KIATNAKIN // ธนาคารเกียรตินาคินภัทร
  ICBCT  // ธนาคารไอซีบีซี (ไทย)
  TBANK  // ธนาคารธนชาต (legacy — ควบรวม TTB แล้ว)
  OTHER
}

enum BankAccountType { CURRENT SAVINGS FIXED_DEPOSIT }
enum BankAccountStatus { ACTIVE INACTIVE CLOSED }
enum PromptPayIdType { PHONE NID13 TAX_ID }
```

### 2.2 BankStatement

```prisma
model BankStatement {
  id              String        @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String        @db.ObjectId
  accountId       String        @db.ObjectId
  account         BankAccount   @relation(fields: [accountId], references: [id])
  statementDate   DateTime      // วันที่ของ statement (หรือ end date ของ period)
  periodStart     DateTime
  periodEnd       DateTime
  openingBalance  BigInt        // satang — ยอดยกมาตาม bank statement
  closingBalance  BigInt        // satang — ยอดยกไปตาม bank statement
  transactionCount Int
  importedAt      DateTime      @default(now())
  importedBy      String        @db.ObjectId
  source          StatementSource
  fileName        String?       // ชื่อไฟล์ต้นฉบับ
  fileHash        String?       // SHA-256 ของไฟล์ (ป้องกัน import ซ้ำ)
  rowsTotal       Int           @default(0)
  rowsImported    Int           @default(0)
  rowsSkipped     Int           @default(0) // duplicate / invalid
  notes           String?
  // Column mapping สำหรับ CSV
  csvMappingName  String?       // เช่น "KBANK_STANDARD" หรือ "CUSTOM"
  csvMappingConfig Json?        // { dateCol: 0, descCol: 1, debitCol: 2, creditCol: 3, balanceCol: 4 }
  status          StatementImportStatus @default(COMPLETE)

  transactions    BankTransaction[]

  @@unique([companyId, accountId, fileHash]) // กัน import ซ้ำ
  @@index([companyId, accountId, statementDate])
}

enum StatementSource {
  CSV
  MT940
  IBANK_XML  // Bangkok Bank iBank XML
  MANUAL     // กรอกมือ (บางรายการ)
}

enum StatementImportStatus {
  PROCESSING
  COMPLETE
  FAILED
  PARTIAL   // import บางส่วน — ส่วนที่เหลือ error
}
```

### 2.3 BankTransaction

```prisma
model BankTransaction {
  id              String        @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String        @db.ObjectId
  statementId     String        @db.ObjectId
  statement       BankStatement @relation(fields: [statementId], references: [id])
  accountId       String        @db.ObjectId
  transactionDate DateTime      // วันที่ธุรกรรม
  valueDate       DateTime      // วันที่มีผล (value date — อาจต่างจาก transactionDate)
  amount          BigInt        // satang; >0 = เงินเข้า, <0 = เงินออก
  description     String        // รายละเอียดจาก bank statement
  reference       String?       // reference number จากธนาคาร
  balance         BigInt        // satang — ยอดหลังธุรกรรมนี้
  externalId      String?       // bank's own transaction ID (ถ้ามี)
  // Match status
  matchStatus     MatchStatus   @default(UNMATCHED)
  matchedToType   MatchedToType?
  matchedToId     String?       @db.ObjectId // AR receipt ID / AP payment ID / JE ID
  matchedAt       DateTime?
  matchedBy       String?       @db.ObjectId // userId หรือ "SYSTEM" (auto-match)
  matchConfidence Int?          // 0-100 — confidence score (Tier 2/3 เท่านั้น)
  matchRuleId     String?       @db.ObjectId // MatchRule ที่ใช้
  reviewNote      String?       // หมายเหตุผู้ review (manual match)
  // Idempotency
  idempotencyKey  String        @unique // "{statementId}-{externalId}" หรือ "{statementId}-{rowIndex}"
  createdAt       DateTime      @default(now())
  updatedAt       DateTime      @updatedAt

  @@index([companyId, accountId, matchStatus])
  @@index([companyId, accountId, transactionDate])
  @@index([reference])
  @@index([externalId])
}

enum MatchStatus {
  UNMATCHED   // ยังไม่ได้จับคู่
  MATCHED     // จับคู่สมบูรณ์
  PARTIAL     // จับคู่บางส่วน (เช่น เงินเข้าเป็นหลายรายการ)
  IGNORED     // ผู้ใช้ mark ว่าไม่ต้องจับคู่ (เช่น transfer ระหว่างบัญชี)
}

enum MatchedToType {
  AR_RECEIPT   // ลูกหนี้ชำระ
  AP_PAYMENT   // ชำระเจ้าหนี้
  GL_DIRECT    // journal โดยตรง (เช่น ค่าธรรมเนียม, ดอกเบี้ย)
  BANK_FEE     // ค่าธรรมเนียมธนาคาร (sub-type of GL_DIRECT)
  INTERBANK    // โอนระหว่างบัญชีตัวเอง
}
```

### 2.4 BankReconciliation

```prisma
model BankReconciliation {
  id                String        @id @default(auto()) @map("_id") @db.ObjectId
  companyId         String        @db.ObjectId
  accountId         String        @db.ObjectId
  account           BankAccount   @relation(fields: [accountId], references: [id])
  period            String        // "2026-05" (YYYY-MM)
  reconciliationDate DateTime
  // Balances
  glBalance         BigInt        // satang — ยอดตาม GL ณ วันที่ reconcile
  bankBalance       BigInt        // satang — ยอดตาม bank statement
  variance          BigInt        // satang — (bankBalance - glBalance); 0 = complete
  // Outstanding items
  outstandingDeposits  BigInt     @default(0) // satang — เงินฝากค้าง (GL มี, bank ยังไม่โชว์)
  outstandingCheques   BigInt     @default(0) // satang — เช็คค้าง (ออกไปแล้ว, ยังไม่หัก)
  bankErrorsNet        BigInt     @default(0) // satang — ข้อผิดพลาดของธนาคาร
  glErrorsNet          BigInt     @default(0) // satang — ข้อผิดพลาดใน GL
  // Status
  status            ReconciliationStatus @default(DRAFT)
  reconciledBy      String?       @db.ObjectId
  reconciledAt      DateTime?
  lockedBy          String?       @db.ObjectId
  lockedAt          DateTime?
  notes             String?
  // Variance journal (ถ้า propose)
  varianceJournalId String?       @db.ObjectId // JournalEntry ID ที่เสนอ
  // Audit
  createdAt         DateTime      @default(now())
  updatedAt         DateTime      @updatedAt
  createdBy         String        @db.ObjectId
  updatedBy         String        @db.ObjectId
  version           Int           @default(0)

  @@unique([companyId, accountId, period]) // 1 บัญชี 1 งวด = 1 reconciliation
  @@index([companyId, status])
}

enum ReconciliationStatus {
  DRAFT       // กำลังทำ
  RECONCILED  // variance = 0 (หรือ < threshold + approved)
  LOCKED      // ล็อค — ป้องกัน back-date
}
```

### 2.5 MatchRule

```prisma
model MatchRule {
  id              String        @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String        @db.ObjectId
  name            String
  description     String?
  priority        Int           // 1 = highest; ใช้ sort order
  matchType       MatchRuleType
  // Tolerances
  amountToleranceBps    Int     @default(0)   // basis points เช่น 100 = 1%
  dateTolerance         Int     @default(3)   // วัน เช่น ±3 วัน
  // Fuzzy match config
  descriptionPattern    String? // regex หรือ keyword เช่น "KBANK FEE"
  minConfidenceScore    Int     @default(70)  // 0-100; ต่ำกว่านี้ = manual review
  // Scope
  matchedToType         MatchedToType? // null = apply ทุก type
  bankCode              ThBankCode?    // null = apply ทุกธนาคาร
  enabled               Boolean       @default(true)
  createdAt             DateTime      @default(now())
  updatedAt             DateTime      @updatedAt
  createdBy             String        @db.ObjectId

  @@index([companyId, priority, enabled])
}

enum MatchRuleType {
  REFERENCE_EXACT   // Tier 1: reference ตรงทุกตัว
  AMOUNT_DATE       // Tier 2: amount + date ใน tolerance
  FUZZY_DESC        // Tier 3: description LIKE / regex
}
```

### 2.6 PromptPayOutboundRequest

```prisma
model PromptPayOutboundRequest {
  id              String        @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String        @db.ObjectId
  apPaymentId     String        @db.ObjectId // AP payment ที่สั่งจ่าย (WU-207)
  bankAccountId   String        @db.ObjectId // บัญชีธนาคารผู้จ่าย
  // ข้อมูลผู้รับ
  beneficiaryPromptPayId   String  // เบอร์โทรหรือเลขประจำตัว 13 หลักของผู้รับ
  beneficiaryPromptPayType PromptPayIdType
  beneficiaryName String        // ชื่อผู้รับ (แสดงบน confirmation)
  // ยอดเงิน
  amount          BigInt        // satang
  reference       String        // reference ที่ส่งไปธนาคาร (AP payment no.)
  // สถานะ
  status          PromptPayStatus @default(PENDING)
  bankReference   String?       // reference ที่ธนาคารส่งกลับ
  bankConfirmedAt DateTime?
  failureReason   String?
  retryCount      Int           @default(0)
  lastRetryAt     DateTime?
  // Approval (สำหรับยอด > 100,000 บาท)
  requiresApproval Boolean      @default(false)
  approvedBy      String?       @db.ObjectId
  approvedAt      DateTime?
  // Idempotency
  idempotencyKey  String        @unique // "PP-{apPaymentId}-{attempt}"
  createdAt       DateTime      @default(now())
  updatedAt       DateTime      @updatedAt
  createdBy       String        @db.ObjectId

  @@index([companyId, status])
  @@index([apPaymentId])
  @@index([bankReference])
}

enum PromptPayStatus {
  PENDING           // รอส่ง / รออนุมัติ
  SUBMITTED         // ส่งไปธนาคารแล้ว รอ confirm
  CONFIRMED         // ธนาคาร confirm สำเร็จ
  FAILED            // ล้มเหลว (ดู failureReason)
  CANCELLED         // ยกเลิกโดยผู้ใช้ก่อนส่ง
  MANUAL_FALLBACK   // ใช้ manual transfer แทน
}
```

---

## 3. Service Contracts

> ไฟล์: `service/bank-rec/` (ตาม WU-311 artefact + dual-track decision — Phase 3 modules อยู่ที่ `service/<module>/`)

### 3.1 BankStatementService

```typescript
// service/bank-rec/bankStatementService.ts

export interface ImportStatementInput {
  companyId: string;
  accountId: string;
  importedBy: string;         // userId
  source: "CSV" | "MT940" | "IBANK_XML";
  fileBuffer: Buffer;
  fileName: string;
  // CSV เท่านั้น
  csvMappingName?: string;    // "BBL" | "KBANK" | "SCB" | "KTB" | "TMB" | "CUSTOM"
  csvMappingConfig?: CsvColumnMapping;
}

export interface CsvColumnMapping {
  dateCol: number;            // column index (0-based)
  descCol: number;
  debitCol?: number;          // ถ้าไม่มีให้ใช้ amountCol
  creditCol?: number;         // ถ้าไม่มีให้ใช้ amountCol
  amountCol?: number;         // signed amount (+ = credit, - = debit)
  balanceCol?: number;
  refCol?: number;
  valueDataCol?: number;
  dateFormat: string;         // เช่น "DD/MM/YYYY", "YYYY-MM-DD"
  headerRows: number;         // จำนวน header rows ที่ skip
  encoding: "UTF-8" | "TIS-620" | "CP874"; // ธนาคารไทยบางแห่งใช้ TIS-620
}

export interface ImportResult {
  statementId: string;
  accountId: string;
  rowsTotal: number;
  rowsImported: number;
  rowsSkipped: number;
  openingBalance: bigint;
  closingBalance: bigint;
  autoMatchSummary: BulkMatchSummary; // auto-match ทันทีหลัง import
  warnings: string[];
}

export interface BankStatementService {
  // import: parse + persist; fileHash check → reject ถ้า import ซ้ำ
  import(input: ImportStatementInput): Promise<ImportResult>;
  // preview: parse ไม่ persist (สำหรับ wizard step 3)
  preview(input: Omit<ImportStatementInput, "importedBy">): Promise<PreviewResult>;
  getStatement(statementId: string, companyId: string): Promise<StatementDetail | null>;
  listStatements(companyId: string, accountId: string, opts?: ListOpts): Promise<StatementDetail[]>;
  deleteStatement(statementId: string, companyId: string, deletedBy: string): Promise<void>;
}

export interface PreviewResult {
  detectedFormat: "CSV" | "MT940" | "IBANK_XML";
  detectedMapping?: string;   // ชื่อ mapping ที่ auto-detect ได้ (เช่น "KBANK")
  sampleRows: ParsedRow[];    // แสดงตัวอย่าง 5 แถวแรก
  warnings: string[];
}

export interface ParsedRow {
  rowIndex: number;
  transactionDate: Date;
  valueDate: Date;
  description: string;
  reference?: string;
  amount: bigint;             // satang; signed
  balance?: bigint;
}
```

### 3.2 BankMatchEngine

```typescript
// service/bank-rec/bankMatchEngine.ts

export interface MatchCandidate {
  type: MatchedToType;
  id: string;                 // AP payment ID / AR receipt ID / JE ID
  amount: bigint;
  date: Date;
  reference?: string;
  description?: string;
}

export interface MatchResult {
  transactionId: string;
  status: MatchStatus;
  matchedToType?: MatchedToType;
  matchedToId?: string;
  confidence: number;         // 0-100
  ruleId?: string;
  tier: 1 | 2 | 3 | null;    // tier ที่ match สำเร็จ
}

export interface BulkMatchSummary {
  total: number;
  matched: number;
  partial: number;
  unmatched: number;
  ignored: number;
  autoMatchRate: number;      // 0-1
  durationMs: number;
}

export interface BankMatchEngine {
  // match: ลอง match 1 transaction; candidateIds = null → query ทั้งหมด
  match(
    transactionId: string,
    companyId: string,
    candidateIds?: string[]
  ): Promise<MatchResult>;

  // bulkMatch: auto-match ทุก UNMATCHED ใน statement
  bulkMatch(statementId: string, companyId: string): Promise<BulkMatchSummary>;

  // confirmMatch: ผู้ใช้ confirm suggestion จาก Tier 2/3
  confirmMatch(
    transactionId: string,
    companyId: string,
    matchedToType: MatchedToType,
    matchedToId: string,
    reviewNote: string,
    reviewedBy: string
  ): Promise<MatchResult>;

  // ignoreTransaction: mark IGNORED (โอนระหว่างบัญชีเอง ฯลฯ)
  ignoreTransaction(
    transactionId: string,
    companyId: string,
    note: string,
    by: string
  ): Promise<void>;

  // unmatch: เปลี่ยน MATCHED → UNMATCHED (ถ้าต้องแก้ไข)
  unmatch(transactionId: string, companyId: string, by: string): Promise<void>;
}
```

### 3.3 BankReconciliationService

```typescript
// service/bank-rec/bankReconciliationService.ts

export interface StartReconciliationInput {
  companyId: string;
  accountId: string;
  period: string;             // "2026-05"
  startedBy: string;
}

export interface SaveReconciliationInput {
  reconciliationId: string;
  companyId: string;
  notes?: string;
  outstandingDeposits?: bigint;
  outstandingCheques?: bigint;
  bankErrorsNet?: bigint;
  glErrorsNet?: bigint;
  updatedBy: string;
}

export interface CompleteReconciliationInput {
  reconciliationId: string;
  companyId: string;
  reconciledBy: string;
  // ถ้า variance > 0 → ต้อง propose variance JE
  proposeVarianceJe?: boolean;
  varianceJeReason?: string;
}

export interface ReconciliationResult {
  reconciliationId: string;
  period: string;
  glBalance: bigint;
  bankBalance: bigint;
  variance: bigint;
  status: ReconciliationStatus;
  varianceJournalId?: string;
  unmatchedCount: number;
  summary: ReconciliationSummary;
}

export interface ReconciliationSummary {
  totalTransactions: number;
  matched: number;
  unmatched: number;
  ignored: number;
  bankFeesIdentified: bigint;
  interestIncomeIdentified: bigint;
  unknownDebits: bigint;
  unknownCredits: bigint;
}

export interface BankReconciliationService {
  start(input: StartReconciliationInput): Promise<ReconciliationResult>;
  save(input: SaveReconciliationInput): Promise<ReconciliationResult>;
  complete(input: CompleteReconciliationInput): Promise<ReconciliationResult>;
  // lock: ป้องกัน back-date; ต้องมี bankrec:manager
  lock(reconciliationId: string, companyId: string, lockedBy: string): Promise<void>;
  getReconciliation(id: string, companyId: string): Promise<ReconciliationResult | null>;
  listUnmatched(accountId: string, companyId: string): Promise<BankTransaction[]>;
}
```

### 3.4 VarianceJournalService

```typescript
// service/bank-rec/varianceJournalService.ts

export type VarianceReason =
  | "BANK_FEE"
  | "INTEREST_INCOME"
  | "NSF_RETURNED_CHEQUE"  // เช็คคืน
  | "BANK_ERROR"
  | "GL_ERROR"
  | "UNKNOWN_DEBIT"
  | "UNKNOWN_CREDIT";

export interface ProposeVarianceJeInput {
  companyId: string;
  reconciliationId: string;
  transactionId: string;      // bank transaction ต้นทาง
  amount: bigint;             // satang; signed (ตาม convention)
  reason: VarianceReason;
  description: string;
  proposedBy: string;
  // GL accounts (ใช้ default จาก config ถ้าไม่ระบุ)
  debitAccountId?: string;
  creditAccountId?: string;
}

export interface ProposedJournalEntry {
  proposalId: string;
  journalEntry: {
    description: string;
    lines: { accountId: string; debit: bigint; credit: bigint; description: string }[];
  };
  estimatedImpact: string;    // human-readable e.g. "DR ค่าธรรมเนียมธนาคาร 500 / CR บัญชีธนาคาร 500"
  requiresApproval: boolean;  // true ถ้า amount > threshold
}

export interface VarianceJournalService {
  // propose: สร้าง JE draft ที่ส่งไปยัง GL (ไม่ post ทันที)
  propose(input: ProposeVarianceJeInput): Promise<ProposedJournalEntry>;
  // submit: ส่ง proposed JE ไปยัง GL outbox (post)
  submit(proposalId: string, companyId: string, submittedBy: string): Promise<string>; // returns JE ID
  // suggestAccounts: แนะนำ GL accounts ตาม reason
  suggestAccounts(reason: VarianceReason, companyId: string): Promise<{
    debitAccountId: string;
    creditAccountId: string;
    accountCodes: { debit: string; credit: string };
  }>;
}
```

### 3.5 PromptPayOutboundService

> ⚠ VERIFY: Endpoint URL, auth method (OAuth2 / API Key / mTLS), และ request/response schema ของแต่ละธนาคารต้องตรวจสอบจากเอกสาร vendor โดยตรง — ไม่สามารถ hardcode ใน spec นี้ได้ (LOW confidence ต่อ per-bank API quirks)

```typescript
// service/bank-rec/promptPayOutboundService.ts

export interface SubmitPaymentInput {
  companyId: string;
  apPaymentId: string;
  bankAccountId: string;
  // ข้อมูลผู้รับ (มาจาก Vendor master — WU-207)
  beneficiaryPromptPayId: string;
  beneficiaryPromptPayType: PromptPayIdType;
  beneficiaryName: string;
  amount: bigint;             // satang
  reference: string;          // AP payment no.
  idempotencyKey: string;     // "PP-{apPaymentId}"
  submittedBy: string;
}

export interface PromptPayRequest {
  requestId: string;          // PromptPayOutboundRequest ID
  bankReference?: string;     // reference ที่ธนาคารให้กลับมา
  status: PromptPayStatus;
  estimatedCompletionTime?: Date;
}

export interface PollStatusInput {
  requestId: string;
  companyId: string;
}

export interface PromptPayOutboundService {
  // submitPayment: ส่ง PromptPay request ไปธนาคาร
  // - ถ้า amount > 100,000 THB → status = PENDING (รออนุมัติ)
  // - ถ้า amount <= 100,000 THB → ส่งทันที
  submitPayment(input: SubmitPaymentInput): Promise<PromptPayRequest>;

  // approvePayment: promptpay:approver อนุมัติ (สำหรับ amount > 100,000 THB)
  approvePayment(requestId: string, companyId: string, approvedBy: string): Promise<PromptPayRequest>;

  // pollStatus: ตรวจ status จากธนาคาร (polling-based — ยังไม่มี webhook v1)
  pollStatus(input: PollStatusInput): Promise<PromptPayRequest>;

  // cancelPayment: ยกเลิกก่อนส่ง (PENDING เท่านั้น)
  cancelPayment(requestId: string, companyId: string, cancelledBy: string): Promise<void>;

  // markManualFallback: ใช้ manual transfer แทน → update AP payment status
  markManualFallback(requestId: string, companyId: string, note: string, by: string): Promise<void>;
}
```

---

## 4. Bank Statement Import Formats

### 4.1 CSV Import

**Pre-built mappings (5 ธนาคาร + 1 custom)**:

| Mapping Name | ธนาคาร | Date Format | Encoding | หมายเหตุ |
|---|---|---|---|---|
| `BBL_STANDARD` | ธนาคารกรุงเทพ | DD/MM/YYYY | TIS-620 | 2 cols debit/credit แยก |
| `KBANK_STANDARD` | ธนาคารกสิกรไทย | DD/MM/YYYY | TIS-620 | 2 cols debit/credit แยก |
| `SCB_STANDARD` | ธนาคารไทยพาณิชย์ | DD/MM/YYYY | UTF-8 | signed amount col เดียว |
| `KTB_STANDARD` | ธนาคารกรุงไทย | DD/MM/YYYY | TIS-620 | 2 cols debit/credit แยก |
| `TMB_STANDARD` | ธนาคารทหารไทยธนชาต | DD/MM/YYYY | UTF-8 | signed amount col เดียว |
| `CUSTOM` | กำหนดเอง | configurable | configurable | ผู้ใช้ map column เอง |

> ⚠ VERIFY: column layout จริงของ CSV export แต่ละธนาคาร — format อาจเปลี่ยนตาม version ของ internet banking แต่ละธนาคาร ต้องทดสอบกับ sample file จริงก่อน implement

**Import Wizard (5 steps)**:

```
Step 1: อัปโหลดไฟล์ (drag-and-drop / file picker)
        │
        ▼
Step 2: Auto-detect format (CSV / MT940 / iBank XML)
        │   ─── ถ้า CSV → detect encoding (TIS-620 / UTF-8)
        │   ─── ถ้า MT940 → parse header tag :20:
        │   ─── ถ้า iBank XML → validate root element <BankStatement>
        ▼
Step 3: Preview 5 แถวแรก (parsed) — ผู้ใช้ตรวจสอบ
        │
        ▼
Step 4: Confirm/Adjust column mapping (CSV เท่านั้น)
        │   ─── แสดง mapping name ที่ detect ได้
        │   ─── ให้ผู้ใช้ override ถ้าไม่ถูกต้อง
        ▼
Step 5: Confirm import → persist → run auto-match → show summary
```

### 4.2 MT940 Format

**SWIFT MT940** — Customer Statement Message มาตรฐาน BIC/SWIFT:

```
:20:<reference>               // Transaction Reference Number
:25:<account number>          // Account Identification
:28C:<sequence>               // Statement Number / Sequence Number
:60F:<D|C><date><currency><amount>  // Opening Balance
:61:<value date><entry date><D|C><amount><transaction type><reference>  // Statement Line
:86:<additional information>  // Information to Account Owner (description)
:62F:<D|C><date><currency><amount>  // Closing Balance
```

> ⚠ VERIFY: MT940 parser library — ต้องเลือกระหว่าง `mt940-js` และ `mt940-parser` (npm); ตรวจสอบ: (1) GitHub stars ≥ 100, (2) อัปเดตใน 12 เดือนที่ผ่านมา, (3) ไม่มี known CVE จาก `npm audit`; ถ้าไม่มี library ที่เหมาะสม → implement parser เองตาม SWIFT MT940 spec (straightforward text parsing)

### 4.3 iBank XML Format (Bangkok Bank)

```xml
<!-- ตัวอย่าง structure — ⚠ VERIFY: ตรวจสอบ schema จริงจาก BBL iBank documentation -->
<BankStatement>
  <AccountNumber>xxx-x-xxxxx-x</AccountNumber>
  <StatementDate>20260501</StatementDate>
  <OpeningBalance>1000000</OpeningBalance>  <!-- หน่วย: บาท (float) — ต้องแปลงเป็น satang -->
  <Transactions>
    <Transaction>
      <TxDate>20260502</TxDate>
      <ValueDate>20260502</ValueDate>
      <Description>TRANSFER FROM XYZ</Description>
      <Reference>REF001</Reference>
      <Debit></Debit>
      <Credit>50000.00</Credit>
      <Balance>1050000.00</Balance>
    </Transaction>
  </Transactions>
  <ClosingBalance>1050000.00</ClosingBalance>
</BankStatement>
```

> ⚠ VERIFY: XML schema จริงจาก BBL iBank — structure อาจต่างจากตัวอย่างข้างต้น

---

## 5. Match Engine (3 Tiers)

### 5.1 Architecture

```
BankTransaction (UNMATCHED)
        │
        ▼
┌──────────────────────────────────────────┐
│  Tier 1: REFERENCE_EXACT                 │
│  bank.reference == AP/AR.paymentRef      │
│  → confidence = 100                      │
│  → AUTO-MATCH (ไม่ต้องรอ review)          │
└──────────────────────────────────────────┘
        │ ถ้า no match
        ▼
┌──────────────────────────────────────────┐
│  Tier 2: AMOUNT_DATE                     │
│  |bank.amount - candidate.amount| <= tol │
│  |bank.date - candidate.date| <= ±N days │
│  → confidence = 75–95 (ขึ้นกับ tolerance) │
│  → SUGGEST (ผู้ใช้ confirm)               │
└──────────────────────────────────────────┘
        │ ถ้า no match
        ▼
┌──────────────────────────────────────────┐
│  Tier 3: FUZZY_DESC                      │
│  bank.description LIKE vendor/customer name│
│  Levenshtein distance หรือ keyword match │
│  → confidence = 50–74                    │
│  → SUGGEST with low confidence badge     │
└──────────────────────────────────────────┘
        │ ถ้า no match
        ▼
Manual Review Queue (bankrec:reviewer)
```

### 5.2 Confidence Score Rules

| Tier | เงื่อนไข | Confidence |
|---|---|---|
| 1 | reference ตรงทุกตัว + amount ตรง | 100 |
| 1 | reference ตรงทุกตัว + amount ต่าง < 1% | 95 |
| 2 | amount ตรง + date ต่าง 0 วัน | 92 |
| 2 | amount ตรง + date ต่าง 1-2 วัน | 85 |
| 2 | amount ต่าง < 1% + date ต่าง 0-3 วัน | 78 |
| 3 | description LIKE vendor name + amount ต่าง < 5% | 70 |
| 3 | description fuzzy match score > 0.8 | 65 |
| 3 | ต่ำกว่า threshold | แสดงใน queue แต่ไม่ suggest |

**auto-match threshold**: confidence >= 95 → MATCHED อัตโนมัติ; 70-94 → SUGGEST; < 70 → unmatched queue

**accuracy target**: 85% auto-match rate สำหรับ real-world data หลัง rule tuning (MEDIUM confidence — ขึ้นกับคุณภาพ reference ใน AP/AR)

### 5.3 Bank-specific Rule Overrides

Match rules configurable per `bankCode` + `MatchRuleType`:

```typescript
// ตัวอย่าง: KTB reference format แตกต่าง → ใช้ Tier 2 ก่อน
const ktbOverride: Partial<MatchRule> = {
  bankCode: "KTB",
  matchType: "REFERENCE_EXACT",
  descriptionPattern: "^REF\\d{10}$", // KTB ref format (⚠ VERIFY)
  priority: 1,
};
```

### 5.4 Variance Auto-Proposal

เมื่อ BankTransaction ไม่ match หลัง Tier 3 → ระบบตรวจสอบ pattern:

| Pattern (description keyword) | Auto-propose |
|---|---|
| "FEE", "CHARGE", "ค่าธรรมเนียม" | `BANK_FEE` → DR ค่าธรรมเนียมธนาคาร / CR บัญชีธนาคาร |
| "INTEREST", "ดอกเบี้ย" | `INTEREST_INCOME` → DR บัญชีธนาคาร / CR รายได้ดอกเบี้ย |
| "RETURNED", "เช็คคืน", "NSF" | `NSF_RETURNED_CHEQUE` → flag สำหรับ review |
| อื่นๆ | `UNKNOWN_DEBIT` หรือ `UNKNOWN_CREDIT` → manual investigate |

---

## 6. Variance Handling

### 6.1 การจัดการ Variance ที่พบบ่อย

| ประเภท | สาเหตุทั่วไป | การจัดการ |
|---|---|---|
| Bank > GL (variance > 0) | ฝากเงินเข้า GL ยังไม่บันทึก / timing difference | ตรวจสอบ outstanding deposits |
| GL > Bank (variance < 0) | ค่าธรรมเนียมยังไม่บันทึก / เช็คยังไม่หัก | ตรวจสอบ outstanding cheques + bank fee |
| Variance < 1,000 THB | อาจเป็น rounding หรือ timing | แจ้งเตือน manager |
| Variance >= 1,000 THB | ต้องการ review ก่อน lock | **บล็อก lock + alert manager** |
| Variance < 0 ขนาดใหญ่ | อาจเป็นการทุจริต | **แจ้งเตือน urgent + ห้าม auto-propose** |

**Alert threshold (configurable per company)**:
```typescript
interface ReconciliationConfig {
  varianceAlertThreshold: bigint;   // satang; default = 100_000 (1,000 THB)
  varianceFraudThreshold: bigint;   // satang; default = 10_000_000 (100,000 THB)
  autoProposeFeeMax: bigint;        // satang; default = 50_000 (500 THB per fee)
}
```

### 6.2 GL Account Defaults สำหรับ Variance JE

| VarianceReason | DR Account | CR Account | Code (TFAC default) |
|---|---|---|---|
| BANK_FEE | ค่าธรรมเนียมธนาคาร (Expense) | บัญชีธนาคาร (Asset) | DR 5xxx / CR 1120 |
| INTEREST_INCOME | บัญชีธนาคาร (Asset) | รายได้ดอกเบี้ย (Revenue) | DR 1120 / CR 4xxx |
| NSF_RETURNED_CHEQUE | ลูกหนี้ค้างชำระ (Asset) | บัญชีธนาคาร (Asset) | DR 1110 / CR 1120 |
| UNKNOWN_DEBIT | พักบัญชีรอตรวจสอบ (Liability) | บัญชีธนาคาร (Asset) | DR 2xxx / CR 1120 |
| UNKNOWN_CREDIT | บัญชีธนาคาร (Asset) | พักบัญชีรอตรวจสอบ (Liability) | DR 1120 / CR 2xxx |

> หมายเหตุ: account code จริงขึ้นกับ CoA ของแต่ละบริษัท — ใช้ `suggestAccounts()` เพื่อ lookup

---

## 7. PromptPay Outbound Rail (v1)

### 7.1 Flow

```
AP Payment Run (WU-207)
[user marks invoices → AP batch]
        │
        ▼
PromptPayOutboundService.submitPayment()
        │
        ├── amount > 100,000 THB → status: PENDING (รออนุมัติ promptpay:approver)
        │                               │
        │                               ▼
        │                   approvePayment() → ส่งต่อไปธนาคาร
        │
        ├── amount <= 100,000 THB → ส่งตรงไปธนาคาร
        │
        ▼
Bank API Request
        │
        ├── success → bankReference + SUBMITTED
        │       │
        │       └── pollStatus() → CONFIRMED → อัปเดต APPayment.status = PAID
        │
        └── failure → retryCount++ → ถ้า retryCount >= 3 → FAILED
                                → แจ้งเตือน promptpay:initiator
                                → markManualFallback() ถ้าเลือก
```

### 7.2 Bank API Integration (v1 — TBD Bank)

> ⚠ VERIFY (LOW confidence): ข้อมูลต่อไปนี้เป็นข้อมูลโดยประมาณจาก public documentation — ต้องตรวจสอบกับเอกสาร API จริงของธนาคารที่เลือก

**Kasikorn Bank (KBANK) — KBANK Business API**:
- Open Banking portal: `https://apiportal.kasikornbank.com` (⚠ VERIFY: URL จริง)
- Auth: OAuth 2.0 client credentials (⚠ VERIFY: ต้องสมัคร business account)
- PromptPay Outbound endpoint: ยังไม่ยืนยัน — ต้อง consult KBANK Business Relationship Manager
- API key + mTLS certificate (⚠ VERIFY: requirements)

**SCB (Siam Commercial Bank) — SCB Open Banking**:
- Portal: `https://developer.scb.co.th` (⚠ VERIFY)
- Auth: OAuth 2.0 + API key header `x-api-key`
- Funds Transfer API มีใน sandbox (⚠ VERIFY: PromptPay outbound available หรือไม่)

**Bangkok Bank (BBL) — BBL Open API**:
- Portal: `https://www.bangkokbank.com/en/business/open-api` (⚠ VERIFY)
- ธนาคารดั้งเดิม — API coverage อาจต้องผ่าน branch relationship
- iBank XML format สำหรับ import มีอยู่แล้ว (ดู §4.3)

**Krungthai Bank (KTB) — KTB Netbank API**:
- Krungthai NEXT / Promptpay outbound — ต้องสมัคร Corporate Internet Banking
- ⚠ VERIFY: API availability สำหรับ B2B payment instruction

**การตัดสินใจเลือกธนาคาน v1 → ดู §12 Open Questions (ต้องการ human decision)**

### 7.3 Retry + Fallback Policy

```typescript
const PROMPTPAY_RETRY_CONFIG = {
  maxRetries: 3,
  backoffMs: [5_000, 30_000, 120_000], // 5s, 30s, 2m
  timeoutMs: 30_000,                   // per request
  fallbackToManual: true,              // หลัง maxRetries → manual fallback
};
```

**Idempotency**: ส่ง `idempotencyKey` ไปกับทุก request → ถ้า bank ได้รับซ้ำ → return ผลเดิม (กัน double payment)

---

## 8. RBAC

เพิ่ม rules ใน `service/rbac/rbacService.ts`:

| Role | Permission | Resource | หมายเหตุ |
|---|---|---|---|
| `bankrec:operator` | `import` | `bank-statement` | นำเข้า statement + รัน auto-match |
| `bankrec:operator` | `read` | `bank-transaction` | ดูรายการและ match status |
| `bankrec:reviewer` | `review` | `bank-transaction` | confirm/reject match suggestion |
| `bankrec:reviewer` | `propose` | `variance-journal` | เสนอ variance JE (draft เท่านั้น) |
| `bankrec:manager` | `complete` | `bank-reconciliation` | finalize reconciliation |
| `bankrec:manager` | `lock` | `bank-reconciliation` | ล็อค period |
| `bankrec:manager` | `approve` | `variance-journal` | อนุมัติ variance JE |
| `promptpay:initiator` | `submit` | `promptpay-request` | initiate payment (≤ 100,000 THB auto; > 100,000 THB → pending) |
| `promptpay:approver` | `approve` | `promptpay-request` | อนุมัติ payment > 100,000 THB |

**Role hierarchy**: `bankrec:manager` > `bankrec:reviewer` > `bankrec:operator`

**ข้อสังเกต**: limit 100,000 THB สอดคล้องกับ Bank of Thailand PromptPay transaction limit สำหรับ consumer (⚠ VERIFY: limit สำหรับ corporate account อาจสูงกว่า — ต้องตรวจสอบกับธนาคาร)

---

## 9. Audit + Compliance

### 9.1 สิ่งที่ต้อง log ทุกครั้ง

| Event | Fields | Retention |
|---|---|---|
| Statement import | `fileHash`, `fileName`, `rowCount`, `userId`, `timestamp` | 5 ปี |
| Auto-match | `transactionId`, `matchedToId`, `tier`, `confidence`, `ruleId`, `timestamp` | 5 ปี |
| Manual match confirm | `transactionId`, `matchedToId`, `reviewedBy`, `reviewNote`, `timestamp` | 5 ปี |
| Match undo | `transactionId`, `previousMatchedToId`, `undoneBy`, `reason`, `timestamp` | 5 ปี |
| Variance JE propose | `transactionId`, `amount`, `reason`, `proposedBy`, `journalId`, `timestamp` | 5 ปี |
| Reconciliation complete | `reconciliationId`, `period`, `variance`, `reconciledBy`, `timestamp` | 5 ปี |
| Period lock | `reconciliationId`, `lockedBy`, `timestamp` | 5 ปี |
| PromptPay submit | `requestId`, `apPaymentId`, `amount`, `submittedBy`, `idempotencyKey`, `timestamp` | 5 ปี |
| PromptPay approve | `requestId`, `approvedBy`, `amount`, `timestamp` | 5 ปี |
| PromptPay status update | `requestId`, `bankReference`, `status`, `timestamp` | 5 ปี |

> หมายเหตุ: ห้าม log `beneficiaryPromptPayId` แบบ plaintext ถ้ามี PII (เบอร์โทร/เลข NID) — mask เป็น `xxx-xxx-XXXX` ตาม PDPA

### 9.2 Period Lock Rules

- เมื่อ `status = LOCKED`: ห้าม insert / update BankTransaction ที่ `statementId` ใน period นั้น
- ห้าม back-date JournalEntry ไปยัง period ที่ locked
- ถ้าต้องการแก้ไขหลัง lock → ต้อง unlock ก่อน (ต้องมี `bankrec:manager` + บันทึกเหตุผล)
- Retention: 5 ปี ตามประกาศกรมสรรพากร (พรบ.บัญชี พ.ศ. 2543 §17)

---

## 10. Tests

### 10.1 Unit Tests

```typescript
// service/bank-rec/__tests__/bankStatementService.test.ts
describe("BankStatementService.import", () => {
  it("should parse KBANK CSV with 100 transactions < 30s", async () => {
    const result = await service.import({ source: "CSV", csvMappingName: "KBANK_STANDARD", ... });
    expect(result.rowsImported).toBe(100);
    expect(result.durationMs).toBeLessThan(30_000);
  });

  it("should reject duplicate file (same fileHash)", async () => {
    await service.import(input);
    await expect(service.import(input)).rejects.toThrow("DUPLICATE_STATEMENT");
  });

  it("should handle TIS-620 encoding in BBL CSV", async () => {
    const result = await service.import({ source: "CSV", csvMappingName: "BBL_STANDARD", ... });
    expect(result.rowsImported).toBeGreaterThan(0);
    // ตรวจสอบว่า Thai characters ไม่ garbled
    expect(result.warnings).not.toContain("encoding_error");
  });
});

// service/bank-rec/__tests__/bankMatchEngine.test.ts
describe("BankMatchEngine", () => {
  it("Tier 1: should auto-match by exact reference (confidence 100)", async () => {
    const result = await engine.match(txId, companyId);
    expect(result.tier).toBe(1);
    expect(result.confidence).toBe(100);
    expect(result.status).toBe("MATCHED");
  });

  it("Tier 2: should suggest match within ±3 days date tolerance", async () => {
    const result = await engine.match(txId, companyId);
    expect(result.tier).toBe(2);
    expect(result.confidence).toBeGreaterThanOrEqual(75);
    expect(result.status).toBe("UNMATCHED"); // ยัง UNMATCHED — รอ confirm
  });

  it("bulkMatch: should achieve >= 85% auto-match rate on synthetic dataset", async () => {
    const summary = await engine.bulkMatch(statementId, companyId);
    expect(summary.autoMatchRate).toBeGreaterThanOrEqual(0.85);
  });

  it("should import 1000 transactions in < 30s", async () => {
    const start = Date.now();
    const summary = await engine.bulkMatch(largeStatementId, companyId);
    expect(Date.now() - start).toBeLessThan(30_000);
    expect(summary.total).toBe(1000);
  });
});
```

### 10.2 Integration Tests

```typescript
// tests/bank-rec/reconciliation.integration.test.ts
describe("Reconciliation flow", () => {
  it("should complete full flow: import → match → propose variance JE → reconcile → lock", async () => {
    // 1. import statement (CSV KBANK 50 txs)
    const importResult = await statementService.import(...);
    expect(importResult.rowsImported).toBe(50);

    // 2. auto-match (expect >= 42 matched = 85%)
    const matchSummary = await matchEngine.bulkMatch(importResult.statementId, companyId);
    expect(matchSummary.matched / matchSummary.total).toBeGreaterThanOrEqual(0.85);

    // 3. propose variance JE สำหรับ bank fee 200 THB (UNMATCHED)
    const proposal = await varianceService.propose({
      reason: "BANK_FEE",
      amount: -20_000n, // satang
      ...
    });
    expect(proposal.journalEntry.lines).toHaveLength(2);

    // 4. submit JE → GL
    const jeId = await varianceService.submit(proposal.proposalId, companyId, userId);
    expect(jeId).toBeTruthy();

    // 5. reconcile → expect variance = 0
    const reconcileResult = await reconciliationService.complete({
      reconciliationId,
      reconciledBy: userId,
    });
    expect(reconcileResult.variance).toBe(0n);
    expect(reconcileResult.status).toBe("RECONCILED");

    // 6. lock period
    await reconciliationService.lock(reconciliationId, companyId, managerId);
  });
});
```

### 10.3 PromptPay Mock Tests

```typescript
// tests/bank-rec/promptpay.test.ts
describe("PromptPayOutboundService", () => {
  it("should submit payment and receive mock bank confirmation", async () => {
    // mock bank API response
    bankApiMock.onPost("/promptpay/transfer").reply(200, {
      bankReference: "BBL-2026-001",
      status: "ACCEPTED",
    });

    const result = await promptPayService.submitPayment({
      amount: 50_000_00n, // 50,000 THB = 5,000,000 satang
      ...
    });
    expect(result.status).toBe("SUBMITTED");
    expect(result.bankReference).toBe("BBL-2026-001");
  });

  it("should require approval for amount > 100,000 THB", async () => {
    const result = await promptPayService.submitPayment({
      amount: 10_000_000_00n, // 100,001 THB
      ...
    });
    expect(result.status).toBe("PENDING");
  });

  it("should retry on failure and mark manual fallback after 3 retries", async () => {
    bankApiMock.onPost("/promptpay/transfer").reply(500).times(3);

    await promptPayService.submitPayment({ ... });
    // หลัง 3 retry → FAILED
    const req = await db.promptPayOutboundRequest.findFirst({ ... });
    expect(req.status).toBe("FAILED");
    expect(req.retryCount).toBe(3);
  });
});
```

---

## 11. Acceptance Criteria (WU-311 + v1 Scope)

จาก EXECUTION_PLAN.md WU-311 acceptance + autonomous scope decision:

- [ ] Bank feed adapter v1: manual import CSV / MT940 / iBank XML สำเร็จ
- [ ] Import 1,000 transactions < 30 วินาที (batch performance)
- [ ] Auto-match บน reference + amount + date tolerance (3 tiers)
- [ ] Auto-match rate >= 85% บน real-world data หลัง rule tuning (MEDIUM confidence — ขึ้นกับคุณภาพ reference)
- [ ] Variance journal proposal (draft JE → GL outbox)
- [ ] PromptPay outbound v1: integration กับ 1 ธนาคาร (TBD — ต้องการ human decision §12)
- [ ] PromptPay success rate >= 99% (v1; manual fallback สำหรับ failure)
- [ ] Reconciliation period lock ป้องกัน back-date
- [ ] RBAC 5 roles ครบ (operator/reviewer/manager/initiator/approver)
- [ ] Audit log ครบทุก event ที่กำหนดใน §9.1
- [ ] 5 pre-built CSV mappings (BBL/KBANK/SCB/KTB/TMB) + custom
- [ ] `npm run typecheck` ผ่านก่อน merge

---

## 12. Open Questions (REQUIRES HUMAN DECISION)

### OQ-1 — ธนาคารสำหรับ PromptPay v1 (CRITICAL — บล็อก impl)

ต้องเลือก 1 ธนาคารก่อน implement `PromptPayOutboundService`:

| ธนาคาร | ข้อดี | ข้อเสีย | API Readiness |
|---|---|---|---|
| **KBANK** (กสิกรไทย) | Market share ใหญ่สุดในไทย; มี API portal สาธารณะ | ต้องสมัคร business account; กระบวนการนาน | MEDIUM (⚠ VERIFY) |
| **SCB** (ไทยพาณิชย์) | SCB Open Banking มี sandbox สาธารณะ | ยืนยัน PromptPay outbound B2B ยัง TBD | MEDIUM (⚠ VERIFY) |
| **BBL** (กรุงเทพ) | ใหญ่ที่สุด; iBank XML format มีอยู่แล้วใน spec | API ดั้งเดิมกว่า; ต้องผ่าน branch relationship | LOW (⚠ VERIFY) |
| **KTB** (กรุงไทย) | รัฐบาลใช้เยอะ; Krungthai NEXT มีชื่อเสียง | B2B payment API coverage ยัง TBD | LOW (⚠ VERIFY) |

**คำแนะนำ**: เริ่มจาก KBANK หรือ SCB เพราะมี developer portal สาธารณะ — แต่ **ต้องการ human decision** ขึ้นกับ customer base จริงของ KX ERP

### OQ-2 — CSV Column Mapping Strategy

ตัวเลือก:
- A) Ship 5 pre-built mappings (BBL/KBANK/SCB/KTB/TMB) + custom → **แนะนำ** (ลด friction สำหรับ SME ลูกค้า)
- B) ให้ผู้ใช้ define ทุก mapping เอง → ยืดหยุ่นแต่ setup ยาก

**คำแนะนำ**: Option A — ship 5 + custom; เพิ่มธนาคารได้ใน v2

### OQ-3 — Fraud Detection Threshold

ระดับแจ้งเตือนสำหรับ variance < 0 ขนาดใหญ่:
- Default: 100,000 THB (10,000,000 satang) → manager alert
- ขึ้นกับขนาดธุรกิจของลูกค้า — ควรเป็น configurable per company

### OQ-4 — MT940 Parser Library

ต้องการ human decision หลัง verify: `mt940-js` vs `mt940-parser` vs implement เอง

---

## 13. Integration Points

| ระบบ | WU | รูปแบบ Integration | หมายเหตุ |
|---|---|---|---|
| GL — Cash Account | WU-203 | GL_POST_REQUEST outbox → JournalEntry | reconciled balance + variance JE posts here |
| AR — Receipt matching | WU-206 | query AR receipts เป็น match candidates | AR receipt ref ใช้ใน Tier 1 match |
| AP — Payment matching | WU-207 | query AP payments; PromptPay request trigger | AP payment ref ใช้ใน Tier 1 match |
| CDC Event Streaming | WU-312 | emit `RECONCILIATION_COMPLETED` event | BI ingestion |
| BI Dashboard | WU-301 | reconciliation aging (untracked items > 30 days) | consume events จาก WU-312 |
| Workflow Engine | WU-205 | approval workflow สำหรับ variance JE > threshold | optional v1 — ใช้ role-based approval ก่อน |
| Audit Service | service/audit | ทุก action log | ดู §9.1 |

---

## 14. Implementation Notes

### 14.1 Service Layer Decision

ตาม WU-311 artefact (`service/bank-rec/`) และ dual-track architecture decision (ADR 2026-05):

```
service/bank-rec/
├── bankStatementService.ts     # import + preview
├── bankMatchEngine.ts          # 3-tier match
├── bankReconciliationService.ts
├── varianceJournalService.ts   # propose + submit to GL outbox
├── promptPayOutboundService.ts # PromptPay API integration
├── parsers/
│   ├── csvParser.ts            # CSV + column mapping
│   ├── mt940Parser.ts          # MT940 SWIFT parser
│   └── ibankXmlParser.ts       # Bangkok Bank iBank XML
├── mappings/
│   ├── bbl.mapping.ts          # BBL column config
│   ├── kbank.mapping.ts
│   ├── scb.mapping.ts
│   ├── ktb.mapping.ts
│   └── tmb.mapping.ts
└── index.ts                    # barrel export
```

### 14.2 Performance Considerations

- 1,000 transactions < 30s: ใช้ batch insert (`createMany`) ไม่ใช่ loop `create`
- bulkMatch: ดึง AP/AR candidates 1 ครั้ง → in-memory matching → bulk update
- Index ที่จำเป็น: `[companyId, accountId, matchStatus]`, `[reference]`, `[externalId]` (ดู §2.3)

### 14.3 Money Conversion

- CSV/XML ของธนาคารใช้ decimal (เช่น `50000.00`) → ต้องแปลงเป็น satang (`50000.00 * 100 = 5_000_000n`)
- ห้ามใช้ `parseFloat` → ใช้ `parseDecimalToSatang()` utility ที่ handle string → BigInt โดยไม่สูญเสีย precision

```typescript
// utils/money.ts
export function parseDecimalToSatang(value: string): bigint {
  // "50000.00" → 5000000n
  // "1234.5" → 123450n (implicitly 2 decimal places)
  const [intPart, decPart = "00"] = value.replace(/,/g, "").split(".");
  const dec2 = decPart.padEnd(2, "0").slice(0, 2);
  return BigInt(intPart) * 100n + BigInt(dec2);
}
```

---

## Footer

**Version**: v1.0.0 · **Date**: 2026-05-16 · **Status**: draft (review pending)

**Source**: `docs/reports/research/2026-05-15-erp-market-deep-dive.th.md` §4.2.2 (Embedded fintech trend) + WU-311 acceptance criteria + autonomous v1 scope decision 2026-05-16

**Confidence**:
- HIGH: reconciliation pattern, match engine architecture, BigInt money handling, audit requirements
- MEDIUM: match accuracy targets (85% — ขึ้นกับ data quality), Thai bank CSV formats (อาจเปลี่ยน)
- LOW: per-bank PromptPay API endpoints/auth/schema (ต้องตรวจสอบ vendor docs โดยตรง)

**Depends on**: [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md) (JE posting) · [POS_SPEC](./POS_SPEC.th.md) (PromptPay QR pattern) · WU-207 AP (payment matching)

**Next WU**: WU-311 implementation (จะ claim แยก — spec นี้เป็น prep เท่านั้น)

**AI Role**: Advisory | Human Gate: Required (OQ-1 bank selection) | Owner: erp-module-architect
