# FORM_STUDIO_SPEC (TH) — Prompt เสริม

**v1.0.0** (2026-05-16) · **🟡 SPEC** (P2 — Batch H; WU-306; depends_on: WU-205) · **Parent**: [MASTER §2 + §11](../../MASTER_PROMPT.th.md) · **Related**: [MULTI_COMPANY_DESIGN](./MULTI_COMPANY_DESIGN.th.md) · [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md) · [AGENT_ROUTING_SPEC](./AGENT_ROUTING_SPEC.th.md)

> **Status**: draft (review pending) · **Source**: research §3.5 (Odoo Studio lesson) + §3.6 (Acumatica xRP) + WU-306 acceptance criteria

---

## 1. วัตถุประสงค์

Form Studio คือ low-code customization layer สำหรับ KX ERP ที่ช่วยให้:

- **Partner/implementer** สามารถเพิ่ม custom fields, จัดเรียง layout, กำหนด validation rules บน entities ที่มีอยู่ (Customer, Invoice, PO, ฯลฯ) **โดยไม่ต้องแก้ codebase**
- **Admin ระดับบริษัท (tenant admin)** กำหนดว่าแต่ละ role เห็น/แก้ field ไหนได้บ้าง
- **Form layout** แตกต่างกันได้ตาม role เช่น มุมมอง "AR Collector" เห็น field payment ครบ แต่ "Salesperson" เห็นเฉพาะ field ที่เกี่ยวข้องกับ deal

**ถ้าไม่มี**: Partner ต้อง fork codebase หรือรอ engineering sprint ทุกครั้งที่ client ต้องการ field พิเศษ เช่น `poNumber` บนใบแจ้งหนี้, `industry` บนข้อมูลลูกค้า → ค่าใช้จ่าย customization สูง → ปิดดีล partner ไม่ได้

### 1.1 Competitive Context

| Product | Approach | ข้อจำกัด |
|---|---|---|
| Odoo Studio | Visual form designer built-in | ผูกกับ Odoo ORM + Python; ไม่ portable |
| Acumatica xRP | Screen-level customization + code injection | ยืดหยุ่นสูงแต่ซับซ้อน; ต้องการ C# dev |
| Salesforce (Custom Objects) | Point-and-click field/layout builder | ราคาสูง; ผูกกับ platform |
| **KX Form Studio (WU-306)** | Open TS/React; Hexagonal-compliant; tenant-scoped | v1: custom fields บน entities ที่มีอยู่เท่านั้น |

### 1.2 Scope

| ในขอบเขต | นอกขอบเขต |
|---|---|
| Custom fields บน existing entities (Customer, Invoice, PO, SO, ...) | Custom entity creation (schema migration overhead — Phase 4) |
| Form layout designer: sections, columns (1–3 col), tabs | Mobile-specific layout builder (ใช้ responsive CSS แทน) |
| Validation rules (JSONLogic-based) | Scripted event hooks (เช่น onSave trigger custom JS) |
| Per-field RBAC (hide / read-only / editable per role) | Row-level custom security policy |
| Publish workflow (draft → review → publish ผ่าน WU-205) | Cross-tenant template marketplace (Phase 4) |
| 10+ supported entity types (ดู §2.1) | Custom computed fields ที่ต้องรัน server logic |
| PDPA PII flagging per field | Full data governance catalog |

### 1.3 Relationship ระหว่างโมดูล

```
Admin UI (/admin/studio/form/{entityName}/{layoutName})
  │
  ▼
FormLayoutService.save/publish()        ← draft → published
  │
  ├─ WorkflowEngine (WU-205)            ← publish ผ่าน approval workflow
  ├─ CustomFieldService.define()        ← เพิ่ม field definition
  └─ ValidationService.evaluate()       ← pre-save hook บน entity mutation
  │
  ▼
Entity page (/sal/customer/{id}, /inv/invoice/{id}, ...)
  │
  └─ FormRenderer                       ← load layout + custom field values
       ├─ Layout cache (per company+role, TTL 5 min)
       └─ CustomFieldValue.getValues()  ← fetch custom field data
```

---

## 2. Domain Model

> **หมายเหตุ**: Custom field values ไม่เก็บ amount หน่วยเงิน → ไม่มีข้อกำหนด BigInt. ถ้า field ชนิด NUMBER ใช้เป็น amount → แนะนำให้ผู้ออกแบบ form กำหนด field label ชัดเจน + เพิ่ม note ว่าเป็น informational เท่านั้น ไม่ใช่ transactional amount.
> `companyId` required ทุก model (row-level isolation ตาม MULTI_COMPANY_DESIGN §2).

### 2.1 Supported Entities (v1)

entities ที่รองรับ custom fields ใน v1 (ขยายได้โดยเพิ่มค่าใน `SUPPORTED_ENTITIES` constant):

| entityName | Module | ตัวอย่าง custom fields ที่ client มักขอ |
|---|---|---|
| `Customer` | sal/crm | industry, customerTier, creditRating, assignedRmId |
| `Supplier` | prc | supplierCategory, contractExpiry, certificationRef |
| `Invoice` | inv/ar | poNumber, projectCode, referenceDoc, internalNote |
| `PurchaseOrder` | prc | budgetCode, approvalReference, costCenter |
| `SalesOrder` | sal | campaignCode, saleRegion, specialInstruction |
| `Product` | wms/inv | hsCode, countryOfOrigin, warrantyMonths, productTier |
| `Employee` | hr | employeeGrade, shiftGroup, uniformSize, trainingLevel |
| `ServiceCase` | svc | caseCategory, rootCause, escalationLevel, slaOverride |
| `GoodsReceipt` | wms | inspectionResult, inspectorId, warehouseZone |
| `JournalEntry` | gl | referenceProject, budgetPeriod, internalMemo |

### 2.2 CustomFieldDefinition

```prisma
model CustomFieldDefinition {
  id              String         @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String         @db.ObjectId
  entityName      String         // "Customer" | "Invoice" | ... (ต้องอยู่ใน SUPPORTED_ENTITIES)
  fieldName       String         // camelCase เช่น "poNumber", "industryCode"
  fieldLabelTh    String         // label ภาษาไทย
  fieldLabelEn    String?        // label ภาษาอังกฤษ
  dataType        CustomDataType
  isRequired      Boolean        @default(false)
  defaultValue    String?        // serialized JSON string (ทุก type)
  validation      Json?          // { min?, max?, regex?, enumValues?, referenceEntity? }
  displayOrder    Int            @default(0) // สำหรับ default ordering
  isPiiField      Boolean        @default(false) // PDPA flag — ต้องเพิ่ม audit ละเอียด
  isActive        Boolean        @default(true)
  createdAt       DateTime       @default(now())
  updatedAt       DateTime       @updatedAt
  createdBy       String         @db.ObjectId
  updatedBy       String         @db.ObjectId
  version         Int            @default(0)  // optimistic concurrency

  values          CustomFieldValue[]

  @@unique([companyId, entityName, fieldName])
  @@index([companyId, entityName, isActive])
}

enum CustomDataType {
  STRING          // text input
  NUMBER          // numeric (informational เท่านั้น — ดูหมายเหตุด้านบน)
  DATE            // date picker (ISO date string)
  BOOLEAN         // checkbox / toggle
  ENUM            // select จาก validation.enumValues[]
  REFERENCE       // foreign key ref ไปยัง validation.referenceEntity
  MULTILINE       // textarea
  URL             // URL input + validation
}
```

### 2.3 CustomFieldValue

```prisma
// Storage Strategy A (Polymorphic table) — เหตุผลดู §10.1
model CustomFieldValue {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String   @db.ObjectId
  entityName      String   // "Customer"
  entityId        String   @db.ObjectId  // ID ของ record จริง (เช่น Customer.id)
  fieldName       String   // camelCase ตรงกับ CustomFieldDefinition.fieldName
  value           Json     // { str?: string, num?: number, bool?: boolean, date?: string }
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  createdBy       String   @db.ObjectId
  updatedBy       String   @db.ObjectId

  @@unique([companyId, entityName, entityId, fieldName])  // idempotency
  @@index([companyId, entityName, entityId])              // primary read pattern
  @@index([companyId, fieldName])                         // reporting: ดึง field เดียวข้ามหลาย entities
}
```

> ⚠ VERIFY: MongoDB ไม่มี foreign key constraint ข้าม collection — `entityId` ต้องตรวจสอบ existence ใน application layer (CustomFieldService.setValue) ก่อนบันทึก

### 2.4 FormLayout

```prisma
model FormLayout {
  id              String       @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String       @db.ObjectId
  entityName      String       // "Customer" | "Invoice" | ...
  layoutName      String       // "default" | "ar-collector-view" | "salesperson-view"
  displayName     String?      // human-readable เช่น "มุมมอง AR Collector"
  layout          Json         // LayoutDefinition (ดู §2.5)
  rolesAllowed    String[]     // role IDs หรือ role names ที่เห็น layout นี้
  status          LayoutStatus @default(DRAFT)
  publishedAt     DateTime?
  publishedBy     String?      @db.ObjectId
  workflowInstanceId String?   @db.ObjectId  // WU-205 approval instance
  version         Int          @default(1)   // เพิ่มทุกครั้งที่ publish ใหม่
  snapshotHistory Json?        // array ของ layout JSON เวอร์ชันก่อนๆ (max 10)
  isDefault       Boolean      @default(false)  // layout ที่ใช้เมื่อไม่ match role
  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt
  createdBy       String       @db.ObjectId
  updatedBy       String       @db.ObjectId

  @@unique([companyId, entityName, layoutName])
  @@index([companyId, entityName, status])
}

enum LayoutStatus {
  DRAFT
  REVIEW       // รอ approval ผ่าน WU-205 workflow
  PUBLISHED
  ARCHIVED
}
```

### 2.5 LayoutDefinition (JSON Schema)

```typescript
// type สำหรับ FormLayout.layout field — ไม่ใช่ Prisma model
interface LayoutDefinition {
  schemaVersion: "1.0";
  sections: LayoutSection[];
}

interface LayoutSection {
  id: string;             // UUID
  title?: string;         // หัว section (ภาษาไทย/อังกฤษ)
  collapsible?: boolean;
  columns: 1 | 2 | 3;    // จำนวนคอลัมน์ (responsive: 3-col → 2-col → 1-col ตาม breakpoint)
  fields: LayoutField[];
}

interface LayoutField {
  fieldName: string;      // ต้องตรงกับ CustomFieldDefinition.fieldName หรือ "core:{fieldName}" สำหรับ native fields
  fieldType: "custom" | "core";  // custom = CustomFieldDefinition; core = entity native field
  colspan?: 1 | 2 | 3;   // ใช้กี่ column (ไม่เกิน section.columns)
  hidden?: boolean;       // hide field จาก layout
  readonly?: boolean;     // force read-only โดยไม่ขึ้นกับ RBAC
  rbacOverride?: {        // override visibility/editability per role
    [roleId: string]: "hidden" | "readonly" | "editable";
  };
  order: number;          // ลำดับใน section
}
```

### 2.6 FormValidationRule

```prisma
model FormValidationRule {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String   @db.ObjectId
  entityName      String
  ruleName        String   // "invoice-high-value-requires-po", "customer-taxid-required"
  condition       Json     // JSONLogic expression — ดู §6
  errorMessageTh  String   // ข้อความ error ภาษาไทย
  errorMessageEn  String?  // ข้อความ error ภาษาอังกฤษ
  severity        RuleSeverity @default(ERROR)  // ERROR = block save; WARNING = แจ้งแต่ไม่ block
  isEnabled       Boolean  @default(true)
  appliesOnCreate Boolean  @default(true)
  appliesOnUpdate Boolean  @default(true)
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  createdBy       String   @db.ObjectId
  updatedBy       String   @db.ObjectId

  @@unique([companyId, entityName, ruleName])
  @@index([companyId, entityName, isEnabled])
}

enum RuleSeverity { ERROR WARNING }
```

---

## 3. Service Contracts (Ports)

> **Architecture**: WU-306 เป็น Phase 3 module ใหม่ ตาม WU-101 ADR dual-track → วางที่ `service/form-studio/` (legacy pattern ปัจจุบัน) จนกว่าทีมจะ approve Hexagonal migration. Port interface อยู่ที่ `src/domain/ports/form-studio.ts` (ใช้ได้ทั้งสอง path). **ห้ามสร้างทั้งสองที่พร้อมกัน** — บันทึก decision ใน WORKLOG ก่อน claim WU-306.

### 3.1 Port Definition (`src/domain/ports/form-studio.ts`)

```typescript
// ห้าม import Prisma หรือ adapter ใน file นี้ — interface เท่านั้น

// --- Custom Field ---

export interface DefineFieldInput {
  companyId: string;
  entityName: string;
  fieldName: string;          // camelCase; ต้องไม่ชนกับ native fields
  fieldLabelTh: string;
  fieldLabelEn?: string;
  dataType: CustomDataType;
  isRequired?: boolean;
  defaultValue?: unknown;
  validation?: FieldValidation;
  isPiiField?: boolean;
  idempotencyKey: string;     // "FIELD-{companyId}-{entityName}-{fieldName}"
}

export interface FieldValidation {
  min?: number;               // NUMBER: min value
  max?: number;               // NUMBER: max value
  regex?: string;             // STRING: regex pattern (⚠ VERIFY: ตรวจสอบ regex DoS risk)
  enumValues?: string[];      // ENUM: allowed values
  referenceEntity?: string;   // REFERENCE: target entity name
  maxLength?: number;         // STRING/MULTILINE
}

export interface UpdateFieldInput {
  companyId: string;
  entityName: string;
  fieldName: string;
  fieldLabelTh?: string;
  fieldLabelEn?: string;
  isRequired?: boolean;
  defaultValue?: unknown;
  validation?: FieldValidation;
  isPiiField?: boolean;
  version: number;            // optimistic concurrency
  idempotencyKey: string;
}

export interface CustomFieldService {
  /**
   * สร้าง field ใหม่ — idempotent ด้วย (companyId, entityName, fieldName)
   * ถ้า field มีอยู่แล้ว → return existing ถ้า definition ตรงกัน; error ถ้าต่างกัน
   */
  define(input: DefineFieldInput): Promise<CustomFieldResult>;

  /**
   * แก้ไข field definition
   * ถ้ามี values อยู่แล้ว: fieldName และ dataType ห้ามเปลี่ยน (เปลี่ยนได้: label, validation, isPiiField)
   */
  update(input: UpdateFieldInput): Promise<CustomFieldResult>;

  /**
   * ลบ field definition — อนุญาตเฉพาะเมื่อยังไม่มี CustomFieldValue ใดๆ สำหรับ field นี้
   * ถ้ามี values → throw FieldHasValuesError (ต้อง archive แทน)
   */
  remove(companyId: string, entityName: string, fieldName: string): Promise<void>;

  /**
   * Archive field (isActive=false) — ยังเก็บ values ไว้ แต่ไม่แสดงใน designer
   */
  archive(companyId: string, entityName: string, fieldName: string): Promise<void>;

  /**
   * ดึง field definitions ทั้งหมดของ entity ใน company
   */
  listFields(companyId: string, entityName: string): Promise<CustomFieldResult[]>;

  /**
   * บันทึก custom field values สำหรับ entity record หนึ่งๆ
   * values: { [fieldName]: value } — เช่น { poNumber: "PO-001", industry: "RETAIL" }
   * idempotent: เรียกซ้ำด้วย (entityId, fieldName) เดิม = upsert
   */
  setValues(
    companyId: string,
    entityName: string,
    entityId: string,
    values: Record<string, unknown>,
    actorId: string
  ): Promise<void>;

  /**
   * ดึง custom field values ทั้งหมดของ entity record
   * Return: { [fieldName]: value } map
   */
  getValues(
    companyId: string,
    entityName: string,
    entityId: string
  ): Promise<Record<string, unknown>>;
}

export interface CustomFieldResult {
  fieldId: string;
  entityName: string;
  fieldName: string;
  dataType: CustomDataType;
  isActive: boolean;
}
```

### 3.2 FormLayoutService

```typescript
export interface SaveLayoutInput {
  companyId: string;
  entityName: string;
  layoutName: string;
  displayName?: string;
  layout: LayoutDefinition;    // validated ตาม JSON schema ก่อน save
  rolesAllowed: string[];
  isDefault?: boolean;
  idempotencyKey: string;      // "LAYOUT-{companyId}-{entityName}-{layoutName}"
}

export interface FormLayoutService {
  /**
   * Save layout เป็น DRAFT — validate LayoutDefinition ก่อนเสมอ
   * ถ้า layoutName มีอยู่แล้ว (status=DRAFT) → upsert; status=PUBLISHED → error (ต้อง create new version)
   */
  save(input: SaveLayoutInput): Promise<LayoutResult>;

  /**
   * ส่ง layout เข้า approval workflow (WU-205)
   * status DRAFT → REVIEW; สร้าง WorkflowInstance
   * ถ้า company ไม่มี publish workflow configured → auto-publish (REVIEW → PUBLISHED ทันที)
   */
  submit(companyId: string, entityName: string, layoutName: string, actorId: string): Promise<LayoutResult>;

  /**
   * Publish layout (เรียกโดย WorkflowEngine หลัง approval)
   * status REVIEW → PUBLISHED; บันทึก snapshot ของ layout ก่อนหน้า
   * invalidate cache ทันที
   */
  publish(companyId: string, entityName: string, layoutName: string, approvedBy: string): Promise<LayoutResult>;

  /**
   * ดึง layout ที่ PUBLISHED สำหรับ entityName + role ที่กำหนด
   * Cache per (companyId, entityName, roleId) — TTL 5 นาที
   * ถ้าไม่มี layout ที่ match role → return isDefault=true layout; ถ้าไม่มีเลย → return null (ใช้ static form)
   */
  get(companyId: string, entityName: string, roleId: string): Promise<LayoutDefinition | null>;

  /**
   * Rollback ไปยัง version ก่อนหน้า (max 10 versions)
   * สร้าง DRAFT ใหม่จาก snapshot → ต้อง submit/publish อีกครั้ง
   */
  rollback(companyId: string, entityName: string, layoutName: string, targetVersion: number, actorId: string): Promise<LayoutResult>;
}

export interface LayoutResult {
  layoutId: string;
  layoutName: string;
  entityName: string;
  status: LayoutStatus;
  version: number;
  workflowInstanceId?: string;
}
```

### 3.3 ValidationService

```typescript
export interface ValidationContext {
  entityName: string;
  entityData: Record<string, unknown>;   // native fields + custom fields merged
  companyId: string;
  isCreate: boolean;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationViolation[];
  warnings: ValidationViolation[];
}

export interface ValidationViolation {
  ruleName: string;
  messageTh: string;
  messageEn?: string;
  severity: "ERROR" | "WARNING";
}

export interface ValidationService {
  /**
   * ประเมิน rules ทั้งหมดที่ enable สำหรับ entityName ใน company
   * เรียกเป็น pre-save hook บน entity mutation เสมอ (server-side)
   * ห้าม bypass ฝั่ง client — client-side hint เป็น UX เสริมเท่านั้น
   */
  evaluate(ctx: ValidationContext): Promise<ValidationResult>;

  /**
   * ทดสอบ rule เดี่ยวๆ โดยไม่ save — ใช้ใน designer UI preview
   */
  evaluateRule(
    condition: unknown,       // JSONLogic expression
    entityData: Record<string, unknown>
  ): boolean;
}
```

---

## 4. UI (Designer)

### 4.1 Route Structure

```
src/app/(protected)/admin/studio/
├── page.tsx                          ← index: รายการ entity ที่มี custom fields
├── form/
│   └── [entityName]/
│       └── [layoutName]/
│           ├── page.tsx              ← Designer canvas (Server Component shell)
│           └── _components/
│               ├── FieldPalette.tsx  ← drag source
│               ├── LayoutCanvas.tsx  ← drop zone (client component)
│               ├── PropertyPanel.tsx ← ปรับ field properties
│               ├── PreviewModal.tsx  ← read-only preview
│               └── PublishButton.tsx ← trigger submit → workflow
```

### 4.2 Designer Flow

```
1. เลือก entityName → แสดง fields ที่มีอยู่ (native + custom)
2. Drag field จาก FieldPalette → Drop บน LayoutCanvas (section/column target)
3. Click field บน canvas → PropertyPanel แสดง: label, validation, rbacOverride, colspan
4. เพิ่ม section (+ section button) → กำหนด columns (1/2/3)
5. Preview mode: render form อ่านอย่างเดียวพร้อม sample data
6. Save → status=DRAFT (auto-save every 30s)
7. Submit for review → WorkflowEngine.start("FORM_LAYOUT_PUBLISH", layoutId)
8. หลัง approval → FormLayoutService.publish() → invalidate cache
```

### 4.3 Drag-and-Drop Library

> ⚠ VERIFY: `react-grid-layout` (npm) — ตรวจสอบ version, stars ≥ 100, ไม่มี known CVE ก่อน adopt.
> Alternative ที่ควรพิจารณา: `@dnd-kit/sortable` (DnD Kit — well-maintained, tree-shaking ดีกว่า). ทั้งสองเป็น popular choices แต่ต้องตรวจ CVE และ peer deps (React 19) ก่อน lock in.
>
> ถ้าทั้งสองมีปัญหา compatibility กับ React 19 → ใช้ native HTML5 Drag and Drop API + custom hook แทน (zero-dep, Law 3 — minimum abstraction).

```typescript
// ตัวอย่าง: LayoutCanvas ใช้ DnD Kit (หรือ react-grid-layout — pending decision)
// กำหนดใน WORKLOG ก่อน implement

// Client Component
"use client";
import { DndContext, useSortable } from "@dnd-kit/sortable";  // ⚠ VERIFY version

export function LayoutCanvas({ sections, onReorder }: LayoutCanvasProps) {
  return (
    <DndContext onDragEnd={handleDragEnd}>
      {sections.map(section => (
        <SectionDropZone key={section.id} section={section} />
      ))}
    </DndContext>
  );
}
```

### 4.4 FieldPalette

Field types ที่ drag ได้:

| Icon | Type | Component ที่ render |
|---|---|---|
| T | STRING | `<Input type="text" />` |
| 123 | NUMBER | `<Input type="number" />` |
| [=] | DATE | `<DatePicker />` |
| ✓ | BOOLEAN | `<Checkbox />` / `<Switch />` |
| ▼ | ENUM | `<Select />` พร้อม options จาก enumValues |
| ↗ | REFERENCE | `<Combobox />` พร้อม search ไปยัง referenceEntity |
| ¶ | MULTILINE | `<Textarea />` |
| 🔗 | URL | `<Input type="url" />` |

### 4.5 Native Fields บน Canvas

Designer แสดง native entity fields ด้วย prefix `core:` เพื่อแยกจาก custom fields:
- drag ได้ (จัดลำดับ) แต่ไม่สามารถลบหรือเปลี่ยน dataType
- `rbacOverride` สามารถตั้งได้ (hide/readonly ตาม role)

---

## 5. Runtime Rendering

### 5.1 FormRenderer Pattern

Entity pages โหลด layout แบบ dynamic ผ่าน Server Component:

```typescript
// src/app/(protected)/sal/customer/[id]/page.tsx (ตัวอย่าง)
import { FormRenderer } from "@/components/form-studio/FormRenderer";

export default async function CustomerDetailPage({ params }) {
  const { customer, customFieldValues, layout } = await loadCustomerWithLayout(
    params.id,
    session.companyId,
    session.roleId
  );

  // layout = null ถ้าไม่มี Form Studio layout → render static form แทน
  return layout
    ? <FormRenderer layout={layout} entityData={{ ...customer, ...customFieldValues }} />
    : <CustomerStaticForm customer={customer} />;
}
```

### 5.2 loadCustomerWithLayout (parallel fetch pattern)

```typescript
async function loadCustomerWithLayout(id: string, companyId: string, roleId: string) {
  const [customer, customFieldValues, layout] = await Promise.all([
    prisma.customer.findUnique({ where: { id } }),
    customFieldService.getValues(companyId, "Customer", id),
    formLayoutService.get(companyId, "Customer", roleId),   // cache hit = < 5ms
  ]);
  return { customer, customFieldValues, layout };
}
```

### 5.3 Cache Strategy

```typescript
// Layout cache: in-memory LRU (default) หรือ Redis ถ้า multi-instance deploy
// Key: "layout:{companyId}:{entityName}:{roleId}"
// TTL: 5 นาที (PUBLISHED) — invalidate ทันทีเมื่อ publish ใหม่

// Performance targets:
// - layout fetch (cache hit):  < 5ms
// - layout fetch (cold cache): < 100ms (DB query + build)
// - render overhead vs static: < 50ms เพิ่ม
// - getValues (10 custom fields per entity): < 50ms (indexed query)
```

### 5.4 rbacOverride Resolution

```typescript
// ใน FormRenderer: คำนวณ effective field visibility ก่อน render
function resolveFieldVisibility(
  field: LayoutField,
  userRoles: string[]
): "hidden" | "readonly" | "editable" {
  if (!field.rbacOverride) return field.readonly ? "readonly" : "editable";

  // หา most-permissive override ใน roles ที่ user มี
  const overrides = userRoles
    .map(r => field.rbacOverride?.[r])
    .filter(Boolean);

  if (overrides.includes("editable")) return "editable";
  if (overrides.includes("readonly")) return "readonly";
  if (overrides.length > 0) return "hidden";  // ทุก role ที่ match = hidden

  return field.readonly ? "readonly" : "editable";  // ไม่มี override → default
}
```

---

## 6. Validation Rules (JSONLogic-based)

### 6.1 Library

> ⚠ VERIFY: `json-logic-js` (npm) — ตรวจสอบ version ล่าสุด, stars ≥ 100, ไม่มี known CVE, Node.js compatibility ก่อน adopt. หากไม่ผ่านเกณฑ์ → พิจารณา implement JSONLogic subset (~50 lines) เองตาม Law 3.

```typescript
// ⚠ VERIFY: import path อาจต่างกันตาม package version
import jsonLogic from "json-logic-js";

// ตัวอย่าง rules ที่รองรับ
const rules = {
  // Invoice total > 100,000 → ต้องมี poNumber
  "invoice-high-value-needs-po": {
    "if": [
      { ">": [{ "var": "total" }, 100000] },
      { "!=": [{ "var": "customFields.poNumber" }, null] },
      true
    ]
  },

  // Customer taxId required เสมอ (non-null + non-empty)
  "customer-taxid-required": {
    "and": [
      { "!=": [{ "var": "taxId" }, null] },
      { "!=": [{ "var": "taxId" }, ""] }
    ]
  },

  // Employee grade SENIOR ต้องมี certificationRef
  "senior-employee-needs-cert": {
    "if": [
      { "==": [{ "var": "customFields.employeeGrade" }, "SENIOR"] },
      { "!=": [{ "var": "customFields.certificationRef" }, null] },
      true
    ]
  }
};
```

### 6.2 Server-side Evaluation (source of truth)

```typescript
// ใน ValidationService.evaluate() — เรียกก่อน prisma.entity.create/update เสมอ
async evaluate(ctx: ValidationContext): Promise<ValidationResult> {
  const rules = await this.rulesRepo.findEnabled(ctx.companyId, ctx.entityName, {
    appliesOnCreate: ctx.isCreate,
    appliesOnUpdate: !ctx.isCreate,
  });

  const errors: ValidationViolation[] = [];
  const warnings: ValidationViolation[] = [];

  for (const rule of rules) {
    const pass = jsonLogic.apply(rule.condition, ctx.entityData);
    if (!pass) {
      const violation = {
        ruleName: rule.ruleName,
        messageTh: rule.errorMessageTh,
        messageEn: rule.errorMessageEn,
        severity: rule.severity,
      };
      if (rule.severity === "ERROR") errors.push(violation);
      else warnings.push(violation);
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}
```

### 6.3 Client-side Hint

Client ทำ optimistic validation เพื่อ UX ที่ดีขึ้น แต่ **ไม่ใช่ source of truth**:

```typescript
// ใน form component — hint เท่านั้น
const clientResult = validationService.evaluateRule(rule.condition, formData);
if (!clientResult) {
  setFieldError(rule.ruleName, rule.errorMessageTh);
}
// ยังต้อง submit ไปยัง API และ server จะ re-validate เสมอ
```

### 6.4 Supported JSONLogic Operators (v1)

| Category | Operators |
|---|---|
| Comparison | `==`, `!=`, `>`, `>=`, `<`, `<=` |
| Logic | `and`, `or`, `!`, `if` |
| Data access | `var` (dotted path: `"customFields.poNumber"`) |
| String | `in` (check substring หรือ enum membership) |
| Arithmetic | `+`, `-`, `*`, `/` (ใช้สำหรับ computed threshold เท่านั้น) |

> ขอบเขต: รองรับ operators ด้านบนเท่านั้นใน v1. `filter`, `map`, `reduce`, `merge` defer ไป Phase 4 เพื่อป้องกัน performance risk บน large datasets.

---

## 7. RBAC + Security

### 7.1 Studio RBAC Rules

เพิ่มใน `service/rbac/rbacService.ts` (ปัจจุบัน 19 rules):

```typescript
// Form Studio — Admin operations (สร้าง/แก้/ลบ field + layout + rules)
{ resource: "CustomFieldDefinition", action: "define",   roles: ["SYS_ADMIN", "COMPANY_ADMIN"] },
{ resource: "CustomFieldDefinition", action: "update",   roles: ["SYS_ADMIN", "COMPANY_ADMIN"] },
{ resource: "CustomFieldDefinition", action: "remove",   roles: ["SYS_ADMIN"] },             // ลบได้เฉพาะ SYS_ADMIN
{ resource: "FormLayout",            action: "save",     roles: ["SYS_ADMIN", "COMPANY_ADMIN"] },
{ resource: "FormLayout",            action: "publish",  roles: ["SYS_ADMIN", "COMPANY_ADMIN"] },
{ resource: "FormLayout",            action: "read",     roles: ["*"] },                     // ทุก authenticated user
{ resource: "FormValidationRule",    action: "write",    roles: ["SYS_ADMIN", "COMPANY_ADMIN"] },
{ resource: "CustomFieldValue",      action: "write",    roles: ["*_with_entity_write"] },   // ใครแก้ entity ได้ แก้ custom value ได้
{ resource: "CustomFieldValue",      action: "read",     roles: ["*_with_entity_read"] },    // ใครอ่าน entity ได้ อ่าน custom value ได้

// Studio admin page
{ resource: "StudioDesigner",        action: "access",   roles: ["SYS_ADMIN", "COMPANY_ADMIN"] },
```

### 7.2 Per-field RBAC (rbacOverride)

ตัวอย่าง use case:

| Field | ปกติ | HR role | Sales role |
|---|---|---|---|
| `Customer.creditLimit` | editable | hidden | readonly |
| `Employee.salary` | hidden | editable | hidden |
| `Invoice.internalNote` | editable | readonly | hidden |

rbacOverride เก็บอยู่ใน `LayoutField.rbacOverride` (ดู §2.5) — evaluate ใน FormRenderer ฝั่ง client และ validate ซ้ำฝั่ง server ก่อน save

### 7.3 PII Field Handling

เมื่อ `CustomFieldDefinition.isPiiField = true`:

1. **API response**: mask ค่า field สำหรับ role ที่ไม่มี `pii:read` permission
2. **Audit log**: บันทึก access ทุกครั้งที่ read PII field ใน `AuditLog` พร้อม `{ fieldName, entityId, actorId }`
3. **Export**: field ถูก mask ใน CSV/Excel export โดยอัตโนมัติ เว้นแต่ user มี `pii:export` permission
4. **Designer**: label "[PII]" ปรากฏใน FieldPalette + PropertyPanel เพื่อเตือน admin

> ⚡ SRF | CAUTION | PDPA: custom field ที่ collect PII ใหม่ (เช่น national ID, salary, health condition) ต้องผ่าน PDPA impact assessment ก่อน activate ใน production — ดู compliance-officer subprompt

### 7.4 Audit Trail

ทุก mutation ของ Form Studio → `auditWrite()` ตาม MASTER §2.4 pattern:

| Event | Trigger | Fields ที่บันทึก |
|---|---|---|
| `FIELD_DEFINED` | CustomFieldService.define | entityName, fieldName, dataType, isPiiField, companyId |
| `FIELD_UPDATED` | CustomFieldService.update | before/after JSON diff |
| `FIELD_REMOVED` | CustomFieldService.remove | entityName, fieldName, reason |
| `FIELD_ARCHIVED` | CustomFieldService.archive | entityName, fieldName |
| `FIELD_VALUE_SET` | CustomFieldService.setValues | entityName, entityId, fieldNames (ไม่บันทึก values หาก isPiiField) |
| `LAYOUT_SAVED` | FormLayoutService.save | entityName, layoutName, status, version |
| `LAYOUT_SUBMITTED` | FormLayoutService.submit | entityName, layoutName, workflowInstanceId |
| `LAYOUT_PUBLISHED` | FormLayoutService.publish | entityName, layoutName, version, approvedBy |
| `LAYOUT_ROLLBACK` | FormLayoutService.rollback | entityName, layoutName, targetVersion |
| `VALIDATION_BLOCKED` | ValidationService.evaluate | entityName, ruleName, entityId (ไม่บันทึก entityData ทั้งก้อน) |

---

## 8. Tests

### 8.1 Unit Tests — CustomFieldService

```typescript
describe("CustomFieldService", () => {
  // --- define ---
  it("define field: new field → stored, return CustomFieldResult", async () => {});
  it("define field: duplicate (same definition) → idempotent, return existing", async () => {});
  it("define field: duplicate (different dataType) → throw FieldConflictError", async () => {});
  it("define field: fieldName conflicts with native entity field → throw NativeFieldConflictError", async () => {});
  it("define field: unsupported entityName → throw UnsupportedEntityError", async () => {});

  // --- update ---
  it("update label only → allowed (even if values exist)", async () => {});
  it("update fieldName → throw ImmutableFieldError", async () => {});
  it("update dataType (has values) → throw ImmutableFieldError", async () => {});
  it("update dataType (no values) → allowed (corner case)", async () => {});
  it("update with stale version → throw OptimisticConcurrencyError", async () => {});

  // --- remove ---
  it("remove field (no values) → success", async () => {});
  it("remove field (has values) → throw FieldHasValuesError", async () => {});

  // --- values ---
  it("setValues → stored; getValues → return correct map", async () => {});
  it("setValues twice (same key) → upsert, not duplicate", async () => {});
  it("getValues: entityId with no custom values → return empty map (not error)", async () => {});
  it("setValues: value type mismatch (STRING field, pass number) → throw TypeMismatchError", async () => {});
  it("setValues: ENUM field, value not in enumValues → throw EnumViolationError", async () => {});

  // --- PII ---
  it("getValues: isPiiField=true, user without pii:read → value masked", async () => {});
});
```

### 8.2 Unit Tests — FormLayoutService

```typescript
describe("FormLayoutService", () => {
  it("save layout: new → status=DRAFT, version=1", async () => {});
  it("save layout: existing DRAFT → upsert, version unchanged", async () => {});
  it("save layout: existing PUBLISHED → throw CannotOverwritePublishedError", async () => {});
  it("submit: DRAFT → REVIEW + workflowInstanceId set", async () => {});
  it("submit: no workflow configured → auto-publish (DRAFT → PUBLISHED)", async () => {});
  it("publish: REVIEW → PUBLISHED + cache invalidated + snapshot saved", async () => {});
  it("get: cache hit → return layout in < 5ms (mock cache)", async () => {});
  it("get: no layout for role → return isDefault=true layout", async () => {});
  it("get: no layout at all → return null", async () => {});
  it("rollback: version 3 → create DRAFT from snapshot v2", async () => {});
  it("rollback: version beyond history (> 10) → throw VersionNotFoundError", async () => {});

  // layout validation
  it("save: layout with colspan > section.columns → throw LayoutValidationError", async () => {});
  it("save: layout with unknown fieldName → throw UnknownFieldError", async () => {});
});
```

### 8.3 Unit Tests — ValidationService

```typescript
describe("ValidationService", () => {
  // JSONLogic evaluation
  it("rule passes → ValidationResult.valid=true, errors=[]", async () => {});
  it("rule fails (ERROR severity) → valid=false, errors has entry", async () => {});
  it("rule fails (WARNING severity) → valid=true, warnings has entry", async () => {});
  it("multiple rules: 1 error + 1 warning → valid=false, both arrays populated", async () => {});

  // Create vs Update gate
  it("rule with appliesOnCreate=false: isCreate=true → skipped", async () => {});
  it("rule with appliesOnUpdate=false: isCreate=false → skipped", async () => {});

  // Specific rules (ตัวอย่าง)
  it("invoice total 150,000 + poNumber null → 'invoice-high-value-needs-po' FAIL", async () => {});
  it("invoice total 50,000 + poNumber null → 'invoice-high-value-needs-po' PASS (below threshold)", async () => {});
  it("customer taxId empty → 'customer-taxid-required' FAIL", async () => {});
  it("customer taxId '1234567890123' → 'customer-taxid-required' PASS", async () => {});

  // evaluateRule (client-side preview)
  it("evaluateRule: valid JSONLogic condition → boolean result", () => {});
  it("evaluateRule: malformed JSONLogic → throw InvalidRuleError (not crash)", () => {});
});
```

### 8.4 Performance Tests

```typescript
describe("FormStudio performance", () => {
  // Layout fetch
  it("layout get (cold cache, 5 sections, 20 fields): DB query < 100ms", async () => {});
  it("layout get (warm cache): < 5ms", async () => {});

  // Custom field values
  it("getValues: 10 custom fields, 1 entity: < 50ms", async () => {});
  it("getValues: 100 custom fields across 1000 entities (batch query): < 200ms", async () => {});

  // Render overhead
  it("FormRenderer: 20 fields (mixed custom + native): < 50ms vs static baseline", async () => {});
});
```

### 8.5 E2E Integration Test

```
Scenario: Partner เพิ่ม custom field บน Customer → สร้าง layout → publish → User เห็น field

1. POST /api/form-studio/field
   Body: { entityName: "Customer", fieldName: "industry", dataType: "ENUM",
           enumValues: ["RETAIL","WHOLESALE","MANUFACTURING","SERVICE"],
           fieldLabelTh: "ประเภทธุรกิจ" }
   → CustomFieldResult.fieldId assigned

2. POST /api/form-studio/layout/Customer/default
   Body: { layout: { sections: [{ columns: 2, fields: [...core:name, custom:industry] }] } }
   → status=DRAFT, version=1

3. POST /api/form-studio/layout/Customer/default/submit
   → workflowInstanceId assigned (หรือ auto-published ถ้าไม่มี workflow)

4. (ถ้ามี workflow) POST /api/workflow/instance/{id}/approve
   → layout status → PUBLISHED; cache invalidated

5. GET /api/form-studio/layout/Customer?role=SALES_REP
   → return LayoutDefinition พร้อม field "industry"

6. GET /sal/customer/{customerId}
   → FormRenderer render "ประเภทธุรกิจ" field พร้อม Select dropdown

7. PATCH /sal/customer/{customerId}
   Body: { customFields: { industry: "RETAIL" } }
   → CustomFieldValue saved; re-fetch → industry = "RETAIL" ✅

8. POST /sal/customer/{customerId} กับ validation rule "RETAIL needs region"
   Body: { customFields: { industry: "RETAIL", region: null } }
   → ValidationService.evaluate → error returned, 400 response ✅
```

---

## 9. Acceptance Criteria (WU-306)

> Mirror จาก `docs/reports/EXECUTION_PLAN.md` WU-306 acceptance + เพิ่มเติม

### 9.1 Functional (จาก WU-306)

☐ User-defined fields per entity (Customer, Invoice, PO, SO, Product — ≥ 5 entities ใน v1)<br>
☐ Form layout designer (drag-drop) ที่ `/admin/studio/form/{entityName}/{layoutName}`<br>
☐ Validation rules กำหนดได้ผ่าน UI โดยไม่ต้องแก้ code<br>
☐ RBAC per custom field (hide / readonly / editable per role)

### 9.2 Technical (เพิ่มเติม)

☐ Layout cold-cache fetch: < 200ms (DB query); warm-cache: < 50ms<br>
☐ Custom field value query (10 fields / entity): < 50ms<br>
☐ Validation server-side: evaluate ≥ 10 rules in < 100ms<br>
☐ Idempotent: define field, setValues, save layout ทั้งหมด re-callable ได้<br>
☐ Audit trail ครบทุก mutation ตาม §7.4<br>
☐ PII flag: masked ใน response สำหรับ role ที่ไม่มี `pii:read`<br>
☐ Layout versioning + rollback (max 10 versions) ใช้งานได้<br>
☐ Publish workflow (WU-205): submit layout → approval → auto-publish ทำงาน<br>
☐ `npm run typecheck` pass ไม่มี error ใหม่<br>
☐ Unit tests (§8.1–8.3) ผ่านทั้งหมด<br>
☐ E2E scenario (§8.5) pass

### 9.3 Demo: 10 Sample Custom Fields

ต้อง seed ใน `prisma/seed.ts` เป็น demo data:

| entityName | fieldName | dataType | fieldLabelTh | หมายเหตุ |
|---|---|---|---|---|
| Customer | industry | ENUM | ประเภทธุรกิจ | enumValues: RETAIL/WHOLESALE/MFG/SERVICE |
| Customer | creditRating | ENUM | เรตติ้งสินเชื่อ | enumValues: AAA/AA/A/BBB/BB/B |
| Invoice | poNumber | STRING | เลขที่ PO ลูกค้า | — |
| Invoice | projectCode | STRING | รหัสโปรเจกต์ | — |
| PurchaseOrder | budgetCode | STRING | รหัสงบประมาณ | — |
| PurchaseOrder | costCenter | STRING | ศูนย์ต้นทุน | — |
| Employee | employeeGrade | ENUM | ระดับพนักงาน | enumValues: JUNIOR/SENIOR/LEAD/MANAGER |
| Employee | shiftGroup | ENUM | กลุ่มกะ | enumValues: A/B/C/OFFICE |
| Product | hsCode | STRING | HS Code | isPiiField=false; format hint: "NNNN.NN.NNNN" |
| ServiceCase | escalationLevel | NUMBER | ระดับ Escalation | min: 1, max: 5 |

---

## 10. Open Questions / Architecture Decisions

### 10.1 Storage Strategy (Big Decision — ต้องการ decision ก่อน implement)

**คำถาม**: เก็บ custom field values อย่างไร?

| Option | Description | ข้อดี | ข้อเสีย | เหมาะเมื่อ |
|---|---|---|---|---|
| **A: Polymorphic table** (แนะนำ v1) | `CustomFieldValue` แยก collection | Flexible, queryable per field, no schema change, PDPA isolation ดี | JOIN-heavy เมื่อ query หลาย entity พร้อมกัน | < 100 custom fields/entity, < 100K entities |
| B: JSON column บน entity | เพิ่ม `customFields: Json` ใน entity model | Fast read (1 query), ง่าย | Query/filter ยาก, PDPA audit ซับซ้อน, ต้อง `prisma db push` ทุก entity | เมื่อ read perf สำคัญกว่า query flexibility |
| C: Schema migration per field | สร้าง column ใหม่ทุกครั้ง | Fastest read + query | Schema bloat, ต้อง migrate ทุกครั้ง, ไม่ scalable | Large-scale analytic queries (Phase 4+) |

**Recommendation**: **Option A** สำหรับ v1 — เหตุผล:
- MongoDB ไม่มี JOIN overhead เหมือน relational DB (document model ต่างกัน)
- `@@index([companyId, entityName, entityId])` ครอบคลุม primary read pattern
- PDPA: แยก collection ทำให้ redact/delete PII fields ได้ง่าย (ไม่ต้อง partial-update document ใหญ่)
- ถ้า query performance เป็นปัญหาที่ scale ≥ 10M records → migrate ไป Option B (JSON column) ใน Phase 4

**ถ้าเลือก Option B**: ต้องเพิ่ม `customFields Json?` ใน entities ที่รองรับทั้งหมดก่อน → รอ user confirm → `prisma db push` (🔴 CAUTION: production migration)

**Owner**: technical lead + product owner

### 10.2 Layout Publish Workflow (ต้องการ decision)

**คำถาม**: ทุก company ต้องมี approval workflow สำหรับ publish layout ไหม หรือ optional?

**Recommendation**: **Optional** — ถ้า company ไม่มี `FORM_LAYOUT_PUBLISH` workflow configured → auto-publish ทันที (เหมาะกับ SME ที่ admin คนเดียว). Enterprise ที่ต้องการ change control → configure workflow ผ่าน WU-205.

**Owner**: product owner

### 10.3 Drag-Drop Library (ต้องการ decision ก่อน implement)

**คำถาม**: ใช้ `react-grid-layout` หรือ `@dnd-kit/sortable` หรือ native HTML5 DnD?

> ⚠ VERIFY: ตรวจสอบ compatibility กับ React 19 + Next.js 15 App Router, stars/maturity, CVE status ก่อน adopt. ณ วันที่เขียน spec นี้ไม่มีข้อมูล version จาก registry — ต้อง verify โดย implementer.

**Recommendation**: `@dnd-kit/sortable` — เหตุผล: tree-shakeable, accessibility ดีกว่า, maintained actively. Fallback: native HTML5 DnD API ถ้า library มีปัญหา (Law 3 — minimum abstraction).

**Owner**: erp-ui-builder + technical lead

### 10.4 Cross-tenant Template Marketplace (defer)

**คำถาม**: partner สามารถแชร์ field/layout template ข้ามลูกค้าได้ไหม?

**Decision**: Defer ไป Phase 4. v1 ทำ export/import JSON ของ layout definition แทน (manual, ไม่มี marketplace UI).

### 10.5 Form Versioning vs Snapshot

**คำถาม**: เก็บประวัติ layout ทุก publish เป็น separate document หรือ inline JSON array?

**Recommendation**: **Inline snapshot** (เก็บใน `FormLayout.snapshotHistory` JSON array, max 10 versions) — เหตุผล: layout ขนาดเล็ก (< 50KB JSON), ง่ายกว่า, ไม่ต้องสร้าง collection เพิ่ม. ถ้า layout ใหญ่เกิน 50KB → move ไป separate collection (flag ใน WORKLOG).

### 10.6 Custom Field Naming Convention (ต้องการ enforcement)

**คำถาม**: ถ้า partner ตั้งชื่อ fieldName ชนกับ native entity field → ปัญหาใน LayoutRenderer

**Decision**: enforce prefix `custom_` หรือ namespace check ตอน `define()`:
- ตรวจสอบว่า fieldName ไม่ชนกับ NATIVE_FIELDS registry ของแต่ละ entityName
- pattern: `/^[a-z][a-zA-Z0-9]{1,49}$/` (camelCase, ≥ 2 chars, ≤ 50 chars)
- ถ้าชน → throw `NativeFieldConflictError` พร้อมแนะนำชื่อใหม่

---

## 11. Integration กับโมดูลที่มีอยู่

### 11.1 WU-205 Workflow Engine

- `FormLayoutService.submit()` trigger `WorkflowEngine.start("FORM_LAYOUT_PUBLISH", layoutId)` ผ่าน outbox event
- หลัง workflow approved → engine call `FormLayoutService.publish()`
- Custom validation rule สามารถ trigger workflow ได้:
  - ตัวอย่าง: "ถ้า `customFields.invoiceType = "SPECIAL"` → route ไปยัง special approver" — กำหนดผ่าน WorkflowDefinition condition

### 11.2 Modules ที่ Support Custom Fields

| Module | Entity | WU |
|---|---|---|
| AR/AP (Accounts Receivable/Payable) | Invoice, Payment | WU-206/207 |
| GL (General Ledger) | JournalEntry | WU-203 |
| Procurement | PurchaseOrder, Supplier | WU-208 |
| Sales | SalesOrder, Customer | WU-209 |
| HR | Employee | WU-210 |
| Fixed Asset | Asset | WU-211 |
| WMS/Inventory | Product, GoodsReceipt | WU-202 |

การ integrate: entity route handler ใส่ `ValidationService.evaluate()` ก่อน create/update + `FormRenderer` บน detail page

### 11.3 WU-204 Multi-Company

- Custom fields และ layouts scoped ตาม `companyId` เสมอ — ไม่มี cross-tenant leak
- ถ้า parent company ต้องการ propagate template ไป subsidiaries → export JSON + import manual (v1); auto-propagate Phase 4
- `UserCompanyAccess` ตาม MULTI_COMPANY_DESIGN §2 — user switch company → layout cache reload

### 11.4 Admin UI Integration

- `/admin/studio` เข้าได้เฉพาะ `StudioDesigner:access` (SYS_ADMIN, COMPANY_ADMIN)
- Link จาก Settings page ของแต่ละ company
- ใช้ `<CompanySelector />` component เดียวกับ main app shell (MULTI_COMPANY_DESIGN §2)

---

## 12. File Structure (service layer)

```
service/form-studio/                   ← legacy path (ตาม WU-101 ADR dual-track)
├── customFieldService.ts              ← CustomFieldService impl
├── formLayoutService.ts               ← FormLayoutService impl
├── validationService.ts               ← ValidationService impl (JSONLogic)
├── layoutCache.ts                     ← in-memory LRU cache (TTL 5 min)
├── entityRegistry.ts                  ← SUPPORTED_ENTITIES + NATIVE_FIELDS map
├── auditAdapter.ts                    ← bridge → service/audit/auditService.ts
├── errors.ts                          ← FieldConflictError, LayoutValidationError, ...
└── __tests__/
    ├── customFieldService.test.ts
    ├── formLayoutService.test.ts
    ├── validationService.test.ts
    └── performance.test.ts

src/domain/ports/form-studio.ts        ← interface เท่านั้น (ใช้ได้ทั้งสอง path)

src/app/api/form-studio/
├── field/route.ts                     ← POST /api/form-studio/field
│                                         PATCH /api/form-studio/field/{fieldName}
│                                         DELETE /api/form-studio/field/{fieldName}
├── layout/
│   └── [entityName]/
│       └── [layoutName]/
│           ├── route.ts               ← POST (save) / GET (fetch)
│           └── submit/route.ts        ← POST (submit for review)
└── rule/route.ts                      ← CRUD สำหรับ FormValidationRule

src/app/(protected)/admin/studio/
├── page.tsx                           ← entity list
└── form/
    └── [entityName]/
        └── [layoutName]/
            ├── page.tsx               ← designer shell
            └── _components/           ← designer components (§4.1)

src/components/form-studio/
└── FormRenderer.tsx                   ← shared renderer component
    └── CustomFieldInput.tsx           ← per-type input component
```

---

## 13. Prisma Schema Additions

> ⚠ เพิ่ม models ใหม่ใน `prisma/schema.prisma` — ต้องรอ user confirm ก่อนรัน `prisma db push` (production). ตรวจสอบ WU-201 money repr decision ก่อน (ไม่มีผลกับ Studio schema แต่ควร push พร้อมกันเพื่อลด migration rounds)

เพิ่ม 4 models: `CustomFieldDefinition`, `CustomFieldValue`, `FormLayout`, `FormValidationRule` ตาม §2.2–2.6

indexes ที่สำคัญ:
- `CustomFieldValue`: `@@index([companyId, entityName, entityId])` — primary read pattern
- `FormLayout`: `@@index([companyId, entityName, status])` — active layout lookup
- `CustomFieldDefinition`: `@@index([companyId, entityName, isActive])` — field list

---

## 14. Install Checklist

ก่อน claim WU-306 และเริ่ม implement:

☐ ตัดสิน storage strategy (§10.1 Option A/B/C) — บันทึกใน WORKLOG<br>
☐ ตัดสิน dual-track path: `service/form-studio/` vs `src/domain/services/form-studio/` (WU-101 ADR)<br>
☐ ตัดสิน drag-drop library: verify React 19 compatibility + CVE status (§10.3)<br>
☐ ตัดสิน json-logic-js vs custom subset: verify npm stars + CVE (§6.1)<br>
☐ ตัดสิน publish workflow: mandatory vs optional per company (§10.2)<br>
☐ รอ WU-205 Workflow Engine done (depends_on — ถ้า publish workflow required)<br>
☐ เพิ่ม 4 Prisma models → รอ user confirm → `prisma db push`<br>
☐ เพิ่ม RBAC rules ใน `service/rbac/rbacService.ts` (§7.1)<br>
☐ Seed 10 demo custom fields (§9.3) ใน `prisma/seed.ts`<br>
☐ รัน unit tests (§8.1–8.3) + performance tests (§8.4) pass<br>
☐ E2E scenario (§8.5) pass<br>
☐ `npm run typecheck` pass + บันทึกผลใน `docs/reports/WORKLOG.md`<br>

---

## References

- **Cross-references**: [MULTI_COMPANY_DESIGN](./MULTI_COMPANY_DESIGN.th.md) · [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md) · [AGENT_ROUTING_SPEC](./AGENT_ROUTING_SPEC.th.md) · [FIXED_ASSET_SPEC](./FIXED_ASSET_SPEC.th.md)
- **WU**: WU-306 (implementation) · WU-205 (Workflow Engine — publish approval) · WU-203/206/207/208/209/210/211 (entities ที่รองรับ)
- **ADR**: `docs/reports/decisions/ARCHITECTURE_DECISION_2026-05.md` (dual-track service layer)
- **Source research**: `docs/reports/research/2026-05-15-erp-market-deep-dive.th.md` §3.5 (Odoo Studio) + §3.6 (Acumatica xRP)
- **RBAC**: `service/rbac/rbacService.ts` (ปัจจุบัน 19 rules — Form Studio เพิ่ม 9 rules)
- **Libraries (VERIFY before adopt)**: `@dnd-kit/sortable` (drag-drop) · `json-logic-js` (JSONLogic eval) — ตรวจ CVE + React 19 compat ก่อน lock in
- **JSON Logic spec**: <https://jsonlogic.com/>

---

> **Version**: v1.0.0 · **Date**: 2026-05-16 · **Status**: draft (review pending)
> **Source**: research §3.5 (Odoo Studio) + §3.6 (Acumatica xRP) + WU-306 acceptance criteria
> **Author**: erp-module-architect · **Do NOT implement until WU-306 claimed via `scripts/claim.ts acquire`**
