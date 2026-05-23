# INVENTORY_WMS_SPEC (TH) — Prompt เสริม

**v0.2.0** (2026-05-18) · **🟡 SPEC** (Inventory/WMS BA session complete → implementation ready) · **Parent**: [MASTER §2 + §11](../../MASTER_PROMPT.th.md) · **Related**: [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md) · [POS_SPEC](./POS_SPEC.th.md) · [RETAIL_VERTICAL_SPEC](./RETAIL_VERTICAL_SPEC.th.md) · [FORM_STUDIO_SPEC](./FORM_STUDIO_SPEC.th.md) · [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md) · [ETAX_SPEC](./ETAX_SPEC.th.md) · [FORECASTING_PLAYBOOK](./FORECASTING_PLAYBOOK.md)

> **Status (v0.2.0)**: implementation-ready spec for WU-319..WU-328 (5 implementation + 4 new derivative WUs). ALL 17 P0 blocking items resolved via 8 BA workshops (2026-05-18). Stakeholder sign-off required before WU-320 claim.
>
> **Source memory (v0.2.0)**:
> - **Audit + workshop decisions (2026-05-18)**:
>   - `wiki/pages/topics/inventory-wms-comprehensive-audit-2026-05-18.md` — 5-review consolidated audit (95 issues)
>   - `wiki/pages/topics/inventory-wms-w1-decisions-2026-05-18.md` — Costing + GL event + Available formula
>   - `wiki/pages/topics/inventory-wms-w2-decisions-2026-05-18.md` — PDPA + Recall + Storage class + Audit
>   - `wiki/pages/topics/inventory-wms-w3-decisions-2026-05-18.md` — Master data (Lot/LPN/Variant/BOM/HS Code)
>   - `wiki/pages/topics/inventory-wms-w4-decisions-2026-05-18.md` — Warehouse structure P1
>   - `wiki/pages/topics/inventory-wms-w5-decisions-2026-05-18.md` — Planning formulas
>   - `wiki/pages/topics/inventory-wms-w6-decisions-2026-05-18.md` — Tax + Customs integration
>   - `wiki/pages/topics/inventory-wms-w78-decisions-2026-05-18.md` — Architecture + MFG
> - **Original baseline (2026-05-17)**:
>   - `wiki/pages/topics/inventory-wms-requirements-2026-05-17.md` + 4 split pages
>   - `wiki/pages/topics/inventory-wms-implementation-handoff-2026-05-17.md`
>
> **Implementation guardrail**: This file is a formal spec, not a claim. Before code work, add/verify WU in `docs/reports/EXECUTION_PLAN.md`, claim via `npx tsx scripts/claim.ts`, commit claim immediately, then implement.

---

## §0 v0.2.0 Changelog & Decision Summary

### Major changes from v0.1.0
- **17 P0 blocking items resolved** across 8 BA workshops; spec implementation-ready
- **KX MVP vertical scope declared**: Industrial B2B + Retail consumer (Food/Pharma/Cosmetic/Hazmat = spec-ready but enforcement deferred)
- **5 corrections** to original baseline:
  1. HACCP traceability = "one-up / one-down" (not "4-back / 1-forward")
  2. TH e-Tax Invoice = OPTIONAL (not mandatory 2026; roadmap by 2028)
  3. Consignment = supported (`CONSIGNED_OUT` status) — fix wrong reject in §2.3
  4. PDPA §24(3) legal obligation overrides erasure right (Revenue Code 5-7yr wins)
  5. **LIFO prohibited** — RD + TFRS reject; FIFO/Moving Avg/Standard/Lot-specific only
- **3 new derivative WUs**: WU-325 Forecast Feed · WU-326 Croston/SBA · WU-327 TH Calendar Seed
- **5 MFG modules added to `docs/data/modules.yaml`**: BOM_MASTER, ROUTING_MASTER, WORK_CENTER_MASTER, PRODUCTION_ORDER, MRP_RUN

### New sections (appended after existing §13 Sources)
- §5.7 Formulas & Definitions (inline in §5) · §5.8 TH Calendar Factors (inline in §5) · §14 PDPA & Data Protection · §15 Tax Integration (WMS→GL/Tax event taxonomy) · §16 Recall Module · §17 Audit Trail Architecture (T1/T2/T3) · §18 Compliance Matrix (vertical profile) · §19 Forecast Feed Contract · §20 Vertical Scope Declaration · §21 Architecture & Migration · §22 New Entities (Variant Group + LPN/HU)

### Refactored sections (5)
- §2.3 Intercompany rule (consignment fix) · §3.1 Lot/Serial/Expiry (3 axes) + variant + customs fields · §3.3 Resolver (snapshot-at-transaction) · §3.7 BOM (4-part refactor: type/operation/substitute/default-rule) · §4.2 Storage Class (master entity) · §6 Costing (hierarchy + LIFO prohibition)

### New entities (4)
- Variant Group (M3) · LPN/Handling Unit (M2) · Storage Class master (C4) · Recall workflow

### Implementation unblock
WU-320 SKU API · WU-321 SKU UI · WU-322 BOM · WU-323 WH Structure · WU-324 Planning Policy = all UNBLOCKED pending v0.2.0 sign-off + 2 structural WUs (modules.yaml MFG ext + /inv migration)

---

## §1 วัตถุประสงค์

Inventory/WMS รองรับงานคลังสินค้าและสต็อกครบกระบวนการสำหรับ:

- ค้าส่ง
- ค้าปลีก / POS / หลายช่องทางขาย
- โรงงานผลิตที่มี raw material, WIP, semi-finished goods, finished goods

เป้าหมายคือให้บริษัทเล็กใช้ flow สั้นได้ และบริษัทใหญ่เปิด workflow เต็มได้ โดยไม่ hard-code โครงสร้างคลัง, SKU, policy, หรือ approval.

Inventory/WMS เป็นเจ้าของ:
- stock master
- stock movement
- stock status
- lot/serial/expiry traceability
- reservation/allocation integrity
- valuation intent and stock-cost reference data

Inventory/WMS ไม่เป็นเจ้าของ:
- pricing/promotion decision
- production planning/execution
- actual GL posting
- workflow/document/mobile/LINE platform configuration
- intercompany tax/accounting transaction

## §2 Module Boundary

### 2.1 Inventory/WMS modules

| Module | Scope |
|---|---|
| Inventory Master Data, Planning Policy & Costing Setup | SKU, UOM, identifiers, category/property, media/CAD/CAM, BOM master, planning policy, costing/account setup |
| Warehouse Structure & Layout | warehouse/location hierarchy, capacity, storage class, compatibility, visual layout, location label |
| Inbound & QC | expected receipt, receiving, production receipt, QC, defect/evidence |
| Stock Operations & Count | putaway, internal movement, same-company transfer, stock count, adjustment, merge/split/reconcile, reservation monitor |
| Outbound Fulfillment | pick, pack, ship, return supplier, scrap/dispose, sample/FOC, service parts issue, production issue |

### 2.2 Cross-module ownership

| Domain | Owner | Inventory/WMS relationship |
|---|---|---|
| Workflow, document numbering, forms, print templates, mobile scanner config, LINE agent policy | Setting | Inventory/WMS calls shared capabilities; not owner |
| Order, pricing, promotion, channel/customer demand | Sales/POS/Sales-Pricing | Inventory consumes demand and Logical SKU pricing references |
| Forecast, campaign uplift, markdown/clearance decision | Sales/Marketing | Inventory sends stock risk signals and consumes forecast |
| Production order, MRP, routing execution, WIP process, backflush/actual consumption | MRP/Manufacturing | Inventory executes stock issue/receipt and traceability |
| Journal posting, period lock, ledger reversal | GL | Inventory emits financial intent; GL posts actual journal |
| Intercompany purchase/sales and tax | Sales/Purchasing/Finance/Tax | Inventory executes physical movement only after valid commercial docs |

### 2.3 Intercompany & Consignment rules (v0.2.0 — fix consignment)

**Intercompany (cross-entity)**:
- Transfer in Inventory/WMS is allowed only inside the same legal entity.
- Cross-company movement must not be implemented as ordinary stock transfer.
- Intercompany movement must originate from purchase/sales flow.
- WMS may pick/ship/receive against those commercial documents.
- KX MVP = single-entity; multi-entity = Phase 2 (TP-1 arm's length fields spec-ready).

**Consignment (ฝากขาย — REVISED v0.2.0)**:
- ⚠ **Fixes incorrect "not standard flow" claim in v0.1.0.** TH market commonly uses consignment (โรงงาน → modern trade); must support.
- Stock status `CONSIGNED_OUT` represents stock physically with consignee but legally owned by KX.
- VAT tax point per ประมวลรัษฎากร มาตรา 78(1)(b) เกิดเมื่อ consignee ขาย ไม่ใช่ตอน physical move.
- State machine:
  - `PHYSICAL_AT_KX` → on consignment ship → `CONSIGNED_OUT` (ownership KX retained)
  - `CONSIGNED_OUT` → on consignee sale confirm → `CONSUMED` (trigger output VAT)
  - `CONSIGNED_OUT` → on return → `PHYSICAL_AT_KX`
- See [w6 decisions](../../../../wiki/pages/topics/inventory-wms-w6-decisions-2026-05-18.md) for full VAT integration.

## §3 Inventory Master Data

### 3.1 Physical SKU (v0.2.0 — Lot/Serial/Expiry 3 axes + Variant + Customs fields)

Physical SKU is the stock identity.

**Required core properties**:
- internal SKU code
- base unit
- name TH/EN
- product type
- Master Category Tag
- lifecycle status

**Tracking policy (3 axes — REVISED v0.2.0, decision M1)**:

Original v0.1.0 enum `none|lot|serial|lot+serial` is insufficient. v0.2.0 splits to:

| Axis | Default | Alternatives | Audit |
|------|---------|--------------|-------|
| `lot_generation_pattern` | `SEQUENCE` (admin format e.g. `{YY}{MM}-{seq:5}`) | `MANUAL`, `EXTERNAL_SUPPLIER` | change-pattern-per-sku requires audit |
| `lot_scope` | `PER_RECEIPT` (1 GRN = 1 lot) | `PER_BATCH`, `PER_VENDOR` | — |
| `expiry_calculation_base` | `EXPLICIT_SUPPLIER_PROVIDED` (primary), `RECEIPT_DATE + sku.shelf_life_days` (fallback) | per-SKU `no_expiry` flag | — |
| `serial_scope` | `PER_PIECE_PER_SKU_UNIQUE` | `PER_PIECE_GLOBAL_UNIQUE`, `PER_PACK` | — |

**New customs/regulatory fields (v0.2.0)**:
- `customs_relevant: bool` (default false) — when true, requires HS code + origin
- `hs_code: string` (AHTN 10-digit) — nullable, required if customs_relevant
- `country_of_origin: string` (ISO 3166-2) — nullable, required if customs_relevant
- `fta_eligible: bool` + `fta_preference: enum` (ATIGA/JTEPA/RCEP/...) — nullable
- `fda_regulated: bool` (default false) — spec-ready flag; enforcement disabled per KX MVP scope
- `fda_regulation_categories: enum[]` (DRUG/MEDICAL_DEVICE/FOOD/COSMETIC) — nullable

**Variant linkage (v0.2.0 — decision M3)**:
- `variant_group_id: ref` (nullable) — link to Variant Group master if multi-dimension SKU
- `variant_values: JSON` — e.g. `{ size: "M", color: "Red", pack: "Single" }`
- See §3.8 for Variant Group master.

Physical SKU owns:
- stock, lot, serial, expiry
- cost and valuation references
- media/CAD/CAM links
- BOM output ownership

Internal SKU can be changed after transaction history exists, but the change must record permission/approval, timestamp, actor, old value, new value, and reason. Historical documents must preserve the old code used at the time via **snapshot-at-transaction pattern** (see §3.3).

### 3.2 Logical SKU

Logical SKU is sales/channel/customer identity.

Required properties:
- logical SKU code
- base unit
- mapped outbound context
- pricing reference to Sales/Pricing
- lifecycle status

Logical SKU may represent wholesale, POS, marketplace, e-Commerce, customer-specific, relabel, or private-label identity.

Pricing stays in Sales/Pricing. Inventory stores only reference fields needed to connect the Logical SKU to pricing configuration.

### 3.3 Logical to Physical resolver (v0.2.0 — Snapshot-at-Transaction)

Master data supports many Physical SKU to many Logical SKU relationships.

**Outbound resolver rule**:
- For one outbound context, `Logical SKU -> Active Physical SKU` must resolve to exactly one Physical SKU.
- Active Physical SKU can be configured down to customer level.
- Context dimensions include company, branch, warehouse, channel, customer, customer group, and effective date.
- Most-specific rule wins: customer, customer group, channel, warehouse/branch, company default.
- Missing or ambiguous mapping blocks outbound.
- If the customer-specific Physical SKU has insufficient stock, do not auto-fallback. Create exception and require approval for replacement or mapping change.

**Temporal policy — Snapshot-at-Transaction (REVISED v0.2.0, decision A4)**:

Documents created in the past must remain consistent even when resolver mapping changes. Pattern (per SAP material number history):

- On transaction create:
  - Resolve `logical_sku → physical_sku` using **current resolver as-of-create**
  - Snapshot `physical_sku_id + version` into transaction record
  - Transaction immutable thereafter
- On reprint / credit memo / recall trace:
  - Use **snapshotted** `physical_sku_id` (NOT re-resolve)
  - Display "Originally: <SKU-OLD>, currently: <SKU-NEW>" notation if SKU has been merged/renamed
- For demand planning (forecast aggregation):
  - **Historical aggregation** uses resolver as-of-historical-date
  - **Forecast aggregation** uses resolver as-of-now
- Audit tier: T2_HASH_CHAINED (per §13)

Transaction table fields:
- `logical_sku_id: ref`
- `physical_sku_id_snapshot: ref`
- `physical_sku_version_snapshot: int`
- `resolved_at: datetime`
- `resolver_context: JSON` (company/branch/warehouse/channel/customer/group used at resolve)

### 3.4 Category tags and properties

- Category is flat tag, not hierarchy.
- One Master Category Tag is required.
- Additional Category Tags are optional and many.
- Admin defines property schema by Master Category Tag.
- Additional tags may add optional properties.
- Property flags: required, searchable, filterable, quick-view visible, reportable.
- Property data types: text, number, date, dropdown, multi-select, file, boolean.
- Tag governance supports inactive, merge, alias, duplicate prevention.

### 3.5 UOM and dimensions

- Every SKU has a base unit.
- UOM conversion is per SKU.
- Usage units include base, purchase, sales, inventory, production.
- Dimensions include width, length, height, weight, volume.
- Barcode/QR can be assigned per unit level.
- Scan converts quantity through the matching UOM conversion.
- UOM conversion changes require audit and may require approval.

### 3.6 Media, CAD, CAM

Supported first-file families:
- PDF
- PNG/JPG
- DXF
- DWG upload/store
- STEP/STP
- STL
- OBJ
- IGES/IGS
- ZIP package

Required metadata:
- file type
- version
- owner/uploader
- source
- approval status
- effective date
- timestamp

v1 must preview PDF/images and keep a pluggable interface for 2D/3D renderers. If rendering fails, file storage and metadata still work.

### 3.7 BOM master (v0.2.0 — 4-part refactor)

**3.7.1 BOM Type enum (decision M4)**:
- `MANUFACTURING` — MBOM (real production with WIP + work order)
- `KIT` — Sales BOM / Bundle (assemble-to-order; no WIP; explode at pick time)
- `ENGINEERING` — EBOM from R&D (pre-production review state)

Each BOM has `bom_type` discriminator. Sales kit ≠ MBOM ≠ EBOM at lifecycle/approval/cost-collection level.

**3.7.2 Core fields**:
- BOM is editable inside SKU Master.
- BOM line stores Physical SKU only.
- Main BOM produces one output Physical SKU.
- One output SKU can have multiple BOMs (selected via 3.7.4 default rule).
- BOM has version, effective date, status, approval, default rule, bom_type.
- Lifecycle: Draft → Review → Approved → Active → Obsolete.

**3.7.3 Operation fields — LIGHT-REFERENCE ONLY (decision M5)**:

⚠ v0.1.0 embedded full routing fields (work_center, machine, labor, setup/run/queue time) — moved authoritative master to Manufacturing module. BOM keeps **light-reference only**:

```
operation_seq: int                    # sequence order only
work_center_code: ref                 # FK to Manufacturing.WorkCenter master
std_time_estimate: decimal (hours)    # informational only — NOT used for scheduling
work_instruction_ref: link            # link to document/PDF/work instruction
```

Authoritative routing master (capacity, queue, sequence, setup matrix, alternate routing) lives in **Manufacturing module** (see `docs/data/modules.yaml` ROUTING_MASTER, WORK_CENTER_MASTER).

**3.7.4 Substitute component policy — 3 axes (decision M6)**:

All 3 axes supported in Phase 1:

| Axis | Trigger | Use case |
|------|---------|----------|
| `AUTO_MRP` | MRP planning auto-substitute when primary stock = 0 | Industrial parts (M8 → M8.1 interchangeable) |
| `PER_ISSUE_APPROVAL` | every substitute use at shop floor needs approval | Quality-sensitive / regulated |
| `CUSTOMER_BLOCK_LIST` | prohibit substitute for specific customer | Automotive OEM contract, customer-spec |

Substitute fields per line: `priority`, `conversion_ratio`, `effective_date`, `condition`, `approval_rule`, `customer_block_list[]`.

**3.7.5 BOM default rule — dimensions (decision M7)**:

SAP "Production Version" pattern:
- `plant_id` (warehouse / plant)
- `order_type` (MTS | MTO | ATO | ETO)
- `effective_date` (range)

Resolver = most-specific 3-dim composite key wins.

**3.7.6 UI + boundary**:
- BOM UI requires visual structure, expandable tree/table, drag-and-drop, undo/preview, validation, version diff (component + qty + UOM + substitute + operation + work_center + time + scrap/yield + CAD/spec + cost delta).
- BOM editor in SKU Master does NOT check material shortage or production feasibility. That belongs to MRP module.
- BOM scrap/yield: `component_scrap_pct` per BOM line + `operation_yield_pct` per operation step — both feed into MRP gross requirement (P1 — see workflow handoff).
- `phantom_flag: bool` per BOM line (semi-finished assembly that blows through during MRP explosion without creating sub-order — P1).

## §4 Warehouse Structure & Layout

### 4.1 Structure

Default template:

```text
Company -> Branch/Plant -> Warehouse -> Zone -> Aisle -> Rack -> Shelf -> Bin/Location
```

Admin can rename levels and enable only the levels needed. Small companies can use only Company -> Warehouse.

Each node has:
- code
- name
- parent
- status
- capacity
- responsible role/user
- alias/old code

Validation prevents loops, invalid parent type, and duplicate code in scope.

### 4.2 Capacity, Storage Class, and Compatibility (v0.2.0 — master entity refactor)

**4.2.1 Capacity dimensions + aggregation rule (decision B1)**:

Dimensions: quantity / weight / volume / pallet_position.

Aggregation rule = **LIMIT_BY_MOST_CONSTRAINED_DIMENSION** (Manhattan WMS pattern):
- On each putaway → check ALL dimensions
- Effective remaining = MIN(remaining_qty_pct, remaining_weight_pct, remaining_volume_pct, remaining_pallet_pct)
- Block when ANY dimension hits 100%; warn when ANY > 90% (configurable)

**4.2.2 Storage Class — Master Entity (REVISED v0.2.0, decision C4)**:

v0.1.0 used a static enum. v0.2.0 promotes Storage Class to a **master entity** (config-driven, admin-extensible, plugin attribute schema):

```yaml
StorageClass:
  code: string (unique, kebab-case)
  name_th: string
  name_en: string
  description: text
  compatibility_rules:
    allow_mix_with: [StorageClass[]]
    block_mix_with: [StorageClass[]]
    segregation_required: bool
  environmental_constraints:
    temperature: { min, max, unit: C }
    humidity: { min, max, unit: pct }
  attributes:
    is_hazmat: bool
    un_class: string nullable          # UN Class 1-9 (spec-ready disabled per KX scope)
    msds_required: bool
    food_grade: bool                   # spec-ready disabled per KX scope
    halal_certified: bool              # spec-ready disabled per KX scope
    controlled_substance: bool
    fefo_mandatory: bool               # spec-ready disabled per KX scope
    temp_log_retention_days: int default 0
  retention_policy_id: ref
  audit_event_tier: T1 | T2 | T3
```

**Phase 1 seed**:
- `GENERAL` — Industrial parts, general goods, electronics, retail consumer
- `HIGH_VALUE_LOCKED` — Jewelry, expensive electronics, controlled item (additional controls: RBAC enhanced, dual_control_required, audit T2)

Other classes (cold-chain/hazmat/halal/food-grade) deferred per KX MVP scope; schema supports them — enable per customer onboarding.

**4.2.3 Compatibility check behavior (decision B1+B9)**:
- Default = **WARN**
- Block override per storage class policy (e.g., `HIGH_VALUE_LOCKED` + `GENERAL` mixed = block)
- Incompatible reason must be displayed (temperature mismatch, capacity exceeded, mixed lot forbidden, hazard mismatch, segregation required)
- Override requires permission + may require approval + audit (T2)

**4.2.4 Stock status decoupling**:
- Stock status remains on stock balance/lot/serial/transaction (NOT location).
- Location.default_purpose may suggest status (QC/quarantine/return/picking/bulk) but stock status changes only via transactions.

**4.2.5 Mixed-SKU / Mixed-lot rules**:
- Per storage class: `mixed_sku_allowed: bool`, `mixed_lot_allowed: bool`
- Per location override: can tighten further (e.g., `GENERAL` allows mixed but specific bin can be `single_lot`)

### 4.3 Stock status boundary

Stock status belongs to stock balance, lot, serial, or transaction, not hard-bound to location.

Location can have default purpose such as QC, quarantine, return, picking, or bulk storage. Moving stock to another location does not automatically change stock status.

### 4.4 Location labels

Location/bin has barcode, QR, and RFID identifier support.

Label printing supports:
- warehouse
- zone
- aisle
- rack
- shelf
- bin/location

Label template ownership belongs to Setting, but WMS owns location identity and metadata.

### 4.5 Visual layout

Visual layout supports:
- floor/zone/rack/bin map
- drag-and-drop editing
- move/resize blocks
- snap-to-grid
- zoom/pan
- undo/redo or preview-before-save
- real-time or near real-time stock/capacity view
- last updated and data-delay warning

Layout edit does not move stock. Stock movement must use movement/transfer transactions.

## §5 Planning Policy

### 5.1 Level

Planning Policy level is Physical SKU + Warehouse.

Logical SKU, channel, customer, Sales Order, POS, e-Commerce, marketplace, and forecast are demand inputs only. Inventory aggregates demand back to Physical SKU for warehouse planning.

### 5.2 Policy fields

- reorder point
- min/max stock
- safety stock
- stock cover days
- forecast-based replenishment
- review cycle
- MOQ
- order multiple / pack size
- preferred replenishment source
- service level target
- ABC classification
- XYZ classification
- shelf life policy

### 5.3 Lead time and source

Lead time is separated by source:
- supplier/vendor
- transfer from source warehouse
- production from plant/MRP

Each source has lead time, reliability, MOQ, pack size, cost reference, priority, active status, effective date.

Source selection modes:
- manual priority
- system recommendation
- hybrid scoring
- auto-select under policy

Hybrid scoring supports presets and custom weights. Recommendations must show explainability.

### 5.4 Seasonal, forecast, shelf life

Planning uses:
- outbound history
- forecast from Sales/Marketing
- confirmed sales orders
- POS/e-Commerce/marketplace demand
- customer-specific demand
- promotion/campaign/seasonal signals

Lookback has defaults such as 30/90/180/365 days and can be overridden per Physical SKU + Warehouse.

Shelf life policy can override by warehouse, customer, customer group, channel, country/market in future, and category/tag.

### 5.5 Replenishment action boundary

Policy can auto-create downstream requests only as Draft/Pending Approval:
- PR
- PO draft/request
- Transfer Request
- Production Request

Auto-created documents require evidence and duplicate prevention. If stock/forecast/lead-time data is stale, route to review queue rather than auto-create.

### 5.6 Dashboard widgets

Planning widgets live in Inventory Central Dashboard and are role/user scoped.

Widgets include:
- stock below safety
- projected stockout
- overstock risk
- near-expiry risk
- slow/non-moving
- replenishment suggestions
- auto-created requests pending approval
- source delay / reliability risk
- forecast confidence low
- ABC/XYZ review needed
- policy missing/incomplete
- cash tied in inventory
- markdown/clearance signal sent

### 5.7 Formulas & Definitions (NEW v0.2.0)

Decisions from W1 + W5. See `wiki/pages/topics/inventory-wms-w1-decisions-2026-05-18.md` + `inventory-wms-w5-decisions-2026-05-18.md` for derivation.

**5.7.1 Available Stock (F2)**:
```
on_hand                     = physical count รวมทุก status
on_hand_usable              = on_hand - quality_hold - damaged_hold - quarantine - near_expiry_blocked
ATP(t)                      = on_hand_usable - reserved - allocated + scheduled_inbound(t) × on_time_prob
available_for_planning(t)   = ATP(t) - safety_stock_floor
projected_on_hand(t)        = ATP(t) - forecast_demand(t)
cover_days                  = on_hand_usable / D_avg_daily
```

`safety_stock_floor` behavior:
- POS retail / B2B sales: **HARD_FLOOR** (block sale if ATP < safety)
- MFG raw material: **SIGNAL_ONLY** (planner override with audit)

`reservation_ttl` defaults:
- POS retail: 24–48h
- Wholesale SO: 7d
- Production order: 30d
- Expired action: `AUTO_RELEASE + AUDIT_LOG`

`near_expiry_threshold`:
- Primary source: shelf life policy (SKU+WH+Customer most-specific)
- Fallback default: 25% of total shelf life
- Resolver priority: customer → group → channel → warehouse → category → company

`on_time_prob` source: per-source `reliability_pct` (§5.3 existing). Fallback 100% if source new + flag for monitoring.

**5.7.2 Safety Stock (F1) — King's formula**:
```
SS = Z × √(LT × σ²_D + D² × σ²_LT)
```
- `Z` = service-level Z-score (95% → 1.645, 97.5% → 1.96, 99% → 2.33)
- `σ_D` = std of daily demand (rolling 90-day window)
- `σ_LT` = std of lead time (from historical PO receipt vs promised)
- `D` = average daily demand
- `LT` = effective lead time per §5.3 (reliability-weighted blend of top-2 priority sources)

Source: Silver/Pyke/Peterson §7.5.3; APICS Dictionary 16th ed.

**Special cases**:
- Intermittent (Z-class): use Croston (1972) / SBA (Syntetos-Boylan 2005) / TSB (Teunter-Syntetos-Babai 2011) — see WU-326
- Cold-start: `SS = D_avg × LT × buffer_pct` (buffer 30-50%) until ≥ 8 weeks history
- Promo/seasonal: `SS_event = SS_base + (forecast_uplift × LT) × uplift_uncertainty_factor`

**5.7.3 Service Level Definition (F4)**:
- **Primary KPI** = `FILL_RATE` (% demand fulfilled from stock) — business dashboard, customer SLA
- **Internal SS calc** = `CYCLE_SERVICE_LEVEL` (CSL, P(no stockout per replenishment cycle)) — used for F1 Z-score
- Spec field `service_level_target` stored as CSL %; UI display converts to Fill Rate

Default service level matrix (backtest before lock):

| ABC \ XYZ | X (stable) | Y (medium) | Z (intermittent) |
|---|---|---|---|
| A | 99% | 97.5% | 95% + manual review |
| B | 97.5% | 95% | 90% (Croston) |
| C | 95% | 90% | 85% or make-to-order |

**5.7.4 Demand Aggregation Logical→Physical (F3)**:
```
D_phys(w, t) = Σ over (logical L, channel K, customer-group G, customer C):
                 D_logical(L, K, G, C, w, t)
                 × indicator(resolver(L, K, G, C, t) == phys_target)
                 × allocation_share(L, K, G, C, t)
```

Edge cases:
- Customer-specific resolver: process customer-specific demand แยกก่อน sum default group (avoid double-count)
- Resolver effective-date change: history uses resolver as-of-historical-date; forecast uses resolver as-of-now
- Logical SKU inactive: drop from aggregation; history kept in learning data
- Customer-specific physical SKU out of stock: NO auto-roll demand into fallback SKU (avoid forecast contamination; create exception)

**5.7.5 ABC/XYZ classification cadence**:
- ABC default: monthly (auto-calc from outbound history + value)
- XYZ default: quarterly
- Retail/marketplace: ABC weekly, XYZ monthly
- Trigger override: demand shift > 20% rolling 28d → recalc immediately

**5.7.6 Forecast accuracy metrics**:
- Primary aggregate KPI: **wMAPE** (weighted MAPE)
- Per-SKU: **sMAPE** (X/Y class) + **MASE** (Z class)
- Mandatory companion: **Tracking signal** (alert if |TS| > 4)

Confidence tiers (gate review-queue routing):
- High: `wmape_4w ≤ 15% AND p80_width/point ≤ 30%`
- Medium: `wmape_4w ≤ 30% AND p80_width/point ≤ 60%`
- Low: `wmape_4w > 30% OR p80_width/point > 60%` → review queue
- Critical: `wmape_4w > 50% OR p80_width/point > 100%` → block auto-create

### 5.8 TH Calendar Factors (NEW v0.2.0)

Seeded in `script/seed/forecastSeed.ts` per WU-327. Source: cabinet.go.th Royal Decree annual.

| Category | Examples | Handling |
|---|---|---|
| National public holidays | Songkran (Apr 13-15), New Year, Royal anniversaries (Jul 28, Aug 12, Oct 13, Dec 5), Buddhist holidays | Prophet `holidays` + window |
| Religious/lunar | Chinese New Year, Vegetarian Festival (Phuket Oct lunar) | Lunar calendar lookup |
| Shopping events | 11.11, 12.12, Black Friday TH, year-end sale Dec 15-31 | Custom regressor |
| Custom regressors | School term, payday, government stimulus (Easy E-Receipt) | Binary flag per day |
| Phase 2 covariates | Weather, school calendar, payday matrix | TFT input |

History requirement: ≥ 2 ปี per holiday for Prophet effect estimation. Fallback to industry uplift table if insufficient.

## §6 Costing & Finance Setup (REVISED v0.2.0)

Decisions from W1 + tax-th specialist review. See `wiki/pages/topics/inventory-wms-w1-decisions-2026-05-18.md`.

### 6.1 Costing methods (TH RD + TFRS accepted)

| Method | RD acceptance | Use case typical |
|---|---|---|
| **FIFO** | ✅ ม.65 ทวิ(6) + TAS 2 | Trade/distribution, perishable (FEFO variant) |
| **Moving Average** | ✅ TAS 2 | **Default for KX** — MFG + retail + mixed-velocity portfolio |
| **Standard Cost** | ⚠ Allowed only if variance posted to P&L monthly (RD ruling กค.0706/9234) | Factory + BOM-heavy |
| **Lot-specific** | ✅ Required for serialized + regulated (drug, jewelry, automotive serial) | Mandatory for regulated categories |
| **LIFO** | ❌ **PROHIBITED** — RD + TFRS reject | DO NOT IMPLEMENT |

### 6.2 Costing hierarchy (4-level override)

Most-specific wins:
1. **Company default** = `MOVING_AVERAGE` (v0.2.0 baseline)
2. **Category override** — by Master Category Tag
3. **Physical SKU override**
4. **Physical SKU + Warehouse override**

### 6.3 Approval workflow (tiered)

| Level | Approvers | Prerequisites |
|-------|-----------|---------------|
| Company-level change | `[OWNER, TAX_COUNSEL]` | RD notification draft + restatement analysis (ม.65 ทวิ(6) ว.2) |
| Category-level and below | `INVENTORY_MANAGER` | Audit log mandatory |

### 6.4 Mandatory Lot-specific categories

Data model supports; KX MVP enforces based on customer vertical:
- `drug` (PIC/S GMP + DSCSA + พรบ.ยา) — spec-ready, defer per scope
- `medical_device` (UDI + ISO 13485 + พรบ.เครื่องมือแพทย์) — spec-ready, defer
- `food_regulated` (HACCP + พรบ.อาหาร) — spec-ready, defer
- `cosmetic` (PIF + ACD) — spec-ready, defer
- `jewelry` — per-piece valuation
- `automotive_serial` — APQP/PPAP/warranty

### 6.5 Landed cost

Categories (per inbound event): freight, duty, insurance, handling.

Allocation method = admin-configurable per `inbound_doc`. Default = weighted by line `cif_value` or `qty × unit_cost`.

GL account mapping per:
- Inventory account
- COGS account
- Variance account (for Standard Cost reconciliation)
- Scrap account
- WIP account (MFG)
- Purchase accrual account

### 6.6 Cross-module ownership

- Inventory/WMS owns: costing method setup, landed cost configuration, account mapping, valuation intent, event payload references.
- GL owns: actual journal posting, account validation, period lock, reversal, ledger audit.
- Sales/Pricing owns: sales price, promotion, markdown decision.

See §15 for event taxonomy.

## §7 UI Surfaces

### 7.1 SKU List
- Configurable list + quick view.
- Quick view can show picture, SKU, status, category tags, UOM, policy, Logical SKU mapping, stock summary, account code, identifiers, CAD/spec file, duplicate warning, approval status.

### 7.2 SKU Form
Tabs:
- General
- Category & Properties
- UOM & Dimensions
- Identifiers
- Logical SKUs
- BOM
- Media/CAD
- Planning Policy
- Costing & Account Mapping
- Stock Snapshot
- History/Audit

Form behavior:
- Inline required warnings.
- Save draft before activation-required fields are complete.
- Activation validates category/policy requirements.
- Dirty-state warning.

### 7.3 Warehouse Structure UI
- Tree/list/table view.
- Location detail quick view.
- Layout canvas with drag-and-drop.
- Capacity and compatibility warnings.
- Label metadata and print action through Setting template.

### 7.4 Inventory Central Dashboard
- Widget-based planning dashboard.
- Role/user scoped presets.
- Drill-down to policy, simulation, request, alert, approval, Sales/Marketing signal.

## §8 API / Contract Expectations

Implementation must define stable contracts for:
- SKU draft/create/read/update/list.
- Physical/Logical mapping resolver preview.
- Identifier search and scan resolution.
- UOM conversion validation.
- BOM version/diff/approval contract.
- Warehouse structure CRUD and layout persistence.
- Planning policy CRUD and simulation snapshot.
- Alert and widget query contracts.

⚠ VERIFY before implementation:
- Existing route conventions: `/inv/*` currently exists while catalog mentions `/inventory/*` and `/wms/*`.
- Existing Prisma models and service layer names.
- Existing RBAC rule naming and audit event naming.

## §9 Security / RBAC / Audit

Risk zone: 🟡 CAUTION because this is business logic, validation, mutation, access control, and user-facing errors.

Required controls:
- Company/branch/warehouse scope enforcement.
- Role and user-level permissions for SKU, BOM, warehouse, planning policy changes.
- Approval hook for high-risk changes.
- Audit on create/update/activate/inactivate/merge/import/resolver mapping/policy changes.
- No deletion of records with transaction history.
- No sensitive values in logs.
- Clear warning/error messages without leaking internal security details.

Security reviewer required before closing implementation WU that introduces mutation endpoints or RBAC rules.

## §10 Acceptance Criteria

### Master Data
- Create SKU draft even when activation-required fields are incomplete.
- Activate SKU only when required fields by category/policy are complete.
- Resolve Logical SKU to exactly one Active Physical SKU by outbound context.
- Block outbound resolver when mapping is missing or ambiguous.
- BOM version/diff/approval works and stores Physical SKU lines only.
- Duplicate detection warns with admin audit trail.
- Import SKU/media supports dry run, preview diff, and error report.

### Warehouse Structure
- Configure hierarchy and activate locations.
- Capacity/compatibility rules warn or block by policy.
- Location barcode/QR/RFID identifiers are unique and auditable.
- Visual layout can be edited with validation and shows stock/capacity freshness.
- Merge/split preserves history and does not move stock silently.

### Planning Policy
- Create Physical SKU + Warehouse policy with sources and lead times.
- Run simulation before activation.
- Auto-create downstream request only as Draft/Pending Approval with evidence.
- Generate planning alerts and route them by role.
- Display planning widgets in Inventory Central Dashboard.

## §11 Proposed WU Split

| WU | Title | Purpose |
|---|---|---|
| WU-319 | Inventory/WMS formal spec + implementation handoff | Convert requirements into executable spec/WU context |
| WU-320 | SKU Master API/domain | Implement foundation service and contracts for SKU master |
| WU-321 | SKU UI slice | Implement SKU list/detail UI after route decision |
| WU-322 | BOM master in SKU | Implement BOM editor/domain contract |
| WU-323 | Warehouse Structure/Layout | Implement warehouse hierarchy, layout, labels metadata |
| WU-324 | Planning Policy | Implement policy setup, source scoring, simulation and alerts contract |

First coding slice: WU-320 after WU-319 is accepted and claimed.

## §12 Open Questions (v0.2.0 — all resolved in BA session 2026-05-18)

Original v0.1.0 open questions resolved in W1+W2+W3+W5+W6+W78 workshops:

- ✅ Route decision → §21 Architecture (canonical `/inventory + /wms` + 301 redirect from `/inv`)
- ✅ Costing method override hierarchy → §6.2 (Company → Category → SKU → SKU+WH)
- ✅ Landed cost allocation rules → §6.5 (admin-configurable, default weighted)
- ✅ Account mapping granularity → §6.5 (Inventory/COGS/Variance/Scrap/WIP/Accrual)
- ✅ WMS → GL event contract → §15 Tax Integration (5 events with payload schema)
- ✅ Valuation UI ownership → Inventory Central Dashboard (per §5.6 widgets) + Finance/GL reporting cross-link

**Remaining open questions (deferred to Phase 2 or vertical-trigger)**:
- Multi-entity intercompany TP enforcement (TP-1 fields spec-ready in §15.5; enable when multi-entity)
- Food/Pharma/Cosmetic compliance enforcement (data model in §3/§4; enable per customer)
- Bonded warehouse Customs integration depth (data model in §4.1 warehouse_type; enable when bonded customer onboarded)
- BOI RMTS Online integration (fields spec-ready in §15.4 inbound; enable per BOI customer)

## §13 Sources

**v0.2.0 BA Session (2026-05-18)**:
- `wiki/pages/topics/inventory-wms-comprehensive-audit-2026-05-18.md` — 5-review consolidated audit
- `wiki/pages/topics/inventory-wms-w1-decisions-2026-05-18.md` — Costing + GL event + Available formula
- `wiki/pages/topics/inventory-wms-w2-decisions-2026-05-18.md` — PDPA + Recall + Storage class + Audit
- `wiki/pages/topics/inventory-wms-w3-decisions-2026-05-18.md` — Master data
- `wiki/pages/topics/inventory-wms-w4-decisions-2026-05-18.md` — Warehouse P1
- `wiki/pages/topics/inventory-wms-w5-decisions-2026-05-18.md` — Planning formulas
- `wiki/pages/topics/inventory-wms-w6-decisions-2026-05-18.md` — Tax + Customs integration
- `wiki/pages/topics/inventory-wms-w78-decisions-2026-05-18.md` — Architecture + MFG

**v0.1.0 Original (2026-05-17)**:
- `wiki/pages/topics/inventory-wms-requirements-2026-05-17.md`
- `wiki/pages/topics/inventory-master-data-requirements-2026-05-17.md`
- `wiki/pages/topics/warehouse-structure-layout-requirements-2026-05-17.md`
- `wiki/pages/topics/inventory-planning-policy-requirements-2026-05-17.md`
- `wiki/pages/topics/inventory-wms-implementation-handoff-2026-05-17.md`

---

## §14 PDPA & Data Protection (NEW v0.2.0)

Source: W2 decisions + compliance-officer peer review. Reviewer required before sign-off: DPO + Legal counsel.

### 14.1 Lawful basis

Customer PII (name/address/phone) in shipment/order doc:
- **Primary basis**: `CONTRACT_PERFORMANCE` (พรบ.PDPA §24(3)(b)) — Contract = SO/PO
- **Secondary basis**: `LEGAL_OBLIGATION` (§24(3)) — Revenue Code 5-7 ปี retention + recall obligation

⚠ `CONSENT` (§24(1)) NOT used because legal obligation + contract are stronger. `LEGITIMATE_INTEREST` (§24(6)) NOT used because contract+legal cover the cases.

### 14.2 DSAR endpoints

Enabled Phase 1:
- Access right (§30)
- Correction right (§35)
- Erasure right (§33) — but **legal-obligation override applies**

Deferred Phase 2: Portability (§31), Restriction (§34).

Erasure override policy: Reply within 30 days (§31 timeline) with explicit reason citing legal obligation §24(3) + Revenue Code 5 ปี.

### 14.3 Breach response workflow (§37(4))

Automated:
1. DETECT — SIEM/audit log anomaly alert
2. TRIAGE — security lead + DPO joint
3. NOTIFY_PDPC_72H — mandatory
4. NOTIFY_SUBJECT — if high-risk per DPO assessment

Notification templates required in implementation.

### 14.4 PII retention

- Period: **7 ปี** (RD max conservative)
- After retention: **PSEUDONYMIZE** (SHA-256 hash + salt)
- Statistical link preserved for analytics (no raw PII)

### 14.5 PII minimization in printed/scanned outputs

- Shipping label: mask phone (`xxx-xxx-1234`), mask address (district only)
- Full PII stored in encrypted retention store, separate table, access via DSAR + audit T2.

---

## §15 Tax Integration (NEW v0.2.0)

Source: W1 + W6 decisions + tax-th specialist review. Reviewer required: CFO + Tax counsel + tax-th-specialist.

### 15.1 Event taxonomy (5 events, 4 Phase 1 active)

Delivery: **TRANSACTIONAL_OUTBOX** (reuses WU-205 infrastructure). Polling worker. Idempotency key = `{event_type}-{doc_id}-{version}`.

| Event | Phase | Consumers |
|-------|-------|-----------|
| `WMS_OUTBOUND_CONFIRMED` | 1 | AR (invoice), GL (journal), e-Tax (opt-in), Customs (if export) |
| `WMS_INBOUND_CONFIRMED` | 1 | AP (match PO + landed cost), GL (journal), Customs (if import) |
| `WMS_ZONE_MOVEMENT` | 1 | GL (inter-zone), Customs (mandatory) |
| `WMS_SCRAP_CONFIRMED` | 1 | GL (scrap journal + reverse VAT if applicable) |
| `WMS_INTERCOMPANY_REQUEST` | **2 (DEFERRED)** | Sales/Purchase doc generation (when multi-entity) |

### 15.2 VAT payload (in `WMS_OUTBOUND_CONFIRMED`)

| Field group | Fields | Trigger |
|---|---|---|
| **Deemed sale (VAT-1)** | `marketValueSatang`, `taxRelevance.isDeemedSale: bool` | Sample/FOC/giveaway > 200 บาท (ม.77/1(8)(d) + ประกาศอธิบดี 40) |
| **Branch transfer (VAT-3)** | `branch_vat_registration_no` | Transfer ≥ 200K within same juristic + branch separate VAT reg (ม.86/4) |
| **Consignment (VAT-4)** | `stock_status: CONSIGNED_OUT` | Consignment outbound — tax point on consignee sale (ม.78(1)(b)) |
| **Export zero-rate (VAT-8)** | `customsEntryNo`, `billOfLadingRef`, `commercialInvoiceRef`, `packingListRef`, `taxRelevance.isZeroRate: bool` | Export shipment (ม.80/1 + ประกาศ 105/2543) |

### 15.3 VAT payload (in `WMS_INBOUND_CONFIRMED`)

| Field group | Fields | Trigger |
|---|---|---|
| **Import VAT (VAT-5)** | `importEntryNo`, `cifSatang`, `importDutySatang`, `importVatSatang`, `supplierTaxInvoiceDate` | Import inbound — feeds AP claim input VAT |
| **Service from abroad** | `serviceFromAbroadFlag: bool` | PP36 trigger (ม.83/6, 83/7) |
| **6-month claim window (VAT-6)** | Aging tracker on `supplierTaxInvoiceDate` | Alert at 5mo warning, 6mo expire (ม.82/3 ว.4) |

### 15.4 VAT payload (in `WMS_SCRAP_CONFIRMED`)

| Field | Values | Effect |
|---|---|---|
| `scrapMethod` | `DESTROYED_WITNESSED` | No output VAT + may reverse input VAT |
| | `SOLD_AS_SCRAP` | Trigger output VAT 7% |
| | `RETURNED_SUPPLIER` | AP debit note |
| `witnessType` | `RD_OFFICER`, `EXTERNAL_AUDITOR`, `INTERNAL_ONLY` | Evidence type |
| `witnessDocRef` | string (photo/PDF URL) | Audit evidence |
| `reverseInputVat` | bool | Trigger AP reverse |

### 15.5 WHT tracking (P1)

| WHT | Trigger | Rate | Source |
|---|---|---|---|
| WHT-1 (3PL service) | `service_provider_type == 3PL` + juristic | 3% (PND53) | ม.3 เตรส + ทป.4/2528 |
| WHT-2 (Warehouse rental) | `warehouse.ownership_type == RENTED` | 5% (PND53) | ทป.4/2528 ข้อ 6 |
| WHT-3 (Freight) | `freight_carrier_type IN [3PL, INDIVIDUAL]` + juristic | 1% | ทป.4/2528 ข้อ 7 |

Required fields added to relevant entities: `service_provider_type` (on receipt of service), `warehouse.ownership_type`, `warehouse.lease_contract_ref`, `freight_carrier_type`, `freight_amount`.

### 15.6 Transfer Pricing (TP-1) — Spec-ready (deferred enforcement)

Fields added to future `WMS_INTERCOMPANY_REQUEST` event (Phase 2 activation):
- `intercompany_transfer_price: BigInt`
- `arm_length_method: enum [CUP, RPM, CPM, TNMM, PSM]`
- `markup_bps: int` (basis points)
- `benchmark_study_ref: string` (TP local file reference)

Source: ม.71 ทวิ + 71 ตรี + ประกาศอธิบดี 400/2563. Enable when KX has multi-entity group.

### 15.7 Customs Re-export drawback (CUS-4) — Spec-ready

Fields per `stock_lot`:
- `original_import_entry_no: string nullable` (ใบขนนำเข้า)
- `import_date: date nullable`
- `re_export_deadline: date nullable` (auto-calc `import_date + 1 year`)
- `eligible_for_drawback: bool computed`

Drawback rule (Customs Act 2560 ม.19): Re-export within 1 ปี → claim 9/10 duty back.

### 15.8 Costing event payload (in all events)

Per W1 decision §6.2 hierarchy. Events emit:
- `costing_method_used: enum`
- `unit_cost_satang: BigInt` (resolved per costing method)
- `cost_layer_ref: string` (FIFO/Lot-specific) or moving average snapshot

---

## §16 Recall Module (NEW v0.2.0)

Source: W2 decisions + compliance-officer review.

### 16.1 Trigger types (Phase 1)

- `WARRANTY` — post-sales defect (automotive/electronics)
- `QUALITY_ISSUE` — QC found defective batch post-shipment
- `VOLUNTARY` — business decision (PR/safety)
- **Deferred**: `REGULATORY` — FDA/อย./Customs mandate (per KX scope — enable for Food/Pharma)

### 16.2 Lot-trace pattern — BIDIRECTIONAL (Codex/FSMA standard)

- **One-up**: lot → supplier batch / production batch (root cause analysis)
- **One-down**: lot → customer list (notification + recall execution)

⚠ v0.1.0 BA mentioned "4-back/1-forward" — that was wrong; Codex CXC 1-1969 (Rev. 2020) + FSMA §204 = "one-up/one-down".

### 16.3 Workflow states

```
INITIATED → INVESTIGATING → APPROVED → NOTIFICATION_DRAFT → NOTIFICATION_SENT → RETURN_TRACKING → CLOSED
```

### 16.4 Required artifacts (per recall)

- `lot_query_result.csv`
- `customer_notification_log`
- `return_receipt_log`
- `destruction_certificate` (if scrap)
- `root_cause_analysis.pdf`

### 16.5 Recall ≠ Return-supplier

v0.1.0 spec only had "return supplier" workflow. Recall is a **separate module** with different lifecycle, regulatory hooks, and public notification capability.

Audit tier: T2_HASH_CHAINED (per §17).

---

## §17 Audit Trail Architecture (NEW v0.2.0)

Source: W2 decisions + compliance-officer review.

### 17.1 3-tier strategy

| Tier | Purpose | Storage | Retention | Mandatory |
|------|---------|---------|-----------|-----------|
| **T1 Operational** | Day-to-day inquiry, debug | PostgreSQL outbox + CDC (WU-205 reuse) | 90 days | Yes |
| **T2 Compliance** | Regulatory audit (RD, อย., customer audit, SOX-equivalent) | MinIO Object Lock WORM + hash-chain (SHA-256 prev→curr) + monthly Merkle root | max(legal, business) — typically 7 ปี | Yes |
| **T3 Legal Hold** | Dispute/litigation evidence | T2 snapshot + RFC 3161 TSA timestamp (optional) | Indefinite during hold | No (on-demand) |

### 17.2 T2 covered events (all 4 categories)

- **Stock movement**: `WMS_OUTBOUND_CONFIRMED`, `WMS_INBOUND_CONFIRMED`, `WMS_ZONE_MOVEMENT`, `WMS_SCRAP_CONFIRMED`, `INTERNAL_TRANSFER`, `STOCK_ADJUSTMENT`, `RESERVATION_CHANGE`
- **Master data**: SKU create/update/activate/inactivate/merge; BOM version/approve/obsolete; warehouse create/update/merge/split; location create/update/merge; storage class change
- **Costing**: `costing_method_change` (any level), approval_workflow_events, variance_journal_post, landed_cost_allocation
- **User access**: login/logout/session, permission_change, role_assignment, DSAR request/response, data_export_event

### 17.3 Required event fields

```yaml
eventId: UUID v7
prevHash: SHA-256 of previous T2 event
currHash: SHA-256 of current payload
tsUTC: ISO 8601 (NTP-sync; TSA-signed for T3)
actor: { userId, role, authMethod }
action: enum
entityRef: { type, id, version }
before: JSON diff (PII masked)
after: JSON diff (PII masked)
lawfulBasis: PDPA enum (per row)
regulationContext: string[] (e.g., ["pdpa", "tax_th"])
evidenceFiles: [{ url, hash }]
```

### 17.4 Verification

- Chain verify script: `scripts/audit/verify-chain.ts` (must pass in CI)
- Monthly anchor: Merkle root → public ledger (OpenTimestamps optional)

---

## §18 Compliance Matrix (NEW v0.2.0)

Source: W2 + compliance-officer review.

### 18.1 Per-product industry vertical profile (master entity)

```yaml
ProductIndustryProfile:
  code: food | pharma | medical-device | cosmetic | chemical | pesticide | tobacco | alcohol | general | electronics
  countryScope: [TH, US, EU, JP, ...]
  regulations:
    - regulationId
    - jurisdiction
    - citation (มาตรา + ปี)
    - controlRefs (ISO Annex / NIST control)
    - retentionDays
    - mandatoryFields (point to entity fields)
    - workflowHooks (recall, DSAR, breach)
    - auditTier (T1/T2/T3)
  inheritance: composable (e.g., food + halal + thai-export)
```

### 18.2 Per-entity decoration

Domain entities (SKU, Lot, Shipment) declare:
```yaml
complianceProfile:
  inheritsFrom: [base, food-th, halal]
  pii: [customerId, shipmentAddress]
  retentionPolicy: max(food-th, pdpa)
```

### 18.3 KX MVP scope

`docs/compliance/MATRIX.yaml` ships with **general** + **electronics** + **industrial** profiles enforced. Food/Pharma/Cosmetic/Chemical/Tobacco/Alcohol profiles **spec-ready but disabled** per customer onboarding.

### 18.4 TH retention map

| Record type | Min retention | Source |
|---|---|---|
| Tax invoice / VAT | 5 ปี (max 7) | ม.87/3 |
| Accounting record | 5 ปี (extend 7) | พรบ.การบัญชี 2543 ม.14 |
| PDPA consent log | per purpose | PDPA ม.37 |
| Audit log security | ≥ 1 ปี | ISO 27001 A.8.15 |
| Internet log | 90 วัน | พรบ.คอมพิวเตอร์ ม.26 |

---

## §19 Forecast Feed Contract (NEW v0.2.0)

Source: W5 + forecast-analyst review. Implementation = WU-325.

### 19.1 Pattern + delivery

- Pattern = `PUSH_EVENT_DRIVEN`
- Publisher: Sales/Marketing module
- Subscriber: Inventory Planning Policy module
- Event name: `forecast.updated.v1`
- Trigger: forecast cycle completion (typically D+1 06:00 per `FORECASTING_PLAYBOOK §13 SLO`)

### 19.2 Payload schema (v1 — see WU-325 acceptance)

```json
{
  "event": "forecast.updated.v1",
  "occurredAt": "ISO8601 UTC",
  "forecastJobId": "string (idempotency key)",
  "horizon": { "unit": "week|day|month", "length": "int" },
  "granularity": "enum",
  "scope": {
    "companyId": "ref",
    "warehouseIds": ["ref"],
    "physicalSkuIds": ["ref"]
  },
  "items": [
    {
      "physicalSkuId": "ref",
      "warehouseId": "ref",
      "buckets": [
        {
          "bucketStart": "date",
          "bucketEnd": "date",
          "point": "decimal",
          "p50": "decimal",
          "p80": { "lower": "decimal", "upper": "decimal" },
          "p95": { "lower": "decimal", "upper": "decimal" },
          "components": { "baseline": "decimal", "trend": "decimal", "seasonality": "decimal", "promo": "decimal", "calendar": "decimal" }
        }
      ],
      "confidence": "high|medium|low|critical",
      "modelChampion": "prophet|nbeats|tft|croston",
      "metrics": { "wmape_4w": "decimal", "mase": "decimal", "trackingSignal": "decimal" },
      "freshness": { "asOf": "ISO8601", "ageHours": "decimal" }
    }
  ],
  "audit": {
    "configHash": "SHA-256",
    "dataHash": "SHA-256",
    "codeCommit": "git_sha",
    "approver": "string"
  }
}
```

### 19.3 SLA + governance

- Freshness SLA: D+1 06:00
- Stale threshold: > 48h daily / 7d weekly / 30d monthly → block auto-create downstream
- Idempotency: `forecastJobId` (re-receiving = no-op)
- Schema evolution: v1 → v2 follows `DATA_CONTRACT_EVOLUTION_RULES.md`
- OSMA preflight 5-gate (freshness/completeness/consistency/simulation/canary) MUST pass before commit
- Decision Chain: AI Role = Advisory; Human Gate = Required for auto-create downstream; Owner = Demand/MFG Planner; Override = revert + audit

### 19.4 Confidence threshold gates

See §5.7.6 for thresholds. Low confidence → review queue; Critical → block auto-create downstream document.

---

## §20 Vertical Scope Declaration (NEW v0.2.0)

Source: W1 scope decision.

### 20.1 KX MVP enforced verticals

- `INDUSTRIAL_B2B` — wholesale distribution, OEM components, B2B parts
- `RETAIL_CONSUMER_GENERAL` — general FMCG, electronics, household goods

### 20.2 Spec-ready (data model supported, enforcement disabled per customer)

- `FOOD_FMCG` — Food/beverage requires FDA GMP + HACCP + FEFO mandatory + temperature log
- `PHARMA` — DSCSA + PIC/S GMP + lot-specific costing + serialization (Drug)
- `COSMETIC_REGULATED` — PIF + ACD + EU CPNP if export
- `HAZMAT_CHEMICAL` — UN class + SDS + segregation matrix
- `MEDICAL_DEVICE` — UDI + ISO 13485 + พรบ.เครื่องมือแพทย์
- `BONDED_WAREHOUSE` — Customs IT linkage + CCTV + monthly inventory report
- `BOI_FREE_ZONE` — Section 36/37 + RMTS Online interface

### 20.3 Activation mechanism

Per `Company` master:
```yaml
enabled_verticals:
  - INDUSTRIAL_B2B
  - RETAIL_CONSUMER_GENERAL

active_compliance_profiles:
  - general
  - electronics-th

# To enable food vertical:
# 1. Add FOOD_FMCG to enabled_verticals
# 2. Activate compliance profile food-th
# 3. Compliance Officer + DPO sign-off
# 4. Customer-onboarding checklist
```

---

## §21 Architecture & Migration (NEW v0.2.0)

Source: W7+W8 decisions.

### 21.1 Canonical routes

| Domain | Route | Content |
|---|---|---|
| Inventory (master data) | `/inventory/*` | SKU, category, UOM, BOM master, variant group, planning policy, lot trace, dashboard |
| WMS (operations) | `/wms/*` | warehouses, bins, receiving, putaway, picking, packing, shipping, stock count, LPN, zone movement, dashboard |
| Manufacturing | `/manufacturing/*` | routing master, work centers, production orders, MRP |

### 21.2 Legacy `/inv/*` migration

Strategy: **CANONICAL + DEPRECATION**.

- HTTP 301 redirect from `/inv/*` → canonical destination
- Deprecation period: 90 days post-launch announcement
- Sunset: after 6 months
- Middleware: Next.js `middleware.ts` with matcher `^/inv(/.*)?$`

### 21.3 Backward compat — Delete placeholder

Per W7+W8 S3 decision:
- Existing `src/app/(protected)/inv/{Product,GoodsReceive,GoodsIssue,GoodsTransfer,GoodsCounting,Catagory}/page.tsx` are empty placeholders — safe to delete
- No data migration needed
- Coordinate with WU-318 owner to release shared lock on `src/app/(protected)/inv/`
- Note: "Catagory" is spelling typo from v0.1.0 — replaced by `/inventory/category`

### 21.4 modules.yaml extension (WU-328 scope)

Add 5 new modules:
- `BOM_MASTER` (Inventory section, P1)
- `ROUTING_MASTER` (Manufacturing section, P2)
- `WORK_CENTER_MASTER` (Manufacturing section, P2)
- `PRODUCTION_ORDER` (Manufacturing section, P2)
- `MRP_RUN` (Manufacturing section, P2)

### 21.5 Production Order types (decision W7)

All 4 types supported Phase 1:
- `MTS` — Make-to-Stock (default Retail + general MFG)
- `MTO` — Make-to-Order (Industrial B2B custom)
- `ATO` — Assemble-to-Order (Electronics/configurable)
- `ETO` — Engineer-to-Order (Custom machinery)

Each type has: own MRP logic, cost collection method, WIP account, BOM default rule integration.

---

## §22 New Entities (v0.2.0)

### 22.1 Variant Group (M3)

Source: W3 decision. Schema:

```yaml
VariantGroup:
  id: ref
  name: string
  master_category_tag: ref
  dimensions: # ordered
    - { name: "size", type: ENUM, values: [S, M, L, XL] }
    - { name: "color", type: ENUM, values: [Red, Blue, Black, White] }
    - { name: "pack", type: ENUM, values: [Single, 3-Pack] }
```

Physical SKU links via `variant_group_id` + `variant_values` JSON. BOM still per-variant SKU. Phase 3+ Configurable Item generator deferred.

### 22.2 LPN / Handling Unit (M2)

Source: W3 decision. Schema:

```yaml
HandlingUnit:
  id: HU code (e.g., "HU-2026-00001234")
  parent_hu_id: nullable  # for nested: case in carton in pallet
  type: PALLET | CARTON | CASE | TOTE
  status: EMPTY | PARTIAL | FULL | LOCKED | DAMAGED
  location_id: ref
  capacity:
    max_weight_kg: decimal
    max_volume_m3: decimal
  contents:  # multi-SKU + multi-lot supported
    - sku_id: ref
      lot_id: nullable
      qty: decimal
      uom: ref
  last_movement_ts: datetime
  audit_event_tier: T2
```

Mixed-pallet via multiple `parent_hu_id` children.

### 22.3 Storage Class Master (C4)

See §4.2.2 for schema. Phase 1 seed: `GENERAL` + `HIGH_VALUE_LOCKED`. Other classes (cold/hazmat/food/halal) spec-ready disabled.

### 22.4 Recall Workflow Entity (C2)

See §16. Distinct from existing return-supplier flow. Audit T2.

---

**End of v0.2.0 spec.** Implementation WUs (320–328) can proceed pending stakeholder sign-off (CFO/Tax/DPO/Architect/MFG team/Owner).
