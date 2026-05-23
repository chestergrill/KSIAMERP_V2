# 🧩 Prompt: Ranker Adjuster Module (Cold‑Start Safe Discovery)

**Version:** v1.0.0\
**Category:** Recommendation System / ERP Integration\
**Added by:** System AI Architect\
**Date:** 2025‑10‑19

------------------------------------------------------------------------

## 🎯 Objective

เพิ่มโมดูล "Ranker Adjuster"
เพื่อให้ระบบแนะนำสินค้าสามารถค้นพบสินค้าหรือคอนเทนต์ใหม่ได้
โดยไม่กระทบต่อ CTR/CVR รวม ใช้แนวคิด Expected vs Actual Exposure
พร้อมสูตร soft‑penalty แบบ tanh‑cap และมี evaluator แบบ IPS/DR
สำหรับประเมินผลอย่างยุติธรรม

------------------------------------------------------------------------

## 🔧 Core Concept

1.  **Expected Exposure** = CTR พยากรณ์ × ปริมาณทราฟฟิก
2.  **Actual Exposure** = จำนวนการแสดงจริง (weighted impression)
3.  **Gap** = Actual -- Expected\
    → ใช้สูตรปรับคะแนน:\
    (Score'\_i = Score_i × \[1 - α · tanh(Gap_i / σ)\])\
    และจำกัดไม่เกิน ±10% ต่อรอบ
4.  เก็บ Snapshot (expected, actual, gap) ลงฐานข้อมูลเพื่อ audit
    และวิเคราะห์ย้อนหลัง
5.  ใช้ Guardrails ป้องกันของที่ไม่ควรบูสต์ (เช่น stock หมด, margin ต่ำ,
    prohibit list)

------------------------------------------------------------------------

## 🧠 Implementation Summary

  ---------------------------------------------------------------------------
  Layer            Component                       Function
  ---------------- ------------------------------- --------------------------
  **Domain**       `RankerAdjusterService`         คำนวณ factor จาก gap +
                                                   tanh‑cap

                   `policies.ts`                   ฟังก์ชัน tanhAdjust,
                                                   capFactor

  **Ports**        CTRModelPort, TrafficPort,      แยก I/O ชัดเจนตาม
                   ExposureRepoPort, LoggerPort    Hexagonal

  **Infra          CTRModelAdapter,                ตัวอย่างใช้งานจริง
  Adapters**       ExposureRepoPrisma,             
                   LoggerConsole                   

  **Interface**    `/server/routes/reco/rank.ts`   REST / Server Action
                   และ `app/actions/reco/rank.ts`  

  **Evaluator**    IPS, DR                         ใช้คำนวณ CTR แบบ unbiased
                                                   จาก log data
  ---------------------------------------------------------------------------

------------------------------------------------------------------------

## ⚙️ Configuration

``` ts
alpha: 0.1
sigma: 50
maxBoostPct: 0.1
maxSuppressionPct: 0.1
cooldownMinutes: 15
```

Guardrails: baseScore ≥ 0.01, prohibitList, stockOk()

------------------------------------------------------------------------

## 📊 Metrics & Guardrails

-   CTR/CVR รวม (guardrail)
-   Exposure Gini, Catalog Coverage (fairness)
-   Discovery %, Revenue %, Loss Ratio ≤ 1%
-   Log retention ≥ 7 วัน

------------------------------------------------------------------------

## 🧩 Integration Example

    POST /reco/rank
    {
      "contextKey": "homepage",
      "traffic": 1500,
      "items": [
        {"itemId":"A001","baseScore":0.8,"slot":0},
        {"itemId":"A002","baseScore":0.6,"slot":1}
      ],
      "prohibitList": ["A999"],
      "oos": ["A777"]
    }

**Response:** รายการคะแนนที่ถูกปรับ + factor + reason

------------------------------------------------------------------------

## 🧮 Evaluation (Offline A/B)

``` ts
ipsCTR(events)  // importance-weighted CTR
drCTR(events, qHat) // doubly robust CTR
```

ใช้ log ของนโยบายเดิมในการประเมินการเปลี่ยน ranker โดยไม่ต้องรันจริง

------------------------------------------------------------------------

## ✅ Deliverables

-   TypeScript implementation (Hexagonal)
-   Prisma schema สำหรับ exposureAggregation
-   Jest test stub
-   Prompt นี้เพิ่มใน `master_prompt/analytics/reco_adjuster.md`

------------------------------------------------------------------------

## 📘 Reference

-   Rosenbaum & Rubin (1983) --- Propensity score methods\
-   Dudík et al. (2011) --- Doubly Robust Policy Evaluation\
-   Joachims et al. --- Unbiased Learning‑to‑Rank

------------------------------------------------------------------------

**Prompt Usage:**\
\> ใช้เพื่อเพิ่ม Ranker Adjuster เข้ากับระบบแนะนำสินค้าใน ERP หรือ
analytics pipeline โดยไม่ลดรายได้รวม
และทำให้สินค้าหรือคอนเทนต์ใหม่มีโอกาสถูกค้นพบมากขึ้น
