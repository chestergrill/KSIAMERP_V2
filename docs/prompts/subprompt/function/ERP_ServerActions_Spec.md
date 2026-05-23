# ERP Master Prompt Extension — Server Actions Transport Layer

## 📘 [NEW SPEC] — รองรับ Server Actions (Next.js) เป็น Transport Layer เพิ่มเติมจาก REST/GraphQL

### เป้าหมาย
ให้ระบบ ERP/AI สามารถเลือกใช้ “Server Action” ของ Next.js เป็นอีกช่องทางหนึ่งในการติดต่อกับ Service Layer ได้ โดยไม่จำเป็นต้องสร้าง REST/GraphQL endpoint แยก หากการเรียกใช้เกิดจากภายในระบบ (เช่น UI component หรือ internal form action)

---

## 🔧 1. ขอบเขตการใช้งาน
- ใช้ในกรณีที่ event/action เกิดจาก **frontend ที่อยู่ในโดเมนเดียวกับระบบ ERP**
- ใช้ได้กับทุกโมดูลที่อยู่ภายใต้ directory:
  ```
  app/actions/{module}/
  ```
- ไม่ใช้ในกรณีที่เป็น external API (ให้ใช้ REST หรือ GraphQL ตามปกติ)

---

## 🧱 2. โครงสร้างไฟล์มาตรฐาน
```plaintext
app/
 ├ actions/
 │   ├ contact/
 │   │   └ createContact.ts
 │   ├ inventory/
 │   │   └ updateStock.ts
 │   ├ finance/
 │   │   └ postJournal.ts
 │   └ iot/
 │       └ syncSensor.ts
 ├ api/            → สำหรับ REST endpoint (external)
 └ server/
     ├ adapters/   → Interface/Port สำหรับ service reuse
     ├ services/   → Business logic (เรียกผ่านทั้ง REST/Server Action)
     └ utils/      → Shared utilities
```

---

## 🧩 3. รูปแบบฟังก์ชัน
```ts
'use server'

import { service } from '@/server/services/module'

export async function actionName(input: ActionInput): Promise<ActionResult> {
  const result = await service.method(input)
  return result
}
```
> ต้องใช้ `'use server'` ที่บรรทัดแรกของไฟล์เสมอ  
> ฟังก์ชันต้องส่งกลับ Promise (async)

---

## 🧠 4. Integration Guideline
- Server Action → เรียก Service Layer ตรง (ห้าม logic ซ้ำกับ REST route)
- Service Layer ต้องเป็น function แบบ pure และ reusable  
- Validation: ใช้ `zod` หรือ schema เดียวกับ REST input  
- Authorization: ใช้ middleware เดียวกับระบบ session ปัจจุบัน
- Logging: บันทึกผ่านระบบเดียวกับ REST action (รวมใน audit trail)

---

## 🔒 5. Security Rules
- จำกัดสิทธิ์เฉพาะ authenticated session เท่านั้น  
- ใช้ Role-based Guard (server-side) ก่อนเรียก service  
- ไม่อนุญาตให้ client-side access โดยตรงนอกจากผ่าน form action  
- ทุก server action ต้องถูก import แบบ explicit (`import { fn } from '@/app/actions/x'`)  
  ห้าม dynamic import เพื่อกัน code injection

---

## 🧰 6. ตัวอย่างการเรียกใช้ใน Component
```tsx
'use client'
import { updateStock } from '@/app/actions/inventory/updateStock'

export function StockEditor({ item }) {
  return (
    <form action={async (formData) => {
      await updateStock({
        id: item.id,
        quantity: Number(formData.get('qty')),
      })
    }}>
      <input name="qty" defaultValue={item.quantity} />
      <button type="submit">Save</button>
    </form>
  )
}
```

---

## 🧩 7. การเชื่อมโยงกับ REST/GraphQL
| ลักษณะงาน | Layer ที่เหมาะสม |
|------------|------------------|
| ภายใน ERP / web form | ✅ Server Action |
| external system / mobile app | ✅ REST |
| complex query / aggregation | ✅ GraphQL |
| stream หรือ pub/sub event | ✅ Kafka / MQTT bridge |

---

## 🧾 8. Testing Guideline
- Server Action ต้องมี unit test (`/test/actions/{module}`)
- Mock service layer ได้ผ่าน dependency injection
- ควรมี integration test สำหรับการเรียกผ่าน form action จริง (Next.js test runner)

---

## 🧩 9. Deployment Impact
- ต้องเปิด experimental flag: `serverActions: true` ใน Next.js config
- Action ถูก bundle รวมกับ app server (ไม่ deploy แยกจาก API route)
- รองรับ edge runtime ถ้าไม่มี dependency ที่ใช้ Node-only module

---

## ✅ สรุป
Server Action จะเป็น “internal transport layer” ที่เร็วและปลอดภัย ใช้ได้ควบคู่กับ REST/GraphQL ภายใต้หลัก Hexagonal Architecture ของโปรเจ็กต์ เพื่อให้ service logic ถูก reuse โดยไม่ซ้ำซ้อน และพร้อมขยายสู่ multi-interface ในอนาคต
