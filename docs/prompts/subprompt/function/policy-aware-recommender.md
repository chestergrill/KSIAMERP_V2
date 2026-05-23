# Prompt: ระบบแนะนำที่คำนึงถึงนโยบายธุรกิจ (Policy-Aware Recommender)

## เป้าหมาย

สร้างระบบแนะนำที่คำนึงถึงนโยบายธุรกิจ เช่น ข้อจำกัดด้านสต็อก กำไร
และความสามารถในการจัดส่ง เพื่อให้ AI
สามารถให้คำแนะนำที่ปลอดภัยและนำไปใช้จริงใน ERP ได้โดยไม่ชนข้อจำกัด

## โครงสร้างสถาปัตยกรรม

-   **Policy Layer**: ดึงกติกาสดจาก ERP (เช่น margin floor, stock floor,
    SLA, credit rule)
-   **Candidate Generator**: สร้างสินค้าที่เหมาะสมก่อนกรองด้วยกติกา
-   **Constraint & Costing**: ตรวจข้อจำกัดและคำนวณความเสี่ยง/กำไร
-   **Ranker**: จัดลำดับโดยคำนึงถึงทั้งรายได้และความปลอดภัย
-   **Orchestrator (Guarded Actions)**: ควบคุมโหมด Shadow → Soft Gate →
    Auto-Commit
-   **Human-in-the-loop (HITL)**: ให้คนตรวจเคสความเสี่ยงสูง
-   **Telemetry & Feedback Loop**: เก็บผลจริงและปรับโมเดลต่อเนื่อง

## โหมดการทำงาน

1.  **Shadow** --- แนะนำแบบไม่กระทบของจริง ใช้เทียบผล
2.  **Soft Gate** --- ต้องการการยืนยันจากคน
3.  **Auto-Commit** --- ใช้งานอัตโนมัติเมื่อผ่านการตรวจสอบ

## การบันทึกธุรกรรม

ทุกคำแนะนำถูกบันทึกเป็นธุรกรรมใน ERP: - `recommendation_id`,
`timestamp` - `policy_snapshot_id`, `risk_score`, `reason_codes` -
`decision` (approve/edit/reject) - `outcome` (ยอดขาย, สต็อก, กำไร)

## เมตริกสำคัญ

-   Acceptance Rate
-   Business Uplift (ยอดขาย, margin)
-   Override / Regret Rate
-   Lead Time to Action
-   SLA Violation = 0

## ขั้นตอนการนำไปใช้

1.  เริ่มที่ Shadow Mode เชื่อม ERP
2.  ทดสอบ Soft Gate กับหมวดเสี่ยงต่ำ
3.  ค่อยปล่อย Auto-Commit เมื่อผลยืนยัน
4.  บันทึกผลและ Feedback เข้าระบบฝึก AI

------------------------------------------------------------------------

### ตัวอย่าง Event Schema

``` json
{
  "event": "reco.proposed.v1",
  "data": {
    "sku": "ALT-123",
    "margin": 0.18,
    "stock": 42,
    "policy_snapshot": "v2025.10.01",
    "violations": [],
    "risk_score": 0.07
  }
}
```

------------------------------------------------------------------------

### Checklist สำหรับ Dev/QA

-   [ ] Policy Registry ใช้งานได้จริง
-   [ ] HITL UI แสดงเหตุผลและเมตริก
-   [ ] Log ERP Transaction ครบทุก field
-   [ ] เมตริก Acceptance/Uplift เริ่มคำนวณได้

------------------------------------------------------------------------

### การบูรณาการ

เชื่อมผ่าน API หรือ Event Bus ของ ERP (`/recommendations/*` หรือ
`bus.reco.*`) ผลลัพธ์จะผูกกับ contact/customer/sales-order

------------------------------------------------------------------------

**ไฟล์นี้สามารถเพิ่มใน `docs/prompts/subprompts/` ของ master prompt
ได้ทันที**
