# Prompt: Real-time Replenishment AI Pipeline

**Version:** v1.0\
**Category:** AI + ERP Integration\
**Module:** FORECASTING_ANALYTICS / INVENTORY_INTELLIGENCE

------------------------------------------------------------------------

## 🎯 Objective

ออกแบบ pipeline สำหรับ AI ที่แจ้งเตือนการเติมสินค้าแบบเรียลไทม์
(Real-time Replenishment Alert)\
โดยผูกกับ ERP ให้ระบบสามารถแปลงคำแนะนำเป็นการกระทำจริง เช่น
สร้างใบสั่งซื้ออัตโนมัติ

------------------------------------------------------------------------

## 🔁 Pipeline Overview

  ----------------------------------------------------------------------------------------------------------------
  Stage        Component       Latency Budget       Example Data                                      Tool
  ------------ --------------- -------------------- ------------------------------------------------- ------------
  Ingest       Kafka / PubSub  ≤ 100 ms             `{store: "BKK01", item: "ALT-S12-005", qty: 2}`   REST / MQTT
               (Event Bus)                                                                            

  Transform    Stream          ≤ 200 ms             enrich master data                                Spark
               Processor                                                                              Streaming

  Aggregate    Sliding Window  ≤ 300 ms             sales_velocity_1h                                 SQL Window
               (15 min)                                                                               

  Feature      Online +        ≤ 15 ms read         stock_cover_days                                  Redis /
  Store        Offline                                                                                Parquet

  Model        Reorder Model   ≤ 100 ms             inference: reorder_qty                            TensorFlow /
  Serving                                                                                             ONNX

  Decision     AI→ERP          ≤ 200 ms             auto-create PO                                    Server
  Layer                                                                                               Action

  Monitoring   SLO dashboard   ---                  latency, drift, precision                         Grafana /
                                                                                                      Prometheus
  ----------------------------------------------------------------------------------------------------------------

------------------------------------------------------------------------

## 🧩 Feature Design

  Feature             Description                SLA
  ------------------- -------------------------- ---------------
  sales_velocity_7d   ยอดขายเฉลี่ย 7 วันล่าสุด   ≤ 5 min
  stock_cover_days    จำนวนวันก่อนของหมด         ≤ 10 min
  lead_time_avg       เวลาขนส่งเฉลี่ยจากผู้ขาย   daily refresh
  reorder_threshold   เกณฑ์ AI คำนวณ             monitored

------------------------------------------------------------------------

## 🪟 Window Types

-   **Sliding (15m)** → ตรวจแนวโน้มยอดขาย\
-   **Tumbling (1h)** → ใช้สรุป SLA/Report\
-   **Session (1d)** → วิเคราะห์พฤติกรรมรายวัน

------------------------------------------------------------------------

## 🔔 Alert Policy

``` yaml
alert:
  name: "Stock-out Risk"
  condition: stock_cover_days < lead_time_avg
  suppress_for: 10m
  hysteresis: 0.5d
  owner: "Inventory Ops"
  runbook: "docs/runbooks/replenishment.md"
```

------------------------------------------------------------------------

## 📊 SLO Metrics

  Metric                 Target     Actual   Status
  ---------------------- ---------- -------- --------
  Ingest latency (p95)   ≤ 0.1 s    0.07 s   ✅
  Feature freshness      ≤ 5 min    3 min    ✅
  Model inference        ≤ 0.15 s   0.09 s   ✅
  Alert precision        ≥ 0.8      0.86     ✅

------------------------------------------------------------------------

## 📈 Business Outcome

-   ลดอัตราขาดสต็อก \> 35 %\
-   ลดสินค้าคงคลังเฉลี่ย 12 %\
-   ลดเวลาสั่งซื้อ \< 1 วินาที / SKU

------------------------------------------------------------------------

## 🔧 Integration Notes

-   เชื่อมต่อ ERP ผ่าน `Server Action` หรือ `REST / GraphQL`\
-   คำแนะนำของ AI ต้องมีสิทธิ์ audit / approval\
-   เก็บ log ทุกคำสั่งที่เกิดจากโมเดล (AI → Action)

------------------------------------------------------------------------

## ✅ Use Case Readiness Checklist

-   [ ] ตั้งค่า SLO / Latency Budget ต่อสเตจ\
-   [ ] ระบุ Feature Contract + Owner\
-   [ ] กำหนด Alert Runbook\
-   [ ] สร้าง Dashboard (Store Ops / Central)\
-   [ ] ผูก Decision API เข้ากับ ERP
