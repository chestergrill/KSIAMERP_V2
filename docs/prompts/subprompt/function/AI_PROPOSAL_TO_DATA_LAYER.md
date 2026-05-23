# 🧩 SUBPROMPT: AI_PROPOSAL_TO_DATA_LAYER
**PROMPT_VERSION:** 1.0  
**STATUS:** Active  
**CATEGORY:** AI Integration → Data Governance  
**SCOPE:** P2–P3 (AI Proposal → ERP Core Modules)

---

## 🎯 วัตถุประสงค์
กำหนดแนวทางให้ AI Service สามารถส่งข้อเสนอเชิงปฏิบัติการ (Action Proposal) เข้าสู่ Data Layer ของ ERP ได้อย่างปลอดภัย ตรวจสอบย้อนกลับได้ (Auditable) และสามารถเชื่อมโยงกับระบบจริง (Inventory, Pricing, Accounting) โดยไม่ต้องแก้ไขโค้ดหลักของโมดูล

---

## 🔹 หลักการออกแบบ
1. **Hexagonal Architecture**
   - แยก `Domain`, `Ports`, `Adapters`, `Repository` อย่างชัดเจน  
   - Data Layer ติดต่อกับฐานข้อมูลผ่าน `Repository Adapter` ที่ implement จาก Port Interface  
2. **AI as External Source**
   - AI Module ไม่เขียนข้อมูลตรงลงฐานข้อมูล  
   - ใช้ Service Gateway → Repository Port เพื่อสร้าง Proposal  
3. **Audit & Traceability**
   - ทุกข้อเสนอจะถูกเก็บใน `ai_action_proposal`  
   - การอนุมัติ/ปฏิเสธ/ดำเนินการจะสร้าง Log เพิ่ม (`ai_action_review`, `ai_action_execution_log`)  
4. **Separation of Duties**
   - AI ≠ ผู้อนุมัติ ≠ ผู้ดำเนินการ  
   - ทุกการเปลี่ยนสถานะต้องระบุ user_id และ timestamp  
5. **Transport Agnostic**
   - รองรับ REST และ Server Action Toggle ได้ (ตาม config ใน master prompt เดิม)

---

## 🔹 Data Schema (Prisma)
```prisma
model AiActionProposal {
  id               String   @id @default(cuid())
  type             String
  subjectRef       Json
  proposalPayload  Json
  confidence       Float
  riskScore        Int
  status           String
  createdAt        DateTime @default(now())
  reviews          AiActionReview[]
}

model AiActionReview {
  id          String   @id @default(cuid())
  proposalId  String
  reviewerId  String
  decision    String
  decidedAt   DateTime @default(now())
  proposal    AiActionProposal @relation(fields: [proposalId], references: [id])
}
```

---

## 🔹 Repository Port Interface
```ts
export interface AiActionRepositoryPort {
  saveProposal(data: AiActionProposal): Promise<void>;
  listPending(): Promise<AiActionProposal[]>;
  updateStatus(id: string, status: string): Promise<void>;
}
```

---

## 🔹 Adapter Implementation (Prisma)
```ts
import { prisma } from "@/database/prisma/client";

export const AiActionRepositoryPrisma: AiActionRepositoryPort = {
  async saveProposal(data) {
    await prisma.aiActionProposal.create({ data });
  },
  async listPending() {
    return prisma.aiActionProposal.findMany({ where: { status: "PENDING" } });
  },
  async updateStatus(id, status) {
    await prisma.aiActionProposal.update({ where: { id }, data: { status } });
  },
};
```

---

## 🔹 Workflow
```
AI Model → AI Service → saveProposal()
         ↓
   Repository Port
         ↓
  Repository Adapter (Prisma)
         ↓
   Database (ai_action_proposal)
         ↓
  Reviewer UI → Approve/Reject
         ↓
 Execution Service → Inventory / Pricing / Accounting
         ↓
   Execution Log + Audit Trail
```

---

## 🔹 Policy Integration
- ใช้ Policy Engine กำหนด routing & SLA เช่น  
  - confidence ≥ 0.9 และ impact ต่ำ → auto-approve  
  - risk_score ≥ 60 → escalate ไป Senior Buyer Queue  
- รองรับ Batch Execution และ SLA Notification  

---

## 🔹 Testing Requirement
ต้องมี integration test ครอบคลุม Repository และ Workflow เช่น  
- Save/Read Proposal  
- Approve → Update Status → Create Execution Log  
- Post-audit ROI / Error Rate

---

## 📊 Metric & Monitoring
- KPI: % Proposal Approved, Average Review Time, Model Drift Accuracy  
- Log: ทุก state change ต้องบันทึกเป็น immutable event  

---

## ✅ Deliverable
- Repository + Adapter + Schema + Policy Engine Hook  
- Test Script ครอบคลุม CRUD และ Workflow  
- Audit Dashboard เชื่อมจาก ERP Metrics  

---

## 📎 Reference Modules
- `service/ai-proposal/`  
- `lib/ports/aiActionRepositoryPort.ts`  
- `lib/adapters/repository/aiActionRepositoryPrisma.ts`  
- `server/actions/aiProposalGateway.ts`
