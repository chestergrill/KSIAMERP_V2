# ADR-2026-05-01 — Dual Service Layer Decision

**WU**: [WU-101](../EXECUTION_PLAN.md) · **Status**: ✅ **DECIDED** (2026-05-15) → **Option C (Dual-track)**
**Date**: 2026-05-15 · **Decided by**: Project owner (via AskUserQuestion) · **Advisors**: Codex + erp-module-architect + erp-security-reviewer
**Risk**: 🟠 HIGH — blocks Phase 2 (WU-201..210); affects ทุกโมดูล P2/P3 ที่จะสร้าง

## 1. Context

KX ERP มี **service layer 2 ที่** ขนานกัน:

| Layer | Path | Lines | สถานะ | บทบาท |
|---|---|---:|---|---|
| **Legacy** | `service/` (project root) | ~700 | 🟢 **Working** | 11 service files; ใช้ผ่าน `@/lib/adapters/database`; เรียกจาก app/api/* และ app/(protected)/* |
| **Hexagonal target** | `src/domain/services/` | 26 | ⚠️ **Stub only** | `auth/webauthn.ts` (TODO returns fake data); `ports/framework.ts` (43 lines abstract HTTP contract) |

**Detail ของ service/ legacy:**
- `service/auth/*` — passkey (122), password (127), challenge (17), deviceApproval (79), deviceApproverToken (85), rateLimiter (133)
- `service/audit/auditLogService.ts` (64)
- `service/rbac/rbacService.ts` (51) — อ้าง `@/lib/config/appNavigation` (UI config)
- `service/users/userService.ts` (30)
- `service/deploy/featureControlService.ts`
- Cross-service imports มี (passwordService → userService + deviceApprovalService)

**Detail ของ src/domain:**
- `src/domain/ports/framework.ts` — framework abstraction (Next.js/Express swappable kernel)
- `src/domain/services/auth/webauthn.ts` — เป็น stub TODO ที่ "Replace with real implementation"
- ถูก call เฉพาะใน `src/lib/adapters/framework/node-http.ts` (transport demo)

**MASTER_PROMPT §1** กำหนด Hexagonal target = `src/domain/services/**` แต่ implementation จริงไม่ตรง → drift ทุกครั้งที่อ้างถึง

**กระทบ:**
- WU-201 (Prisma schema GL/MC/WF) — schema เพิ่มได้ แต่ service จะวางที่ไหน?
- WU-203..208 (GL/MC/WF/AR/AP/PRC implementation) — ทุก agent (`erp-module-architect`) ต้องรู้ก่อนเริ่ม scaffold
- New code = drift เพิ่มเรื่อยๆ ถ้าไม่ตัดสินใจ

---

## 2. Decision Options

### **Option A — Keep `service/` (root), deprecate `src/domain/services/`**

**ทำอย่างไร**: ลบ stub ที่ `src/domain/services/auth/webauthn.ts` · keep `service/*` เป็น canonical · update MASTER_PROMPT ระบุ `service/<module>/` เป็น service layer · `src/domain/ports/` ยังคงเป็น framework kernel (separate concern)

**Pros**:
- ✅ **Zero migration cost** — 700+ lines ทำงานอยู่แล้ว
- ✅ ไม่กระทบ test suite ที่มี (28 files พึ่ง path เดิม)
- ✅ Stage 0 ใกล้ปิด — ไม่เพิ่ม blocker ใหม่
- ✅ Phase 2 start ได้ทันที (WU-201 unblocked)
- ✅ Cross-service imports ทำได้ตามปกติ (passwordService → userService)

**Cons**:
- ❌ **Diverge จาก Next.js convention** ที่ใส่ทุกอย่างใน `src/`
- ❌ `service/` ที่ root ดูแปลก (ไม่ใช่ Next.js standard)
- ❌ ไม่มี "ports" abstraction ที่ชัดเจน → testing ยากกว่า Hexagonal pure
- ❌ ขัดกับ MASTER §1 ที่เขียนว่า Hexagonal — ต้องแก้ MASTER

**Effort**: 1h (ลบ stub + แก้ MASTER §1 + ADR)

---

### **Option B — Migrate ไป `src/domain/services/`, deprecate `service/`**

**ทำอย่างไร**: ย้าย 11 service files จาก `service/` → `src/domain/services/<module>/` · เพิ่ม ports interfaces ใน `src/domain/ports/<module>.ts` · adapters ใน `src/lib/adapters/<module>/` ถ้าจำเป็น · update ทุก import path (~10-30 files) · run all tests

**Pros**:
- ✅ **True Hexagonal** — ports/adapters แยกชัดเจน
- ✅ Next.js convention (ทุกอย่างใน `src/`)
- ✅ Testing ง่ายขึ้น (mock ports)
- ✅ Long-term sustainable + scalable
- ✅ ตรงกับ MASTER §1 ปัจจุบัน

**Cons**:
- ❌ **Breaking change** — กระทบ ~20-30 callers
- ❌ Migration cost ~8-12h (ย้าย + แก้ imports + verify tests)
- ❌ Risk ของ regression ใน auth flow (security-critical)
- ❌ ต้องทำเป็น big-bang หรือ phased (เพิ่ม coordination overhead)
- ❌ ขัดจังหวะ Stage 0 closure (WU-102 ต้อง re-test หลัง migrate)

**Effort**: 8-12h migration + 4h regression testing

---

### **Option C — Dual-track: keep `service/`, ใช้ `src/domain/services/` สำหรับโมดูลใหม่**

**ทำอย่างไร**: keep `service/{auth,audit,rbac,users,deploy}` เป็น "legacy/platform layer" · โมดูลใหม่ (GL/MC/WF/AR/AP/PRC ใน Phase 2) วางที่ `src/domain/services/<module>/` พร้อม ports · MASTER §1 ระบุชัดเจน 2 zones — "platform legacy" vs "business domain new" · over time, ตัดสินใจ migrate platform layer ใน Phase 4

**Pros**:
- ✅ **No migration cost ตอนนี้** — service/* ทำงานต่อ
- ✅ Phase 2 start ได้ทันที — แต่ใช้ Hexagonal pure สำหรับโมดูลใหม่
- ✅ ทดลอง Hexagonal pattern จริงผ่าน WU-203 (GL) ก่อน commit ทั้งระบบ
- ✅ Migration เป็น optional ในอนาคต (Phase 4)
- ✅ Risk ต่ำสุด

**Cons**:
- ⚠️ Mixed pattern — 2 conventions อยู่ใน repo (สับสนสำหรับคนใหม่)
- ⚠️ Cross-zone calls (เช่น GL needs audit) — ต้องตัดสินใจ direction: ใหม่ → เก่าได้ไหม?
- ⚠️ Long-term debt ถ้าไม่ commit migrate
- ⚠️ Agent ต้องรู้ทั้ง 2 patterns

**Effort**: 30 min (เขียน boundary policy + แก้ MASTER + ADR)

---

## 3. Recommendation Matrix

| Criterion | Option A (Keep service/) | Option B (Migrate src/domain/) | Option C (Dual-track) |
|---|:---:|:---:|:---:|
| **Time to Phase 2 start** | ⭐⭐⭐ ทันที | ⭐ ช้า 8-12h | ⭐⭐⭐ ทันที |
| **Stage 0 impact** | ⭐⭐⭐ no impact | ⭐ re-test required | ⭐⭐⭐ no impact |
| **Long-term clean** | ⭐ root pollution | ⭐⭐⭐ pure Hexagonal | ⭐⭐ mixed |
| **Risk of regression** | ⭐⭐⭐ zero | ⭐ medium (auth flow) | ⭐⭐⭐ zero |
| **Agent clarity** | ⭐⭐⭐ 1 pattern | ⭐⭐⭐ 1 pattern | ⭐⭐ 2 patterns |
| **Conformance to MASTER §1** | ⭐ requires MASTER edit | ⭐⭐⭐ matches as-is | ⭐⭐ partial |
| **Effort cost** | ⭐⭐⭐ 1h | ⭐ 12-16h | ⭐⭐⭐ 30min |

**Codex's recommendation** (advisory): **Option C** — pragmatic balance:
1. ไม่ block ทันที (Phase 2 start ได้)
2. ทดลอง Hexagonal pure ผ่าน WU-203 GL ก่อน — ถ้า works smoothly → migrate platform ใน Phase 4 (Option B becomes incremental)
3. Risk ต่ำสุด
4. Optionality preserved

**But**: ถ้าทีมต้องการ **เร็วและ pragmatic** → Option A; ถ้าต้องการ **clean architecture ตั้งแต่เริ่ม** → Option B (รับ cost ปัจจุบัน)

---

## 4. Acceptance Criteria (WU-101)

- [ ] เลือก Option A / B / C ชัดเจน (decision recorded)
- [ ] เพิ่ม §1 ใน MASTER_PROMPT.{en,th}.md ระบุ canonical service location
- [ ] WORKLOG entry บันทึก decision + rationale + date
- [ ] CLAIMS.json: WU-101 status → done
- [ ] (ถ้า Option B/C) — สร้าง follow-up WU สำหรับ migration steps

---

## 5. Decision — ✅ Option C (Dual-track)

**Status**: ✅ DECIDED · **Date**: 2026-05-15 · **Decided by**: Project owner

### Selected
**Option C — Dual-track**: keep `service/` เป็น platform legacy layer; โมดูลใหม่ทั้งหมดใน Phase 2+ ใช้ `src/domain/services/<module>/` + ports

### Boundary Policy (กติกาที่ MASTER §1 จะต้องระบุ)

| Zone | Path | ใช้สำหรับ | Service layer signature |
|---|---|---|---|
| **Platform legacy** | `service/{auth,audit,rbac,users,deploy}/` | service ที่มีอยู่แล้ว ใช้งานจริง | direct functional exports (current style) |
| **Domain (Hexagonal)** | `src/domain/services/<module>/` + `src/domain/ports/<module>.ts` | โมดูลใหม่ทั้งหมด (GL, MC, WF, AR, AP, PRC, P3 modules) | ports interface + service implementation |
| **Adapter** | `src/lib/adapters/<concern>/` | adapter implementations (DB, framework, ฯลฯ) — ไม่เปลี่ยน |

### Cross-Zone Call Direction

```
✅ Allowed:  src/domain/services/<new> → service/<platform-legacy>
             (เช่น GL → audit/rbac/users — ใช้ผ่าน plain function import)

❌ Forbidden: service/<platform-legacy> → src/domain/services/<new>
             (กัน reverse dependency; platform layer ต้องเป็น base, ไม่ depend ขึ้น)

✅ Allowed:  src/domain/services/<a> → src/domain/services/<b> via ports
             (cross-module ต้องผ่าน ports — testable)
```

### Migration timeline

- **Phase 2 (now)**: ทุกโมดูลใหม่ → `src/domain/services/<module>/` + ports
- **Phase 3-4**: ประเมิน — ถ้า Hexagonal pattern smooth → migrate platform legacy (service/auth ฯลฯ) แบบ incremental (1 module ที่ time)
- **No big-bang migration** — ลด regression risk

### Rationale
1. ไม่ block Phase 2 start (Stage 0 ปิดไปแล้ว 50% — ห้ามเพิ่ม blocker)
2. ทดลอง Hexagonal pure ผ่าน WU-203 (GL) ก่อน commit ทั้งระบบ — ถ้า works → Phase 4 migrate platform; ถ้าไม่ → adjust pattern ก่อน escalate
3. Risk regression ต่ำสุด (auth flow ไม่กระทบ)
4. Optionality preserved — สามารถ collapse เป็น Option A หรือ B ภายหลังได้

### Trade-offs ที่รับรู้
- Mixed pattern ใน repo (2 conventions) — บรรเทาโดย MASTER §1 + agent docs ระบุชัด zone
- Long-term debt ถ้าไม่ตัดสินใจ migrate ใน Phase 4 — จัดเป็น follow-up WU ใน MODULE_ROADMAP

### Apply Actions (this commit)
- ✅ MASTER_PROMPT.{en,th}.md §1.3 + §1.4 — เพิ่ม "Service Layer Convention (Dual-track)" + cross-zone direction rules
- ✅ Bump PROMPT_VERSION v4.20.0 → v4.21.0 (minor — เพิ่ม section)
- ✅ status.json: promptVersion + timestamp
- ✅ REPORT.md / REPORT_th.md executive summary
- ✅ WORKLOG entry บันทึก decision
- ✅ CLAIMS.json: WU-101 → done
- ⚠️ Followup WU (future): "Phase 4 incremental migration of platform legacy"

### Sanity check ก่อน start Phase 2
- ทุก agent (`erp-module-architect`) ต้องอ่าน MASTER §1.4 ก่อน scaffold
- WU-201 (GL Prisma schema) เป็น first test — schema เพิ่มที่ `prisma/schema.prisma` (single source) แต่ service code → `src/domain/services/gl/`

---

## 6. References
- MASTER_PROMPT.{en,th}.md §1 Architectural Principles
- EXECUTION_PLAN.md WU-101
- erp-module-architect.md (agent ที่อ้างถึง dual architecture)
- erp-security-reviewer.md (agent ที่ flag drift)
- This ADR location: `docs/reports/decisions/ARCHITECTURE_DECISION_2026-05.md`
