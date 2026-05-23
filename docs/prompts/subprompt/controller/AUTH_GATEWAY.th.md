PROMPT_ID: auth_gateway.th
VERSION: v0.1.0
STOP_AT_STAGE: 0

ขอบเขต
- ตั้งต้นออกแบบบริการ Authentication Gateway (authGate) ที่แยกจาก Next.js/UI และเรียกผ่าน reverse proxy `/authn/*`
- ครอบคลุม flow login/password, WebAuthn, device approval queue, session issuance, logging/audit และ rate limit หลายชั้น
- ระบุ dependency ที่ต้องใช้จากชั้น service (`service/auth/*`, `service/audit/auditLogService.ts`, Redis, database adapter) และแนวทาง integration กับ proxy/mTLS

บริบทระบบ
- authGate ต้องเป็น stateless API (REST) ที่รับ/ส่ง JSON และออกค่า session ผ่าน secure cookie หรือ token ตามแบบ Stage 0
- ต้องรองรับ deployment แยก container/VM มี health check, readiness, metric และ log ที่แนบ requestId/traceId
- ทุก endpoint ต้องบันทึก audit (`auditWrite`) และส่ง metric `auth_login_duration_ms`, `device_queue_pending_total`, `rate_limit_block_total`
- การจำกัดอัตรา: Tier0 credential/device, Tier1 user, Tier2 IP; ใช้ Redis เป็นหลัก พร้อม fallback in-memory พร้อมบันทึกเหตุ
- รองรับ self-signed CA ใน dev (ผ่าน client SDK) และบังคับ mTLS เมื่อเรียกจากบริการภายใน

รายละเอียดข้อกำหนด Session (Stage 0)
- รูปแบบ session: ออกเป็น secure HttpOnly cookie (`__Host-kx-session`) ที่ผูกกับโดเมนหลัก กำหนด SameSite `Lax` (หน้า admin ใช้ `Strict`) และไม่มีข้อมูลผู้ใช้ในตัว cookie (opaque token เท่านั้น)
- อายุการใช้งาน: absolute TTL 24 ชั่วโมง, idle timeout 30 นาที พร้อมขยายเวลา (sliding window) เมื่อมีการทำงานสำเร็จ โดยต้องเก็บ `expiresAt`, `lastSeenAt` ใน session store
- การสร้าง/จัดเก็บ: สร้าง session ID ความยาว ≥128 บิต (base64url) บันทึกฝั่งเซิร์ฟเวอร์ผ่าน server-session adapter (Prisma/Redis ตาม environment) และ hash ก่อนเก็บจริง
- การหมุน (rotation): หมุน session ใหม่ทุกครั้งหลัง login สำเร็จ, หลังอนุมัติอุปกรณ์, หลังยืนยันตัวตนด้วย passkey/password ซ้ำ, และเมื่อ privilege level เปลี่ยน
- การเพิกถอน (revocation): รองรับ revoke รายอุปกรณ์/ทั้งบัญชี, ตั้งค่า `revokedAt` และลบ cookie; trigger หลัก ได้แก่ password reset, manual sign-out all, device reject, anomaly ที่ตรวจพบจาก SIEM
- การผูกกับอุปกรณ์: binding session กับ `deviceApprovalId` เพื่อป้องกันการ reuse และเพิ่มเงื่อนไขตรวจสอบ device fingerprint (ค้นหา mismatch แล้ว revoke)
- Logging/Audit: log ทุกเหตุการณ์ `issued`, `rotated`, `refreshed`, `revoked`, `expired` พร้อม `requestId`, `sessionId`, `userId`, `deviceApprovalId`, `ip`, `userAgent`
- Monitoring: `/api/admin/status` ต้องสะท้อน `session.backend`, `session.signingKeyPresent` และจำนวน `activeSessions`; เก็บ metric `session_rotation_total`, `session_revoked_total`
- มาตรฐานอ้างอิง: ปฏิบัติตาม NIST SP 800-63B §7, OWASP ASVS V2/V3, IETF RFC 6265/6819 สำหรับ cookie flag, timeout, rotation, revocation

รายละเอียดข้อกำหนด Rate Limit (Stage 0)
- โครงสร้าง tier: Tier0 (credential/device key) → จำกัด 5 ครั้ง/1 นาที, Tier1 (user/account) → 10 ครั้ง/5 นาที, Tier2 (IP/geo) → 60 ครั้ง/15 นาที พร้อม config override ต่อ environment
- ตัวเก็บสถานะหลัก: Redis cluster พร้อม key `rl:{tier}:{subject}` ใช้ algorithm token bucket; กรณี Redis ล่มให้สลับเป็น in-memory (`service/auth/rateLimiter.ts`) และลด threshold เหลือ 50% พร้อม log `rateLimiter.degraded`
- การคำนวณ penalty: หากเกิน limit ให้ตอบ HTTP 429 พร้อม header `Retry-After` ตามเวลาที่คำนวณได้; Tier0 ล็อก credential/device 5 นาที, Tier1 ล็อก user 10 นาที, Tier2 บังคับ captcha/manual review
- Monitoring & Alert: เก็บ metric `rate_limit_block_total` แยกตาม tier, `rate_limit_degraded` และตั้ง alert เมื่อ block > 3% ภายใน 5 นาที หรือระบบอยู่ในโหมด degraded > 1 นาที
- Evidence/Test: ต้องมีสคริปต์ยิงโหลดที่พิสูจน์ threshold แต่ละ tier, log degrade, และ scenario fail-open (Redis down) ตาม checklist `docs/reports/evidence/auth-gate/`
- Config & Secrets: เก็บค่า limit ใน `configs/rate-limit/policies.json` พร้อม hash ตรวจ drift และตั้งค่า fallback ใน ENV (`RL_TIER0_LIMIT`, ฯลฯ)
- Logging/Audit: ทุกการ block บันทึก `{ tier, subject, waitMs, requestId, ip, userAgent }` และส่ง telemetry ให้ SIEM เพื่อ alert brute-force

รายละเอียด flow การเข้าสู่ระบบ/Passkey
- `/authn/options` ต้องส่ง capability, สถานะอนุมัติอุปกรณ์ (`PENDING`, `REVIEW_REQUIRED`, `REJECTED`) และค่า `retryAfterMs` เพื่อให้ UI ใช้กำหนด countdown/ข้อความได้ถูกต้อง
- บังคับให้ WebAuthn ใช้แพลตฟอร์ม biometric (`authenticatorAttachment: 'platform'`, `userVerification: 'required'`) และบันทึกเหตุ `authGate.login.failure` พร้อม tier
- `/authn/verify` ต้องหมุน session, reset rate-limit bucket, แนบข้อมูล redirect (role, onboarding) และ `Set-Cookie` ที่ปลอดภัยกลับไปยัง client
- หาก backend ล่ม ให้ตอบ payload `status: "DEGRADED"` เพื่อให้ UI แสดงแบนเนอร์ และ log `authGate.unavailable` สำหรับ incident

การกู้คืนเชิงปฏิบัติการ (Support override)
- ติดตาม tier-0 lock ราย credential/device และแนบ header `X-KX-Retry-After-Ms`, `X-KX-Rate-Tier`, `lockReason` ในทุก response
- CLI `rate-limit:reset <requestId|deviceId>` ต้องผ่าน MFA + incident id, บันทึก audit `{ requestId, deviceId, operatorId, incidentId, resolution }` และเพิ่ม metric `auth_gate_override_total`
- token กู้คืน (`authn:recovery issue <userId>`) อายุ 10 นาที ใช้ได้ครั้งเดียว และบังคับ re-register passkey ภายใน 5 นาที (จำกัด 1 ครั้ง/30 วัน; ไม่สำเร็จให้ suspend)

การจัดการ Error & Telemetry
- แมป error code (InvalidStateError, NotAllowedError, SecurityError, ConstraintError) พร้อม `requestId`, `deviceApprovalId?`, `rateTier`, `retryAfterMs?` เพื่อให้ UI แสดงข้อความ EN/TH ได้ทันที
- ส่ง event `rateLimiter.degraded`, `temporary_access.issued`, `authGate.unavailable` ไป SIEM/Slack `#sec-ops`

แนวทางการทดสอบ/หลักฐาน
- Functional: contract test `/authn/options`, `/authn/verify`, manual approval endpoint, degraded infrastructure; automation สำหรับ rate limit และ session rotation
- Security: ทดสอบ brute-force (tier0/1/2), revoke/rotate session, scenario temporary access, ตรวจ audit masking, และ mTLS handshake
- Observability: ตรวจ metric (`auth_login_duration_ms`, `rate_limit_block_total`, `device_queue_pending_total`), health/readiness, `/api/admin/status`
- บันทึกผลทั้งหมดลง WORKLOG/TODO/REPORT และเก็บ artefact ไว้ที่ `docs/reports/evidence/auth-gate/<date>/`

รายละเอียดข้อกำหนด Audit Log (Stage 0)
- เหตุการณ์ที่ต้องบันทึก: `auth_login_success`, `auth_login_failure`, `auth_logout`, `passkey_registration`, `device_request`, `device_approved`, `device_rejected`, `session_rotate`, `session_revoke`, `rate_limit_block`
- รูปแบบ payload ขั้นต่ำ: `{ requestId, userId?, userName, action, outcome, ipMasked, userAgent?, deviceInfo?, deviceApprovalId?, timestamp, metadata }` โดย mask IP เป็น `a.b.***.***`
- Masking/PII: ปิดบัง credential, challenge และข้อมูลที่บ่งชี้อุปกรณ์ (เก็บเฉพาะ digest); หากจำเป็นต้องเก็บข้อมูลจริง ต้องเข้ารหัสและแจ้งใน WORKLOG
- เส้นทางการจัดส่ง: บันทึกลงฐานข้อมูลผ่าน `service/audit/auditLogService.ts` และส่ง copy ไป SIEM ผ่าน forwarder ที่รองรับ back-pressure; ใช้ queue หรือ batch เพื่อป้องกันการดรอป
- Retention: เก็บอย่างน้อย 365 วันในระบบหลัก และ replicate ไปที่ cold storage หรือ WORM bucket ภายใน 24 ชั่วโมง
- การสอดคล้อง: อ้างอิง NIST SP 800-53 (AU-2/AU-6), OWASP ASVS V7, และนโยบายภายใน KX ERP Security Guideline
- Monitoring: สร้าง metric `audit_forward_fail_total`, `audit_write_latency_ms` และตั้ง alert เมื่อ latency > 1s ใน 95th percentile หรือมี failure ติดต่อกัน 5 ครั้ง
- Evidence/Test: เก็บตัวอย่าง log จริง (mask แล้ว) 200 รายการใน evidence folder, รายงานการส่งเข้า SIEM, และ unit test ของ service/audit


รายละเอียดข้อกำหนด Manual Device Approval (Stage 0)
- การสร้างคำขอ: ทุกครั้งที่ผู้ใช้ login บนอุปกรณ์ไม่รู้จัก ให้สร้าง record ใน `deviceApproval` สถานะ `PENDING` พร้อม `userId`, `deviceFingerprint`, `ip`, `userAgent`, `requestedAt`
- สถานะและ SLA: `PENDING` → `APPROVED`/`REJECTED`/`EXPIRED`; default SLA 24 ชั่วโมง (หมดอายุอัตโนมัติหากไม่อนุมัติ) พร้อม reminder ก่อนครบกำหนด 1 ชั่วโมง
- ผู้มีอำนาจอนุมัติ: เฉพาะบทบาท `SYS_ADMIN` หรือเจ้าหน้าที่ที่ได้รับมอบหมาย ผ่านหน้า `/admin/devices/approval` (protected route) ที่แสดง queue, รายละเอียดอุปกรณ์, audit trail และปุ่มอนุมัติ/ปฏิเสธ
- UX & Notification: แจ้งผู้อนุมัติผ่าน email/Slack webhook (configurable) พร้อม deep-link; ผู้ใช้งานได้รับสถานะใน UI (waiting/approved/rejected) และเมื่อหมดเวลาจะให้ retry
- Audit & Logging: บันทึกเหตุการณ์ `device_request`, `device_approved`, `device_rejected`, `device_expired` พร้อม `requestId`, `approverId`, `decisionReason`; ติดตาม metric `device_pending_total`, `device_expired_total`
- Security: หลังอนุมัติแล้ว binding session/passkey กับ `deviceApprovalId` และ revoke session ที่ผูกกับคำขอที่ถูกปฏิเสธหรือหมดอายุ
- Evidence/Test: ต้องมี flow diagram (user→queue→approver→session), สคริปต์ทดสอบอนุมัติ/ปฏิเสธ/หมดอายุ, และ screenshot หน้าอนุมัติใน evidence folder

หลักฐานและ Artefact ที่ต้องเตรียม (Stage 0)
- Flow diagram รวม service interaction และ endpoint contract (session, rate limit, audit, manual approval) เก็บที่ `docs/reports/evidence/auth-gate/<วันที่>/`
- Test matrix (unit/contract/e2e) mapping ไปยังคำสั่งทดสอบจริง เช่น `npm run test:auth-gate`, สคริปต์ load test rate limit, scenario manual approval
- รายงานผลการทดสอบ: JUnit/JSON จาก `npm run test:auth-gate`, log degraded mode (Redis down), log manual approval (approve/reject/expire)
- Metric snapshot: `session_rotation_total`, `session_revoked_total`, `rate_limit_block_total`, `audit_forward_fail_total`, `device_pending_total`
- ตัวอย่าง audit log (mask แล้ว) ≥ 200 รายการ พร้อมหลักฐานการส่งเข้า SIEM/alert
- บันทึกผลรีวิวจาก Security/Platform และ action item (owner + due date) ลง WORKLOG พร้อมลิงก์ artefact

ข้อกำหนดเบื้องต้น
- โครงสร้างโฟลเดอร์ขั้นต่ำ: `server/`, `webauthn/`, `password/`, `session/`, `device-queue/`, `policy/`, `client/`, `__tests__/`
- API หลัก Stage 0: `POST /authn/password/login`, `POST /authn/password/logout`, `POST /authn/options`, `POST /authn/verify`, `POST /authn/register/options`, `POST /authn/register/verify`, `GET /authn/devices`, `POST /authn/devices/:id/{approve|reject}`, `POST /authn/devices/:id/use`
- ใช้ logger request-scoped (`withCtx` + OTEL trace) และเซ็ต CSP/headers ตาม baseline ใน MASTER_PROMPT v4.19.0
- Client SDK สำหรับฝั่ง Next.js ต้องอยู่ใต้ `packages/infrastructure/authGate/client/` และครอบ retry/backoff + error taxonomy

ขั้นตอน Stage 0 (STOP_AT_STAGE = 0)
0. รวบรวมสถานะปัจจุบัน (service, actions, proxy) และจัดทำเอกสาร Flow Diagram + Endpoint Contract สั้น ๆ (แนบ WORKLOG)
1. จัดหมวด requirement: security, observability, reliability, developer experience และบันทึก assumption/risks
2. ร่าง test matrix เริ่มต้น (unit, contract, e2e) พร้อม mapping ไปยัง evidence folder ที่ต้องสร้างเมื่อพัฒนา

มติทีม Security/Platform (2025-10-06)
- ✅ รูปแบบ session ตามข้อกำหนด (secure HttpOnly cookie, rotation/revoke, binding กับ deviceApprovalId) ผ่านการยืนยัน
- ✅ เพดาน rate limit + degraded mode strategy (Redis fallback) ถูกอนุมัติให้ดำเนินการ พร้อมติดตาม metric
- ✅ รูปแบบ audit log และการส่งต่อ SIEM, retention, masking ตรงตามนโยบายองค์กร

การตัดสินใจล่าสุด
- ✅ ไม่ต้องรองรับ PHPASS/legacy hash หรือรูปแบบรหัสผ่านเดิมที่ไม่ใช่ argon2id; ผู้ใช้ต้องผ่านการ reset/มอบรหัสผ่านใหม่ก่อนใช้งาน
- ✅ ใช้ secret manager เดียวกับที่ให้กุญแจสำหรับ server session (session secret manager) เพื่อเก็บ session/WebAuthn keys ในทุก environment
- ✅ กรณีมี passkey เดิมให้ล้างข้อมูล (wipe) และเริ่มกระบวนการลงทะเบียนใหม่ทั้งหมด
- ✅ รูปแบบ session, เพดาน rate limit และโครงสร้าง audit log ต้องสอดคล้องมาตรฐานสากลที่ระบุ (NIST SP 800-63B, OWASP ASVS 4.0, IETF RFC 6265/6819)
- ✅ ยกเลิก auto-approve; หลังผู้ใช้ล็อกอิน ให้ส่งคำร้องอนุมัติอุปกรณ์ไปยังผู้มีอำนาจผ่านหน้าอนุมัติอุปกรณ์เฉพาะทาง (manual approval)

คำถามเปิด
- (ไม่มี ณ ปัจจุบัน)

มาตรฐานอ้างอิงภายนอก (ใช้ได้ทันที ไม่ต้องขออนุญาต)
- NIST SP 800-63B — Digital Identity Guidelines (public domain) — https://pages.nist.gov/800-63-3/sp800-63b.html
- OWASP ASVS 4.0 — Section V2/V3 Session Management (CC BY-SA 4.0) — https://owasp.org/ASVS/
- IETF RFC 6265 — HTTP State Management Mechanism — https://datatracker.ietf.org/doc/html/rfc6265
- IETF RFC 6819 — OAuth 2.0 Threat Model & Security Considerations — https://datatracker.ietf.org/doc/html/rfc6819

**หยุดที่นี่**
