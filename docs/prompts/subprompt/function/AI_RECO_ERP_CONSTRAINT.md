# ระบบแนะนำสินค้าเชื่อม ERP แบบไม่ชนกับข้อจำกัดธุรกิจ

**เวอร์ชัน:** v1.0  
**วันที่สร้าง:** 2025-10-19  
**หมวด:** AI_RECOMMENDER_SYSTEM  

---

## 🧩 เป้าหมาย
สร้างระบบแนะนำสินค้าและสต็อกที่เชื่อมกับ ERP โดยไม่ชนกับข้อจำกัดจริงของธุรกิจ เช่น สต็อก, margin, SLA, compliance พร้อมทั้งสามารถให้เหตุผลประกอบคำแนะนำ (Explainability)

---

## 💡 แนวคิดหลัก
- ผสม **Collaborative filtering** + **Content-based filtering**
- ใช้ **Contextual Bandits** เพื่อเรียนรู้แบบเรียลไทม์และปรับสมดุล “ลองของใหม่” กับ “สิ่งที่แน่ใจ”
- มี **Constraint Layer** ที่รับข้อมูลจาก ERP (stock, margin, SLA, compliance)
- มี **Re-ranking Layer** สำหรับเรียงลำดับสินค้าตาม margin, cost, ความหลากหลาย
- มี **Explain Layer** เพื่อบอกเหตุผลประกอบการแนะนำ

---

## 🔧 โครงสร้างระบบ (สรุป Flow)
1. **Candidate Generator**  
   - Collaborative + Content-based → หา “สินค้าที่เกี่ยวข้อง”
2. **Bandit Layer**  
   - เลือกสิ่งที่น่าจะขายได้ดีในบริบทนั้น ๆ
3. **Constraint Filter (ERP Check)**  
   - ตรวจสอบสต็อกจริง, compliance, SLA ก่อนเสนอผล
4. **Re-Ranking Layer**  
   - ปรับลำดับตาม margin, cost, ความหลากหลาย, fairness
5. **Explainability Layer**  
   - แสดงเหตุผล “เพราะสินค้าใกล้รุ่นเดิม”, “มีสต็อกพร้อมส่ง”, “มาร์จิ้นสูง”

---

## 🧠 Cold Start Solution
- ใช้ **catalog embeddings** จากชื่อสินค้า/หมวด/คุณลักษณะ
- ใช้ rule-based seeding แนะนำสินค้าที่ใกล้เคียงสินค้ายอดนิยมหมวดเดียวกัน

---

## 🔄 Feedback Loop
- บันทึกคลิก, ซื้อ, ปฏิเสธ → ใช้ปรับ Bandit และโมเดลออฟไลน์
- มี dashboard วัดผล CTR, CVR, Diversity, Fairness exposure

---

## ⚙️ Integration กับ ERP
| ชั้น | API ที่เกี่ยวข้อง | ตัวอย่างข้อมูล |
|------|----------------|----------------|
| Constraint Filter | `/stock/check` | { "product_id": "S12-ALT", "available_qty": 12 } |
| Margin & SLA | `/pricing/get` | { "margin": 0.28, "sla_hours": 48 } |
| Compliance | `/policy/validate` | { "region_allowed": true } |

---

## 📈 Metrics ที่ใช้วัดผล
- **Business Metrics:** Profit, LTV, Fill rate, SLA compliance
- **Model Metrics:** NDCG, MAP, Serendipity, Diversity, Fairness (Exposure Gini, Catalog Coverage)

---

## 🧾 การอธิบายผล (Explain Field Example)
```json
{
  "explain": {
    "size_match": true,
    "in_stock": "WH_A1",
    "margin_bucket": "high",
    "delivery_promise": "48h",
    "diversity_reason": "brand_variety"
  }
}
```

---

## 🚀 ขั้นตอนนำไปใช้
1. ใช้ Microsoft Recommenders เป็น baseline (Production patterns)
2. เพิ่ม Bandit service คร่อม ranker เดิม
3. ผูก ERP constraint API → Hard filter ก่อน re-ranking
4. เก็บ feedback → ปรับ bandit + retrain ออฟไลน์
5. เพิ่ม schema explanation และ dashboard

---

## 📚 อ้างอิงหลัก
- Microsoft Recommenders (Production framework)  
- Contextual Bandits (Exploration vs Exploitation learning)  
- Re-ranking under Business Constraints (Industrial practice)  
- Cold-start strategies via content embeddings  

---

**Context Comprehension Score:** 4/5  
**สถานะ:** พร้อมเพิ่มเข้า `master prompt`  
**รหัสโมดูล:** `AI_RECO_ERP_CONSTRAINT`  
