# REALTIME_STREAM_DATA_VALIDATION.md

Version: v1.0\
Last updated: 2025-10-19\
Author: KHYBRID ERP Architecture Lab

------------------------------------------------------------------------

## 🧩 Prompt Module: REALTIME_STREAM_DATA_VALIDATION

### 🔹 วัตถุประสงค์

ออกแบบระบบป้องกันข้อมูลเพี้ยน (Data Skew / Data Drift)
สำหรับสตรีมธุรกรรมแบบเรียลไทม์ใน ERP หลายสาขา\
โดยใช้หลัก Event-time, Outbox Pattern, Idempotency และการซิงค์มิติแบบ
SCD Type 2

------------------------------------------------------------------------

## 🔸 Core Idea

1.  รองรับข้อมูลจากหลายสาขา ที่อาจมาช้า / สลับลำดับ
    โดยไม่ทำให้ยอดรวมเพี้ยน\
2.  กันข้อมูลซ้ำระหว่างการ retry หรือ re-send\
3.  ตรวจสอบให้ธุรกรรมใช้กติกาที่ถูกต้อง ณ เวลานั้นจริง (เช่น
    ราคาหรือภาษี ณ เวลาขาย)

------------------------------------------------------------------------

## 🔹 กรอบการทำงาน

### 1. Event-time + Watermarks

-   ใช้ event-time แทน ingestion-time\
-   กำหนด watermark เพื่อระบุว่า "เห็นเหตุการณ์ถึงเวลา X แล้ว"\
-   ตั้งค่า allowed lateness และ replay window ตาม SLA ของแต่ละสาขา

``` scala
val stream = env
  .fromKafka(...)
  .assignTimestampsAndWatermarks(
    WatermarkStrategy.forBoundedOutOfOrderness(Duration.ofMinutes(15))
      .withTimestampAssigner((e: Event, _) => e.eventTime)
  )

stream
  .keyBy(_.branchId)
  .window(TumblingEventTimeWindows.of(Time.hours(1)))
  .allowedLateness(Time.hours(2))
  .reduce(aggFn, winFn)
```

------------------------------------------------------------------------

### 2. Outbox Pattern + Idempotency

#### 🔸 Concept

-   เขียนธุรกรรมลง OUTBOX ใน transaction เดียวกับ OLTP\
-   ใช้คีย์เฉพาะ (`order_id`, `movement_id`, `event_seq`) เป็น
    idempotency key\
-   Consumer ต้องตรวจซ้ำก่อนเขียน เพื่อกัน duplication

``` sql
CREATE TABLE outbox (
  id UUID PRIMARY KEY,
  aggregate TEXT,
  aggregate_id TEXT,
  event_type TEXT,
  event_seq BIGINT,
  payload JSONB,
  occurred_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ NULL
);

CREATE UNIQUE INDEX ux_outbox_dedup
  ON outbox(aggregate, aggregate_id, event_seq);
```

------------------------------------------------------------------------

### 3. SCD Type 2 Dimensions

เก็บเวอร์ชันราคาหรือกฎธุรกิจพร้อมช่วงเวลา `valid_from`--`valid_to`\
แล้ว join กับ event ตามเวลาที่เกิดขึ้นจริง

``` sql
CREATE TABLE dim_product_price_scd2 (
  product_id TEXT,
  pack_code TEXT,
  price NUMERIC,
  cost NUMERIC,
  valid_from TIMESTAMPTZ,
  valid_to TIMESTAMPTZ,
  is_current BOOLEAN,
  PRIMARY KEY (product_id, pack_code, valid_from)
);

SELECT s.order_id, s.event_time, s.qty,
       d.price, s.qty * d.price AS revenue
FROM sales_stream AS s
JOIN dim_product_price_scd2 FOR SYSTEM_TIME AS OF s.event_time AS d
  ON s.product_id = d.product_id
 AND s.pack_code  = d.pack_code;
```

------------------------------------------------------------------------

### 4. Monitoring & SLA Configuration

-   allowed_lateness = 2h\
-   replay_window = 24h\
-   SLA inbound per branch (configurable)\
-   Data quality rules: quantity ≥ 0, valid currency\
-   Observability metrics: late_ratio, dedup_hits, watermark_delay

------------------------------------------------------------------------

### 5. สถาปัตยกรรมรวม

``` text
[ERP OLTP] → [Outbox Table] → [Kafka Topic]
     ↓                 ↓
 [Relay Service]     [Flink/Spark Stream]
     ↓                 ↓
 [Exactly-Once Sink / Upsert] → [Warehouse / Analytics]
                             ↓
                     [Temporal Dimension (SCD2)]
```

------------------------------------------------------------------------

### ✅ Checklist

  หมวด          รายการตรวจสอบ                      สถานะ
  ------------- ---------------------------------- -------
  Event-time    ใช้ timestamp จาก event จริง       ☐
  Watermark     ตั้งค่า allowed lateness ตาม SLA   ☐
  Outbox        เขียนใน transaction เดียว          ☐
  Idempotency   มี unique key ป้องกันซ้ำ           ☐
  SCD2          มี valid_from/valid_to             ☐
  Monitoring    late ratio / watermark delay       ☐

------------------------------------------------------------------------

### 📘 ใช้ร่วมกับ Module

-   `OUTBOX_PATTERN`
-   `RETRY_POLICY_FULL_JITTER`
-   `REALTIME_ANALYTICS_ARCH`
-   `FORECASTING_ANALYTICS`

------------------------------------------------------------------------

### 💡 ประโยชน์

-   ป้องกันข้อมูลเพี้ยนจากการมาช้า/ซ้ำซ้อน\
-   ทำให้รายงานยอดขาย/สต็อกแม่นยำ\
-   ช่วยให้การพยากรณ์และแนะนำสินค้าไม่เพี้ยนจากความหน่วง

------------------------------------------------------------------------

**PROMPT_VERSION:** v1.0\
**STATUS:** ✅ Ready for inclusion in `master prompt`
