# SYSTEM RESILIENCE POLICY

## Purpose

ออกแบบนโยบายเพื่อให้ระบบ ERP/AI Ecosystem ของเรา (Hexagonal
Architecture) มีความ **ทนทานต่อการล่ม (Resilience)** และสามารถ
**รักษาความถูกต้องของธุรกรรม (Data Integrity)**
ได้แม้ในกรณีที่บางส่วนของระบบล่ม

------------------------------------------------------------------------

## 1. Retry & Backoff Policy

### Definition

-   ใช้กลยุทธ์ **Full Jitter Backoff** ทุกครั้งที่ retry
-   จำกัด **Retry Budget** ตาม SLA/SLO ที่กำหนด

### Implementation

``` ts
export async function retryWithFullJitter(fn, maxAttempts, baseDelayMs, capMs) { ... }
```

-   `maxAttempts` ไม่เกิน 5 ครั้ง\
-   `delay = random(0, min(cap, base * 2^attempt))`
-   หมดงบ Retry Budget → log "BudgetExceeded"

------------------------------------------------------------------------

## 2. Circuit Breaker Policy

### Definition

-   ครอบทุก client service ด้วย Circuit Breaker\
-   เปิด (Open) เมื่อ failure ≥ threshold ภายในช่วงเวลา\
-   ปิด (Close) เมื่อทดสอบผ่านหลัง timeout

### Implementation

-   ใช้ใน `lib/service/circuit-breaker.ts`
-   Log state transition และ metrics `breaker_state`

------------------------------------------------------------------------

## 3. Transactional Outbox

### Definition

-   ใช้สำหรับทุก event ที่ออกจากระบบหลัก เช่น OrderCreated,
    PaymentReceived\
-   ป้องกัน event สูญหายระหว่าง transaction

### Implementation

-   ตาราง `outbox` + worker `outbox-processor.ts`\
-   ใช้ `FOR UPDATE SKIP LOCKED` ป้องกันซ้ำ

------------------------------------------------------------------------

## 4. Idempotency Policy

### Definition

-   ทุก API write ต้องรองรับ idempotency key
-   ป้องกันการสร้าง/ชำระซ้ำ

### Implementation

-   Header: `Idempotency-Key` (UUID)
-   บันทึกใน `idempotency_log`
-   key ซ้ำ → ส่งผลลัพธ์เดิม

------------------------------------------------------------------------

## 5. Monitoring & SLO Integration

-   ทุก component ต้องมี metric + error budget\
-   ผูกกับ Prometheus / dashboard
-   Log ลง `service_log` พร้อม tag module/action

------------------------------------------------------------------------

## Directory Mapping

  -------------------------------------------------------------------------------------
  Layer               Folder                                Example
  ------------------- ------------------------------------- ---------------------------
  Retry / Jitter      `src/lib/utils/retry.ts`              reusable utility

  Circuit Breaker     `src/lib/utils/circuit-breaker.ts`    middleware
  
  Outbox              `database/outbox/`,                   background processor
                      `server/worker/outbox-processor.ts`   

  Idempotency         `lib/security/idempotency.ts`         API write guard
  -------------------------------------------------------------------------------------

------------------------------------------------------------------------

## Validation Checklist

-   [ ] ทุก service มี retry layer และ circuit breaker\
-   [ ] ทุก write API มี idempotency key\
-   [ ] มีตาราง outbox และ worker ทำงานถูกต้อง\
-   [ ] มี retry budget และ error metrics ผูกกับ SLO\
-   [ ] ผ่าน test case: retry collision, breaker open, duplicate
    message, outbox replay

------------------------------------------------------------------------

## Default Thresholds & Metrics (Operational)

- Retry (Full Jitter): `maxAttempts=5`, `baseDelayMs=100`, `capDelayMs=10000`
- Circuit Breaker: `failureThreshold=5`, `resetTimeoutMs=30000`, `halfOpenMaxTrial=1`
- Metrics (export): `breaker_state`, `retry_budget_used`, `outbox_lag_ms`, `idempotency_hits`
- Alerts: breaker OPEN > 5m, outbox_lag_ms > 60000 p95, retry_budget_used > 80%

## Schemas & DDL References

- Idempotency Log JSON Schema: `docs/schemas/idempotency_log.schema.json`
- Outbox Event JSON Schema (envelope): `docs/schemas/outbox_event.schema.json`
- Circuit Breaker State JSON Schema: `docs/schemas/circuit_breaker_state.schema.json`
- DDL (PostgreSQL):
  - `docs/ddl/idempotency_log.postgres.sql`
  - `docs/ddl/outbox_event.postgres.sql`
  - `docs/ddl/processed_request.postgres.sql`
  - `docs/ddl/processed_message.postgres.sql`
- Prisma (Mongo) Outbox model: `docs/ddl/outbox.prisma.mongo.md`

## CI Checklist (Minimal)

- ตรวจว่ามีไฟล์ `src/lib/utils/retry.ts` และ `src/lib/utils/circuit-breaker.ts`
- Validate ข้อมูลตัวอย่างกับสคีมา JSON (`idempotency_log`, `outbox_event`)
- Run integration test: outbox replay success/fail + breaker open/half-open cycle

------------------------------------------------------------------------

### Version History

**vNext (Resilience Integration)**\
- Added SYSTEM RESILIENCE POLICY\
- Introduced retry, jitter, circuit breaker, transactional outbox,
idempotency key\
- Linked metrics to SLO/Error budget
