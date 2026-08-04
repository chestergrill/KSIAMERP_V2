# KSIAM Agentic OS — Vector Architecture Download Pack

ชุดดาวน์โหลดนี้มีเฉพาะแผนภาพภาษาไทยแบบ SVG เวกเตอร์ ซูมได้โดยตัวอักษรไม่แตก

## ดาวน์โหลด ZIP

- [ดาวน์โหลด ZIP ที่ GitHub สร้างอัตโนมัติ](https://github.com/chestergrill/KSIAMERP_V2/archive/refs/heads/agent-os-visuals-download-v1.zip)

## ไฟล์ในชุด

1. [`01-architecture-overview.svg`](./01-architecture-overview.svg) — ภาพรวมสถาปัตยกรรม
2. [`02-runtime-artifacts.svg`](./02-runtime-artifacts.svg) — Runtime artifacts และ authority boundary
3. [`03-collective-review-convergence.svg`](./03-collective-review-convergence.svg) — Event Store, Reducers, Review และ Convergence
4. [`04-compact-resume-graphs.svg`](./04-compact-resume-graphs.svg) — Compact/Resume และ Graph Boundaries

เปิด SVG ด้วย Chrome, Edge, Safari, Firefox, Figma, Inkscape หรือ Illustrator

## การตรวจสอบ

SVG ทั้ง 4 ไฟล์ผ่าน:

- XML parse
- Inkscape render
- Git blob SHA comparison ระหว่างไฟล์ที่ทดสอบกับ blob ที่ commit

ไฟล์เหล่านี้เป็นเอกสารประกอบการออกแบบเท่านั้น ไม่เปลี่ยน runtime code, `CLAUDE.md`, `AGENTS.md`, Claims, Thread DB หรือสถานะ WU
