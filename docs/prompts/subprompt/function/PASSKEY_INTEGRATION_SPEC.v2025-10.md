# PASSKEY_INTEGRATION_SPEC (v2025-10) --- Sub-prompt for Master Prompt

*(ภาษาไทย • ผูกกับโครงสร้าง AUTHUI_LOGIN, รองรับ "Passkey /
Biometric-only" + Fallback Password)*

------------------------------------------------------------------------

## ✅ สิ่งที่ต้องส่งมอบ (Deliverable ของ AI/ทีม)

ให้ AI/ทีมพัฒนาผลิตสเปก การออกแบบ และโค้ดตัวอย่างตามหัวข้อต่อไปนี้
โดยยึดสถาปัตยกรรม Hexagonal (Ports & Adapters)
ของโปรเจ็กต์และผูกกับโมดูล `AUTHUI_LOGIN`:

1)  **ขอบเขต (Scope) และเป้าหมาย**

-   เปิดใช้งาน **Passkey (FIDO2/WebAuthn discoverable credentials)**
    เป็นช่องทางหลักในการเข้าสู่ระบบ
-   รองรับนโยบาย **Biometric-only (Passkey-first)** พร้อม **Fallback
    Password** ตามนโยบายความเสี่ยง
-   ครอบคลุม use cases: สมัคร/ผูก passkey, ล็อกอิน, re-auth/step-up,
    ผูกอุปกรณ์ใหม่, จัดการอุปกรณ์ที่เชื่อถือได้, กู้คืนบัญชี,
    ปิดการเข้าถึง

... (ตัดย่อเพื่อความสั้นในตัวอย่าง) ...

**ข้อกำหนดคุณภาพ (DoD):**\
- ผ่าน E2E 95%+, ไม่มี flaky test, โค้ดมี typing ครบ, ESLint/Prettier
ผ่าน, มี README วิธีทดสอบ/rollback\
- สเปก/โค้ดสอดคล้องกับนโยบายในข้อ 5 และมีตาราง Compatibility ในข้อ 9

------------------------------------------------------------------------

## 🔐 หมายเหตุด้านความปลอดภัย

-   บังคับ **UV=required** เสมอ, ใช้ **per-request challenge**, ป้องกัน
    replay\
-   ตั้ง **RP ID** ให้ตรงโดเมนจริง (ห้าม wildcard), หลีกเลี่ยง
    cross-origin\
-   ปิด fallback password เมื่อ `biometric_only=true` และถ้าต้องเปิด
    ให้เพิ่ม step-up ตามความเสี่ยง

------------------------------------------------------------------------

# --- End of sub-prompt ---
