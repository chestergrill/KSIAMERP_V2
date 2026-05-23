# MASTER_PROMPT Extension — Schema‑Driven Actions + Routing Middleware

**Version:** v1.0.0  
**Date:** 2025‑10‑15  

---

## 🔹 เป้าหมาย
เพิ่มชั้นต่อขยาย (Extension Layer) ที่ทำงานแบบ **Schema‑Driven** และ **Routing Middleware** เพื่อให้ ERP สามารถเพิ่ม/สลับโมดูลได้แบบ Plug‑in โดยไม่แตะโค้ดแกนหลัก รองรับทั้ง REST / Server Action / Queue

---

## 🔹 หลักการ
1. **Schema‑Driven Actions**
   - Action ทุกประเภท (create/update/approve/print/...) ใช้สคีมาเดียวกัน (JSON Schema หรือ TypeBox)
   - ใช้สคีมานี้ร่วมกันใน UI, API, Validation, Policy, Logging, Workflow
   - ทุก action ส่งผ่าน `ActionEnvelope` (ประกอบด้วย module, action, version, payload, meta)

2. **Routing Middleware**
   - Middleware ตรวจสอบ schema + policy แล้วเลือกเส้นทางเหมาะสม
   - เส้นทางอิง `tenant`, `module`, `version`, `capability`, `policy`
   - เลือก Adapter ตามกลยุทธ์ (REST / ServerAction / Queue)

---

## 🔹 ตัวอย่างสคีมา (TypeScript)
```ts
import { Type } from '@sinclair/typebox';

export const ActionEnvelope = Type.Object({
  id: Type.String(),
  module: Type.String(),
  action: Type.String(),
  version: Type.String(),
  tenantId: Type.String(),
  payload: Type.Any(),
  meta: Type.Object({
    actor: Type.String(),
    roles: Type.Array(Type.String()),
    traceId: Type.Optional(Type.String()),
  }),
});
```

---

## 🔹 Middleware Router
```ts
export async function routeAction(req) {
  const env = await req.json();
  validate(env);
  await enforcePolicy(env);
  const adapter = pickAdapter(env); // REST | ServerAction | Queue
  return adapter.handle(env);
}
```

---

## 🔹 Manifest Module Example
```json
{
  "module": "CONTACT_DIRECTORY",
  "versions": ["1.0.0"],
  "capabilities": ["create", "update", "merge", "deactivate"],
  "policy": {
    "roles": {
      "create": ["ADMIN", "OPS"],
      "update": ["ADMIN", "OPS"]
    }
  }
}
```

---

## 🔹 Folder Layout
```
app/
lib/actions/
  schemas.ts
server/
  middleware/actionRouter.ts
  middleware/policy.ts
  adapters/serverAction.ts
service/
ports/
adapters/
docs/
```

---

## 🔹 Rollout Phase
| Phase | Module | Notes |
|--------|---------|-------|
| P1 | CONTACT_DIRECTORY | core entity, global registry |
| P1 | PAYMENT_TERMS | แยก AR/AP |
| P2 | Inventory/WMS | Queue adapter + retry |
| P3 | AI Assist | Action as Decision → ERP commit |

---

## 🔹 Checklist
- [ ] สคีมา Action ครอบคลุมทุกโมดูลหลัก  
- [ ] Policy test ต่อ action/capability  
- [ ] Adapter เลือกตาม SLA (sync/async)  
- [ ] Contract test ผ่าน CI  
- [ ] Metrics + trace + audit log ครบถ้วน  

---

## 🔹 Context Integration
เพิ่ม directive ต่อไปนี้ลงใน MASTER PROMPT หลัก:

```md
### [Extension Layer — Schema‑Driven Actions + Routing Middleware]

- ทุกโมดูลใหม่ต้องมี manifest.json กำกับ (capabilities, versions, policy)
- การเรียกใช้งานทุก action ผ่าน `ActionEnvelope`
- Routing Middleware ตรวจสอบ schema + policy ก่อน dispatch
- Adapter เลือกแบบ plug‑in ตามกลยุทธ์: REST / ServerAction / Queue
- ใช้มาตรฐาน Hexagonal Architecture ตาม directory เดิมของระบบ
```

---

**File:** `docs/prompts/subprompts/EXTENSION_LAYER.md`  
**Usage:** สำหรับแนบเข้ากับ master prompt เพื่อกำหนดมาตรฐาน layer ต่อขยายใน ERP
