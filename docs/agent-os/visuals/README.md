# KSIAM Agentic OS — Visual Architecture Pack

> **Deprecated:** ZIP เดิมใน branch นี้เสียจากการอัปโหลด binary ผ่าน connector และไม่ควรใช้งาน

## ชุดใหม่ที่แก้แล้ว

ชุดใหม่เก็บแผนภาพเป็นไฟล์ SVG ต้นฉบับ และใช้ ZIP ที่ GitHub สร้างจาก branch โดยอัตโนมัติ:

- [ดาวน์โหลด ZIP ที่แก้แล้ว](https://github.com/chestergrill/KSIAMERP_V2/archive/refs/heads/agent-os-visuals-v1.zip)
- [เปิดรายการ SVG ทั้งหมด](https://github.com/chestergrill/KSIAMERP_V2/tree/agent-os-visuals-v1/docs/agent-os/visuals-v1)
- [เปิด README ของชุดใหม่](https://github.com/chestergrill/KSIAMERP_V2/blob/agent-os-visuals-v1/docs/agent-os/visuals-v1/README.md)

## สาเหตุ

ไฟล์ `KSIAM_Agentic_OS_SVG_Pack.zip` เดิมถูกส่งผ่านเส้นทางอัปโหลด binary ที่ไม่รักษาไฟล์ ZIP ตามที่ตั้งใจ แม้จะมีชื่อ `.zip` แต่ผู้ใช้แตกไฟล์ไม่ได้

ชุดใหม่หลีกเลี่ยงปัญหานี้โดย:

1. commit SVG เป็น text source files แยกกัน
2. ให้ GitHub สร้าง archive ZIP จาก branch
3. เปิดให้ดูหรือดาวน์โหลด SVG ทีละไฟล์ได้โดยไม่ต้องใช้ ZIP

ไฟล์เหล่านี้เป็นเอกสารประกอบการออกแบบเท่านั้น ไม่เปลี่ยน runtime code, `CLAUDE.md`, `AGENTS.md`, Claims, Thread DB หรือสถานะ WU
