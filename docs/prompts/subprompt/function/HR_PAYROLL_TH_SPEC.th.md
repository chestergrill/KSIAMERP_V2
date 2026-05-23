# HR_PAYROLL_TH_SPEC (TH) — Prompt เสริม

**v1.0.0** (2026-05-16) · **🟡 SPEC** (P1 — Phase 3 Batch H; gated by WU-203 GL) · **Parent**: [MASTER §2 + §11](../../MASTER_PROMPT.th.md) · **Related**: [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md) · [MULTI_COMPANY_DESIGN](./MULTI_COMPANY_DESIGN.th.md) · [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md) · [ETAX_SPEC](./ETAX_SPEC.th.md)

> **Status**: draft (review pending) · **Source**: WU-309 strategic decision BUILD IN-HOUSE (2026-05-16) + research §3.4 (Workday Worker abstraction lesson)

---

## 1. วัตถุประสงค์

HR Core + Payroll TH module รองรับ:

- **Worker Domain**: บันทึก employee, contractor, intern, agency worker ด้วย entity เดียว (Workday-style) พร้อม lifecycle ครบ (สรรหา → ว่าจ้าง → โอนย้าย → เลิกจ้าง)
- **Org Structure**: แผนก/ตำแหน่ง/สายงานบังคับบัญชา + org chart
- **Attendance & Leave**: บันทึกเวลาทำงาน + ลา + balance accrual
- **Payroll Engine**: คำนวณเงินเดือนไทย — salary + OT + allowances + SSF (ประกันสังคม) + WHT (ภาษีหัก ณ ที่จ่าย) + net pay
- **Thai Tax Compliance**: ภาษีเงินได้บุคคลธรรมดา progressive brackets + ยื่น ภ.ง.ด.1/1ก/91 + กท.20 SSF
- **Pay Slip**: สร้าง + ส่งอีเมล pay slip ดิจิทัล
- **GL Integration**: post payroll journal entry ผ่าน outbox ไปยัง GL (WU-203)

**ถ้าไม่มี**: ลูกค้าต้องใช้ Bplus/Tigersoft แยก → vendor lock-in + revenue split + ข้อมูล HR ไม่เชื่อมกับ GL/Workflow ทำให้ audit trail ขาดหาย

### 1.1 Strategic Decision: BUILD IN-HOUSE

**การตัดสินใจ (2026-05-16, user approved)**: สร้าง HR Core + Payroll engine ใน KX เอง แทนการใช้ partner adapter

| เกณฑ์ | BUILD IN-HOUSE | Partner (Bplus/Tigersoft) |
|---|---|---|
| Control Thai tax rules | ✅ อัปเดตได้เองทันทีที่ RD เปลี่ยน | ❌ รอ vendor update |
| Vendor lock-in | ✅ ไม่มี | ❌ สูง |
| Revenue split | ✅ 100% KX | ❌ แบ่ง 20-40% |
| Customer trust | ✅ data อยู่ใน KX ทั้งหมด | ⚠ data ออกนอก system |
| Effort | ❌ 60h+ | ✅ ~20h adapter |
| Maintenance burden | ❌ ต้องตาม TRD ทุกปี | ✅ vendor จัดการ |

**บทเรียน Workday (research §3.4)**: Universal "Worker" entity ที่รวม employee/contractor/intern เข้าด้วยกันคือ differentiator สำคัญ — ช่วย report cross-type, RBAC ง่ายขึ้น, HR analytics มองภาพรวม workforce ได้

### 1.2 Scope

| ในขอบเขต (v1) | นอกขอบเขต (defer) |
|---|---|
| Worker entity lifecycle (hire/promote/terminate) | Recruitment ATS (applicant tracking) |
| Org structure: department/position/branch | Learning Management System (LMS) |
| Monthly payroll calc: salary + OT + allowances | KPI-based performance management |
| SSF (ประกันสังคม) ทั้ง employee + employer | Provident Fund (กองทุนสำรองเลี้ยงชีพ) API integration |
| WHT (ภาษีหัก ณ ที่จ่าย) progressive + cumulative | Foreign worker work permit tracking (Phase 2) |
| ภ.ง.ด.1/1ก/91 export (XML + PDF) | Multi-currency payroll (FX workers — Phase 4) |
| กท.20 SSF monthly report | Bonus KPI calculation engine |
| Pay slip PDF generation + email | Equity/ESOP management |
| GL payroll JE via outbox | PVD (Provident Fund) direct submission |
| Leave: annual/sick/personal/maternity/unpaid | Biometric hardware integration (stub port only) |
| Attendance time clock (manual/PWA) | Recruitment portal |
| Severance calculation (Thai Labor Protection Act) | Insurance benefits (health/life broker API) |
| Tax bracket annual config via admin UI | |

### 1.3 Relationship ระหว่างโมดูล

```
HR Admin UI (Protected /hr/)
        │
        ├──→ WorkerService ──→ MongoDB (Worker/Org models)
        ├──→ TimeAttendanceService ──→ MongoDB (TimeClock/Leave)
        │
        ▼
PayrollEngine.calculatePayroll(periodId)
        │
        ├──→ TaxCalcEngine ──→ TaxBracketTable / SsfRate / AllowanceDeductionConfig
        │                       ⚠ VERIFY: อัปเดตตามพรฎ. ทุกปี
        │
        ├──→ outbox [GL_POST_REQUEST] ──→ GL JournalEntry (WU-203)
        │          (Salaries/WHT Payable/SSF Payable/Bank)
        │
        ├──→ outbox [PAYROLL_COMPLETED] ──→ WU-312 CDC (analytics)
        │
        ├──→ PayslipService ──→ PDF generation → email delivery
        │
        ├──→ WorkflowEngine (WU-205) ──→ Leave approval / Salary adjustment approval
        │
        ├──→ EtaxService (WU-212) ──→ ภ.ง.ด.1/1ก/91/กท.20 submission
        │
        └──→ PWA (WU-302) ──→ mobile clock-in / payslip view
```

---

## 2. Domain Model

> **Money representation**: `BigInt` (หน่วย satang = THB × 100) ตาม WU-201 decision. ห้ามใช้ `Float` หรือ `Decimal` สำหรับ amount field ทุกตัว.
> `companyId` required ทุก model (row-level isolation ตาม MULTI_COMPANY_DESIGN §2).
> **PII fields** (NID, bankAccount, promptPayId, taxId): encrypt at rest ด้วย AES-256-GCM; key จาก KMS/env vault. ห้าม log.

### 2.1 Enums

```prisma
enum WorkerType {
  EMPLOYEE         // พนักงานประจำ
  CONTRACTOR       // ผู้รับจ้าง/ฟรีแลนซ์
  INTERN           // นักศึกษาฝึกงาน
  AGENCY_WORKER    // พนักงานจากบริษัทรับจัดหาแรงงาน
}

enum WorkerStatus {
  ACTIVE
  ON_LEAVE         // ลาระยะยาว (เช่น ลาคลอด)
  SUSPENDED        // พักงานระหว่างสอบสวน
  TERMINATED
  PROBATION        // ทดลองงาน
}

enum Gender { MALE FEMALE OTHER PREFER_NOT_TO_SAY }

enum MaritalStatus { SINGLE MARRIED DIVORCED WIDOWED }

enum PayFrequency { MONTHLY BI_WEEKLY WEEKLY }

enum AllowanceType {
  POSITION         // ค่าตำแหน่ง
  TRAVEL           // ค่าเดินทาง (taxable = false ถ้า reimburse จริง)
  MEAL             // ค่าอาหาร
  HOUSING          // ค่าที่พัก
  PHONE            // ค่าโทรศัพท์
  COST_OF_LIVING   // ค่าครองชีพ
  SHIFT            // ค่ากะ
  SPECIAL          // พิเศษ (กำหนดเองต่อคน)
}

enum DeductionType {
  LOAN             // เงินกู้บริษัท
  ADVANCE          // เงินเบิกล่วงหน้า
  ABSENCE          // หักขาดงาน
  LATE             // หักมาสาย
  UNIFORM          // ค่าชุด uniform
  OTHER
}

enum LeaveType {
  ANNUAL           // ลาพักร้อน
  SICK             // ลาป่วย
  PERSONAL         // ลากิจ
  MATERNITY        // ลาคลอด (98 วัน กม.แรงงาน)
  PATERNITY        // ลาเลี้ยงดูบุตร (ชาย)
  ORDINATION       // ลาบวช
  MILITARY         // ลาเพื่อรับราชการทหาร
  UNPAID           // ลาไม่รับเงิน
  PUBLIC_HOLIDAY   // วันหยุดนักขัตฤกษ์ (reference only — ไม่ submit)
}

enum LeaveRequestStatus { PENDING APPROVED REJECTED CANCELLED }

enum PayrollPeriodStatus {
  DRAFT       // เปิดงวด ยังไม่คำนวณ
  CALCULATED  // คำนวณแล้ว รอ review
  APPROVED    // ผ่าน approval workflow
  PAID        // จ่ายเงินแล้ว
  LOCKED      // ปิดงวด ห้ามแก้ไข
}

enum PaymentMethod { BANK_TRANSFER PROMPT_PAY CASH CHEQUE }

enum ClockMethod { MANUAL BIOMETRIC PWA_GPS PWA_QR }

enum TerminationReason {
  RESIGNATION          // ลาออก
  END_OF_CONTRACT      // สัญญาครบกำหนด
  DISMISSAL_WITH_CAUSE // ไล่ออก (มีเหตุ)
  DISMISSAL_NO_CAUSE   // ให้ออก (ไม่มีเหตุ — ต้องจ่าย severance)
  REDUNDANCY           // ลดขนาดองค์กร
  DEATH
  MUTUAL_AGREEMENT     // สมัครใจออก (mutual)
}
```

### 2.2 OrgStructure

```prisma
model Branch {
  id          String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId   String   @db.ObjectId
  code        String   // "HQ", "BKK-01", "CNX-01"
  nameTh      String
  nameEn      String?
  address     Json?    // { street, district, province, postalCode, country }
  taxBranchCode String @default("00000")  // รหัสสาขา VAT ตาม กรมสรรพากร
  isActive    Boolean  @default(true)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  createdBy   String   @db.ObjectId
  updatedBy   String   @db.ObjectId

  departments Department[]
  workers     Worker[]

  @@unique([companyId, code])
  @@index([companyId])
}

model Department {
  id          String      @id @default(auto()) @map("_id") @db.ObjectId
  companyId   String      @db.ObjectId
  branchId    String      @db.ObjectId
  branch      Branch      @relation(fields: [branchId], references: [id])
  code        String      // "HR", "FIN", "OPS"
  nameTh      String
  nameEn      String?
  parentId    String?     @db.ObjectId
  parent      Department? @relation("DeptTree", fields: [parentId], references: [id])
  children    Department[] @relation("DeptTree")
  costCenter  String?     // GL cost center code
  isActive    Boolean     @default(true)
  createdAt   DateTime    @default(now())
  updatedAt   DateTime    @updatedAt
  createdBy   String      @db.ObjectId
  updatedBy   String      @db.ObjectId

  positions   Position[]
  workers     Worker[]

  @@unique([companyId, code])
  @@index([companyId, branchId])
  @@index([companyId, parentId])
}

model Position {
  id                 String     @id @default(auto()) @map("_id") @db.ObjectId
  companyId          String     @db.ObjectId
  departmentId       String     @db.ObjectId
  department         Department @relation(fields: [departmentId], references: [id])
  code               String     // "PM-01", "DEV-SR-01"
  nameTh             String
  nameEn             String?
  level              Int        @default(1)  // 1=entry, 5=director
  defaultSalaryMinBigInt BigInt? // satang — ช่วงเงินเดือนตาม grade
  defaultSalaryMaxBigInt BigInt? // satang
  isActive           Boolean    @default(true)
  createdAt          DateTime   @default(now())
  updatedAt          DateTime   @updatedAt
  createdBy          String     @db.ObjectId
  updatedBy          String     @db.ObjectId

  workers            Worker[]

  @@unique([companyId, code])
  @@index([companyId, departmentId])
}
```

### 2.3 Worker (universal worker entity)

```prisma
// ⚠ PII fields: nationalId, bankAccount, promptPayId — encrypt at rest (AES-256-GCM)
// ห้ามส่ง field เหล่านี้ใน API response โดยตรง — mask เสมอ (last 4 chars)
model Worker {
  id                String       @id @default(auto()) @map("_id") @db.ObjectId
  companyId         String       @db.ObjectId
  branchId          String       @db.ObjectId
  branch            Branch       @relation(fields: [branchId], references: [id])
  departmentId      String       @db.ObjectId
  department        Department   @relation(fields: [departmentId], references: [id])
  positionId        String       @db.ObjectId
  position          Position     @relation(fields: [positionId], references: [id])
  managerId         String?      @db.ObjectId  // self-ref for reporting line
  manager           Worker?      @relation("ReportingLine", fields: [managerId], references: [id])
  directReports     Worker[]     @relation("ReportingLine")

  // Identity
  workerCode        String       // "EMP-2026-001" — auto-generated
  type              WorkerType
  status            WorkerStatus @default(PROBATION)
  legalName         String       // ชื่อนามสกุลตามบัตรประชาชน/passport
  displayName       String       // ชื่อที่ใช้ในระบบ/นามบัตร
  nationality       String       @default("TH")  // ISO 3166-1 alpha-2
  nationalId        String?      // ⚠ ENCRYPTED — NID 13 หลัก (TH) หรือ passport
  birthDate         DateTime?
  gender            Gender?
  marital           MaritalStatus?
  address           Json?        // { street, district, province, postalCode, country }
  email             String?
  phone             String?
  photoUrl          String?

  // Employment dates
  employmentStart   DateTime
  employmentEnd     DateTime?    // null = ยังทำงานอยู่
  terminationReason TerminationReason?
  terminationNote   String?      // เหตุผลเพิ่มเติม (สำหรับ audit)
  probationEndDate  DateTime?    // วันครบทดลองงาน

  // Payroll PII — all encrypted
  bankName          String?
  bankBranch        String?
  bankAccount       String?      // ⚠ ENCRYPTED — เลขที่บัญชี
  promptPayId       String?      // ⚠ ENCRYPTED — เบอร์โทร/NID PromptPay
  taxId             String?      // ⚠ ENCRYPTED — เลขประจำตัวผู้เสียภาษี (= NID สำหรับบุคคลธรรมดา)
  socialSecurityId  String?      // ⚠ ENCRYPTED — เลขประกันสังคม 13 หลัก
  taxAllowances     Json?        // { spouse: bool, children: int, parents: int, parentElderly: int, lifeInsurance: BigInt (satang), pvdRate: int (%) }

  // Audit
  createdAt         DateTime     @default(now())
  updatedAt         DateTime     @updatedAt
  createdBy         String       @db.ObjectId
  updatedBy         String       @db.ObjectId
  version           Int          @default(0)  // optimistic concurrency

  compensations     CompensationPackage[]
  allowances        AllowanceItem[]
  deductions        DeductionItem[]
  timeClocks        TimeClock[]
  leaveRequests     LeaveRequest[]
  leaveBalances     LeaveBalance[]
  payrollRuns       PayrollRun[]

  @@unique([companyId, workerCode])
  @@index([companyId, status])
  @@index([companyId, departmentId])
  @@index([companyId, type])
  @@index([managerId])
}
```

### 2.4 Compensation

```prisma
model CompensationPackage {
  id              String      @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String      @db.ObjectId
  workerId        String      @db.ObjectId
  worker          Worker      @relation(fields: [workerId], references: [id])
  effectiveFrom   DateTime
  effectiveTo     DateTime?   // null = ปัจจุบัน
  baseSalary      BigInt      // satang/เดือน
  payFrequency    PayFrequency @default(MONTHLY)
  payDate         Int         @default(25)  // วันที่จ่ายเงิน (1-31)
  currency        String      @default("THB")
  // Approval
  approvedBy      String?     @db.ObjectId
  approvedAt      DateTime?
  workflowInstanceId String?  @db.ObjectId
  note            String?     // เหตุผลการปรับ
  createdAt       DateTime    @default(now())
  updatedAt       DateTime    @updatedAt
  createdBy       String      @db.ObjectId
  updatedBy       String      @db.ObjectId

  @@index([workerId, effectiveFrom])
  @@index([companyId, effectiveTo])
}

model AllowanceItem {
  id          String        @id @default(auto()) @map("_id") @db.ObjectId
  companyId   String        @db.ObjectId
  workerId    String        @db.ObjectId
  worker      Worker        @relation(fields: [workerId], references: [id])
  type        AllowanceType
  nameTh      String?       // label สำหรับ type=SPECIAL
  amount      BigInt        // satang
  taxable     Boolean       @default(true)  // false = reimburse จริง ไม่รวม taxable income
  frequency   PayFrequency  @default(MONTHLY)
  effectiveFrom DateTime
  effectiveTo   DateTime?
  createdAt   DateTime      @default(now())
  updatedAt   DateTime      @updatedAt
  createdBy   String        @db.ObjectId
  updatedBy   String        @db.ObjectId

  @@index([workerId, effectiveFrom])
  @@index([companyId, type])
}

model DeductionItem {
  id            String        @id @default(auto()) @map("_id") @db.ObjectId
  companyId     String        @db.ObjectId
  workerId      String        @db.ObjectId
  worker        Worker        @relation(fields: [workerId], references: [id])
  type          DeductionType
  nameTh        String?
  totalAmount   BigInt        // satang — ยอดรวมทั้งหมด (เช่น เงินกู้ 120,000 บาท)
  installment   BigInt        // satang — หักต่องวด
  paidAmount    BigInt        @default(0)  // satang — หักไปแล้ว
  remainingAmount BigInt      // satang — คงเหลือ (computed)
  startPeriod   String        // "YYYY-MM"
  endPeriod     String?       // null = หักจนครบ
  createdAt     DateTime      @default(now())
  updatedAt     DateTime      @updatedAt
  createdBy     String        @db.ObjectId
  updatedBy     String        @db.ObjectId

  @@index([workerId, startPeriod])
  @@index([companyId, type])
}
```

### 2.5 Time & Attendance

```prisma
model TimeClock {
  id          String      @id @default(auto()) @map("_id") @db.ObjectId
  companyId   String      @db.ObjectId
  workerId    String      @db.ObjectId
  worker      Worker      @relation(fields: [workerId], references: [id])
  clockIn     DateTime
  clockOut    DateTime?   // null = ยังไม่ clock out
  location    Json?       // { lat: number, lng: number, accuracy: number } — GPS optional
  method      ClockMethod @default(MANUAL)
  note        String?
  isManualAdj Boolean     @default(false)  // true = HR แก้ไขมือ
  adjReason   String?
  adjBy       String?     @db.ObjectId
  createdAt   DateTime    @default(now())
  updatedAt   DateTime    @updatedAt
  createdBy   String      @db.ObjectId
  updatedBy   String      @db.ObjectId

  @@index([workerId, clockIn])
  @@index([companyId, clockIn])
}

model LeaveRequest {
  id              String             @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String             @db.ObjectId
  workerId        String             @db.ObjectId
  worker          Worker             @relation(fields: [workerId], references: [id])
  type            LeaveType
  startDate       DateTime
  endDate         DateTime
  hours           Int                // จำนวนชั่วโมงลา (รองรับลาครึ่งวัน = 4h)
  reason          String?
  status          LeaveRequestStatus @default(PENDING)
  approvedBy      String?            @db.ObjectId
  approvedAt      DateTime?
  rejectedReason  String?
  workflowInstanceId String?         @db.ObjectId
  balanceAfter    Int?               // hours คงเหลือหลัง approve (snapshot)
  createdAt       DateTime           @default(now())
  updatedAt       DateTime           @updatedAt
  createdBy       String             @db.ObjectId
  updatedBy       String             @db.ObjectId

  @@index([workerId, startDate])
  @@index([companyId, status])
  @@index([workflowInstanceId])
}

model LeaveBalance {
  id          String    @id @default(auto()) @map("_id") @db.ObjectId
  companyId   String    @db.ObjectId
  workerId    String    @db.ObjectId
  worker      Worker    @relation(fields: [workerId], references: [id])
  year        Int       // ปีปฏิทิน (หรือปีบัญชี ตาม company config)
  type        LeaveType
  accrued     Int       // hours — สะสมทั้งปี
  used        Int       // hours — ใช้ไปแล้ว
  carryOver   Int       @default(0)  // hours — ยกมาจากปีก่อน
  remaining   Int       // hours — = accrued + carryOver − used (computed; store for perf)
  updatedAt   DateTime  @updatedAt

  @@unique([workerId, year, type])
  @@index([companyId, year])
}
```

### 2.6 Payroll Calculation

```prisma
model PayrollPeriod {
  id              String             @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String             @db.ObjectId
  periodYearMonth String             // "2026-05" (YYYY-MM)
  payDate         DateTime           // วันที่จ่ายเงินจริง
  cutoffDate      DateTime           // วันที่หยุดนับ attendance/leave
  status          PayrollPeriodStatus @default(DRAFT)
  lockedAt        DateTime?
  lockedBy        String?            @db.ObjectId
  approvedAt      DateTime?
  approvedBy      String?            @db.ObjectId
  workflowInstanceId String?         @db.ObjectId
  note            String?
  createdAt       DateTime           @default(now())
  updatedAt       DateTime           @updatedAt
  createdBy       String             @db.ObjectId
  updatedBy       String             @db.ObjectId

  runs            PayrollRun[]

  @@unique([companyId, periodYearMonth])
  @@index([companyId, status])
}

// PayrollRun = ผลคำนวณต่อ 1 worker ต่อ 1 period
// idempotent: ถ้า recalculate → upsert ตาม [periodId, workerId]
model PayrollRun {
  id                String        @id @default(auto()) @map("_id") @db.ObjectId
  companyId         String        @db.ObjectId
  periodId          String        @db.ObjectId
  period            PayrollPeriod @relation(fields: [periodId], references: [id])
  workerId          String        @db.ObjectId
  worker            Worker        @relation(fields: [workerId], references: [id])

  // Gross components
  baseSalary        BigInt        // satang — เงินเดือนงวดนี้
  overtime          BigInt        @default(0)  // satang — OT (§4.3)
  bonusAmount       BigInt        @default(0)  // satang — bonus (ถ้ามีในงวดนี้)
  taxableAllowances BigInt        @default(0)  // satang — allowances ที่ taxable
  nonTaxAllowances  BigInt        @default(0)  // satang — allowances ที่ non-taxable
  gross             BigInt        // satang — baseSalary + OT + bonus + taxableAllowances

  // Deductions
  ssfEmployee       BigInt        // satang — SSF หัก employee (5%, cap 750 THB = 75,000 satang)
  wht               BigInt        // satang — ภาษีหัก ณ ที่จ่าย (cumulative method)
  otherDeductions   BigInt        @default(0)  // satang — DeductionItems รวม
  totalDeductions   BigInt        // satang — ssfEmployee + wht + otherDeductions

  // Employer cost (ไม่หักจาก worker — บันทึก cost ฝั่ง employer)
  ssfEmployer       BigInt        // satang — SSF นายจ้าง (5%, cap 750 THB)

  // Net
  netPay            BigInt        // satang — gross − totalDeductions

  // Tax calculation snapshot (เก็บ input ไว้ reproduce ได้ทุกเมื่อ)
  annualTaxableIncome BigInt      // satang — สำหรับ WHT calc
  annualTaxBefore   BigInt        // satang — ภาษีประจำปี ณ งวดนี้ (cumulative calc)
  ytdWht            BigInt        // satang — WHT สะสมตั้งแต่ต้นปี ก่อนงวดนี้
  taxYear           Int           // ปีภาษี
  taxBracketSnapshot Json         // snapshot ของ TaxBracketTable ที่ใช้คำนวณ (audit)
  allowanceSnapshot Json          // snapshot ของ taxAllowances ของ worker (audit)

  // Payment
  paymentMethod     PaymentMethod @default(BANK_TRANSFER)
  paidAt            DateTime?

  // GL link
  journalEntryId    String?       @db.ObjectId  // link ไปยัง GL JournalEntry
  outboxEventId     String?       // idempotency: GL_POST_REQUEST event

  // Payslip
  payslip           PayslipDocument?

  idempotencyKey    String        @unique  // "PAYROLL-{companyId}-{periodYearMonth}-{workerId}"
  createdAt         DateTime      @default(now())
  updatedAt         DateTime      @updatedAt
  createdBy         String        @db.ObjectId
  updatedBy         String        @db.ObjectId

  @@unique([periodId, workerId])
  @@index([companyId, periodId])
  @@index([workerId, idempotencyKey])
}

model PayslipDocument {
  id            String     @id @default(auto()) @map("_id") @db.ObjectId
  companyId     String     @db.ObjectId
  payrollRunId  String     @unique @db.ObjectId
  payrollRun    PayrollRun @relation(fields: [payrollRunId], references: [id])
  pdfUrl        String?    // URL ไปยัง PDF ใน object storage
  pdfHash       String?    // SHA-256 ของ PDF (integrity check)
  language      String     @default("th")  // "th" หรือ "th-en" (dual language)
  emailedAt     DateTime?
  viewedAt      DateTime?
  downloadCount Int        @default(0)
  version       Int        @default(1)  // ถ้า recalculate + regenerate → version+1
  createdAt     DateTime   @default(now())
  createdBy     String     @db.ObjectId

  @@index([companyId])
}
```

### 2.7 Thai Tax Configuration (อัปเดตรายปี)

```prisma
// ⚠ VERIFY: ตรวจสอบ brackets กับ TRD portal ทุกปีก่อนใส่ data ใหม่
// URL อ้างอิง: https://www.rd.go.th/publish/6045.0.html (ประมวลรัษฎากร)
model TaxBracketTable {
  id        String   @id @default(auto()) @map("_id") @db.ObjectId
  year      Int      // ปีภาษี (2566, 2567, ...)
  brackets  Json     // Array<{ from: bigint, to: bigint|null, rate: number (%), baseTax: bigint }>
  // ⚠ VERIFY: values ข้างล่างเป็นค่าที่ทราบ ณ เวลา spec เขียน — ต้องตรวจ TRD ก่อน go-live
  // ตัวอย่าง bracket 2567: [
  //   { from: 0, to: 15000000, rate: 0, baseTax: 0 },        // 0 – 150,000 THB
  //   { from: 15000000, to: 30000000, rate: 5, baseTax: 0 }, // 150,001 – 300,000
  //   { from: 30000000, to: 50000000, rate: 10, baseTax: 750000 }, ...
  // ]
  isActive  Boolean  @default(true)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  createdBy String   @db.ObjectId
  updatedBy String   @db.ObjectId

  @@unique([year])
}

model SsfRate {
  id                String   @id @default(auto()) @map("_id") @db.ObjectId
  year              Int      // ปีที่บังคับใช้
  // ⚠ VERIFY: ตรวจสอบกับ สปส. (สำนักงานประกันสังคม) ก่อนนำไปใช้
  employeeRateBps   Int      // basis points เช่น 500 = 5.00%
  employerRateBps   Int      // basis points เช่น 500 = 5.00%
  ceilingSalary     BigInt   // satang — ฐานเงินเดือนสูงสุด เช่น 15,000 THB = 1,500,000 satang
  // สูงสุดที่หักได้: ceilingSalary × rate = 750 THB ต่อเดือน (verify กับ สปส. ปีนั้น)
  isActive          Boolean  @default(true)
  createdAt         DateTime @default(now())
  updatedAt         DateTime @updatedAt
  createdBy         String   @db.ObjectId
  updatedBy         String   @db.ObjectId

  @@unique([year])
}

// ค่าลดหย่อนภาษีเงินได้บุคคลธรรมดา (ประมวลรัษฎากร มาตรา 47)
// ⚠ VERIFY: อัปเดตทุกปีตาม พรฎ. กรมสรรพากร
model AllowanceDeductionConfig {
  id                    String   @id @default(auto()) @map("_id") @db.ObjectId
  year                  Int
  personal              BigInt   // satang — ลดหย่อนส่วนตัว เช่น 60,000 THB = 6,000,000 satang
  spouse                BigInt   // satang — คู่สมรส (ไม่มีรายได้) เช่น 60,000 THB
  childPerPerson        BigInt   // satang — บุตร / คน เช่น 30,000 THB
  childMaxCount         Int      @default(3)  // ⚠ VERIFY: ตรวจสอบจำนวนสูงสุด
  parentPerPerson       BigInt   // satang — บิดา/มารดา อายุ 60+ เช่น 30,000 THB/คน
  parentMaxCount        Int      @default(4)  // บิดา/มารดาทั้งสองฝ่าย
  lifeInsuranceMax      BigInt   // satang — เบี้ยประกันชีวิต สูงสุด 100,000 THB
  healthInsuranceMax    BigInt   // satang — ประกันสุขภาพ ⚠ VERIFY ค่าสูงสุด
  pvdMax                BigInt   // satang — กองทุนสำรองเลี้ยงชีพ สูงสุด 500,000 THB
  pvdRateMax            Int      // % ของรายได้ เช่น 15
  rmfMax                BigInt   // satang — กองทุนรวม RMF สูงสุด 500,000 THB ⚠ VERIFY
  ltfMax                BigInt   // satang — กองทุน LTF ⚠ VERIFY: ยกเลิกหรือยัง (SSF แทน)
  ssfInvestMax          BigInt   // satang — SSF (กองทุนรวมเพื่อการออม) ⚠ VERIFY ค่าสูงสุด
  disabilityDeductible  BigInt   // satang — ผู้พิการ/ทุพพลภาพ ⚠ VERIFY
  isActive              Boolean  @default(true)
  createdAt             DateTime @default(now())
  updatedAt             DateTime @updatedAt
  createdBy             String   @db.ObjectId
  updatedBy             String   @db.ObjectId

  @@unique([year])
}
```

### 2.8 Severance Config (พรบ.คุ้มครองแรงงาน)

```prisma
// ⚠ VERIFY: พรบ.คุ้มครองแรงงาน พ.ศ.2541 + ฉบับแก้ไข (ล่าสุด 2562) ก่อนนำไปคำนวณ
model SeveranceConfig {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  year            Int      // ปีที่บังคับใช้
  // tiers: { minMonths, maxMonths, payDays }
  // เช่น: 120 วัน สำหรับ 1-3 ปี → { minMonths: 1, maxMonths: 35, payDays: 30 }
  tiers           Json     // Array<{ minMonths: int, maxMonths: int|null, payDays: int }>
  // ⚠ VERIFY tiers ล่าสุดตาม พรบ. 2562:
  // < 120 วัน         → ไม่มีสิทธิ severance
  // 120 วัน – 1 ปี    → 30 วัน
  // 1 ปี – 3 ปี       → 90 วัน
  // 3 ปี – 6 ปี       → 180 วัน
  // 6 ปี – 10 ปี      → 240 วัน
  // 10 ปี – 20 ปี     → 300 วัน
  // 20 ปี+            → 400 วัน
  maxDailyRate    BigInt   // satang — อัตราค่าจ้างสูงสุดที่ใช้คำนวณ ⚠ VERIFY
  isActive        Boolean  @default(true)
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  createdBy       String   @db.ObjectId
  updatedBy       String   @db.ObjectId

  @@unique([year])
}
```

---

## 3. Service Contracts (Ports)

> Architecture: **Dual-track** ตาม WU-101 ADR — WU-309 เป็น Phase 3 module ใหม่ → ใช้ `service/hr/` ตาม module_scope ใน EXECUTION_PLAN.md WU-309 (ระบุชัด `service/hr/*`) แทน Hexagonal `src/domain/services/hr/`. ห้ามสร้างทั้งสองที่พร้อมกัน — flag ใน WORKLOG ก่อน claim WU-309.

### 3.1 WorkerService

```typescript
// service/hr/workerService.ts

export interface CreateWorkerInput {
  companyId: string;
  branchId: string;
  departmentId: string;
  positionId: string;
  managerId?: string;
  type: WorkerType;
  legalName: string;
  displayName: string;
  nationality?: string;
  nationalId?: string;        // ⚠ PII — encrypt before store; ห้าม log
  birthDate?: Date;
  gender?: Gender;
  marital?: MaritalStatus;
  address?: Record<string, unknown>;
  email?: string;
  phone?: string;
  employmentStart: Date;
  probationEndDate?: Date;
  baseSalary: bigint;         // satang
  taxAllowances?: TaxAllowancesInput;
  bankAccount?: string;       // ⚠ PII — encrypt before store
  bankName?: string;
  promptPayId?: string;       // ⚠ PII — encrypt before store
  idempotencyKey: string;
}

export interface TaxAllowancesInput {
  spouseNoIncome?: boolean;
  children?: number;          // จำนวนบุตร
  parents?: number;           // จำนวนบิดา/มารดา
  lifeInsurancePremium?: bigint; // satang ต่อปี
  pvdRatePercent?: number;    // % สมทบ PVD
}

export interface TransferWorkerInput {
  workerId: string;
  companyId: string;
  newDepartmentId?: string;
  newPositionId?: string;
  newBranchId?: string;
  newManagerId?: string;
  effectiveDate: Date;
  reason: string;
  idempotencyKey: string;
}

export interface TerminateWorkerInput {
  workerId: string;
  companyId: string;
  employmentEnd: Date;
  terminationReason: TerminationReason;
  terminationNote?: string;
  calculateSeverance: boolean; // ถ้า true → คำนวณ severance แนบใน result
  idempotencyKey: string;
  workflowInstanceId?: string;
}

export interface WorkerResult {
  workerId: string;
  workerCode: string;
  status: WorkerStatus;
  severanceAmount?: bigint;   // satang — ถ้า calculateSeverance=true
  severanceDays?: number;
}

export interface WorkerService {
  create(input: CreateWorkerInput): Promise<WorkerResult>;
  update(input: Partial<CreateWorkerInput> & { workerId: string; companyId: string; version: number; idempotencyKey: string }): Promise<WorkerResult>;
  transfer(input: TransferWorkerInput): Promise<WorkerResult>;
  promote(input: TransferWorkerInput & { newBaseSalary?: bigint }): Promise<WorkerResult>;
  terminate(input: TerminateWorkerInput): Promise<WorkerResult>;
  reactivate(workerId: string, companyId: string, idempotencyKey: string): Promise<WorkerResult>;
  getWorker(workerId: string, companyId: string): Promise<Worker | null>;
  getReportingChain(workerId: string, companyId: string): Promise<Worker[]>;
  listWorkers(companyId: string, filter: WorkerFilter): Promise<WorkerListResult>;
}
```

### 3.2 OrgService

```typescript
// service/hr/orgService.ts

export interface OrgNode {
  workerId: string;
  workerCode: string;
  displayName: string;
  positionName: string;
  departmentName: string;
  level: number;
  directReports: OrgNode[];
}

export interface OrgService {
  getOrgChart(companyId: string, rootWorkerId?: string): Promise<OrgNode>;
  getDirectReports(managerId: string, companyId: string): Promise<Worker[]>;
  getDepartmentTree(companyId: string): Promise<DeptNode[]>;
}
```

### 3.3 CompensationService

```typescript
// service/hr/compensationService.ts

export interface CompensationService {
  setSalary(workerId: string, companyId: string, baseSalary: bigint, effectiveFrom: Date, note: string, idempotencyKey: string): Promise<void>;
  addAllowance(workerId: string, companyId: string, input: AllowanceItemInput): Promise<void>;
  removeAllowance(allowanceItemId: string, companyId: string): Promise<void>;
  addDeduction(workerId: string, companyId: string, input: DeductionItemInput): Promise<void>;
  removeDeduction(deductionItemId: string, companyId: string): Promise<void>;
  getCurrentCompensation(workerId: string, companyId: string): Promise<CompensationPackage | null>;
}
```

### 3.4 TimeAttendanceService

```typescript
// service/hr/timeAttendanceService.ts

export interface TimeAttendanceService {
  clockIn(workerId: string, companyId: string, method: ClockMethod, location?: GpsLocation): Promise<TimeClock>;
  clockOut(timeClockId: string, companyId: string, method: ClockMethod, location?: GpsLocation): Promise<TimeClock>;
  manualAdjust(timeClockId: string, companyId: string, clockIn: Date, clockOut: Date, reason: string, adjBy: string): Promise<TimeClock>;
  submitLeave(input: SubmitLeaveInput): Promise<LeaveRequest>;
  approveLeave(leaveRequestId: string, companyId: string, approvedBy: string): Promise<LeaveRequest>;
  rejectLeave(leaveRequestId: string, companyId: string, rejectedBy: string, reason: string): Promise<LeaveRequest>;
  getMonthAttendance(workerId: string, companyId: string, yearMonth: string): Promise<AttendanceSummary>;
  // AttendanceSummary: { workDays, presentDays, absentDays, leaveDays, otHours, lateMinutes }
}
```

### 3.5 PayrollEngine (core — complex)

```typescript
// service/hr/payrollEngine.ts
// ⚠ SRF | CAUTION | Conf: H — business logic + tax calculation

export interface PayrollEngine {
  // คำนวณ 1 worker; idempotent: เรียกซ้ำ = upsert (recalculate)
  calculatePayroll(periodId: string, workerId: string, companyId: string): Promise<PayrollRun>;

  // คำนวณทุก active worker ใน period (bulk)
  runMonthlyPayroll(periodId: string, companyId: string): Promise<PayrollRunBatchResult>;

  // Manager approval → status: CALCULATED → APPROVED
  approvePayroll(periodId: string, companyId: string, approvedBy: string): Promise<void>;

  // หลัง pay date → lock period ห้ามแก้ไข
  lockPeriod(periodId: string, companyId: string, lockedBy: string): Promise<void>;

  // สร้าง payslip PDF ทุก worker ใน period
  generatePayslips(periodId: string, companyId: string): Promise<PayslipDocument[]>;

  // enqueue GL_POST_REQUEST outbox สำหรับ consolidated JE
  postToGL(periodId: string, companyId: string): Promise<{ outboxEventId: string }>;
}

export interface PayrollRunBatchResult {
  periodId: string;
  companyId: string;
  processedCount: number;
  errorCount: number;
  totalGross: bigint;       // satang
  totalNetPay: bigint;      // satang
  totalWht: bigint;         // satang
  totalSsfEmployee: bigint; // satang
  totalSsfEmployer: bigint; // satang
  errors: { workerId: string; error: string }[];
  durationMs: number;
}
```

### 3.6 SeveranceService

```typescript
// service/hr/severanceService.ts
// ⚠ VERIFY: ตรวจสอบ พรบ.คุ้มครองแรงงาน ล่าสุดก่อน implement

export interface SeveranceCalcResult {
  workerId: string;
  tenureMonths: number;
  tenureYears: number;
  payDays: number;               // จำนวนวันที่ต้องจ่าย severance
  dailyRate: bigint;             // satang/วัน (= เงินเดือน / 30)
  severanceAmount: bigint;       // satang
  noticePay?: bigint;            // satang — ค่าชดเชยแทนการบอกกล่าว (ถ้า terminate ไม่บอกล่วงหน้า)
  accruedLeave?: bigint;         // satang — ค่าลาพักร้อนที่ยังไม่ได้ใช้
  totalFinalPayment: bigint;     // satang — severance + notice + accrued leave
}

export interface SeveranceService {
  calculate(workerId: string, companyId: string, terminationDate: Date): Promise<SeveranceCalcResult>;
  recordPayment(workerId: string, companyId: string, amount: bigint, paidAt: Date, idempotencyKey: string): Promise<void>;
}
```

---

## 4. Thai Tax Calculation Engine (critical — accuracy required)

> ⚠ SRF | CAUTION | Conf: MEDIUM — ค่าตัวเลขเหล่านี้ถูกต้อง ณ เวลาที่เขียน spec แต่ **ต้องตรวจสอบกับ TRD ทุกปี** ก่อน go-live และก่อน update TaxBracketTable

### 4.1 ภาษีเงินได้บุคคลธรรมดา — Progressive Brackets

⚠ VERIFY: ตรวจสอบกับ [กรมสรรพากร](https://www.rd.go.th) ก่อนนำไปใช้ — brackets อาจเปลี่ยนทุกปีตาม พรฎ.

| ช่วงรายได้สุทธิ (บาท/ปี) | อัตราภาษี | ภาษีสะสมสูงสุดของช่วง |
|---|---|---|
| 0 – 150,000 | 0% | 0 |
| 150,001 – 300,000 | 5% | 7,500 |
| 300,001 – 500,000 | 10% | 27,500 |
| 500,001 – 750,000 | 15% | 65,000 |
| 750,001 – 1,000,000 | 20% | 115,000 |
| 1,000,001 – 2,000,000 | 25% | 365,000 |
| 2,000,001 – 5,000,000 | 30% | 1,265,000 |
| 5,000,001+ | 35% | — |

### 4.2 Withholding Tax (WHT) — Cumulative Monthly Method

อัลกอริทึมที่ TRD กำหนด (cumulative method ตามคำสั่งกรมสรรพากรที่ ท.ป.1/2528):

```typescript
// service/hr/taxCalcEngine.ts
// ⚠ VERIFY: ตรวจสอบสูตรกับ คำสั่งกรมสรรพากรที่ ท.ป.1/2528 + ฉบับแก้ไขล่าสุด

export function calculateMonthlyWht(input: WhtCalcInput): WhtCalcResult {
  const {
    monthNumber,       // 1–12 (เดือนที่เท่าไหร่ในปีนั้น)
    grossThisMonth,    // satang — เงินเดือน + OT + taxable allowances งวดนี้
    ytdGross,          // satang — gross สะสมตั้งแต่ต้นปี (ไม่รวมงวดนี้)
    ytdWht,            // satang — WHT สะสมตั้งแต่ต้นปี (ไม่รวมงวดนี้)
    deductions,        // AllowanceDeductionConfig (ค่าลดหย่อน)
    taxBrackets,       // TaxBracketTable.brackets
    workerAllowances,  // TaxAllowancesInput จาก Worker
  }: WhtCalcInput) {

  // Step 1: ประมาณ annual gross = (ytdGross + grossThisMonth) × (12 / monthNumber)
  const annualGrossEstimate = ((ytdGross + grossThisMonth) * 12n) / BigInt(monthNumber);

  // Step 2: หัก 50% ค่าใช้จ่าย (ไม่เกิน 100,000 THB = 10,000,000 satang) ⚠ VERIFY ค่าสูงสุด
  const expenseDeduction = min(annualGrossEstimate / 2n, 10_000_000n);

  // Step 3: ค่าลดหย่อนส่วนตัว + ครอบครัว
  const personalDeduction = calcPersonalDeductions(deductions, workerAllowances);

  // Step 4: รายได้สุทธิ
  const netAnnualIncome = annualGrossEstimate - expenseDeduction - personalDeduction;
  const taxableIncome = max(0n, netAnnualIncome);

  // Step 5: คำนวณภาษีประจำปีตาม brackets
  const annualTax = applyProgressiveBrackets(taxableIncome, taxBrackets);

  // Step 6: WHT งวดนี้ = ภาษีรวม − WHT ที่หักไปแล้ว
  // (กระจายภาษีที่เหลือเท่าๆ กันในงวดที่เหลือ)
  const remainingMonths = 12 - monthNumber + 1;
  const remainingTax = max(0n, annualTax - ytdWht);
  const whtThisMonth = remainingTax / BigInt(remainingMonths);

  return { annualTaxableIncome: taxableIncome, annualTax, whtThisMonth, ytdWhtAfter: ytdWht + whtThisMonth };
}
```

### 4.3 Social Security Fund (SSF / ประกันสังคม)

⚠ VERIFY: ตรวจสอบกับ [สำนักงานประกันสังคม](https://www.sso.go.th) ทุกปี — อัตราอาจเปลี่ยนได้ (เช่น ลดชั่วคราวช่วง COVID)

```typescript
export function calculateSsf(monthlySalary: bigint, ssfRate: SsfRate): SsfCalcResult {
  // ⚠ VERIFY: salary ceiling = 15,000 THB (1,500,000 satang) ณ ปี 2567
  const baseSalary = min(monthlySalary, ssfRate.ceilingSalary);
  const employeeContrib = (baseSalary * BigInt(ssfRate.employeeRateBps)) / 10_000n;
  const employerContrib = (baseSalary * BigInt(ssfRate.employerRateBps)) / 10_000n;
  // ⚠ VERIFY: max contribution = 750 THB/month (75,000 satang) ณ อัตรา 5% + ceiling 15,000
  return { employeeContrib, employerContrib };
}
```

### 4.4 Overtime Calculation (OT)

⚠ VERIFY: ตรวจสอบกับ พรบ.คุ้มครองแรงงาน มาตรา 61-63

```typescript
// มาตรา 61: วันทำงาน OT = 1.5× อัตราค่าจ้างปกติต่อชั่วโมง
// มาตรา 62: วันหยุด OT = 3× (ถ้า employer ให้ทำงานวันหยุด)
// มาตรา 63: วันหยุดราชการ OT = 3× สำหรับชั่วโมงเกิน 8h

export function calculateOT(
  baseSalary: bigint,   // satang/เดือน
  workDaysPerMonth: number,
  workHoursPerDay: number,
  otHours: { weekday: number; holiday: number; publicHoliday: number }
): bigint { // returns satang
  const hourlyRate = baseSalary / BigInt(workDaysPerMonth * workHoursPerDay);
  const weekdayOT = hourlyRate * 15n / 10n * BigInt(Math.round(otHours.weekday * 10)) / 10n;
  const holidayOT = hourlyRate * 3n * BigInt(Math.round(otHours.holiday * 10)) / 10n;
  const publicHolidayOT = hourlyRate * 3n * BigInt(Math.round(otHours.publicHoliday * 10)) / 10n;
  return weekdayOT + holidayOT + publicHolidayOT;
}
```

### 4.5 Personal Deductions (ค่าลดหย่อน)

⚠ VERIFY: ค่าทั้งหมดด้านล่างเป็นค่าที่ทราบ ณ เวลาเขียน spec — ตรวจสอบกับ TRD ก่อน update AllowanceDeductionConfig ทุกปี

| รายการลดหย่อน | จำนวน (ปี 2567) | หมายเหตุ |
|---|---|---|
| ส่วนตัว | 60,000 บาท | ทุกคน |
| คู่สมรส (ไม่มีรายได้) | 60,000 บาท | มีได้ 1 คน |
| บุตร (คนที่ 2+ เกิดหลัง 2561) | 30,000 บาท/คน | ⚠ VERIFY: บุตรคนที่ 2+ ที่เกิดตั้งแต่ปี 2561 ลดหย่อนได้ 60,000 |
| บิดา/มารดา (อายุ 60+) | 30,000 บาท/คน | สูงสุด 4 คน (ทั้ง 2 ฝ่าย) |
| SSF contributions (employee) | จ่ายจริง (cap ≈ 9,000 บาท/ปี) | ⚠ VERIFY cap รายปี |
| เบี้ยประกันชีวิต | สูงสุด 100,000 บาท | ⚠ VERIFY ปี 2567 |
| เบี้ยประกันสุขภาพ | สูงสุด 25,000 บาท | ⚠ VERIFY |
| PVD (กองทุนสำรองเลี้ยงชีพ) | สูงสุด 15% ของเงินเดือน แต่ไม่เกิน 500,000 | ⚠ VERIFY |
| RMF | สูงสุด 30% ของรายได้ ไม่เกิน 500,000 | ⚠ VERIFY |
| SSF (กองทุนรวมเพื่อการออม) | สูงสุด 30% ของรายได้ ไม่เกิน 200,000 | ⚠ VERIFY: แทน LTF |

---

## 5. RD Forms Export (XML + PDF)

> ⚠ VERIFY: XML schema ของทุก form ด้านล่างต้องตรวจสอบกับ [TRD e-Filing portal](https://efiling.rd.go.th) และ [RD developer portal](https://rdapi.rd.go.th) ก่อน implement — TRD อาจอัปเดต schema ทุกปี

### 5.1 ภ.ง.ด.1 (Por.Ngor.Dor.1) — รายงาน WHT รายเดือน

ยื่นภายในวันที่ 7 ของเดือนถัดไป (ยื่น e-Filing: วันที่ 15)

```typescript
export interface PndOne {
  companyTaxId: string;
  branchCode: string;
  yearMonth: string;            // "YYYY-MM"
  submissionDate: Date;
  workers: Array<{
    taxId: string;              // ⚠ PII — mask ใน UI
    legalName: string;
    whtAmount: bigint;          // satang
    incomeType: string;         // "1" = เงินเดือน (ประเภทเงินได้ 1)
    paymentDate: Date;
  }>;
  totalWht: bigint;             // satang
}
// XML: ⚠ VERIFY กับ https://efiling.rd.go.th/rd-cms/ schema ล่าสุด
```

### 5.2 ภ.ง.ด.1ก (Por.Ngor.Dor.1Kor) — สรุป WHT รายปี

ยื่นภายใน 31 มกราคม ของปีถัดไป

```typescript
export interface PndOneKor {
  companyTaxId: string;
  branchCode: string;
  taxYear: number;
  workers: Array<{
    taxId: string;
    legalName: string;
    totalIncome: bigint;          // satang — รายได้รวมทั้งปี
    totalWht: bigint;             // satang — WHT รวมทั้งปี
    numberOfPayments: number;
  }>;
  totalIncome: bigint;
  totalWht: bigint;
}
```

### 5.3 ภ.ง.ด.91 — ข้อมูลสนับสนุนการยื่นภาษีประจำปีพนักงาน

ออก certificate ให้พนักงาน (ไม่ต้องยื่น TRD โดยตรง แต่พนักงานใช้ยื่น ภ.ง.ด.91 เอง)

```typescript
export interface PndNinetyone {
  workerId: string;
  companyName: string;
  companyTaxId: string;
  taxYear: number;
  worker: {
    taxId: string;
    legalName: string;
    address: string;
  };
  totalIncome: bigint;            // satang
  expenseDeduction: bigint;       // satang — 50%, max 100,000 THB
  personalDeductions: bigint;     // satang — ค่าลดหย่อนทั้งหมด
  netTaxableIncome: bigint;       // satang
  annualTax: bigint;              // satang
  totalWhtPaid: bigint;           // satang — ถูกหักไปทั้งปี
  refundOrPayable: bigint;        // satang — บวก = คืน; ลบ = ต้องจ่ายเพิ่ม
}
```

### 5.4 กท.20 — รายงาน SSF รายเดือน (สำนักงานประกันสังคม)

⚠ VERIFY: ตรวจสอบ format กับ [สำนักงานประกันสังคม](https://www.sso.go.th/wpr/main/login) e-Filing

```typescript
export interface SsfGorTwenty {
  companyId: string;
  branchSSOCode: string;          // รหัสสาขา SSO
  yearMonth: string;
  workers: Array<{
    socialSecurityId: string;     // ⚠ PII — 13 หลัก
    legalName: string;
    salary: bigint;               // satang — ใช้คำนวณ SSF (cap 15,000 THB)
    employeeContrib: bigint;      // satang
    employerContrib: bigint;      // satang
  }>;
  totalEmployeeContrib: bigint;
  totalEmployerContrib: bigint;
  totalContrib: bigint;
}
```

### 5.5 Form Generation Flow

```
POST /api/hr/payroll/forms/generate
  → body: { periodId, companyId, formType: "PND1" | "PND1KOR" | "PND91" | "SSF_GT20", format: "xml" | "pdf" }
  → PayrollFormService.generate(input)
  → ตรวจสอบ period.status === "LOCKED" (ห้ามสร้างจาก period ที่ยังไม่ lock)
  → query PayrollRun[] ใน period
  → assemble form data → validate schema
  → render PDF (via Puppeteer / react-pdf — ⚠ เลือกก่อน implement)
  → render XML ตาม RD schema (⚠ VERIFY version)
  → store ใน object storage → return download URL
  → optionally submit via EtaxService (WU-212)
```

---

## 6. Workflow Integration (WU-205)

> ต้องมี WU-205 Workflow Engine ก่อน ถ้ายังไม่มี → ใช้ manual approval (manager พิมพ์ approve ใน UI) แทนชั่วคราว

### 6.1 Leave Approval

```
LeaveRequest (> 5 วัน) → [PENDING]
  → notify manager → manager approve/reject → [APPROVED/REJECTED]
  → ถ้า type=MATERNITY หรือ > 10 วัน → forward ถึง HR Director ด้วย
  → update LeaveBalance.used
  → audit log: LEAVE_APPROVED/REJECTED
```

Workflow template key: `HR_LEAVE_APPROVAL`

### 6.2 Salary Adjustment Approval

```
CompensationService.setSalary (raise > 10% จาก current)
  → trigger WorkflowEngine.startInstance("HR_SALARY_ADJUSTMENT")
  → steps: [immediate manager → HR Officer → Finance Manager]
  → เมื่อ approve → effective จริง
  → audit log: SALARY_APPROVED
```

### 6.3 Termination Approval (สำหรับ DISMISSAL_WITH_CAUSE)

```
WorkerService.terminate(reason=DISMISSAL_WITH_CAUSE)
  → trigger WorkflowEngine.startInstance("HR_TERMINATION_APPROVAL")
  → steps: [HR Director → Legal Review (ถ้า tenure > 3 ปี)]
  → เมื่อ approve → SeveranceService.calculate() → บันทึกผล
  → audit log: WORKER_TERMINATED
```

### 6.4 Payroll Approval

```
PayrollEngine.runMonthlyPayroll(periodId) → status: CALCULATED
  → trigger WorkflowEngine.startInstance("HR_PAYROLL_APPROVAL")
  → steps: [Payroll Officer review → Finance Manager approve]
  → เมื่อ approve → status: APPROVED → lock period
  → audit log: PAYROLL_APPROVED
```

---

## 7. GL Integration (WU-203)

> Pattern เดียวกับ Fixed Asset (WU-211): **ไม่ post GL ตรง** — ส่งผ่าน outbox event `GL_POST_REQUEST` เสมอ. idempotencyKey กัน double-post.

### 7.1 Monthly Payroll JE

เมื่อ `PayrollEngine.postToGL(periodId)` ถูกเรียก (หลัง approve payroll):

```typescript
// Aggregate PayrollRun[] → consolidated JE per period per company
// ⚠ VERIFY: account codes ด้านล่างกับ CoA จริงของ client ก่อน go-live

await tx.outbox.insert({
  type: "GL_POST_REQUEST",
  payload: {
    companyId,
    source: "PAYROLL",
    sourceId: periodId,
    idempotencyKey: `PAYROLL-GL-${companyId}-${periodYearMonth}`,
    date: payDate,
    description: `Payroll ${periodYearMonth}`,
    lines: [
      // DR Salaries Expense (5100)
      { accountCode: "5100", debit: totalBaseSalary + totalTaxableAllowances + totalOT },
      // DR Non-taxable Allowances Expense (5110) — reimbursements
      { accountCode: "5110", debit: totalNonTaxAllowances },
      // DR SSF Expense — employer portion (5210)
      { accountCode: "5210", debit: totalSsfEmployer },
      // CR WHT Payable (2130)
      { accountCode: "2130", credit: totalWht },
      // CR SSF Payable — employee portion (2140)
      { accountCode: "2140", credit: totalSsfEmployee },
      // CR SSF Payable — employer portion (2141)
      { accountCode: "2141", credit: totalSsfEmployer },
      // CR Salaries Payable / Bank (2150 หรือ 1110 ถ้าจ่ายแล้ว)
      { accountCode: paymentPosted ? "1110" : "2150", credit: totalNetPay + totalNonTaxAllowances },
    ]
    // SUM(debit) == SUM(credit) — GL worker validates ก่อน post
  }
});
```

### 7.2 Bonus JE (ถ้ามี bonus ในงวด)

```
DR Bonus Expense (5120)
  CR WHT Payable (2130)    — WHT on bonus
  CR Bonus Payable (2151)  — net bonus
idempotencyKey: "PAYROLL-BONUS-{companyId}-{periodYearMonth}"
```

### 7.3 Deduction Settlements

```
// เมื่อหักเงินกู้/advance ออกจาก net pay
DR Employee Loan Receivable (1210) debit = 0 (ยอด loan ลดลง)
DR Advance Receivable (1220) debit = 0
// ไม่ต้อง post GL แยก — ถูกรวมอยู่ใน net pay line แล้ว
// แต่ต้องอัปเดต DeductionItem.paidAmount + remainingAmount ทุก period
```

---

## 8. RBAC + PII Security

### 8.1 RBAC Rules

เพิ่มใน `service/rbac/rbacService.ts` (ปัจจุบัน 19 rules + 6 จาก WU-211):

```typescript
// HR module RBAC rules (เพิ่ม ~10 rules)
{ resource: "Worker",          action: "read:self",     roles: ["*"] },            // ทุกคนเห็นข้อมูลตัวเอง
{ resource: "Worker",          action: "read:reports",  roles: ["MANAGER"] },      // manager เห็น direct reports
{ resource: "Worker",          action: "read:all",      roles: ["HR_OFFICER","HR_DIRECTOR","AUDITOR"] },
{ resource: "Worker",          action: "write",         roles: ["HR_OFFICER","HR_DIRECTOR"] },
{ resource: "CompensationPackage", action: "read",      roles: ["HR_PAYROLL_OFFICER","HR_DIRECTOR","FINANCE_MANAGER"] },
{ resource: "CompensationPackage", action: "write",     roles: ["HR_DIRECTOR","FINANCE_MANAGER"] }, // + workflow approval
{ resource: "PayrollRun",      action: "calculate",     roles: ["HR_PAYROLL_OFFICER"] },
{ resource: "PayrollRun",      action: "approve",       roles: ["FINANCE_MANAGER","HR_DIRECTOR"] },
{ resource: "PayrollRun",      action: "view",          roles: ["HR_PAYROLL_OFFICER","HR_DIRECTOR","FINANCE_MANAGER","AUDITOR"] },
{ resource: "TaxBracketTable", action: "write",         roles: ["HR_ADMIN","SYS_ADMIN"] },
{ resource: "LeaveRequest",    action: "approve",       roles: ["MANAGER","HR_DIRECTOR"] },
```

### 8.2 PII Handling

| Field | Encryption | API exposure | Log policy |
|---|---|---|---|
| `nationalId` | AES-256-GCM at rest | masked (แสดงเฉพาะ 4 ตัวท้าย) | ห้าม log ทุกกรณี |
| `bankAccount` | AES-256-GCM at rest | masked (แสดงเฉพาะ 4 ตัวท้าย) | ห้าม log |
| `promptPayId` | AES-256-GCM at rest | masked | ห้าม log |
| `taxId` | AES-256-GCM at rest | masked | ห้าม log |
| `socialSecurityId` | AES-256-GCM at rest | masked | ห้าม log |
| `birthDate` | ไม่ encrypt (ใช้ filter) | แสดงเฉพาะ HR_OFFICER+ | log ห้าม include ค่า |

**PDPA Compliance**:
- ทุก access ที่อ่าน PII → `auditWrite({ resource: "Worker", action: "read:pii", workerId, actorId, purpose })`
- Right to erasure: ถ้า worker terminated > 7 ปี → pseudonymize (ลบ PII fields แต่เก็บ payroll records ตาม พรบ.บัญชี)
- Export ข้อมูลส่วนตัว: ต้องผ่าน HR_DIRECTOR + audit log

---

## 9. Audit Trail

> ทุก mutation ใน HR module → `auditWrite()` ตาม MASTER §2.4 pattern + **7-year retention** ตามกฎหมายแรงงานไทย

### 9.1 Events ที่ต้อง Audit

| Event | Trigger | Fields ที่บันทึก |
|---|---|---|
| `WORKER_HIRED` | create | workerCode, type, legalName (ไม่เก็บ NID), positionId, departmentId |
| `WORKER_UPDATED` | update | before/after JSON diff (ยกเว้น PII fields) |
| `WORKER_TRANSFERRED` | transfer | fromDept/toDept, fromPosition/toPosition, effectiveDate, reason |
| `WORKER_PROMOTED` | promote | before/after salary (range only ไม่เก็บ exact ถ้า PII policy บังคับ), reason |
| `WORKER_TERMINATED` | terminate | reason, severanceAmount, terminationDate |
| `SALARY_ADJUSTED` | setSalary | workerId, before, after, approvedBy, effectiveFrom |
| `LEAVE_SUBMITTED` | submitLeave | type, startDate, endDate, hours |
| `LEAVE_APPROVED` | approveLeave | leaveRequestId, approvedBy |
| `LEAVE_REJECTED` | rejectLeave | leaveRequestId, rejectedBy, reason |
| `PAYROLL_CALCULATED` | calculatePayroll | periodId, workerId, gross, netPay, wht, ssf |
| `PAYROLL_APPROVED` | approvePayroll | periodId, companyId, approvedBy |
| `PAYROLL_LOCKED` | lockPeriod | periodId, lockedBy, lockedAt |
| `PAYSLIP_GENERATED` | generatePayslips | periodId, count, totalNetPay |
| `PAYROLL_POSTED_GL` | postToGL | periodId, outboxEventId |
| `TAX_TABLE_UPDATED` | admin update TaxBracketTable | year, updatedBy, before/after brackets |
| `PII_ACCESSED` | any PII field read | resource, actorId, purpose |

### 9.2 Payroll Reproducibility

- `PayrollRun.taxBracketSnapshot` — เก็บ TaxBracketTable ที่ใช้ (JSON snapshot) ณ เวลาคำนวณ
- `PayrollRun.allowanceSnapshot` — เก็บ TaxAllowancesInput ของ worker ณ เวลาคำนวณ
- ผลลัพธ์: audit ย้อนหลัง 7 ปีสามารถ reproduce ผลคำนวณได้ตาม input ที่ snapshot ไว้

### 9.3 Retention Policy

- Payroll records: เก็บ 7 ปี (พรบ.บัญชี + กฎหมายแรงงาน)
- Worker personal data (PII): pseudonymize หลัง 7 ปี (PDPA §19)
- Audit logs: เก็บ 7 ปีแยก collection (append-only; ห้าม delete)

---

## 10. Tests

### 10.1 Tax Calculation Contract Tests

```typescript
describe("TaxCalcEngine — Progressive Brackets", () => {
  // Scenarios ครอบคลุม worker หลากหลาย

  it("worker เดียว ไม่มีลดหย่อน: income 300,000/ปี → tax = 7,500 บาท", () => {
    // net = 300,000 − 150,000 (50% exp) − 60,000 (personal) = 90,000 → 0% → tax 0
    // ⚠ VERIFY กับ TRD calculator จริง
  });

  it("worker โสด: gross 600,000/ปี → คำนวณ net income + tax ถูกต้อง", () => {});

  it("worker แต่งงาน + บุตร 2 คน: gross 1,200,000/ปี → คำนวณ deductions + tax", () => {});

  it("worker gross 5,000,001+ บาท → 35% bracket", () => {});

  it("monthly WHT cumulative: 12 งวด × ผลรวม = annualTax (±1 satang rounding)", () => {
    // รัน calculateMonthlyWht 12 ครั้ง → sum(whtThisMonth) ≅ annualTax
  });

  it("WHT เดือนธันวาคม = ภาษีที่เหลือทั้งหมด (ไม่มีค้างชำระ)", () => {});

  it("ปีที่มีเงินเดือนขึ้นกลางปี: WHT recalculates ถูกต้องหลัง increase", () => {});

  it("SSF: salary 20,000 → หัก 750 บาท (cap ที่ 15,000 THB)", () => {
    // ⚠ VERIFY cap values กับ สปส. ก่อน test
  });

  it("SSF: salary 10,000 → หัก 500 บาท (5% × 10,000)", () => {});

  it("OT weekday 10 ชม.: hourlyRate × 1.5 × 10 — ถูกต้อง", () => {});
});

describe("TaxCalcEngine — 50 Worker Scenarios", () => {
  // Generate test matrix จาก combinations:
  // grossMonthly: [15_000, 30_000, 60_000, 100_000, 200_000, 500_000]
  // marital: [SINGLE, MARRIED]
  // children: [0, 1, 2, 3]
  // lifeInsurance: [0, 50_000, 100_000]
  // → ตรวจสอบ output กับ TRD published tax calculator
  // ⚠ VERIFY: ต้องใช้ TRD online calculator ยืนยัน expected values ก่อน hard-code ใน tests
});
```

### 10.2 Payroll Engine Integration Tests

```typescript
describe("PayrollEngine — Period lifecycle", () => {
  it("runMonthlyPayroll: 1,000 workers < 2 นาที", async () => {
    // performance test — ตรวจสอบ acceptance criteria
  });

  it("lockPeriod: ไม่สามารถ calculatePayroll หลัง lock", async () => {
    await engine.lockPeriod(periodId, companyId, "user-001");
    await expect(engine.calculatePayroll(periodId, "worker-001", companyId))
      .rejects.toThrow("PERIOD_LOCKED");
  });

  it("calculatePayroll idempotent: เรียก 2 ครั้ง → ได้ผลเดิม ไม่ duplicate", async () => {});

  it("postToGL: double-call same period → no duplicate outbox event", async () => {});
});

describe("PayslipService — Generation", () => {
  it("generatePayslips 1,000 workers < 1 ชั่วโมง", async () => {});
  it("pay slip มีทุก field: gross, deductions, net, employer SSF", () => {});
  it("PDF hash ตรงกับ stored pdfHash (integrity check)", () => {});
});
```

### 10.3 E2E: Full Lifecycle Test

```
Scenario: Hire → 3 months payroll → Terminate → Final settlement

1. POST /api/hr/worker (hire worker, salary 50,000 THB/month, married + 2 children)
   → workerCode assigned, status=PROBATION

2. PUT /api/hr/worker/:id (probation passed → ACTIVE)

3. Loop month=1..3:
   POST /api/hr/payroll/period (create period YYYY-MM)
   POST /api/hr/payroll/run (runMonthlyPayroll)
   GET  /api/hr/payroll/run/:id (verify wht + ssf + net)
   POST /api/hr/payroll/approve (approve)
   POST /api/hr/payroll/lock (lock period)
   POST /api/hr/payroll/post-gl (postToGL)
   → verify outbox event GL_POST_REQUEST enqueued
   → verify GL trial balance: Salaries Expense + WHT Payable + SSF Payable balance

4. POST /api/hr/worker/:id/terminate (reason=DISMISSAL_NO_CAUSE)
   → SeveranceService.calculate() → assert severanceDays ถูกต้องตาม พรบ.
   → Final payroll run (pro-rata salary ถึงวันลาออก)
   → assert total pay = pro-rata + accrued leave + severance

5. GET /api/hr/reports/pnd1?periodId=... → verify XML/PDF generated
6. GET /api/hr/reports/ssf-gt20?periodId=... → verify SSF report
```

### 10.4 Security Tests

```
- ผู้ใช้ role=MANAGER: ไม่เห็น worker ที่ไม่ได้อยู่ใน direct reports
- ผู้ใช้ role=WORKER (ตัวเอง): ไม่เห็น salary ของคนอื่น
- API /api/hr/worker/:id/payroll: ต้องผ่าน permission hr:payroll:read
- NID/bankAccount ใน API response ต้องถูก mask เสมอ
- GET /api/hr/payroll/run/:id โดยไม่มี permission → 403
```

---

## 11. Acceptance Criteria (WU-309)

> Mirror จาก EXECUTION_PLAN.md WU-309 + เพิ่มเติมตาม BUILD IN-HOUSE decision

### 11.1 Functional

☐ Worker entity lifecycle ครบ: hire / update / transfer / promote / terminate / reactivate<br>
☐ WorkerType รองรับ: EMPLOYEE / CONTRACTOR / INTERN / AGENCY_WORKER<br>
☐ Org structure: department tree + position + reporting line + org chart API<br>
☐ Payroll calculation: base salary + OT + taxable/non-taxable allowances + SSF + WHT + net pay<br>
☐ SSF calculation: employee 5% + employer 5% ที่ ceiling salary ที่กำหนด<br>
☐ WHT calculation: progressive brackets + cumulative monthly method<br>
☐ Leave management: submit / approve / reject + balance accrual<br>
☐ Attendance: clock-in/clock-out + monthly summary<br>
☐ Severance calculation ตาม พรบ.คุ้มครองแรงงาน (tiered formula)<br>
☐ ภ.ง.ด.1/1ก/91 export ทั้ง XML และ PDF<br>
☐ กท.20 SSF export<br>
☐ Pay slip PDF generation + email delivery<br>
☐ GL payroll JE via outbox → reconcile trial balance

### 11.2 Accuracy + Performance

☐ Payroll calculation accuracy: 100% match TRD published test cases (50 scenarios)<br>
☐ Monthly payroll run 1,000 workers < 2 minutes<br>
☐ Pay slip generation + email 1,000 workers < 1 hour<br>
☐ Tax bracket annual config via admin UI (ไม่ต้อง deploy code ใหม่)<br>
☐ All amounts use BigInt (satang) — zero floating-point rounding errors

### 11.3 Technical

☐ Period lock: ไม่สามารถแก้ไข payroll หลัง lock + audit log บันทึก<br>
☐ idempotency: calculatePayroll / postToGL / generatePayslips เรียกซ้ำ = no-op<br>
☐ PII encrypted at rest: nationalId / bankAccount / taxId / socialSecurityId / promptPayId<br>
☐ PII masked ใน API response เสมอ (4 chars last)<br>
☐ Audit trail ครบทุก event ตาม §9.1<br>
☐ PDPA: access log บน PII fields + 7-year retention plan<br>
☐ RBAC: predicate บน companyId + role matrix ตาม §8.1<br>
☐ `npm run typecheck` pass (ไม่มี error ใหม่)<br>
☐ Contract tests (50 tax scenarios + property-based) pass<br>
☐ E2E lifecycle test (hire → 3 months → terminate → severance) pass

---

## 12. Open Questions / Decisions Needed

### 12.1 Severance สำหรับ Contractor/Intern (ต้องการ decision)

**คำถาม**: CONTRACTOR และ INTERN มีสิทธิ severance ตาม พรบ. หรือไม่?

**Recommendation**: EMPLOYEE เท่านั้นที่ได้ severance ตาม พรบ. CONTRACTOR = ตามสัญญา INTERN = ตามสัญญาฝึกงาน. WorkerType ต้องเป็น input หลักใน SeveranceCalcResult.

⚠ VERIFY: ตรวจสอบกับที่ปรึกษาด้านกฎหมายแรงงานไทย

**Owner**: Legal / HR Director

### 12.2 Foreign Worker SSF Rules (ต้องการ decision)

**คำถาม**: worker ที่ nationality ≠ TH มี SSF rules ต่างไหม? (บางสัญชาติอาจได้รับยกเว้นตาม MOU ไทย-ประเทศเพื่อนบ้าน)

**Recommendation**: v1 = รองรับเฉพาะ TH nationality SSF rules; ถ้า nationality ≠ TH → แสดง warning ใน UI ให้ HR ตรวจสอบ manual. Phase 2: ใส่ flag `ssfExempt` ใน Worker model.

⚠ VERIFY: ตรวจสอบ พรบ.ประกันสังคม + MOU กับแต่ละประเทศ

**Owner**: HR Director + Legal

### 12.3 Bonus Calculation Rules (ต้องการ decision)

**คำถาม**: bonus คำนวณอย่างไร? (KPI-based, flat month, % of salary, discretionary)

**Recommendation**: v1 รองรับ "manual bonus" — HR กำหนดยอดต่อคนก่อนรัน payroll; KPI-based formula = Phase 2 (ต้องการ Performance module ที่แยก).

**Owner**: Product Owner / CFO

### 12.4 Pay Slip Language (ต้องการ decision)

**คำถาม**: pay slip รองรับภาษาไทยเท่านั้น หรือ TH+EN?

**Recommendation**: dual (TH+EN) ตั้งแต่ต้น เพราะ MNC ใน Thailand ต้องการ EN — ใช้ `PayslipDocument.language = "th-en"`. Cost ต่ำ (template เพิ่มอีก 1 column).

**Owner**: Product Owner

### 12.5 Provident Fund (PVD) Integration (ต้องการ decision)

**คำถาม**: บริษัทที่มี PVD (กองทุนสำรองเลี้ยงชีพ) จะ integrate อย่างไร?

**Recommendation**: v1 = manual track (HR กรอก contribution amount ใน AllowanceItem.type=PVD); Phase 2 = ต่อกับ PVD provider API (SCB, TISCO, กรุงศรี ฯลฯ — แต่ละ fund manager มี API ต่างกัน). PVD contribution ใช้เป็น tax deduction ใน WHT calc (ตาม AllowanceDeductionConfig.pvdMax).

**Owner**: CFO + Finance Team

### 12.6 Period-End Accruals (ต้องการ decision)

**คำถาม**: ถ้า payroll run บางส่วนยังไม่ครบ (เช่น รอ attendance data) จะทำ accrual ก่อนได้ไหม?

**Recommendation**: v1 = payroll run ต้อง complete ก่อน lock period; accrual posting ยังไม่รองรับ. Phase 2: `ACCRUAL_DRAFT` status + auto-reverse JE.

**Owner**: Finance Director

### 12.7 PDF Engine Selection (ต้องการ decision)

**คำถาม**: สร้าง pay slip PDF ด้วยอะไร?

**Options**:
- `@react-pdf/renderer` (ออกแบบ layout ด้วย React; ดี) — ⚠ VERIFY star count + maintenance status ก่อน adopt
- `puppeteer` + HTML template (ยืดหยุ่นกว่าสำหรับ TH font; อาจหนักใน serverless)
- `pdfkit` (lower-level; ยาก layout)

**Recommendation**: `@react-pdf/renderer` ถ้า > 1,000★ + active — เหมาะกับ stack Next.js/React. ต้อง benchmark 1,000 PDFs < 1 ชั่วโมง ก่อน commit.

**Owner**: Technical Lead

---

## 13. Tax Rule Update Process (Operational)

> สำคัญมาก — ระบบต้องรองรับการอัปเดตกฎภาษีได้โดยไม่ต้อง deploy code ใหม่

### 13.1 Annual Update Checklist

ทุกปี (ตรวจสอบในช่วงพฤศจิกายน–ธันวาคม ก่อนปีใหม่):

```
1. TaxBracketTable — ตรวจ TRD portal: https://www.rd.go.th
   → ถ้าเปลี่ยน → admin update via UI → test ด้วย 10 scenario ก่อน activate
2. SsfRate — ตรวจ สปส. portal: https://www.sso.go.th
   → อัตรา/ceiling อาจเปลี่ยน (เช่น ลดชั่วคราว)
3. AllowanceDeductionConfig — ตรวจ TRD พรฎ. ปีใหม่
   → personal/spouse/child/parent deduction amounts อาจปรับ
4. SeveranceConfig — ตรวจว่ามีการแก้ไข พรบ.คุ้มครองแรงงาน หรือไม่
```

### 13.2 Admin UI (Tax Config)

Route: `src/app/(protected)/hr/admin/tax-config/page.tsx`

- ดู TaxBracketTable ทุกปี + สร้าง/แก้ไข brackets
- ดู SsfRate + อัปเดต rate/ceiling
- ดู AllowanceDeductionConfig + อัปเดต deduction amounts
- Test simulation: ใส่ sample income → แสดง calculated WHT + SSF
- RBAC: `TaxBracketTable:write` = `HR_ADMIN` + `SYS_ADMIN` เท่านั้น
- Audit log: ทุกการแก้ไข → `TAX_TABLE_UPDATED` event

### 13.3 Historical Reproducibility

- เมื่อรัน payroll งวดใด → `PayrollRun.taxBracketSnapshot` บันทึก brackets ที่ใช้
- ผู้ตรวจสอบบัญชี (auditor) สามารถ reproduce ผลคำนวณย้อนหลัง 7 ปีได้
- TaxBracketTable เก็บทุก version ตาม `year` — ไม่ลบ record เก่า

---

## 14. Integration Points (สรุป)

| Module | WU | Dependency | ลักษณะ |
|---|---|---|---|
| GL Accounting | WU-203 | **required** (blocks WU-309) | payroll JE via outbox |
| Workflow Engine | WU-205 | recommended for approvals | leave/salary/payroll approval |
| e-Tax | WU-212 | optional v1 | ภ.ง.ด.1/1ก/91/กท.20 auto-submit |
| PWA Mobile | WU-302 | optional v1 | clock-in + payslip view |
| Agent Routing | WU-307 | optional v2 | hr-assistant chatbot |
| CDC Streaming | WU-312 | optional v2 | payroll events to analytics |
| Fixed Asset | WU-211 | loose coupling | worker ใช้ company asset (link only) |

---

## 15. API Routes (Planned)

```
src/app/api/hr/
├── worker/
│   ├── route.ts            GET (list) + POST (hire)
│   ├── [id]/
│   │   ├── route.ts        GET + PATCH (update)
│   │   ├── transfer/route.ts   POST
│   │   ├── promote/route.ts    POST
│   │   └── terminate/route.ts  POST
├── org/
│   ├── chart/route.ts      GET org chart tree
│   └── department/route.ts GET department tree
├── attendance/
│   ├── clock/route.ts      POST (clock-in/out)
│   └── [workerId]/month/route.ts  GET monthly summary
├── leave/
│   ├── route.ts            GET (list) + POST (submit)
│   └── [id]/
│       ├── approve/route.ts    POST
│       └── reject/route.ts     POST
├── payroll/
│   ├── period/route.ts     GET + POST (create period)
│   ├── period/[id]/
│   │   ├── run/route.ts    POST (runMonthlyPayroll)
│   │   ├── approve/route.ts    POST
│   │   ├── lock/route.ts       POST
│   │   └── post-gl/route.ts    POST
│   └── payslip/[id]/route.ts   GET (download)
├── reports/
│   ├── pnd1/route.ts       GET ภ.ง.ด.1
│   ├── pnd1kor/route.ts    GET ภ.ง.ด.1ก
│   ├── pnd91/route.ts      GET ภ.ง.ด.91
│   └── ssf-gt20/route.ts   GET กท.20
└── admin/
    └── tax-config/route.ts GET + PATCH
```

---

## 16. UI Routes (Planned)

```
src/app/(protected)/hr/
├── page.tsx                        HR Dashboard (headcount, payroll summary)
├── employee-list/page.tsx          Worker list + search + filter by type/dept/status
├── [workerId]/
│   ├── page.tsx                    Worker profile (masked PII)
│   ├── compensation/page.tsx       Salary history + allowances
│   └── leave/page.tsx             Leave balance + history
├── org-chart/page.tsx              Interactive org chart tree
├── attendance/page.tsx             Monthly attendance grid
├── payroll-run/page.tsx            Payroll period list + run + approve UI
├── payroll-run/[periodId]/page.tsx Per-period payroll detail + payslip list
└── admin/
    └── tax-config/page.tsx         TaxBracketTable + SsfRate + AllowanceDeductionConfig editor
```

---

## References

- **Cross-references**: [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md) · [MULTI_COMPANY_DESIGN](./MULTI_COMPANY_DESIGN.th.md) · [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md) · [ETAX_SPEC](./ETAX_SPEC.th.md) · [FIXED_ASSET_SPEC](./FIXED_ASSET_SPEC.th.md)
- **Thai Law**: พรบ.คุ้มครองแรงงาน พ.ศ.2541 + ฉบับแก้ไข 2562 · ประมวลรัษฎากร มาตรา 47 (ค่าลดหย่อน) · คำสั่งกรมสรรพากรที่ ท.ป.1/2528 (WHT cumulative method) · พรบ.ประกันสังคม พ.ศ.2533 + ฉบับแก้ไข · พรบ.บัญชี พ.ศ.2543 (7-year retention)
- **Regulators**: [กรมสรรพากร TRD](https://www.rd.go.th) · [สำนักงานประกันสังคม SSO](https://www.sso.go.th) · [กรมสวัสดิการและคุ้มครองแรงงาน](https://www.labour.go.th)
- **Research**: `docs/reports/research/2026-05-15-erp-market-deep-dive.th.md` §3.4 (Workday Worker abstraction lesson)
- **Strategic Decision**: WU-309 EXECUTION_PLAN.md (BUILD IN-HOUSE, 2026-05-16)
- **WU**: WU-309 (impl) · WU-203 (GL, depends_on) · WU-205 (Workflow) · WU-212 (e-Tax) · WU-302 (PWA) · WU-307 (Agent) · WU-312 (CDC)
- **ADR**: `docs/reports/decisions/ARCHITECTURE_DECISION_2026-05.md` (dual-track service layer)
- **Claims**: `docs/reports/CLAIMS.json` — ต้อง claim WU-309 ก่อน implement

---

> **Version**: v1.0.0 · **Date**: 2026-05-16 · **Status**: draft (review pending)
> **Author**: erp-module-architect · **Do NOT implement until WU-309 claimed via `scripts/claim.ts acquire`**
> **⚠ CRITICAL**: ค่า tax brackets / SSF rates / allowance deduction amounts ทั้งหมดใน spec นี้ **ต้องตรวจสอบกับ TRD / SSO ก่อน go-live ทุกปี** ห้ามนำไปใช้โดยตรงโดยไม่ verify กับแหล่งข้อมูลทางการ
