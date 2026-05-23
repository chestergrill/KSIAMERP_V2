# PROMPT_MODULE: REALTIME_RECSYS_TO_ERP_ACTION.md

## Version

v2 --- Blueprint for real-time recommendation → ERP Action

## Objective

เพิ่มความสามารถให้ AI แนะนำสินค้า / ข้อมูล / การกระทำในระบบ ERP
แบบเรียลไทม์ พร้อมโค้ดสตับและสถาปัตยกรรมที่เชื่อม Kafka → Feature Store
→ Retrieval → Ranking → API → ERP UI ได้ทันที

## Requirements

1.  สร้าง endpoint `/api/recs` หรือ Server Action
    `getRecommendations(userId)`\
2.  ดึงฟีเจอร์จาก **Feast Online Store**
3.  เรียก **Retrieval (Two-Tower / ANN)** เพื่อดึง candidate รายการ
4.  ใช้ **Ranking rules** เพื่อจัดลำดับตามเงื่อนไขธุรกิจ
5.  คืนผลลัพธ์ top-N ให้ UI ERP
6.  มี **OTel tracing** ครอบทุกชั้น และ Collector กรอง PII

## Architecture Summary

    Client UI → API → Feature Store → Retrieval/Ranking → ERP Action
             ↘ OTel Trace → Collector → Metrics Backend
             ↘ Kafka Stream → Flink → Feature Materialization

## Example Directories

    app/api/recs/route.ts
    lib/actions/recs/getRecommendations.ts
    lib/stores/features/feastClient.ts
    lib/service/recs/retrieval.ts
    lib/service/recs/ranking.ts
    server/kafka/consumer.ts
    server/otel/instrumentation.ts

## Development Steps

1.  Mock Feast client → ต่อ API จริงภายหลัง
2.  Mock Retrieval (category-based) → เปลี่ยนเป็น ANN
3.  Ranking rules เพิ่ม margin/stock logic
4.  Start Kafka consumer เพื่อเก็บ event `view_item`
5.  ส่งผลแนะนำกลับ ERP (เช่น ใบเสนอราคา, การสั่งซื้อ)

## Observability

ใช้ **OpenTelemetry SDK** ฝังใน API + Collector ตัวเดียวกับระบบ ERP
หลัก\
ตั้ง processor `attributes/pii_redact` เพื่อลบข้อมูลอ่อนไหว เช่น
`user.email`, `auth.token`

## e2e Test Plan

1.  เรียก `/api/recs` → ตรวจว่าคืน mock 10 รายการ
2.  ยิง event → ตรวจ consumer ทำงาน
3.  แก้ ranking → ตรวจลำดับเปลี่ยน
4.  ตรวจ trace ใน backend

## Deliverables

-   โครงไฟล์พร้อมโค้ด TypeScript
-   otel-collector.yaml ตัวอย่าง
-   docs/recsys/architecture.md

------------------------------------------------------------------------

**Context Link:** เชื่อมต่อจาก prompt หมวด *AI→ERP: ปลอดภัย, วัดผล,
Rollback ได้*\
**PROMPT_VERSION:** v2\
**Status:** Ready for integration
