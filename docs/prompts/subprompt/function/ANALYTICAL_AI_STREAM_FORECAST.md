# 📊 ANALYTICAL_AI_STREAM_FORECAST.md

**PROMPT_VERSION:** v1.0\
**สถานะ:** พร้อมเพิ่มใน `module-list.md`

------------------------------------------------------------------------

## 🧠 โมดูล: ANALYTICAL_AI_STREAM_FORECAST

### 📌 วัตถุประสงค์

เพิ่มขีดความสามารถให้ ERP สามารถ "พยากรณ์ยอดขายและสต็อกแบบเรียลไทม์"
โดยใช้สถาปัตยกรรม Event Streaming (Kafka/Flink) และโมเดลพยากรณ์เชิงเวลา
(Prophet/LSTM) เพื่อให้ระบบสามารถแนะนำคำสั่งซื้อ (PO/Transfer
Suggestion) ได้อัตโนมัติและแม่นยำ

------------------------------------------------------------------------

## 🏗️ สถาปัตยกรรมหลัก

1.  **Ingestion Layer (Kafka Stream)**\
    รับข้อมูลยอดขาย/สต็อก/โปรโมชั่นจาก POS และ ERP เข้าสู่ Kafka Topics
    (`sales_events`, `inventory_events`, `returns`, `promotions`).

2.  **Stream Processing Layer (Flink/Kafka Streams)**\
    ทำความสะอาดข้อมูล (cleaning, dedup), สร้างฟีเจอร์ (moving avg, promo
    flag) และจัด aggregation รายช่วงเวลา.

3.  **Model Serving Layer (Prophet + LSTM)**

    -   Prophet สำหรับ SKU ที่มี seasonality ชัดเจน\
    -   LSTM สำหรับ SKU ที่มี pattern ซับซ้อน\
    -   ใช้กลยุทธ์ champion/challenger เปรียบเทียบ MAPE/MAE ล่าสุด

4.  **Decision Layer (ERP Integration)**

    -   คำนวณ ROP (Reorder Point), SS (Safety Stock)\
    -   สร้าง `purchase_recommendation` หรือ `transfer_suggestion`\
    -   สามารถ auto-create draft PO/TO กลับเข้า ERP

5.  **Observability Layer**

    -   Metrics: forecast error, topic lag, stockout %, overstock %\
    -   Alert: model drift, error \> threshold, stale model

------------------------------------------------------------------------

## 💡 ประโยชน์หลัก

  ประเภท                ผลลัพธ์
  --------------------- -------------------------------------------
  ลดสต็อกล้น/ขาด        ซื้อพอดีต่อความต้องการจริง
  วางแผนผลิตได้แม่น     ใช้ข้อมูลพยากรณ์แทนยอดย้อนหลัง
  ตอบสนองตลาดเร็ว       วิเคราะห์แบบสตรีม ไม่ต้อง batch
  ลดต้นทุนคลังรวม       ใช้ transfer suggestion อัตโนมัติ
  สนับสนุนการตัดสินใจ   มี dashboard แสดงเทรนด์และความคลาดเคลื่อน

------------------------------------------------------------------------

## 🔁 ตัวอย่างการทำงานใน ERP

1.  POS ขายสินค้า → Event เข้าสู่ `sales_events`\
2.  Stream Processor คำนวณค่าเฉลี่ย 7 วัน → ส่งต่อให้ Model Server\
3.  Model คำนวณ forecast 7 วันข้างหน้า → เขียนผลลง `AI_FORECAST`\
4.  ERP อ่านค่า forecast เพื่อคำนวณ ROP/SS → สร้าง draft PO หรือ
    Transfer Suggestion\
5.  เมื่อผู้ใช้อนุมัติ → สร้าง PO จริง + Event `purchase_order_created`
    กลับเข้า Stream เพื่อเรียนรู้ต่อ

------------------------------------------------------------------------

## 🧮 ตัวอย่างการใช้งานจริง

### ร้านอะไหล่รถยนต์

ยอดขาย "ไดชาร์จ ALT-S12-024" เพิ่ม 40 % → AI พยากรณ์เพิ่มสต็อก 60 ตัว\
ERP สร้าง PO Draft พร้อมแนะนำซัพพลายเออร์ที่ Lead Time สั้นสุด

### ศูนย์กระจายสินค้า

AI เห็นว่าคลัง B ขาด แต่คลัง A เหลือมาก → แนะนำ Transfer 50
ชิ้นอัตโนมัติ

### โรงงานผลิต

AI ใช้ข้อมูลอุณหภูมิ + โปรโมชัน + ยอดขาย
เพื่อวางแผนผลิตล่วงหน้าแบบเดือนต่อเดือน

------------------------------------------------------------------------

## ⚙️ การตั้งค่าใน ERP

-   กำหนด Lead Time, Service Level, MOQ, Seasonality Calendar\
-   สามารถตั้งโหมด Auto / Semi-Auto สำหรับการสร้าง PO\
-   มี Guardrail ตรวจสอบ: Model Error, Data Freshness, Stock Policy

------------------------------------------------------------------------

## 🧩 เส้นทางเชื่อมโยง

  Source                        Destination           Action
  ----------------------------- --------------------- --------------------------
  POS → Kafka                   Stream Processor      Sales Event
  Stream Processor → AI Model   Feature Stream        Forecast Calculation
  AI Model → ERP                `AI_FORECAST` Table   Forecast Result
  ERP → PO Draft                Decision Layer        Replenishment Suggestion
  ERP → Kafka                   Event Feedback        Model Retraining

------------------------------------------------------------------------

## 📊 ตัวชี้วัดสำคัญ

-   **MAPE** \< 15 %\
-   **Forecast Freshness Lag** \< 10 นาที\
-   **Stockout Rate** \< 3 %\
-   **Exposure Gini / Catalog Coverage** ≥ 0.8 (ความสมดุลของคำแนะนำ)

------------------------------------------------------------------------

## 🧠 Prompt สำหรับ Master Prompt

    ### MODULE: ANALYTICAL_AI_STREAM_FORECAST
    Design a real-time analytical AI pipeline using Kafka/Flink streams and Prophet/LSTM models.
    Integrate predictions back into ERP to auto-generate purchase and transfer recommendations.
    Ensure observability, drift detection, and decision guardrails.

------------------------------------------------------------------------

**พร้อมใช้งานใน Phase P3 → กลุ่ม "AI Decision & Forecasting"**
