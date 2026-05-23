# SSPM_SPEC (TH) — SaaS Security Posture Management Dashboard

**v1.0.0** (2026-05-16) · **🟡 SPEC** (P2 — Phase 3 Batch H; gated by WU-205) · **Parent**: [MASTER §2 + §11](../../MASTER_PROMPT.th.md) · **Related**: [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md) · [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md)

> **Status**: draft · **Source**: ERP Market Deep-Dive research §4.2.9 (SSPM trend) + WU-316 acceptance criteria + autonomous v1 scope decision 2026-05-16

---

## 1. วัตถุประสงค์

SSPM Dashboard คือ Security Posture dashboard สำหรับ SOC / Compliance officer ที่ใช้ตรวจสอบสถานะ security ของ KX ERP installation แต่ละ tenant แบบต่อเนื่อง

**ปัญหาที่แก้ได้**: ในระบบ ERP หลายผู้ใช้ สิทธิ์ admin มักบวมขึ้นเรื่อยๆ ตามกาลเวลา (privilege creep), user ที่ลาออกหรือย้ายหน้าที่อาจยังมี role ค้างอยู่, role ที่ไม่มีใครใช้กินพื้นที่ access matrix ที่ซับซ้อนขึ้นเรื่อยๆ — ทั้งหมดนี้เป็น risk ที่ตรวจไม่พบโดยไม่มี tool

**ถ้าไม่มี**: ไม่สามารถตรวจ privilege creep ได้อัตโนมัติ → audit ล้มเหลว + incident response ช้า + ISO 27001 A.9.2 gap

### 1.1 Scope v1

| ในขอบเขต v1 | นอกขอบเขต v1 (defer to v2) |
|---|---|
| RBAC drift: admin role bloat (weekly snapshot + diff) | Config baseline diff (file / setting drift) |
| Orphan user: ไม่ login > 90 วัน | ISO 27001 compliance scoring per control |
| Orphan role: role ที่ไม่มี user > 30 วัน | SIEM integration / webhook alerts (WU-312 CDC) |
| Alert acknowledge / resolve / dismiss (manual) | Auto-remediation (disable user / remove role) |
| Per-tenant isolation | Cross-tenant comparison / benchmark |
| Audit log ของทุก scan + alert action | ML-based anomaly detection |
| Export CSV/JSON สำหรับ auditor | Compliance scoring report |

> **Rationale v1 scope**: ตัด config baseline diff + compliance scoring ออกเพราะต้องการ baseline definition + ISO 27001 control mapping research ก่อน — ลด effort จาก 20h → 12h ตาม WU-316 `v1_scope_decision`

### 1.2 Relationship ระหว่างโมดูล

```
service/rbac/ ──────→ SspmScanner.run() → RbacSnapshot + DriftAlert
User.lastLogin ──────→ OrphanUserDetector → DriftAlert
Role.userCount ──────→ OrphanRoleDetector → DriftAlert

SspmDashboard ──────→ [admin/sspm] UI (read, acknowledge, resolve)
DriftAlert ──────────→ AuditLog (ทุก action)
DriftAlert (v2) ─────→ WU-312 CDC → external SIEM
DriftAlert (v2) ─────→ WU-205 Workflow → orphan resolution workflow
WU-103 evidence ─────→ [shared] compliance baseline reference
```

---

## 2. Domain Model

> **Architecture**: Phase 3 module → วางที่ `src/domain/services/sspm/` (Hexagonal target) + port ที่ `src/domain/ports/sspm.ts` ตาม WU-101 ADR dual-track.
> `companyId` required ทุก model (row-level tenant isolation).
> ไม่มี money field — ไม่ต้องใช้ BigInt/satang convention.

### 2.1 RbacSnapshot

```prisma
// snapshot รายสัปดาห์ของสถานะ RBAC ณ เวลาที่ scan
model RbacSnapshot {
  id            String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId     String   @db.ObjectId
  snapshotDate  DateTime // วันที่ scan (เก็บเป็น UTC midnight)
  totalUsers    Int      // จำนวน user ทั้งหมดใน tenant ณ เวลา scan
  adminCount    Int      // จำนวน user ที่มี role ระดับ admin (หรือสูงกว่า)
  adminRatio    Float    // adminCount / totalUsers (0.0 – 1.0)
  totalRoles    Int      // จำนวน role ทั้งหมด
  activeRoles   Int      // role ที่มี user >= 1 คน
  // denormalized detail (JSON arrays) — ใช้ diff กับ snapshot ก่อน
  adminUserIds  String[] // userId ที่มี admin+ role
  roleUserCounts Json    // { roleId: count } map
  createdBy     String   @default("SYSTEM") // "SYSTEM" = cron; userId = manual trigger
  createdAt     DateTime @default(now())

  alerts        DriftAlert[]

  @@index([companyId, snapshotDate])
  @@index([companyId, createdAt])
}
```

### 2.2 DriftAlert

```prisma
model DriftAlert {
  id              String     @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String     @db.ObjectId
  type            AlertType
  severity        AlertSeverity
  // entityRef — ระบุ entity ที่เกี่ยวข้อง
  entityType      String     // "USER" | "ROLE"
  entityId        String     @db.ObjectId
  entityName      String     // ชื่อ user / role เพื่อ display (denorm)
  // context — ข้อมูลเพิ่มเติมตาม type
  context         Json       // RBAC_BLOAT: { adminRatio, baseline, delta } | ORPHAN_USER: { lastLogin, daysSinceLogin } | ORPHAN_ROLE: { daysEmpty }
  detectedAt      DateTime   @default(now())
  snapshotId      String?    @db.ObjectId // link ไปยัง RbacSnapshot ที่ตรวจพบ
  snapshot        RbacSnapshot? @relation(fields: [snapshotId], references: [id])
  status          AlertStatus @default(NEW)
  // resolution fields
  acknowledgedBy  String?    @db.ObjectId
  acknowledgedAt  DateTime?
  resolvedBy      String?    @db.ObjectId
  resolvedAt      DateTime?
  resolutionNote  String?    // บันทึกสาเหตุ / action ที่ทำ
  dismissedBy     String?    @db.ObjectId
  dismissedAt     DateTime?
  dismissReason   String?
  // dedup key — กัน alert ซ้ำสำหรับ entity เดิมในรอบ scan เดียวกัน
  dedupKey        String     @unique // "{companyId}:{type}:{entityId}:{snapshotWeek}"
  createdAt       DateTime   @default(now())
  updatedAt       DateTime   @updatedAt

  @@index([companyId, status])
  @@index([companyId, type, status])
  @@index([companyId, detectedAt])
  @@index([dedupKey])
}

enum AlertType {
  RBAC_BLOAT      // % admin users เกิน threshold
  ORPHAN_USER     // user ไม่ login > 90 วัน
  ORPHAN_ROLE     // role ไม่มี user > 30 วัน
}

enum AlertSeverity {
  LOW
  MEDIUM
  HIGH
}

enum AlertStatus {
  NEW
  ACKNOWLEDGED
  RESOLVED
  DISMISSED
}
```

### 2.3 SspmBaseline

```prisma
// baseline ที่ admin ตั้งต้นสำหรับการเปรียบเทียบ
// v1: เก็บ adminRatioBps เท่านั้น; v2 อาจเพิ่ม config baseline
model SspmBaseline {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String   @db.ObjectId
  type            BaselineType
  // value เก็บเป็น JSON เพื่อ extensibility
  // v1 example: { "adminRatioBps": 2000 } = 20%
  //             { "inactiveDays": 90 }
  //             { "orphanRoleDays": 30 }
  value           Json
  establishedAt   DateTime @default(now())
  establishedBy   String   @db.ObjectId // userId ที่ตั้ง
  notes           String?

  @@unique([companyId, type]) // 1 baseline ต่อ type ต่อ company
  @@index([companyId])
}

enum BaselineType {
  ADMIN_RATIO          // เกณฑ์ % admin users สูงสุด (bps)
  INACTIVE_USER_DAYS   // จำนวนวันที่ถือว่า user inactive
  ORPHAN_ROLE_DAYS     // จำนวนวันที่ role ว่างถือว่า orphan
}
```

---

## 3. Service Contracts (Ports)

> วางที่ `src/domain/ports/sspm.ts` — interface เท่านั้น ห้าม import Prisma / adapter ใดๆ

### 3.1 Port definition (`src/domain/ports/sspm.ts`)

```typescript
// ห้าม import Prisma ใน file นี้

export type AlertTypeEnum = "RBAC_BLOAT" | "ORPHAN_USER" | "ORPHAN_ROLE";
export type AlertSeverityEnum = "LOW" | "MEDIUM" | "HIGH";
export type AlertStatusEnum = "NEW" | "ACKNOWLEDGED" | "RESOLVED" | "DISMISSED";

// ---- SspmScanner ----

export interface ScanInput {
  companyId: string;
  triggeredBy: string;    // "SYSTEM" (cron) | userId (manual)
  dryRun?: boolean;       // คำนวณแต่ไม่ persist — ใช้ preview
}

export interface ScanResult {
  snapshotId: string;
  companyId: string;
  snapshotDate: Date;
  alertsCreated: number;  // alert ใหม่ที่ persistent
  alertsDeduped: number;  // alert ที่ซ้ำกับรอบก่อน (ไม่สร้างใหม่)
  summary: {
    rbacBloat: number;
    orphanUser: number;
    orphanRole: number;
  };
  durationMs: number;
}

export interface SspmScanner {
  // idempotent ต่อ snapshotWeek: รันซ้ำในสัปดาห์เดียวกัน = no-op (return existing)
  run(input: ScanInput): Promise<ScanResult>;
}

// ---- SspmAlertService ----

export interface AlertActionInput {
  alertId: string;
  companyId: string;
  actorId: string;
  note?: string;
}

export interface SspmAlertService {
  acknowledge(input: AlertActionInput): Promise<void>;
  resolve(input: AlertActionInput & { note: string }): Promise<void>;  // note บังคับ
  dismiss(input: AlertActionInput & { reason: string }): Promise<void>; // reason บังคับ
  // bulk action
  bulkAcknowledge(alertIds: string[], companyId: string, actorId: string): Promise<{ succeeded: number; failed: number }>;
}

// ---- SspmDashboardService ----

export interface AlertFilter {
  companyId: string;
  type?: AlertTypeEnum;
  severity?: AlertSeverityEnum;
  status?: AlertStatusEnum;
  fromDate?: Date;
  toDate?: Date;
  page?: number;    // default 1
  pageSize?: number; // default 20, max 100
}

export interface AlertListItem {
  id: string;
  type: AlertTypeEnum;
  severity: AlertSeverityEnum;
  status: AlertStatusEnum;
  entityType: string;
  entityName: string;
  detectedAt: Date;
  context: Record<string, unknown>;
}

export interface DashboardKPIs {
  companyId: string;
  asOf: Date;
  // alert counts
  totalOpen: number;       // NEW + ACKNOWLEDGED
  byType: { rbacBloat: number; orphanUser: number; orphanRole: number };
  bySeverity: { high: number; medium: number; low: number };
  // trend
  newThisWeek: number;
  resolvedThisWeek: number;
  // MTTR (mean time to resolve, วัน) — คำนวณจาก resolved alerts 30 วันย้อนหลัง
  mttrDays: number | null;  // null ถ้าไม่มีข้อมูลเพียงพอ
  // last scan
  lastScanAt: Date | null;
}

export interface SspmDashboardService {
  summary(companyId: string): Promise<DashboardKPIs>;
  listAlerts(filter: AlertFilter): Promise<{ items: AlertListItem[]; total: number }>;
  getAlert(alertId: string, companyId: string): Promise<AlertListItem | null>;
  // export สำหรับ auditor — ไม่ paginate (max 10k records)
  exportAlerts(companyId: string, format: "csv" | "json", fromDate?: Date, toDate?: Date): Promise<string>; // returns download URL (pre-signed S3/MinIO)
}
```

---

## 4. Detectors (v1 — 3 detectors)

> ทุก detector ถูก implement ใน `src/domain/services/sspm/detectors/`
> Input: RbacSnapshot ปัจจุบัน + RbacSnapshot ก่อนหน้า (previous week) + SspmBaseline
> Output: DriftAlert[] (pre-dedup — service layer จัดการ dedup ก่อน persist)

### 4.1 Detector 1 — RBAC Bloat (`RbacBloatDetector`)

**Logic**:
1. ดึง `SspmBaseline` type=`ADMIN_RATIO` ของ company → `baselineRatioBps` (default 2000 = 20%)
2. คำนวณ `currentAdminRatio = snapshot.adminCount / snapshot.totalUsers`
3. ถ้า `currentAdminRatio > baselineRatioBps / 10000` → สร้าง alert

```typescript
// pseudo-code
const baselineBps = baseline?.value?.adminRatioBps ?? 2000; // default 20%
const thresholdRatio = baselineBps / 10000;
if (snapshot.adminRatio > thresholdRatio) {
  alerts.push({
    type: "RBAC_BLOAT",
    severity: deriveRbacBloatSeverity(snapshot.adminRatio, thresholdRatio),
    entityType: "ROLE",
    entityId: ADMIN_ROLE_SENTINEL_ID,  // sentinel ID สำหรับ company-level alert
    entityName: "admin_aggregate",
    context: {
      adminRatio: snapshot.adminRatio,
      baseline: thresholdRatio,
      delta: snapshot.adminRatio - thresholdRatio,
      adminUserIds: snapshot.adminUserIds,
    },
  });
}

function deriveRbacBloatSeverity(current: number, threshold: number): AlertSeverity {
  const excess = current - threshold;
  if (excess > 0.20) return "HIGH";     // เกิน threshold > 20 percentage points
  if (excess > 0.10) return "MEDIUM";
  return "LOW";
}
```

**Threshold default**: 20% (2000 bps) — configurable ต่อ tenant ผ่าน `SspmBaseline`

**Recommended action ที่แสดงใน UI**: "ตรวจสอบ user ที่มี admin role ต่อไปนี้และลบออกถ้าไม่จำเป็น"

### 4.2 Detector 2 — Orphan User (`OrphanUserDetector`)

**Logic**:
1. ดึง `SspmBaseline` type=`INACTIVE_USER_DAYS` → `thresholdDays` (default 90)
2. Query `User` ที่ `companyId` ตรง + `lastLogin < now() - thresholdDays days` + `isActive = true`
3. สร้าง 1 alert ต่อ user ที่พบ

```typescript
const thresholdDays = baseline?.value?.inactiveDays ?? 90;
const cutoff = subDays(new Date(), thresholdDays);

const inactiveUsers = await prisma.user.findMany({
  where: {
    companyId,
    isActive: true,
    lastLogin: { lt: cutoff },
  },
  select: { id: true, name: true, lastLogin: true },
});

for (const user of inactiveUsers) {
  const daysSince = differenceInDays(new Date(), user.lastLogin ?? new Date(0));
  alerts.push({
    type: "ORPHAN_USER",
    severity: daysSince > 180 ? "HIGH" : daysSince > 90 ? "MEDIUM" : "LOW",
    entityType: "USER",
    entityId: user.id,
    entityName: user.name,
    context: { lastLogin: user.lastLogin, daysSinceLogin: daysSince, threshold: thresholdDays },
  });
}
```

**Threshold default**: 90 วัน — configurable ต่อ tenant
**Severity**: > 180 วัน = HIGH, 91–180 วัน = MEDIUM, 0–90 วัน = ไม่ trigger

**Recommended action**: "พิจารณา deactivate user หรือยืนยันว่ายังต้องการ access"

### 4.3 Detector 3 — Orphan Role (`OrphanRoleDetector`)

**Logic**:
1. ดึง `SspmBaseline` type=`ORPHAN_ROLE_DAYS` → `thresholdDays` (default 30)
2. Query `Role` ที่ `companyId` ตรง + `userCount = 0` + `createdAt < now() - thresholdDays days`
3. สร้าง 1 alert ต่อ role ที่พบ

```typescript
const thresholdDays = baseline?.value?.orphanRoleDays ?? 30;
const cutoff = subDays(new Date(), thresholdDays);

const orphanRoles = await prisma.role.findMany({
  where: {
    companyId,
    userCount: 0,
    createdAt: { lt: cutoff },
  },
  select: { id: true, name: true, createdAt: true, updatedAt: true },
});

for (const role of orphanRoles) {
  const daysEmpty = differenceInDays(new Date(), role.updatedAt ?? role.createdAt);
  alerts.push({
    type: "ORPHAN_ROLE",
    severity: daysEmpty > 90 ? "HIGH" : "LOW",
    entityType: "ROLE",
    entityId: role.id,
    entityName: role.name,
    context: { daysEmpty, createdAt: role.createdAt },
  });
}
```

**หมายเหตุ**: `Role.userCount` ต้อง maintain ให้ถูกต้อง — ดู §11 Integration กับ `service/rbac/`

**Recommended action**: "ลบ role ที่ไม่ใช้ หรือ assign ให้ user ที่เหมาะสม"

### 4.4 Dedup Key Format

```
"{companyId}:{type}:{entityId}:{snapshotWeek}"
// snapshotWeek = ISO week string เช่น "2026-W20"
// ป้องกัน alert ซ้ำจาก multi-trigger ในสัปดาห์เดียวกัน
// แต่ถ้า alert ถูก RESOLVED แล้ว สัปดาห์ถัดไปสร้างใหม่ได้ (ตรวจ status ก่อน upsert)
```

---

## 5. Scan Cron

### 5.1 Cron Schedule

```typescript
// /src/app/api/sspm/cron/route.ts
// เรียกจาก Next.js cron (Vercel Cron / Cloud Scheduler)
// Schedule: "0 2 * * 1"  — ทุกวันจันทร์ 02:00 UTC (= 09:00 ICT)

export async function GET(req: Request) {
  // verify cron secret header — ห้ามเปิด public
  const secret = req.headers.get("x-cron-secret");
  if (secret !== process.env.CRON_SECRET) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  // รัน scan ทุก active company
  const companies = await prisma.company.findMany({ where: { isActive: true }, select: { id: true } });
  const results = await Promise.allSettled(
    companies.map(c => scanner.run({ companyId: c.id, triggeredBy: "SYSTEM" }))
  );
  // log + audit
  return Response.json({ ran: results.length });
}
```

> ⚠ VERIFY: `CRON_SECRET` ต้องเพิ่มใน `.env` + Vercel environment variables ก่อน deploy

### 5.2 Manual Trigger (sspm:admin เท่านั้น)

```
POST /api/sspm/scan
Body: { companyId: string }
Auth: session + sspm:admin role
→ เรียก scanner.run({ companyId, triggeredBy: userId })
→ return ScanResult
```

### 5.3 Performance SLO

- Scan ต้องเสร็จใน **< 30 วินาที** สำหรับ tenant ที่มี user ≤ 10,000 คน
- ถ้าเกิน 30 วินาที → log warning + audit; alert ยังสร้างได้แต่ flag ไว้
- Query ต้องใช้ index: `[companyId, isActive, lastLogin]` บน User, `[companyId, userCount]` บน Role

---

## 6. RBAC

### 6.1 Roles สำหรับ SSPM

| Role | รายละเอียด | RBAC action |
|---|---|---|
| `sspm:viewer` | ดู dashboard, ดู alert list, acknowledge | `sspm:read`, `sspm:alert:acknowledge` |
| `sspm:admin` | ทุกอย่างของ viewer + resolve/dismiss alerts, ตั้ง baseline, trigger scan | `sspm:read`, `sspm:alert:*`, `sspm:baseline:write`, `sspm:scan:trigger` |

### 6.2 RBAC Rules ที่เพิ่มใน `service/rbac/rbacService.ts`

```typescript
// เพิ่มต่อจาก 19 rules ปัจจุบัน
{ resource: "SspmDashboard",  action: "read",               roles: ["sspm:viewer", "sspm:admin", "AUDITOR"] },
{ resource: "DriftAlert",     action: "acknowledge",         roles: ["sspm:viewer", "sspm:admin"] },
{ resource: "DriftAlert",     action: "resolve",             roles: ["sspm:admin"] },
{ resource: "DriftAlert",     action: "dismiss",             roles: ["sspm:admin"] },
{ resource: "SspmBaseline",   action: "write",               roles: ["sspm:admin"] },
{ resource: "SspmScan",       action: "trigger",             roles: ["sspm:admin"] },
{ resource: "SspmExport",     action: "read",                roles: ["sspm:admin", "AUDITOR"] },
```

### 6.3 Tenant Isolation

- ทุก query บน `RbacSnapshot`, `DriftAlert`, `SspmBaseline` ต้องมี `companyId` จาก session context
- ห้าม query ข้าม tenant ไม่ว่ากรณีใด (ยกเว้น SUPER_ADMIN ซึ่ง out-of-scope v1)
- API middleware validate `companyId` จาก session ก่อน pass ไปยัง service เสมอ

---

## 7. UI (Single Page Dashboard)

> Path: `src/app/(protected)/admin/sspm/dashboard/page.tsx`
> Server Component by default; client component เฉพาะส่วน interactive

### 7.1 Layout

```
┌─────────────────────────────────────────────────────┐
│  SSPM Dashboard — [CompanyName]     Last scan: [T]  │
│  [Trigger Scan ▶]  (sspm:admin only)                │
├──────────┬──────────┬──────────┬────────────────────┤
│ HIGH: N  │ MED: N   │ LOW: N   │ MTTR avg: N.N วัน  │
│ (alerts) │ (alerts) │ (alerts) │ +N new this week   │
├──────────┴──────────┴──────────┴────────────────────┤
│  Alert List                                         │
│  Filter: [Type ▼] [Severity ▼] [Status ▼] [Search] │
│  ☐ Select all   [Bulk Acknowledge]                  │
│  ┌──────────────────────────────────────────────┐   │
│  │ ● HIGH | RBAC_BLOAT | 2026-05-12 | NEW  [>] │   │
│  │ ● MED  | ORPHAN_USER| 2026-05-10 | ACK  [>] │   │
│  │ ● LOW  | ORPHAN_ROLE| 2026-05-01 | NEW  [>] │   │
│  └──────────────────────────────────────────────┘   │
│  Showing 1–20 of N  [< Prev]  [Next >]              │
└─────────────────────────────────────────────────────┘
```

### 7.2 Alert Detail Drawer

เมื่อกด `[>]` ของ alert ใดๆ:

```
┌─ Alert Detail ─────────────────────────────────────┐
│ Type: RBAC_BLOAT  Severity: HIGH  Status: NEW      │
│ Detected: 2026-05-12 09:00 ICT                     │
│ ─────────────────────────────────────────────────  │
│ Context:                                           │
│   Admin ratio: 35% (baseline: 20%, +15%)          │
│   Admin users: [user1, user2, user3, ...]          │
│ ─────────────────────────────────────────────────  │
│ Recommended action:                                │
│   ตรวจสอบ user ที่มี admin role และลบออกถ้าไม่จำเป็น  │
│ ─────────────────────────────────────────────────  │
│ [Acknowledge]  [Resolve ✓]  [Dismiss ✗]            │
│ Note / Reason: [________________________________]   │
└────────────────────────────────────────────────────┘
```

### 7.3 Baseline Settings (sspm:admin เท่านั้น)

```
Path: /admin/sspm/settings
- Admin ratio threshold: [20]% (configurable slider 5–50%)
- Inactive user threshold: [90] days (configurable 30–365)
- Orphan role threshold: [30] days (configurable 7–180)
- [Save Baseline]
```

### 7.4 Performance SLO ของ UI

- Dashboard load (initial render): **< 1 วินาที** (P95)
- Alert list paginate: **< 500ms** ต่อ page
- ใช้ `loading.tsx` skeleton สำหรับ KPI cards ระหว่าง server fetch

---

## 8. Audit Trail

> ทุก action ผ่าน `auditWrite()` ตาม MASTER §2.4 pattern — append-only, ห้าม modify

### 8.1 Events ที่ต้อง Audit

| Event | Trigger | Fields ที่บันทึก |
|---|---|---|
| `SSPM_SCAN_STARTED` | `SspmScanner.run()` เริ่ม | companyId, triggeredBy, snapshotDate |
| `SSPM_SCAN_COMPLETED` | `SspmScanner.run()` เสร็จ | snapshotId, alertsCreated, alertsDeduped, durationMs |
| `SSPM_SCAN_FAILED` | exception ระหว่าง scan | companyId, error message (ห้าม log stack trace ใน audit) |
| `SSPM_ALERT_ACKNOWLEDGED` | acknowledge | alertId, alertType, actorId, note |
| `SSPM_ALERT_RESOLVED` | resolve | alertId, alertType, actorId, resolutionNote |
| `SSPM_ALERT_DISMISSED` | dismiss | alertId, alertType, actorId, dismissReason |
| `SSPM_BASELINE_UPDATED` | update baseline | baselineType, oldValue, newValue, actorId |
| `SSPM_EXPORT_REQUESTED` | export CSV/JSON | companyId, format, fromDate, toDate, actorId |

### 8.2 Read-Only Export สำหรับ Auditor

```
GET /api/sspm/export?companyId=&format=csv&from=2026-01-01&to=2026-05-16
Auth: sspm:admin หรือ AUDITOR role
→ Stream CSV/JSON ของ DriftAlert ทั้งหมดในช่วง + audit log ของ alert actions
→ Audit: SSPM_EXPORT_REQUESTED บันทึกทันที (ก่อน stream)
```

### 8.3 Compliance Reference

- SSPM alerts สอดคล้องกับ WU-103 compliance evidence framework:
  - ISO 27001 A.9.2 (User access management) — ORPHAN_USER + RBAC_BLOAT alerts
  - ISO 27001 A.9.4 (System access control) — RBAC_BLOAT alerts
  - NIST AC-2 (Account management) — ORPHAN_USER alerts
  - NIST AC-6 (Least privilege) — RBAC_BLOAT alerts
- v2 จะเพิ่ม automatic compliance score per control (ต้องรอ baseline definition)

---

## 9. Tests

### 9.1 Detector Unit Tests

```typescript
describe("RbacBloatDetector", () => {
  it("ไม่สร้าง alert เมื่อ adminRatio ≤ threshold", async () => {
    // 3 admin / 20 total = 15% < threshold 20% → alerts = []
  });

  it("สร้าง alert LOW เมื่อ adminRatio เกิน threshold เล็กน้อย (< +10pp)", async () => {
    // 6 admin / 20 total = 30%, threshold 20%, delta = +10pp → severity LOW
  });

  it("สร้าง alert MEDIUM เมื่อ delta > 10pp", async () => {
    // 7 admin / 20 total = 35%, threshold 20%, delta = +15pp → severity MEDIUM
  });

  it("สร้าง alert HIGH เมื่อ delta > 20pp", async () => {
    // 9 admin / 20 total = 45%, threshold 20%, delta = +25pp → severity HIGH
  });
});

describe("OrphanUserDetector", () => {
  it("ไม่สร้าง alert สำหรับ user ที่ login ภายใน threshold", async () => {
    // lastLogin = 89 วันที่แล้ว, threshold 90 วัน → alert = []
  });

  it("สร้าง alert MEDIUM สำหรับ user ที่ไม่ login 91–180 วัน", async () => {
    // lastLogin = 100 วันที่แล้ว → severity MEDIUM
  });

  it("สร้าง alert HIGH สำหรับ user ที่ไม่ login > 180 วัน", async () => {
    // lastLogin = 200 วันที่แล้ว → severity HIGH
  });

  it("ไม่ flag user ที่ isActive = false", async () => {
    // deactivated user ไม่ควรสร้าง alert
  });
});

describe("OrphanRoleDetector", () => {
  it("ไม่สร้าง alert สำหรับ role ที่มี user ≥ 1", async () => {
    // role.userCount = 1 → alert = []
  });

  it("ไม่สร้าง alert สำหรับ role ว่างแต่เพิ่งสร้าง (< threshold days)", async () => {
    // createdAt = 10 วันที่แล้ว, threshold 30 วัน → alert = []
  });

  it("สร้าง alert LOW สำหรับ role ว่าง 31–90 วัน", async () => {
    // userCount = 0, updatedAt = 60 วันที่แล้ว → severity LOW
  });

  it("สร้าง alert HIGH สำหรับ role ว่าง > 90 วัน", async () => {
    // userCount = 0, updatedAt = 120 วันที่แล้ว → severity HIGH
  });
});
```

### 9.2 Scan Idempotency Tests

```typescript
describe("SspmScanner — idempotency", () => {
  it("รัน scan 2 ครั้งในสัปดาห์เดียวกัน: ครั้งที่ 2 = no-op (alertsCreated=0, alertsDeduped>0)", async () => {
    const r1 = await scanner.run({ companyId, triggeredBy: "SYSTEM" });
    const r2 = await scanner.run({ companyId, triggeredBy: "SYSTEM" });
    expect(r2.alertsCreated).toBe(0);
    expect(r2.alertsDeduped).toBe(r1.alertsCreated);
    // ตรวจ DriftAlert count ไม่เพิ่ม
    const count = await prisma.driftAlert.count({ where: { companyId } });
    expect(count).toBe(r1.alertsCreated);
  });

  it("รัน scan หลัง resolve alert: สัปดาห์ถัดไปสร้าง alert ใหม่ได้ถ้ายังมีปัญหา", async () => {
    // setup: trigger alert → resolve → advance 7 วัน → scan → expect new alert
  });

  it("dryRun: scan ไม่ persist alert แต่ return summary ถูกต้อง", async () => {
    const r = await scanner.run({ companyId, triggeredBy: "test-user", dryRun: true });
    expect(r.alertsCreated).toBe(0);
    // ตรวจ DB ไม่มี snapshot / alert ใหม่
  });
});
```

### 9.3 Alert Action Tests

```typescript
describe("SspmAlertService", () => {
  it("acknowledge: status เปลี่ยนจาก NEW → ACKNOWLEDGED + audit log", async () => {});

  it("resolve: ต้องมี note ไม่ว่าง; status → RESOLVED", async () => {
    await expect(service.resolve({ alertId, companyId, actorId, note: "" }))
      .rejects.toThrow("note is required");
  });

  it("dismiss: ต้องมี reason; status → DISMISSED", async () => {});

  it("bulkAcknowledge: รายการที่ไม่ใช่ NEW ถูก skip (succeeded + failed ถูกต้อง)", async () => {});

  it("ห้าม action บน alert ที่เป็น RESOLVED แล้ว", async () => {
    await expect(service.acknowledge({ alertId: resolvedAlertId, ... }))
      .rejects.toThrow();
  });
});
```

### 9.4 UI Test (Playwright)

```
Scenario: Alert list + acknowledge action

1. login as user ที่มี sspm:viewer role
2. GET /admin/sspm/dashboard → ตรวจ KPI cards render (H/M/L counts)
3. Filter by type=ORPHAN_USER → list แสดงเฉพาะ ORPHAN_USER alerts
4. คลิก alert → drawer เปิด → context แสดง
5. คลิก [Acknowledge] → status เปลี่ยนเป็น ACKNOWLEDGED ใน list
6. ตรวจ audit log: SSPM_ALERT_ACKNOWLEDGED ถูกสร้าง

Scenario: sspm:viewer ไม่เห็นปุ่ม Resolve / Trigger Scan

1. login as sspm:viewer
2. ตรวจ [Trigger Scan ▶] ไม่แสดง
3. เปิด drawer → ปุ่ม [Resolve] / [Dismiss] ไม่แสดง
```

---

## 10. Acceptance Criteria (WU-316 + v1 scope)

> Mirror จาก `docs/reports/EXECUTION_PLAN.md` WU-316 acceptance criteria + เพิ่มเติมตาม v1 scope decision

### 10.1 Functional

☐ RBAC drift detection: scan สร้าง DriftAlert type=RBAC_BLOAT เมื่อ admin ratio เกิน baseline (default 20%)<br>
☐ Inactive user: scan flag user ที่ไม่ login > 90 วัน (configurable) เป็น ORPHAN_USER alert<br>
☐ Orphan role: scan flag role ที่ไม่มี user > 30 วัน (configurable) เป็น ORPHAN_ROLE alert<br>
☐ Alert actions: acknowledge / resolve (ต้องมี note) / dismiss (ต้องมี reason) ทำงานถูกต้อง<br>
☐ Bulk acknowledge: เลือกหลาย alert แล้ว acknowledge พร้อมกันได้<br>
☐ Dashboard KPI cards: แสดง alert count by severity + MTTR + new this week<br>
☐ Alert filter: กรองตาม type / severity / status ได้<br>
☐ Export: ดาวน์โหลด CSV/JSON ของ alert ได้ (AUDITOR + sspm:admin เท่านั้น)<br>
☐ Baseline settings: sspm:admin ตั้ง threshold ต่อ tenant ได้<br>
☐ **Deferred v2**: config baseline diff + ISO 27001 compliance scoring ยังไม่อยู่ใน v1

### 10.2 Technical

☐ Scan idempotent: รัน 2 ครั้งในสัปดาห์เดียวกัน = no duplicate alerts<br>
☐ dedupKey unique constraint: conflict ที่ DB level กัน race condition<br>
☐ Scan performance: เสร็จ **< 30 วินาที** สำหรับ tenant ≤ 10,000 users<br>
☐ Dashboard load: **< 1 วินาที** P95 (initial render)<br>
☐ RBAC: sspm:viewer ไม่สามารถ resolve/dismiss/trigger-scan ได้<br>
☐ Tenant isolation: ไม่มี query ที่ leak ข้อมูลข้าม companyId<br>
☐ Audit log ครบทุก event ตาม §8.1<br>
☐ `npm run typecheck` pass (ไม่มี error ใหม่)<br>
☐ Unit tests ทุก detector pass (ครอบ boundary conditions)<br>
☐ Scan idempotency test pass<br>
☐ UI Playwright test: alert filter + acknowledge action pass

### 10.3 Out-of-scope v1 (explicit deferral)

- Config baseline diff (file / env setting drift)
- ISO 27001 compliance score per control
- Email / webhook / LINE notification (แสดงใน UI only)
- Auto-remediation (disable user / remove role)
- Cross-tenant benchmark
- SIEM integration (WU-312 CDC — v2)

---

## 11. Open Questions

### 11.1 RBAC Bloat Threshold (ต้องการ decision)

**คำถาม**: ใช้ % (เช่น > 20% admin) หรือ static count (เช่น > 10 admin/tenant)?

**Recommendation**: ใช้ % เพราะ scale ตาม tenant size — บริษัทที่มี 5 คนกับ 500 คนควร threshold ต่างกัน. Static count เหมาะแค่ขนาดเดียว.

**Default**: 20% — ⚠ VERIFY: ตรวจสอบกับ customer pilot ว่า 20% เหมาะสมกับ KX tenant profile จริงหรือไม่

**Owner**: Product Owner + Security reviewer

### 11.2 Inactive User Threshold

**คำถาม**: 90 วัน hardcoded vs configurable per tenant?

**Recommendation**: configurable per tenant ผ่าน `SspmBaseline` (default 90 วัน) — เพราะบางธุรกิจมี seasonal worker หรือ consultant ที่ใช้งานไม่สม่ำเสมอ

**Owner**: Product Owner

### 11.3 Auto-resolve Orphan

**คำถาม**: ควร auto-cleanup orphan role / user หลัง X วันหรือไม่?

**Recommendation**: Defer to v2 — v1 manual review เท่านั้น. Auto-remediation ต้องผ่าน workflow approval (WU-205) ก่อนทำได้ปลอดภัย. Risk ถ้า auto-remove: ผู้ใช้ seasonal อาจถูกปิดสิทธิ์โดยไม่ตั้งใจ.

**Owner**: Security reviewer + Product Owner

### 11.4 `Role.userCount` Maintenance

**คำถาม**: `Role.userCount` ควร maintain เป็น denormalized counter หรือ query จริงทุก scan?

**Recommendation v1**: query จริง (`COUNT(UserRole WHERE roleId=X)`) ทุก scan เพื่อความ accurate — denormalized counter ต้อง maintain ทุก user-role change ซึ่งซับซ้อน. ถ้า scan ช้า → switch to counter pattern + background job ใน v2.

⚠ VERIFY: ตรวจสอบว่า `prisma/schema.prisma` ปัจจุบันมี `Role` model พร้อม relation ไปยัง `User` หรือไม่ — ถ้าไม่มีต้องเพิ่มก่อน implement detector

### 11.5 snapshotWeek Boundary

**คำถาม**: snapshotWeek ใช้ ISO week (Mon–Sun) หรือ calendar week (Sun–Sat)?

**Recommendation**: ISO week (ISO 8601, Mon = day 1) เพราะสอดคล้องกับ cron ที่รันวันจันทร์. ใช้ `date-fns/getISOWeek` + `getISOWeekYear` สร้าง key `"{year}-W{week}"`.

---

## 12. Integration Points

### 12.1 service/rbac/ (required for v1)

- `SspmScanner` อ่าน user-role mapping จาก `service/rbac/rbacService.ts` หรือ Prisma โดยตรง
- เมื่อ RBAC rules เปลี่ยน → scan ถัดไปจะ detect drift โดยอัตโนมัติ
- `Role.userCount` — ดู §11.4

### 12.2 WU-103 Compliance Evidence (existing)

- SSPM alerts สามารถอ้างอิงเป็น evidence ของ ISO 27001 A.9.2 / A.9.4 + NIST AC-2 / AC-6
- Export CSV ของ alerts สามารถ attach ใน compliance evidence folder: `docs/reports/evidence/compliance/<year>/sspm/`
- v2: auto-generate compliance scoring ที่นำ alert counts ไปคำนวณ control coverage score

### 12.3 WU-205 Workflow Engine (v2 — deferred)

- Orphan user resolution อาจ trigger workflow: "reassign / deactivate user" ผ่าน WU-205 hooks
- v1 manual เท่านั้น — เปิด drawer + บันทึก note เอง

### 12.4 WU-312 CDC Event Streaming (v2 — deferred)

- DriftAlert สร้างใหม่ → emit event ผ่าน MongoDB Change Streams ไป external SIEM (Splunk, Elastic SIEM)
- v1 ไม่มี external emit — แสดงใน UI เท่านั้น
- Schema event ที่วางแผน: `sspm.alert.created`, `sspm.alert.resolved`

---

## References

- **Cross-references**: [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md) · [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md) · [CDC_STREAMING_SPEC](./CDC_STREAMING_SPEC.th.md)
- **Compliance**: `docs/reports/evidence/compliance/2026-05/iso27001-gap.md` (A.9.2, A.9.4) · `docs/reports/evidence/compliance/2026-05/nist-controls.md` (AC-2, AC-6)
- **WU**: WU-316 (implementation) · WU-205 (Workflow — v2 dependency) · WU-103 (Compliance matrix — reference) · WU-312 (CDC — v2 SIEM integration)
- **ADR**: `docs/reports/decisions/ARCHITECTURE_DECISION_2026-05.md` (dual-track service layer)
- **Architecture**: Phase 3 module → `src/domain/services/sspm/` (Hexagonal) + `src/domain/ports/sspm.ts`
- **Research**: ERP Market Deep-Dive §4.2.9 (SSPM trend) + WU-316 `v1_scope_decision` annotation

---

> **Version**: v1.0.0 · **Date**: 2026-05-16 · **Status**: draft
> **Author**: erp-module-architect · **Do NOT implement until WU-316 claimed via `scripts/claim.ts acquire`**
> **Scope**: MINIMAL v1 (autonomous decision 2026-05-16) — RBAC drift + orphan user/role only; config baseline diff + ISO 27001 compliance scoring deferred to v2
