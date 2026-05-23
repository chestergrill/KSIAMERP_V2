# ERP_TRANSACTION_RESILIENCE.md

**PROMPT_VERSION:** v1.0\
**Status:** ✅ Active \| สำหรับรวมใน Phase: Core Service Layer

## 🎯 วัตถุประสงค์ (Objective)

เพิ่มแนวทางออกแบบธุรกรรม (Transaction) ให้ทนต่อการล้ม (resilient)
และสามารถ retry ได้อย่างปลอดภัยในระบบ ERP/Service ของโครงการ
เพื่อให้ทุกขั้นตอนของการสื่อสารระหว่างบริการ (service)
สามารถดำเนินต่อหรือฟื้นกลับได้โดยไม่เกิดความเสียหายของข้อมูล

## 🧱 โครงสร้างหลัก

**โมเดลที่ใช้:** Saga Pattern + Reservation with Compensation\
**แนวทาง:** 1. Reserve → Try → Commit / Compensate\
2. ทุก step เป็น idempotent, รองรับ retry และสามารถ deploy แยกกันได้\
3. ใช้ Outbox/Inbox pattern เพื่อป้องกัน event หาย/ซ้ำ

## ⚙️ Workflow Overview

  -------------------------------------------------------------------------------------------------
  Step     บริการ             Action              ผลลัพธ์              กรณีล้มเหลว
  -------- ------------------ ------------------- -------------------- ----------------------------
  1        OrderService       order.requested     Trigger reserve      ---

  2        InventoryService   inventory.reserve   ส่ง                  ถ้าไม่พอ →
                                                  inventory.reserved   inventory.reserve_rejected

  3        PaymentService     payment.authorize / payment.captured     ถ้าล้ม → payment.failed
                              capture                                  

  4        SagaOrchestrator   รับ event แล้ว      order.confirmed /    ---
                              commit หรือ         order.cancelled      
                              unreserve                                
  -------------------------------------------------------------------------------------------------

## 📨 โครงสร้างอีเวนต์มาตรฐาน

``` yaml
headers:
  sagaId: uuid
  stepId: string
  idempotencyKey: string
  causationId: string
  correlationId: string
  ttl: int
payload:
  data: {}
```

**Event names:** - inventory.reserve, inventory.reserved,
inventory.unreserve, inventory.commit - payment.authorize,
payment.captured, payment.failed, payment.refunded - order.requested,
order.confirmed, order.cancelled, order.timeout

## 💾 Code Template (TypeScript)

``` ts
export async function placeOrder(cmd: PlaceOrder) {
  const sagaId = uuid();
  outbox.publish({
    type: 'inventory.reserve',
    sagaId,
    idempotencyKey: `reserve:${cmd.orderId}`,
    payload: { orderId: cmd.orderId, items: cmd.items }
  });
}
```

``` ts
on('inventory.reserve', async (msg) => {
  if (await inbox.seen(msg.idempotencyKey)) return;
  const ok = await stock.tryHold(msg.payload);
  await inbox.markSeen(msg.idempotencyKey);
  outbox.publish(ok
    ? { type: 'inventory.reserved', sagaId: msg.sagaId, payload: { orderId: msg.payload.orderId } }
    : { type: 'inventory.reserve_rejected', sagaId: msg.sagaId });
});
```

``` ts
on('inventory.reserved', async (msg) => {
  const pay = await payment.authorizeAndCapture(msg.payload.orderId);
  outbox.publish(pay.ok
    ? { type: 'payment.captured', sagaId: msg.sagaId, payload: { orderId: msg.payload.orderId } }
    : { type: 'payment.failed', sagaId: msg.sagaId });
});
```

## 🧩 Folder Layout

    service/
      inventory/
        app/handlers/ (reserve.ts, unreserve.ts)
        infra/outbox.ts
        infra/inbox.ts
      payment/
        app/handlers/ (authorize.ts, capture.ts)
      order/
        app/handlers/ (place.ts, confirm.ts, cancel.ts)
    lib/
      messages/contracts/
        inventory.d.ts
        payment.d.ts
        order.d.ts

## ✅ Checklist ก่อนโปรดักชัน

-   [ ] ทุก step มี compensation ชัดเจน\
-   [ ] Outbox/Inbox รองรับ retry + deduplication\
-   [ ] IdempotencyKey ถูกออกแบบถูกต้อง\
-   [ ] Event มี TTL และ Sweep job สำหรับ unreserve\
-   [ ] มี Contract test ระหว่างบริการ\
-   [ ] มี Chaos test (simulate failure ทุก step)\
-   [ ] มี Trace ID (sagaId) ครอบทุก event

## 🧭 Integration Guidance

เพิ่มใน docs/architecture/ และเชื่อมกับ prompt: -
ERP_SERVICE_COMMUNICATION.md\
- ERP_RESILIENCE_BASE.md\
- ERP_FULLJITTER_RETRY.md

## 🧠 Context Comprehension Score: 5/5

Prompt สอดคล้องกับ Hexagonal + Event-driven Architecture ที่ใช้ในระบบ
ERP ปัจจุบัน

## 🔧 ข้อเสนอแนะปรับปรุงต่อยอด

1.  เพิ่ม diagram (PlantUML/mermaid) ลงใน prompt เพื่อแสดง flow แบบภาพ\
2.  เพิ่ม module lib/retry/fullJitter.ts เพื่อใช้สูตร backoff
    แบบมาตรฐาน\
3.  เพิ่ม test cases (integration) ใน
    test/saga/transaction_resilience.test.ts
