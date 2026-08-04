# KSIAM Agentic OS — Visual Architecture Pack

> **Deprecated:** ZIP เดิมใน branch นี้เสียจากการอัปโหลด binary ผ่าน connector และถูกลบแล้ว

## ชุดดาวน์โหลดที่แก้แล้ว

ชุดใหม่ commit SVG เป็นไฟล์ต้นฉบับ และใช้ ZIP ที่ GitHub สร้างจาก branch ดาวน์โหลดเฉพาะกิจ:

- [ดาวน์โหลด ZIP ที่แก้แล้ว](https://github.com/chestergrill/KSIAMERP_V2/archive/refs/heads/agent-os-visuals-download-v1.zip)
- [เปิด branch ดาวน์โหลดเฉพาะภาพ](https://github.com/chestergrill/KSIAMERP_V2/tree/agent-os-visuals-download-v1)
- [เปิด README ของชุดใหม่](https://github.com/chestergrill/KSIAMERP_V2/blob/agent-os-visuals-download-v1/README.md)

## สาเหตุและการแก้ไข

ไฟล์ ZIP เดิมถูกส่งผ่านเส้นทางอัปโหลด binary ที่ไม่รักษา archive ตามที่ตั้งใจ ผู้ใช้จึงดาวน์โหลดได้แต่แตกไฟล์ไม่ได้

ชุดใหม่หลีกเลี่ยงปัญหานี้โดย:

1. เก็บ SVG เป็น UTF-8 source files แยกกัน
2. ตรวจ XML และ render ด้วย Inkscape
3. เปรียบเทียบ Git blob SHA กับไฟล์ที่ทดสอบ
4. ให้ GitHub สร้าง archive ZIP จาก branch อัตโนมัติ

ไฟล์เหล่านี้เป็นเอกสารประกอบการออกแบบเท่านั้น ไม่เปลี่ยน runtime code, `CLAUDE.md`, `AGENTS.md`, Claims, Thread DB หรือสถานะ WU
