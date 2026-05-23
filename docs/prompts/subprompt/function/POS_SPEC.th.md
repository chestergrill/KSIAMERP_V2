# POS_SPEC (TH) — Prompt เสริม

**v1.0.0** (2026-05-16) · **🟡 SPEC** (P2 — Batch H; gated by WU-206 AR) · **Parent**: [MASTER §2 + §11](../../MASTER_PROMPT.th.md) · **Related**: [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md) · [ETAX_SPEC](./ETAX_SPEC.th.md) · [FIXED_ASSET_SPEC](./FIXED_ASSET_SPEC.th.md)

> **Status**: draft (review pending) · **Source**: `docs/reports/research/2026-05-15-erp-market-deep-dive.th.md` §3.5 (Odoo POS lesson) + WU-310 acceptance criteria + autonomous scope decision 2026-05-16

---

## 1. วัตถุประสงค์

POS (Point of Sale) module รองรับ:

- **Touch-friendly POS Terminal**: รับรายการสินค้า/บริการ → คิดเงิน → พิมพ์ใบเสร็จ (front-of-store)
- **Cash Sale Management**: รับชำระเงินสด, QR PromptPay, และ manual card entry
- **AR + e-Tax Integration**: ทุกธุรกรรมที่สมบูรณ์ → สร้าง AR invoice + ใบกำกับภาษีอิเล็กทรอนิกส์
- **Z-Report / End-of-Day**: ปิดกะ → Z-report → post consolidated AR invoice ไป GL
- **Offline-First**: ทำงานได้เมื่อไม่มี Internet (transaction queue ใน IndexedDB) → sync เมื่อ online

**ถ้าไม่มี**: ไม่สามารถเข้าตลาดค้าปลีกไทยได้ — Odoo POS คือ killer feature ที่ธุรกิจ SME ไทยต้องการ; ทีมขายต้องอาศัย spreadsheet/standalone cash register ซึ่งไม่เชื่อมกับ AR/GL ทำให้ reconcile ยาก + audit trail ไม่สมบูรณ์

### 1.1 Scope

| ในขอบเขต (v1) | นอกขอบเขต (defer v2/v3) |
|---|---|
| Cash sale + change calculation | Card processor (Omise, 2C2P, Stripe) — PCI-DSS scope |
| QR PromptPay dynamic (display + manual confirm) | PromptPay auto-reconcile (รอ WU-311 bank feed) |
| Manual card entry (last 4 + auth code — no tokenization) | NFC / contactless payment (hardware-dependent) |
| e-Tax abbreviated invoice (per RD rules) | Full e-Tax invoice for B2B (ดู ETAX_SPEC — WU-212) |
| Z-report → consolidated AR invoice per session | Multi-currency POS (FX — defer Phase 4) |
| Offline queue (IndexedDB) + sync | Receipt PDF email delivery (defer v2) |
| Barcode scanner via WebHID / keyboard emulation | Loyalty program (defer WU-340) |
| 58mm/80mm thermal printer via WebSerial / ESC/POS | External kitchen display system |
| Cash drawer trigger via printer kick | Split bill across customers |
| Per-branch RBAC | Card processor tokenization (PCI-DSS scope creep) |

**ข้อสังเกตสำคัญ**: scope decision บน Manual Card Entry (v1) — cashier พิมพ์ last 4 digits + 6-char auth code จากเครื่อง EDC ของธนาคาร ไม่มี tokenization ไม่มี API call → ไม่เข้า PCI-DSS scope. ใบเสร็จระบุ "manual entry" ชัดเจน

### 1.2 Relationship ระหว่างโมดูล

```
Barcode Scanner / Touch UI
        │
        ▼
PosTransactionService ──→ [POS_TRANSACTION_COMPLETED] outbox ──→ AR (WU-206)
        │                                                              │
        │                                                              ▼
        │                                                    AR Invoice (per session Z-report)
        │
        ├──→ [POS_TRANSACTION_COMPLETED] outbox ──→ EtaxService (WU-212) [async]
        │                                             (abbreviated invoice per transaction)
        │
        ├──→ INV module (existing) ──→ stock decrement on COMPLETED
        │
        ├──→ PosOfflineQueue (IndexedDB) ──→ sync worker ──→ backend on reconnect
        │
PosZReportGenerator ──→ AR sub-ledger → GL_POST_REQUEST outbox → GL (WU-203)
        │
        └──→ [Z_REPORT_GENERATED] outbox ──→ WU-312 CDC (BI ingestion)
```

---

## 2. Domain Model

> **Money representation**: `BigInt` (หน่วย satang = THB × 100) ตาม WU-201 decision. ห้ามใช้ `Float` หรือ `Decimal` สำหรับ amount field ใน POS module.
> `companyId` + `branchId` required ทุก model (row-level isolation + per-branch RBAC).

### 2.1 PosTerminal

```prisma
model PosTerminal {
  id                  String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId           String   @db.ObjectId
  branchId            String   @db.ObjectId
  terminalCode        String   // "TRM-BKK-001" — unique ต่อ branch
  name                String   // "เคาน์เตอร์ 1"
  defaultCashierId    String?  @db.ObjectId
  // Hardware config (stored as JSON — not enforced at DB level)
  printerType         PosHardwareType @default(NONE)
  printerPort         String?  // เช่น "COM3", "192.168.1.100:9100", "USB"
  printerWidth        PosPaperWidth @default(MM80)
  scannerType         PosHardwareType @default(NONE)
  drawerEnabled       Boolean  @default(false)
  testMode            Boolean  @default(false) // dev: mock hardware
  isActive            Boolean  @default(true)
  createdAt           DateTime @default(now())
  updatedAt           DateTime @updatedAt
  createdBy           String   @db.ObjectId
  updatedBy           String   @db.ObjectId

  sessions            PosSession[]

  @@unique([companyId, terminalCode])
  @@index([companyId, branchId])
}

enum PosHardwareType { NONE USB SERIAL LAN }
enum PosPaperWidth   { MM58 MM80 }
```

### 2.2 PosSession

```prisma
// 1 session = 1 cashier shift = 1 Z-report
model PosSession {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String   @db.ObjectId
  branchId        String   @db.ObjectId
  terminalId      String   @db.ObjectId
  terminal        PosTerminal @relation(fields: [terminalId], references: [id])
  cashierId       String   @db.ObjectId   // userId
  sessionCode     String   // "SES-{terminalCode}-{YYYYMMDD}-{seq}" e.g. "SES-TRM-BKK-001-20260516-001"
  openTime        DateTime
  closeTime       DateTime?
  openingFloat    BigInt   // satang — เงินสดเริ่มกะ (ทอนเปิด)
  closingCash     BigInt?  // satang — เงินสดจริงที่นับตอนปิดกะ
  expectedCash    BigInt?  // satang — calculated: openingFloat + cash sales − cash refunds
  variance        BigInt?  // satang — closingCash − expectedCash (+ surplus, − shortage)
  status          PosSessionStatus @default(OPEN)
  arInvoiceId     String?  @db.ObjectId // Z-report consolidated AR invoice
  zReportGeneratedAt DateTime?
  // Audit
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  version         Int      @default(0)

  transactions    PosTransaction[]

  @@unique([companyId, sessionCode])
  @@index([companyId, branchId, status])
  @@index([terminalId, status])
}

enum PosSessionStatus {
  OPEN          // กะกำลังทำงาน
  CLOSING       // กำลังปิดกะ (กันรายการใหม่)
  CLOSED        // ปิดกะ + Z-report รอ verify
  RECONCILED    // Z-report ตรวจสอบแล้ว + AR posted
}
```

### 2.3 PosTransaction

```prisma
model PosTransaction {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String   @db.ObjectId
  branchId        String   @db.ObjectId
  sessionId       String   @db.ObjectId
  session         PosSession @relation(fields: [sessionId], references: [id])
  type            PosTransactionType @default(SALE)
  // Receipt number: terminal-authoritative, format "{terminalCode}-{sessionCode}-{seq}"
  // e.g. "TRM-BKK-001-SES-20260516-001-0042"
  receiptNumber   String   @unique
  cashierId       String   @db.ObjectId
  customerId      String?  @db.ObjectId // optional (B2B sale กรอก TIN)
  customerTin     String?  // เลขผู้เสียภาษี 13 หลัก (กรอกหน้า POS สำหรับ B2B)
  // Amounts (BigInt satang)
  subtotal        BigInt   // ก่อน VAT
  vatAmount       BigInt   // VAT (7% of subtotal — ⚠ VERIFY อัตราปัจจุบัน)
  discountAmount  BigInt   @default(0) // ส่วนลดรวม
  total           BigInt   // subtotal + vatAmount − discountAmount
  status          PosTransactionStatus @default(DRAFT)
  // References to other modules
  arInvoiceId     String?  @db.ObjectId // link ไป AR invoice (ผ่าน Z-report)
  etaxDocId       String?  @db.ObjectId // link ไป EtaxDocument (abbreviated invoice)
  voidedBy        String?  @db.ObjectId // userId ที่ void (ต้องการ pos:supervisor)
  voidReason      String?
  refundOf        String?  @db.ObjectId // กรณี REFUND: อ้างอิง PosTransaction ต้นฉบับ
  // Offline sync
  syncedAt        DateTime?            // null = ยังไม่ sync จาก offline queue
  clientCreatedAt DateTime             // เวลาที่สร้างบน terminal (อาจต่างจาก server time)
  idempotencyKey  String   @unique     // "{receiptNumber}" กัน duplicate sync
  // Audit
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  items           PosItem[]
  payments        PosPayment[]

  @@index([companyId, sessionId])
  @@index([companyId, status])
  @@index([receiptNumber])
}

enum PosTransactionType   { SALE REFUND VOID }
enum PosTransactionStatus { DRAFT COMPLETED CANCELLED }
```

### 2.4 PosItem (embedded in transaction)

```prisma
model PosItem {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  transactionId   String   @db.ObjectId
  transaction     PosTransaction @relation(fields: [transactionId], references: [id])
  companyId       String   @db.ObjectId
  productId       String   @db.ObjectId // FK ไป Product (INV module)
  productCode     String   // snapshot ณ เวลาขาย (denormalize — กัน price history drift)
  productNameTh   String   // snapshot
  unitPrice       BigInt   // satang — ราคาขายต่อหน่วย ณ เวลาขาย
  qty             Int      // จำนวน (หน่วย)
  discountBps     Int      @default(0) // basis points เช่น 500 = 5%
  lineDiscount    BigInt   @default(0) // satang — discount คำนวณแล้ว
  lineTotal       BigInt   // satang — (unitPrice × qty) − lineDiscount (ก่อน VAT)
  vatRateBps      Int      @default(700) // 700 = 7.00% (⚠ VERIFY — configurable)
  lineVat         BigInt   // satang — VAT ของ line นี้
  taxCode         String?  // รหัส VAT/exempt

  @@index([transactionId])
  @@index([companyId, productId])
}
```

### 2.5 PosPayment

```prisma
// 1 transaction อาจมีหลาย payment (multi-tender)
// เช่น: 500 CASH + 1500 QR_PROMPTPAY = 2000 total
model PosPayment {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  transactionId   String   @db.ObjectId
  transaction     PosTransaction @relation(fields: [transactionId], references: [id])
  companyId       String   @db.ObjectId
  method          PosPaymentMethod
  amount          BigInt   // satang — จำนวนที่จ่ายด้วย method นี้
  // CASH specific
  cashTendered    BigInt?  // satang — เงินที่ลูกค้าจ่ายมา (อาจมากกว่า amount)
  changeGiven     BigInt?  // satang — เงินทอน (cashTendered − amount)
  // QR_PROMPTPAY specific
  qrRef           String?  // reference ใน dynamic QR (จาก BOT spec)
  qrPayload       String?  // QR payload string (เก็บเพื่อ reprint + audit)
  qrGeneratedAt   DateTime?
  // MANUAL_CARD specific
  cardLast4       String?  // 4 หลักสุดท้าย (ไม่เก็บ full PAN — ห้ามตาม PCI §5 Prohibition)
  cardAuthCode    String?  // 6-char authorization code จาก EDC terminal
  // Audit
  createdAt       DateTime @default(now())

  @@index([transactionId])
  @@index([companyId, method])
}

enum PosPaymentMethod {
  CASH
  QR_PROMPTPAY
  MANUAL_CARD  // cashier enters last 4 + auth code only; no tokenization; no PCI scope
}
```

---

## 3. Service Contracts (Ports)

> Architecture: **Dual-track** ตาม WU-101 ADR — POS เป็น Phase 3 module ใหม่ → **แนะนำ** `src/domain/services/pos/` (Hexagonal target) + port ที่ `src/domain/ports/pos.ts`. ถ้าทีมยังไม่ approve migration → ใช้ `service/pos/` ตาม legacy pattern. ห้ามสร้างทั้งสองที่พร้อมกัน — flag ก่อน claim WU-310 และบันทึก decision ใน WORKLOG.

### 3.1 Port Definition (`src/domain/ports/pos.ts`)

```typescript
// ห้าม import Prisma ใน file นี้ — interface เท่านั้น

// ---- Session Service ----

export interface OpenSessionInput {
  companyId: string;
  branchId: string;
  terminalId: string;
  cashierId: string;
  openingFloat: bigint;        // satang
  idempotencyKey: string;      // "{terminalId}-{YYYYMMDD}-{seq}"
}

export interface CloseSessionInput {
  sessionId: string;
  companyId: string;
  cashierId: string;
  closingCash: bigint;         // satang — actual counted cash
  idempotencyKey: string;
}

export interface ReconcileSessionInput {
  sessionId: string;
  companyId: string;
  supervisorId: string;
  idempotencyKey: string;
}

export interface SessionResult {
  sessionId: string;
  sessionCode: string;
  status: PosSessionStatus;
  variance?: bigint;
  arInvoiceId?: string;        // set after reconcile
}

export interface PosSessionService {
  open(input: OpenSessionInput): Promise<SessionResult>;
  close(input: CloseSessionInput): Promise<SessionResult>;
  // reconcile: ตรวจสอบ variance + trigger Z-report + post AR
  reconcile(input: ReconcileSessionInput): Promise<SessionResult>;
  getSession(sessionId: string, companyId: string): Promise<SessionResult | null>;
}

// ---- Transaction Service ----

export interface CreateTransactionInput {
  companyId: string;
  branchId: string;
  sessionId: string;
  cashierId: string;
  type: PosTransactionType;
  customerId?: string;
  customerTin?: string;
  clientCreatedAt: Date;
  idempotencyKey: string;      // receiptNumber (terminal-generated)
}

export interface AddItemInput {
  transactionId: string;
  companyId: string;
  productId: string;
  qty: number;
  unitPrice: bigint;           // satang — ราคา ณ เวลาขาย
  discountBps?: number;        // basis points
}

export interface ApplyPaymentInput {
  transactionId: string;
  companyId: string;
  payments: PaymentDetail[];
}

export interface PaymentDetail {
  method: PosPaymentMethod;
  amount: bigint;              // satang
  // CASH
  cashTendered?: bigint;
  changeGiven?: bigint;
  // QR
  qrRef?: string;
  qrPayload?: string;
  // MANUAL_CARD
  cardLast4?: string;          // 4 digits only
  cardAuthCode?: string;       // 6 chars
}

export interface CompleteTransactionInput {
  transactionId: string;
  companyId: string;
  idempotencyKey: string;
}

export interface VoidTransactionInput {
  transactionId: string;
  companyId: string;
  supervisorId: string;        // pos:supervisor required
  voidReason: string;
  idempotencyKey: string;
}

export interface TransactionResult {
  transactionId: string;
  receiptNumber: string;
  status: PosTransactionStatus;
  total: bigint;
  etaxDocId?: string;          // set async after complete
}

export interface PosTransactionService {
  create(input: CreateTransactionInput): Promise<TransactionResult>;
  addItem(input: AddItemInput): Promise<TransactionResult>;
  removeItem(transactionId: string, itemId: string, companyId: string): Promise<TransactionResult>;
  applyDiscount(transactionId: string, discountBps: number, companyId: string): Promise<TransactionResult>;
  applyPayment(input: ApplyPaymentInput): Promise<TransactionResult>;
  // complete: validate payment covers total → status COMPLETED → outbox events
  complete(input: CompleteTransactionInput): Promise<TransactionResult>;
  void(input: VoidTransactionInput): Promise<TransactionResult>;
  getTransaction(transactionId: string, companyId: string): Promise<TransactionResult | null>;
}

// ---- Offline Queue ----

// IndexedDB-based queue (browser-side) — ไม่มี port definition ใน server domain
// แต่ sync endpoint ต้องมี:
export interface SyncOfflineQueueInput {
  companyId: string;
  terminalId: string;
  transactions: OfflineTransactionPayload[];
}

export interface OfflineTransactionPayload {
  idempotencyKey: string;
  sessionId: string;
  type: PosTransactionType;
  clientCreatedAt: string;     // ISO string
  items: OfflineItemPayload[];
  payments: PaymentDetail[];
  cashierId: string;
  customerTin?: string;
}

export interface OfflineItemPayload {
  productId: string;
  qty: number;
  unitPrice: bigint;
  discountBps?: number;
}

export interface SyncResult {
  accepted: number;
  rejected: { idempotencyKey: string; reason: string }[];
  conflicts: { idempotencyKey: string; resolution: "terminal_wins" | "rejected" }[];
}

export interface PosOfflineSyncService {
  // terminal authoritative; backend may reject if product unavailable
  sync(input: SyncOfflineQueueInput): Promise<SyncResult>;
}

// ---- Z-Report Generator ----

export interface GenerateZReportInput {
  sessionId: string;
  companyId: string;
  cashierId: string;
  idempotencyKey: string;      // "ZRPT-{sessionId}"
}

export interface ZReportLine {
  label: string;
  amount: bigint;              // satang
}

export interface ZReportResult {
  sessionId: string;
  sessionCode: string;
  terminalCode: string;
  periodStart: Date;
  periodEnd: Date;
  salesByCashMethod: Record<PosPaymentMethod, bigint>;
  totalSales: bigint;          // satang
  totalVat: bigint;            // satang
  totalRefunds: bigint;        // satang
  totalVoids: bigint;          // satang
  netSales: bigint;            // totalSales − totalRefunds − totalVoids
  openingFloat: bigint;        // satang
  expectedCash: bigint;        // satang
  closingCash: bigint;         // satang
  variance: bigint;            // satang
  transactionCount: number;
  arInvoiceId: string;         // consolidated AR invoice
  outboxEventId: string;       // GL_POST_REQUEST event
}

export interface ZReportGenerator {
  // idempotent: เรียกซ้ำ = return ผลเดิม
  generate(input: GenerateZReportInput): Promise<ZReportResult>;
}

// ---- Receipt Printer ----

export interface PrintReceiptInput {
  transactionId: string;
  companyId: string;
  paperWidth: PosPaperWidth;
  // testMode: true → return ESC/POS byte string, ไม่ส่งไป printer
  testMode?: boolean;
}

export interface PrintResult {
  success: boolean;
  bytesWritten?: number;
  testOutput?: string;         // ESC/POS bytes as hex string (testMode only)
}

export interface PosPrinterService {
  printReceipt(input: PrintReceiptInput): Promise<PrintResult>;
  openCashDrawer(terminalId: string): Promise<void>;
  printZReport(sessionId: string, companyId: string): Promise<PrintResult>;
}
```

### 3.2 QR PromptPay Generator

```typescript
// ⚠ VERIFY: BOT PromptPay dynamic QR specification version
// อ้างอิง: ธนาคารแห่งประเทศไทย — PromptPay Payment Network
// Spec document: "PromptPay: QR Code Standard" (ISO/IEC 18004 based)
// ควรตรวจสอบ version ล่าสุดจาก BOT website: https://www.bot.or.th/

export interface GenerateQrInput {
  merchantId: string;         // เลข PromptPay merchant ID หรือ TIN + branch
  amount: bigint;             // satang — dynamic QR (amount embedded)
  transactionRef: string;     // receiptNumber — ใช้ trace
  currency: "THB";
}

export interface QrResult {
  qrPayload: string;          // QR string ตาม EMVCo / BOT spec
  qrRef: string;              // reference สำหรับ reconcile
  generatedAt: Date;
  latencyMs: number;          // target < 200ms (acceptance criterion)
}

export interface PromptPayQrGenerator {
  // generate: สร้าง dynamic QR PromptPay ตาม BOT spec
  // ⚠ VERIFY: ต้องใช้ certified library หรือ algorithm ที่ BOT รับรอง
  generate(input: GenerateQrInput): Promise<QrResult>;
  // verify: ตรวจสอบว่า QR ที่สร้างถูกต้อง (CRC checksum)
  verify(qrPayload: string): boolean;
}
```

---

## 4. Offline-First Behavior

> หัวข้อนี้เป็น critical requirement ของ POS — terminal ต้องทำงานได้เมื่อ network ขาด

### 4.1 Storage (Browser-Side)

```typescript
// IndexedDB schema (client-side — ไม่ใช่ Prisma)
interface OfflineStore {
  transactions: IndexedDBTable<OfflineTransactionRecord>;
  syncQueue: IndexedDBTable<SyncQueueEntry>;
  products: IndexedDBTable<CachedProduct>;
  sessions: IndexedDBTable<CachedSession>;
}

interface SyncQueueEntry {
  id: string;                   // UUID (client-generated)
  idempotencyKey: string;       // receiptNumber
  status: "PENDING" | "SYNCING" | "SYNCED" | "FAILED";
  payload: OfflineTransactionPayload;
  retryCount: number;
  lastError?: string;
  createdAt: number;            // Unix timestamp
}
```

### 4.2 Receipt Number Generation (Terminal-Authoritative)

```
format: {terminalCode}-{sessionCode}-{seqPadded4}
เช่น:   TRM-BKK-001-SES-20260516-001-0042

กฎ:
- sequence เริ่มต้น 0001 ต่อ session (ไม่ใช่ต่อวัน)
- terminal เก็บ seq counter ใน localStorage / IndexedDB
- เมื่อ sync: server ตรวจ uniqueness บน receiptNumber field (@unique)
- ถ้า conflict (พบ record เดียวกัน): idempotent return ผลเดิม
- ถ้า session หมดอายุบน server แต่ terminal ยังทำรายการ: reject + manual review
```

### 4.3 Conflict Resolution Policy

| สถานการณ์ | Resolution |
|---|---|
| Terminal sync transaction ที่ `receiptNumber` ซ้ำ (duplicate call) | idempotent — return ผลเดิม `terminal_wins` |
| Product ถูกลบออกจาก catalog ระหว่าง offline | reject transaction + flag ใน `SyncResult.conflicts` → cashier manual review |
| Session ที่ terminal ปิดบน server แล้ว แต่ terminal ยัง sync รายการ | reject + escalate ไป `pos:supervisor` |
| Network timeout ระหว่าง sync | retry ≤ 3 ครั้ง (exponential backoff 1s/3s/10s) → status=FAILED ถ้ายังไม่สำเร็จ |

### 4.4 UI Status Indicator

```typescript
// Component ที่ต้องมีใน POS UI (React)
interface ConnectionStatus {
  online: boolean;
  syncQueueDepth: number;       // จำนวน transaction รอ sync
  lastSyncAt?: Date;
  syncErrors: number;           // จำนวน failed syncs
}

// แสดงที่ header ของ POS terminal:
// [🟢 Online | Queue: 0] หรือ [🔴 Offline | Queue: 42]
// ⚠ ใช้สีหรือ icon ไม่ใช่ emoji ใน production UI
```

---

## 5. Payment Methods v1

### 5.1 CASH

```typescript
// Business logic:
// 1. Cashier กด "Tender Cash" → กรอก cashTendered
// 2. System คำนวณ changeGiven = cashTendered − total (ต้อง ≥ 0)
// 3. ถ้า cashTendered < total → reject: "CASH_INSUFFICIENT"
// 4. บันทึก PosPayment: method=CASH, amount=total, cashTendered, changeGiven
// 5. Trigger cash drawer open (WebSerial/USB relay → printer kick command)
// 6. แสดง change amount บน screen ขนาดใหญ่

// Multi-tender example: 500 CASH + 1500 QR = 2000
// → 2 PosPayment records, sum(amount) = total
```

### 5.2 QR_PROMPTPAY

```typescript
// Flow:
// 1. Cashier กด "QR PromptPay"
// 2. System เรียก PromptPayQrGenerator.generate() → qrPayload
//    target latency < 200ms (acceptance criterion)
// 3. แสดง QR บน customer-facing screen (หรือหน้าจอเดียวกัน)
// 4. ลูกค้า scan QR ด้วย banking app → โอนเงิน
// 5. Cashier กด "Confirm Received" (manual confirmation)
//    — ไม่มี auto-reconcile ใน v1 (defer WU-311 bank feed)
// 6. บันทึก PosPayment: method=QR_PROMPTPAY, amount, qrRef, qrPayload, qrGeneratedAt

// ⚠ VERIFY: PromptPay dynamic QR spec
// - EMVCo QR Code Specification for Payment Systems (EMV QRCPS)
// - BOT PromptPay QR code standard (อ้างอิง ISO 18004)
// - CRC-16/CCITT checksum ต้องถูกต้อง
// - Amount encoding: minor units (satang ÷ 100 → "XX.XX")
```

### 5.3 MANUAL_CARD

```typescript
// Scope note: NO tokenization, NO API call to card processor → NO PCI-DSS scope
// Use case: ลูกค้าต้องการจ่ายบัตร → cashier รูด EDC terminal ของธนาคาร
//           → กรอก last 4 digits + auth code จาก EDC slip

// Flow:
// 1. Cashier กด "Manual Card"
// 2. รูดบัตรบน EDC terminal (ภายนอก — ไม่เชื่อมกับระบบ)
// 3. Cashier พิมพ์ last 4 digits (4 ตัวเลข) + auth code (6 ตัวอักษร/ตัวเลข)
// 4. บันทึก PosPayment: method=MANUAL_CARD, amount, cardLast4, cardAuthCode
// 5. ใบเสร็จแสดง: "CARD ****{last4} Auth: {authCode} (manual entry)"

// กฎสำคัญ:
// - ห้ามเก็บ full PAN (card number) ทั้งหมด — Absolute Prohibition §5
// - ห้าม log cardAuthCode ใน application logs
// - receipt ต้องแสดง "manual entry" ชัดเจน
```

### 5.4 Multi-Payment (Multi-Tender)

```typescript
// validation: SUM(payments[i].amount) === transaction.total
// ถ้าไม่ตรง → reject CompleteTransactionInput: "PAYMENT_TOTAL_MISMATCH"

// Example:
// transaction.total = 200000n (satang = 2,000 THB)
// payments: [
//   { method: CASH, amount: 50000n, cashTendered: 100000n, changeGiven: 50000n },
//   { method: QR_PROMPTPAY, amount: 150000n, qrRef: "REF123" }
// ]
// SUM = 50000n + 150000n = 200000n ✅
```

---

## 6. e-Tax Integration

> POS เชื่อมกับ WU-212 (ETAX_SPEC) สำหรับ abbreviated invoice (ใบกำกับภาษีอย่างย่อ)

### 6.1 กฎ RD สำหรับ POS Sale

```
กฎกรมสรรพากร (⚠ VERIFY — ตรวจสอบกับ compliance-officer ก่อน implement):
- ขายปลีก < 1,000 THB/รายการ: ใบกำกับภาษีอย่างย่อได้ (abbreviated invoice)
- ขาย ≥ 1,000 THB หรือ ลูกค้าต้องการ full invoice: ต้องออก full invoice
- ลูกค้า B2B กรอก TIN: ต้องออก full invoice เสมอ (เชื่อม WU-212 EtaxService)
- ⚠ VERIFY: threshold 1,000 THB — ตรวจสอบประมวลรัษฎากรฉบับล่าสุด
```

### 6.2 Outbox Event หลัง COMPLETED

```typescript
// PosTransactionService.complete() → หลัง COMPLETED:
await tx.outbox.insert({
  type: "POS_TRANSACTION_COMPLETED",
  payload: {
    companyId,
    transactionId: tx.id,
    receiptNumber: tx.receiptNumber,
    total: tx.total,                     // BigInt satang
    vatAmount: tx.vatAmount,             // BigInt satang
    customerTin: tx.customerTin,         // null = B2C (abbreviated invoice)
    requireFullInvoice: tx.total >= 100000n || !!tx.customerTin,
    // 100000n satang = 1,000 THB threshold
    idempotencyKey: `ETAX-POS-${tx.id}`,
  },
});
// EtaxService subscribes → generate abbreviated invoice (async)
// POS sale DOES NOT wait for e-Tax → ลูกค้ารับใบเสร็จจาก thermal printer ได้ทันที
```

### 6.3 e-Tax Failure Handling

```
e-Tax generation/submission failure → ไม่ block POS sale:
- transaction status = COMPLETED (ลูกค้าได้ใบเสร็จแล้ว)
- EtaxDocument.status = PENDING_RETRY หรือ REJECTED
- Admin dashboard แสดง "e-Tax pending/failed" queue
- Finance team ดำเนินการ retry หรือ manual submission ภายหลัง
- ห้าม refund / void transaction เพียงเพราะ e-Tax ล้มเหลว
```

---

## 7. Z-Report + AR Posting

### 7.1 End-of-Day Z-Report Flow

```
1. Cashier: กด "ปิดกะ" → session.status = CLOSING (กัน transaction ใหม่)
2. Cashier: นับเงินสด → กรอก closingCash
3. System: คำนวณ expectedCash = openingFloat + sumCashSales − sumCashRefunds
4. System: variance = closingCash − expectedCash
5. Supervisor (ถ้า |variance| > threshold): review + approve
6. ZReportGenerator.generate(sessionId) → สรุปยอด:
   - ยอดขายแยกตาม payment method
   - VAT ที่เก็บได้
   - Refund / Void
   - Cash variance
7. Post 1 consolidated AR Invoice ต่อ session → GL ผ่าน outbox
8. session.status = CLOSED → หลัง reconcile = RECONCILED
```

### 7.2 AR Posting Pattern (1 invoice per session)

```typescript
// ZReportGenerator.generate() → enqueue outbox
await tx.outbox.insert({
  type: "GL_POST_REQUEST",
  payload: {
    companyId,
    source: "POS_Z_REPORT",
    sourceId: sessionId,
    idempotencyKey: `ZRPT-GL-${sessionId}`,
    lines: [
      // รายได้จากการขาย (net of VAT)
      { accountCode: "1110", debit: zReport.netSales },          // Cash/AR
      { accountCode: "4100", credit: zReport.netSalesExVat },    // Sales Revenue
      { accountCode: "2120", credit: zReport.totalVat },         // VAT Output
      // QR + Card (AR pending settlement)
      { accountCode: "1121", debit: zReport.salesByCashMethod.QR_PROMPTPAY },
      { accountCode: "1122", debit: zReport.salesByCashMethod.MANUAL_CARD },
      // Refunds (contra)
      { accountCode: "4100", debit: zReport.totalRefunds },      // Sales Returns
      { accountCode: "1110", credit: zReport.totalRefunds },
    ],
    // ⚠ VERIFY: account codes ต้องตรงกับ CoA ที่ GL_ACCOUNTING_SPEC กำหนด
  },
});
// หมายเหตุ: 1 consolidated entry ต่อ session (ไม่ใช่ N entries ต่อ transaction)
// รายละเอียด transaction link ผ่าน PosTransaction.arInvoiceId (audit trail)
```

### 7.3 Z-Report เนื้อหา (Receipt Format)

```
================================
         Z-REPORT
================================
Terminal: TRM-BKK-001
Session:  SES-TRM-BKK-001-20260516-001
Date:     16/05/2026 08:30 – 17:45
Cashier:  นายสมชาย (ID: USR-001)
--------------------------------
SALES
  Cash:           12,345.00
  QR PromptPay:   23,456.00
  Manual Card:     5,000.00
  ────────────────────────
  Total Sales:    40,801.00
  VAT (7%):        2,668.67
  Net Sales:      38,132.33
REFUNDS
  Cash Refunds:      500.00
VOIDS
  Voided:            250.00
NET TOTAL:          40,051.00
--------------------------------
CASH SUMMARY
  Opening Float:   5,000.00
  Cash Sales:     12,345.00
  Cash Refunds:     (500.00)
  Expected Cash:  16,845.00
  Actual Cash:    16,700.00
  Variance:         (145.00) ⚠
--------------------------------
Transactions: 87 | Refunds: 2
================================
```

---

## 8. RBAC

| Resource | Action | Roles | Predicate |
|---|---|---|---|
| `PosSession` | `pos:session:open` | POS_CASHIER | by `companyId` + `branchId` ที่ assign |
| `PosSession` | `pos:session:close` | POS_CASHIER | by `sessionId` ที่ตัวเองเปิด |
| `PosSession` | `pos:session:reconcile` | POS_SUPERVISOR, POS_ADMIN | by `companyId` + `branchId` |
| `PosTransaction` | `pos:transact` | POS_CASHIER | by `sessionId` ที่ตัวเองเปิด + session=OPEN |
| `PosTransaction` | `pos:void` | POS_SUPERVISOR | by `companyId` + `branchId`; refund > 1,000 THB ต้องการ `pos:supervisor` |
| `PosTransaction` | `pos:refund:large` | POS_SUPERVISOR | amount > 100000n satang (1,000 THB) |
| `PosTransaction` | `pos:read` | POS_CASHIER, POS_SUPERVISOR, POS_ADMIN, ACCOUNTANT | by `companyId` + `branchId` |
| `ZReport` | `pos:zreport:read` | POS_SUPERVISOR, POS_ADMIN, ACCOUNTANT, FINANCE_MANAGER | by `companyId` + `branchId` |
| `ZReport` | `pos:zreport:verify` | POS_ADMIN, FINANCE_MANAGER | by `companyId` |
| `PosTerminal` | `pos:terminal:config` | POS_ADMIN | by `companyId` |

**Per-Branch RBAC**: `POS_CASHIER` เห็นและทำรายการได้เฉพาะ branch ที่ assign ใน `UserBranchAccess` table เท่านั้น. Cross-branch ต้องใช้ `POS_ADMIN`.

RBAC rules เพิ่มใน `service/rbac/rbacService.ts`:

```typescript
// เพิ่ม rules ใหม่ (ปัจจุบัน 19 rules — อ่านจาก status.json ก่อน add)
{ resource: "PosSession",     action: "open",          roles: ["POS_CASHIER"] },
{ resource: "PosSession",     action: "close",         roles: ["POS_CASHIER"] },
{ resource: "PosSession",     action: "reconcile",     roles: ["POS_SUPERVISOR","POS_ADMIN"] },
{ resource: "PosTransaction", action: "transact",      roles: ["POS_CASHIER"] },
{ resource: "PosTransaction", action: "void",          roles: ["POS_SUPERVISOR"] },
{ resource: "PosTransaction", action: "refund:large",  roles: ["POS_SUPERVISOR"] },
{ resource: "PosTransaction", action: "read",          roles: ["POS_CASHIER","POS_SUPERVISOR","POS_ADMIN","ACCOUNTANT"] },
{ resource: "ZReport",        action: "read",          roles: ["POS_SUPERVISOR","POS_ADMIN","ACCOUNTANT","FINANCE_MANAGER"] },
{ resource: "ZReport",        action: "verify",        roles: ["POS_ADMIN","FINANCE_MANAGER"] },
{ resource: "PosTerminal",    action: "config",        roles: ["POS_ADMIN"] },
```

---

## 9. Hardware Integration

> หัวข้อนี้มี Confidence: MEDIUM — vendor-specific quirks ต้องทดสอบกับ hardware จริง

### 9.1 Barcode Scanner

```typescript
// วิธีที่ 1 (preferred): USB Keyboard Emulation (HID)
// - สแกนเนอร์ส่วนใหญ่ emulate keyboard → ไม่ต้องใช้ driver พิเศษ
// - รับ input ผ่าน onKeyDown event ใน input field ที่ focus
// - detect scan: input ที่มาเร็วกว่า 50ms/char ถือว่าเป็น scan ไม่ใช่ user typing

// วิธีที่ 2: WebHID API (Chrome 89+, Edge 89+)
// - ต้องการ user gesture ครั้งแรก (requestDevice)
// - ควบคุมได้มากกว่า แต่ browser support จำกัด
// ⚠ VERIFY: WebHID availability บน target OS/browser ที่ลูกค้าใช้

// Implementation suggestion:
interface BarcodeScanner {
  onScan(callback: (barcode: string) => void): void;
  off(): void;
  mode: "keyboard" | "webhid";
}
```

### 9.2 Receipt Printer (ESC/POS)

```typescript
// Protocol: ESC/POS (Epson standard — รองรับโดย printer ส่วนใหญ่)
// ⚠ VERIFY: ตรวจสอบ library ที่เหมาะสม:
//   - Backend printing: `node-thermal-printer` (⚠ VERIFY stars/maturity ก่อน add)
//   - Browser printing: WebSerial API + custom ESC/POS encoder
//     หรือ print-server (LAN) ที่ expose REST endpoint

// Connection types:
// 1. USB direct: WebSerial API (Chrome 89+, needs HTTPS)
// 2. LAN (TCP/IP): fetch("http://printer-ip:9100", { method: "POST", body: escPosBytes })
// 3. Print server: lightweight Node.js server บน same LAN → REST proxy

// ⚠ กฎ: testMode=true → ไม่ส่ง bytes จริง → return hex string สำหรับ test assertion

// Paper widths:
// - 58mm: max 32 characters per line
// - 80mm: max 48 characters per line
```

### 9.3 Cash Drawer

```typescript
// Trigger via printer kick command (ESC/POS)
// Command: ESC p n t1 t2 (pin 2 หรือ pin 5)
// ⚠ VERIFY: pin assignment ต้องตรงกับ cash drawer model ที่ใช้

// USB relay alternative (กรณีไม่มี printer):
// → WebHID หรือ vendor-specific USB driver

// testMode: log "CASH_DRAWER_OPEN" แทนส่ง command จริง
```

### 9.4 Test Mode (สำหรับ Development)

```typescript
// เมื่อ PosTerminal.testMode = true:
// - barcode: รับ input จาก keyboard input field (แทน HID)
// - printer: return ESC/POS bytes เป็น string (ไม่ส่ง serial)
// - cash drawer: log event เท่านั้น
// - QR PromptPay: return mock QR payload (ไม่เรียก BOT API จริง)
// ใช้ใน unit test, E2E test, local dev โดยไม่ต้องมี hardware
```

---

## 10. Tests

### 10.1 Unit Tests — Transaction Business Logic

```typescript
describe("PosTransactionService", () => {
  // Payment validation
  it("complete: sum(payments) === total → COMPLETED", async () => {
    // total = 200000n; payments CASH 50000n + QR 150000n
    // → status COMPLETED + outbox event enqueued
  });

  it("complete: sum(payments) < total → reject PAYMENT_TOTAL_MISMATCH", async () => {});

  it("multi-tender: 3 payment methods → all stored in PosPayment", async () => {});

  // Cash change
  it("CASH: cashTendered >= amount → changeGiven = cashTendered - amount", async () => {});
  it("CASH: cashTendered < amount → reject CASH_INSUFFICIENT", async () => {});

  // Void
  it("void: status=COMPLETED + pos:supervisor → status=CANCELLED + audit log", async () => {});
  it("void: status=COMPLETED + pos:cashier (no supervisor) → reject UNAUTHORIZED", async () => {});

  // e-Tax threshold
  it("complete: total < 100000n (< 1000 THB) → abbreviated invoice flag in outbox", async () => {});
  it("complete: total >= 100000n (>= 1000 THB) → full invoice flag in outbox", async () => {});
  it("complete: customerTin present → full invoice flag regardless of amount", async () => {});

  // Idempotency
  it("complete with same idempotencyKey: second call = no-op", async () => {});
});
```

### 10.2 Offline Queue E2E Test

```
Scenario: Network down → 50 transactions → reconnect → sync → verify

1. Set terminal testMode=true; simulate offline (mock fetch to throw NetworkError)
2. Open session (cached locally in IndexedDB)
3. Create 50 transactions (mix of SALE + 2 REFUND):
   - Each stored in IndexedDB SyncQueueEntry.status=PENDING
   - receiptNumber generated locally: "TRM-TEST-001-SES-001-{seq:0001..0050}"
4. ConnectionStatus: online=false, syncQueueDepth=50
5. Restore network (unmock fetch)
6. PosOfflineSyncService.sync() called automatically
7. Verify:
   - SyncResult.accepted = 50
   - SyncResult.rejected = 0
   - All PosTransaction records in DB: status=COMPLETED
   - SyncQueueEntry.status=SYNCED for all 50
   - ConnectionStatus: syncQueueDepth=0
8. Reload page → IndexedDB queue empty (persisted across reload)
```

### 10.3 Z-Report Accuracy Test

```
Scenario: 100 transactions → close session → Z-report correctness

Setup:
  - 90 SALE transactions
    - 50 × CASH: 1,070 THB (1,000 + 70 VAT)
    - 30 × QR_PROMPTPAY: 2,140 THB
    - 10 × MANUAL_CARD: 535 THB
  - 8 REFUND (CASH): 107 THB each
  - 2 VOID (CASH): 214 THB each

Expected Z-report:
  totalSales    = (50×107000n + 30×214000n + 10×53500n) = 12,635,000n satang
  totalVat      = totalSales × 7/107 ≈ (ตรวจสอบ exact rounding)
  totalRefunds  = 8 × 10700n = 85,600n satang
  totalVoids    = 2 × 21400n = 42,800n satang
  netSales      = totalSales − totalRefunds − totalVoids
  transactionCount = 100

Verify:
  1. ZReportGenerator.generate() → ZReportResult ตรงกับ expected
  2. GL_POST_REQUEST outbox event enqueued → GL worker processes
  3. GL trial balance: SUM(debit) === SUM(credit) (ตาม GL_ACCOUNTING_SPEC §3 posting rules)
  4. PosSession.status = CLOSED
  5. arInvoiceId set on session
```

### 10.4 Refund Flow Test

```typescript
describe("Refund flows", () => {
  it("full refund: amount = original total → stock restored + AR credit note", async () => {});
  it("partial refund: amount < original → pos:supervisor required, audit log created", async () => {});
  it("void: within same session → status=CANCELLED, not counted in Z-report sales", async () => {});
  it("refund > 1000 THB: pos:supervisor role required", async () => {
    await expect(
      transactionService.create({ type: "REFUND", total: 200000n /* 2000 THB */, cashierId: "cashier-only-user" })
    ).rejects.toThrow(/REQUIRES_SUPERVISOR/);
  });
});
```

### 10.5 QR PromptPay Generation Test

```typescript
describe("PromptPayQrGenerator", () => {
  // ⚠ VERIFY: ต้องใช้ test vectors จาก BOT spec เพื่อ verify correctness
  it("generate: latency < 200ms", async () => {
    const start = Date.now();
    const result = await qrGenerator.generate({ merchantId: "001", amount: 10700n, transactionRef: "REC-001", currency: "THB" });
    expect(Date.now() - start).toBeLessThan(200);
  });

  it("generate: qrPayload CRC-16 checksum valid", async () => {
    const { qrPayload } = await qrGenerator.generate({ ... });
    expect(qrGenerator.verify(qrPayload)).toBe(true);
  });

  it("verify: tampered payload → false", async () => {
    const { qrPayload } = await qrGenerator.generate({ ... });
    const tampered = qrPayload.slice(0, -4) + "0000";
    expect(qrGenerator.verify(tampered)).toBe(false);
  });
});
```

---

## 11. Acceptance Criteria (WU-310)

> Mirror จาก `EXECUTION_PLAN.md` WU-310 + autonomous scope decision 2026-05-16 + เพิ่มเติม

### 11.1 Functional (จาก WU-310)

☐ POS UI touch-friendly: barcode scan → add item → payment → print receipt (รองรับทั้ง keyboard scan + WebHID)<br>
☐ Offline transaction queue: ทำงานได้เมื่อไม่มี network; queue persist ข้าม page reload (IndexedDB)<br>
☐ Payment methods v1: Cash + QR PromptPay + Manual Card Entry (no tokenization, no PCI scope)<br>
☐ End-of-day Z-report → post **1 consolidated AR invoice per session** (ไม่ใช่ N invoices ต่อ transaction)<br>
☐ e-Tax abbreviated invoice สร้างเป็น async (ไม่ block POS sale) ผ่าน outbox + WU-212<br>

### 11.2 Offline Queue

☐ Sync queue persists across page reload (IndexedDB)<br>
☐ 50 offline transactions sync สำเร็จเมื่อ reconnect (ทดสอบตาม §10.2)<br>
☐ ConnectionStatus indicator แสดง online/offline + queue depth ถูกต้อง<br>
☐ Duplicate receiptNumber (idempotent sync): no duplicate PosTransaction created<br>

### 11.3 Payment

☐ QR PromptPay generation latency < **200ms** (p95, local)<br>
☐ QR payload CRC checksum valid (ตาม BOT spec)<br>
☐ Cash change calculation: changeGiven = cashTendered − total (BigInt arithmetic, no float)<br>
☐ Multi-tender: sum(payments) = total (validated before complete)<br>
☐ Manual card: cardLast4 (4 digits) + cardAuthCode (6 chars) stored; full PAN never stored<br>

### 11.4 Z-Report + AR

☐ Z-report produces exactly **1 AR invoice per session** (ไม่ใช่ 1 ต่อ transaction)<br>
☐ Z-report totals match: SUM(transaction.total) by payment method ตรงกับ Z-report lines<br>
☐ GL_POST_REQUEST outbox event ถูก enqueue หลัง Z-report generate<br>
☐ GL trial balance: SUM(debit) === SUM(credit) หลัง GL worker process Z-report<br>

### 11.5 e-Tax

☐ e-Tax failure does NOT block POS sale หรือ receipt printing<br>
☐ Failed e-Tax documents แสดงใน admin queue สำหรับ manual retry<br>
☐ B2B sale (customerTin กรอก): full invoice flag ส่งใน outbox<br>
☐ B2C sale total < 1,000 THB: abbreviated invoice flag (⚠ VERIFY threshold กับ compliance-officer)<br>

### 11.6 Technical

☐ `npm run typecheck` pass (ไม่มี error ใหม่)<br>
☐ ทุก mutation path มี `idempotencyKey`<br>
☐ BigInt satang ตลอด ห้าม Float/Decimal ใน amount field<br>
☐ RBAC per-branch: cashier ทำรายการได้เฉพาะ branch ที่ assign เท่านั้น<br>
☐ Audit trail ครบทุก state change ตาม §12.1<br>

---

## 12. Audit Trail

> ทุก state change ของ POS module → `auditWrite()` ตาม MASTER §2.4 pattern

### 12.1 Events ที่ต้อง Audit

| Event | Trigger | Fields ที่บันทึก |
|---|---|---|
| `POS_SESSION_OPENED` | open() | sessionId, terminalId, cashierId, openingFloat, branchId |
| `POS_SESSION_CLOSED` | close() | sessionId, closingCash, expectedCash, variance |
| `POS_SESSION_RECONCILED` | reconcile() | sessionId, supervisorId, arInvoiceId, varianceApproved |
| `POS_TRANSACTION_COMPLETED` | complete() | transactionId, receiptNumber, total, paymentMethods[], syncedAt |
| `POS_TRANSACTION_VOIDED` | void() | transactionId, supervisorId, voidReason, originalTotal |
| `POS_TRANSACTION_REFUNDED` | create(REFUND) | transactionId, refundOf, amount, cashierId, supervisorId (if large) |
| `POS_SYNC_COMPLETED` | sync() | terminalId, accepted, rejected, conflicts |
| `POS_ZREPORT_GENERATED` | generate() | sessionId, totalSales, totalVat, variance, arInvoiceId |
| `POS_CASH_DRAWER_OPENED` | openCashDrawer() | terminalId, cashierId, transactionId |
| `POS_ETAX_QUEUED` | outbox enqueue | transactionId, receiptNumber, type (abbreviated/full) |

---

## 13. Integration Points

### 13.1 WU-206 AR — Z-Report Invoice

```typescript
// Z-report creates 1 consolidated AR invoice per session
// AR invoice type: POS_SESSION_INVOICE (ต้อง add ใน AR module)
// Link: PosSession.arInvoiceId → ArInvoice.id
// Line item: "POS Sales {sessionCode} {date}"
// Customer: internal POS customer account (generic cash customer)
```

### 13.2 WU-212 e-Tax — Abbreviated Invoice

```typescript
// POS_TRANSACTION_COMPLETED event → EtaxService consumes
// Trigger: async outbox worker (ไม่ blocking)
// EtaxDocument created: type = E_RECEIPT (abbreviated) หรือ TAX_INVOICE (full)
// Link: PosTransaction.etaxDocId → EtaxDocument.id (set async หลัง created)
```

### 13.3 WU-302 PWA — Offline Support

```typescript
// POS UI ต้อง register as PWA:
// - Service Worker: cache static assets + offline fallback page
// - IndexedDB: transaction queue, product cache, session cache
// - Manifest: display=standalone, orientation=landscape (tablet POS)
// - Background sync API (ถ้า browser รองรับ): auto-sync เมื่อ reconnect
// ⚠ VERIFY: Background Sync API browser support ปัจจุบัน
```

### 13.4 WU-312 CDC — Event Streaming

```typescript
// POS events ที่ emit หลัง transaction COMPLETED:
await tx.outbox.insert({
  type: "POS_TRANSACTION_COMPLETED",    // CDC consumer: BI, analytics
  payload: { transactionId, total, items[], sessionId, branchId, companyId }
});

await tx.outbox.insert({
  type: "Z_REPORT_GENERATED",           // CDC consumer: BI daily summary
  payload: { sessionId, netSales, transactionCount, branchId }
});
```

### 13.5 WU-301 BI — Sales Analytics

```
ข้อมูลที่ POS ต้อง expose สำหรับ BI:
- Hourly/daily sales by branch + terminal
- Average transaction value
- Payment method breakdown (cash vs QR vs card)
- Top products by revenue
- Cashier performance (transactions/hour)
ผ่าน CDC events (WU-312) → BI ingestion pipeline
```

### 13.6 Inventory (INV slug — existing)

```typescript
// PosTransactionService.complete() → stock decrement
await tx.outbox.insert({
  type: "POS_STOCK_DECREMENT_REQUEST",
  payload: {
    companyId,
    branchId,
    items: completedTx.items.map(item => ({
      productId: item.productId,
      qty: item.qty,
      transactionId: completedTx.id,
    })),
    idempotencyKey: `INV-POS-${completedTx.id}`,
  },
});
// INV module listens → decrement stock
// ถ้า product ไม่มีใน stock: INV reject → alert cashier (offline: defer check to sync)
```

---

## 14. Open Questions / Decisions Needed

### 14.1 Card Processor (deferred v2 — ต้องการ decision ก่อน Phase 4)

**คำถาม**: เลือก card processor ใด?

| Vendor | Pro | Con |
|---|---|---|
| Omise (OPN) | Thai-based, ภาษาไทย support, SME pricing | PCI-DSS SAQ A-EP ต้องการ |
| 2C2P | ครอบคลุม SEA, QR + instalment | integration ซับซ้อนกว่า |
| Stripe | API quality สูง, docs ดี | ค่า FX, อาจไม่ครอบคลุม Thai banks ครบ |
| Adyen | Enterprise grade | ราคาสูง, setup ซับซ้อน |

**Recommendation**: รอ v2 — ก่อนเลือกต้องกำหนด PCI-DSS SAQ scope + compliance budget
**Owner**: product owner + CFO + compliance-officer

### 14.2 PromptPay Merchant ID Registration

**คำถาม**: ลูกค้าต้อง register PromptPay merchant account กับธนาคารก่อนใช้?

⚠ VERIFY: กระบวนการ merchant onboarding สำหรับ PromptPay dynamic QR จาก BOT/ธนาคาร
- ต้องใช้ merchant ID จากธนาคาร หรือ TIN เพียงพอ?
- QR payload format สำหรับ merchant vs individual ต่างกันไหม?

**Owner**: product owner + compliance-officer (ติดต่อธนาคาร)

### 14.3 Cash Drawer Protocol per Printer Brand

⚠ VERIFY: ESC/POS pin assignment ต่างกันตาม printer model:
- Epson: ESC p 0 t1 t2 (pin 2) / ESC p 1 t1 t2 (pin 5)
- Star Micronics: อาจต่างกัน
- Generic Chinese brands: อาจไม่รองรับ standard

**Recommendation**: เก็บ `drawerCommand` ใน PosTerminal config (configurable) ไม่ hardcode
**Owner**: hardware integration engineer

### 14.4 Receipt PDF Email (deferred v2)

**คำถาม**: ลูกค้าต้องการ digital receipt ทาง email/LINE หรือไม่?

**v1 decision**: thermal print only. Digital receipt → v2 (ต้องการ customer consent mechanism ตาม PDPA)
**Owner**: product owner

### 14.5 Loyalty Program Integration (deferred WU-340)

ไม่ implement ใน v1 — รอ WU-340 (Marketing/Loyalty module) ที่ยังไม่มีใน roadmap ปัจจุบัน
เมื่อ WU-340 materializes → POS transaction เป็น trigger สำหรับ point accrual

### 14.6 Cash Variance Threshold (ต้องการ decision)

**คำถาม**: variance เท่าไรถึง flag? ต้องการ supervisor approval ไหม?

**Recommendation**:
- |variance| ≤ 5 THB (500n satang): ยอมรับได้ (rounding/small coins)
- |variance| > 5 THB แต่ ≤ 100 THB: flag warning ใน Z-report แต่ reconcile ได้
- |variance| > 100 THB: ต้องการ `pos:supervisor` approve + reason บันทึก

**Owner**: finance director ของ client

### 14.7 WebSerial / WebHID Browser Support

⚠ VERIFY: browser requirements ต้อง communicate ชัดเจนกับ client:
- WebSerial: Chrome 89+, Edge 89+, Opera 75+ (ไม่รองรับ Safari, Firefox)
- WebHID: Chrome 89+, Edge 89+
- HTTPS required สำหรับทั้งคู่

**Recommendation**: ระบุ "POS UI requires Chrome/Edge (latest)" ใน hardware compatibility doc

---

## References

- **Cross-references**: [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md) · [ETAX_SPEC](./ETAX_SPEC.th.md) · [FIXED_ASSET_SPEC](./FIXED_ASSET_SPEC.th.md) · [MULTI_COMPANY_DESIGN](./MULTI_COMPANY_DESIGN.th.md)
- **Research source**: `docs/reports/research/2026-05-15-erp-market-deep-dive.th.md` §3.5 (Odoo POS lesson)
- **Thai regulations**: ประมวลรัษฎากร (VAT rules, abbreviated invoice threshold) · BOT PromptPay Payment Network spec
- **Standards**:
  - ⚠ VERIFY: BOT "PromptPay QR Code Standard" version ล่าสุด (ISO/IEC 18004 based + EMVCo QR spec)
  - ESC/POS Command Reference (Epson TM series)
  - WebSerial API spec (WHATWG)
  - WebHID API spec (WHATWG)
- **Hardware libraries** (⚠ VERIFY stars/maturity ก่อน add to package.json):
  - Backend: `node-thermal-printer` (⚠ VERIFY: >100 stars, >1yr active)
  - Browser ESC/POS encoder: ตรวจสอบตัวเลือกที่ maintained
- **WU**: WU-310 (implementation) · WU-206 (AR — depends_on) · WU-212 (e-Tax) · WU-302 (PWA) · WU-311 (Bank Rec v2) · WU-312 (CDC) · WU-301 (BI)
- **ADR**: `docs/reports/decisions/ARCHITECTURE_DECISION_2026-05.md` (dual-track service layer)
- **Outbox schema**: `docs/schemas/outbox_event.schema.json`
- **Claims**: `docs/reports/CLAIMS.json` — ต้อง claim WU-310 ผ่าน `scripts/claim.ts acquire` ก่อน implement

---

> **Version**: v1.0.0 · **Date**: 2026-05-16 · **Status**: draft (review pending)
> **Author**: erp-module-architect · **Do NOT implement until WU-310 claimed via `scripts/claim.ts acquire`**
> **Scope decision recorded**: Cash + QR PromptPay + Manual Card v1; card processor (PCI-DSS) deferred v2
> ⚠ VERIFY before implement: (1) BOT PromptPay dynamic QR spec version, (2) ESC/POS library maturity, (3) RD abbreviated invoice threshold (1,000 THB — ตรวจสอบประมวลรัษฎากรล่าสุด), (4) WebSerial/WebHID browser requirements
