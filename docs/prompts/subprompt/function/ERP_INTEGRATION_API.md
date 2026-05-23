# MASTER_PROMPT Extension — ERP Integration & API Design Specification
**Version:** v1.0 | **Date:** 2025-10-10

---

## 🧩 Module: ERP Inter-Module & External API Integration

### **Purpose**
กำหนดมาตรฐานการออกแบบและสื่อสารข้อมูลระหว่างโมดูล ERP ภายใน (Contact, Sales, Inventory, Accounting, etc.) และการเปิด API ภายนอก เพื่อให้ระบบสามารถขยายได้ ปลอดภัย และทนต่อความล้มเหลวตั้งแต่วันแรก

---

### **1. Integration Architecture**
- ใช้สถาปัตยกรรม **Hexagonal (Ports & Adapters)**  
- มี **Integration Layer** สำหรับรับ/ส่งข้อมูลระหว่างโมดูลผ่าน REST, GraphQL, Server Action  
- แยก adapter ชัดเจน:  
  - `rest-api`  
  - `graphql-gateway`  
  - `event-outbox`  
  - `webhook-sender`  
  - `authz`  

---

### **2. Communication Standards**
| Protocol | Use Case | Notes |
|-----------|-----------|-------|
| REST (OpenAPI 3.1) | มาตรฐานหลักสำหรับ ERP module | ใช้ JSON, รองรับ version (`/api/v1/...`) |
| GraphQL | สำหรับ client หลายแหล่ง เช่น web, LINE Bot, AI | ใช้ persisted queries, schema versioning |
| Server Actions | สำหรับ internal action call ที่ต้องการประสิทธิภาพสูง | รองรับ async, retry, logging |

---

### **3. API Contract**
- ใช้แนวทาง **Contract-First**  
- สร้างไฟล์ spec ด้วย **OpenAPI 3.1**  
- กำหนด schema, error model, idempotency header (`Idempotency-Key`), rate-limit headers (`X-RateLimit-*`)  
- ทุก endpoint ต้องมีตัวอย่าง request/response

---

### **4. Security & Access Control**
- รองรับ 2 รูปแบบ:
  1. **OAuth 2.1** สำหรับ third-party หรือ user-delegated access  
  2. **API Key (scoped)** สำหรับ machine-to-machine ภายในระบบ  
- ทุก API ต้องผ่าน **Rate Limit** และ **IP Whitelist (ถ้ามี)**  
- ใช้ HTTPS + JWT + Signature verification สำหรับ webhook event  
- กำหนด `scope` และ `role` ใน token เช่น `erp.contact.read`, `erp.sales.write`

---

### **5. Reliability & Idempotency**
- ทุกคำสั่งที่มีผลธุรกรรม (เช่น POST /orders) ต้องรองรับ **Idempotency-Key**  
- เก็บผลลัพธ์ตาม key ภายใน 24 ชม.  
- ใช้ **retry แบบ exponential backoff + full jitter** สำหรับการ retry ภายในระบบ  
- ใช้ **Outbox Pattern + DLQ (Dead Letter Queue)** สำหรับ event ที่ส่งล้มเหลว  

---

### **6. Event & Webhook**
- Event ภายในระบบใช้ชื่อมาตรฐาน:  
  - `Contact.Created`, `Order.Paid`, `Stock.Adjusted`  
- Webhook ต้องมี:  
  - HTTPS endpoint  
  - Signature HMAC/mTLS  
  - Retry ด้วย backoff+jitter  
  - Log และ Redelivery dashboard  

---

### **7. Rate Limit Policy**
- แยกตามระดับ:  
  - User / API Key / Route  
- ค่าเริ่มต้น (configurable):  
  - 60 requests/minute / key  
  - 429 response พร้อม header บอก quota เหลือ  
- ใช้ middleware เฉพาะ เช่น Redis + Token Bucket  

---

### **8. Error & Retry Standard**
| Code | Meaning | Retry | Note |
|------|----------|-------|------|
| 200–299 | Success | No | — |
| 400–404 | Client error | No | แก้ที่ request |
| 409 | Conflict / Duplicate | No | Idempotent handled |
| 429 | Rate limited | Yes | retry-after header |
| 500–599 | Server error | Yes | exponential backoff+jitter |

---

### **9. Developer Experience (DX)**
- มี **Developer Portal** แสดง API Docs (จาก OAS)  
- มี **SDK Generator** สำหรับ internal use (TypeScript/Go)  
- มี Postman collection auto-sync จาก spec  

---

### **10. Implementation Starter (REST-first Example)**
```
apps/
  api/                 # REST server
  graphql-gateway/     # optional GraphQL layer
packages/
  auth/                # OAuth2.1 / API Key logic
  middleware/          # rate-limit + idempotency + logging
services/
  webhook-delivery/    # backoff+jitter retry system
```

---

### **11. Checklist สำหรับ Dev Container**
- [ ] Docker Compose (Next.js + Redis + Mongo + Rate-limit Proxy)  
- [ ] `.devcontainer/devcontainer.json` สำหรับ VSCode Remote  
- [ ] Env Template: `.env.example` (OAUTH, RATE_LIMIT, API_KEY_SCOPE)  
- [ ] Prisma seed & migration สำหรับ Idempotency store  

---

### **12. Reference**
- OpenAPI 3.1 Spec  
- OAuth 2.1 (IETF draft 11)  
- Stripe Idempotency-Key Spec  
- Cloudflare Rate-Limit pattern  
- GitHub Webhook Security Guidelines  

---
