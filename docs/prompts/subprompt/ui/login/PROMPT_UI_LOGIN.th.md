PROMPT_ID: ui.login.page.th
VERSION: v0.1.0
STOP_AT_STAGE: 0

ขอบเขต
- ระบุสเปก UI/UX สำหรับหน้า `/auth/login` (Client Component) ให้สอดคล้องกับธีม “Midnight Slate + Pastel Accent” ตาม `ui/theme/UI_THEME.th.md`
- เก็บตรรกะ/นโยบายทั้งหมดไว้ฝั่งเซิร์ฟเวอร์ (`AUTH_GATEWAY`) โดยไฟล์นี้โฟกัสเฉพาะเลเยอร์ View (layout, component, interaction, accessibility, client state)
- อธิบายวิธีที่ UI เรียก server action เพื่อ proxy ไปยัง `AUTH_GATEWAY` เพื่อให้ passkey, rate limit, device approval ถูกบังคับใช้ในจุดเดียว

-เอกสารที่ต้องอ่านก่อนเริ่ม
- `docs/prompts/subprompt/controller/AUTH_GATEWAY.th.md` — กฎการยืนยันตัวตน/เซสชัน/การจำกัดอัตรา
- `docs/prompts/subprompt/controller/ui/theme/UI_THEME.th.md` — สี ฟอนต์ และ glassmorphism token
- `docs/reports/evidence/auth-gate/2025-10-06/passkey-policy/README.md` — พฤติกรรมคิวรีวิว passkey และ UX messaging
- `docs/prompts/subprompt/controller/ui/PROMPT_UI_SHELL.th.md` — โครงเชลล์และการเชื่อมต่อ navbar/workspace หลังล็อกอิน

สัญญา UI & SERVER ACTION
- มอบเรื่องความปลอดภัยทั้งหมดให้ `AUTH_GATEWAY`; เอกสารนี้กำหนดเพียงวิธีเรนเดอร์และเรียก action ตามผลที่ gateway ส่งกลับมา
- สะพานเชื่อม server action:  
  - Action ที่อนุญาต: `LoginWithPasswordAction`, `getAuthenticationOptions`, `PassKeyCheckAction`, `registerWebAuthnAction` — ทำหน้าที่ proxy ไปยัง `AUTH_GATEWAY` (`/authn/options`, `/authn/verify`) แล้วส่งต่อผลลัพธ์ตามจริง  
  - UI ต้องแสดงข้อกำหนดจาก `AUTH_GATEWAY` ให้ครบ เช่น passkey-first, สถานะอนุมัติอุปกรณ์ (`PENDING`, `REVIEW_REQUIRED`, `REJECTED`), header `X-KX-Retry-After-Ms`/`X-KX-Rate-Tier`, และป้ายเตือนเมื่อระบบ degraded  
  - ใช้ dispatcher กลาง (`authDispatchers.login`, `auditLog`) เพื่อส่งต่อ `requestId`/telemetry เดียวกับ gateway และห้ามทำซ้ำตรรกะฝั่ง client  
  - หลังล็อกอินต้องเรียก `accessGateClient.preload` เพื่อเตรียม decision ตาม metadata (role, onboarding) ที่ `AUTH_GATEWAY` ส่งกลับมา
- ตาราง mapping ข้อความ error (ป้องกัน enumeration และให้ผู้ใช้งานทำตามขั้นตอนที่ถูกต้อง):
  - `INVALID_CREDENTIALS`, `ACCOUNT_NOT_FOUND` → ข้อความ “ไม่พบข้อมูลผู้ใช้หรือรหัสผ่านไม่ถูกต้อง” พร้อม CTA “ลืมรหัสผ่าน” + Tooltip ระบุ `requestId`
  - `ACCOUNT_LOCKED`, `DEVICE_PENDING`, `DEVICE_REVIEW_REQUIRED` → Banner สีเหลือง มี badge สถานะ, ปุ่ม “ติดต่อผู้ดูแลระบบ” (mailto/โทรศัพท์) และถ้า session ระบุ `isApprover=true` ให้แสดงปุ่มลัดไป `/admin/passkey-review`
  - `DEVICE_REJECTED` → Banner สีแดง ระบุว่าคำขอถูกปฏิเสธ พร้อมปุ่ม “ส่งคำขอใหม่” ที่เรียก server action `requestDeviceReviewAction`
  - `RATE_LIMITED` → แสดง countdown จากค่า `retryAfterMs` และปิดปุ่ม submit/passkey ชั่วคราว โดยไม่เปิดเผย tier
  - `UPSTREAM_DEGRADED`, `TEMPORARY_ACCESS_REQUIRED` → แสดงสถานะระบบ, ซ่อนฟีเจอร์ที่ต้องพึ่ง upstream และให้ข้อมูลติดต่อฉุกเฉิน
- ผังหน้าจอ (View blueprint):  
  - **Hero Panel** — การ์ด glass radius 28 px (desktop)/22 px (≤540 px) จัดกึ่งกลาง (max-width 480 px desktop / 360 px mobile) พร้อมโลโก้, tagline, diagnostic slot, toggle ภาษา EN/TH, ลิงก์ช่วยเหลือ  
  - **Credential Stack** — ช่อง username/password + ปุ่ม passkey ใน stack เดียวกัน; username มี hint “อีเมลบริษัทหรือรหัสพนักงาน”; password ซ่อน/แสดงได้ รองรับ `Enter`; passkey CTA เป็นปุ่ม gradient พร้อมปุ่มรอง “เลือกบัญชีอื่น” เมื่อ conditional UI ทำงาน  
  - **Policy & Alert Region** — กล่องแจ้งเตือน glass สำหรับ policy error (`REVIEW_REQUIRED`, `REJECTED`), สถานะ rate limit, หรือ pending device (ข้อมูลจาก store/intents)  
  - **Support Footer** — ข้อความ “มีปัญหา? ติดต่อ Service Desk + เบอร์/ลิงก์” พร้อม icon และใช้โทนสี muted บนพื้นหลังโปร่งแสง  
  - **Floating label input** — label เริ่มทับตำแหน่ง placeholder; เมื่อ focus หรือมีค่าให้ transition (≥0.2s) เลื่อนขึ้นไปบนกรอบและย่อขนาด (เว้นพื้นที่กรอบให้รองรับ) พร้อมเปลี่ยนสีกรอบเป็น `rgba(255,255,255,0.4)` และ label สีไฮไลต์ (เช่น `#9FD3FF`)  
  - **Message slot** — ไม่มีเส้นขอบ/ข้อความเมื่อไม่มีสถานะ (คงพื้นที่โปร่งใสกัน layout shift); หากมี error/alert ให้แสดงข้อความพร้อมกรอบเข้มและพื้นหลังจางตาม mapping  
  - **Primary button state** — ปุ่ม “เข้าสู่ระบบ” สีพื้นน้ำเงิน; เมื่อกดและระหว่างตรวจสอบให้แสดงข้อความ “กำลังตรวจสอบสิทธิ” พร้อมพื้นแดงอย่างน้อย 800 ms, และเมื่อได้รับ token ให้เปลี่ยนเป็น “กำลังนำท่านเข้าสู่ระบบ” พื้นเขียวอีกอย่างน้อย 800 ms ก่อนเปลี่ยนหน้า

Designed UI (Mockup Summary)
- Panel ให้อยู่กึ่งกลางอัตโนมัติ (flex container `min-height:100vh`) และเว้นระยะด้านบน/ล่างประมาณ 64px บน desktop
- ลำดับองค์ประกอบเมื่อไม่มี error: โลโก้ → “ยินดีต้อนรับ” → ช่อง “ชื่อผู้ใช้ / อีเมล” → ช่อง “รหัสผ่าน” → ช่อง message โปร่งใส → ปุ่ม “เข้าสู่ระบบ”
- Floating label จะ transition จากในช่องไปวางบนกรอบพร้อมย่อขนาดทุกครั้งที่ focus หรือมีค่า กรอบ input ใช้สีเข้มขึ้นเพื่อบอกสถานะ active
- ปุ่ม “เข้าสู่ระบบ” ต้องแสดงข้อความ 3 ช่วง (ปกติ, กำลังตรวจสอบสิทธิ, กำลังนำท่านเข้าสู่ระบบ) โดยแต่ละช่วงต้องค้างไม่ต่ำกว่า 800 ms เพื่อให้ผู้ใช้รับรู้ขั้นตอน
- คอลัมน์ input กว้าง ~360px, ช่องโปร่งใส border-bottom 1.5px พร้อม drop-shadow เมื่อตรวจสอบ; label ไม่มีพื้นหลังและลอยขึ้น (top -6px, scale 0.72); ปุ่ม toggle ใช้ไอคอนตาเส้นและเปลี่ยนเป็นมองขวาเมื่อโชว์รหัสผ่าน
- Message slot สูง 48px โปร่งใสตลอด หากมีสถานะให้ปรับ border/pastel ตาม mapping (`RATE_LIMITED`, `PENDING`, `DEGRADED` ฯลฯ)
- พฤติกรรมฟอร์ม: เมื่อเริ่มกระบวนการตรวจสอบ ปุ่ม “เข้าสู่ระบบ” จะถูกปิดใช้งานตราบใดที่สถานะเป็น `isVerifying` หรือ `success`; ข้อความบนปุ่มแสดง “กำลังตรวจสอบสิทธิ” พร้อมพื้นหลังไล่เฉดแดงอย่างน้อย 800 ms ก่อนเปลี่ยนเป็น “กำลังนำท่านเข้าสู่ระบบ” พร้อมพื้นหลังไล่เฉดเขียวอีกอย่างน้อย 800 ms แล้วสรุปด้วย “เข้าสู่ระบบสำเร็จ”; หากเกิดข้อผิดพลาดให้ใช้เอฟเฟกต์ `error-shake` กับกลุ่มฟอร์ม; ปุ่ม toggle รหัสผ่านต้องอัปเดต `aria-pressed` และสลับไอคอนเป็นตาเส้นมองขวาเมื่อเปิดเผยรหัส; เมื่อสถานะสำเร็จถูก dispatch ให้เพิ่มคลาส `page-fade-out` เพื่อลดความเด่นของหน้าก่อนนำทาง และข้อความใน message slot ต้องเคลียร์หรือจางหายภายใน 10 วินาที

แนวทาง component (Dependency-less)
- แยก component ตามหน้าที่: `LoginHero`, `LoginForm`, `PasskeyCTA`, `LoginAlerts`, `SupportFooter`, `LanguageToggle`
- Hook เฉพาะ UI เช่น `useLoginAccessibility()`, `usePasskeyAutoFocus()` ควรอยู่ภายใต้ `src/app/(public)/auth/login/hooks/` และรับ prop/state จาก store (`loginStore`) ผ่าน selector เพื่อเลี่ยงการผูกกับ service โดยตรง
- ใช้ state machine/reducer กลางจาก `packages/application/auth` ผ่าน context หรือ prop injection และห้ามประกาศตรรกะที่ซ้ำกับฝั่งเซิร์ฟเวอร์
- ข้อความ UI ต้องรองรับ i18n (TH/EN) โดยใช้ dictionary กลาง (`loginCopy.ts`) และหลีกเลี่ยง hardcode string ใน component

Interaction & Accessibility
- รองรับ Conditional UI: เมื่อ `autofill_ready` เป็น true ให้โฟกัส field username และซ่อนปุ่ม passkey จนกว่าจะมี sheet ปรากฏ
- Keyboard-first: ลำดับ Tab → Username → Password → Passkey CTA → Primary Submit → Support Links → Language Toggle; รองรับ `Shift+Tab` ย้อนกลับ
- Focus visible: ใช้ border `rgba(213,18,62,0.78)` + outline glow ตาม UI theme
- Screen reader: ระบุ `aria-live="polite"` บน Policy & Alert Region; ปุ่ม passkey ต้องอธิบายว่า “เข้าสู่ระบบด้วย Passkey (แนะนำ)”
- Error state: เมื่อรหัสผ่านผิดให้สั่น (keyframe subtle) ไม่เกิน 150ms, ป้องกัน motion ด้วย `prefers-reduced-motion`

Responsiveness & Device Handling
- Mobile ≤540px: ลด radius เป็น 22px, padding 24px, วางโลโก้เหนือฟอร์ม, ปรับ CTA เป็นเต็มความกว้าง
- Desktop ≥960px: สามารถเพิ่ม Hero Illustration (blur blob) ด้านหลัง พร้อมปรับ shadow ตาม theme
- Unsupported browser (ไม่มี passkey): แสดงการ์ด info สีฟ้าอ่อน พร้อมปุ่ม “ใช้รหัสผ่าน” และลิงก์คำแนะนำโหลด Chrome/Edge

การทดสอบ UI
- Storybook/Playwright visual: ต้องมีสถานะอย่างน้อย 6 ชุด (default, passkey ready, fallback password, policy review required, rate limit locked, unsupported browser)
- Accessibility scan: ใช้ `@playwright/test` กับ `axe-core` หรือ `npm run perf:lhci` (Accessibility ≥ 95) ก่อน merge
- Playwright scenario สำหรับ `RATE_LIMITED` ต้องตรวจว่า UI ปิดปุ่ม submit/passkey ตามค่า `retryAfterMs` และ countdown หมดเวลาแล้วจึงกลับมาใช้งานได้
- Contract test/visual ต้องยืนยันว่า `INVALID_CREDENTIALS` และ `ACCOUNT_NOT_FOUND` แสดงข้อความเดียวกัน (snapshot หรือ assertion)
- ตรวจสอบการแปล: Snapshot เทียบภาษาผ่าน unit test (`expect(translation.th.keys).toMatchObject(translation.en.keys)`)

กลุ่มหลักฐาน/การทดสอบ
- ฟังก์ชัน UI: Storybook diff, Playwright happy-path (passkey สำเร็จ, fallback, pending banner) จัดเก็บใน `docs/reports/evidence/auth-login/<date>/ui`
- Controller ↔ Gateway: integration test/server action mock เพื่อยืนยัน header (`X-KX-Retry-After-Ms`), error code, redirect payload บันทึกใน `docs/reports/evidence/auth-login/<date>/controller` และแนบผล assertion countdown
- ความปลอดภัย/Negative: Playwright จำลอง tier-0 lock, infrastructure degraded, temporary access ตรวจ sample audit (requestId/deviceId) ให้สอดคล้อง `AUTH_GATEWAY` และยืนยันว่า message ไม่เผยชื่อผู้ใช้/รายละเอียด tier
- อัปเดต `docs/reports/WORKLOG.md`, `docs/reports/TODO.md`, `docs/reports/REPORT*.md` ทุกครั้งที่รัน/เก็บหลักฐาน

ข้อจำกัด/หลีกเลี่ยงการซ้ำซ้อน
- หลีกเลี่ยงการก๊อปปี้ตรรกะจาก `AUTH_GATEWAY`; แสดงผลตาม response/header ที่ gateway ส่งเท่านั้น
- UX ใหม่ต้องยังรักษา policy/accessibility และแจ้งทีม Security หากเปลี่ยน flow passkey

> เมื่อทำ Stage 0 เสร็จ (เตรียมสเปก/หลักฐานก่อนพัฒนา) ให้พิมพ์ **STOP HERE**
