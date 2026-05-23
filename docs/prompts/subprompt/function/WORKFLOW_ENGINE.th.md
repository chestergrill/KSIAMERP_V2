# WORKFLOW_ENGINE (TH) — Prompt เสริม

**v1.0.0** (2026-05-15) · **🟡 SPEC** (P2 — โครงสร้างกลางสำหรับ approval/automation ทุกโมดูล) · **Parent**: [MASTER §2 + §9](../../MASTER_PROMPT.th.md) · **Related**: [OSMA_PREFLIGHT_GATE](./OSMA_PREFLIGHT_GATE.th.md) · [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md)

## 1. วัตถุประสงค์
Workflow engine กลางรองรับ: approval routing (PO/SO/expense/leave/journal) · conditional branching · multi-level (sequential/parallel/quorum) · time-bound + auto-escalate · audit trail · configurable per company
**Why**: Odoo Studio / SAP Workflow / NetSuite SuiteFlow / Acumatica มีหมด — KX ไม่มีจะทำ Finance/Procurement ใช้ไม่ได้

## 2. Schema (Definition)
```ts
model WorkflowDefinition {
  id String @id @default(auto()) @map("_id") @db.ObjectId
  companyId String? @db.ObjectId  // null = system-wide template
  code String  // "PO_APPROVAL", "EXPENSE_REIMBURSEMENT"
  name String · description String? · version Int @default(1) · isActive Boolean @default(true)
  triggerEvent String  // "PO.created", "Expense.submitted"
  steps WorkflowStep[]
  variables Json?  // schema สำหรับ context data
  timeoutHours Int?  // overall timeout
  onTimeout TimeoutAction @default(ESCALATE)
  createdAt DateTime @default(now()) · createdBy String @db.ObjectId
  @@unique([companyId, code, version]) · @@index([triggerEvent])
}
model WorkflowStep {
  id String @id @default(auto()) @map("_id") @db.ObjectId
  workflowId String @db.ObjectId · order Int
  type StepType  // APPROVE | NOTIFY | CONDITION | ACTION | PARALLEL_GROUP
  name String
  assignment Json  // { roleId?, userId?, dynamic?: "manager_of(submitter)" }
  condition Json?  // { field, op, value } — skip ถ้าไม่ match
  parallelGroup String? · quorumType QuorumType?  // ALL|ANY|MAJORITY|PERCENT
  quorumValue Int? · timeoutHours Int?
  escalateTo Json?  // { roleId?, userId? }
  actions Json?  // post-approve hooks: ["GL.post", "Notification.send"]
  @@index([workflowId, order])
}
enum StepType { APPROVE NOTIFY CONDITION ACTION PARALLEL_GROUP }
enum QuorumType { ALL ANY MAJORITY PERCENT }
enum TimeoutAction { ESCALATE AUTO_APPROVE AUTO_REJECT CANCEL }
```

## 3. ตัวอย่าง PO Approval (3 levels by amount)
```yaml
code: PO_APPROVAL
triggerEvent: PO.submitted
variables: { amount: number, currency: string, category: string }
steps:
  - { order: 1, type: APPROVE, name: "Buyer manager review", assignment: { dynamic: "manager_of(submitter)" }, timeoutHours: 24, escalateTo: { roleId: PROC_MANAGER_ROLE_ID } }
  - { order: 2, type: CONDITION, condition: { field: amount, op: "<", value: 50000 } }  # skip ถัดไปถ้า amount < 50k
  - { order: 3, type: APPROVE, name: "Procurement manager", assignment: { roleId: PROC_MANAGER_ROLE_ID }, timeoutHours: 48, escalateTo: { roleId: CFO_ROLE_ID } }
  - { order: 4, type: CONDITION, condition: { field: amount, op: ">=", value: 500000 } }
  - { order: 5, type: APPROVE, name: "CFO sign-off", assignment: { roleId: CFO_ROLE_ID }, timeoutHours: 72 }
  - { order: 6, type: ACTION, actions: ["Email.sendPO", "GL.postCommitment", "Notification.notifyBuyer"] }
```

## 4. Runtime (Instance + Event)
```ts
model WorkflowInstance {
  id String @id @default(auto()) @map("_id") @db.ObjectId
  workflowId String @db.ObjectId · workflowCode String  // denormalized
  companyId String @db.ObjectId · initiatedBy String @db.ObjectId
  resourceType String  // "PO" | "Expense" | "JournalEntry"
  resourceId String · variables Json
  currentStep Int @default(1)
  status InstanceStatus  // RUNNING | APPROVED | REJECTED | CANCELLED | TIMEOUT
  history WorkflowEvent[]
  startedAt DateTime @default(now()) · completedAt DateTime?
  idempotencyKey String @unique  // กัน duplicate start
  @@index([resourceType, resourceId]) · @@index([status, currentStep])
}
model WorkflowEvent {
  id String @id @default(auto()) @map("_id") @db.ObjectId
  instanceId String @db.ObjectId · stepOrder Int
  action EventAction  // STARTED | APPROVED | REJECTED | DELEGATED | ESCALATED | COMMENTED | TIMEOUT
  actor String? @db.ObjectId · comment String? · attachments Json?
  occurredAt DateTime @default(now()) · metadata Json?
  @@index([instanceId, occurredAt])
}
enum InstanceStatus { RUNNING APPROVED REJECTED CANCELLED TIMEOUT }
enum EventAction { STARTED APPROVED REJECTED DELEGATED ESCALATED COMMENTED TIMEOUT }
```

## 5. Engine Core (transition)
1. Event trigger → engine ค้นหา active WorkflowDefinition · 2. สร้าง Instance + emit STARTED
3. ประมวล step ที่ currentStep: **CONDITION** (match→skip ทันที) · **APPROVE** (assign task รอ event) · **PARALLEL_GROUP** (split → quorum) · **ACTION** (call service/outbox → next step) · **NOTIFY** (no block)
4. APPROVED → currentStep++ ประมวลต่อ · 5. REJECTED → status=REJECTED + rollback (ถ้ามี) + end · 6. Timeout watcher (cron 5 min) → ทำ onTimeout action

**Assignment resolution**:
```ts
function resolveAssignment(a: { roleId?, userId?, dynamic? }, ctx): Promise<string[]> {
  if (a.userId) return [a.userId];
  if (a.dynamic) /* "manager_of(submitter)" → org chart; "category_owner(category)" → mapping */;
  if (a.roleId) /* คืน user ทั้งหมดที่มี role ใน companyId */;
}
```

## 6. Idempotency & Concurrency
- Instance: `idempotencyKey = "${resourceType}-${resourceId}-${workflowCode}"` กัน double-start
- APPROVE/REJECT: idempotency key ของ step+actor กัน double-click
- Parallel quorum: optimistic concurrency (version) บน Instance — race ระหว่าง approver ทำได้
- Action hooks (GL post, email) ผ่าน **outbox pattern** (MASTER §9.3) — กัน partial execution

## 7. Notifications & Inbox
```ts
model UserTask {
  id String @id @default(auto()) @map("_id") @db.ObjectId
  instanceId String @db.ObjectId · stepOrder Int
  assignedTo String @db.ObjectId · taskType String  // "APPROVE_PO", "REVIEW_EXPENSE"
  resourceLink String  // /prc/po/<id>
  dueAt DateTime? · status TaskStatus · completedAt DateTime?
  @@index([assignedTo, status, dueAt])
}
enum TaskStatus { PENDING COMPLETED DELEGATED EXPIRED }
```
- `/api/workflow/inbox?userId=...` → pending tasks
- Email/LINE/Slack push ผ่าน outbox `Notification.send`
- Bulk approve (multi-task at once สำหรับ manager)

## 8. RBAC
| Resource | Action | Roles |
|---|---|---|
| `WorkflowDefinition` | CRUD | SYS_ADMIN, COMPANY_ADMIN |
| `WorkflowInstance` | R | ทุก role ใน path approval + initiator |
| `WorkflowInstance` | Cancel | initiator (own only), SYS_ADMIN |
| `UserTask.complete` | Required | assignedTo เท่านั้น |
| `UserTask.delegate` | Allowed | assignedTo + role policy |

## 9. Acceptance
☐ Define PO approval 3 levels (store + version) · ☐ Submit PO → instance + assign step 1 < 1s · ☐ Approve step 1 → CONDITION evaluate → skip ถ้า amount < 50k · ☐ Parallel group 3 approvers MAJORITY → 2/3 pass · ☐ Timeout 24h → auto-escalate + audit · ☐ Reject step 2 → status=REJECTED, ไม่ทำ step 3+ · ☐ Action hooks `GL.postCommitment` ผ่าน outbox (กัน double-post) · ☐ Bulk approve 10 tasks atomic per task · ☐ Audit trail: ทุก event มี actor+timestamp+comment · ☐ Perf: inbox 100 tasks < 300ms, approve < 200ms

## 10. Anti-Goals
❌ Hard-code workflow ใน code — ทุก workflow เป็น data ใน WorkflowDefinition · ❌ Sync action ใน approve transaction (เช่น email) — outbox เท่านั้น · ❌ Self-approve (initiator = approver) โดยไม่มี explicit policy · ❌ Skip audit event (timeout escalate ก็ต้อง audit) · ❌ Delete Instance — soft-cancel เท่านั้น · ❌ Workflow circular dependency — ตรวจตอน save

## 11. Integration
| Module | Trigger | Hook |
|---|---|---|
| prc | `PO.submitted`, `RFQ.completed` | `Email.sendPO`, `GL.postCommitment` |
| sal | `Quote.requireApproval`, `SO.creditOverride` | `Email.confirmSO`, `Credit.update` |
| inv | `Adjustment.exceedTolerance`, `Writeoff.requested` | `GL.postWriteoff` |
| Finance | `JournalEntry.requireApproval`, `Payment.batch` | `GL.post`, `Payment.execute` |
| HR | `Leave.request`, `Expense.submit` | `Payroll.adjustBalance` |

แต่ละโมดูล emit trigger ผ่าน outbox → engine picks up → ประมวล

## References
[OSMA_PREFLIGHT_GATE](./OSMA_PREFLIGHT_GATE.th.md) (guardrail AI-trigger) · [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md) (GL hook) · [MULTI_COMPANY_DESIGN](./MULTI_COMPANY_DESIGN.th.md) (per-company scope) · BPMN 2.0 subset (visual designer future) · Odoo `automated_action` · SAP Workflow
