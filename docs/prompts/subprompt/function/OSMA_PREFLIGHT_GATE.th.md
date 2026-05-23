# OSMA_PREFLIGHT_GATE (TH) — Prompt เสริม

**v1.0.0** (2025-10-19) · **Status**: Ready for integration (P1 Validation · P2 Simulation · P3 Auto-Rollback Analytics)

## 1. วัตถุประสงค์
ด่านตรวจก่อนสั่งงานจริงใน loop **OSMA — Objective → Signal → Model → Action** เพื่อกันคำสั่งจากข้อมูลล่าช้า/ไม่ครบ/ไม่สอดคล้อง + ซิมผลกระทบ + คานารี + auto-rollback
**ผลลัพธ์**: ลด incident จากข้อมูลเพี้ยน/สต็อก/ราคา/โปรโมชัน · เพิ่มความเชื่อมั่นเมื่อ AI แปลงคำแนะนำเป็น action ใน ERP · รองรับ business guardrails (margin/stockout/GMV) + fairness (Exposure Gini, Catalog Coverage)

## 2. ขอบเขต
- ใช้กฎนี้ **ทุกครั้ง** ก่อน Action ที่กระทบ: ราคา, โปรโมชัน, การจัดเรียง/Exposure, การย้ายสต็อก, เปิด/ปิดสินค้า
- ถ้าด่านใดตก → block + คืน `BLOCKED(reason=...)` พร้อม details
- ผ่านทุกด่าน → **Canary Rollout เท่านั้น** + watch window + rollback rule

## 3. ด่านตรวจ 5 ขั้น (ต้องผ่านทั้งหมด)

| # | Gate | เกณฑ์ | Block code |
|---|---|---|---|
| 3.1 | **Freshness** | `sales ≤ 15m`, `stock ≤ 5m`, `price ≤ 5m` | `FRESHNESS_EXPIRED` |
| 3.2 | **Completeness** | row count ใน band 7-day min–max (tolerance ±10%) | `COMPLETENESS_OUT_OF_BAND` |
| 3.3 | **Consistency** | join-checksum SKU↔PRICE↔STOCK (mismatch ≤ 0.1%) | `CONSISTENCY_MISMATCH` |
| 3.4 | **Guardrail Simulation** | replay sandbox snapshot 24h → KPI delta (margin/stockout/GMV/CTR/CR) ตาม policy | `POLICY_BREACH` |
| 3.5 | **Canary Rollout** | release ≤ 5% pop + watch 30–60 min + rollback on KPI breach | `CANARY_BREACH` (rollback trigger) |

## 4. JSON Policy Template
```json
{
  "freshness_sla": {"sales_min": 15, "stock_min": 5, "price_min": 5},
  "completeness_band": {"window_days": 7, "tolerance_pct": 10},
  "consistency": {"join_keyset": ["sku","price","stock"], "max_mismatch_pct": 0.1},
  "guardrails": {
    "margin_min_delta_pct": -2.0, "stockout_max_delta_pt": 1.0,
    "gmv_min_delta_pct": -3.0, "ctr_min_delta_pt": -0.5
  },
  "fairness": { "exposure_gini_max": 0.65, "catalog_coverage_min_pct": 35 },
  "canary": { "share_pct_max": 5, "watch_min": 60, "auto_rollback": true }
}
```
ปรับค่าให้เหมาะกับโดเมนธุรกิจและความเสี่ยง

## 5. สถาปัตยกรรม (Hexagonal)
**Ports**: `ValidationPort` · `SimulationPort` · `RolloutPort` · `MetricsPort` · `PolicyPort`
**Inbound adapters**: Server Actions (`service/actions/*.ts`) + REST (`server/api/*.ts`)
**Outbound adapters**: Data providers (`service/datasource/*.ts`) · Sandbox (`service/sim/*.ts`) · Observability (`service/metrics/*.ts`)
**Folders**: `lib/security/preflight/` (rules+schemas) · `service/policy/` (load/cache JSON policy) · `service/sim/` (snapshot+replay) · `app/(routes)/...` (UI/workflow entry) · `test/preflight/`

## 6. Acceptance
☐ Action ต้องผ่าน 5 ด่านก่อนเสมอ · ☐ Result structured: `PASSED` | `BLOCKED(code, details)` · ☐ Release เริ่มที่ Canary ≤ 5% · ☐ Auto-Rollback เมื่อ KPI breach ใน watch window · ☐ Audit trail (Service + Event Store + correlation id) · ☐ Dashboard pass/fail per gate

## 7. Hook Pattern (ชื่อไฟล์ตัวอย่าง)
`service/actions/promo.apply.ts` → `preflight.validate()` → `sim.run()` → `rollout.canary()`
`service/preflight/validate.ts` (freshness+completeness+consistency rules)
`service/sim/replay.ts` (snapshot id + action plan → KPI delta)
`service/rollout/canary.ts` (population, watch window, rollback)

## 8. Tests
**Unit**: Freshness (mock TS เกิน SLA → block) · Completeness (rows หลุด band) · Consistency (mismatch > 0.1%) · Simulation (margin −2.5% < −2.0% → block) · Canary (enforce ≤ 5% + rollback เมื่อ stockout +1.2pt)
**Integration**: discount path (ตก Freshness → update → ผ่าน → ตก Policy → ปรับ → ผ่าน → canary) · ranking path (Exposure Gini + Catalog Coverage band)

## 9. Observability
**Metrics**: `pass_rate_per_gate`, `block_rate_by_reason`, `time_to_validate_ms`, `canary_population`, `rollback_count`
**Log**: correlation id, snapshot id, policy version, block reason
**Dashboard**: pass/fail per gate + KPI delta สำหรับ watch window

## 10. Security
- Server Action ต้องตรวจ role/permission ก่อนเสมอ
- Policy load จาก secure config store + version pinning
- Manual override เฉพาะ role ที่มีสิทธิ์ + audit trail

## 11. Master Prompt Hook (embed)
> "ก่อนสั่งงานจริง เรียก `OSMA_PREFLIGHT_GATE` ด้วย `objective`, `signals_at`, `action_plan`, `policy_version`. ระบบตรวจ 5 ด่าน (Freshness/Completeness/Consistency/Simulation/Canary). ถ้าไม่ผ่าน → `BLOCKED(code, details)`. ถ้าผ่าน → canary rollout เท่านั้น + `watch_min` + `auto_rollback`."

Payload:
```json
{
  "objective": "ลดราคาโปรโมชันหมวด A",
  "signals_at": "2025-10-19T12:00:00+07:00",
  "action_plan": {"type":"discount","value_pct":10,"scope":"category:A"},
  "policy_version": "v2025.10.19-01"
}
```

## 12. Non-Goals
- ไม่ออกแบบ sandbox engine เชิงลึก (กำหนดเฉพาะ interface contract)
- ไม่ครอบคลุม policy เฉพาะอุตสาหกรรม (ทีม product ปรับเอง)

## 13. Install Checklist
☐ SLA ต่อสัญญาณ (sales/stock/price/catalog) · ☐ 7-day min–max band รายวัน · ☐ join-checksum + threshold 0.1% · ☐ sandbox snapshot 24h + replay script · ☐ Policy guardrails (margin/stockout/GMV/CTR) + fairness (gini/coverage) · ☐ Canary router (≤5%) + watch + auto-rollback · ☐ Dashboard pass/fail + KPI delta

## Changelog
v1.0.0 (2025-10-19) — รุ่นแรก: 5 ด่าน, JSON policy template, fairness metrics, Hexagonal + Server Actions/REST, แผนทดสอบ, install checklist
