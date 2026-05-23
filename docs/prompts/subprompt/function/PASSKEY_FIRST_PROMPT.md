# PASSKEY_FIRST: ข้อกำหนด/พรอมป์เพิ่มใน Master Prompt (เวอร์ชัน 1.0, 19 Oct 2025)

> เป้าหมาย: ให้ทุกบริการของเรา “Passkey‑First” เป็นค่าเริ่มต้น โดยยังรองรับ fallback ที่ **ไม่ถูกฟิชชิ่งง่าย** และมีเส้นทางกู้คืนบัญชีที่ปลอดภัย สอดคล้อง WebAuthn (W3C) + FIDO2 และแนวทาง NIST SP 800‑63‑4

---

## 1) วัตถุประสงค์
- ทำให้ “ลงชื่อเข้าใช้/สมัครสมาชิก” แบบไร้รหัสผ่าน (passwordless) ด้วย **passkeys (discoverable credentials)** เป็นทางหลัก (primary)
- ลดการฟิชชิ่ง: บังคับ **userVerification=required** ทุกครั้ง
- สร้างประสบการณ์ผู้ใช้ที่ลื่นไหล/เข้าใจง่าย ตาม FIDO UX
- สอดคล้องคำแนะนำจาก **W3C WebAuthn L3**, **FIDO Alliance**, **NIST SP 800‑63‑4**, และ **NCSC (UK)**

## 2) ขอบเขต
- ทุกเว็บ/แอปที่มีการยืนยันตัวตนของผู้ใช้ภายนอก/ภายใน
- ครอบคลุมสมัคร, เพิ่ม/จัดการ passkey, ลงชื่อเข้าใช้, กู้คืนบัญชี, ยกเลิกอุปกรณ์, และบันทึกเหตุการณ์เชิงความปลอดภัย

## 3) คำสั่งให้ระบบออกแบบ (สำหรับทีมวิศวกรรม/ดีไซน์)
1. **ทำให้ Passkey เป็นเส้นทางเริ่มต้น (default primary CTA)**  
   - UI เสนอ “Sign in with a passkey” เป็นปุ่มหลัก และสำรองไว้เป็น “Use another method” (เก็บไว้ด้านล่าง/ลิงก์ย่อย)
2. **สร้าง credential แบบ Discoverable (Resident Key)**  
   - `requireResidentKey: true` (หรือ `residentKey: "required"`)  
   - `userVerification: "required"` เสมอ
3. **ลงทะเบียนหลายกุญแจต่อบัญชีได้ (multi‑passkey)**  
   - รองรับ **platform authenticators** (เช่น iOS/Android/macOS/Windows) และ **roaming keys** (FIDO2 security keys)
4. **ออกแบบ UX ตาม FIDO UX Guidelines**  
   - ภาษาง่าย ชัดเจน บอกว่า “ไม่ต้องจำรหัสผ่าน”, “ปลอดภัยกว่า SMS/อีเมล”  
   - ป้องกัน dark pattern: ไม่บังคับ sync provider เดียว, ให้ผู้ใช้เลือก
5. **กู้คืนบัญชีแบบปลอดฟิชชิ่ง**  
   - หลีกเลี่ยง SMS/อีเมลลิงก์เป็นตัวหลัก ให้ใช้:  
     - เครื่องที่เชื่อถือแล้ว (existing passkey),  
     - recovery passkey / roaming key สำรอง,  
     - strong IDV ตาม **NIST 800‑63A** เมื่อต้องรีเซ็ตสิทธิ์
6. **Fallback ที่ยอมรับได้ (เฉพาะกรณีจำเป็น)**  
   - **ห้าม** ตั้งรหัสผ่านถาวรเป็นทางหลัก  
   - อนุญาต OTP ผ่านแอป/พุชหรือ TOTP เฉพาะเป็น “ชั่วคราวเพื่อกู้คืน” พร้อมบังคับสร้าง passkey ใหม่หลังเข้าได้
7. **นโยบายอุปกรณ์/องค์กร**  
   - อนุญาต/บังคับ attestation เฉพาะบริบทองค์กรที่จำเป็น (BYOD/เชื่อถือได้)  
   - บันทึก AAGUID, หมายเหตุแพลตฟอร์ม, วันเวลา, RP ID
8. **บันทึกเหตุการณ์แบบตรวจสอบได้ (auditable)**  
   - Log: ลงทะเบียน/ลบ passkey, ลองใช้ผิดพลาด, เปลี่ยนเครื่อง, กู้คืน  
   - ตรวจจับความเสี่ยง: ผิดปกติของที่อยู่/อุปกรณ์/ความถี่ (risk signals) และทำ step‑up
9. **ค่าตั้งต้น WebAuthn (ตัวอย่าง)**
   ```ts
   const publicKey: PublicKeyCredentialCreationOptions = {
     rp: { name: "YOUR_APP", id: "yourapp.example" },
     user: { id: userIdBuffer, name: username, displayName: displayName },
     pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
     authenticatorSelection: {
       residentKey: "required",       // discoverable
       userVerification: "required",  // UV always
       authenticatorAttachment: "platform" // เส้นทางหลัก; ให้รองรับ "cross-platform" ด้วย
     },
     attestation: "none",             // เว้นแต่กรณีนโยบายองค์กร
     timeout: 60000,
     challenge: challengeBuffer,
   }
   ```
10. **ความเข้ากันได้/การซิงค์**  
    - รองรับ **multi‑device passkeys** และการย้ายผู้ให้บริการรหัสผ่าน/ตัวจัดการ (ตามสเปค FIDO ล่าสุด)  
    - อย่าผูกติด vendor เดียว: เปิดทาง export/transfer เมื่อมาตรฐานพร้อม
11. **นโยบายลบรหัสผ่านถาวร (Password Sunsetting)**  
    - แผนเวลาปิดรับรหัสผ่าน: Phase‑In → Default‑On → Opt‑Out → Remove  
    - สื่อสารผู้ใช้/เอกสารช่วยเหลือ/ศูนย์ช่วยเหลือให้ชัดเจน

## 4) ข้อกำหนดความสอดคล้องมาตรฐาน
- **W3C WebAuthn L3**: ใช้ discoverable credentials + RP ID ที่ถูกต้อง, UV=required, ป้องกัน phishing โดย design
- **FIDO Alliance UX Guidelines**: ปุ่ม/ถ้อยคำ/ลำดับหน้าจอที่ผู้ใช้เข้าใจ, การจัดการหลายอุปกรณ์, การแจ้งสถานะชัดเจน
- **NIST SP 800‑63‑4 (63B)**:  
  - จัดระดับ **AAL2+** เมื่อใช้ passkey ด้วย UV; กรณีเสี่ยงสูงให้เสริมปัจจัยหรือ controls เพิ่มตามบริบท
- **UK NCSC**: ตั้งเป้าให้ passkeys เป็น **ค่าเริ่มต้น (default)**, ลดรหัสผ่าน/OTP ที่ฟิชชิ่งได้

## 5) เช็กลิสต์ก่อนปล่อยจริง (Go‑Live)
- [ ] CTA หลัก = Sign in with a passkey (เว็บ/แอป)
- [ ] สร้าง discoverable credentials + UV=required
- [ ] ลงทะเบียนได้หลายอุปกรณ์ + roaming key
- [ ] เส้นทางกู้คืนแบบไม่ฟิชชิ่ง + บังคับสร้าง passkey ใหม่หลังรีคัฟเวอรี
- [ ] บันทึกเหตุการณ์ครบ (register/auth/delete/recover/attestation when used)
- [ ] แผนยุติรหัสผ่าน + เอกสารช่วยเหลือผู้ใช้
- [ ] ทดสอบข้ามแพลตฟอร์ม: iOS/iPadOS, Android, macOS, Windows, Chrome/Edge/Safari/Firefox
- [ ] ทดสอบ RP ID, origin, SameSite/HTTPS/HSTS, และ replay protection
- [ ] ฝึกซ้อมเหตุการณ์ล็อกเอาต์ทั้งระบบ/ถอนสิทธิ์อุปกรณ์ (break‑glass)

## 6) ข้อความ UX ตัวอย่าง (สั้น กระชับ)
- “เข้าสู่ระบบด้วย **Passkey** – ไม่ต้องจำรหัสผ่าน ปลอดภัยกว่าการรับรหัสทาง SMS”  
- “เพิ่ม Passkey ให้บัญชีนี้ เพื่อเข้าสู่ระบบได้จากมือถือและคอมของคุณ”  
- “กู้คืนด้วยอุปกรณ์ที่เชื่อถือแล้ว หรือกุญแจสำรอง—จากนั้นจะให้คุณสร้าง Passkey ใหม่ทันที”

## 7) เมตริกเพื่อติดตาม
- อัตราการเลือก passkey (%) ที่หน้าเข้าสู่ระบบ
- สำเร็จ/ล้มเหลวต่อแพลตฟอร์ม/เบราว์เซอร์
- เวลากู้คืนบัญชีเฉลี่ย + อัตรา call‑center ลดลง
- อัตราเหตุการณ์ฟิชชิ่ง/การยึดบัญชี (ATO) หลังประกาศใช้ passkey‑first

---

### หมายเหตุการนำไปใช้ในโค้ด
- ใช้ไลบรารี WebAuthn ฝั่งเซิร์ฟเวอร์ที่รองรับการตรวจ signature counter / backup eligibility / cred props
- เปิด CORS/HTTPS/Origin ให้ถูกต้องกับ RP ID
- ปิด attestation เป็น `none` โดยค่าเริ่มต้น (ลด PII/ความซับซ้อน) ยกเว้นกรณีองค์กรที่กำหนดไว้

> เมื่อรวมเข้ากับ master prompt: ใช้หัวข้อ `AUTHN_PASSKEY_FIRST` และอ้างถึงไฟล์เอกสารนี้ใน `docs/prompts/subprompts/` พร้อมลิงก์คู่มือผู้ใช้/ศูนย์ช่วยเหลือ
