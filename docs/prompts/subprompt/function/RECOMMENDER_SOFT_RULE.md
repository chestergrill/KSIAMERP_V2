# 🧠 Prompt Module: Soft Penalty Rule for Recommender Systems

**Version:** v1.0\
**Category:** AI Recommendation / ERP Business Rule Layer\
**File:** `docs/prompts/subprompts/RECOMMENDER_SOFT_RULE.md`

------------------------------------------------------------------------

## 🎯 Purpose

เพิ่มความยืดหยุ่นของระบบแนะนำสินค้า (recommender/ranker) ใน ERP
โดยให้เคารพข้อกำหนดทางธุรกิจ (เช่น margin, stock, rating)
โดยไม่ทำให้ลิสต์ผลลัพธ์ว่างเปล่า ด้วยการแปลง "กฎแข็ง (hard filter)"
บางส่วนเป็น "โทษแบบนิ่ม (soft penalty)"

------------------------------------------------------------------------

## 💡 Core Concept

-   ใช้หลักการแบ่งกฎออกเป็น 2 ประเภท:
    1.  **Critical / Compliance Rules** → ตัดทิ้งเสมอ (Hard Filter)
    2.  **Business Preference Rules** → ลดคะแนน (Soft Penalty)

------------------------------------------------------------------------

## ⚙️ Scoring Formula Example

``` python
score' = base_score 
        - λ1 * max(0, margin_floor - item.margin)
        - λ2 * max(0, stock_floor - item.stock)
        - λ3 * max(0, rating_floor - item.rating)
```

-   `base_score`: คะแนนจากโมเดล (เช่น ความนิยม, การคลิก,
    ความสัมพันธ์กับลูกค้า)
-   `λ`: ค่าความแรงของโทษ ปรับจูนได้ตามความต้องการธุรกิจ

------------------------------------------------------------------------

## 🧩 Implementation Guide

1.  **Config Layer**
    -   เก็บเกณฑ์ (`margin_floor`, `stock_floor`, `rating_floor`)
        ในฐานข้อมูล config
    -   รองรับ override ระดับ category หรือ supplier
2.  **Ranking Engine**
    -   โหลด config และคำนวณ `soft_penalty_score`
    -   รวมเข้ากับโมเดล recommendation ก่อน sort
3.  **Monitoring & Adjustment**
    -   ตรวจสอบ KPI เช่น "Exposure Gini", "Catalog Coverage"
    -   ปรับ λ ให้ได้สมดุลระหว่างผลกำไรและความหลากหลายของสินค้า

------------------------------------------------------------------------

## 📊 Example Scenario

  Rule Type    Condition        Action
  ------------ ---------------- ----------
  Compliance   Product banned   Exclude
  Business     Margin \< 15%    -5 คะแนน
  Business     Stock \< 5       -2 คะแนน
  Business     Rating \< 4.2    -3 คะแนน

------------------------------------------------------------------------

## 🧠 Integration Note

สามารถนำไปใช้ในโมดูลต่อไปนี้ของ KHYBRID ERP: -
**SALES_RECOMMENDER_ENGINE** - **INVENTORY_AUTOORDER** -
**PROMOTION_PLANNER**

------------------------------------------------------------------------

## ✅ Prompt Snippet for Master Prompt

``` markdown
### RECOMMENDER_SOFT_RULE
ระบบแนะนำสินค้าใช้หลัก “Soft Penalty Rule” โดยกฎธุรกิจทั่วไปจะไม่ถูกตัดทิ้งทันที แต่ลดคะแนนแทน เพื่อคงความยืดหยุ่นในการแนะนำสินค้า และป้องกันปัญหาลิสต์ว่างในสถานการณ์ข้อมูลไม่ครบถ้วน
```
