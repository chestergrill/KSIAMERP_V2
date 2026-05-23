# PROMPT MODULE --- Grace Window + Versioned Features (v1)

## 1. Objective

เพิ่มแนวคิด "Grace Window" และ "Versioned Features"
เพื่อรองรับข้อมูลที่มาช้า (Late Events) ในระบบ ERP/AI แบบเรียลไทม์
ให้สามารถพยากรณ์และวิเคราะห์ได้แม่นยำโดยไม่ต้องรีเทรนโมเดล

------------------------------------------------------------------------

## 2. Core Concept

### 🔹 Grace Window (24--72 ชั่วโมง)

กำหนดช่วงเวลาผ่อนผันสำหรับข้อมูลที่มาช้า เช่น จาก POS หรือ OMS
เพื่อให้ระบบสามารถอัปเดตย้อนหลังได้โดยไม่กระทบต่อข้อมูลเรียลไทม์

### 🔹 Versioned Features

สร้างชุดข้อมูล (Feature Set) หลายเวอร์ชัน เช่น - `t0` → ข้อมูลสด
(ยังไม่สมบูรณ์) - `t1d` → ข้อมูลหลังปรับย้อนหลัง 1 วัน - `t2d` →
ข้อมูลสมบูรณ์หลัง 2 วัน

Forecast / Dashboard / AI Service
สามารถเลือกอ่านเวอร์ชันที่เหมาะสมตามกรณีใช้งาน

------------------------------------------------------------------------

## 3. Example Implementation

### 📘 Database Schema

``` sql
CREATE TABLE sales_event (
    event_id UUID PRIMARY KEY,
    event_time TIMESTAMP,
    ingest_time TIMESTAMP,
    source VARCHAR(20),
    amount DECIMAL(10,2),
    store_id VARCHAR(20)
);

CREATE TABLE sales_agg_versioned (
    store_id VARCHAR(20),
    agg_date DATE,
    version_tag VARCHAR(10),
    total_sales DECIMAL(12,2),
    updated_at TIMESTAMP,
    PRIMARY KEY (store_id, agg_date, version_tag)
);
```

### ⚙️ Data Flow

    POS / OMS → Ingest Bus → sales_event (grace window 72h)
    → backfill job → sales_agg_versioned (t0, t1d, t2d)
    → Forecast / BI Dashboard

### 🕐 Backfill Job

``` sql
INSERT INTO sales_agg_versioned (store_id, agg_date, version_tag, total_sales, updated_at)
SELECT 
    store_id,
    DATE(event_time),
    't1d',
    SUM(amount),
    NOW()
FROM sales_event
WHERE event_time >= NOW() - INTERVAL '3 days'
GROUP BY store_id, DATE(event_time)
ON CONFLICT (store_id, agg_date, version_tag)
DO UPDATE SET total_sales = EXCLUDED.total_sales, updated_at = NOW();
```

------------------------------------------------------------------------

## 4. Usage in Forecast API

``` typescript
const version = process.env.FEATURE_VERSION || 't0';
const rows = await db.query(`
  SELECT * FROM sales_agg_versioned 
  WHERE version_tag = $1
  ORDER BY agg_date DESC
`, [version]);
```

-   Realtime dashboard → `t0`
-   Daily analytics / retraining → `t1d` / `t2d`

------------------------------------------------------------------------

## 5. Monitoring Late Data

``` sql
SELECT source,
       COUNT(*) FILTER (WHERE ingest_time - event_time > INTERVAL '24 hours') AS late_1d,
       COUNT(*) FILTER (WHERE ingest_time - event_time > INTERVAL '72 hours') AS late_3d
FROM sales_event
GROUP BY source;
```

------------------------------------------------------------------------

## 6. Benefits

✅ ลด error จากข้อมูลมาช้า\
✅ ไม่ต้องรีเทรนโมเดลทุกครั้ง\
✅ เพิ่มความแม่นยำของรายงานและพยากรณ์\
✅ แยกความเร็วและความแม่นยำออกจากกันได้ชัดเจน

------------------------------------------------------------------------

**Prompt Version:** v1\
**Author:** KHYBRID ERP / AI Forecasting Module\
**File:** `docs/prompts/subprompts/REALTIME_GRACE_WINDOW.md`
