# FSM_EAM_SPEC (TH) — Prompt เสริม

**v1.0.0** (2026-05-16) · **🟡 SPEC** (P2 — Batch H; gated by WU-211 Fixed Asset) · **Parent**: [MASTER §2 + §11](../../MASTER_PROMPT.th.md) · **Related**: [FIXED_ASSET_SPEC](./FIXED_ASSET_SPEC.th.md) · [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md) · [POS_SPEC](./POS_SPEC.th.md)

> **Status**: draft (review pending) · **Source**: research §3.10 (IFS Cloud lesson) + WU-308 acceptance criteria + autonomous v1 scope decision 2026-05-16

---

## §1 วัตถุประสงค์

Field Service Management (FSM) + Enterprise Asset Management (EAM) module รองรับ:

- **Work Order Lifecycle**: ลูกค้าแจ้งปัญหา → สร้าง ticket → Work Order → dispatch ช่าง → ปฏิบัติงาน on-site → ใช้อะไหล่ → ออกใบแจ้งหนี้
- **Asset Hierarchy Linking**: Work Order เชื่อมกับ Asset register ของ WU-211 (เช่น เครื่องแอร์ serial X1234, ลิฟต์ อาคาร A)
- **SLA Tracking**: ติดตาม response time + resolution time ตามสัญญาลูกค้า พร้อม escalation อัตโนมัติ
- **Preventive Maintenance**: กำหนดแผนบำรุงรักษาตามรอบ → auto-generate Work Order เมื่อถึงกำหนด

**ถ้าไม่มี**: ธุรกิจ Service (SVC) ต้องใช้ spreadsheet ติดตาม WO นอกระบบ — ไม่เห็น history อุปกรณ์, SLA breach ตรวจไม่ได้, ค่าแรง+อะไหล่คำนวณผิด, ออกใบแจ้งหนี้ช้า

### §1.1 Scope v1

| ในขอบเขต v1 | นอกขอบเขต (defer v2) |
|---|---|
| Work Order CRUD (สร้าง, assign, dispatch, execute, close) | IoT telemetry + sensor monitoring |
| Asset link ไปยัง WU-211 Asset register | GPS dispatch routing + map view |
| SLA tracking + manual escalation | Predictive maintenance (ML-based) |
| Preventive Maintenance Plan + auto-generate WO | Multi-team coordination / sub-contractor management |
| Parts consumption → INV integration | Vehicle / tool inventory truck tracking |
| Labor time tracking (start/stop timer) | Customer-facing portal (read-only) |
| Mobile technician app ผ่าน WU-302 PWA | Real-time technician location tracking |
| AR invoice จาก WO (labor + parts) | Route optimization (เช่น traveling salesman) |
| Customer sign-off + photo evidence | Complex contract pricing (T&M + fixed-price hybrid) |
| Per-branch RBAC (branchId isolation) | Warranty management (defer Phase 4) |

**Use Case หลัก**: บริษัท SVC ไทย — ลูกค้าโทรแจ้งแอร์เสีย → dispatcher สร้าง WO → assign ช่างสมชาย → ช่างเดินทาง → เช็คประวัติอุปกรณ์บน mobile → เปลี่ยน Filter + Compressor → บันทึก 2 ชั่วโมง labor → ลูกค้า sign off → ระบบ auto-สร้างใบแจ้งหนี้ค่า labor + อะไหล่ → AR

### §1.2 Relationship ระหว่างโมดูล

```
SVC Customer Call / Email
        │
        ▼
WorkOrderService ──→ [WO_ASSIGNED] outbox ──→ Mobile PWA (WU-302)
        │                                           │
        │                                           ▼
        │                                  Technician App
        │                                  (view, timer, parts)
        │
        ├──→ Asset (WU-211) ──→ update lastServiceDate + serviceHistory
        │
        ├──→ [WO_PARTS_CONSUMED] outbox ──→ INV/WMS slug (stock decrement)
        │
        ├──→ WorkflowEngine (WU-205) ──→ approval (parts cost > ฿10k, overbudget)
        │
        ├──→ SlaService ──→ cron check → escalation → supervisor notify
        │
        ├──→ [WO_COMPLETED] outbox ──→ AR (WU-206) auto-generate invoice
        │
PmPlanService ──→ cron daily ──→ auto-generate WO เมื่อ PM plan due
        │
        └──→ [WO_STATE_CHANGE] outbox ──→ WU-312 CDC (BI / customer portal)
```

---

## §2 Domain Model

> **Money representation**: `BigInt` (หน่วย satang = THB × 100) ตาม WU-201 decision. ห้ามใช้ `Float` หรือ `Decimal` สำหรับ amount field.
> `companyId` required ทุก model (row-level isolation ตาม MULTI_COMPANY_DESIGN §2).
> `branchId` required สำหรับ isolation per-branch.

### §2.1 WorkOrder

```prisma
model WorkOrder {
  id                String          @id @default(auto()) @map("_id") @db.ObjectId
  companyId         String          @db.ObjectId
  branchId          String          @db.ObjectId
  woNumber          String          // "WO-2026-00001" — format {companyPrefix}-{YYYY}-{seq5}
  customerId        String          @db.ObjectId
  assetId           String?         @db.ObjectId  // FK ไปยัง Asset (WU-211) — nullable ถ้าไม่มีอุปกรณ์
  reportedIssue     String          // อาการที่ลูกค้าแจ้ง
  type              WoType
  priority          WoPriority      @default(MEDIUM)
  status            WoStatus        @default(NEW)
  scheduledStart    DateTime?
  scheduledEnd      DateTime?
  actualStart       DateTime?
  actualEnd         DateTime?
  slaDueDate        DateTime?       // คำนวณจาก SLA + reportedAt
  technicianId      String?         @db.ObjectId  // userId ช่างที่ assign
  supervisorId      String?         @db.ObjectId  // userId supervisor (escalation)
  // Financials (BigInt satang)
  estimatedCost     BigInt?         // satang — estimate รวม labor + parts
  actualCost        BigInt?         // satang — คำนวณจาก WorkOrderLabor + WorkOrderPart (computed)
  arInvoiceId       String?         @db.ObjectId  // link ไป AR invoice (WU-206)
  // Internal notes
  internalNote      String?
  completionNote    String?         // บันทึกสรุปงาน
  // Customer acceptance
  customerSignedAt  DateTime?
  customerSignature String?         // base64 signature image URL
  // Parent WO (กรณี split multi-day project)
  parentWoId        String?         @db.ObjectId
  // Audit + Concurrency
  createdAt         DateTime        @default(now())
  updatedAt         DateTime        @updatedAt
  createdBy         String          @db.ObjectId
  updatedBy         String          @db.ObjectId
  version           Int             @default(0)   // optimistic concurrency
  idempotencyKey    String          @unique       // caller ส่งมา กัน duplicate

  tasks             WorkOrderTask[]
  parts             WorkOrderPart[]
  labors            WorkOrderLabor[]
  photos            WorkOrderPhoto[]

  @@unique([companyId, woNumber])
  @@index([companyId, status])
  @@index([companyId, technicianId, status])
  @@index([companyId, assetId])
  @@index([companyId, customerId])
  @@index([slaDueDate])
}

enum WoType {
  CORRECTIVE    // แก้ไขเสียเร่งด่วน
  PREVENTIVE    // บำรุงรักษาตามรอบ (จาก PM Plan)
  EMERGENCY     // ฉุกเฉิน (SLA พิเศษ)
  INSPECTION    // ตรวจสอบสภาพ
}

enum WoPriority {
  LOW
  MEDIUM
  HIGH
  CRITICAL
}

enum WoStatus {
  NEW           // สร้างแล้ว รอ assign
  ASSIGNED      // assign ช่างแล้ว รอ dispatch
  IN_PROGRESS   // ช่างเริ่มงานแล้ว
  ON_HOLD       // รออะไหล่ / รออนุมัติ
  COMPLETED     // งานเสร็จ รอ invoicing
  CANCELLED     // ยกเลิก
}
```

### §2.2 WorkOrderTask

```prisma
// รายการงานย่อยใน WO เช่น "ตรวจสอบ Compressor", "เปลี่ยน Filter", "ทดสอบระบบ"
model WorkOrderTask {
  id                String      @id @default(auto()) @map("_id") @db.ObjectId
  woId              String      @db.ObjectId
  workOrder         WorkOrder   @relation(fields: [woId], references: [id])
  companyId         String      @db.ObjectId
  sequenceNum       Int         // ลำดับงาน (1-based)
  description       String
  status            TaskStatus  @default(PENDING)
  estimatedDuration Int?        // นาที
  actualDuration    Int?        // นาที (คำนวณจาก completedAt − startedAt หรือ manual)
  technicianId      String?     @db.ObjectId  // อาจแตกต่างจาก WO technician (multi-skill)
  startedAt         DateTime?
  completedAt       DateTime?
  notes             String?
  createdAt         DateTime    @default(now())
  updatedAt         DateTime    @updatedAt
  createdBy         String      @db.ObjectId

  @@index([woId, sequenceNum])
}

enum TaskStatus {
  PENDING
  IN_PROGRESS
  COMPLETED
  SKIPPED
}
```

### §2.3 WorkOrderPart

```prisma
// อะไหล่/วัสดุที่ใช้ใน WO
model WorkOrderPart {
  id              String          @id @default(auto()) @map("_id") @db.ObjectId
  woId            String          @db.ObjectId
  workOrder       WorkOrder       @relation(fields: [woId], references: [id])
  companyId       String          @db.ObjectId
  productId       String          @db.ObjectId  // FK ไป Product (INV module)
  productCode     String          // snapshot ณ เวลาใช้งาน (denormalize)
  productNameTh   String          // snapshot
  qtyRequested    Int             // จำนวนที่ขอ (ตอน ASSIGNED)
  qtyConsumed     Int             @default(0)    // จำนวนที่ใช้จริง (ตอน IN_PROGRESS/COMPLETED)
  qtyReturned     Int             @default(0)    // จำนวนที่คืน (ตอน CANCELLED/COMPLETED)
  unitCost        BigInt          // satang — ราคาต้นทุนต่อหน่วย ณ เวลาใช้
  source          PartSource      @default(INVENTORY)
  // Outbox tracking
  reserveEventId  String?         // outbox event ID สำหรับ INV reserve
  consumeEventId  String?         // outbox event ID สำหรับ INV consume
  releaseEventId  String?         // outbox event ID สำหรับ INV release (CANCELLED)
  createdAt       DateTime        @default(now())
  updatedAt       DateTime        @updatedAt
  createdBy       String          @db.ObjectId

  @@index([woId])
  @@index([companyId, productId])
}

enum PartSource {
  INVENTORY           // ดึงจาก WMS/INV slug
  PURCHASE_ORDER      // สั่งซื้อพิเศษสำหรับงานนี้
  CUSTOMER_PROVIDED   // ลูกค้าเตรียมอะไหล่มาเอง
}
```

### §2.4 WorkOrderLabor

```prisma
// บันทึกเวลาทำงานของช่าง
model WorkOrderLabor {
  id            String      @id @default(auto()) @map("_id") @db.ObjectId
  woId          String      @db.ObjectId
  workOrder     WorkOrder   @relation(fields: [woId], references: [id])
  companyId     String      @db.ObjectId
  technicianId  String      @db.ObjectId  // userId ช่าง
  startTime     DateTime
  endTime       DateTime?
  // hours คำนวณจาก endTime − startTime (stored เพื่อ performance + rounding)
  // เก็บเป็น Int (นาที) แทน Decimal เพื่อหลีกเลี่ยง float precision
  durationMinutes Int?      // นาที (computed เมื่อ stopTimer)
  hourlyRate    BigInt      // satang ต่อชั่วโมง — snapshot จาก HR/skill rate
  source        LaborSource @default(TIMER)
  notes         String?
  createdAt     DateTime    @default(now())
  updatedAt     DateTime    @updatedAt
  createdBy     String      @db.ObjectId

  @@index([woId])
  @@index([companyId, technicianId])
}

enum LaborSource {
  TIMER   // บันทึกจาก start/stop timer บน mobile app
  MANUAL  // กรอก manual โดย dispatcher/supervisor
}
```

### §2.5 WorkOrderPhoto

```prisma
// รูปภาพหลักฐาน (before/after) อัพโหลดจาก mobile app
model WorkOrderPhoto {
  id          String      @id @default(auto()) @map("_id") @db.ObjectId
  woId        String      @db.ObjectId
  workOrder   WorkOrder   @relation(fields: [woId], references: [id])
  companyId   String      @db.ObjectId
  type        PhotoType
  storageKey  String      // S3 / object storage key
  uploadedBy  String      @db.ObjectId  // technicianId
  takenAt     DateTime    // เวลาถ่าย (จาก EXIF หรือ client)
  createdAt   DateTime    @default(now())

  @@index([woId, type])
}

enum PhotoType { BEFORE AFTER EVIDENCE }
```

### §2.6 PreventiveMaintenancePlan

```prisma
// แผนบำรุงรักษาอุปกรณ์ตามรอบ
model PreventiveMaintenancePlan {
  id              String        @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String        @db.ObjectId
  branchId        String        @db.ObjectId
  assetId         String        @db.ObjectId  // FK ไปยัง Asset (WU-211)
  planName        String
  description     String?
  frequency       PmFrequency
  frequencyValue  Int           // ค่าตัวเลข เช่น frequency=DAYS, value=30 = ทุก 30 วัน
  nextDueAt       DateTime      // วันที่ถึงกำหนดครั้งถัดไป
  lastGeneratedAt DateTime?     // วันที่สร้าง WO ล่าสุด
  taskTemplate    Json          // [{description, estimatedDuration}] — template สำหรับ WO tasks
  autoGenerateWo  Boolean       @default(true)   // true = cron สร้าง WO อัตโนมัติ
  defaultTechnicianId String?   @db.ObjectId     // ช่างประจำอุปกรณ์
  defaultPriority WoPriority    @default(LOW)
  isActive        Boolean       @default(true)
  createdAt       DateTime      @default(now())
  updatedAt       DateTime      @updatedAt
  createdBy       String        @db.ObjectId
  updatedBy       String        @db.ObjectId

  @@index([companyId, assetId])
  @@index([nextDueAt, isActive])  // cron query index
}

enum PmFrequency {
  DAYS    // ตามจำนวนวัน
  HOURS   // ตามชั่วโมงใช้งาน (ต้องมี odometer/counter บน asset)
  CYCLES  // ตามรอบการทำงาน (เช่น production cycle)
}
```

### §2.7 SlaPolicy

```prisma
// นโยบาย SLA ตามลูกค้าหรือสัญญา
model SlaPolicy {
  id                  String      @id @default(auto()) @map("_id") @db.ObjectId
  companyId           String      @db.ObjectId
  name                String      // "Gold SLA", "Standard SLA"
  // อ้างอิงลูกค้าหรือสัญญา (เลือกอย่างใดอย่างหนึ่ง)
  customerId          String?     @db.ObjectId
  contractId          String?     @db.ObjectId
  // SLA เวลา (ชั่วโมงทำงาน — Business Hours)
  responseTimeHours   Int         // ชั่วโมง — ต้องส่งช่างออก
  resolutionTimeHours Int         // ชั่วโมง — ต้องแก้ปัญหาเสร็จ
  // Escalation
  escalationAt50Pct   Boolean     @default(true)  // แจ้ง supervisor เมื่อใช้ SLA ไป 50%
  // Penalty (กรณีผิด SLA)
  penaltyPerBreach    BigInt      @default(0)  // satang ต่อครั้งที่ breach
  penaltyAccountCode  String?     // GL account สำหรับ penalty posting
  isActive            Boolean     @default(true)
  createdAt           DateTime    @default(now())
  updatedAt           DateTime    @updatedAt
  createdBy           String      @db.ObjectId
  updatedBy           String      @db.ObjectId

  @@index([companyId, customerId])
}
```

---

## §3 Service Contracts (Ports)

> Architecture: **Dual-track** ตาม WU-101 ADR — FSM เป็น Phase 3 module ใหม่ → **แนะนำ** `src/domain/services/fsm/` (Hexagonal target) + port ที่ `src/domain/ports/fsm.ts`. ถ้าทีมยังไม่ approve migration → ใช้ `service/fsm/` ตาม legacy pattern.
>
> **ห้ามสร้างทั้งสองที่พร้อมกัน** — flag ก่อน claim WU-308 และบันทึก decision ใน WORKLOG.

### §3.1 WorkOrderService

```typescript
// src/domain/ports/fsm.ts — ห้าม import Prisma ในไฟล์นี้

export interface CreateWoInput {
  companyId: string;
  branchId: string;
  customerId: string;
  assetId?: string;
  reportedIssue: string;
  type: WoType;
  priority: WoPriority;
  scheduledStart?: Date;
  scheduledEnd?: Date;
  slaPolicyId?: string;      // ใช้คำนวณ slaDueDate
  idempotencyKey: string;
}

export interface AssignWoInput {
  woId: string;
  companyId: string;
  technicianId: string;
  scheduledStart: Date;
  scheduledEnd: Date;
  idempotencyKey: string;
  updatedBy: string;
}

export interface StartWoInput {
  woId: string;
  companyId: string;
  technicianId: string;      // ต้องตรงกับ assigned technician
  actualStart: Date;
  idempotencyKey: string;
}

export interface CompleteWoInput {
  woId: string;
  companyId: string;
  technicianId: string;
  actualEnd: Date;
  completionNote: string;
  customerSignedAt?: Date;
  customerSignature?: string;  // base64
  idempotencyKey: string;
}

export interface CancelWoInput {
  woId: string;
  companyId: string;
  cancelledBy: string;
  reason: string;
  idempotencyKey: string;
}

export interface WoResult {
  woId: string;
  woNumber: string;
  status: WoStatus;
  slaDueDate?: Date;
  arInvoiceId?: string;      // set หลัง COMPLETED → AR
}

export interface WorkOrderService {
  create(input: CreateWoInput): Promise<WoResult>;
  assign(input: AssignWoInput): Promise<WoResult>;
  // dispatch: ส่ง notification ไปยัง technician mobile app
  dispatch(woId: string, companyId: string, dispatchedBy: string): Promise<WoResult>;
  start(input: StartWoInput): Promise<WoResult>;
  complete(input: CompleteWoInput): Promise<WoResult>;
  cancel(input: CancelWoInput): Promise<WoResult>;
  getWo(woId: string, companyId: string): Promise<WoResult | null>;
  listWos(companyId: string, filter: WoListFilter): Promise<WoListResult>;
}

export interface WoListFilter {
  status?: WoStatus[];
  technicianId?: string;
  branchId?: string;
  customerId?: string;
  assetId?: string;
  fromDate?: Date;
  toDate?: Date;
  page?: number;
  pageSize?: number;
}

export interface WoListResult {
  items: WoResult[];
  total: number;
  page: number;
}
```

### §3.2 WorkOrderTaskService

```typescript
export interface AddTaskInput {
  woId: string;
  companyId: string;
  description: string;
  estimatedDuration?: number;  // นาที
  technicianId?: string;
  createdBy: string;
}

export interface CompleteTaskInput {
  taskId: string;
  woId: string;
  companyId: string;
  technicianId: string;
  actualDuration?: number;     // นาที
  notes?: string;
  completedAt: Date;
}

export interface WorkOrderTaskService {
  addTask(input: AddTaskInput): Promise<{ taskId: string; sequenceNum: number }>;
  completeTask(input: CompleteTaskInput): Promise<{ taskId: string; status: TaskStatus }>;
  // reorderTasks: เปลี่ยนลำดับ tasks (ใช้ drag-and-drop ใน UI)
  reorderTasks(woId: string, companyId: string, orderedTaskIds: string[]): Promise<void>;
  skipTask(taskId: string, woId: string, companyId: string, reason: string): Promise<void>;
}
```

### §3.3 WorkOrderPartsService

```typescript
export interface ConsumePartInput {
  woId: string;
  companyId: string;
  productId: string;
  qty: number;
  unitCost: bigint;            // satang — snapshot ราคาต้นทุน
  source: PartSource;
  technicianId: string;
  idempotencyKey: string;
}

export interface ReturnPartInput {
  woPartId: string;
  woId: string;
  companyId: string;
  qtyReturned: number;
  technicianId: string;
  idempotencyKey: string;
}

export interface WorkOrderPartsService {
  // consume: บันทึกการใช้อะไหล่ + emit outbox WO_PARTS_CONSUMED → INV decrement
  consume(input: ConsumePartInput): Promise<{ woPartId: string }>;
  // returnUnused: คืนอะไหล่ที่ไม่ได้ใช้ + emit outbox WO_PARTS_RETURNED → INV restore
  returnUnused(input: ReturnPartInput): Promise<void>;
  // reserve: จอง stock เมื่อ WO ASSIGNED (emit WO_PARTS_RESERVED → INV hold)
  reserve(woId: string, companyId: string, idempotencyKey: string): Promise<{ reservedCount: number }>;
  // release: ปล่อย reserved stock เมื่อ WO CANCELLED
  release(woId: string, companyId: string, idempotencyKey: string): Promise<void>;
}
```

### §3.4 WorkOrderLaborService

```typescript
export interface StartTimerInput {
  woId: string;
  companyId: string;
  technicianId: string;
  startTime: Date;
  idempotencyKey: string;
}

export interface StopTimerInput {
  laborId: string;
  woId: string;
  companyId: string;
  technicianId: string;
  endTime: Date;
  idempotencyKey: string;
}

export interface AddManualLaborInput {
  woId: string;
  companyId: string;
  technicianId: string;
  startTime: Date;
  endTime: Date;
  hourlyRate: bigint;          // satang ต่อชั่วโมง
  notes?: string;
  addedBy: string;             // supervisor/dispatcher ที่กรอก manual
  idempotencyKey: string;
}

export interface WorkOrderLaborService {
  startTimer(input: StartTimerInput): Promise<{ laborId: string }>;
  stopTimer(input: StopTimerInput): Promise<{ laborId: string; durationMinutes: number }>;
  addManual(input: AddManualLaborInput): Promise<{ laborId: string }>;
  // totalCost: คำนวณค่าแรงรวมทุก entry ของ WO
  totalCost(woId: string, companyId: string): Promise<bigint>;
}
```

### §3.5 PmPlanService

```typescript
export interface CreatePmPlanInput {
  companyId: string;
  branchId: string;
  assetId: string;
  planName: string;
  frequency: PmFrequency;
  frequencyValue: number;
  taskTemplate: { description: string; estimatedDuration?: number }[];
  autoGenerateWo: boolean;
  defaultTechnicianId?: string;
  defaultPriority: WoPriority;
  startDate: Date;             // วันเริ่มต้นนับ nextDueAt
  createdBy: string;
}

export interface PmPlanService {
  create(input: CreatePmPlanInput): Promise<{ planId: string; nextDueAt: Date }>;
  disable(planId: string, companyId: string, disabledBy: string): Promise<void>;
  // runDueScan: cron รันทุกวัน 00:05 ICT — สร้าง WO สำหรับ plan ที่ nextDueAt <= now
  // idempotent: แต่ละ plan สร้าง WO ได้ครั้งเดียวต่อ cycle
  runDueScan(companyId: string, asOfDate: Date): Promise<{
    plansChecked: number;
    wosCreated: number;
    errors: { planId: string; error: string }[];
  }>;
}
```

### §3.6 SlaService

```typescript
export interface SlaStatus {
  woId: string;
  slaDueDate: Date;
  responseBreached: boolean;
  resolutionBreached: boolean
  pctTimeUsed: number;         // 0.0 – 1.0+ (> 1 = breached)
  timeRemainingMinutes: number; // ลบ = overdue
  penaltyAmount: bigint;       // satang — 0 ถ้ายังไม่ breach
}

export interface SlaService {
  // evaluate: คำนวณสถานะ SLA ณ ขณะนั้น
  evaluate(woId: string, companyId: string): Promise<SlaStatus>;
  // calculateDueDate: คำนวณ slaDueDate จาก SLA policy + reportedAt
  calculateDueDate(slaPolicyId: string, reportedAt: Date): Promise<Date>;
  // runEscalationScan: cron รันทุก 15 นาที — ตรวจ WO ที่ใกล้/เกิน SLA
  runEscalationScan(companyId: string): Promise<{
    escalated: number;
    notified: number;
  }>;
}
```

---

## §4 Workflow Integration (WU-205)

### §4.1 Escalation Hooks

FSM ใช้ WorkflowEngine (WU-205) สำหรับ escalation อัตโนมัติ 3 กรณี:

| กรณี | Trigger | Action |
|---|---|---|
| WO ASSIGNED ไม่ start ภายใน 50% ของ SLA | `SlaService.runEscalationScan` ตรวจพบ `pctTimeUsed >= 0.5` + status=ASSIGNED | emit `WO_SLA_WARNING` → notify supervisor |
| WO IN_PROGRESS เกิน estimated duration × 1.5 | cron ตรวจ `actualStart + (estimatedDuration * 1.5) < now` | emit `WO_OVERRUN` → notify supervisor + dispatcher |
| WO ON_HOLD เกิน 4 ชั่วโมง | cron ตรวจ `updatedAt + 4h < now` + status=ON_HOLD | emit `WO_BLOCKED` → re-route ไปยัง dispatcher |

```yaml
# WorkflowDefinition สำหรับ WO_SLA_ESCALATION
code: WO_SLA_ESCALATION
triggerEvent: WO.slaWarning
steps:
  - order: 1
    type: NOTIFY
    name: "Notify supervisor"
    assignment: { dynamic: "supervisor_of(technician)" }
  - order: 2
    type: CONDITION
    condition: { field: pctTimeUsed, op: ">=", value: 0.9 }
  - order: 3
    type: APPROVE
    name: "Supervisor override or reassign"
    assignment: { dynamic: "supervisor_of(technician)" }
    timeoutHours: 1
    escalateTo: { roleId: FSM_MANAGER_ROLE_ID }
```

### §4.2 Approval Hooks

| กรณี | Trigger | Approver |
|---|---|---|
| Parts cost รวมใน WO > THB 10,000 (1,000,000n satang) | `WorkOrderPartsService.consume` ตรวจ running total | Manager approval ผ่าน WU-205 workflow |
| Actual cost เกิน estimate > 20% | `WorkOrderService.complete` ตรวจ `actualCost > estimatedCost * 1.2` | Finance approval ผ่าน WU-205 workflow |

```yaml
# WorkflowDefinition สำหรับ WO_PARTS_APPROVAL
code: WO_PARTS_APPROVAL
triggerEvent: WO.partsOverBudget
variables: { woId: string, totalPartsCost: bigint, threshold: bigint }
steps:
  - order: 1
    type: APPROVE
    name: "Manager approve parts purchase"
    assignment: { roleId: FSM_MANAGER_ROLE_ID }
    timeoutHours: 4
    escalateTo: { roleId: FINANCE_MANAGER_ROLE_ID }
  - order: 2
    type: ACTION
    actions: ["WO.continuePartsConsume", "Notification.notifyTechnician"]
```

---

## §5 Asset Integration (WU-211)

### §5.1 Asset Link Pattern

WorkOrder.assetId เชื่อมตรงกับ `Asset.id` จาก WU-211 Fixed Asset module:

```typescript
// เมื่อ dispatcher สร้าง WO พร้อม assetId:
// 1. ตรวจสอบ Asset ยังมีอยู่ + companyId ตรงกัน
// 2. อ่าน Asset.serialNumber, Asset.name, Asset.location → แสดงใน WO UI
// 3. เมื่อ WO COMPLETED → อัพเดต Asset (ผ่าน outbox เพื่อ decouple):

await tx.outbox.insert({
  type: "ASSET_SERVICE_COMPLETED",
  payload: {
    assetId: wo.assetId,
    companyId: wo.companyId,
    woId: wo.id,
    completedAt: wo.actualEnd,
    technicianId: wo.technicianId,
    serviceType: wo.type,           // CORRECTIVE / PREVENTIVE etc.
    idempotencyKey: `ASSET-SVC-${wo.id}`,
  },
});
// Asset module subscribes → update lastServiceDate, increment serviceCount, append repairHistory
```

### §5.2 Asset Fields ที่ FSM ใช้

| Field (จาก WU-211 Asset) | ใช้เพื่อ |
|---|---|
| `assetCode` | แสดงใน WO header (WO-2026-001 | HVAC-IT-001) |
| `serialNumber` | Identify อุปกรณ์ on-site |
| `location` | แจ้งช่างว่าอุปกรณ์อยู่ที่ไหน |
| `status` (AssetStatus) | Warning ถ้า asset UNDER_REPAIR อยู่แล้ว |
| `custodian` | CC notification ไปยัง asset custodian |
| `categoryId` → AssetCategory | กำหนด default task template ตาม category |

### §5.3 Asset Failure Rate (PM Plan UI)

```typescript
// คำนวณ failure rate เพื่อแสดงใน PM Plan UI
// query: count(WO ที่ type=CORRECTIVE + assetId) / ช่วงเวลา
interface AssetHealthSummary {
  assetId: string;
  totalWos: number;           // WO ทั้งหมด
  correctiveWos: number;      // WO ประเภทแก้ไข (ไม่ใช่ scheduled PM)
  avgResolutionMinutes: number;
  lastServiceDate?: Date;
  nextPmDue?: Date;
  failureRatePer90Days: number; // correctiveWos / (90 days window)
}
```

---

## §6 Inventory Integration

### §6.1 Parts Reservation Pattern

```
WO Status         INV Action                    Outbox Event
─────────────────────────────────────────────────────────────
NEW               (ไม่มี)                         —
ASSIGNED          Reserve stock (soft hold)      WO_PARTS_RESERVED
IN_PROGRESS       Consume reserved stock         WO_PARTS_CONSUMED
COMPLETED         Release unused reserved        WO_PARTS_RETURNED (ถ้ามี)
CANCELLED         Release all reserved           WO_PARTS_RELEASED
```

### §6.2 Outbox Events

```typescript
// Reserve (เมื่อ WO ASSIGNED)
await tx.outbox.insert({
  type: "WO_PARTS_RESERVED",
  payload: {
    companyId, branchId, woId,
    items: wo.parts.map(p => ({
      productId: p.productId,
      qty: p.qtyRequested,
    })),
    idempotencyKey: `INV-RESERVE-${woId}`,
  },
});

// Consume (เมื่อช่างใช้อะไหล่จริง)
await tx.outbox.insert({
  type: "WO_PARTS_CONSUMED",
  payload: {
    companyId, branchId, woId, woPartId,
    productId, qtyConsumed, unitCost,
    idempotencyKey: `INV-CONSUME-${woPartId}`,
  },
});

// Release (เมื่อ WO CANCELLED)
await tx.outbox.insert({
  type: "WO_PARTS_RELEASED",
  payload: {
    companyId, branchId, woId,
    idempotencyKey: `INV-RELEASE-${woId}`,
  },
});
```

> ⚠ VERIFY: กลไก reservation ใน WMS/INV slug ปัจจุบัน — ต้องตรวจสอบว่า INV มี "soft hold" API หรือยัง. ถ้ายังไม่มี → FSM v1 ใช้ consume-only โดยไม่ reserve (accept risk ของ stock conflict) + flag ใน implementation note.

---

## §7 Mobile Technician App (WU-302 PWA)

### §7.1 Technician App Flow

```
[App Load] → Auth (session cookie) → Fetch assigned WO list
    │
    ▼
WO List Screen (offline-capable — IndexedDB cache)
    │
    ├─ Tap WO card ──────────────────────────────────────────┐
    │                                                         │
    ▼                                                         ▼
WO Detail Screen                                    WO Detail (Offline)
  - Customer: สมชาย บริษัท ABC                      - Show cached data
  - Asset: HVAC IT-001 (serial X1234)                - Queue actions locally
  - Location: ชั้น 3 ห้อง A302
  - Issue: เครื่องแอร์ไม่เย็น
  - Tasks: [ ] ตรวจ compressor [ ] เปลี่ยน filter
  - Parts needed: Filter HEPA × 2
    │
    ├─ [Start Work] ──→ WoStatus → IN_PROGRESS + startTimer()
    │
    ├─ Task checkboxes ──→ completeTask() one by one
    │
    ├─ [Add Part] ──→ scan barcode / pick from list → consumePart()
    │
    ├─ [Photo] ──→ camera → uploadPhoto(type=BEFORE|AFTER)
    │
    ├─ [Stop Timer] ──→ stopTimer() → record labor hours
    │
    └─ [Complete WO] ──→ customerSignature (canvas) → completeWo()
                         → outbox: WO_COMPLETED → AR invoice
```

### §7.2 Offline Support

```typescript
// IndexedDB schema (client-side — ตาม pattern จาก WU-302 PWA)
interface FsmOfflineStore {
  workOrders: CachedWorkOrder[];      // WO assigned ไปยัง technician คนนี้
  syncQueue: FsmSyncQueueEntry[];     // actions ที่รอ sync
  products: CachedProduct[];          // อะไหล่ที่ใช้บ่อย (pre-cached)
}

interface FsmSyncQueueEntry {
  id: string;
  type: "START_WO" | "COMPLETE_TASK" | "CONSUME_PART" | "STOP_TIMER" | "COMPLETE_WO";
  payload: object;
  idempotencyKey: string;
  status: "PENDING" | "SYNCING" | "SYNCED" | "FAILED";
  retryCount: number;
  createdAt: number;   // Unix timestamp
}
```

| Requirement | Spec |
|---|---|
| WO list offline | Cache 50+ WO ใน IndexedDB (ตาม acceptance criteria) |
| Actions queued offline | START_WO / COMPLETE_TASK / CONSUME_PART / STOP_TIMER / COMPLETE_WO |
| Sync on reconnect | Background Sync API (⚠ VERIFY browser support) หรือ manual sync button |
| Photo upload | Queue photo offline → upload เมื่อ online |
| Conflict resolution | Server authoritative — reject if WO status incompatible |

> ⚠ VERIFY: WU-302 PWA maturity — ต้องตรวจสอบว่า PWA foundation (Service Worker, IndexedDB, Background Sync) พร้อมใช้ก่อน implement FSM mobile flow.

### §7.3 Technician App Pages (Next.js App Router)

```
src/app/(protected)/svc/
├── work-order-list/
│   └── page.tsx           -- WO list (server component, revalidate 30s)
├── work-order/[woId]/
│   ├── page.tsx           -- WO detail
│   ├── tasks/
│   │   └── page.tsx       -- Task list + checkboxes
│   └── parts/
│       └── page.tsx       -- Parts consumption
└── asset-hierarchy/
    └── page.tsx           -- Asset tree view
```

---

## §8 RBAC

| Resource | Action | Roles | Predicate |
|---|---|---|---|
| `WorkOrder` | `fsm:wo:create` | FSM_DISPATCHER, FSM_SUPERVISOR | by `companyId` + `branchId` |
| `WorkOrder` | `fsm:wo:assign` | FSM_DISPATCHER, FSM_SUPERVISOR | by `companyId` + `branchId` |
| `WorkOrder` | `fsm:wo:read` | FSM_DISPATCHER, FSM_TECHNICIAN, FSM_SUPERVISOR | TECHNICIAN เห็นเฉพาะ WO ที่ assign ตัวเอง |
| `WorkOrder` | `fsm:wo:update` | FSM_TECHNICIAN (own WO only), FSM_DISPATCHER | by `technicianId` หรือ `branchId` |
| `WorkOrder` | `fsm:wo:complete` | FSM_TECHNICIAN (own WO only) | WO ที่ assign ตัวเอง + status=IN_PROGRESS |
| `WorkOrder` | `fsm:wo:cancel` | FSM_SUPERVISOR, FSM_DISPATCHER | by `companyId` + `branchId` |
| `WorkOrderPart` | `fsm:parts:consume` | FSM_TECHNICIAN | own WO only |
| `WorkOrderLabor` | `fsm:labor:timer` | FSM_TECHNICIAN | own WO only |
| `WorkOrderLabor` | `fsm:labor:manual` | FSM_SUPERVISOR, FSM_DISPATCHER | by `companyId` |
| `PreventiveMaintenancePlan` | `fsm:pm:manage` | FSM_SUPERVISOR, FSM_DISPATCHER | by `companyId` |
| `SlaPolicy` | `fsm:sla:manage` | FSM_SUPERVISOR, FINANCE_MANAGER | by `companyId` |
| `WorkOrder` | `fsm:wo:read` (all branches) | FSM_ADMIN | by `companyId` only |

**Per-Branch Isolation**: `FSM_TECHNICIAN` และ `FSM_DISPATCHER` เห็น WO ได้เฉพาะ `branchId` ที่ assign ใน `UserBranchAccess`. Cross-branch ต้องใช้ `FSM_ADMIN`.

RBAC rules เพิ่มใน `service/rbac/rbacService.ts`:

```typescript
// เพิ่ม rules ใหม่ (ปัจจุบัน 19 rules — อ่านจาก status.json ก่อน add)
{ resource: "WorkOrder",                action: "create",        roles: ["FSM_DISPATCHER","FSM_SUPERVISOR"] },
{ resource: "WorkOrder",                action: "assign",        roles: ["FSM_DISPATCHER","FSM_SUPERVISOR"] },
{ resource: "WorkOrder",                action: "read",          roles: ["FSM_DISPATCHER","FSM_TECHNICIAN","FSM_SUPERVISOR","FSM_ADMIN"] },
{ resource: "WorkOrder",                action: "complete",      roles: ["FSM_TECHNICIAN"] },
{ resource: "WorkOrder",                action: "cancel",        roles: ["FSM_SUPERVISOR","FSM_DISPATCHER"] },
{ resource: "WorkOrderPart",            action: "consume",       roles: ["FSM_TECHNICIAN"] },
{ resource: "WorkOrderLabor",           action: "timer",         roles: ["FSM_TECHNICIAN"] },
{ resource: "WorkOrderLabor",           action: "manual",        roles: ["FSM_SUPERVISOR","FSM_DISPATCHER"] },
{ resource: "PreventiveMaintenancePlan", action: "manage",       roles: ["FSM_SUPERVISOR","FSM_DISPATCHER"] },
{ resource: "SlaPolicy",               action: "manage",        roles: ["FSM_SUPERVISOR","FINANCE_MANAGER"] },
```

---

## §9 SLA Tracking + Reporting

### §9.1 SLA Status Calculation

```typescript
// คำนวณ pctTimeUsed โดยใช้ Business Hours (ไม่ใช่ calendar hours)
// ⚠ VERIFY: Business hours definition ต้องการ config per company
//            สมมติ default: 08:00–17:00 Mon–Fri (Thai)

function calculateSlaStatus(wo: WorkOrder, sla: SlaPolicy, now: Date): SlaStatus {
  const resolutionDeadline = addBusinessHours(wo.createdAt, sla.resolutionTimeHours);
  const totalMinutes = businessMinutesBetween(wo.createdAt, resolutionDeadline);
  const elapsedMinutes = businessMinutesBetween(wo.createdAt, now);
  const pctTimeUsed = elapsedMinutes / totalMinutes;
  const resolutionBreached = now > resolutionDeadline;
  const penaltyAmount = resolutionBreached ? sla.penaltyPerBreach : 0n;

  return {
    woId: wo.id,
    slaDueDate: resolutionDeadline,
    responseBreached: /* ตรวจ actualStart vs response deadline */,
    resolutionBreached,
    pctTimeUsed,
    timeRemainingMinutes: totalMinutes - elapsedMinutes,
    penaltyAmount,
  };
}
```

### §9.2 Dashboard Metrics

| Metric | Description |
|---|---|
| SLA Compliance Rate | WO ที่ complete ภายใน slaDueDate / WO ทั้งหมดในช่วงเวลา |
| Average Resolution Time | mean(actualEnd − createdAt) สำหรับ COMPLETED WO |
| Open WO by Priority | count by CRITICAL/HIGH/MEDIUM/LOW |
| Overdue WO | WO ที่ slaDueDate < now + status != COMPLETED/CANCELLED |
| Technician Utilization | sum(laborHours) / available_hours per technician |
| Parts Cost per WO | sum(WorkOrderPart.unitCost × qtyConsumed) average |

Endpoint: `GET /api/fsm/reports/sla-summary?companyId=&branchId=&from=&to=`

### §9.3 Penalty Calculation

```typescript
// เมื่อ WO COMPLETED และ SLA breach:
// 1. SlaService.evaluate() → penaltyAmount > 0
// 2. บันทึก SLA breach ใน WorkOrder (เพิ่ม slaBreachedAt field)
// 3. เมื่อสร้าง AR invoice (§13.4) → deduct penalty จาก invoice amount หรือสร้าง Credit Note
// ⚠ VERIFY: วิธีจัดการ penalty ต้องการ decision จาก product owner
//           (deduct invoice vs แยก credit note vs เก็บ memo only)
```

---

## §10 Tests

### §10.1 Work Order Lifecycle Test

```typescript
describe("WorkOrderService — full lifecycle", () => {
  it("NEW → ASSIGNED: assign technician + scheduledStart set", async () => {
    const wo = await woService.create({
      companyId, branchId, customerId,
      reportedIssue: "เครื่องแอร์ไม่เย็น",
      type: "CORRECTIVE", priority: "HIGH",
      idempotencyKey: "WO-TEST-001",
    });
    expect(wo.status).toBe("NEW");

    const assigned = await woService.assign({
      woId: wo.woId, companyId,
      technicianId: "tech-001",
      scheduledStart: new Date("2026-05-20T09:00:00Z"),
      scheduledEnd: new Date("2026-05-20T12:00:00Z"),
      idempotencyKey: "ASSIGN-TEST-001",
      updatedBy: "dispatcher-001",
    });
    expect(assigned.status).toBe("ASSIGNED");
  });

  it("ASSIGNED → IN_PROGRESS: start timer", async () => {
    const started = await woService.start({
      woId, companyId, technicianId: "tech-001",
      actualStart: new Date(), idempotencyKey: "START-TEST-001",
    });
    expect(started.status).toBe("IN_PROGRESS");
  });

  it("IN_PROGRESS → COMPLETED: complete with customer sign-off", async () => {
    const completed = await woService.complete({
      woId, companyId, technicianId: "tech-001",
      actualEnd: new Date(), completionNote: "เปลี่ยน filter เรียบร้อย",
      customerSignedAt: new Date(), idempotencyKey: "COMPLETE-TEST-001",
    });
    expect(completed.status).toBe("COMPLETED");
    // ตรวจ outbox event WO_COMPLETED ถูก enqueue
    const outboxEvent = await prisma.outbox.findFirst({
      where: { type: "WO_COMPLETED", payload: { path: ["woId"], equals: woId } },
    });
    expect(outboxEvent).toBeTruthy();
  });

  it("COMPLETED: AR invoice created (via outbox)", async () => {
    // ตรวจว่า outbox event WO_COMPLETED มี payload ครบ
    // (AR module subscribe → สร้าง invoice async)
    const outbox = await prisma.outbox.findFirst({ where: { type: "WO_COMPLETED" } });
    expect(outbox?.payload).toMatchObject({
      woId: expect.any(String),
      laborCost: expect.any(BigInt),
      partsCost: expect.any(BigInt),
    });
  });
});
```

### §10.2 SLA Tracking Test

```typescript
describe("SlaService — SLA tracking", () => {
  it("WO with 4hr SLA: at 2hr → pctTimeUsed ≈ 0.5, not breached", async () => {
    const reportedAt = new Date("2026-05-20T09:00:00Z");
    // mock now = 11:00 (2hr after report)
    const status = await slaService.evaluate(woId, companyId);
    expect(status.pctTimeUsed).toBeCloseTo(0.5, 1);
    expect(status.resolutionBreached).toBe(false);
    expect(status.penaltyAmount).toBe(0n);
  });

  it("WO with 4hr SLA: at 5hr → breached, penalty calculated", async () => {
    // mock now = 14:00 (5hr after report)
    const status = await slaService.evaluate(woId, companyId);
    expect(status.pctTimeUsed).toBeGreaterThan(1.0);
    expect(status.resolutionBreached).toBe(true);
    expect(status.penaltyAmount).toBeGreaterThan(0n);
  });

  it("escalation scan: WO at 60% SLA + status=ASSIGNED → supervisor notified", async () => {
    // mock pctTimeUsed = 0.6 (เกิน 50% threshold)
    const result = await slaService.runEscalationScan(companyId);
    expect(result.escalated).toBeGreaterThanOrEqual(1);
    // ตรวจ outbox notification ส่ง
  });
});
```

### §10.3 Parts Consumption Test

```typescript
describe("WorkOrderPartsService — inventory integration", () => {
  it("consume 5 parts: INV decrement outbox event emitted", async () => {
    await partsService.consume({
      woId, companyId, productId: "PROD-FILTER-001",
      qty: 5, unitCost: 50000n,  // 500 THB per unit
      source: "INVENTORY", technicianId: "tech-001",
      idempotencyKey: "CONSUME-TEST-001",
    });
    const event = await prisma.outbox.findFirst({
      where: { type: "WO_PARTS_CONSUMED", payload: { path: ["productId"], equals: "PROD-FILTER-001" } },
    });
    expect(event).toBeTruthy();
    expect(event?.payload).toMatchObject({ qtyConsumed: 5 });
  });

  it("consume same idempotencyKey twice: no duplicate record", async () => {
    await partsService.consume({ /* same idempotencyKey */ });
    await partsService.consume({ /* same idempotencyKey */ });
    const count = await prisma.workOrderPart.count({ where: { woId } });
    expect(count).toBe(1);  // ไม่เพิ่ม
  });

  it("reserve on ASSIGNED: outbox WO_PARTS_RESERVED emitted", async () => {
    const result = await partsService.reserve(woId, companyId, "RESERVE-TEST-001");
    expect(result.reservedCount).toBeGreaterThan(0);
    const event = await prisma.outbox.findFirst({ where: { type: "WO_PARTS_RESERVED" } });
    expect(event).toBeTruthy();
  });

  it("cancel WO: reserved parts released via outbox", async () => {
    await woService.cancel({ woId, companyId, cancelledBy: "dispatcher-001",
      reason: "ลูกค้ายกเลิก", idempotencyKey: "CANCEL-TEST-001" });
    const releaseEvent = await prisma.outbox.findFirst({ where: { type: "WO_PARTS_RELEASED" } });
    expect(releaseEvent).toBeTruthy();
  });
});
```

### §10.4 Workflow Escalation Test

```typescript
describe("Escalation hooks", () => {
  it("WO idle at 50% SLA: supervisor gets notification", async () => {
    // Setup: WO assigned, slaDueDate = 4hr from now, mock time = 2.5hr later
    const result = await slaService.runEscalationScan(companyId);
    expect(result.escalated).toBe(1);
    // ตรวจ WorkflowInstance สร้างขึ้น + UserTask assign ไปยัง supervisor
    const task = await prisma.userTask.findFirst({
      where: { taskType: "WO_SLA_WARNING" },
    });
    expect(task).toBeTruthy();
    expect(task?.status).toBe("PENDING");
  });

  it("parts cost > 10,000 THB: workflow approval instance created", async () => {
    // consume parts ที่ unitCost สูงจน totalPartsCost > 1,000,000n satang
    await partsService.consume({
      woId, companyId, productId: "PROD-COMPRESSOR-001",
      qty: 1, unitCost: 120000000n, // 1,200 THB per unit × 1 = over threshold
      source: "INVENTORY", technicianId: "tech-001",
      idempotencyKey: "CONSUME-LARGE-001",
    });
    const instance = await prisma.workflowInstance.findFirst({
      where: { workflowCode: "WO_PARTS_APPROVAL", resourceId: woId },
    });
    expect(instance).toBeTruthy();
    expect(instance?.status).toBe("RUNNING");
  });
});
```

### §10.5 PM Plan Auto-Generate Test

```typescript
describe("PmPlanService.runDueScan", () => {
  it("plan due today: WO created automatically", async () => {
    const plan = await pmService.create({
      companyId, branchId, assetId,
      planName: "Monthly HVAC PM", frequency: "DAYS", frequencyValue: 30,
      taskTemplate: [{ description: "ตรวจและล้างแผ่นกรอง", estimatedDuration: 60 }],
      autoGenerateWo: true, defaultPriority: "LOW",
      startDate: new Date("2026-04-20"),
      createdBy: "dispatcher-001",
    });
    // mock today = 2026-05-20 (30 days after start)
    const result = await pmService.runDueScan(companyId, new Date("2026-05-20"));
    expect(result.wosCreated).toBe(1);
    // ตรวจ WO ถูกสร้าง type=PREVENTIVE
    const wo = await prisma.workOrder.findFirst({
      where: { companyId, type: "PREVENTIVE" },
    });
    expect(wo).toBeTruthy();
  });

  it("runDueScan idempotent: call twice same date → 1 WO only", async () => {
    await pmService.runDueScan(companyId, new Date("2026-05-20"));
    await pmService.runDueScan(companyId, new Date("2026-05-20"));
    const count = await prisma.workOrder.count({ where: { companyId, type: "PREVENTIVE" } });
    expect(count).toBe(1);
  });
});
```

---

## §11 Acceptance Criteria (WU-308)

> Mirror จาก `EXECUTION_PLAN.md` WU-308 + v1_scope_decision applied

### §11.1 Functional (จาก WU-308)

☐ Work order lifecycle ครบ: NEW → ASSIGNED → IN_PROGRESS → COMPLETED (+ CANCELLED + ON_HOLD)<br>
☐ Asset hierarchy + asset link: WO เชื่อม Asset (WU-211) — แสดง serial, location, history<br>
☐ Mobile technician app (WU-302 PWA): เห็น WO, เริ่ม/หยุด timer, บันทึก parts, sign-off<br>
☐ SLA tracking: คำนวณ pctTimeUsed, แจ้งเตือนอัตโนมัติเมื่อเกิน 50%, บันทึก breach<br>
☐ Spare parts consumption → outbox → INV stock decrement<br>
☐ AR invoice auto-generated เมื่อ WO COMPLETED (labor cost + parts cost)<br>
☐ Preventive Maintenance Plan: กำหนดรอบ → auto-generate WO via daily cron<br>

### §11.2 Performance

☐ WO assignment to dispatch notification: < 30 วินาที ใน normal load<br>
☐ Technician WO list load (50 WO): < 500ms (p95)<br>
☐ SLA scan cron (per company, 100 open WO): < 5 วินาที<br>

### §11.3 Offline (WU-302 PWA dependency)

☐ Mobile app offline: persist 50+ WO ใน IndexedDB<br>
☐ Offline actions queue: START_WO / COMPLETE_TASK / CONSUME_PART / STOP_TIMER / COMPLETE_WO<br>
☐ Sync on reconnect: ทุก queued action sync สำเร็จ (idempotent)<br>
☐ Photo upload: queue offline → upload on reconnect<br>

### §11.4 PM Plan

☐ PM Plan auto-generates WO ด้วย accuracy 99% บน due dates (1 WO per plan per cycle)<br>
☐ Idempotent: runDueScan เรียกซ้ำ same date → ไม่สร้าง WO ซ้ำ<br>
☐ PM WO ถูก type=PREVENTIVE และมี tasks จาก template<br>

### §11.5 Technical

☐ `npm run typecheck` pass (ไม่มี error ใหม่)<br>
☐ ทุก mutation path มี `idempotencyKey`<br>
☐ BigInt satang ตลอด ห้าม Float/Decimal ใน amount field<br>
☐ RBAC per-branch: FSM_TECHNICIAN เห็น/แก้ไขได้เฉพาะ WO ที่ assign ตัวเองเท่านั้น<br>
☐ Audit trail ครบทุก state change (ตาม §12.1)<br>
☐ Outbox pattern: INV/AR calls ผ่าน outbox เสมอ (ไม่ใช่ in-transaction direct call)<br>

---

## §12 Audit Trail

> ทุก state change ของ FSM module → `auditWrite()` ตาม MASTER §2.4 pattern

### §12.1 Events ที่ต้อง Audit

| Event | Trigger | Fields ที่บันทึก |
|---|---|---|
| `WO_CREATED` | create() | woId, woNumber, type, priority, customerId, assetId, companyId |
| `WO_ASSIGNED` | assign() | woId, technicianId, scheduledStart, scheduledEnd, dispatchedBy |
| `WO_DISPATCHED` | dispatch() | woId, technicianId, dispatchedAt, dispatchedBy |
| `WO_STARTED` | start() | woId, technicianId, actualStart |
| `WO_COMPLETED` | complete() | woId, actualEnd, laborCost, partsCost, customerSignedAt |
| `WO_CANCELLED` | cancel() | woId, cancelledBy, reason |
| `WO_ON_HOLD` | onHold() | woId, reason, holdAt |
| `WO_PARTS_CONSUMED` | consume() | woId, productId, qty, unitCost, source |
| `WO_LABOR_RECORDED` | stopTimer() / addManual() | woId, technicianId, durationMinutes, laborSource |
| `WO_SLA_ESCALATED` | runEscalationScan() | woId, pctTimeUsed, escalatedTo, escalatedAt |
| `WO_SLA_BREACHED` | evaluate() | woId, slaDueDate, breachedAt, penaltyAmount |
| `PM_PLAN_WO_GENERATED` | runDueScan() | planId, woId, assetId, dueDate |

---

## §13 Integration Points

### §13.1 WU-211 Fixed Asset — Primary Asset Link

```typescript
// dispatcher สร้าง WO → เลือก asset จาก Asset register
// API: GET /api/asset/master?companyId=&status=ACTIVE&page=1
// แสดง: assetCode, name, location, serialNumber, status
// เมื่อ WO COMPLETED → emit ASSET_SERVICE_COMPLETED outbox
// Asset module update: lastServiceDate, serviceCount, append repairHistory
```

### §13.2 WU-205 Workflow Engine — Approvals + Escalation

```typescript
// Integration pattern เหมือน FIXED_ASSET_SPEC §4:
// FSM emit trigger event ผ่าน outbox → WorkflowEngine picks up

await tx.outbox.insert({
  type: "WORKFLOW_TRIGGER",
  payload: {
    workflowCode: "WO_PARTS_APPROVAL",
    resourceType: "WorkOrder",
    resourceId: woId,
    companyId,
    variables: { woId, totalPartsCost, threshold: 1000000n },
    idempotencyKey: `WF-PARTS-${woId}`,
  },
});
```

### §13.3 WU-302 PWA — Mobile Technician

```typescript
// Endpoints ที่ mobile app เรียก:
// GET  /api/fsm/work-order?technicianId=me&status=ASSIGNED,IN_PROGRESS
// GET  /api/fsm/work-order/:woId
// POST /api/fsm/work-order/:woId/start
// POST /api/fsm/work-order/:woId/tasks/:taskId/complete
// POST /api/fsm/work-order/:woId/parts
// POST /api/fsm/work-order/:woId/labor/start
// POST /api/fsm/work-order/:woId/labor/:laborId/stop
// POST /api/fsm/work-order/:woId/complete
// POST /api/fsm/work-order/:woId/photos

// Offline sync endpoint:
// POST /api/fsm/sync (batch ทุก queued action)
```

### §13.4 AR (WU-206) — Generate Invoice from WO

```typescript
// เมื่อ WO COMPLETED:
await tx.outbox.insert({
  type: "WO_COMPLETED",
  payload: {
    companyId,
    customerId: wo.customerId,
    woId: wo.id,
    woNumber: wo.woNumber,
    laborCost: await laborService.totalCost(wo.id, companyId),
    partsCost: /* sum(part.qtyConsumed * part.unitCost) */,
    completedAt: wo.actualEnd,
    technicianId: wo.technicianId,
    idempotencyKey: `AR-WO-${wo.id}`,
  },
});
// AR module subscribes → สร้าง AR Invoice:
//   line 1: "Labor — {woNumber}" = laborCost
//   line 2: "Parts — {woNumber}" = partsCost
//   total: laborCost + partsCost (+ VAT ตาม customer VAT type)
```

### §13.5 INV/WMS — Parts Consumption

```typescript
// INV module ต้อง subscribe to events:
// WO_PARTS_RESERVED → soft hold stock (⚠ VERIFY: INV มี reserve API ไหม)
// WO_PARTS_CONSUMED → hard decrement stock
// WO_PARTS_RELEASED → undo reserve (CANCELLED)
// WO_PARTS_RETURNED → restore stock (unused parts returned)
```

### §13.6 WU-312 CDC — Event Streaming

```typescript
// ทุก WO state change emit via outbox:
await tx.outbox.insert({
  type: "WO_STATE_CHANGE",
  payload: {
    companyId, branchId, woId, woNumber,
    fromStatus, toStatus,
    technicianId, customerId, assetId,
    occurredAt: new Date(),
  },
});
// CDC consumer: BI analytics, customer portal (future), SLA dashboard
```

---

## §14 Open Questions

### §14.1 Assignment Algorithm (ต้องการ decision)

**คำถาม**: จะ assign ช่างแบบใด?

| วิธี | ข้อดี | ข้อเสีย |
|---|---|---|
| Manual (dispatcher เลือก) | ง่าย, dispatcher ใช้ judgment | bottleneck ที่ dispatcher |
| Round-robin | ยุติธรรม, automate ได้ | ไม่คำนึง skill / distance |
| Skills-based | ช่างที่ qualified เท่านั้น | ต้องการ skill matrix (HR module) |

**Recommendation v1**: Manual — dispatcher เห็น "available technicians" list แล้วเลือก. Skills-based defer ไปยัง v2 เมื่อ WU-309 HR module พร้อม.

**Owner**: product owner + FSM dispatcher user

### §14.2 Labor Cost Calculation (ต้องการ decision)

**คำถาม**: คิดค่าแรงแบบใด?

**Option A**: Per-hour fixed rate (ง่าย — 1 rate per technician)
**Option B**: Per-skill rate (เช่น งาน HVAC = 800 THB/hr, งาน Electrical = 600 THB/hr)

**Recommendation**: Per-skill rate — บันทึก `hourlyRate` ใน `WorkOrderLabor` เป็น snapshot ณ เวลาทำงาน. เมื่อ WU-309 HR module พร้อม → ดึง rate จาก skill matrix อัตโนมัติ. v1: dispatcher กรอก rate manual หรือ default จาก technician profile.

**Owner**: technical lead + finance team

### §14.3 Customer-Facing Portal (ต้องการ decision)

**คำถาม**: ลูกค้าต้องการดูสถานะ WO เองไหม?

**Recommendation**: นอกขอบเขต v1 — defer ไป Phase 4. v1 ลูกค้ารับการแจ้งเตือนผ่าน email/LINE (WU-205 Notification hook).

**Owner**: product owner

### §14.4 Multi-Day WO / Long Projects (ต้องการ decision)

**คำถาม**: งานที่ใช้เวลาหลายวัน (เช่น ติดตั้ง server room) จัดการอย่างไร?

**Recommendation**: ใช้ `parentWoId` — split เป็น WO ย่อยหลายรายการ linked กัน. Invoice สรุปจาก parent WO. v1 implement parent-child link แต่ UI ยังแสดงเป็น flat list.

**Owner**: architect + product owner

### §14.5 SLA Penalty Handling (ต้องการ decision)

**คำถาม**: Penalty จัดการอย่างไรใน AR?

**Option A**: Deduct จาก invoice amount (AR invoice = labor + parts - penalty)
**Option B**: แยก Credit Note (AR credit note = penalty amount)
**Option C**: Memo only (บันทึกแต่ไม่ post GL)

**Recommendation**: Option B (Credit Note) — clean สำหรับ audit trail. ⚠ VERIFY: ตรวจสอบกับ AR module (WU-206) ว่า Credit Note type พร้อมใช้.

**Owner**: product owner + finance team

### §14.6 Business Hours for SLA (ต้องการ decision)

**คำถาม**: SLA นับ Business Hours หรือ Calendar Hours?

**Recommendation**: Business Hours เป็น default (08:00–17:00 Mon–Fri), configurable per company ใน `SlaPolicy`. Customer EMERGENCY SLA อาจต้องการ 24/7 — เพิ่ม `calendarBased: boolean` ใน SlaPolicy.

⚠ VERIFY: Business Hours calculation library — ต้องรองรับ Thai public holidays

**Owner**: product owner + SVC customers

### §14.7 IoT/Telemetry Integration (defer v2)

ไม่ implement ใน v1 — asset sensor data, predictive maintenance, GPS tracking ทั้งหมด defer ไป v2 เมื่อ SVC customer demand ชัดเจน.

---

## References

- **Cross-references**: [FIXED_ASSET_SPEC](./FIXED_ASSET_SPEC.th.md) · [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md) · [POS_SPEC](./POS_SPEC.th.md) · [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md) · [MULTI_COMPANY_DESIGN](./MULTI_COMPANY_DESIGN.th.md)
- **Research source**: `docs/reports/research/2026-05-15-erp-market-deep-dive.th.md` §3.10 (IFS Cloud lesson)
- **Standards**: IFS Cloud FSM patterns · ServiceMax field service patterns · Odoo Field Service module design
- **Thai context**: SVC บริษัทซ่อมบำรุง (HVAC, lifts, IT, equipment)
- **WU**: WU-308 (implementation) · WU-211 (Fixed Asset — depends_on) · WU-205 (Workflow) · WU-302 (PWA) · WU-206 (AR — invoice) · WU-312 (CDC) · WU-309 (HR — labor rate v2)
- **ADR**: `docs/reports/decisions/ARCHITECTURE_DECISION_2026-05.md` (dual-track service layer)
- **Outbox schema**: `docs/schemas/outbox_event.schema.json`
- **Claims**: `docs/reports/CLAIMS.json` — ต้อง claim WU-308 ผ่าน `scripts/claim.ts acquire` ก่อน implement

---

> **Version**: v1.0.0 · **Date**: 2026-05-16 · **Status**: draft (review pending)
> **Author**: erp-module-architect · **Do NOT implement until WU-308 claimed via `scripts/claim.ts acquire`**
> **Scope decision recorded**: Work order CRUD + asset link v1; IoT telemetry, GPS routing, predictive maintenance deferred v2
> ⚠ VERIFY before implement: (1) INV/WMS reserve API availability, (2) WU-302 PWA offline maturity, (3) Business Hours calculation library (Thai holidays), (4) SLA penalty handling decision (Credit Note vs deduct), (5) Asset failure rate query performance on large datasets
