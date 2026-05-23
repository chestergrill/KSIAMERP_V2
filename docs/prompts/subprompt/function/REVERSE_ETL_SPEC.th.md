# REVERSE_ETL_SPEC (TH) — Prompt เสริม

**v1.0.0** (2026-05-16) · **🟡 SPEC** (P3 — Phase 4 Batch G; WU-315, 20h) · **Parent**: [MASTER §2 + §12](../../MASTER_PROMPT.th.md) · **Related**: [CDC_STREAMING_SPEC](./CDC_STREAMING_SPEC.th.md) · [FIXED_ASSET_SPEC](./FIXED_ASSET_SPEC.th.md) · [POS_SPEC](./POS_SPEC.th.md)

> **Status**: draft (review pending) · **Source**: `docs/reports/research/2026-05-15-erp-market-deep-dive.th.md` §4.2.6 (Data Mesh / Reverse ETL trend) + WU-315 acceptance criteria
>
> **Scope decision (autonomous 2026-05-16)**: ไม่ใช้ Airbyte/Fivetran SDK — สร้าง adapter in-house เพื่อหลีกเลี่ยง vendor lock-in และลด complexity สำหรับ scale ปัจจุบัน; defer Databricks/Snowpipe/Kafka topic จนมี use case ชัดเจน

---

## §1 วัตถุประสงค์

### 1.1 ทำไมต้องมี Reverse ETL

KX ERP เป็นแหล่ง ground truth ของ business data (orders, invoices, customers, stock) แต่ analytics tools (Snowflake, BigQuery) และ operational tools (HubSpot, Mailchimp) ไม่สามารถเข้าถึงข้อมูลนั้นโดยตรงได้

Reverse ETL + Data Warehouse Export แก้ปัญหา 2 ทิศทาง:

1. **Export (ERP → DW)**: ส่งข้อมูล ERP ออกไปยัง Data Warehouse ภายนอก (Snowflake / BigQuery / Databricks) เพื่อให้ทีม analytics รัน SQL ที่ซับซ้อนได้โดยไม่กระทบ production DB
2. **Reverse ETL (DW → Operational Tools)**: ดึงผลลัพธ์ที่ประมวลแล้ว (เช่น customer segmentation จาก DW) กลับมา push เข้า operational tools (HubSpot CRM, Mailchimp, internal microservices) เพื่อปิดวงจร data-driven operations

**ถ้าไม่มี**: ทีม analytics ต้องขอ DB dump ตรง (risky, stale) หรือ manual export CSV → นำเข้า DW เอง → latency สูง + PII leak risk + ไม่ scalable; ทีม marketing ต้องดึง segment มือจาก spreadsheet → campaign ล่าช้า + error-prone

### 1.2 ความสัมพันธ์กับ WU-312 CDC

```
MongoDB Change Streams (WU-312)
        │
        ├──→ [incremental events] ──→ PipelineExecutor ──→ SnowflakeAdapter
        │                                                 ──→ BigQueryAdapter
        │                                                 ──→ S3Adapter
        │
ERP Collections (full scan)
        │
        └──→ [scheduled snapshot] ──→ PipelineExecutor ──→ DestinationAdapter

Data Warehouse (Snowflake / BigQuery)
        │
        └──→ [scheduled query] ──→ SourceReader.dwQuery ──→ WebhookAdapter ──→ HubSpot / Mailchimp
```

### 1.3 ขอบเขต

| ในขอบเขต (v1) | นอกขอบเขต |
|---|---|
| Export snapshot + incremental ไป Snowflake / BigQuery / S3 | ML training pipeline (WU-303 รับช่วง) |
| Reverse ETL ผ่าน Webhook (HubSpot, Mailchimp, internal) | Direct DB-to-DB replication (logical replication) |
| Pipeline definition + schedule management | Real-time streaming ระดับ millisecond (ใช้ CDC webhook แทน) |
| Schema mapping (field rename / format) | Complex SQL transformation บน source ERP DB |
| PII redaction per pipeline config | Databricks (defer — ดู §12) |
| Checkpointing + resume on failure | Snowpipe (defer) |
| Retry + dead-letter per run | Kafka topic as destination (defer) |
| Audit log ทุก pipeline run | Multi-region DW replication |
| RBAC per pipeline | Airbyte/Fivetran/dbt integration |

---

## §2 สถาปัตยกรรม

### 2.1 ภาพรวม

```
┌────────────────────────────────────────────────────────────────────────────┐
│  KX ERP (MongoDB rs0)                                                      │
│                                                                            │
│  ┌─────────────────┐  Change Events  ┌─────────────────────────────────┐  │
│  │  CDC (WU-312)   │ ─────────────→  │                                 │  │
│  │  Event Spine    │                 │      PipelineExecutor            │  │
│  └─────────────────┘                 │  service/reverse-etl/executor.ts│  │
│                                      │                                 │  │
│  ┌─────────────────┐  Full Scan      │  1. read source                 │  │
│  │  MongoDB        │ ─────────────→  │  2. apply transformation        │  │
│  │  Collections    │                 │  3. write destination            │  │
│  └─────────────────┘                 │  4. checkpoint                  │  │
│                                      └──────────────┬──────────────────┘  │
└─────────────────────────────────────────────────────┼────────────────────┘
                                                       │
          ┌────────────────────────────────────────────┤
          │                     │                      │
          ▼                     ▼                      ▼
  ┌───────────────┐    ┌──────────────┐    ┌──────────────────┐
  │  Snowflake    │    │  BigQuery    │    │  S3 / MinIO      │
  │  Adapter      │    │  Adapter     │    │  Adapter         │
  │  (PUT+COPY)   │    │  (batch load)│    │  (Parquet files) │
  └───────────────┘    └──────────────┘    └──────────────────┘
          │
          │  Reverse direction
          ▼
  ┌───────────────────────────────────────┐
  │  DW Query (SELECT from Snowflake/BQ) │
  │  SourceReader.dwQuery()              │
  └──────────────────┬────────────────────┘
                     │
                     ▼
          ┌──────────────────────┐
          │  Webhook Adapter     │
          │  POST batch → HubSpot│
          │  POST batch → Mailchp│
          │  POST batch → internal│
          └──────────────────────┘
```

### 2.2 Pipeline Modes

| Mode | Trigger | Direction | ตัวอย่าง |
|---|---|---|---|
| **FULL** | Scheduled (cron) | ERP → DW | Daily snapshot ตาราง `Invoice` ทั้งหมด → Snowflake |
| **INCREMENTAL** | CDC event-driven (WU-312) | ERP → DW | Real-time changes → Snowflake MERGE |
| **REVERSE** | Scheduled (cron) | DW → Operational Tools | Weekly SELECT customer segments → POST to HubSpot |

### 2.3 ตำแหน่งในโปรเจ็ค

ตาม WU-101 ADR dual-track: WU-315 เป็น Phase 4 module ใหม่ → วางที่ `service/reverse-etl/` (ตาม WU-315 module_scope ใน EXECUTION_PLAN.md)

```
service/
  reverse-etl/
    executor.ts          ← PipelineExecutor หลัก
    scheduler.ts         ← cron schedule runner
    sourceReader.ts      ← collection scan + DW query
    transformEngine.ts   ← field mapping + SQL transform + custom fn
    checkpointer.ts      ← resume token + last record tracking
    adapters/
      snowflake.ts       ← PUT + COPY INTO
      bigquery.ts        ← batch load + streaming insert
      s3.ts              ← Parquet write
      webhook.ts         ← HTTP POST batches
    __tests__/
      executor.test.ts
      transform.test.ts
      adapters/
        snowflake.test.ts
        bigquery.test.ts
        webhook.test.ts

src/
  domain/
    ports/
      reverse-etl.ts     ← interfaces only

  app/
    api/
      reverse-etl/
        pipelines/
          route.ts       ← CRUD DataPipeline
          [id]/
            route.ts     ← get/update/delete
            run/
              route.ts   ← manual runOnce
            preview/
              route.ts   ← dry-run + sample output
        runs/
          route.ts       ← list PipelineRun history
    (protected)/
      admin/
        reverse-etl/
          page.tsx       ← pipeline management UI
          runs/
            page.tsx     ← run history + logs
```

---

## §3 Domain Model (Prisma)

> **Money representation**: ไม่มี amount field โดยตรงใน pipeline models; ถ้า payload มี amount ให้เก็บ `BigInt` (satang) ตาม WU-201 decision
> `tenantId` = `companyId` required ทุก model (row-level isolation)

### 3.1 DataPipeline

```prisma
model DataPipeline {
  id                  String        @id @default(auto()) @map("_id") @db.ObjectId
  tenantId            String        @db.ObjectId              // companyId
  name                String                                  // ชื่อ pipeline ที่มนุษย์อ่านได้
  description         String?
  sourceType          PipelineSourceType                      // COLLECTION | VIEW | CDC_STREAM | DW_QUERY
  sourceConfig        Json                                    // config ขึ้นกับ sourceType (ดู §3.4)
  destinationType     PipelineDestinationType                 // SNOWFLAKE | BIGQUERY | S3 | WEBHOOK
  destinationConfig   Json                                    // auth ref ใน secret manager + target config (ดู §3.5)
  mode                PipelineMode                            // FULL | INCREMENTAL | REVERSE
  schedule            String?                                 // cron expression "0 2 * * *" หรือ null (EVENT_DRIVEN)
  transformation      Json?                                   // field mappings array หรือ SQL string (ดู §7)
  enabled             Boolean       @default(true)
  lastRunAt           DateTime?
  lastRunStatus       PipelineRunStatus?
  piiRedactFields     Json?                                   // ["email","phone","nationalId"] — redact ก่อนส่ง
  retryPolicy         Json          @default("{\"maxAttempts\":3,\"backoffMs\":[5000,30000,120000]}")
  version             Int           @default(0)               // optimistic concurrency
  createdAt           DateTime      @default(now())
  updatedAt           DateTime      @updatedAt
  createdBy           String        @db.ObjectId
  updatedBy           String        @db.ObjectId

  runs                PipelineRun[]
  schemaMappings      SchemaMapping[]

  @@unique([tenantId, name])
  @@index([tenantId, enabled])
  @@index([tenantId, mode])
  @@index([lastRunStatus])
}

enum PipelineSourceType {
  COLLECTION      // full scan หรือ incremental บน MongoDB collection
  VIEW            // MongoDB aggregation pipeline ที่กำหนดล่วงหน้า
  CDC_STREAM      // subscribe WU-312 CDC event stream (incremental mode)
  DW_QUERY        // SELECT จาก destination DW (reverse direction)
}

enum PipelineDestinationType {
  SNOWFLAKE
  BIGQUERY
  DATABRICKS      // future — ดู §12
  S3              // MinIO-compatible
  WEBHOOK         // HTTP POST (HubSpot, Mailchimp, internal)
}

enum PipelineMode {
  FULL            // scheduled snapshot ทั้งหมด
  INCREMENTAL     // CDC event-driven (real-time หรือ near-real-time)
  REVERSE         // DW query → push to operational tools
}

enum PipelineRunStatus {
  RUNNING
  COMPLETED
  FAILED
  PARTIAL         // บางส่วนสำเร็จ — มี recordsFailed > 0
  CANCELLED
}
```

### 3.2 PipelineRun

```prisma
model PipelineRun {
  id                  String        @id @default(auto()) @map("_id") @db.ObjectId
  pipelineId          String        @db.ObjectId
  pipeline            DataPipeline  @relation(fields: [pipelineId], references: [id])
  tenantId            String        @db.ObjectId
  runId               String        @unique                   // UUID v4 — idempotency key
  triggeredBy         RunTrigger                              // SCHEDULE | MANUAL | CDC_EVENT | SYSTEM
  startedAt           DateTime
  completedAt         DateTime?
  recordsProcessed    BigInt        @default(0)
  recordsFailed       BigInt        @default(0)
  bytesTransferred    BigInt?                                 // optional — metric สำหรับ billing awareness
  durationMs          Int?
  checkpointToken     Json?                                   // resume token สำหรับ restart
  errorLog            String?                                 // truncate 2000 chars; no PII
  status              PipelineRunStatus @default(RUNNING)
  retryOf             String?       @db.ObjectId              // parent runId ถ้าเป็น retry
  createdAt           DateTime      @default(now())

  @@index([pipelineId, startedAt])
  @@index([tenantId, status])
  @@index([status, startedAt])                               // scheduler scan
}

enum RunTrigger {
  SCHEDULE
  MANUAL
  CDC_EVENT
  SYSTEM          // internal trigger เช่น backfill
}
```

### 3.3 SchemaMapping

```prisma
model SchemaMapping {
  id                  String        @id @default(auto()) @map("_id") @db.ObjectId
  pipelineId          String        @db.ObjectId
  pipeline            DataPipeline  @relation(fields: [pipelineId], references: [id])
  tenantId            String        @db.ObjectId
  sourceField         String                                  // dot-notation เช่น "customer.email"
  destinationField    String                                  // เช่น "customer_email"
  transformFn         String?                                 // "UPPER" | "LOWER" | "FORMAT_DATE:YYYY-MM-DD" | "REDACT" | null
  required            Boolean       @default(false)           // throw ถ้า source field ขาด
  defaultValue        String?                                 // ค่าเริ่มต้นถ้า source null
  ordinal             Int           @default(0)               // ลำดับ column ใน destination
  createdAt           DateTime      @default(now())
  updatedAt           DateTime      @updatedAt

  @@index([pipelineId])
  @@unique([pipelineId, destinationField])
}
```

### 3.4 sourceConfig JSON Schema (ตาม sourceType)

```typescript
// COLLECTION
interface CollectionSourceConfig {
  collection: string;           // "Invoice"
  filter?: Record<string, unknown>; // MongoDB query filter
  projection?: Record<string, 1 | 0>; // fields ที่ต้องการ
  batchSize?: number;           // default 500
  sortField?: string;           // default "_id" (for pagination)
}

// CDC_STREAM
interface CdcSourceConfig {
  collection: string;           // subscribe collection นี้ใน WU-312
  ops?: ("insert"|"update"|"delete"|"replace")[]; // default ["insert","update"]
  resumeFrom?: string;          // ISO timestamp — replay from
}

// DW_QUERY
interface DwQuerySourceConfig {
  connectionRef: string;        // secret manager key เช่น "secret/snowflake/prod"
  database: string;
  schema: string;
  query: string;                // SELECT SQL — ANSI standard (ดู §12 OQ-2)
  batchSize?: number;           // default 1000
}
```

### 3.5 destinationConfig JSON Schema (ตาม destinationType)

```typescript
// ⚠ VERIFY: อย่าเก็บ credentials โดยตรง — ใช้ secret manager reference เท่านั้น

// SNOWFLAKE
interface SnowflakeDestinationConfig {
  connectionRef: string;        // secret manager key "secret/snowflake/prod"
  account: string;              // "xy12345.us-east-1"
  database: string;
  schema: string;
  table: string;
  warehouse: string;
  role?: string;
  loadMode: "APPEND" | "MERGE" | "OVERWRITE";
  mergeKey?: string[];          // required ถ้า loadMode = MERGE เช่น ["id","tenantId"]
  stageName?: string;           // Snowflake stage ที่สร้างไว้แล้ว
}

// BIGQUERY
interface BigQueryDestinationConfig {
  connectionRef: string;        // secret manager key "secret/bigquery/prod"
  projectId: string;
  dataset: string;
  table: string;
  loadMode: "APPEND" | "MERGE" | "OVERWRITE";
  writeDisposition?: "WRITE_APPEND" | "WRITE_TRUNCATE" | "WRITE_EMPTY"; // BigQuery enum
  mergeKey?: string[];
  useLegacySql?: false;
}

// S3
interface S3DestinationConfig {
  connectionRef: string;        // secret manager key "secret/s3/prod"
  endpoint?: string;            // MinIO endpoint เช่น "http://minio:9000"
  bucket: string;
  keyPrefix: string;            // "erp-export/Invoice/"
  format: "PARQUET" | "JSONL" | "CSV";
  partitionBy?: string[];       // เช่น ["year", "month"] — partition columns
  compression?: "SNAPPY" | "GZIP" | "NONE"; // default SNAPPY for Parquet
}

// WEBHOOK
interface WebhookDestinationConfig {
  url: string;                  // POST endpoint
  headersRef?: string;          // secret manager key สำหรับ Authorization header
  batchSize?: number;           // records per request — default 100
  timeoutMs?: number;           // default 30_000
  hmacSecretRef?: string;       // secret manager key สำหรับ HMAC signing
}
```

---

## §4 Service Contracts (Ports)

```typescript
// src/domain/ports/reverse-etl.ts — interface เท่านั้น ห้าม import adapter

export interface CreatePipelineInput {
  tenantId: string;
  name: string;
  description?: string;
  sourceType: PipelineSourceType;
  sourceConfig: Record<string, unknown>;
  destinationType: PipelineDestinationType;
  destinationConfig: Record<string, unknown>; // credentials เป็น ref เท่านั้น
  mode: PipelineMode;
  schedule?: string;            // cron expression
  transformation?: PipelineTransformation;
  piiRedactFields?: string[];
  retryPolicy?: RetryPolicy;
}

export interface PipelineTransformation {
  type: "FIELD_MAPPING" | "SQL" | "CUSTOM_FN";
  mappings?: SchemaMappingInput[]; // ถ้า type = FIELD_MAPPING
  sql?: string;                  // ถ้า type = SQL (ANSI)
  customFnRef?: string;          // ถ้า type = CUSTOM_FN — ชื่อ registered function
}

export interface SchemaMappingInput {
  sourceField: string;
  destinationField: string;
  transformFn?: string;
  required?: boolean;
  defaultValue?: string;
}

export interface RetryPolicy {
  maxAttempts: number;           // default 3
  backoffMs: number[];           // per attempt delay เช่น [5000, 30000, 120000]
}

export interface PipelineResult {
  pipelineId: string;
  name: string;
  status: "created" | "updated" | "disabled";
}

export interface PipelineService {
  create(input: CreatePipelineInput, actorId: string): Promise<PipelineResult>;
  update(pipelineId: string, patch: Partial<CreatePipelineInput>, version: number, actorId: string): Promise<PipelineResult>;
  disable(pipelineId: string, tenantId: string, actorId: string): Promise<PipelineResult>;
  /** runOnce: trigger ทันที ไม่ผ่าน scheduler */
  runOnce(pipelineId: string, tenantId: string, actorId: string): Promise<{ runId: string }>;
  /** preview: dry-run ดึง sample 10 records + แสดง transformed output */
  preview(pipelineId: string, tenantId: string): Promise<PreviewResult>;
  getPipeline(pipelineId: string, tenantId: string): Promise<DataPipeline | null>;
  listPipelines(tenantId: string, filter?: PipelineFilter): Promise<DataPipeline[]>;
}

export interface PreviewResult {
  pipelineId: string;
  sampleRecords: Record<string, unknown>[];  // max 10 records, PII redacted
  destinationPreview: Record<string, unknown>[]; // after transformation
  schemaInferred: Record<string, string>;    // field → inferred type
  estimatedRecordCount?: number;
  warnings: string[];
}

export interface PipelineFilter {
  mode?: PipelineMode;
  enabled?: boolean;
  destinationType?: PipelineDestinationType;
}
```

```typescript
// PipelineExecutor — รัน 1 pipeline ต่อครั้ง; idempotent ผ่าน runId

export interface RunOptions {
  dryRun?: boolean;             // คำนวณ + transform แต่ไม่ write destination
  sinceTimestamp?: Date;        // override incremental checkpoint
  limitRecords?: number;        // cap สำหรับ test/preview
}

export interface PipelineExecutor {
  /** execute full run; manage checkpoint internally */
  run(pipelineId: string, runId: string, options?: RunOptions): Promise<PipelineRunSummary>;
  /** cancel a running pipeline gracefully */
  cancel(runId: string): Promise<void>;
  /** get current run status */
  getRunStatus(runId: string): Promise<PipelineRun | null>;
}

export interface PipelineRunSummary {
  runId: string;
  pipelineId: string;
  status: PipelineRunStatus;
  recordsProcessed: number;
  recordsFailed: number;
  durationMs: number;
  checkpointToken?: unknown;
  errors: { record: unknown; error: string }[]; // max 100 sample errors
}
```

```typescript
// DestinationAdapter — provider-specific write

export interface DestinationAdapter {
  /** write a batch of transformed records */
  write(records: Record<string, unknown>[], config: Record<string, unknown>): Promise<WriteResult>;
  /** test connectivity — ใช้ใน preview/health check */
  testConnection(config: Record<string, unknown>): Promise<{ ok: boolean; error?: string }>;
}

export interface WriteResult {
  recordsWritten: number;
  recordsFailed: number;
  errors: string[];
}
```

```typescript
// SourceReader — provider-specific read

export interface SourceReader {
  /**
   * read records from source
   * @param sinceTimestamp null = full scan; ระบุ = incremental
   * @returns async iterable หรือ batched array
   */
  read(
    config: Record<string, unknown>,
    sinceTimestamp?: Date
  ): AsyncGenerator<Record<string, unknown>[], void, undefined>;
}
```

---

## §5 Destination Adapters (v1)

### 5.1 Snowflake Adapter

```
service/reverse-etl/adapters/snowflake.ts

Flow (FULL / INCREMENTAL):
1. serialize records → JSON Lines (.jsonl) ใน memory (< 16MB batch)
2. PUT file to Snowflake internal stage (named stage สำหรับ COPY)
3. COPY INTO {table} FROM @{stage}/{file} FILE_FORMAT = (TYPE = JSON)
4. handle MERGE mode: COPY ไป temp table → MERGE INTO target table
5. บันทึก checkpoint token (last processed _id)
6. cleanup stage files หลังสำเร็จ
```

⚠ VERIFY: `snowflake-sdk` (npm: `snowflake-sdk`) — ตรวจสอบ CVE และ version ที่ active maintain ก่อน claim WU-315; ทางเลือกคือ REST API โดยตรงผ่าน `undici` (zero-dep) แต่ต้องจัดการ auth token เอง

| ข้อดี | ข้อควรระวัง |
|---|---|
| SQL bulk load เร็ว | Stage file management (cleanup ถ้า fail กลางคัน) |
| รองรับ MERGE (upsert) | Snowflake credential rotation ต้อง update secret manager |
| Transaction-safe | ⚠ VERIFY: Snowflake time-travel retention ≥ 1 วัน แนะนำเปิดไว้เพื่อ rollback |

### 5.2 BigQuery Adapter

```
service/reverse-etl/adapters/bigquery.ts

Flow (FULL):
1. serialize records → JSONL in memory
2. BigQuery Storage Write API (batch mode): createWriteStream → appendRows → finalizeWriteStream
3. หรือ bigquery.load() จาก GCS object (สำหรับ large batch > 100MB)

Flow (INCREMENTAL — streaming insert):
1. BigQuery insertAll() API → streaming buffer (near-real-time ใน BQ)
2. ⚠ VERIFY: streaming insert ไม่สามารถ DELETE/UPDATE โดยตรง — ใช้ MERGE ผ่าน scheduled query แทน
```

⚠ VERIFY: `@google-cloud/bigquery` (npm) — ตรวจสอบ CVE, stars (>1k ✅ official Google), maintenance status; BigQuery streaming insert มีค่า cost ต่อ row — ประเมิน billing impact ก่อน enable production

### 5.3 S3 / MinIO Adapter

```
service/reverse-etl/adapters/s3.ts

Flow:
1. serialize records → Parquet ผ่าน parquet writer
2. partition path: s3://{bucket}/{keyPrefix}/{year}/{month}/{day}/{runId}.parquet
3. upload via S3 PutObject (multipart สำหรับ > 5MB)
4. manifest file: {keyPrefix}/_manifest/{runId}.json (record count + schema)
```

⚠ VERIFY: Parquet writer library — `@dsnp/parquetjs` (fork ที่ maintain อยู่) หรือ `parquetjs-lite`; ตรวจสอบ stars + CVE; ทางเลือกคือ JSONL (ง่ายกว่า แต่ไม่ compress ดี) — recommend Parquet เพราะ BI tools รองรับดีกว่า

ข้อดีของ S3: ค่า storage ถูกที่สุด, BI agnostic (Athena / Spark / Metabase สามารถ query ได้), ไม่ต้องมี destination warehouse account

### 5.4 Webhook Adapter

```
service/reverse-etl/adapters/webhook.ts

Flow:
1. แบ่ง records เป็น batch ตาม batchSize (default 100)
2. POST {url} กับ Content-Type: application/json
3. Body: { tenantId, pipelineId, runId, records: [...], batchIndex, totalBatches }
4. HMAC-sign ถ้า hmacSecretRef ตั้งไว้ (pattern เดียวกับ CDC_STREAMING_SPEC §7.2)
5. retry ถ้า response ≠ 2xx ตาม retryPolicy
6. dead-letter: บันทึกใน PipelineRun.errorLog ถ้าเกิน maxAttempts
```

เหมาะสำหรับ: HubSpot Contact/Deal update, Mailchimp audience sync, internal microservice notification

### 5.5 Future Adapters (defer)

| Adapter | Trigger | Notes |
|---|---|---|
| Databricks | > 100k records/day sustained | Unity Catalog integration; ต้อง JDBC |
| Snowpipe | Snowflake high-volume real-time | Replace S3+COPY; ต้องมี Snowflake Enterprise |
| Kafka Topic | Multi-service fan-out | ต้องมี Kafka cluster; ดู WU-312 decision |

---

## §6 Source Reader (v1)

### 6.1 Collection Scan (FULL / INCREMENTAL)

```typescript
// service/reverse-etl/sourceReader.ts — collection scan

async function* readCollection(
  config: CollectionSourceConfig,
  sinceTimestamp?: Date
): AsyncGenerator<Record<string, unknown>[]> {
  // incremental: เพิ่ม filter { updatedAt: { $gt: sinceTimestamp } }
  // paginate โดยใช้ { _id: { $gt: lastId } } cursor pattern (ไม่ใช้ skip — MongoDB O(n))
  const filter = sinceTimestamp
    ? { ...config.filter, updatedAt: { $gt: sinceTimestamp } }
    : (config.filter ?? {});

  let lastId: string | undefined;
  while (true) {
    const query = lastId ? { ...filter, _id: { $gt: new ObjectId(lastId) } } : filter;
    const batch = await mongo.collection(config.collection)
      .find(query, { projection: config.projection })
      .sort({ _id: 1 })
      .limit(config.batchSize ?? 500)
      .toArray();

    if (batch.length === 0) break;
    yield batch;
    lastId = batch[batch.length - 1]._id.toString();
  }
}
```

**Idempotency**: Full scan ใช้ `_id`-based pagination → safe to restart; Incremental ใช้ `updatedAt` + stored checkpoint → resume without duplicates

### 6.2 CDC Stream (INCREMENTAL mode)

```typescript
// subscribe WU-312 CDC event spine — ไม่เปิด Change Stream ซ้ำ
// ลงทะเบียน EventSubscription ประเภท INTERNAL ใน WU-312

const subscription = await eventSubscriptionService.create({
  subscriberId: `reverse-etl-${pipelineId}`,
  deliveryType: "INTERNAL",
  eventFilter: { collections: [config.collection], ops: config.ops ?? ["insert","update"] },
  piiRedactFields: pipeline.piiRedactFields ?? [],
});

internalBus.subscribe(subscription.subscriberId, async (envelope: EventEnvelope) => {
  const transformed = await transformEngine.apply(envelope.after, pipeline.transformation);
  await destinationAdapter.write([transformed], pipeline.destinationConfig);
  await checkpointer.save(pipelineId, envelope.timestamp);
});
```

### 6.3 DW Query (REVERSE mode)

```typescript
// query จาก external DW — ใช้ สำหรับ reverse direction
async function* readDwQuery(
  config: DwQuerySourceConfig
): AsyncGenerator<Record<string, unknown>[]> {
  const conn = await getConnection(config.connectionRef);  // load credentials from secret manager
  // paginate with LIMIT/OFFSET หรือ keyset pagination ขึ้นกับ DW
  let offset = 0;
  const batchSize = config.batchSize ?? 1000;
  while (true) {
    const sql = `${config.query} LIMIT ${batchSize} OFFSET ${offset}`;
    const rows = await conn.query(sql);
    if (rows.length === 0) break;
    yield rows;
    offset += rows.length;
  }
}
```

⚠ VERIFY: SQL injection risk — `config.query` ต้องถูก validate ว่าเป็น read-only SELECT เท่านั้น ก่อน execute; ใช้ regex check `/^\s*SELECT\b/i` + ห้าม semicolon ซ้อน ก่อน implementation จริง

---

## §7 Transformation Layer

### 7.1 Field Mapping (JSON-based)

```typescript
// transformEngine.ts — ตัวอย่าง mapping config
const mappings: SchemaMappingInput[] = [
  { sourceField: "customer.email",   destinationField: "email",        transformFn: "LOWER" },
  { sourceField: "customer.name",    destinationField: "full_name" },
  { sourceField: "createdAt",        destinationField: "created_date", transformFn: "FORMAT_DATE:YYYY-MM-DD" },
  { sourceField: "totalAmount",      destinationField: "amount_thb",   transformFn: "BIGINT_TO_FLOAT_THB" },
  { sourceField: "customer.phone",   destinationField: "phone",        transformFn: "REDACT" },
];

// built-in transformFn ที่รองรับ
type BuiltinTransformFn =
  | "UPPER" | "LOWER" | "TRIM"
  | "FORMAT_DATE:YYYY-MM-DD" | "FORMAT_DATE:YYYY-MM-DDTHH:mm:ssZ"
  | "BIGINT_TO_FLOAT_THB"    // satang → float THB (÷ 100)
  | "REDACT"                 // ทำให้ value เป็น "[REDACTED]" (PII)
  | "TO_STRING" | "TO_INT" | "TO_FLOAT"
  | "NULL_TO_EMPTY";         // null → ""
```

### 7.2 SQL Transformation (Snapshot / Incremental)

```typescript
// สำหรับ transformation.type = "SQL"
// รัน ANSI SQL บน in-memory dataset (alasql หรือ native JS)
// ⚠ VERIFY: alasql เป็น library ขนาดเล็ก — ตรวจสอบ CVE + stars ก่อน adopt

const sql = `
  SELECT
    _id AS id,
    customer_name AS name,
    SUM(line_items.amount) / 100.0 AS total_thb
  FROM $data
  WHERE status = 'PAID'
  GROUP BY _id, customer_name
`;
const result = await transformEngine.runSql(sql, sourceRecords);
```

ข้อจำกัด SQL mode:
- รองรับเฉพาะ `SELECT`, `WHERE`, `GROUP BY`, `ORDER BY`, `JOIN` บน in-memory data
- ไม่รองรับ sub-query ซ้อนลึกเกิน 2 ระดับ
- record count สูงสุด 50,000 rows ต่อ batch (เกินนี้ใช้ Field Mapping แทน)

### 7.3 Custom Function Hook

```typescript
// สำหรับ transformation.type = "CUSTOM_FN"
// fn ต้องลงทะเบียนใน service/reverse-etl/customFns/index.ts ก่อน
// ห้าม dynamic require จาก user input — เฉพาะ registered functions เท่านั้น

const customFns: Record<string, (record: Record<string, unknown>) => Record<string, unknown>> = {
  "normalize-hubspot-contact": (r) => ({
    email: r.email,
    firstname: (r.name as string)?.split(" ")[0],
    lastname: (r.name as string)?.split(" ").slice(1).join(" "),
    company: r.companyName,
    kx_customer_id: r._id,
  }),
};
```

### 7.4 Schema Evolution

```typescript
// handler ใน executor.ts เมื่อพบ source field ใหม่
async function handleNewSourceField(
  pipelineId: string,
  newField: string,
  sample: unknown
): Promise<void> {
  // strategy ตาม pipeline config
  const pipeline = await getPipeline(pipelineId);
  if (pipeline.schemaEvolutionPolicy === "ALERT") {
    await alertService.notify("reverse-etl:schema-change", {
      pipelineId, newField, sample: sanitize(sample)
    });
    // skip field แต่ไม่ fail run
  } else if (pipeline.schemaEvolutionPolicy === "AUTO_ADD") {
    await addSchemaMappingAutomatic(pipelineId, newField);
  }
  // default: ALERT (safer — ดู §12 OQ-3)
}
```

เพิ่ม field `schemaEvolutionPolicy` ใน `DataPipeline`:

```prisma
// เพิ่มใน DataPipeline model
schemaEvolutionPolicy  SchemaEvolutionPolicy @default(ALERT)

enum SchemaEvolutionPolicy {
  ALERT       // แจ้งเตือน + skip field ใหม่ (default — safe)
  AUTO_ADD    // เพิ่ม column ใน destination อัตโนมัติ (risky)
  STRICT      // fail run ถ้าพบ field ที่ไม่อยู่ใน SchemaMapping
}
```

---

## §8 Resilience

### 8.1 Checkpointing

```typescript
// service/reverse-etl/checkpointer.ts

interface CheckpointState {
  pipelineId: string;
  runId: string;
  lastRecordId?: string;        // สำหรับ COLLECTION scan (_id)
  lastTimestamp?: Date;         // สำหรับ INCREMENTAL (updatedAt)
  lastDwOffset?: number;        // สำหรับ DW_QUERY (offset)
  batchesCompleted: number;
  recordsProcessed: number;
}

// บันทึกทุก batch สำเร็จ
await prisma.pipelineRun.update({
  where: { runId },
  data: {
    checkpointToken: checkpoint,
    recordsProcessed: checkpoint.recordsProcessed,
  }
});

// เมื่อ restart: อ่าน checkpointToken จาก PipelineRun → resume จากจุดนั้น
const lastRun = await prisma.pipelineRun.findFirst({
  where: { pipelineId, status: { in: ["FAILED", "PARTIAL"] } },
  orderBy: { startedAt: "desc" },
});
if (lastRun?.checkpointToken) {
  options.resumeFrom = lastRun.checkpointToken as CheckpointState;
}
```

### 8.2 Retry Policy

```typescript
// retry per-batch (ไม่ใช่ per-record) เพื่อประสิทธิภาพ
// per-record retry เฉพาะ destination ที่รองรับ partial success (เช่น BigQuery insertAll)

async function writeBatchWithRetry(
  adapter: DestinationAdapter,
  records: Record<string, unknown>[],
  config: Record<string, unknown>,
  policy: RetryPolicy
): Promise<WriteResult> {
  let lastError: Error | undefined;
  for (let attempt = 0; attempt < policy.maxAttempts; attempt++) {
    try {
      return await adapter.write(records, config);
    } catch (err) {
      lastError = err as Error;
      if (attempt < policy.maxAttempts - 1) {
        await sleep(policy.backoffMs[attempt] ?? 120_000);
      }
    }
  }
  // dead-letter: บันทึก errorLog ใน PipelineRun
  throw new PipelineRetryExhaustedError(`Batch failed after ${policy.maxAttempts} attempts`, lastError);
}
```

Dead-letter: record ที่ fail เกิน maxAttempts → เก็บใน `PipelineRun.errorLog` (sample max 100 records) + alert

### 8.3 Backpressure

```typescript
// bounded concurrency: ไม่รัน > 3 pipelines พร้อมกันต่อ tenant
const MAX_CONCURRENT_PER_TENANT = 3;
const BATCH_QUEUE_MAX = 50; // batches in-flight max

// ถ้า destination ช้า → backpressure ด้วย async semaphore
const sem = new Semaphore(BATCH_QUEUE_MAX);
for await (const batch of sourceReader.read(config)) {
  await sem.acquire();
  writeBatchWithRetry(adapter, batch, destConfig, retryPolicy)
    .finally(() => sem.release());
}
```

### 8.4 Monitoring + Alerting

| เงื่อนไข | Action |
|---|---|
| `recordsFailed / recordsProcessed > 1%` | Alert `reverse-etl:high-failure-rate` |
| Pipeline ไม่มีความเคลื่อนไหว > 1 ชั่วโมง (status = RUNNING) | Alert `reverse-etl:stalled` |
| DLQ depth ต่อ pipeline > 10,000 records | Alert `reverse-etl:dlq-overflow` |
| Destination connection test fail ก่อน run | Fail fast + alert ก่อนเริ่ม |

Health endpoint: `GET /api/reverse-etl/pipelines/{id}/health`
```json
{
  "pipelineId": "...",
  "lastRunAt": "2026-05-16T02:00:00Z",
  "lastRunStatus": "COMPLETED",
  "recordsProcessed": 125000,
  "recordsFailed": 0,
  "destinationReachable": true
}
```

---

## §9 RBAC + Security

### 9.1 Permissions

เพิ่มใน `service/rbac/rbacService.ts`:

```typescript
// เพิ่ม rules (ปัจจุบัน 19 rules ใน status.json)
{ resource: "DataPipeline", action: "admin",    roles: ["DATAPIPELINE_ADMIN", "SYS_ADMIN"] },
{ resource: "DataPipeline", action: "operate",  roles: ["DATAPIPELINE_OPERATOR", "DATAPIPELINE_ADMIN"] },
{ resource: "DataPipeline", action: "read",     roles: ["DATAPIPELINE_VIEWER", "DATAPIPELINE_OPERATOR", "DATAPIPELINE_ADMIN", "AUDITOR"] },
```

| Permission | Role | สิทธิ์ |
|---|---|---|
| `datapipeline:admin` | DATAPIPELINE_ADMIN, SYS_ADMIN | create / edit / delete pipeline + view all logs |
| `datapipeline:operate` | DATAPIPELINE_OPERATOR, DATAPIPELINE_ADMIN | runOnce + view logs + retry failed run |
| `datapipeline:read` | DATAPIPELINE_VIEWER + ทุก role ด้านบน + AUDITOR | ดู pipeline status + run history (read-only) |

### 9.2 PII Redaction

PII redaction บังคับ **ก่อน write destination** — ไม่ใช่ที่ destination:

```typescript
// service/reverse-etl/piiRedactor.ts
// reuse pattern จาก CDC_STREAMING_SPEC §7.3

export function redactPiiFields(
  record: Record<string, unknown>,
  fields: string[]    // dot-notation เช่น ["customer.email", "phone"]
): Record<string, unknown> {
  const result = structuredClone(record);
  for (const field of fields) {
    setNestedValue(result, field, "[REDACTED]");
  }
  return result;
}
```

ทุก pipeline ที่มี `piiRedactFields` ตั้งไว้ → redact ทุก batch ก่อน `adapter.write()`; PDPA: ห้าม export `nationalId`, `fullMedicalRecord`, `biometricData` ออก pipeline โดยไม่มี consent record

### 9.3 Credential Management

```
❌ ห้ามเก็บ credentials ใน DataPipeline.destinationConfig โดยตรง
✅ เก็บเฉพาะ secret manager reference key เช่น "secret/snowflake/prod"

ตัวอย่าง secret manager ref resolution:
const creds = await secretManager.get(config.connectionRef);
// → { account: "...", user: "...", password: "...", privateKey: "..." }
```

RotateCredential: เมื่อ rotate → update secret manager; pipeline ไม่ต้องแก้ (ref ยังเดิม)

### 9.4 Audit Log

ทุก pipeline run → `auditWrite()` ตาม MASTER §2.4:

| Event | Trigger | Fields |
|---|---|---|
| `PIPELINE_CREATED` | PipelineService.create | pipelineId, name, mode, destinationType, actorId |
| `PIPELINE_UPDATED` | PipelineService.update | pipelineId, diff (before/after), actorId |
| `PIPELINE_DISABLED` | PipelineService.disable | pipelineId, reason, actorId |
| `PIPELINE_RUN_STARTED` | PipelineExecutor.run | runId, pipelineId, trigger, actorId |
| `PIPELINE_RUN_COMPLETED` | run สำเร็จ | runId, recordsProcessed, durationMs |
| `PIPELINE_RUN_FAILED` | run ล้มเหลว | runId, errorSummary (ไม่รวม PII) |
| `DATA_EXPORTED` | ทุก batch write | runId, destinationType, recordCount, piiRedactFields |

---

## §10 Tests

### 10.1 Unit Tests

```typescript
// service/reverse-etl/__tests__/transform.test.ts
describe("TransformEngine", () => {
  it("LOWER transform: email → lowercase", () => {
    const result = applyTransform("Test@Example.COM", "LOWER");
    expect(result).toBe("test@example.com");
  });

  it("FORMAT_DATE: ISO → YYYY-MM-DD", () => {
    const result = applyTransform(new Date("2026-05-16T10:30:00Z"), "FORMAT_DATE:YYYY-MM-DD");
    expect(result).toBe("2026-05-16");
  });

  it("BIGINT_TO_FLOAT_THB: 150050n satang → 1500.50 THB", () => {
    const result = applyTransform(150050n, "BIGINT_TO_FLOAT_THB");
    expect(result).toBe(1500.50);
  });

  it("REDACT: replaces any value with [REDACTED]", () => {
    expect(applyTransform("sensitive@email.com", "REDACT")).toBe("[REDACTED]");
    expect(applyTransform(123456789, "REDACT")).toBe("[REDACTED]");
  });

  it("field mapping: rename sourceField → destinationField", () => {
    const record = { "customer.email": "test@example.com", amount: 100050n };
    const mappings: SchemaMappingInput[] = [
      { sourceField: "customer.email", destinationField: "email" },
      { sourceField: "amount", destinationField: "amount_thb", transformFn: "BIGINT_TO_FLOAT_THB" },
    ];
    const result = applyMappings(record, mappings);
    expect(result).toEqual({ email: "test@example.com", amount_thb: 1000.50 });
  });

  it("STRICT policy: unknown field causes run failure", async () => {
    const pipeline = makePipeline({ schemaEvolutionPolicy: "STRICT" });
    const record = { unknownNewField: "value", ...knownFields };
    await expect(transformEngine.apply(record, pipeline)).rejects.toThrow("UnknownFieldError");
  });

  it("ALERT policy: unknown field → warning, run continues", async () => {
    const pipeline = makePipeline({ schemaEvolutionPolicy: "ALERT" });
    const record = { unknownNewField: "value", ...knownFields };
    const result = await transformEngine.apply(record, pipeline);
    expect(result.unknownNewField).toBeUndefined();  // skipped
    expect(alertSpy).toHaveBeenCalledWith("reverse-etl:schema-change", expect.objectContaining({ newField: "unknownNewField" }));
  });
});
```

### 10.2 Integration Test — Full Snapshot (Snowflake)

```
Scenario: Full snapshot 10k records → Snowflake → verify count match

1. Seed MongoDB: 10,000 Invoice documents (tenantId = test-tenant-1)
2. Create pipeline: mode=FULL, source=COLLECTION("Invoice"), dest=SNOWFLAKE
3. PipelineService.runOnce(pipelineId)
   → PipelineExecutor.run() → paginate 500/batch → 20 batches
   → SnowflakeAdapter.write() → PUT + COPY INTO
4. Query Snowflake: SELECT COUNT(*) FROM {table} WHERE tenant_id = 'test-tenant-1'
5. expect(count).toBe(10000)
6. Verify: PipelineRun.recordsProcessed = 10000, recordsFailed = 0, status = COMPLETED
```

### 10.3 Integration Test — Incremental CDC

```
Scenario: 100 mutations → CDC → Snowflake → within 5 min p95

1. pipeline: mode=INCREMENTAL, source=CDC_STREAM("Invoice"), dest=SNOWFLAKE
2. Start pipeline executor (subscribe to WU-312 internal bus)
3. Perform 100 Invoice mutations (insert/update mix) in MongoDB
4. t0 = now()
5. Wait until PipelineRun.recordsProcessed >= 100
6. t1 = now()
7. expect(t1 - t0).toBeLessThan(5 * 60 * 1000)  // < 5 min p95
8. Verify Snowflake rows match MongoDB source (spot check 10 records)
```

### 10.4 Integration Test — Reverse ETL

```
Scenario: DW query → 50 customer segments → webhook → HubSpot mock → verify delivery

1. Seed Snowflake test dataset: 50 customer segment rows
2. Create pipeline: mode=REVERSE, source=DW_QUERY(SELECT...), dest=WEBHOOK(mockHubSpot.url)
3. PipelineService.runOnce(pipelineId)
4. mockHubSpot.waitForRequests(expectedBatches: 1)  // 50 records / batchSize 100 = 1 batch
5. verify: mockHubSpot.receivedRecords.length === 50
6. verify: all records have PII redacted (email = "[REDACTED]" if piiRedactFields = ["email"])
7. verify: HMAC signature valid on each request
```

### 10.5 Failure Recovery Test

```
Scenario: Kill executor mid-run → restart → resume from checkpoint

1. Create pipeline: mode=FULL, source=COLLECTION("PurchaseOrder"), dest=S3
   (PurchaseOrder = 5,000 records; batchSize = 500 → 10 batches)
2. Start run; let it complete 5 batches (2,500 records)
3. Kill executor (simulate crash: throw AbortError)
4. PipelineRun.status = FAILED, checkpointToken = { lastRecordId: "...", batchesCompleted: 5 }
5. Restart: PipelineExecutor.run(pipelineId, newRunId) → reads checkpoint → resumes from batch 6
6. After completion: PipelineRun.recordsProcessed = 5,000 (total across both runs)
7. S3: verify total file count = 10 batches; no duplicate records
```

---

## §11 Acceptance Criteria (WU-315)

### 11.1 Functional (จาก EXECUTION_PLAN.md WU-315)

☐ Export ไป Snowflake: pipeline FULL + INCREMENTAL → ตาราง Snowflake สำเร็จ<br>
☐ Export ไป BigQuery: pipeline FULL → BigQuery table สำเร็จ<br>
☐ Export ไป S3/MinIO: pipeline FULL → Parquet files สำเร็จ<br>
☐ Reverse ETL ไป CRM / Marketing: pipeline REVERSE → DW query → Webhook delivery (HubSpot / Mailchimp mock)<br>
☐ Schema sync: SchemaMapping CRUD + transformFn apply ถูกต้อง<br>
☐ PII redaction ทำงานก่อน export ทุก batch (field `[REDACTED]` ใน destination)

### 11.2 Technical (เพิ่มเติม)

☐ Full snapshot 1,000,000 records สำเร็จภายใน 1 ชั่วโมง (target throughput ≥ 17k records/min)<br>
☐ Incremental latency < 5 นาที p95 (นับจาก CDC event emit จนถึง record ปรากฏใน destination)<br>
☐ Zero data loss on executor restart: checkpoint resume ครบถ้วน ไม่มี duplicate และไม่มี gap<br>
☐ Credentials ไม่ปรากฏใน log / error message / API response ใด ๆ<br>
☐ SQL injection guard: DW_QUERY source ตรวจ SELECT-only ก่อน execute<br>
☐ RBAC: `datapipeline:admin` เท่านั้นที่ create/delete pipeline<br>
☐ Audit log ครบทุก event ตาม §9.4<br>
☐ Alert ทำงาน: failure > 1%, stall > 1h, DLQ > 10k<br>
☐ `npm run typecheck` pass (ไม่มี error ใหม่)<br>
☐ Unit tests + integration tests ใน §10 ทุก scenario pass

---

## §12 Open Questions

| # | คำถาม | แนวทาง v1 | defer |
|---|---|---|---|
| OQ-1 | Default destination: Snowflake vs BigQuery | **defer customer choice** — ทั้งสองรองรับ; SMB มักเลือก BigQuery (cheaper entry); Enterprise ไทยนิยม Snowflake; pipeline config-driven | N/A |
| OQ-2 | SQL dialect: ANSI vs vendor-specific | **แนะนำ ANSI** สำหรับ transformation SQL — portable ข้ามทุก destination; vendor extension เพิ่มได้ภายหลังใน adapter | vendor-specific extension v2 |
| OQ-3 | Schema evolution policy default | **แนะนำ ALERT** (ไม่ AUTO_ADD) — safe default; auto-add อาจสร้าง columns ขยะใน DW ถ้า source มี noise field | AUTO_ADD เป็น opt-in per pipeline |
| OQ-4 | Build in-house vs Airbyte/Fivetran SDK | **แนะนำ in-house adapter** — หลีกเลี่ยง lock-in, simpler สำหรับ scale ปัจจุบัน, control PII redaction logic เอง | Airbyte SDK ถ้า connector count > 20 |
| OQ-5 | Reverse ETL trigger: scheduled vs event-triggered | **แนะนำ scheduled v1** — predictable, ง่าย debug; event-triggered เมื่อต้องการ near-real-time sync กลับ | event-triggered v2 (subscribe DW notification) |
| OQ-6 | Parquet writer library | ⚠ VERIFY: `@dsnp/parquetjs` vs `parquetjs-lite` vs custom JSONL — ตรวจ CVE + stars ก่อน claim | JSONL fallback ถ้า parquet library ไม่ผ่าน CVE check |
| OQ-7 | Full snapshot 1M records throughput | ⚠ VERIFY: ต้องวัด latency บน production MongoDB (pagination overhead + Snowflake COPY speed) — target 1h อาจต้องปรับถ้า network/DW bottleneck | parallel batch upload ถ้าต้องการ < 30min |
| OQ-8 | WU-313 LLM PII layer alignment | ⚠ VERIFY: `piiRedactFields` format ใน pipeline config ควร align กับ WU-313 LLM Adapter PII layer — ตรวจ spec WU-313 ก่อน implement เพื่อใช้ interface ร่วมกัน | shared PII config schema v2 |

---

## §13 Integration Points

### 13.1 WU-312 CDC (upstream — primary source)

- Incremental pipeline subscribe WU-312 `EventSubscription` ประเภท INTERNAL
- `piiRedactFields` ของ pipeline ต้องระบุซ้ำ (ไม่ inherit จาก CDC subscription) — defense-in-depth
- Incremental latency budget: CDC emit → executor transform → destination write รวม < 5 min p95

### 13.2 WU-301 BI (Metabase)

- Pipeline FULL/INCREMENTAL export ไป DW ที่ Metabase ต่อ
- **Schema sync requirement**: เมื่อเพิ่ม column ใน destination → แจ้ง BI team อัปเดต dashboard filter (ALERT policy ช่วย)
- BI query อาจช้าลงถ้า INCREMENTAL pipeline ทำ MERGE บน large table — partition strategy ตาม §5.1

### 13.3 WU-303 Forecast

- Forecast module อาจ consume DW data เพื่อ feature engineering
- Pipeline อาจสร้าง feature tables แยก (เช่น `erp_features.monthly_sales`) ใน DW สำหรับ WU-303
- WU-303 prediction results → push กลับมา ERP ผ่าน Webhook adapter (reverse direction)

### 13.4 WU-307 / WU-313 LLM Adapter

- ML predictions จาก WU-303/313 → pipeline REVERSE mode push กลับมา ERP operational DB
- ⚠ VERIFY: align `piiRedactFields` format กับ WU-313 PII layer (OQ-8)

### 13.5 Directory Layout สรุป

```
service/
  reverse-etl/
    executor.ts
    scheduler.ts
    sourceReader.ts
    transformEngine.ts
    piiRedactor.ts           ← reuse pattern จาก service/event-stream/piiRedactor.ts
    checkpointer.ts
    adapters/
      snowflake.ts
      bigquery.ts
      s3.ts
      webhook.ts
    customFns/
      index.ts               ← registered custom transform functions
    __tests__/
      executor.test.ts
      transform.test.ts
      adapters/
        snowflake.test.ts
        bigquery.test.ts
        s3.test.ts
        webhook.test.ts

src/
  domain/
    ports/
      reverse-etl.ts         ← interfaces: PipelineService, PipelineExecutor,
                                            DestinationAdapter, SourceReader

  app/
    api/
      reverse-etl/
        pipelines/
          route.ts           ← GET list, POST create
          [id]/
            route.ts         ← GET, PATCH, DELETE
            run/
              route.ts       ← POST runOnce
            preview/
              route.ts       ← POST preview
            health/
              route.ts       ← GET health + last run status
        runs/
          route.ts           ← GET run history (pagination)
          [runId]/
            route.ts         ← GET single run + errorLog
    (protected)/
      admin/
        reverse-etl/
          page.tsx           ← pipeline list + status dashboard
          [id]/
            page.tsx         ← pipeline detail + run history
          runs/
            page.tsx         ← all runs across pipelines
```

---

## §14 ลำดับงานถัดไป (เมื่อ WU-315 เริ่ม)

1. **Claim WU-315** ด้วย `npx tsx scripts/claim.ts acquire WU-315 --owner=<you>` → commit (ห้ามทำก่อน WU-312 + WU-301 done)
2. Verify libraries ก่อน implement (§5.1 snowflake-sdk CVE, §5.3 parquet library, §5.2 bigquery CVE)
3. เพิ่ม Prisma models (§3) → รอ user confirm ก่อน `prisma db push` (🔴 DB op)
4. สร้าง port interface `src/domain/ports/reverse-etl.ts`
5. Implement `service/reverse-etl/sourceReader.ts` + `checkpointer.ts`
6. Implement adapters ทีละตัว: S3 (เรียบง่ายที่สุด) → Webhook → BigQuery → Snowflake
7. Implement `transformEngine.ts` + unit tests §10.1
8. Implement `executor.ts` + `scheduler.ts`
9. เพิ่ม RBAC rules ใน `service/rbac/rbacService.ts`
10. สร้าง API routes + UI pages
11. รัน integration tests §10.2–10.5 ทั้งหมด → `npm run typecheck` + `npm test`
12. Log ผลใน `docs/reports/WORKLOG.md` + evidence ที่ `docs/reports/evidence/reverse-etl/2026-XX/`
13. อัปเดต `MODULE_ROADMAP.th.md` + รัน `npm run status:refresh`

---

## Footer

- **Version**: v1.0.0
- **Date**: 2026-05-16
- **Status**: draft (review pending)
- **Source**: `docs/reports/research/2026-05-15-erp-market-deep-dive.th.md` §4.2.6 (Data Mesh / Reverse ETL trend) + WU-315 acceptance criteria
- **Confidence**: HIGH (pipeline architecture + CDC integration) | MEDIUM (vendor-specific destination quirks) | LOW (schema evolution edge cases)
- **Cross-refs**:
  - [CDC_STREAMING_SPEC](./CDC_STREAMING_SPEC.th.md) — WU-312 (primary event source)
  - [FIXED_ASSET_SPEC](./FIXED_ASSET_SPEC.th.md) — format reference
  - [POS_SPEC](./POS_SPEC.th.md) — format reference
- **Owner**: TBD (WU-315)
- **Do NOT implement until WU-312 + WU-301 done AND WU-315 claimed via `scripts/claim.ts acquire`**
