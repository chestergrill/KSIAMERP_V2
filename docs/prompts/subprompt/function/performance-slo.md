# 🕒 แนวทางจัดสรรงบเวลา (SLA/SLO) แบบ End-to-End สำหรับระบบเรียลไทม์

## 🎯 แกนคิด (สรุปสั้น)

ตั้งงบเวลา **end-to-end = 1.0 วินาที** แล้ว "เฉลี่ยบนลงล่าง"
เป็นช่วงย่อย พร้อมเผื่อสแล็ก \~10%

  Stage                 รายละเอียด              งบเวลาโดยประมาณ
  --------------------- ----------------------- -----------------
  Ingress               Auth + Queue/Enqueue    \~200 ms
  Stream ops            Joins / Windows         \~350 ms
  Feature fetch         DB / Vector / Cache     \~200 ms
  Model / Inference     เรียกใช้งานโมเดล        \~150 ms
  Action / Write-back   Persist / Trigger API   \~100 ms
  Slack                 เผื่อ jitter/GC         \~100 ms

> 💡 เผยแพร่เป็น "Stage SLO" ของแต่ละช่วง และมอนิเตอร์เปอร์เซ็นไทล์ +
> burn-rate ต่อสเตจ

------------------------------------------------------------------------

## 🧩 ทำไมต้องแบ่งสเตจ

-   ✅ **เห็นคอขวดชัด:** รู้ทันทีว่าส่วนไหนกินงบเวลา\
-   ⚙️ **จูนเฉพาะจุด:** แก้ตรงจุดด้วย cache, batch, หรือ async\
-   🤝 **สื่อสารข้ามทีมง่าย:** แต่ละทีมรับผิดชอบ SLO ของตัวเองได้เลย

------------------------------------------------------------------------

## ⏱ วิธีวัดและตั้งค่า SLO

1.  ตั้ง Metric ต่อสเตจ เช่น\
    `t_ingress`, `t_stream`, `t_features`, `t_model`, `t_write`,
    `t_total`
2.  ใช้ Percentile Target เช่น\
    `P95(t_model) ≤ 150 ms`
3.  กำหนด **Error Budget** = ส่วนเกินจาก SLO ของ PXX\
4.  ตั้ง Dashboard + Alarm Burn-Rate เช่น 2 h / 24 h

------------------------------------------------------------------------

## 🔧 เทคนิคจูนแต่ละสเตจ

  -----------------------------------------------------------------------
  Stage                 แนวทางจูนประสิทธิภาพ
  --------------------- -------------------------------------------------
  **Ingress**           เปิด Keep-Alive, ลด TLS handshake, Edge auth
                        cache

  **Stream Ops**        ลดจำนวน join/window, ทำ materialized view, push
                        logic ไป pre-compute

  **Feature Fetch**     ใช้ read-through cache + batch/mget, partial
                        response, index ให้ถูก

  **Model / Inference** ใช้ dynamic batching, quantization, compiled
                        graph, warm pool

  **Write-back**        ใช้ outbox + async sink, ไม่ block เส้น critical
                        path
  -----------------------------------------------------------------------

------------------------------------------------------------------------

## 📊 งบเวลา (ตัวอย่าง 1 วินาที)

    0–200 ms    Ingress (Auth/Rate-limit)
    200–550 ms  Stream compute (join/window)
    550–750 ms  Feature fetch
    750–900 ms  Inference
    900–1000 ms Write-back (Outbox)
    +100 ms     Slack / Jitter

------------------------------------------------------------------------

## 🚀 ขั้นตอนเริ่มใช้งานจริง

1.  ใส่ timing probe รอบโค้ดแต่ละสเตจ\
2.  เก็บ metric ด้วย `trace_id` เดียวกัน เพื่อสร้าง waterfall\
3.  ตั้งค่า SLO ต่อสเตจตามงบข้างบน (เริ่มหลวมก่อน)\
4.  ทำ dashboard + alert burn-rate\
5.  ทบทวนและปรับงบทุกสัปดาห์จากข้อมูลจริง

------------------------------------------------------------------------

## 📘 Versioning & Framework มาตรฐาน

-   **PROMPT_VERSION:** v1 (2025-10-19)\
-   **Changelog:**
    -   v1 --- เพิ่ม SLO per-stage + burn-rate + งบเวลา 1 s\
-   **Citations/Reasons:** ตามแนวทาง SRE / Google SLO Framework\
-   **Context Score:** 4/5 (รู้ว่าเป็น ERP/AI + Server Actions
    แต่ยังไม่ทราบตัวเลขจริง)\
-   **Suggestions:** แจ้ง RPS เป้า, ขนาด payload, DB/Vector store, โมเดล
    เพื่อจูนละเอียด\
-   **Understanding Record:** ผู้ใช้ต้องการแนวทางจัดสรร latency
    แบบวัด-คุมได้จริง\
-   **Justification:** ใช้หลัก SRE (SLI/SLO/SLR)
    เพื่อวัดคุณภาพบริการและหาคอขวดแบบระบบ

------------------------------------------------------------------------

> 📎 **Option:** ต้องการเทมเพลตแดชบอร์ด Prometheus/Grafana หรือ Markdown
> version สำหรับ `docs/architecture/performance-slo.md` ให้ไหม?
