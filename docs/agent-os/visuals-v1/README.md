# KSIAM Agentic OS — Vector Architecture Visuals

ชุดแผนภาพภาษาไทยแบบ SVG เวกเตอร์ ซูมได้โดยตัวอักษรไม่แตก

## ดาวน์โหลด ZIP

ZIP นี้ให้ **GitHub สร้างจาก branch โดยอัตโนมัติ** จึงไม่ผ่านการอัปโหลด binary แบบเดิมที่ทำให้ไฟล์เสีย:

- [ดาวน์โหลด ZIP จาก GitHub](https://github.com/chestergrill/KSIAMERP_V2/archive/refs/heads/agent-os-visuals-v1.zip)

## เปิดภาพแยก

1. [`01-architecture-overview.svg`](./01-architecture-overview.svg) — ภาพรวมสถาปัตยกรรม
2. [`02-runtime-artifacts.svg`](./02-runtime-artifacts.svg) — Runtime artifacts และ authority boundary
3. [`03-collective-review-convergence.svg`](./03-collective-review-convergence.svg) — Event Store, Reducers, Review และ Convergence
4. [`04-compact-resume-graphs.svg`](./04-compact-resume-graphs.svg) — Compact/Resume และ Graph Boundaries

เปิด SVG ด้วย Chrome, Edge, Safari, Firefox, Figma, Inkscape หรือ Illustrator

## หลักการสำคัญ

- One Policy Graph, Many Entrypoints
- Minimal Context, Maximal Enforcement
- Conversation เป็น cache; Checkpoint เป็น state
- Permit คุมสิทธิ์; Evidence พิสูจน์ผลลัพธ์
- Agents propose; Reducers organize; Reviewers challenge; Evidence decides
- Implementer ห้ามปิดงานของตนเอง

## ขอบเขต

ไฟล์เหล่านี้เป็นเอกสารประกอบการออกแบบเท่านั้น ไม่เปลี่ยน runtime code, `CLAUDE.md`, `AGENTS.md`, Claims, Thread DB หรือสถานะ WU
