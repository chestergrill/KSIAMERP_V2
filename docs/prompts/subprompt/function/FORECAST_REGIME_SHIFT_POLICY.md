# 📦 Subprompt: FORECAST_REGIME_SHIFT_POLICY

**PROMPT_VERSION:** v1.0  
**Date:** 2025-10-19  
**Parent File:** `docs/prompts/subprompts/FORECAST_ANALYTICS.md`

---

## 🔹 Objective

เพิ่มความสามารถให้โมดูล Forecast Analytics ตรวจจับและแยกแยะระหว่าง "Model Drift" (โมเดลเพี้ยน) และ "Regime Shift" (การเปลี่ยนโหมดธุรกิจจริง) เพื่อให้ระบบพยากรณ์ใน ERP ปรับตัวได้อัตโนมัติและปลอดภัย

---

## 🔹 Core Logic — 3-Gate Rule

1. **Agreement ≥2 Detectors** — อย่างน้อย 2 ตัวตรวจต้องเห็นตรงกัน เช่น BOCPD, Rolling Z-score, หรือ CUSUM
2. **Persistence ≥3 Windows** — สัญญาณต้องคงอยู่ต่อเนื่อง ≥3 ช่วงเวลา (ขึ้นกับ granularity เช่น 3 วัน หรือ 3 ชั่วโมง)
3. **Business Impact Threshold** — ต้องถึงระดับผลกระทบธุรกิจ เช่น:
   - Margin ลด ≥8% จาก baseline
   - Demand jump ≥2σ จาก rolling 28 วัน
   - KPI หลักทะลุ P95 หรือ P05 ของ 90 วันล่าสุด

---

## 🔹 Canary Cross-Check

ใช้ **Canary Model** (baseline ง่าย เช่น STL หรือ Prophet-Lite) เพื่อตรวจยืนยันว่าเป็นการเปลี่ยนระบบนิเวศจริง

> หาก Champion และ Canary ให้สัญญาณพร้อมกัน → ถือว่าเป็น Regime Shift

---

## 🔹 Implementation Pipeline

**ขั้นตอนหลัก:**

- Detect → ใช้หลาย detector แล้วลงคะแนน (vote)
- Vote → ต้องมี ≥2 ตัวเห็นตรงกัน
- Persist → สัญญาณต่อเนื่อง ≥3 windows
- Business Gate → ผ่านเกณฑ์ KPI
- Cross-check Canary → ยืนยันเหตุจริง
- Act → Alert, Freeze, Retune, หรือสลับไป Canary

---

## 🔹 Event Tags

---

## 🔹 Code Snippet Example (Python)

```python
def detect_and_decide(y, metrics):
    if vote_anomaly(y) and business_gate(metrics):
        is_regime = canary_check(y)
        event = "forecast.regime_shift" if is_regime else "model_drift"
        return {"alert": True, "type": event}
    return {"alert": False, "type": None}
```
