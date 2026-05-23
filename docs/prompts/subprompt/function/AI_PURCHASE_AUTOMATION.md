# AI-Driven Auto Purchase Order (Auto-PO) System

### Prompt for Master Prompt Integration

**Version:** v1.0\
**Module:** AI_PURCHASE_AUTOMATION\
**Purpose:** Enable ERP system to automatically generate purchase orders
under guardrails.

------------------------------------------------------------------------

## 🧭 Objective

Automatically issue Purchase Orders (PO) when stock level falls below
reorder point, ensuring:\
- Service Level ≥ 95%\
- Inventory Days ≤ 45\
- Budget and vendor policies strictly enforced

------------------------------------------------------------------------

## ⚙️ Core Logic

**1. Objective Definition**

``` sql
| objective_id | metric           | threshold | direction | period  |
|---------------|------------------|------------|------------|----------|
| OBJ_PO01      | service_level    | 95         | >=         | monthly  |
| OBJ_PO02      | inv_days         | 45         | <=         | monthly  |
```

**2. Signals (Input Sources)**\
- Stock balance (ERP Inventory)\
- Daily sales (POS or Order Module)\
- Vendor lead time (Vendor Master)\
- Budget limits (Finance)

**3. Model (Decision Logic)**\
- Forecast sales using time series model\
- Compute Reorder Point = (Avg Daily Sales × Lead Time) + Safety Stock\
- Check against Budget and MOQ (Minimum Order Quantity)

**4. Action (Auto-PO Creation)**\
If stock \< reorder point → Trigger PO action

``` json
{
  "action_type": "PO_CREATE",
  "product_id": "SKU-001",
  "quantity": 200,
  "supplier_id": "SUP-123",
  "expected_date": "2025-10-25",
  "approved_by": "AI_POLICY_ENGINE"
}
```

**5. Guardrails / Policy Tables**

``` sql
POLICY_PURCHASE(product_id, min_order_qty, budget_cap, safety_stock, vendor_id, valid_from, valid_to)
```

**6. Monitoring** - Track Service Level & Budget Utilization\
- Alert when vendor delay \> lead time threshold\
- Feedback loop: adjust reorder parameters based on realized variance

------------------------------------------------------------------------

## 🔁 Data Flow

ERP Inventory → AI Forecast Module → Policy Check → Action Service → ERP
PO Module → Monitoring

------------------------------------------------------------------------

## 🧩 Integration Notes

-   Action Service writes back via `PO_UPSERT` API or Server Action\
-   All AI outputs are validated by policy before commit\
-   Monitoring data stored for feedback learning

------------------------------------------------------------------------

## Example Use Case

"รองเท้าวิ่งรุ่น X" เหลือ 12 คู่ (safety stock = 10, lead time = 7 วัน,
ยอดขายเฉลี่ย = 3 คู่/วัน)\
→ ระบบคำนวณ reorder point = 31 คู่ → trigger Auto‑PO 200 คู่ (ตาม MOQ)

------------------------------------------------------------------------

**File:** `/docs/prompts/subprompts/AI_PURCHASE_AUTOMATION.md`\
**Status:** Ready to import into master prompt
