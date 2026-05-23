# ETAX_SPEC (TH) — Prompt เสริม

**v1.0.0** (2026-05-16) · **🟡 SPEC** (P1 — Batch E; gated by WU-203 GL + WU-206 AR + WU-207 AP) · **Parent**: [MASTER §2 + §11](../../MASTER_PROMPT.th.md) · **Related**: [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md) · [FIXED_ASSET_SPEC](./FIXED_ASSET_SPEC.th.md) · [MULTI_COMPANY_DESIGN](./MULTI_COMPANY_DESIGN.th.md) · [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md)

> **Status**: draft (review pending) · **Source**: WU-212 acceptance criteria + `docs/reports/research/2026-05-15-erp-market-deep-dive.th.md` §5.2 + `docs/reports/evidence/compliance/2026-05/etax-mapping.md`

---

## 1. วัตถุประสงค์

Thai e-Tax / e-Withholding Submission Service รองรับ:

- **e-Tax Invoice** (ใบกำกับภาษีอิเล็กทรอนิกส์): สร้าง XML ตาม UBL 2.1 Thailand profile → ลงนามดิจิทัล (XAdES-T) → ส่ง RD API
- **e-Withholding Certificate** (ใบหักภาษี ณ ที่จ่าย — หนังสือรับรอง 50 ทวิ): สร้างจาก AP bill ที่มี WHT → ส่ง RD
- **Correction / Cancellation flow**: Debit Note, Credit Note, ยกเลิกใบกำกับ + ส่ง RD
- **Acknowledgement handling**: รับ ack/error จาก RD → อัปเดต status → แจ้งเตือน

**ถ้าไม่มี**: ทีมต้องสร้างใบกำกับและใบ WHT นอกระบบ → ข้อมูลไม่สอดคล้องกับ GL → audit trail หาย → เสี่ยงค่าปรับ RD

### 1.1 Scope

| ในขอบเขต | นอกขอบเขต |
|---|---|
| e-Tax Invoice (ใบกำกับภาษีอิเล็กทรอนิกส์) จาก AR | Full income tax filing ภ.ง.ด.50/51 (Phase 3+) |
| e-Receipt (ใบรับอิเล็กทรอนิกส์) — sub-feature | ภ.พ.30 monthly VAT e-filing (กึ่ง manual ใน MVP) |
| Debit Note / Credit Note ที่เชื่อมกับใบกำกับต้นฉบับ | PAYE payroll WHT ภ.ง.ด.1 (รอ HR module) |
| WHT Certificate (50 ทวิ / ภ.ง.ด.3 / ภ.ง.ด.53) จาก AP | ภ.ง.ด.50/51 annual CIT (Phase 3+) |
| RD Host-to-Host API (real-time) + batch upload fallback | ETDA full digital signature CA management (config ใน infra) |
| Retry / backoff / reconciliation | Real-time RD audit inspection response |
| Multi-company: แยก RD profile ต่อ `companyId` | Cross-border VAT / customs |

### 1.2 Relationship ระหว่างโมดูล

```
AR (WU-206) ─── [AR_INVOICE_POSTED] outbox ──→ EtaxService.generateFromAR()
AP (WU-207) ─── [AP_BILL_POSTED + WHT>0] outbox ──→ EtaxService.generateFromAP_WHT()
EtaxService ──→ EtaxSigner.sign(xml) ──→ EtaxSubmitter.submit(docId) ──→ RD API
EtaxService ──→ GL_POST_REQUEST outbox ──→ GL (WU-203) [ไม่ post ตรง]
EtaxReconciler ──→ RD status API (nightly) ──→ อัปเดต EtaxDocument.status
Multi-Company (WU-204) ──→ แยก RdProfile ต่อ companyId
Workflow (WU-205) ──→ approval ก่อน submit สำหรับ high-value invoice
```

---

## 2. Domain Model

> **Money representation**: `BigInt` (หน่วย satang = THB × 100) ตาม WU-201 decision. ห้ามใช้ `Float` หรือ `Decimal` สำหรับ amount field ใน e-Tax module.
> `companyId` required ทุก model (row-level isolation ตาม MULTI_COMPANY_DESIGN §2).

### 2.1 EtaxDocument

```prisma
model EtaxDocument {
  id               String          @id @default(auto()) @map("_id") @db.ObjectId
  companyId        String          @db.ObjectId
  docId            String          // เลขที่ใบกำกับ/ใบ WHT ที่ส่ง RD (ต้อง unique ต่อ company)
  type             EtaxDocType
  sourceType       EtaxSourceType
  sourceId         String          @db.ObjectId // AR invoice ID หรือ AP bill ID
  status           EtaxStatus      @default(DRAFT)
  xmlPayload       String          // XML ต้นฉบับ (UBL 2.1 / WHT schema)
  signatureBlob    String?         // XAdES-T signed XML blob (set หลัง sign)
  submissionId     String?         // ID จาก RD เมื่อ submit สำเร็จ
  ackCode          String?         // RD ack code เช่น "00" (success)
  errorCode        String?         // RD error code เมื่อ reject
  errorMessage     String?         // คำอธิบาย error จาก RD
  rdProfileId      String          @db.ObjectId // อ้างอิง RdProfile ที่ใช้ submit
  idempotencyKey   String          @unique       // "ETAX-{sourceType}-{sourceId}" กัน duplicate
  cancelledAt      DateTime?
  cancelledBy      String?         @db.ObjectId
  cancelReason     String?
  workflowInstanceId String?       @db.ObjectId // approval workflow (high-value)
  // Audit
  createdAt        DateTime        @default(now())
  updatedAt        DateTime        @updatedAt
  createdBy        String          @db.ObjectId
  updatedBy        String          @db.ObjectId
  version          Int             @default(0)   // optimistic concurrency

  submissionLogs   EtaxSubmissionLog[]

  @@unique([companyId, docId])
  @@index([companyId, status])
  @@index([companyId, sourceType, sourceId])
  @@index([companyId, type, status])
}

enum EtaxDocType {
  TAX_INVOICE     // ใบกำกับภาษี (จาก AR)
  DEBIT_NOTE      // ใบเพิ่มหนี้
  CREDIT_NOTE     // ใบลดหนี้
  WHT_CERT        // ใบหักภาษี ณ ที่จ่าย 50 ทวิ (จาก AP)
  E_RECEIPT       // ใบรับอิเล็กทรอนิกส์ (sub-feature)
}

enum EtaxSourceType {
  AR_INVOICE
  AR_DEBIT_NOTE
  AR_CREDIT_NOTE
  AP_BILL        // สำหรับ WHT
}

enum EtaxStatus {
  DRAFT          // สร้าง XML แล้ว ยังไม่ sign
  SIGNED         // sign แล้ว รอ submit
  SUBMITTED      // ส่ง RD แล้ว รอ ack
  ACKED          // RD ตอบรับสำเร็จ
  REJECTED       // RD ปฏิเสธ
  CANCELLED      // ยกเลิก (ออก Credit Note แทน)
  PENDING_RETRY  // รอ retry หลัง RD API error
}
```

### 2.2 EtaxSubmissionLog

```prisma
model EtaxSubmissionLog {
  id               String       @id @default(auto()) @map("_id") @db.ObjectId
  etaxDocumentId   String       @db.ObjectId
  document         EtaxDocument @relation(fields: [etaxDocumentId], references: [id])
  companyId        String       @db.ObjectId
  attempt          Int          // 1, 2, 3, ...
  requestPayload   String       // JSON/XML body ที่ส่งไป RD (ไม่เก็บ private key)
  responsePayload  String?      // response จาก RD
  httpStatus       Int?         // HTTP status code
  latencyMs        Int?         // round-trip latency
  retryCount       Int          @default(0)
  outcome          SubmissionOutcome
  errorDetail      String?
  timestamp        DateTime     @default(now())
  // ไม่มี updatedAt — log-only, append-only
  @@index([etaxDocumentId, attempt])
  @@index([companyId, timestamp])
}

enum SubmissionOutcome {
  SUCCESS
  REJECTED_BY_RD
  NETWORK_ERROR
  TIMEOUT
  SCHEMA_ERROR
  CERT_ERROR
}
```

### 2.3 WhtCertNumber

```prisma
// ลำดับเลขใบ WHT ต่อ company ต่อปี (ตาม RD format: YY-NNNNNN)
model WhtCertNumber {
  id             String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId      String   @db.ObjectId
  year           Int      // ปีภาษี (ค.ศ.) เช่น 2026
  sequenceNumber Int      // auto-increment per (companyId, year)
  etaxDocumentId String   @unique @db.ObjectId // FK ไป EtaxDocument

  @@unique([companyId, year, sequenceNumber])
  @@index([companyId, year])
}
```

### 2.4 RdProfile

```prisma
// ข้อมูล RD สำหรับแต่ละ company (multi-company support)
// ⚠ ห้ามเก็บ private key ใน DB — key อยู่ใน HSM หรือ encrypted secret store
model RdProfile {
  id               String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId        String   @unique @db.ObjectId
  taxId            String   // เลขประจำตัวผู้เสียภาษี 13 หลัก (validate checksum)
  companyNameTh    String
  companyNameEn    String?
  branchCode       String   @default("00000") // "00000" = สำนักงานใหญ่
  certSerialNumber String?  // serial number ของ digital cert (ไม่ใช่ private key)
  certExpiry       DateTime?
  certCaName       String?  // เช่น "TDID", "CAT Telecom", "INET"
  // ⚠ VERIFY: RD sandbox vs production endpoint URL ก่อน hardcode
  rdApiEndpoint    String   // ชี้ไป env var ชื่อ เช่น "${RD_API_ENDPOINT}"
  usesSandbox      Boolean  @default(false)
  isActive         Boolean  @default(true)
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt
  createdBy        String   @db.ObjectId
  updatedBy        String   @db.ObjectId
}
```

---

## 3. Service Contracts (Ports)

> Architecture: **Dual-track** ตาม WU-101 ADR — module นี้เป็น Phase 2+ ใหม่ → **แนะนำ** `src/domain/services/etax/` (Hexagonal target) + port ที่ `src/domain/ports/etax.ts`. ถ้าทีมยังไม่ approve migration → ใช้ `service/etax/` ตาม legacy pattern. ห้ามสร้างทั้งสองที่พร้อมกัน — flag ก่อน claim WU-212 และบันทึก decision ใน WORKLOG.

### 3.1 Port Definition (`src/domain/ports/etax.ts`)

```typescript
// ห้าม import Prisma ใน file นี้ — interface เท่านั้น

export type EtaxDocType = "TAX_INVOICE" | "DEBIT_NOTE" | "CREDIT_NOTE" | "WHT_CERT" | "E_RECEIPT";
export type EtaxStatus = "DRAFT" | "SIGNED" | "SUBMITTED" | "ACKED" | "REJECTED" | "CANCELLED" | "PENDING_RETRY";

export interface GenerateFromARInput {
  companyId: string;
  arInvoiceId: string;
  idempotencyKey: string;     // "ETAX-AR-{arInvoiceId}"
}

export interface GenerateFromAPWhtInput {
  companyId: string;
  apBillId: string;
  idempotencyKey: string;     // "ETAX-AP-WHT-{apBillId}"
}

export interface EtaxDocResult {
  etaxDocumentId: string;
  docId: string;
  type: EtaxDocType;
  status: EtaxStatus;
  idempotencyKey: string;
}

export interface SignInput {
  etaxDocumentId: string;
  companyId: string;
  // private key reference — ไม่ส่งตัว key ตรง ๆ; ดึงจาก HSM / secret store ใน impl
  certRef: string;            // identifier อ้าง secret store (ไม่ใช่ key จริง)
}

export interface SubmitInput {
  etaxDocumentId: string;
  companyId: string;
  idempotencyKey: string;
}

export interface SubmitResult {
  submissionId: string;
  ackCode: string;
  status: EtaxStatus;
  latencyMs: number;
}

export interface ReconcileInput {
  companyId: string;
  date: string;               // "YYYY-MM-DD" — วันที่ตรวจ
}

export interface ReconcileResult {
  checked: number;
  updated: number;
  drifted: { etaxDocumentId: string; prevStatus: EtaxStatus; newStatus: EtaxStatus }[];
}

export interface CancelInput {
  etaxDocumentId: string;
  companyId: string;
  reason: string;
  idempotencyKey: string;
  workflowInstanceId?: string;
}

// ---- Port interfaces ----

export interface EtaxService {
  // สร้าง XML จาก AR Invoice — idempotent (เรียกซ้ำ = return ผลเดิม)
  generateFromAR(input: GenerateFromARInput): Promise<EtaxDocResult>;
  // สร้าง WHT Certificate จาก AP Bill — idempotent
  generateFromAPWHT(input: GenerateFromAPWhtInput): Promise<EtaxDocResult>;
  // ยกเลิก document (DRAFT / SIGNED → CANCELLED); SUBMITTED/ACKED → ต้องออก Credit Note
  cancel(input: CancelInput): Promise<EtaxDocResult>;
  getDocument(etaxDocumentId: string, companyId: string): Promise<EtaxDocResult | null>;
}

export interface EtaxSigner {
  // sign XML ด้วย XAdES-T — return signed XML blob
  // ⚠ VERIFY: ต้องใช้ lib ที่ RD รับรอง (xades-js หรือ RD-provided) — ตรวจสอบก่อน impl
  sign(input: SignInput): Promise<{ signedXml: string; certSerialUsed: string }>;
}

export interface EtaxSubmitter {
  // ส่ง RD API — retry ตาม backoff policy (§9.5)
  submit(input: SubmitInput): Promise<SubmitResult>;
}

export interface EtaxReconciler {
  // ตรวจ status drift กับ RD (เรียก nightly)
  reconcile(input: ReconcileInput): Promise<ReconcileResult>;
}
```

---

## 4. XML Formats

> ⚠ VERIFY: Schema version และ CustomizationID ต้องตรวจสอบกับ RD portal ล่าสุดก่อน implement ทุกครั้ง ข้อมูลด้านล่างอิงจาก etax-mapping.md (WU-103) ซึ่งเป็น advisory — อาจมีการเปลี่ยนแปลง

### 4.1 e-Tax Invoice (UBL 2.1 Thailand Profile)

```xml
<!-- ⚠ VERIFY: CustomizationID + ProfileID — ตรวจสอบ RD portal ก่อน impl -->
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2">

  <!-- Header -->
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <!-- ⚠ VERIFY: ค่า CustomizationID ที่ RD กำหนดล่าสุด -->
  <cbc:CustomizationID>urn:rd:thailand:invoice:1.0</cbc:CustomizationID>
  <cbc:ID>INV-2026-00001</cbc:ID>           <!-- docId unique ต่อ company -->
  <cbc:IssueDate>2026-05-16</cbc:IssueDate>
  <cbc:InvoiceTypeCode>388</cbc:InvoiceTypeCode> <!-- 388=Tax Invoice, 380=Commercial -->
  <cbc:DocumentCurrencyCode>THB</cbc:DocumentCurrencyCode>

  <!-- Seller (AccountingSupplierParty) -->
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>1234567890123</cbc:CompanyID> <!-- TIN 13 หลัก + checksum -->
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>บริษัท KX จำกัด</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>

  <!-- Buyer (AccountingCustomerParty) — optional สำหรับ B2C -->
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>9876543210123</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingCustomerParty>

  <!-- Line Items -->
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="EA">10</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="THB">1000.00</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Description>สินค้า/บริการ</cbc:Description>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="THB">100.00</cbc:PriceAmount>
    </cac:Price>
  </cac:InvoiceLine>

  <!-- Tax Total -->
  <cac:TaxTotal>
    <!-- ⚠ VERIFY: VAT rate 7% ณ วันที่ implement — อาจเปลี่ยนแปลงตามประกาศราชกิจจา -->
    <cbc:TaxAmount currencyID="THB">70.00</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="THB">1000.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="THB">70.00</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:Percent>7</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>

  <!-- Monetary Total -->
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="THB">1000.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="THB">1000.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="THB">1070.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="THB">1070.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>

  <!-- Digital Signature (XAdES-T) — เพิ่มโดย EtaxSigner.sign() -->
  <!-- ⚠ VERIFY: signature element placement ตาม RD spec -->

</Invoice>
```

### 4.2 WHT Certificate (50 ทวิ)

```xml
<!-- ⚠ VERIFY: WHT XML schema version จาก RD portal ล่าสุด -->
<WhtCertificate xmlns="urn:rd:thailand:wht:certificate:1.0">

  <CertificateNumber>26-000001</CertificateNumber>  <!-- YY-NNNNNN -->
  <IssueDate>2026-05-16</IssueDate>

  <!-- ผู้หักภาษี (Withholder) -->
  <WithholderInfo>
    <TaxId>1234567890123</TaxId>
    <NameTh>บริษัท KX จำกัด</NameTh>
    <BranchCode>00000</BranchCode>
  </WithholderInfo>

  <!-- ผู้ถูกหัก (Payee) -->
  <PayeeInfo>
    <TaxId>9876543210123</TaxId>     <!-- หรือบัตรประชาชน 13 หลัก -->
    <NameTh>ผู้รับค่าจ้าง จำกัด</NameTh>
  </PayeeInfo>

  <!-- รายการหักภาษี -->
  <WhtItems>
    <WhtItem>
      <IncomeType>040</IncomeType>    <!-- ⚠ VERIFY: income type codes จาก RD -->
      <IncomeDescription>ค่าบริการ</IncomeDescription>
      <PaymentDate>2026-05-16</PaymentDate>
      <GrossAmount currencyID="THB">10000.00</GrossAmount>
      <!-- ⚠ VERIFY: WHT rate 3% สำหรับ service — ตรวจสอบกับ etax-mapping.md §4 -->
      <WhtRate>3</WhtRate>
      <WhtAmount currencyID="THB">300.00</WhtAmount>
    </WhtItem>
  </WhtItems>

  <TotalGrossAmount currencyID="THB">10000.00</TotalGrossAmount>
  <TotalWhtAmount currencyID="THB">300.00</TotalWhtAmount>

  <!-- Digital Signature — เพิ่มโดย EtaxSigner.sign() -->
</WhtCertificate>
```

### 4.3 Field Mapping — KX AR/AP → XML

| KX Field | Model | XML Element | หมายเหตุ |
|---|---|---|---|
| `ArInvoice.number` | AR | `cbc:ID` | unique ต่อ companyId |
| `ArInvoice.invoiceDate` | AR | `cbc:IssueDate` | แปลง TH timezone → UTC |
| `Company.taxId` (seller) | RdProfile | `cac:AccountingSupplierParty…CompanyID` | validate 13 หลัก + checksum |
| `Customer.taxId` | AR Customer | `cac:AccountingCustomerParty…CompanyID` | optional B2C |
| `ArInvoiceLine.amount` (BigInt satang) | AR | `cbc:LineExtensionAmount` | ÷100 → 2 decimal |
| `ArInvoice.vatAmount` (BigInt satang) | AR | `cbc:TaxAmount` | ÷100 |
| `ArInvoice.totalAmount` (BigInt satang) | AR | `cbc:PayableAmount` | ÷100 |
| `ApBill.whtAmount` (BigInt satang) | AP | `WhtAmount` | ÷100 |
| `ApBill.whtRate` (basis points) | AP | `WhtRate` | ÷100 → % |
| `ApBill.vendor.taxId` | AP Vendor | `PayeeInfo.TaxId` | 13 หลัก |
| `WhtCertNumber.sequenceNumber` | WHT | `CertificateNumber` | format `YY-NNNNNN` |

---

## 5. RBAC

| Resource | Action | Roles | Predicate |
|---|---|---|---|
| `EtaxDocument` | `etax:read` | ACCOUNTANT, FINANCE_MANAGER, AUDITOR | by `companyId` |
| `EtaxDocument` | `etax:generate` | ACCOUNTANT, FINANCE_MANAGER | by `companyId` + period OPEN |
| `EtaxDocument` | `etax:sign` | AUTHORIZED_SIGNER (+ 2FA required) | by `companyId`; ต้องมี `certRef` ในระบบ |
| `EtaxDocument` | `etax:submit` | AUTHORIZED_SIGNER | by `companyId`; เฉพาะ status=SIGNED |
| `EtaxDocument` | `etax:cancel` | SENIOR_FINANCE_MANAGER (+ audit trail) | by `companyId`; เฉพาะ status=DRAFT/SIGNED |
| `EtaxDocument` | `etax:cancel` (submitted) | FINANCE_MANAGER + AUDITOR | by `companyId`; ต้องออก Credit Note |
| `EtaxReconciler` | `etax:reconcile` | SYSTEM (nightly cron), FINANCE_MANAGER | by `companyId` |
| `RdProfile` | `etax:config` | SYS_ADMIN | by `companyId` |

RBAC rules เพิ่มใน `service/rbac/rbacService.ts`:

```typescript
// เพิ่ม rules ใหม่ (ต่อจาก 19 rules ปัจจุบัน)
{ resource: "EtaxDocument", action: "read",      roles: ["ACCOUNTANT","FINANCE_MANAGER","AUDITOR"] },
{ resource: "EtaxDocument", action: "generate",  roles: ["ACCOUNTANT","FINANCE_MANAGER"] },
{ resource: "EtaxDocument", action: "sign",      roles: ["AUTHORIZED_SIGNER"] },
{ resource: "EtaxDocument", action: "submit",    roles: ["AUTHORIZED_SIGNER"] },
{ resource: "EtaxDocument", action: "cancel",    roles: ["SENIOR_FINANCE_MANAGER","FINANCE_MANAGER"] },
{ resource: "RdProfile",    action: "config",    roles: ["SYS_ADMIN"] },
```

> **2FA requirement สำหรับ `etax:sign`**: ก่อน sign ต้องผ่าน step-up authentication (TOTP หรือ hardware key) — implement เป็น middleware ใน API adapter; ไม่ใส่ logic ใน port

---

## 6. Audit Trail + Compliance

> ทุก state change ของ EtaxDocument → `auditWrite()` ตาม MASTER §2.4 pattern
> Retention: **5 ปี** ตาม Revenue Code มาตรา 87/3 (⚠ VERIFY ฉบับล่าสุด) — override PDPA default 1 ปี

### 6.1 Events ที่ต้อง Audit

| Event | Trigger | Fields ที่บันทึก |
|---|---|---|
| `ETAX_GENERATED` | generateFromAR / generateFromAPWHT | docId, type, sourceId, companyId |
| `ETAX_SIGNED` | sign() | docId, certSerialUsed, signedAt, actorId |
| `ETAX_SUBMITTED` | submit() | docId, submissionId, attempt, latencyMs |
| `ETAX_ACKED` | ack received | docId, ackCode, ackTimestamp |
| `ETAX_REJECTED` | rejection received | docId, errorCode, errorMessage, attempt |
| `ETAX_CANCELLED` | cancel() | docId, reason, cancelledBy, workflowInstanceId |
| `ETAX_RETRY_SCHEDULED` | backoff trigger | docId, attempt, nextRetryAt |
| `ETAX_RECONCILED` | reconcile() | date, checked, updated, drifted[] |

### 6.2 State Machine

```
DRAFT ──[sign()]──→ SIGNED ──[submit()]──→ SUBMITTED ──[ack OK]──→ ACKED
  │                    │                       │
  │                    │                   [ack error]──→ REJECTED ──[manual fix + resubmit]──→ SUBMITTED
  │                    │                       │
  │                    │                   [network err]──→ PENDING_RETRY ──[backoff]──→ SUBMITTED
  │                    │
  └──[cancel()]──→ CANCELLED     SIGNED ──[cancel()]──→ CANCELLED
                                 ACKED ──[Credit Note]──→ สร้าง CREDIT_NOTE doc ใหม่ (ไม่แก้ ACKED โดยตรง)
```

> กฎสำคัญ: ห้าม mutate EtaxDocument ที่ status=ACKED โดยตรง — ต้องออก Debit/Credit Note เสมอ (same pattern กับ GL reversal)

### 6.3 Retention

- `EtaxDocument` + `EtaxSubmissionLog`: เก็บ **5 ปี** (RD rule) → archive tier หลังปีที่ 2
- `xmlPayload` + `signatureBlob`: encrypt at rest (AES-256) + access log
- Cross-reference: `docs/reports/evidence/compliance/2026-05/pdpa-assessment.md` §7 (RD 5y override)
- Cross-reference: `docs/reports/evidence/compliance/2026-05/etax-mapping.md` §1.3

---

## 7. Tests

### 7.1 Contract Tests — XML Schema Validation

```typescript
describe("EtaxXmlGenerator — schema validation", () => {
  // ⚠ VERIFY: ใช้ XSD ที่โหลดมาจาก RD portal ล่าสุด ไม่ใช่ hardcode
  it("generateFromAR: produces valid UBL 2.1 XML (passes RD XSD validation)", async () => {
    const xml = await generator.generateTaxInvoiceXml(mockArInvoice);
    const result = await validateXsd(xml, rdTaxInvoiceXsd);
    expect(result.valid).toBe(true);
  });

  it("generateFromAR: TIN 13-digit checksum valid", async () => {
    const xml = await generator.generateTaxInvoiceXml(mockArInvoice);
    const supplierId = extractXmlField(xml, "cac:AccountingSupplierParty…CompanyID");
    expect(validateThaiTin(supplierId)).toBe(true);
  });

  it("generateFromAPWHT: produces valid WHT XML", async () => {
    const xml = await generator.generateWhtXml(mockApBill);
    const result = await validateXsd(xml, rdWhtXsd);
    expect(result.valid).toBe(true);
  });

  it("WHT cert number format: matches YY-NNNNNN", async () => {
    const certNo = await whtNumberService.next("companyId-1", 2026);
    expect(certNo).toMatch(/^\d{2}-\d{6}$/);
  });

  it("BigInt satang → XML decimal: 107_00n → '107.00'", () => {
    expect(formatSatangToDecimal(10700n)).toBe("107.00");
  });
});
```

### 7.2 Signature Verification Contract Test

```typescript
describe("EtaxSigner", () => {
  // ⚠ VERIFY: ต้องใช้ test cert ที่ RD sandbox รับ ไม่ใช่ self-signed ทั่วไป
  it("signed XML: XAdES-T structure present", async () => {
    const { signedXml } = await signer.sign({ etaxDocumentId, companyId, certRef: "test-cert" });
    expect(signedXml).toContain("<xades:QualifyingProperties");
    expect(signedXml).toContain("<xades:SigningTime");
  });

  it("signature verification: tampered XML → invalid", async () => {
    const { signedXml } = await signer.sign({ etaxDocumentId, companyId, certRef: "test-cert" });
    const tampered = signedXml.replace("1000.00", "9999.00");
    const isValid = await verifyXmlSignature(tampered);
    expect(isValid).toBe(false);
  });

  it("cert expired: sign() throws EtaxCertExpiredError", async () => {
    await expect(signer.sign({ certRef: "expired-cert", ... })).rejects.toThrow(EtaxCertExpiredError);
  });
});
```

### 7.3 E2E Integration Test

```
Scenario: AR Invoice → e-Tax → sign → submit → mock RD ack

1. POST /api/ar/invoices (mockArInvoice) → AR_INVOICE_POSTED outbox
2. EtaxService.generateFromAR() triggered → EtaxDocument status=DRAFT
   → latency < 5s (acceptance criterion)
3. EtaxSigner.sign() → status=SIGNED
4. EtaxSubmitter.submit() → mock RD API returns ack code "00" → status=ACKED
5. GET /api/etax/documents/:id → status=ACKED, ackCode="00", submissionId=present
6. EtaxSubmissionLog: attempt=1, outcome=SUCCESS
7. Audit log: ETAX_GENERATED → ETAX_SIGNED → ETAX_SUBMITTED → ETAX_ACKED
```

### 7.4 Idempotency Tests

```typescript
it("generateFromAR with same idempotencyKey: second call returns same doc", async () => {
  const r1 = await etaxService.generateFromAR({ arInvoiceId: "inv-1", idempotencyKey: "ETAX-AR-inv-1", ... });
  const r2 = await etaxService.generateFromAR({ arInvoiceId: "inv-1", idempotencyKey: "ETAX-AR-inv-1", ... });
  expect(r1.etaxDocumentId).toBe(r2.etaxDocumentId);
  const logs = await prisma.etaxSubmissionLog.count({ where: { etaxDocumentId: r1.etaxDocumentId } });
  expect(logs).toBe(0); // ยังไม่ submit
});

it("submit with same docId: second call returns same submissionId (no duplicate log)", async () => {
  const s1 = await submitter.submit({ etaxDocumentId: "doc-1", idempotencyKey: "SUBMIT-doc-1", ... });
  const s2 = await submitter.submit({ etaxDocumentId: "doc-1", idempotencyKey: "SUBMIT-doc-1", ... });
  expect(s1.submissionId).toBe(s2.submissionId);
  const logCount = await prisma.etaxSubmissionLog.count({ where: { etaxDocumentId: "doc-1" } });
  expect(logCount).toBe(1); // ไม่เพิ่ม log ซ้ำ
});
```

### 7.5 Error Path Tests

```typescript
it("RD API timeout: status=PENDING_RETRY, retryCount incremented", async () => {
  mockRdApi.timeout();
  await submitter.submit({ etaxDocumentId, idempotencyKey });
  const doc = await prisma.etaxDocument.findUnique({ where: { id: etaxDocumentId } });
  expect(doc?.status).toBe("PENDING_RETRY");
  const log = await prisma.etaxSubmissionLog.findFirst({ where: { etaxDocumentId } });
  expect(log?.outcome).toBe("TIMEOUT");
});

it("RD XML schema validation fail: outcome=SCHEMA_ERROR, no retry", async () => {
  mockRdApi.rejectSchema("SCHEMA_INVALID");
  await submitter.submit({ ... });
  const doc = await prisma.etaxDocument.findUnique({ ... });
  expect(doc?.status).toBe("REJECTED");
  expect(doc?.errorCode).toBe("SCHEMA_INVALID");
});

it("cert expired: EtaxCertExpiredError thrown, audit log created", async () => {
  await expect(signer.sign({ certRef: "expired" })).rejects.toThrow(EtaxCertExpiredError);
  // ตรวจว่า audit log ถูกสร้าง
});

it("WHT cert number sequence: concurrent creates for same company/year → no duplicate", async () => {
  const results = await Promise.all(
    Array.from({ length: 5 }).map((_, i) =>
      whtNumberService.next("company-1", 2026)
    )
  );
  const unique = new Set(results);
  expect(unique.size).toBe(5); // ไม่มี duplicate sequence
});
```

---

## 8. Acceptance Criteria (WU-212)

### 8.1 Functional (จาก WU-212 EXECUTION_PLAN)

☐ AR invoice → e-Tax XML สร้างได้ตาม RD format ล่าสุด (UBL 2.1 Thailand profile)<br>
☐ AP bill WHT → e-Withholding Certificate XML (50 ทวิ / ภ.ง.ด.3 / ภ.ง.ด.53)<br>
☐ RD API submission + retry + ack handling ครบ flow<br>
☐ Compliance evidence ที่ `docs/reports/evidence/etax/2026-XX/`<br>
☐ Debit Note / Credit Note flow เชื่อมกับ AR ต้นฉบับ<br>
☐ Cancellation flow: DRAFT/SIGNED → CANCELLED; ACKED → Credit Note<br>

### 8.2 Technical

☐ ทุก mutation path มี `idempotencyKey` + outbox event<br>
☐ BigInt satang ตลอด — ห้าม `Float` / `Decimal` ใน amount field<br>
☐ XML schema validation pass (RD XSD) ก่อน sign<br>
☐ XAdES-T signature ถูกต้อง (⚠ VERIFY กับ test cert จาก CA จริง)<br>
☐ RBAC: `etax:sign` / `etax:submit` ต้องผ่าน step-up auth (2FA)<br>
☐ Audit trail ครบทุก state transition ตาม §6.1<br>
☐ 5-year retention policy บังคับใช้ (ไม่ delete ก่อน 5 ปี)<br>
☐ `npm run typecheck` pass (ไม่มี error ใหม่)<br>
☐ Contract tests + idempotency tests + error path tests pass<br>
☐ E2E: AR.post() → e-Tax generated **ภายใน 5 วินาที** → sign → submit → mock ack<br>

### 8.3 Performance

☐ 95th percentile submission latency < **30 วินาที** (end-to-end รวม RD API round-trip)<br>
☐ XML generation latency < 1 วินาที (local, ไม่รวม sign)<br>
☐ Nightly reconciliation เสร็จภายใน 5 นาที สำหรับ ≤ 10,000 documents ต่อ company<br>

### 8.4 WHT Numbering

☐ WHT cert number follows RD format: `YY-NNNNNN` (2-digit year + 6-digit sequence)<br>
☐ Sequence reset ต่อปีภาษี ต่อ company<br>
☐ Concurrent cert creation: ไม่มี duplicate sequence (optimistic lock หรือ atomic increment)<br>

### 8.5 Reconciliation

☐ `EtaxReconciler.reconcile()` รันทุกคืน (nightly cron) → อัปเดต status drift<br>
☐ Documents ที่ค้างใน `SUBMITTED` นาน > 24 ชั่วโมง → alert + manual review queue<br>

---

## 9. Open Questions / Decisions Needed

### 9.1 Digital Certificate CA (ต้องการ decision — 🔴 blocker ก่อน implement sign)

**คำถาม**: เลือก CA ที่ RD รับรองรายใด?

**Recommendation**: ใช้ CA-Thailand (TDID — บริษัท ไทยดิจิตัล ไอดี จำกัด) เพราะ:
- RD ระบุชื่อในรายการ approved CA อย่างเป็นทางการ
- เป็น government-affiliated → ความน่าเชื่อถือสูงกับ auditor ไทย

**Alternatives**: CAT Telecom, INET (⚠ VERIFY รายการ approved CA ปัจจุบัน จาก ETDA)

**Cost estimate**: ~1,500–5,000 THB/cert/year (ตาม etax-mapping.md §5)

**Owner**: infra-engineer + compliance-officer (ต้องยืนยันก่อน WU-212 start)

### 9.2 Signing Key Storage (ต้องการ decision — 🟠 security)

**คำถาม**: เก็บ private key ที่ไหน?

**Recommendation**:
- **Production**: HSM (Hardware Security Module) หรือ KMS (AWS KMS / GCP Cloud HSM) — ห้ามเก็บ private key ใน DB
- **Development / test**: encrypted file (PKCS#12) + passphrase จาก env var (`ETAX_CERT_PASSPHRASE`)
- ห้าม hardcode key หรือ log key ใดๆ (ตาม CLAUDE §5 Absolute Prohibition)

**Owner**: infra-engineer (ต้องเลือกก่อน implement EtaxSigner)

### 9.3 RD API Endpoint (⚠ VERIFY — LOW confidence)

**คำถาม**: URL ของ RD Host-to-Host API production vs sandbox คืออะไร?

⚠ VERIFY: ต้องตรวจสอบ URL จาก RD portal โดยตรง (`https://etax.rd.go.th/`) — ห้ามใช้ URL จากความจำ เพราะอาจเปลี่ยนแปลง

**แนวทาง**: เก็บใน env var เท่านั้น
```bash
RD_API_ENDPOINT_SANDBOX=https://...   # ⚠ VERIFY ค่าจริง
RD_API_ENDPOINT_PROD=https://...      # ⚠ VERIFY ค่าจริง
```

**Owner**: compliance-officer agent (ดึงจาก RD Implementation Guide ฉบับล่าสุด)

### 9.4 Customer e-Tax Delivery Method (ต้องการ decision)

**คำถาม**: ส่งใบกำกับให้ลูกค้าผ่านช่องทางใด?

**Recommendation**: ทั้งสองช่องทาง
1. **Email**: PDF + XML attachment (ต้องมี customer consent — PDPA)
2. **Portal**: ลูกค้า login ดาวน์โหลดเองผ่าน `src/app/(protected)/etax/`

Phase 2 MVP: email ก่อน → portal ใน Phase 3

**Owner**: product owner + compliance-officer (PDPA consent mechanism)

### 9.5 Retry Strategy บน RD Downtime

**Recommendation** (เป็น spec สำหรับ EtaxSubmitter):

| Attempt | Delay | Action |
|---|---|---|
| 1 | immediate | first try |
| 2 | 1 นาที | auto retry |
| 3 | 5 นาที | auto retry |
| 4 | 30 นาที | auto retry |
| 5 | 1 ชั่วโมง | auto retry + notify finance team |
| > 5 (> 24h) | manual | status=PENDING_RETRY → manual review queue |

**Owner**: technical lead (ตัดสินใจ max retry count + notification channel ก่อน implement)

### 9.6 VAT Rate 7% (⚠ VERIFY)

⚠ VERIFY: อัตรา VAT 7% อาจเปลี่ยนแปลงตามประกาศ พรฎ. ทุกปี — ต้องเก็บเป็น configurable value ใน DB ไม่ใช่ hardcode; ตรวจสอบกับ etax-mapping.md §3

**แนวทาง**: เพิ่ม `TaxRateConfig` model เล็กๆ หรือเก็บใน `RdProfile.vatRateBps` (basis points เช่น 700 = 7.00%)

### 9.7 XML Signing Library

⚠ VERIFY: library ที่ RD รับรองสำหรับ XAdES-T ใน Node.js ยังไม่มีข้อมูลที่ verified — ตัวเลือกที่รู้จัก ได้แก่ `xades-js` (⚠ VERIFY stars/maturity) หรือ RD-provided SDK (ถ้ามี)

**กฎ CLAUDE §6**: new lib <100★ หรือ <1 ปี → flag adoption risk ก่อน add to `package.json`

**Owner**: technical lead + compliance-officer (ตรวจสอบ RD SDK availability ก่อน)

---

## 10. Integration กับ Modules อื่น

### 10.1 AR (WU-206) — Trigger e-Tax Invoice

```typescript
// AR service — หลัง invoice posted
await tx.outbox.insert({
  type: "AR_INVOICE_POSTED",
  payload: {
    companyId,
    arInvoiceId: invoice.id,
    invoiceNumber: invoice.number,
    totalAmount: invoice.totalAmount,     // BigInt satang
    vatAmount: invoice.vatAmount,         // BigInt satang
    idempotencyKey: `ETAX-AR-${invoice.id}`,
  },
});

// EtaxService listens → generateFromAR()
// แยก service เพื่อไม่ให้ AR tx ผูกกับ e-Tax generation latency
```

**SLA**: e-Tax document ต้องสร้างภายใน 5 วินาทีหลัง `AR_INVOICE_POSTED` (acceptance criterion)

### 10.2 AP (WU-207) — Trigger WHT Certificate

```typescript
// AP service — หลัง bill posted + มี WHT
if (bill.whtAmount > 0n) {
  await tx.outbox.insert({
    type: "AP_BILL_POSTED_WITH_WHT",
    payload: {
      companyId,
      apBillId: bill.id,
      vendorId: bill.vendorId,
      whtAmount: bill.whtAmount,          // BigInt satang
      whtRate: bill.whtRateBps,           // basis points
      idempotencyKey: `ETAX-AP-WHT-${bill.id}`,
    },
  });
}
// EtaxService listens → generateFromAPWHT()
```

### 10.3 Multi-Company (WU-204)

- แต่ละ `companyId` มี `RdProfile` แยก (TIN, cert, endpoint)
- WHT cert numbering เป็น sequence แยกต่อ `(companyId, year)`
- ห้ามข้ามข้อมูล company ใน XML generation (row-level isolation เคร่งครัด)

### 10.4 Workflow (WU-205) — Approval ก่อน Submit

```typescript
// High-value invoice (threshold ต้องการ decision — เช่น > ฿1,000,000)
if (invoice.totalAmount > HIGH_VALUE_THRESHOLD) {
  await workflowService.createInstance({
    type: "ETAX_SUBMIT_APPROVAL",
    referenceId: etaxDocument.id,
    requestedBy: actorId,
  });
  // status = SIGNED + รอ workflow approval ก่อน submit
}
```

### 10.5 GL (WU-203) — ไม่ post ตรง

e-Tax module ไม่สร้าง GL entry โดยตรง — GL entries สร้างจาก AR/AP ตามปกติ ผ่าน outbox `GL_POST_REQUEST`. e-Tax เป็น compliance layer ที่ขนานกัน ไม่ใช่แหล่งบันทึกบัญชี

---

## References

- **Cross-references**: [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md) · [FIXED_ASSET_SPEC](./FIXED_ASSET_SPEC.th.md) · [MULTI_COMPANY_DESIGN](./MULTI_COMPANY_DESIGN.th.md) · [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md)
- **Compliance baseline**: `docs/reports/evidence/compliance/2026-05/etax-mapping.md` (WU-103 deliverable)
- **PDPA retention**: `docs/reports/evidence/compliance/2026-05/pdpa-assessment.md` §7
- **Digital signature**: `docs/reports/evidence/compliance/2026-05/iso27001-gap.md` (A.10.2)
- **Thai regulations**: ประมวลรัษฎากร มาตรา 87/3 · พรบ.บัญชี พ.ศ.2543 · ระบบ e-Tax Invoice & e-Receipt (กรมสรรพากร)
- **Standards**: UBL 2.1 · XAdES-T (ETDA) · ISO 27001 A.10 (Cryptography)
- **External** (⚠ VERIFY ก่อนใช้): RD e-Tax portal `https://etax.rd.go.th/` · ETDA `https://www.etda.or.th/`
- **WU**: WU-212 (implementation) · WU-203 (GL) · WU-206 (AR — depends_on) · WU-207 (AP — depends_on) · WU-204 (Multi-Company) · WU-205 (Workflow)
- **ADR**: `docs/reports/decisions/ARCHITECTURE_DECISION_2026-05.md` (dual-track service layer)
- **Outbox schema**: `docs/schemas/outbox_event.schema.json`

---

> **Version**: v1.0.0 · **Date**: 2026-05-16 · **Status**: draft (review pending)
> **Author**: erp-module-architect · **Do NOT implement until WU-212 claimed via `scripts/claim.ts acquire`**
> **Compliance Officer review required** before: (1) CA selection finalized, (2) RD API endpoint confirmed, (3) XML schema version verified
