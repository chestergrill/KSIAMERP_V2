# 🧠 [PROMPT MODULE] ERP_EVENT_ARCHITECTURE_DEPENDENCY_LESS

## วัตถุประสงค์
ออกแบบระบบ Event-Driven ของ ERP ให้สามารถสื่อสารระหว่างโมดูลได้อย่างทนทานต่อความล่ม  
โดยใช้แนวทาง Dependency-less (Hexagonal / Ports-and-Adapters)  
รองรับทั้ง Kafka และ RabbitMQ ผ่านการสลับ Adapter ได้โดยไม่แตะ Domain Layer

---

## ข้อกำหนดหลัก

### 1. โครงสร้างชั้นสถาปัตยกรรม
- แบ่งเป็น 3 ชั้น: `Domain` → `Ports` → `Adapters`
- `Domain` มีเพียงตรรกะธุรกิจ ไม่ขึ้นกับไลบรารีหรือระบบขนส่ง (bus)
- `Ports` คือ interface เช่น `MessageBusPort`, `RepositoryPort`, `LoggerPort`
- `Adapters` ทำหน้าที่ต่อเชื่อมภายนอก (Kafka, RabbitMQ, DB, Logger ฯลฯ)

### 2. Outbox Pattern
- ทุกธุรกรรมที่ต้องปล่อย event จะ:
  - บันทึกข้อมูลธุรกิจและ event ลงใน **ตาราง outbox** ใน transaction เดียวกัน
  - Worker `Outbox Dispatcher` จะดึงข้อมูลจาก outbox แล้ว publish ผ่าน `MessageBusPort`
- ทุก event ต้องมี `idempotency_key` เพื่อกันทำซ้ำ

### 3. Retry และความทนทาน (Resilience Layer)
- ใช้ฟังก์ชัน `retryWithBackoff()` แบบ **Exponential Backoff + Full-Jitter**
- กำหนดเงื่อนไข retry ได้ (`shouldRetry`, `maxAttempts`, `capDelayMs`)
- บันทึก log และ metric ทุกครั้งที่เกิด retry เพื่อ monitor ประสิทธิภาพ

### 4. Message Bus Adapters
- `KafkaAdapter`:
  - ใช้ topic หลัก + `.retry` และ `.dlq`
  - รองรับ partition เพื่อ parallel processing
- `RabbitAdapter`:
  - ใช้ Exchange + Queue + Delayed Queue (TTL) + Dead-Letter Exchange
- ทั้งสอง adapter ต้อง implement interface เดียวกัน (`MessageBusPort`)

### 5. Consumer Handling
- Consumer ต้องเช็ก `Idempotency Store` ก่อนประมวลผล
- เมื่อ error:
  - ถ้าเป็น **retryable** → ส่งไป retry-topic หรือ delayed queue
  - ถ้าเป็น **non-retryable** → ส่งเข้า DLQ
- มี metric สำหรับ retry count และ DLQ monitor

### 6. Dependency-less Principle
- Domain layer ไม่รู้จัก Kafka/RabbitMQ โดยตรง
- เปลี่ยน transport layer ได้โดยแก้เฉพาะ adapter
- ทดสอบ domain ด้วย mock ports ได้ 100% (unit test)

### 7. ตัวอย่าง Directory
```
lib/utils/retryWithBackoff.ts
service/bus/MessageBus.ts
service/bus/adapters/KafkaAdapter.ts
service/bus/adapters/RabbitAdapter.ts
service/outbox/dispatcher.ts
database/migrations/outbox.sql
database/migrations/processed_messages.sql
```

### 8. แนวทาง Testing
- Mock MessageBusPort ใน test ของ domain
- Integration test สำหรับ Outbox Dispatcher และ Consumer
- ตรวจสอบ idempotency (messageId ซ้ำ → ไม่รันซ้ำ)

---

## คีย์เวิร์ดสำหรับ AI เพื่อคงความเข้าใจ
> "ERP Event Architecture", "Dependency-less", "Kafka", "RabbitMQ", "Outbox Pattern", "RetryWithBackoff", "Full Jitter", "Idempotency", "DLQ", "Hexagonal"

---

## เป้าหมาย
- ให้ AI ทุก instance เข้าใจรูปแบบการเชื่อมต่อ Event-Driven ERP แบบไม่ผูกกับ dependency ใด ๆ  
- เพื่อให้สามารถร่าง service ใหม่, consumer ใหม่, หรือ module integration ใหม่ได้โดยไม่แตะ Domain
