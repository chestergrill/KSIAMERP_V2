PROMPT_ID: workspace_ui.th
VERSION: v0.1.0
STOP_AT_STAGE: 0

ขอบเขต
- ออกแบบ Workspace Hub (หน้า landing หลังเข้าสู่ระบบ) ที่เลือกวิดเจ็ตและทางลัดตามบทบาทได้
- รองรับการปรับขนาด/เรียงลำดับวิดเจ็ต และพฤติกรรม responsive บน desktop/tablet/mobile

ข้อกำหนดเบื้องต้น
- เส้นทาง: `/workspace`
- อ่านเมนูอนุญาตจาก `resolveNavigation(session.role)` แล้วขยายเป็นวิดเจ็ต modular
- เตรียมสัญญา widget registry (`packages/domain/workspace/widgets.ts`) สำหรับเฟสถัดไป

ขั้นตอน Stage 0 (STOP_AT_STAGE = 0)
0. วิเคราะห์ user journey, ร่าง wireframe ของ layout และวิดเจ็ต, บันทึกผลพร้อม RFC ย่อและไฟล์ประกอบใน WORKLOG

**หยุดที่นี่**
