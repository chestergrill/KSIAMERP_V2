PROMPT_ID: redirect_orchestrator.th
VERSION: v0.1.0
STOP_AT_STAGE: 0

ขอบเขต
- สร้างโมดูลกลางสำหรับคำนวณปลายทาง redirect โดยอาศัย JSON payload
'trigger' และ 'context'
- รองรับทั้ง server action, client component, Playwright test และ CLI script โดยไม่ฮาร์ดโค้ด path

ข้อกำหนด
1. นิยามประเภท `RedirectTrigger`, `RedirectPayload`, `RedirectDecision` ในไฟล์เดียวและ export ได้ทั่วระบบ
2. วางกฎการตัดสินใจไว้ใน config เดียว (`redirectConfig`) และแยก logic sanitize path ออก (`redirectService`)
3. ต้องอนุญาตการเพิ่ม rule ใหม่โดยไม่แตะ UI/flow เดิม (เช่น ขยาย mapping ใน config)
4. ผลลัพธ์ต้องปลอดภัย (sanitize path, fallback เมื่อ path ไม่ปลอดภัย)
5. เขียน unit test ครอบคลุม rule หลักและกรณี unsafe path
6. เอกสาร README ระบุวิธีใช้งานและตัวอย่าง payload/trigger

ขั้นตอน Stage 0
0. สร้างโมดูล + test + docs ตามข้อกำหนด (ยังไม่เชื่อมกับ flow อื่น)

**หยุดที่นี่**
