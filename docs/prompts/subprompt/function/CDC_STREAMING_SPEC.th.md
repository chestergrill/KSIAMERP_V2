# CDC_STREAMING_SPEC (TH) — Prompt เสริม

**v1.0.0** (2026-05-16) · **🟡 SPEC** (P2 — Phase 3 Batch H; WU-312, 24h) · **Parent**: [MASTER §2 + §12](../../MASTER_PROMPT.th.md) · **Related**: [ERP_EVENT_ARCHITECTURE_DEPENDENCY_LESS](./ERP_EVENT_ARCHITECTURE_DEPENDENCY_LESS.md) · [ERP_TRANSACTION_RESILIENCE](./ERP_TRANSACTION_RESILIENCE.md) · [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md)

> **Status**: draft (review pending) · **Source**: research §4.2.3 (Real-time ERP trend) + WU-312 acceptance criteria (revised 2026-05-16)
>
> **Scope decision (autonomous 2026-05-16)**: MongoDB Change Streams เป็น runtime หลัก — ไม่ใช้ Kafka cluster ภายนอก ไม่ใช้ external schema registry; defer จนกว่า throughput > 100k events/sec แบบ sustained หรือ multi-region requirement เกิดขึ้น

---

## §1 วัตถุประสงค์

### 1.1 ทำไมต้องมี CDC

CDC (Change Data Capture) คือกลไกดักจับการเปลี่ยนแปลงข้อมูลระดับ row/document ในฐานข้อมูล แล้วแปลงเป็น domain events กระจายให้ subscribers ภายนอก เช่น BI, e-commerce sync, ML training pipeline, reverse ETL

**ถ้าไม่มี**: โมดูลภายนอกต้องใช้ polling รอบ 30s-5min → latency สูง → ข้อมูลใน dashboard ล้าหลัง + สร้าง DB load ซ้ำซ้อน + integration ใหม่ต้องแก้ domain code

### 1.2 Pattern ที่เลือก

```
Outbox (existing) ──→ ┐
                       ├─→ Unified Event Spine ──→ Subscribers
MongoDB Change Streams → ┘
```

ใช้ **Outbox pattern ที่มีอยู่แล้ว** (per `ERP_EVENT_ARCHITECTURE_DEPENDENCY_LESS`) รวมกับ **MongoDB Change Streams** ให้เป็น event spine เดียวกัน:

- Outbox: domain events ที่ business logic ตั้งใจปล่อย (GL post, PO approve)
- Change Streams: data-level CDC จาก collections ที่ยังไม่มี outbox (backward compat)
- Producer อ่านจากทั้งสองแหล่ง → normalize เป็น envelope เดียวกัน

### 1.3 ทำไม MongoDB Change Streams แทน Kafka

| มิติ | Change Streams | Kafka Cluster |
|---|---|---|
| Infrastructure | ใช้ MongoDB replica set ที่มีอยู่ (rs0 ✅) | ต้องตั้ง cluster ใหม่ |
| Latency | < 50ms ต่อ event (replica oplog) | < 10ms แต่ต้องมี broker |
| Exactly-once | Resume token + MongoDB guarantee | EOS (Exactly Once Semantics) ต้องตั้งค่า |
| Throughput ปัจจุบัน | รองรับ 100k events/sec บน replica set | > 1M events/sec |
| Operational cost | ศูนย์ | ค่า DevOps + monitoring |
| ย้ายออก | เปลี่ยน adapter เท่านั้น (Hexagonal) | — |

**ตัดสินใจ**: Change Streams v1; Kafka อยู่ใน `MessageBusPort` adapter (พร้อมสลับ)

### 1.4 ขอบเขต

| ในขอบเขต | นอกขอบเขต |
|---|---|
| MongoDB Change Streams watcher (insert/update/delete/replace) | External Kafka cluster |
| Outbox bridge (unified spine) | External Schema Registry (Confluent / Apicurio) |
| HTTP Webhook delivery + HMAC signature | gRPC streaming |
| Subscriber management (per tenant) | GraphQL subscription |
| Schema registry เบา (JSON Schema ใน repo) | Multi-region replication |
| Replay window (timestamp-based) | Event sourcing / CQRS full pattern |
| Resume token persistence (restart resilience) | Kafka Streams / Flink processing |
| PII field-level redaction ก่อนส่งออก | Real-time ML inference (WU-303 รับช่วง) |

---

## §2 สถาปัตยกรรม

### 2.1 ภาพรวม

```
┌─────────────────────────────────────────────────────────────────────┐
│  MongoDB Replica Set (rs0)                                          │
│  ┌───────────────┐  oplog   ┌───────────────────────────────────┐  │
│  │  collections  │ ──────→  │  Change Stream Cursor (Node.js)   │  │
│  │  (all ERP)    │          │  service/event-stream/producer.ts  │  │
│  └───────────────┘          └────────────┬──────────────────────┘  │
│  ┌───────────────┐                        │ normalize → EventEnvelope│
│  │  OutboxEvent  │ ──────────────────────→┘                        │
│  │  (existing)   │                        │                         │
│  └───────────────┘                        ▼                         │
│                             ┌─────────────────────────┐            │
│                             │  EventRouter             │            │
│                             │  - filter by tenant      │            │
│                             │  - match subscriptions   │            │
│                             │  - PII redact            │            │
│                             └───────┬─────────────┬────┘            │
└─────────────────────────────────────┼─────────────┼────────────────┘
                                      │             │
            ┌─────────────────────────┘             └─────────────────┐
            ▼                                                          ▼
  ┌─────────────────────┐                              ┌─────────────────────┐
  │  Internal Bus        │                              │  Webhook Delivery   │
  │  (in-process)        │                              │  service/event-     │
  │  - WF Engine         │                              │  stream/delivery.ts │
  │  - BI ingestion      │                              │  + retry + DLQ      │
  └─────────────────────┘                              └─────────────────────┘
                                                                │
                                        ┌───────────────────────┴──────────────┐
                                        ▼                                       ▼
                              ┌──────────────────┐                   ┌──────────────────┐
                              │  e-commerce sync  │                   │  BI ETL (WU-301) │
                              │  Shopify / custom │                   │  Reverse ETL     │
                              └──────────────────┘                   │  (WU-315)        │
                                                                      └──────────────────┘
```

### 2.2 Event Envelope

ทุก event ที่ผ่าน spine ใช้ envelope นี้:

```typescript
interface EventEnvelope {
  eventId: string;           // UUID v4 — unique ต่อ event
  source: string;            // ชื่อ collection: "PurchaseOrder", "Invoice", "Asset"
  op: "insert" | "update" | "delete" | "replace" | "outbox";
  entityId: string;          // document _id (ObjectId as string)
  tenantId: string;          // companyId — enforce isolation
  before: Record<string, unknown> | null;   // null สำหรับ insert
  after: Record<string, unknown> | null;    // null สำหรับ delete
  timestamp: Date;           // event occurrence time (oplog ts)
  schemaVersion: "v1";       // bump เมื่อ breaking change
  correlationId?: string;    // saga/workflow correlation
  causationId?: string;      // parent eventId ที่ทำให้เกิด event นี้
  piiRedacted?: string[];    // list of fields ที่ถูก redact ก่อนส่งออก
}
```

### 2.3 Producer — ตำแหน่งและ deployment

**ตำแหน่ง**: `service/event-stream/` (ตาม WU-101 dual-track: phase 3 module วาง `service/` เพราะ team ยังไม่ migrate ทั้งหมด; เตรียม port ไว้พร้อมสลับ)

**ตัวเลือก deployment**:
- Option A (แนะนำ v1): Next.js API route `/api/event-stream/watcher` + `setInterval` / `AbortController` — ง่าย deploy บน Vercel / Docker เดียวกัน
- Option B (scale-out): sidecar process `node service/event-stream/watcher.ts` — เหมาะเมื่อต้องการ dedicated CPU
- ทั้งสองใช้ code เดียวกัน; ต่างกันที่ entry point

**ข้อควรระวัง**: Change Stream watcher ต้องการ MongoDB replica set (ตรวจสอบแล้ว: rs0 primary ✅ per `status.json`)

### 2.4 Schema Registry (เบา)

```
service/event-stream/schemas/
  v1/
    PurchaseOrder.json        ← JSON Schema draft-07
    Invoice.json
    Asset.json
    JournalEntry.json
    ...
  index.ts                    ← load + validate helper
```

เข้าถึงได้ผ่าน API: `GET /api/event-stream/schemas/{collection}/{version}`

ไม่ต้องใช้ external registry — ไฟล์อยู่ใน repo, versioned, typecheck ผ่าน `ajv`

---

## §3 Domain Model (Prisma)

> **Money representation**: ไม่มี amount field ใน event-stream models (events ส่ง JSON ตาม envelope); ถ้าต้องเก็บ amount ใน payload ให้ใช้ `BigInt` (satang) ตาม WU-201 decision
> `tenantId` = `companyId` required ทุก model (row-level isolation)

### 3.1 EventSubscription

```prisma
model EventSubscription {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  tenantId        String   @db.ObjectId              // companyId
  subscriberId    String                             // slug ที่ตั้งเอง เช่น "shopify-prod", "bi-etl"
  description     String?
  eventFilter     Json                               // { collections: string[], ops: string[], filter?: object }
  deliveryType    DeliveryType                       // WEBHOOK | INTERNAL | DEAD_LETTER_ONLY
  webhookUrl      String?                            // required ถ้า deliveryType = WEBHOOK
  webhookHeaders  Json?                              // custom headers เช่น Authorization (encrypted at rest)
  hmacSecret      String?                            // HMAC SHA-256 secret (store hashed)
  retryPolicy     Json   @default("{\"maxAttempts\":5,\"backoffMs\":[1000,5000,30000,300000,600000]}")
  deadLetterQueueEnabled Boolean @default(true)
  piiRedactFields Json?                              // ["email","phone","nationalId"] — redact ก่อนส่ง
  enabled         Boolean  @default(true)
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  createdBy       String   @db.ObjectId
  updatedBy       String   @db.ObjectId

  deliveries      EventDelivery[]

  @@unique([tenantId, subscriberId])
  @@index([tenantId, enabled])
  @@index([deliveryType])
}

enum DeliveryType {
  WEBHOOK
  INTERNAL        // in-process call — ใช้สำหรับ WF Engine, BI (same process)
  DEAD_LETTER_ONLY // disabled แต่ยัง capture ไว้ใน DLQ
}
```

### 3.2 EventDelivery

```prisma
model EventDelivery {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  subscriptionId  String   @db.ObjectId
  subscription    EventSubscription @relation(fields: [subscriptionId], references: [id])
  tenantId        String   @db.ObjectId
  eventId         String                             // eventEnvelope.eventId
  eventSource     String                             // collection name
  eventOp         String                             // insert/update/delete/replace/outbox
  attempt         Int      @default(1)
  status          DeliveryStatus @default(PENDING)
  responseCode    Int?
  responseBody    String?                            // truncate 500 chars max (no PII)
  latencyMs       Int?
  errorMessage    String?
  scheduledAt     DateTime @default(now())
  deliveredAt     DateTime?
  createdAt       DateTime @default(now())

  @@index([subscriptionId, status])
  @@index([tenantId, eventId])
  @@index([status, scheduledAt])                    // retry queue scan
}

enum DeliveryStatus {
  PENDING
  DELIVERED
  FAILED
  RETRYING
  DEAD               // DLQ — เกิน maxAttempts
}
```

### 3.3 ResumeToken

```prisma
model ResumeToken {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  workerId        String   @unique                  // "change-stream-watcher-1"
  lastToken       Json                               // MongoDB resume token object
  lastTimestamp   DateTime
  eventsProcessed BigInt   @default(0)              // running counter
  updatedAt       DateTime @updatedAt

  @@index([workerId])
}
```

---

## §4 Service Contracts (Ports)

```typescript
// src/domain/ports/event-stream.ts  (interface only — no adapter import)

export interface EventStreamProducerPort {
  /** เริ่ม watcher; ดึง resume token จาก DB; เปิด Change Stream cursor */
  start(): Promise<void>;
  /** Graceful shutdown: drain queue, บันทึก resume token, ปิด cursor */
  stop(): Promise<void>;
  /** สถานะปัจจุบัน */
  getStatus(): ProducerStatus;
}

export interface EventSubscriptionServicePort {
  create(input: CreateSubscriptionInput, actorId: string): Promise<EventSubscription>;
  update(id: string, patch: Partial<CreateSubscriptionInput>, actorId: string): Promise<EventSubscription>;
  delete(id: string, actorId: string): Promise<void>;
  /** Test delivery: ส่ง synthetic event ไปยัง subscriber เพื่อ verify webhook URL */
  test(id: string): Promise<TestDeliveryResult>;
  findByTenant(tenantId: string): Promise<EventSubscription[]>;
}

export interface EventDeliveryServicePort {
  /** Manual retry จาก DLQ */
  retry(deliveryId: string, actorId: string): Promise<EventDelivery>;
  /** Replay events ในช่วงเวลา — สร้าง PENDING deliveries ใหม่ */
  replay(input: ReplayInput): Promise<ReplaySummary>;
  findDeadLetters(tenantId: string, opts: PaginationOpts): Promise<EventDelivery[]>;
}

export interface ProducerStatus {
  running: boolean;
  lastToken: unknown | null;
  lastProcessedAt: Date | null;
  eventsProcessed: number;
  queueDepth: number;
}

export interface ReplayInput {
  fromTimestamp: Date;
  toTimestamp: Date;
  subscriberId: string;
  tenantId: string;
  collections?: string[];   // null = all
}

export interface ReplaySummary {
  totalEvents: number;
  deliveriesCreated: number;
  estimatedCompletionMs: number;
}

export interface TestDeliveryResult {
  success: boolean;
  responseCode?: number;
  latencyMs: number;
  error?: string;
}
```

---

## §5 Subscriber Patterns

### 5.1 Webhook (HTTP)

```
Producer ──→ EventRouter ──→ DeliveryQueue ──→ WebhookDispatcher
                                                    │
                                        POST {webhookUrl}
                                        Header: X-KX-Signature: sha256=<hmac>
                                        Header: X-KX-EventId: <eventId>
                                        Header: X-KX-Timestamp: <unix>
                                        Body: EventEnvelope (JSON)
```

**Retry policy (default)**:

| Attempt | Delay | Trigger |
|---|---|---|
| 1 | ทันที | — |
| 2 | 1s | response code ≠ 2xx หรือ timeout > 10s |
| 3 | 5s | — |
| 4 | 30s | — |
| 5 | 5m | — |
| DLQ | — | เกิน 5 attempts → status = DEAD |

**HMAC verification (subscriber side)**:

```typescript
const sig = `sha256=${createHmac("sha256", secret)
  .update(`${timestamp}.${JSON.stringify(body)}`)
  .digest("hex")}`;
// ตรวจสอบ X-KX-Signature header
```

**⚠ VERIFY**: เลือก HTTP client สำหรับ production webhook delivery: `undici` (Node.js built-in, zero-dep) แนะนำก่อน `got` (external dep); `fetch` native รองรับ timeout ผ่าน `AbortSignal` ใน Node 18+ แต่ error handling ละเอียดน้อยกว่า `undici` — ต้องตรวจสอบ version ที่ใช้จริง

### 5.2 Internal Service (In-process)

```typescript
// ไม่ผ่าน HTTP; ใช้ในกรณี subscriber อยู่ใน Next.js process เดียวกัน
// เช่น WorkflowEngine subscribe collection "PurchaseOrder" op "insert"

const internalBus = new InternalEventBus(); // singleton
internalBus.subscribe("PurchaseOrder", ["insert"], async (env: EventEnvelope) => {
  await workflowEngine.trigger("PO.created", env);
});
```

### 5.3 External Integration

| Integration | Collection | Op | จุดประสงค์ |
|---|---|---|---|
| Shopify sync (WU-3xx) | SalesOrder | insert/update | อัปเดต fulfillment status |
| BI ETL (WU-301) | ทุก collection | all | Incremental load ไป data warehouse |
| ML training (WU-303) | Invoice, PurchaseOrder | insert | Feature engineering pipeline |
| Reverse ETL (WU-315) | BI aggregate | insert | Export ไป Snowflake/BigQuery |

### 5.4 Dead Letter Queue (DLQ)

- EventDelivery ที่ status = DEAD แสดงใน admin UI `/admin/event-stream/dead-letters`
- Manual retry ผ่าน `EventDeliveryService.retry(deliveryId)`
- Auto-purge: ลบ DLQ เก่ากว่า 90 วัน (configurable per tenant)
- Alert: ส่ง notification ถ้า DLQ depth > 100 events

---

## §6 Schema Evolution

### 6.1 กฎการเปลี่ยน schema

| ประเภทการเปลี่ยน | action |
|---|---|
| เพิ่ม optional field | ไม่ bump version — backward compatible |
| เปลี่ยนชื่อ field (rename) | bump version + dual-publish (ส่งทั้ง v1+v2) ช่วง migration |
| ลบ field (required) | bump version + dual-publish + deprecation notice 30 วัน |
| เปลี่ยน type ของ field | bump version + dual-publish |

### 6.2 Dual-publish pattern

```typescript
// ช่วง migration: producer ส่งทั้ง 2 versions
async function publishWithMigration(env: EventEnvelope) {
  const v1 = toV1Envelope(env);
  const v2 = toV2Envelope(env);
  await deliver(v1, subscribers.filter(s => s.schemaVersion === "v1"));
  await deliver(v2, subscribers.filter(s => s.schemaVersion === "v2"));
}
```

### 6.3 Schema file location

```
service/event-stream/schemas/
  v1/
    {CollectionName}.json   ← JSON Schema draft-07
  v2/
    {CollectionName}.json   ← after breaking change
```

### 6.4 Schema API

```
GET /api/event-stream/schemas/{collection}/{version}
→ 200 { schema: JSONSchema, deprecated: false }
→ 404 ถ้า version ไม่มี
```

---

## §7 RBAC + Security

### 7.1 Permissions ใหม่

เพิ่มใน `service/rbac/rbacService.ts`:

| Permission | ใครมี | ทำอะไรได้ |
|---|---|---|
| `event-stream:subscribe` | admin (per tenant) | สร้าง/แก้/ลบ EventSubscription |
| `event-stream:read` | auditor, admin | อ่าน EventDelivery logs + DLQ |
| `event-stream:replay` | admin | trigger replay window |
| `event-stream:schema:read` | ทุก authenticated user | อ่าน schema definitions |

### 7.2 HMAC Signature

```typescript
// service/event-stream/security.ts
export function signPayload(secret: string, timestamp: number, body: string): string {
  return `sha256=${createHmac("sha256", secret)
    .update(`${timestamp}.${body}`)
    .digest("hex")}`;
}

export function verifySignature(secret: string, timestamp: number, body: string, sig: string): boolean {
  const expected = signPayload(secret, timestamp, body);
  // timing-safe compare
  return timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
```

- HMAC secret เก็บ **encrypted at rest** (ไม่ plain text ใน DB)
- ทุก event ออก webhook แนบ `X-KX-Signature` + `X-KX-Timestamp` (Unix ms)
- Subscriber ต้อง verify ภายใน 300s (replay attack prevention)

### 7.3 PII Redaction

```typescript
// service/event-stream/piiRedactor.ts
export function redactPii(
  envelope: EventEnvelope,
  fields: string[]    // จาก EventSubscription.piiRedactFields
): EventEnvelope {
  const after = deepRedact(envelope.after, fields);
  const before = deepRedact(envelope.before, fields);
  return { ...envelope, after, before, piiRedacted: fields };
}
```

- **ทำที่ Producer ก่อนส่ง** (ไม่ใช่ที่ subscriber) — enforce cross-tenant safety
- field list กำหนดต่อ subscription
- WU-313 LLM Adapter PII layer รับช่วงต่อถ้าต้องการ ML-based detection

### 7.4 Multi-tenant isolation

- Producer filter `tenantId` ก่อน match subscription — subscriber ไม่มีทางรับ event ของ tenant อื่น
- API routes ตรวจ `session.tenantId` === `subscription.tenantId` ทุก endpoint

---

## §8 Resilience

### 8.1 Resume Token

```typescript
// service/event-stream/producer.ts
const SAVE_EVERY_EVENTS = 100;
const SAVE_EVERY_MS = 10_000;

let eventCount = 0;
let lastSaveAt = Date.now();

changeStream.on("change", async (change) => {
  await processChange(change);
  eventCount++;
  const now = Date.now();
  if (eventCount % SAVE_EVERY_EVENTS === 0 || now - lastSaveAt >= SAVE_EVERY_MS) {
    await saveResumeToken(change.resumeToken, workerId);
    lastSaveAt = now;
  }
});
```

- Worker restart: อ่าน `ResumeToken.lastToken` → ส่ง `resumeAfter` ให้ Change Stream cursor
- MongoDB guarantee: resume token valid ตลอดช่วง `oplogMinRetentionHours` (default 24h บน Atlas, config ได้)
- ⚠ VERIFY: `oplogMinRetentionHours` บน replica set self-hosted อาจต้องตั้งค่าเอง

### 8.2 Backpressure

```typescript
// bounded queue per subscriber
const MAX_QUEUE_PER_SUBSCRIBER = 10_000;

if (subscriberQueue.size >= MAX_QUEUE_PER_SUBSCRIBER) {
  // drop oldest (ring buffer behavior)
  subscriberQueue.dropOldest();
  await alertService.notify("event-stream:queue-overflow", { subscriberId });
}
```

- queue เต็ม → drop oldest + alert; producer ไม่ block
- subscriber slow lane ไม่กระทบ subscriber อื่น (isolated queue)

### 8.3 Worker Health Check

```
GET /api/event-stream/watcher/health
→ { running: true, lastToken: {...}, lastProcessedAt: "...", queueDepth: 42 }
```

### 8.4 Graceful Shutdown

```typescript
process.on("SIGTERM", async () => {
  await producer.stop();          // drain + save token
  await deliveryWorker.drain();   // finish in-flight HTTP calls
  process.exit(0);
});
```

---

## §9 Tests

### 9.1 Unit Tests (`service/event-stream/__tests__/`)

| Test | เงื่อนไข | ผลที่คาดหวัง |
|---|---|---|
| envelope normalization | insert document ใน collection `PurchaseOrder` | EventEnvelope.op = "insert", entityId = doc._id, schemaVersion = "v1" |
| PII redaction | envelope มี field `email`, subscription.piiRedactFields = ["email"] | after.email = "[REDACTED]", piiRedacted = ["email"] |
| HMAC sign/verify | sign ด้วย secret → verify | pass; tamper body → fail |
| filter matching | subscription filter = { collection: "Invoice", ops: ["insert"] } | event Invoice.update ไม่ match |
| schema validation | envelope ส่ง JSON Schema validation | pass สำหรับ valid; ผิด field type → error |

### 9.2 Integration Tests

| Test | เงื่อนไข | ผลที่คาดหวัง |
|---|---|---|
| insert → event emitted | insert document ลง MongoDB | ภายใน 1s มี EventDelivery.status = DELIVERED |
| update → event emitted | update field ใน existing document | envelope.before ≠ envelope.after |
| delete → event emitted | delete document | envelope.after = null, envelope.before ≠ null |
| resume after restart | kill producer กลาง stream → restart | ไม่มี event ขาดหาย; ไม่มี event ซ้ำ |

### 9.3 Retry + DLQ Test

```typescript
// subscriber mock ตอบ 500 ทุกครั้ง
mockWebhook.alwaysFail(500);
await trigger("insert", { collection: "Invoice" });
// รอจน attempts ครบ 5
await waitForStatus(deliveryId, "DEAD", timeout: 30_000);
expect(delivery.attempt).toBe(5);
expect(delivery.status).toBe("DEAD");
```

### 9.4 Throughput Test

```typescript
// simulate 10k inserts
const N = 10_000;
const t0 = Date.now();
await Promise.all(Array.from({ length: N }, (_, i) =>
  mongo.collection("Invoice").insertOne({ tenantId, amount: i })
));
// รอ delivery ครบ
await waitForDeliveryCount(N, timeout: 30_000);
const p95Ms = percentile(latencies, 0.95);
expect(p95Ms).toBeLessThan(1000); // < 1s p95
```

**หมายเหตุ**: throughput target 10k inserts/sec เป็น smoke test ใน dev replica set — ตัวเลข 100k/sec ขึ้นกับ hardware; ต้องวัดบน production replica set ก่อน claim (Conf MEDIUM)

---

## §10 Acceptance Criteria

ดึงจาก WU-312 + เพิ่ม scope decision:

| # | Criterion | วิธีตรวจสอบ |
|---|---|---|
| AC-1 | Domain event publish ไป external consumers | integration test: insert → webhook delivered |
| AC-2 | Subscriber for: e-commerce sync, BI ingestion, ML training | สร้าง 3 test subscriptions + verify delivery |
| AC-3 | Schema registry + versioning | `/api/event-stream/schemas/Invoice/v1` return JSON Schema |
| AC-4 | End-to-end latency p95 < 1s | throughput test §9.4 |
| AC-5 | Zero event loss on producer restart | resume test §9.2 |
| AC-6 | Subscriber configurable per tenant | create subscription tenant A → tenant B ไม่เห็น |
| AC-7 | PII redaction ก่อนส่งออก | field `email` ใน event → "[REDACTED]" ใน webhook payload |
| AC-8 | HMAC signature บน webhook | subscriber verify sig pass; tamper → fail |
| AC-9 | DLQ after 5 failed attempts | retry test §9.3 |
| AC-10 | `npm run typecheck` pass | CI must green |

---

## §11 Open Questions

| # | คำถาม | แนวทาง v1 | defer |
|---|---|---|---|
| OQ-1 | Schema registry: file-based vs API-based (live editing) | **แนะนำ file-based** — versioned ใน repo, typecheck ได้, review process ชัด | API-based ถ้าต้องการ live schema update โดยไม่ deploy |
| OQ-2 | Replay vs new subscriber: snapshot + stream vs stream-only | **แนะนำ snapshot + stream** สำหรับ collection ที่มี document > 100k — ส่ง full snapshot ก่อน แล้วค่อย stream from cursor | stream-only สำหรับ low-volume collections |
| OQ-3 | Cross-tenant event filtering: enforce ที่ producer หรือ subscriber | **แนะนำ producer** — security by design; subscriber ไม่สามารถ bypass ได้ | ถ้า performance ปัญหา → filter ที่ index level |
| OQ-4 | Webhook auth: HMAC vs OAuth | **แนะนำ HMAC v1** — simple, stateless, ไม่ต้องมี auth server; OAuth เมื่อต้องการ token rotation | OAuth 2.0 client_credentials สำหรับ enterprise subscriber |
| OQ-5 | Producer deployment: Next.js route vs sidecar | **แนะนำ Next.js route v1** — deploy พร้อมกัน, ง่าย; sidecar เมื่อต้องการ horizontal scale | sidecar ถ้า watcher ต้องการ > 1 instance |
| OQ-6 | oplog retention สำหรับ replay window | ต้องตั้ง `oplogMinRetentionHours` ≥ 48h บน production replica set | ถ้าใช้ Atlas → ตั้งใน cluster settings |

---

## §12 Integration Points

### 12.1 Upstream (emitters)

| WU | Module | Collections ที่ emit | Event examples |
|---|---|---|---|
| WU-203 | GL / AR / AP | JournalEntry, Invoice, Payment | `JournalEntry.insert` (GL posted) |
| WU-206 | AR | Invoice, Receipt | `Invoice.update` (paid) |
| WU-207 | AP | APInvoice, APPayment | `APPayment.insert` (disbursed) |
| WU-208 | Procurement | PurchaseOrder, GoodsReceipt | `PurchaseOrder.update` (approved) |
| WU-211 | Fixed Asset | Asset, AssetDepreciation | `AssetDepreciation.insert` (period run) |

### 12.2 Downstream (subscribers)

| WU | Module | Subscribe | จุดประสงค์ |
|---|---|---|---|
| WU-301 | BI | ทุก collection, all ops | Incremental ETL → data warehouse |
| WU-303 | Forecast / ML | Invoice, PurchaseOrder, insert | Feature engineering, training pipeline |
| WU-315 | Reverse ETL | BI aggregates | Export ไป Snowflake / BigQuery |
| WU-205 | Workflow Engine | PurchaseOrder, Expense, insert | Auto-trigger approval workflow |

### 12.3 Directory Layout

```
service/
  event-stream/
    producer.ts          ← Change Stream watcher + outbox bridge
    router.ts            ← filter + match subscriptions + PII redact
    delivery.ts          ← HTTP webhook dispatch + retry
    internalBus.ts       ← in-process subscriber bus
    piiRedactor.ts       ← field-level redaction
    security.ts          ← HMAC sign/verify
    schemas/
      v1/
        PurchaseOrder.json
        Invoice.json
        Asset.json
        JournalEntry.json
    __tests__/
      producer.test.ts
      delivery.test.ts
      security.test.ts
      throughput.test.ts

src/
  domain/
    ports/
      event-stream.ts    ← interfaces only (EventStreamProducerPort etc.)

  app/
    api/
      event-stream/
        watcher/
          route.ts       ← start/stop/health
        subscribe/
          route.ts       ← CRUD EventSubscription
        schemas/
          [collection]/
            [version]/
              route.ts   ← serve JSON Schema
        dead-letters/
          route.ts       ← list DLQ + manual retry

  app/(protected)/
    admin/
      event-stream/
        page.tsx         ← subscription management UI
        dead-letters/
          page.tsx       ← DLQ viewer
```

---

## §13 ลำดับงานถัดไป (เมื่อ WU-312 เริ่ม)

1. **Claim WU-312** ด้วย `npx tsx scripts/claim.ts acquire WU-312 --owner=<you>` → commit
2. เพิ่ม Prisma models (§3) → รอ user confirm ก่อน `prisma db push` (🔴 DB op)
3. สร้าง port interface `src/domain/ports/event-stream.ts`
4. Implement `service/event-stream/producer.ts` — Change Stream + outbox bridge
5. Implement delivery worker + retry logic
6. เขียน JSON Schema v1 สำหรับ core collections
7. สร้าง API routes (watcher health, subscribe CRUD, schema serve)
8. เขียน tests §9 ทั้งหมด → `npm run typecheck` + `npm test`
9. Log ผลใน `docs/reports/WORKLOG.md` + evidence ที่ `docs/reports/evidence/event-stream/2026-XX/`
10. อัปเดต `MODULE_ROADMAP.th.md` + รัน `npm run status:refresh`

---

## Footer

- **Version**: v1.0.0
- **Date**: 2026-05-16
- **Status**: draft (review pending)
- **Source**: research §4.2.3 (Real-time ERP trend) + WU-312 acceptance criteria (revised 2026-05-16)
- **Cross-refs**:
  - [ERP_EVENT_ARCHITECTURE_DEPENDENCY_LESS](./ERP_EVENT_ARCHITECTURE_DEPENDENCY_LESS.md)
  - [ERP_TRANSACTION_RESILIENCE](./ERP_TRANSACTION_RESILIENCE.md)
  - [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md)
  - [OUTBOX_PATTERN](./OUTBOX_PATTERN.md)
  - [FIXED_ASSET_SPEC](./FIXED_ASSET_SPEC.th.md) (ตัวอย่าง format)
- **Owner**: TBD (WU-312)
- **Conf**: HIGH (CDC pattern + schema evolution) | MEDIUM (throughput claims) | LOW (subscriber edge cases — ต้องการ integration testing)
