
# 🧩 Prompt: EDA_MONITOR_UI (Message Bus Visualization Requirement)
**Version:** v1  
**Purpose:** เพิ่มข้อกำหนดสำหรับ UI Monitoring ของระบบ Event Bus / Message Broker  
**Module Scope:** ใช้ใน `lib/eventbus`, `server/monitoring/`, และ `ui/pages/events/`  

---

## 📜 คำสั่งให้ AI ปฏิบัติ

### 1. วัตถุประสงค์
ออกแบบ **React UI Monitoring Console** สำหรับระบบ Event-driven (EDA) ของ ERP  
แสดงสถานะการส่งข้อความตั้งแต่ `Outbox → Broker → Inbox/Handlers → DLQ`  
และให้ผู้ใช้งานสามารถดูสถิติ, retry, replay, และค้นหา event ได้ทันทีแบบ real-time

---

### 2. ส่วนประกอบหลัก
1. **Metrics Dashboard (Top Section)**  
   - แสดงข้อมูลสรุป: `Total Events`, `Processed`, `Failed/DLQ`  
   - รองรับ refresh อัตโนมัติทุก 10 วินาที  
   - มีช่อง Search (`event_id`, `event_type`)  

2. **Flow Visualization (Main Grid)**  
   - 4 คอลัมน์หลัก:  
     `Outbox (DB→Broker)` → `Message Broker` → `Inbox/Handlers` → `Dead Letter Queue (DLQ)`  
   - ใช้สีสื่อสถานะ เช่น  
     - ✅ GREEN = PROCESSED  
     - 🟡 AMBER = RECEIVED  
     - 🔴 RED = FAILED  
     - ⚪ GRAY = NEW  

3. **DLQ Actions**  
   - ปุ่ม `Retry` และ `Replay` (เรียก API `/api/events/retry` และ `/api/events/replay`)  
   - บันทึก audit log ทุกครั้งที่มีการ replay  

4. **Data Source Binding**  
   - ข้อมูลดึงจาก endpoint `/api/events/outbox`, `/api/events/inbox`, `/api/events/dlq`  
   - ใช้ WebSocket หรือ Server-Sent Events (SSE) สำหรับ real-time updates  
   - ใช้ React Query หรือ SWR สำหรับ caching  

5. **Security / Access Control**  
   - เฉพาะ Role: `SYS_ADMIN`, `DEVOPS`, `MONITOR`  
   - ห้ามแสดง payload ที่มี PII — ให้แสดงเฉพาะ `event_id`, `event_type`, `status`, `error`, `retry_count`  

---

### 3. สไตล์การออกแบบ
- สไตล์: “Liquid Glass Theme” (สอดคล้องกับ UI ทั้งระบบ ERP)  
- ใช้ **Tailwind + Framer Motion** สำหรับ animation  
- Card แยกส่วนด้วย **border-white/40 + backdrop-blur-md**  
- Table ใช้สีพื้นโปร่งบาง + rounded-xl + shadow-sm  
- รองรับโหมด Light/Dark  

---

### 4. ตัวอย่างโครงสร้างโฟลเดอร์
```
ui/
  pages/events/
    EventDashboard.tsx
    EventDetailDrawer.tsx
  components/eventbus/
    StatusPill.tsx
    EventTable.tsx
    MetricCard.tsx
  hooks/
    useEventStream.ts
server/
  api/events/
    route.ts       // REST + Server Actions
lib/
  eventbus/
    adapter/OutboxRelay.ts
    adapter/DLQReplayer.ts
```

---

### 5. ความต้องการเพิ่มเติม (Non-Functional)
- ✅ Responsive (Desktop/Tablet/Mobile)  
- ✅ รองรับ Pagination / Infinite Scroll  
- ✅ Log Error ผ่าน `lib/logger`  
- ✅ มี Unit Test (`/test/ui/events/*.spec.tsx`)  
- ✅ Observability: log metric `relay_lag`, `dlq_rate`, `handler_latency`  

---

### 6. ตัวอย่างภาพอ้างอิง
> โครงสร้างเหมือนภาพแผนผัง “Outbox → Broker → Inbox → DLQ” พร้อม metrics ด้านบน  
> ใช้สีสื่อสถานะและปุ่ม Retry/Replay ที่ DLQ ด้านขวา  
> [แนบไฟล์อ้างอิง: `A_2D_digital_diagram_depicts_a_monitoring_dashboar.png`]  

---

## 📘 Context Integration
เพิ่มบล็อกนี้ใน `docs/prompts/subprompts/EDA_MONITOR_UI.md`  
และเชื่อมโยงใน `module-list.md` ภายใต้หมวด:
> **System Monitoring → EDA_MONITOR_UI (P2)**  
