# ERP Inter-Module Reliability & Messaging (v1)
เพิ่มเป็นข้อกำหนดใหม่ใน *MASTER_PROMPT ของระบบ ERP* เพื่อให้ทุกโมดูลสามารถ **รับส่งข้อมูลอย่างทนทาน (resilient communication)** โดยไม่พังทั้งระบบแม้บางส่วนล่มได้

---

## 🔧 แนวทางที่ต้องปฏิบัติ

### 1. Circuit Breaker  
- ทุก service call ข้ามโมดูลต้องมี Circuit Breaker ครอบไว้  
- ระบุ threshold (≥3 failures) และ timeout (10–30 s)  
- เปิด Half-open หลัง timeout เพื่อทดสอบการเชื่อมต่อใหม่  
- Log สถานะ OPEN/CLOSED ไว้ใน metrics service  

### 2. Idempotency  
- ทุกคำสั่ง (command / action) ต้องรองรับการทำซ้ำได้โดยไม่เปลี่ยนผลลัพธ์  
- ใช้ `Idempotency-Key` (UUID) ส่งใน header หรือ payload ทุกครั้ง  
- บันทึกผลลัพธ์ของคำสั่งลงในตาราง `processed_request` เพื่อกันการทำซ้ำ  
  - สคีมาอ้างอิง: `docs/schemas/idempotency_log.schema.json`  
  - DDL (PostgreSQL): `docs/ddl/idempotency_log.postgres.sql`, `docs/ddl/processed_request.postgres.sql`

### 3. Message Deduplication  
- สำหรับระบบ message bus หรือ event stream (Kafka/RabbitMQ)  
  - ใช้ `message_id` เป็น primary key  
  - เก็บไว้ใน `processed_message` table ก่อน execute งานจริง  
  - ถ้ามีอยู่แล้วให้ skip งานซ้ำ  
- ใช้กลยุทธ์ at-least-once delivery + dedup แทน exactly-once ถ้าไม่มี EOS  
  - DDL: `docs/ddl/processed_message.postgres.sql`

### 4. Transactional Outbox  
- ห้าม dual-write โดยตรง (เขียน DB และส่ง event พร้อมกัน)  
- ให้สร้าง record ใน `OutboxEvent` ภายในการ transaction ของ business operation  
- มี Outbox Relay worker ดึง event ที่ยัง unprocessed ออกไป publish ทีหลัง  
- Relay ต้องทำงานแบบ retry + status update  
  - JSON Schema (envelope): `docs/schemas/outbox_event.schema.json`  
  - DDL (PostgreSQL): `docs/ddl/outbox_event.postgres.sql`  
  - Prisma (Mongo): `docs/ddl/outbox.prisma.mongo.md`

### 5. Saga (Distributed Transaction Compensation)  
- ทุก workflow ที่ข้ามโมดูลหลายตัว (เช่น Order → Inventory → Invoice)  
  - แตกเป็น local transactions หลาย step  
  - ถ้า step ใดล้มเหลว ให้ run compensation ย้อนหลัง  
  - เลือกใช้ Choreography หรือ Orchestration ให้เหมาะกับ scope  

---

## 📦 โครงสร้างไฟล์อ้างอิง

```
lib/messaging/
  circuitBreaker.ts
  idempotency.ts
  dedup.ts
  outbox.ts
  saga.ts
server/relay/outboxRelay.ts
app/actions/sendOrder.ts
docs/ddl/
  outbox_event.postgres.sql
  processed_request.postgres.sql
  processed_message.postgres.sql
docs/schemas/
  outbox_event.schema.json
  idempotency_log.schema.json
```

---

## ⚙️ ข้อกำหนดเชิงสถาปัตยกรรม  

| ประเด็น | ข้อกำหนด |
|-----------|-----------|
| **Isolation** | ทุกโมดูลต้องส่งผ่าน API หรือ message bus ไม่เข้าถึง DB ข้ามโมดูล |
| **Retry & Backoff** | ใช้สูตร Full Jitter ในการ retry เพื่อลดการชนกัน |
| **Observability** | log การเรียก และ status ของ Circuit / Outbox / Saga ลงใน monitoring service |
| **Testing** | ต้องมี unit test ตรวจสอบ idempotency และ outbox ทำงานไม่ซ้ำ |
| **Schema** | ตาราง มาตรฐาน: `OutboxEvent`, `ProcessedRequest`, `ProcessedMessage` |
| **Deployment** | Relay ควร run ใน background worker (container แยกจาก API server) |

---

## 🧭 การใช้งานใน Master Prompt  

> “ทุก Server Action หรือ Service Function ของ ERP ต้องรองรับการทำงาน Resilient Messaging ตาม ข้อกำหนดใน ERP Inter-Module Reliability Spec (v1) นี้ โดยระบบจะไม่อนุมัติ merge code ใหม่ที่ไม่ผ่าน test ของ Idempotency, Outbox, หรือ Saga flow”

---

## 📘 อ้างอิง  
- Fowler, Martin – *Transactional Outbox* Pattern  
- Microsoft Docs – Circuit Breaker & Saga Patterns  
- AWS Builders Library – Idempotency & At-least-once Messaging  
- Confluent Blog – Exactly-Once Semantics in Kafka  
