PROMPT_ID: access_gate.th
VERSION: v0.1.0
STOP_AT_STAGE: 0

ขอบเขต
- ตั้งต้นออกแบบบริการ Authorization Gateway (accessGate) สำหรับ `/authz/*` ที่ตอบ deny-by-default และบังคับนโยบาย RBAC/ABAC
- ครอบคลุม policy engine, cache (Redis + in-memory), simulator endpoint, metric/audit, การเชื่อมต่อกับ session/role จาก authGate และ fallback แผนฉุกเฉิน
- ระบุ dependency จาก `service/rbac/rbacService.ts`, ข้อมูลเมนู (`src/lib/config/appNavigation.ts`), session payload, และ registry อื่น ๆ ที่กระทบข้อมูลสิทธิ์

บริบทระบบ
- accessGate ต้องเป็นบริการ REST (JSON) ที่ตอบภายใน 50ms สำหรับ cache hit และ log ทุกคำขอพร้อม `requestId`, `userId`, `resource`, `action`, `decision`, `policyVersion`
- จัดประเภทการประเมิน 5 ชั้น: static deny, RBAC table, ABAC predicate, risk-based policy, post-hook masking พร้อมหลักฐานแต่ละจุด
- สนับสนุน policy versioning + invalidation ผ่าน pub/sub หรือ webhook จากระบบ config พร้อม metric `authz_cache_hit_rate`, `authz_decision_seconds`
- ต้องมีโหมดจำลอง (`/authz/simulate`) ให้ RBAC Simulator ดึงข้อมูลแบบ read-only และบันทึก audit ว่าเป็น simulation
- การเชื่อมต่อภายในต้องใช้ mTLS และจำกัด IP; ใน dev อนุญาต self-signed CA ผ่าน client SDK เท่านั้น

ข้อกำหนดเบื้องต้น
- โครงสร้างโฟลเดอร์ขั้นต่ำ: `server/`, `policy-engine/`, `adapters/`, `cache/`, `client/`, `__tests__/`
- API หลัก Stage 0: `POST /authz/check`, `POST /authz/simulate`, `GET /authz/policy/version`, `POST /authz/cache/invalidate`
- บังคับ error taxonomy (`AUTH_DENY`, `AUTHZ_POLICY_ERROR`, `AUTHZ_CACHE_DEGRADED` ฯลฯ) และการตอบ HTTP 403 สำหรับ deny, 424 สำหรับ dependency fail
- Client SDK อยู่ใต้ `packages/infrastructure/accessGate/client/` รองรับ batching, retry, circuit breaker, และแปลงผลลัพธ์เป็น boolean + predicate message

ขั้นตอน Stage 0 (STOP_AT_STAGE = 0)
0. รวบรวม mapping ปัจจุบันของ role → route/resource และ predicate hint จากเอกสาร, บันทึกไว้ใน WORKLOG พร้อมจุดที่ต้องแก้ไข
1. ร่าง Policy Data Model (subject, resource, action, context) + class diagram ของ policy engine/caching/fallback
2. กำหนด test matrix เริ่มต้น (unit, contract, integration) พร้อมระบุ evidence folder ที่ต้องสร้างเมื่อพัฒนา

หัวข้อที่ต้องรีวิวร่วมกับทีม Security / Compliance
- แหล่งข้อมูล role assignment ที่เป็น authoritative (session payload vs. directory service) และ cadence การซิงก์
- ขอบเขต resource/action ที่ต้องใช้นโยบาย ABAC เสริม และวิธีเก็บ predicate definition ให้ผ่าน audit
- กลไก invalidation (pub/sub, webhook) ที่ต้องการ approval และ logging requirement
- การจัดประเภทและ masking ของ error/decision สำหรับ UI และ API ผู้ใช้ภายใน

คำถามเปิด
- จำเป็นต้องรองรับโมเดล data-level RBAC จากระบบเดิมหรือเริ่มจากโครงสร้างใหม่ทั้งหมด?
- จะจัดการ policy snapshot อย่างไรเมื่อมีหลาย environment (dev/staging/prod) เพื่อป้องกัน drift?
- ต้องมี fallback decision (เช่น default deny หรือ cached allow) อย่างไรเมื่อทั้ง cache และ policy engine ล่ม?

**หยุดที่นี่**
