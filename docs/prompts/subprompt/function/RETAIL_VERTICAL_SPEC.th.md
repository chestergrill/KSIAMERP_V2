# RETAIL_VERTICAL_SPEC (TH) — Prompt เสริม

**v1.0.0** (2026-05-16) · **🟡 SPEC** (P3 — Batch G; gated by WU-310 POS) · **Parent**: [MASTER §2 + §11](../../MASTER_PROMPT.th.md) · **Related**: [POS_SPEC](./POS_SPEC.th.md) · [MULTI_COMPANY_DESIGN](./MULTI_COMPANY_DESIGN.th.md) · [FORM_STUDIO_SPEC](./FORM_STUDIO_SPEC.th.md) · [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md) · [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md)

> **Status**: draft (review pending) · **Source**: WU-314 strategic decision 2026-05-16 + EXECUTION_PLAN.md Batch G + POS_SPEC.th.md integration points
>
> **Strategic decision (user-approved 2026-05-16)**: RETAIL TH เลือกเหนือ F&B และ Hospital. เหตุผล: ตลาดค้าปลีก TH ใหญ่ที่สุด + ต่อเนื่องจาก WU-310 POS + e-commerce กำลังเติบโต + pattern ภาษี/สต็อกสุก Rejected: F&B (IT budget ต่ำกว่า), Hospital (compliance ramp ยาวกว่า).

---

## §1 วัตถุประสงค์

### 1.1 Purpose

Retail Vertical Pack คือ **layer เสริมบน KX ERP** ที่ประกอบด้วย:

- **Retail Data Model**: Product variants (SKU), promotions, loyalty program, gift cards, markdown pricing — ขยายบน INV/WMS/AR ที่มีอยู่
- **Pre-configured Workflows**: PO replenishment, markdown approval, return/refund, stocktake — ใช้ WU-205 Workflow Engine
- **Retail Reports**: 10 รายงานสำเร็จรูป เชื่อมต่อ WU-301 BI Dashboard
- **E-commerce Connector v1**: Shopify product import + order sync + inventory update (one-way)

**ถ้าไม่มี**: KX ERP เป็น general-purpose ERP ที่ไม่สามารถ compete กับ Shopify/Lightspeed/Odoo Retail ในตลาดร้านค้าปลีกไทยได้ — ลูกค้า retail chain 3–50 สาขาต้องใช้ระบบต่างหาก ทำให้ integration ยาก + ข้อมูลกระจัดกระจาย

### 1.2 Vertical Selection Rationale

| เหตุผล | รายละเอียด |
|---|---|
| ตลาดใหญ่ที่สุด | ค้าปลีก TH มีร้านค้า SME 3.5+ ล้านราย (กระทรวงพาณิชย์) |
| Pairs กับ WU-310 POS | POS เป็น foundation — retail vertical ต้องการ POS checkout path |
| E-commerce trend | Shopify TH เติบโต 40%+ YoY; ร้าน online-first ต้องการ ERP backend |
| Pattern สุก | SKU/promotion/loyalty เป็น well-established domain — implementation risk ต่ำ |
| Inventory + AR ready | WMS + AR (WU-206) พร้อมแล้ว — retail เป็น natural extension |

### 1.3 Target Customer

- **Retail chains**: 3–50 สาขา (apparel, specialty, home goods, electronics)
- **Specialty stores**: แฟรนไชส์ระดับเดียวที่ต้องการ promo/loyalty
- **Online-first brands**: สินค้าหลักขาย Shopify + ต้องการ ERP backend (inventory, AR, tax)

### 1.4 Scope

| ในขอบเขต (v1) | นอกขอบเขต (defer) |
|---|---|
| Product variants (SKU) + barcode (EAN-13/GTIN) | Lazada/Shopee TH deep integration (v2) |
| Promotion engine: PERCENT_OFF / FIXED_OFF / BUY_X_GET_Y / BUNDLE / TIERED | TV/Livestream commerce (TikTok Shop — v2) |
| Loyalty program: BRONZE/SILVER/GOLD/PLATINUM + point earn/redeem | BNPL (Buy Now Pay Later) |
| Gift cards: issue / redeem / reload / refund | Subscription products (monthly box — v2) |
| Markdown pricing + approval workflow | Marketplace consignment (vendor consigns to KX store — v2) |
| Shopify import: products + orders + inventory sync | Multi-currency pricing (tourist market — MultiCo extension) |
| 10 retail reports pre-built | B2C omni-channel returns across channels (v2) |
| B2B wholesale pricing tier (PriceList config) | Real-time bi-directional Shopify inventory sync (v2 via WU-312 CDC) |
| Per-store RBAC isolation | Card-linked loyalty (bank-issued rewards — v2) |

### 1.5 Relationship ระหว่างโมดูล

```
Barcode Scanner (WU-310 POS)
        │
        ▼
ProductCatalogService ──→ ProductVariant.searchByBarcode()
        │
        ▼
PromotionEngine.applyPromotions(cart, customer) ──→ PosTransactionService.complete()
        │
        ├──→ LoyaltyService.earnPoints() ──→ LoyaltyAccount (outbox, async)
        │
        └──→ GiftCardService.redeem() ──→ PosPayment (GIFT_CARD method v2)
                                           │
Shopify Connector ──→ ProductCatalogService.importFromShopify()
        │             │
        │             └──→ InventorySync (KX → Shopify, hourly)
        │
        └──→ ArInvoiceService (WU-206) ──→ Shopify order → AR invoice
                │
                └──→ WmsService (INV) ──→ inventory decrement

MarkdownApprovalWorkflow ──→ WU-205 WorkflowEngine ──→ PriceService.applyMarkdown()
        │
RetailBIReports ──→ WU-301 BI Dashboard ──→ 10 pre-built retail reports

RetailEvents ──→ WU-312 CDC ──→ HubSpot / Mailchimp (marketing)
```

---

## §2 Domain Model Extensions

> **Money representation**: `BigInt` (หน่วย satang = THB × 100) ตาม WU-201 decision. ห้ามใช้ `Float` หรือ `Decimal` สำหรับ amount/price field ทุกตัวใน Retail module.
> `companyId` required ทุก model. `branchId` required สำหรับ model ที่มี per-store isolation.

### 2.1 ProductVariant (SKU)

```prisma
model ProductVariant {
  id                  String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId           String   @db.ObjectId
  // อ้างอิง parent Product (INV module — existing)
  productId           String   @db.ObjectId
  parentProductId     String?  @db.ObjectId  // สำหรับ variant ของ variant (เช่น bundle)
  sku                 String   // Stock Keeping Unit — unique ต่อ company
  barcode             String?  // EAN-13 หรือ GTIN-14 (13 หรือ 14 หลัก)
  barcodeType         BarcodeType @default(EAN13)
  // Variant attributes (color, size, fit, material, ฯลฯ)
  variantAttributes   Json     // { "color": "Navy", "size": "M", "fit": "Regular" }
  // Size chart link (apparel / shoes / jewelry)
  sizeChartId         String?  @db.ObjectId
  // Retail pricing snapshot (ราคา canonical อยู่ใน ProductPrice — ดู §2.6)
  retailPriceSnapshot BigInt?  // satang — denormalize เพื่อ POS speed (ไม่ใช่ source of truth)
  costSnapshot        BigInt?  // satang — COGS snapshot
  isActive            Boolean  @default(true)
  // Shopify mapping
  shopifyVariantId    String?  // Shopify GID เช่น "gid://shopify/ProductVariant/123"
  shopifyProductId    String?  // Shopify product GID
  lastShopifySyncAt   DateTime?
  // Audit
  createdAt           DateTime @default(now())
  updatedAt           DateTime @updatedAt
  createdBy           String   @db.ObjectId
  updatedBy           String   @db.ObjectId
  version             Int      @default(0)

  images              ProductImage[]
  prices              ProductPrice[]

  @@unique([companyId, sku])
  @@index([companyId, productId])
  @@index([companyId, barcode])
  @@index([shopifyVariantId])
}

enum BarcodeType { EAN13 GTIN14 UPC_A QR_CODE INTERNAL }
```

### 2.2 SizeChart (Apparel / Shoes / Jewelry)

```prisma
model SizeChart {
  id          String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId   String   @db.ObjectId
  name        String   // "Apparel TH Women", "Shoes EU"
  vertical    SizeChartVertical
  // rows: [ { label: "S", measurements: { chest_cm: 86, waist_cm: 68 } }, ... ]
  rows        Json
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  createdBy   String   @db.ObjectId
  updatedBy   String   @db.ObjectId

  @@unique([companyId, name])
  @@index([companyId, vertical])
}

enum SizeChartVertical { APPAREL SHOES JEWELRY ACCESSORIES }
```

### 2.3 ProductImage

```prisma
model ProductImage {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String   @db.ObjectId
  // ผูกกับ Product หรือ ProductVariant (ไม่บังคับทั้งสอง — อย่างน้อยหนึ่งต้องระบุ)
  productId       String?  @db.ObjectId
  variantId       String?  @db.ObjectId
  variant         ProductVariant? @relation(fields: [variantId], references: [id])
  url             String   // CDN URL (ไม่เก็บ binary ใน DB)
  altTh           String?  // alt text ภาษาไทย
  altEn           String?  // alt text อังกฤษ
  sortOrder       Int      @default(0)  // น้อย = แสดงก่อน
  isPrimary       Boolean  @default(false)
  width           Int?     // pixel
  height          Int?     // pixel
  createdAt       DateTime @default(now())
  createdBy       String   @db.ObjectId

  @@index([companyId, productId])
  @@index([companyId, variantId])
}
```

### 2.4 Promotion

```prisma
model Promotion {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String   @db.ObjectId
  code            String   // unique promo code เช่น "SUMMER20"
  name            String
  type            PromotionType
  startDate       DateTime
  endDate         DateTime
  // scopeJSON: { "categories": ["CAT-001"], "skus": ["SKU-A"], "customerSegments": ["GOLD"] }
  scopeJson       Json     @default("{}")
  priority        Int      @default(0)  // สูง = ตรวจก่อน; ใช้ใน stacking resolution
  isStackable     Boolean  @default(false)  // สามารถ stack กับ promo อื่นได้ไหม
  maxUsageTotal   Int?     // null = ไม่จำกัด
  maxUsagePerCustomer Int? // null = ไม่จำกัด
  isActive        Boolean  @default(true)
  channel         PromotionChannel @default(ALL)
  // Audit
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  createdBy       String   @db.ObjectId
  updatedBy       String   @db.ObjectId

  rules           PromotionRule[]
  usages          PromotionUsage[]

  @@unique([companyId, code])
  @@index([companyId, isActive, startDate, endDate])
  @@index([companyId, channel])
}

enum PromotionType {
  PERCENT_OFF      // ลด % จากราคาขาย
  FIXED_OFF        // ลดจำนวนเงินคงที่
  BUY_X_GET_Y      // ซื้อ X ได้ Y ฟรี/ราคาพิเศษ
  BUNDLE           // ซื้อ set ราคาพิเศษ
  TIERED           // ซื้อมาก ลดมาก (quantity break)
}

enum PromotionChannel { ALL POS ONLINE WHOLESALE }
```

### 2.5 PromotionRule

```prisma
// condition + action เก็บเป็น JSONLogic expression
model PromotionRule {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  promotionId     String   @db.ObjectId
  promotion       Promotion @relation(fields: [promotionId], references: [id])
  companyId       String   @db.ObjectId
  sortOrder       Int      @default(0)  // ลำดับการประเมิน
  // condition: JSONLogic — ตรวจสอบ cart/customer context
  // ตัวอย่าง: { ">=": [{ "var": "cart.qty" }, 3] }
  // ตัวอย่าง: { "in": [{ "var": "customer.tier" }, ["GOLD", "PLATINUM"]] }
  condition       Json
  // action: JSONLogic — กำหนด discount
  // ตัวอย่าง: { "discount_percent": 15 }
  // ตัวอย่าง: { "free_qty": 1, "cheapest": true }
  action          Json
  description     String?  // อธิบายกฎเป็นภาษาคน

  @@index([promotionId])
  @@index([companyId])
}
```

### 2.6 PromotionUsage

```prisma
model PromotionUsage {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  promotionId     String   @db.ObjectId
  promotion       Promotion @relation(fields: [promotionId], references: [id])
  companyId       String   @db.ObjectId
  transactionId   String   @db.ObjectId   // PosTransaction หรือ AR Invoice
  transactionType String   // "POS" | "ECOMMERCE" | "WHOLESALE"
  customerId      String?  @db.ObjectId
  discountAmount  BigInt   // satang — ส่วนลดที่ใช้จริงในการซื้อนี้
  usedAt          DateTime @default(now())

  @@index([promotionId, usedAt])
  @@index([companyId, customerId])
  @@index([transactionId])
}
```

### 2.7 LoyaltyProgram

```prisma
model LoyaltyProgram {
  id                  String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId           String   @db.ObjectId
  name                String
  // pointsPerThb: จำนวน points ต่อ 1 THB ที่ใช้จ่าย
  // เก็บเป็น Integer × 100 เพื่อรองรับ 0.5 pt/THB = 50
  pointsPerThbX100    Int      @default(100)  // 100 = 1 pt/THB; 50 = 0.5 pt/THB
  // redemptionRate: จำนวน points ที่แลก 1 THB
  pointsPerThbRedemption Int   @default(100)  // 100 points = 1 THB
  // Point expiry
  pointExpiryMonths   Int      @default(12)   // 12 เดือน (ดู §10 open question)
  isActive            Boolean  @default(true)
  // Tier thresholds (lifetime spend THB)
  bronzeThresholdThb  BigInt   @default(0)         // 0 THB = เริ่มต้น
  silverThresholdThb  BigInt   @default(500000)     // 5,000 THB
  goldThresholdThb    BigInt   @default(2000000)    // 20,000 THB
  platinumThresholdThb BigInt  @default(10000000)   // 100,000 THB
  createdAt           DateTime @default(now())
  updatedAt           DateTime @updatedAt
  createdBy           String   @db.ObjectId
  updatedBy           String   @db.ObjectId

  accounts            LoyaltyAccount[]

  @@unique([companyId, name])
}

enum LoyaltyTier { BRONZE SILVER GOLD PLATINUM }
```

### 2.8 LoyaltyAccount

```prisma
model LoyaltyAccount {
  id                  String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId           String   @db.ObjectId
  customerId          String   @db.ObjectId
  programId           String   @db.ObjectId
  program             LoyaltyProgram @relation(fields: [programId], references: [id])
  currentTier         LoyaltyTier @default(BRONZE)
  balance             Int      @default(0)   // points คงเหลือ (ไม่หมดอายุ)
  lifetimeEarned      Int      @default(0)   // points ทั้งหมดที่เคยได้รับ
  lifetimeRedeemed    Int      @default(0)   // points ทั้งหมดที่เคยแลก
  lifetimeSpendSatang BigInt   @default(0)   // THB ทั้งหมดที่ใช้จ่าย (ใช้คำนวณ tier)
  createdAt           DateTime @default(now())
  updatedAt           DateTime @updatedAt
  version             Int      @default(0)   // optimistic concurrency

  transactions        LoyaltyTransaction[]

  @@unique([companyId, customerId, programId])
  @@index([companyId, currentTier])
}
```

### 2.9 LoyaltyTransaction

```prisma
model LoyaltyTransaction {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  accountId       String   @db.ObjectId
  account         LoyaltyAccount @relation(fields: [accountId], references: [id])
  companyId       String   @db.ObjectId
  type            LoyaltyTxType
  points          Int      // + = เพิ่ม; - = หัก
  // reference: PosTransaction.id หรือ ArInvoice.id หรือ "ADMIN-{userId}-{reason}"
  reference       String
  referenceType   String   // "POS" | "ECOMMERCE" | "ADMIN_ADJUST" | "EXPIRE"
  expiresAt       DateTime? // null = ไม่มีวันหมดอายุ (กรณี ADJUST/EXPIRE)
  note            String?
  idempotencyKey  String   @unique  // "{type}-{reference}-{accountId}"
  createdAt       DateTime @default(now())
  createdBy       String   @db.ObjectId  // userId หรือ "SYSTEM"

  @@index([accountId, createdAt])
  @@index([companyId, expiresAt])
}

enum LoyaltyTxType { EARN REDEEM ADJUST EXPIRE }
```

### 2.10 GiftCard

```prisma
model GiftCard {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String   @db.ObjectId
  cardNumber      String   // 16-digit masked display เช่น "GIFT-XXXX-XXXX-1234"
  cardHash        String   // hash ของ cardNumber + secret (ค้นหาตอน redeem)
  initialBalance  BigInt   // satang
  currentBalance  BigInt   // satang
  issuedAt        DateTime @default(now())
  expiresAt       DateTime?  // null = ไม่มีวันหมดอายุ (แนะนำ 1 ปี)
  status          GiftCardStatus @default(ACTIVE)
  recipientName   String?
  recipientEmail  String?  // สำหรับส่ง digital (v2) — ไม่ใช้ส่ง SMS
  message         String?
  issuedBy        String   @db.ObjectId   // userId หรือ branchId
  // Audit
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  version         Int      @default(0)

  transactions    GiftCardTransaction[]

  @@unique([companyId, cardNumber])
  @@index([companyId, status])
  @@index([cardHash])  // ใช้ค้นหาตอน redeem
}

enum GiftCardStatus { ACTIVE FULLY_REDEEMED EXPIRED VOIDED SUSPENDED }
```

### 2.11 GiftCardTransaction

```prisma
model GiftCardTransaction {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  cardId          String   @db.ObjectId
  card            GiftCard @relation(fields: [cardId], references: [id])
  companyId       String   @db.ObjectId
  type            GiftCardTxType
  amount          BigInt   // satang — ปริมาณที่เปลี่ยนแปลง (+ reload; - redeem)
  balanceBefore   BigInt   // satang — snapshot ก่อน transaction
  balanceAfter    BigInt   // satang — snapshot หลัง transaction
  // reference: PosTransaction.id (REDEEM) หรือ ArInvoice.id (ISSUE แบบ invoice)
  reference       String?
  referenceType   String?  // "POS" | "ECOMMERCE" | "ADMIN"
  idempotencyKey  String   @unique  // "{type}-{cardId}-{reference}"
  note            String?
  createdAt       DateTime @default(now())
  createdBy       String   @db.ObjectId

  @@index([cardId, createdAt])
  @@index([companyId, type])
}

enum GiftCardTxType { ISSUE REDEEM RELOAD REFUND VOID ADJUST }
```

### 2.12 PriceList

```prisma
model PriceList {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String   @db.ObjectId
  name            String   // "ราคาปลีก 2026", "ราคาส่ง B2B"
  currency        String   @default("THB")
  effectiveFrom   DateTime
  effectiveTo     DateTime?  // null = ไม่มีวันหมดอายุ
  customerSegment PriceSegment @default(RETAIL)
  isActive        Boolean  @default(true)
  // priority: กรณีหลาย PriceList match customer → ใช้ priority สูงสุด
  priority        Int      @default(0)
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  createdBy       String   @db.ObjectId
  updatedBy       String   @db.ObjectId

  prices          ProductPrice[]

  @@unique([companyId, name])
  @@index([companyId, customerSegment, isActive])
}

enum PriceSegment { RETAIL WHOLESALE B2B STAFF CLEARANCE }
```

### 2.13 ProductPrice

```prisma
model ProductPrice {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String   @db.ObjectId
  priceListId     String   @db.ObjectId
  priceList       PriceList @relation(fields: [priceListId], references: [id])
  // ระบุ productId หรือ variantId (ไม่ใช่ทั้งสอง — variantId มี priority สูงกว่า)
  productId       String?  @db.ObjectId
  variantId       String?  @db.ObjectId
  variant         ProductVariant? @relation(fields: [variantId], references: [id])
  retailPrice     BigInt   // satang — ราคาขาย
  cost            BigInt?  // satang — ต้นทุน (ใช้คำนวณ margin)
  markdown        BigInt?  // satang — ราคาลด (ถ้ามี active markdown)
  markdownReason  MarkdownReason?
  markdownEndsAt  DateTime?
  // version สำหรับ audit price history
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  createdBy       String   @db.ObjectId
  updatedBy       String   @db.ObjectId
  version         Int      @default(0)

  markdownApprovals MarkdownApproval[]

  @@index([companyId, priceListId])
  @@index([companyId, variantId])
  @@index([companyId, productId])
}

enum MarkdownReason { CLEARANCE SEASONAL DAMAGED OVERSTOCK PROMOTION_CLOSE }
```

### 2.14 MarkdownApproval

```prisma
// Approval record สำหรับการเปลี่ยนแปลงราคาที่ต้องผ่าน workflow
model MarkdownApproval {
  id                  String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId           String   @db.ObjectId
  productPriceId      String   @db.ObjectId
  productPrice        ProductPrice @relation(fields: [productPriceId], references: [id])
  oldPrice            BigInt   // satang — ราคาเดิม
  newPrice            BigInt   // satang — ราคาที่เสนอ
  reason              MarkdownReason
  proposedBy          String   @db.ObjectId   // userId ที่เสนอ (store manager)
  approvedBy          String?  @db.ObjectId   // userId ที่อนุมัติ (category manager)
  approvedAt          DateTime?
  rejectedBy          String?  @db.ObjectId
  rejectedAt          DateTime?
  rejectionNote       String?
  status              ApprovalStatus @default(PENDING)
  workflowInstanceId  String?  @db.ObjectId   // WU-205 WorkflowInstance ref
  idempotencyKey      String   @unique  // "MARKDOWN-{productPriceId}-{proposedBy}-{now}"
  createdAt           DateTime @default(now())
  updatedAt           DateTime @updatedAt

  @@index([companyId, status])
  @@index([workflowInstanceId])
}

enum ApprovalStatus { PENDING APPROVED REJECTED CANCELLED }
```

---

## §3 Service Contracts (Ports)

> Architecture: **Dual-track** ตาม WU-101 ADR — Retail Vertical เป็น Phase 4 module → วางที่ `service/vertical-pack/retail/` ตาม module_scope ใน WU-314. ถ้าทีม approve Hexagonal migration → `src/domain/services/vertical-pack/retail/` + port ที่ `src/domain/ports/retail.ts`. ห้ามสร้างทั้งสองที่พร้อมกัน — flag ก่อน claim WU-314 และบันทึก decision ใน WORKLOG.

### 3.1 ProductCatalogService

```typescript
// ห้าม import Prisma ใน port interface นี้

export interface CreateProductVariantInput {
  companyId: string;
  productId: string;
  sku: string;
  barcode?: string;
  barcodeType?: BarcodeType;
  variantAttributes: Record<string, string>;  // { color, size, fit, ... }
  sizeChartId?: string;
  idempotencyKey: string;
}

export interface PublishToChannelsInput {
  companyId: string;
  variantIds: string[];
  channels: ("POS" | "SHOPIFY")[];
  idempotencyKey: string;
}

export interface ProductCatalogService {
  createVariant(input: CreateProductVariantInput): Promise<{ variantId: string; sku: string }>;
  addImages(variantId: string, images: { url: string; alt?: string; isPrimary?: boolean }[], companyId: string): Promise<void>;
  updateVariantAttributes(variantId: string, attrs: Record<string, string>, companyId: string, version: number): Promise<void>;
  publishToChannels(input: PublishToChannelsInput): Promise<{ published: number; failed: { variantId: string; reason: string }[] }>;
  // searchByBarcode: ใช้โดย WU-310 POS ตอน scan
  searchByBarcode(barcode: string, companyId: string): Promise<ProductVariant | null>;
  // importFromShopify: Shopify connector (ดู §6)
  importFromShopify(shopifyProductId: string, companyId: string, mappingConfig: ShopifyMappingConfig): Promise<{ variantId: string; isNew: boolean }>;
}
```

### 3.2 PromotionEngine

```typescript
export interface CartContext {
  companyId: string;
  branchId: string;
  items: {
    variantId: string;
    sku: string;
    qty: number;
    unitPrice: bigint;    // satang
    categoryIds: string[];
  }[];
  customerId?: string;
  customerTier?: LoyaltyTier;
  channel: PromotionChannel;
  cartTotal: bigint;      // satang — subtotal ก่อน discount
}

export interface AppliedDiscount {
  promotionId: string;
  promotionCode: string;
  type: PromotionType;
  discountAmount: bigint; // satang — ส่วนลดที่ใช้
  affectedLineIds: string[];
  description: string;    // human-readable เช่น "ลด 15% สำหรับ GOLD member"
}

export interface PromotionEngine {
  // applyPromotions: ใช้โดย POS checkout (WU-310) + e-commerce order
  // target latency < 50ms (ดู §9 acceptance criteria)
  applyPromotions(cart: CartContext): Promise<AppliedDiscount[]>;
  // getActivePromotions: ใช้ preload ก่อนเปิด POS session (cache-friendly)
  getActivePromotions(companyId: string, channel: PromotionChannel): Promise<Promotion[]>;
  // validatePromoCode: ตรวจสอบ promo code ที่ลูกค้ากรอก
  validatePromoCode(code: string, cart: CartContext): Promise<{ valid: boolean; discount?: AppliedDiscount; reason?: string }>;
}
```

### 3.3 LoyaltyService

```typescript
export interface EarnPointsInput {
  companyId: string;
  customerId: string;
  programId: string;
  amountSatang: bigint;   // ยอดที่ใช้จ่าย (satang)
  reference: string;      // PosTransaction.id หรือ ArInvoice.id
  referenceType: "POS" | "ECOMMERCE";
  idempotencyKey: string; // "EARN-{reference}-{customerId}"
}

export interface RedeemPointsInput {
  companyId: string;
  customerId: string;
  programId: string;
  points: number;         // จำนวน points ที่ต้องการแลก
  reference: string;
  referenceType: "POS" | "ECOMMERCE";
  idempotencyKey: string; // "REDEEM-{reference}-{customerId}"
}

export interface LoyaltyService {
  // earnPoints: เรียกหลัง POS transaction COMPLETED (ผ่าน outbox — async)
  earnPoints(input: EarnPointsInput): Promise<{ pointsEarned: number; newBalance: number; tierUpgrade?: LoyaltyTier }>;
  // redeemPoints: ใช้ตอน checkout (synchronous — ต้องตรวจสอบ balance ก่อน)
  redeemPoints(input: RedeemPointsInput): Promise<{ thbCredit: bigint; newBalance: number }>;
  // checkTier: คำนวณ tier ใหม่จาก lifetimeSpend
  checkTier(customerId: string, programId: string, companyId: string): Promise<{ currentTier: LoyaltyTier; nextTierThreshold?: bigint; gap?: bigint }>;
  // adjustPoints: admin override (ADJUST type)
  adjustPoints(accountId: string, points: number, reason: string, adminId: string, companyId: string, idempotencyKey: string): Promise<{ newBalance: number }>;
  // expirePoints: รัน batch (scheduled — หมดอายุตาม LoyaltyProgram.pointExpiryMonths)
  expirePoints(companyId: string, programId: string, dryRun?: boolean): Promise<{ expiredCount: number; totalPointsExpired: number }>;
}
```

### 3.4 GiftCardService

```typescript
export interface IssueGiftCardInput {
  companyId: string;
  initialBalance: bigint; // satang
  recipientName?: string;
  recipientEmail?: string;
  message?: string;
  expiresAt?: Date;
  issuedBy: string;       // userId
  idempotencyKey: string; // "GIFTCARD-ISSUE-{reference}"
}

export interface RedeemGiftCardInput {
  companyId: string;
  cardNumber: string;     // หรือ barcode scan
  amount: bigint;         // satang — จำนวนที่ต้องการแลก
  reference: string;      // PosTransaction.id
  referenceType: "POS" | "ECOMMERCE";
  idempotencyKey: string; // "GIFTCARD-REDEEM-{cardNumber}-{reference}"
}

export interface GiftCardService {
  issue(input: IssueGiftCardInput): Promise<{ cardId: string; cardNumber: string; initialBalance: bigint }>;
  redeem(input: RedeemGiftCardInput): Promise<{ amountRedeemed: bigint; remainingBalance: bigint; status: GiftCardStatus }>;
  reload(cardId: string, amount: bigint, reference: string, actorId: string, companyId: string, idempotencyKey: string): Promise<{ newBalance: bigint }>;
  refund(cardId: string, amount: bigint, reference: string, reason: string, actorId: string, companyId: string, idempotencyKey: string): Promise<{ newBalance: bigint }>;
  void(cardId: string, reason: string, actorId: string, companyId: string, idempotencyKey: string): Promise<void>;
  checkBalance(cardNumber: string, companyId: string): Promise<{ balance: bigint; status: GiftCardStatus; expiresAt?: Date }>;
}
```

### 3.5 PriceService

```typescript
export interface GetPriceInput {
  companyId: string;
  productId?: string;
  variantId?: string;
  segment: PriceSegment;
  date: Date;
}

export interface ProposeMarkdownInput {
  companyId: string;
  productPriceId: string;
  newPrice: bigint;       // satang
  reason: MarkdownReason;
  proposedBy: string;     // userId
  idempotencyKey: string;
}

export interface PriceService {
  // getPrice: ใช้โดย POS (ผ่าน ProductCatalogService.searchByBarcode)
  getPrice(input: GetPriceInput): Promise<bigint>;
  // proposeMarkdown: สร้าง MarkdownApproval + trigger workflow (WU-205)
  proposeMarkdown(input: ProposeMarkdownInput): Promise<{ approvalId: string; workflowInstanceId: string }>;
  // applyApprovedMarkdown: เรียกโดย WorkflowEngine หลัง approval
  applyApprovedMarkdown(approvalId: string, approverId: string, companyId: string): Promise<{ effectivePrice: bigint }>;
  // rejectMarkdown: workflow rejection
  rejectMarkdown(approvalId: string, rejecterId: string, note: string, companyId: string): Promise<void>;
}
```

---

## §4 Pre-Configured Workflows (WU-205 Workflow Engine)

> Workflow template ทั้งหมดใช้ WU-205 `WorkflowEngine` — สร้าง `WorkflowTemplate` records เหล่านี้ใน seed/init script ของ vertical pack

### 4.1 PO Replenishment Workflow

```
trigger: INV stock level falls below ProductVariant.reorderPoint
         (emitted as STOCK_BELOW_REORDER_POINT outbox event)

steps:
  1. [AUTO]   System สร้าง PO Suggestion (type: REPLENISHMENT) พร้อม SKU + qty + vendor
  2. [HUMAN]  Buyer review: อนุมัติ / แก้ qty / reject
              roles: retail:buyer
  3. [AUTO]   ถ้า approved → สร้าง Purchase Order (PO) ส่งไป vendor
              → emit PO_CREATED outbox event → Procurement module
  4. [HUMAN]  Vendor ยืนยัน + delivery date (optional step)
  5. [AUTO]   เมื่อ GR posted → ปิด workflow

escalation: ถ้า step 2 ไม่ดำเนินการภายใน 48h → notify retail:category-manager
```

### 4.2 Markdown Approval Workflow

```
trigger: PriceService.proposeMarkdown() เรียก WorkflowEngine.start()

steps:
  1. [HUMAN]  Store Manager เสนอ markdown (กรอก newPrice + reason)
              roles: retail:store-manager
  2. [AUTO]   ระบบตรวจสอบ: ถ้า markdown > THB 1,000 → route ไป Category Manager
                           ถ้า markdown ≤ THB 1,000 → store manager อนุมัติตัวเองได้
  3. [HUMAN]  Category Manager อนุมัติ / reject + note
              roles: retail:category-manager
  4. [AUTO]   ถ้า approved → PriceService.applyApprovedMarkdown() → update ProductPrice
                           → sync ไป Shopify (ถ้า channel = SHOPIFY)
              ถ้า rejected → notify proposer

SLA: step 3 ต้องดำเนินการภายใน 24h มิฉะนั้น escalate ไป retail:category-manager + 1 level
```

### 4.3 Return / Refund Workflow

```
trigger: ลูกค้าขอ return สินค้า (หน้า POS หรือ online)

steps:
  1. [HUMAN]  Store staff รับสินค้าคืน + ตรวจสภาพ
              roles: retail:store-staff
  2. [AUTO]   ถ้า refund amount ≤ THB 500 → auto approve (no approval needed)
              ถ้า refund amount > THB 500 → route ไป Store Manager
  3. [HUMAN]  Store Manager อนุมัติ
              roles: retail:store-manager
  4. [AUTO]   ถ้า approved:
              → สร้าง AR Credit Memo (WU-206)
              → return inventory ไป WMS
              → ถ้า payment method = CASH → cash refund
              → ถ้า payment method = GIFT_CARD → issue new gift card (ดู §10 policy)
              → audit log: RETURN_APPROVED

⚠ VERIFY: Thai Consumer Protection Act (พรบ.คุ้มครองผู้บริโภค) return rights:
  - ผู้บริโภคมีสิทธิ return สินค้าที่มีปัญหาภายใน 7 วัน (สินค้าออนไลน์ ETDA guidelines)
  - ⚠ ตรวจสอบ Section 30+31 พรบ.คุ้มครองผู้บริโภค ก่อน implement policy
```

### 4.4 Stocktake / Cycle Count Workflow

```
trigger: manual (Inventory Manager schedules) หรือ scheduled (monthly/quarterly)

steps:
  1. [HUMAN]  Inventory Manager สร้าง Stocktake order (full / cycle count by category)
              roles: retail:store-manager
  2. [HUMAN]  Staff นับสินค้าจริง + กรอกผล
              roles: retail:store-staff
  3. [AUTO]   ระบบคำนวณ variance = (actual count − system count)
  4. [HUMAN]  ถ้า |variance value| > THB 1,000 → ต้องการ manager approval
              roles: retail:store-manager
  5. [AUTO]   ถ้า approved → สร้าง Journal Entry adjust inventory (GL) + update stock

cycle count strategy: random 10% of SKUs per week (ABC analysis weighted)
```

---

## §5 Retail Reports (BI Integration via WU-301)

> รายงานทั้งหมดเป็น pre-built templates ใน WU-301 BI Dashboard. Data source: MongoDB aggregation pipeline + optional OLAP via WU-312 CDC.

| # | ชื่อรายงาน | Metric หลัก | Filter ที่รองรับ |
|---|---|---|---|
| R-01 | Sales by SKU | Revenue / Units sold / Avg unit price | Store, Date range, Category |
| R-02 | Sales by Category | Revenue / Margin% per category | Store, Date range, Hierarchy level |
| R-03 | Sales by Store | Revenue / Transactions / Avg basket | Company, Date range |
| R-04 | Sales by Day-of-Week & Hour | Heatmap revenue | Store, Date range |
| R-05 | Inventory Turnover | Days of Supply per SKU | Store, Category, Date range |
| R-06 | Markdown Performance | Revenue lift vs discount cost (ROI%) | Promotion, Date range |
| R-07 | Customer Cohort Retention | Monthly cohort analysis (M0-M12) | Loyalty tier, Acquisition channel |
| R-08 | Promotion ROI | Revenue lift, discount cost, net contribution | Promotion code, Date range |
| R-09 | Store P&L (simplified) | Revenue / COGS / Gross margin / Opex | Store, Period |
| R-10 | Top Returners | Customers with return rate > threshold | Store, Date range, Tier |

### 5.1 Key Metrics Definitions

```typescript
// R-05: Inventory Turnover
// daysOfSupply = (currentStock / avgDailySales)
// avgDailySales = totalSalesQty / numberOfDays (in date range)

// R-07: Cohort Retention
// cohort = month of first purchase
// retentionMonth[n] = customers who purchased in month cohort+n / cohort size

// R-08: Promotion ROI
// baselineSales = sales in same period prior year (or control group)
// lift = (actualSales − baselineSales) / baselineSales
// roi = (lift × revenue − totalDiscount) / totalDiscount

// R-10: Top Returners (fraud signal)
// returnRate = totalReturnAmount / totalPurchaseAmount (per customer)
// flag threshold: returnRate > 30% AND totalPurchaseAmount > 10,000 THB
```

---

## §6 E-commerce Connector (v1: Shopify)

> ⚠ VERIFY: Shopify API version ปัจจุบัน — Shopify deprecates API versions annually. ตรวจสอบ https://shopify.dev/docs/api/usage/versioning ก่อน implement. ณ วันที่เขียน spec นี้ (2026-05-16) ให้ใช้ version ล่าสุดที่ยังไม่ deprecated.

> ⚠ VERIFY: Shopify authentication — ใช้ OAuth 2.0 flow สำหรับ custom apps. ตรวจสอบ access scopes ที่ต้องการ: `read_products`, `write_products`, `read_orders`, `read_inventory`, `write_inventory`. Custom app vs Public app: ใช้ custom app สำหรับ single merchant integration.

### 6.1 Shopify Config Model

```prisma
model ShopifyConfig {
  id              String   @id @default(auto()) @map("_id") @db.ObjectId
  companyId       String   @db.ObjectId @unique  // 1 config ต่อ company
  shopDomain      String   // "yourstore.myshopify.com"
  // ⚠ ห้าม log / expose accessToken — Absolute Prohibition §5
  accessTokenEncrypted String  // encrypted at rest (AES-256 — WU-102 key management)
  apiVersion      String   // เช่น "2025-01" (⚠ VERIFY: ปัจจุบัน)
  webhookSecret   String?  // สำหรับ verify Shopify webhook signature
  isActive        Boolean  @default(true)
  lastSyncAt      DateTime?
  syncStatus      ShopifySyncStatus @default(IDLE)
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  createdBy       String   @db.ObjectId
  updatedBy       String   @db.ObjectId
}

enum ShopifySyncStatus { IDLE SYNCING ERROR }
```

### 6.2 Product Import (Shopify → KX)

```typescript
// One-way sync: Shopify เป็น source of truth สำหรับ product master
// KX import → create/update ProductVariant records

export interface ShopifyMappingConfig {
  // field mapping: Shopify field → KX field
  vendorToCategory?: Record<string, string>;  // Shopify vendor → KX categoryId
  tagToAttribute?: Record<string, string>;    // Shopify tag → variantAttribute key
  // price list mapping
  priceListId: string;                        // KX PriceList ที่ใช้ map retail price
}

// Import flow:
// 1. GET /admin/api/{version}/products.json (paginated, 250/page)
//    → ⚠ VERIFY: Shopify GraphQL Admin API vs REST — GraphQL recommended ปัจจุบัน
// 2. สำหรับแต่ละ product.variants:
//    a. match ด้วย shopifyVariantId (ถ้ามีอยู่แล้ว → update)
//    b. ถ้าไม่มี → create ProductVariant ใหม่ (sku = Shopify SKU หรือ auto-generate)
//    c. sync barcode จาก variant.barcode
//    d. sync images จาก product.images
//    e. sync price → ProductPrice (priceListId ตาม config)
// 3. Import 1,000 products < 5 minutes (acceptance criterion §9)
//    → ใช้ bulk import หรือ concurrent batch (⚠ respect Shopify rate limit: 2 req/s REST, 40 cost/s GraphQL)
// 4. log ShopifyImportLog record + variance report
```

### 6.3 Order Import (Shopify → KX AR)

```typescript
// Shopify order → KX AR Invoice + Inventory decrement

// Trigger: Shopify webhook "orders/create" หรือ polling (fallback)
// ⚠ VERIFY: Webhook delivery reliability — implement idempotency key ด้วย Shopify order.id

// Flow:
// 1. Receive Shopify order (webhook payload หรือ polling)
// 2. ตรวจ idempotency: ถ้า shopifyOrderId มีใน DB แล้ว → skip (no-op)
// 3. สร้าง AR Invoice:
//    - customer: match ด้วย email / phone หรือสร้าง new customer
//    - lines: map Shopify line_items → ArInvoiceLine (variantId จาก shopifyVariantId)
//    - payment: map Shopify payment_gateway → POS payment method (หรือ ECOMMERCE)
// 4. emit POS_STOCK_DECREMENT_REQUEST outbox → WMS
// 5. emit POS_TRANSACTION_COMPLETED outbox → LoyaltyService.earnPoints() (async)
```

### 6.4 Inventory Sync (KX → Shopify)

```typescript
// KX เป็น inventory source of truth
// Hourly bulk update ไปยัง Shopify (ไม่ใช่ real-time ใน v1)

// Schedule: cron every 60 minutes (หรือ trigger on significant stock change)
// Method: Shopify Inventory API → inventory_levels/set.json (per location)
// ⚠ VERIFY: Shopify inventory_item_id vs variant.inventory_item_id mapping
// ⚠ VERIFY: multi-location inventory: ถ้า merchant มีหลาย Shopify location → map กับ KX branchId

// Rate limit guard: batch ≤ 100 variants per request
// Retry: exponential backoff 30s/60s/120s สำหรับ 429 Too Many Requests
```

### 6.5 Future (v2 — Defer)

| Feature | เหตุผล defer | WU ที่เกี่ยวข้อง |
|---|---|---|
| Lazada/Shopee TH connectors | API ต่างจาก Shopify มาก; TH seller center integration ซับซ้อน | WU-316 (proposed) |
| Real-time bi-directional inventory sync | ต้องการ WU-312 CDC + event-driven arch | WU-312 + WU-316 |
| TikTok Shop / Livestream commerce | Platform API ยังเปลี่ยนบ่อย; business model ต่างกัน | WU-317 (proposed) |
| PromptPay auto-reconcile สำหรับ e-commerce | ต้องการ WU-311 Bank Feed | WU-311 |

---

## §7 RBAC

> RBAC rules เพิ่มใน `service/rbac/rbacService.ts` (current count: 19 rules — ตรวจสอบ `status.json` ก่อน add)

| Resource | Action | Roles | Predicate |
|---|---|---|---|
| `ProductVariant` | `retail:product:read` | retail:store-staff, retail:store-manager, retail:buyer, retail:category-manager | by `companyId` |
| `ProductVariant` | `retail:product:write` | retail:buyer, retail:category-manager | by `companyId` |
| `Promotion` | `retail:promo:read` | retail:store-staff, retail:store-manager, retail:category-manager | by `companyId` |
| `Promotion` | `retail:promo:write` | retail:category-manager | by `companyId` |
| `LoyaltyAccount` | `retail:loyalty:read` | retail:store-staff, retail:store-manager, retail:loyalty-admin | by `companyId` |
| `LoyaltyAccount` | `retail:loyalty:adjust` | retail:loyalty-admin | by `companyId` |
| `LoyaltyProgram` | `retail:loyalty:config` | retail:loyalty-admin | by `companyId` |
| `GiftCard` | `retail:giftcard:issue` | retail:store-manager, retail:loyalty-admin | by `companyId` + `branchId` |
| `GiftCard` | `retail:giftcard:redeem` | retail:store-staff | by `companyId` + `branchId` |
| `GiftCard` | `retail:giftcard:void` | retail:loyalty-admin | by `companyId` |
| `ProductPrice` | `retail:pricing:read` | retail:store-staff, retail:store-manager, retail:buyer, retail:category-manager | by `companyId` |
| `MarkdownApproval` | `retail:markdown:propose` | retail:store-manager | by `companyId` + `branchId` (ลดได้ ≤ THB 1,000) |
| `MarkdownApproval` | `retail:markdown:approve` | retail:category-manager | by `companyId` (อนุมัติ > THB 1,000) |
| `ShopifyConfig` | `retail:shopify:config` | SYSTEM_ADMIN | by `companyId` |
| `RetailReport` | `retail:report:read` | retail:store-manager, retail:buyer, retail:category-manager, FINANCE_MANAGER | by `companyId` + `branchId` (scoped) |

### 7.1 Per-Store Isolation

```typescript
// ผู้ใช้ retail:store-staff และ retail:store-manager เห็นข้อมูลเฉพาะ store ที่ assign
// ใช้ UserBranchAccess table เดิม (จาก POS_SPEC §8)

// predicate ตัวอย่าง:
where: {
  companyId: ctx.companyId,
  ...(ctx.userRole === "retail:store-staff" || ctx.userRole === "retail:store-manager"
    ? { branchId: { in: ctx.allowedBranchIds } }
    : {})
}
```

### 7.2 RBAC Rules (service/rbac/rbacService.ts)

```typescript
// เพิ่มใน rbacService.ts (ตรวจ count ก่อน — อย่าลืม update status.json.rbac.rules)
{ resource: "ProductVariant",    action: "read",     roles: ["retail:store-staff","retail:store-manager","retail:buyer","retail:category-manager"] },
{ resource: "ProductVariant",    action: "write",    roles: ["retail:buyer","retail:category-manager"] },
{ resource: "Promotion",         action: "read",     roles: ["retail:store-staff","retail:store-manager","retail:category-manager"] },
{ resource: "Promotion",         action: "write",    roles: ["retail:category-manager"] },
{ resource: "LoyaltyAccount",    action: "read",     roles: ["retail:store-staff","retail:store-manager","retail:loyalty-admin"] },
{ resource: "LoyaltyAccount",    action: "adjust",   roles: ["retail:loyalty-admin"] },
{ resource: "LoyaltyProgram",    action: "config",   roles: ["retail:loyalty-admin"] },
{ resource: "GiftCard",          action: "issue",    roles: ["retail:store-manager","retail:loyalty-admin"] },
{ resource: "GiftCard",          action: "redeem",   roles: ["retail:store-staff"] },
{ resource: "GiftCard",          action: "void",     roles: ["retail:loyalty-admin"] },
{ resource: "MarkdownApproval",  action: "propose",  roles: ["retail:store-manager"] },
{ resource: "MarkdownApproval",  action: "approve",  roles: ["retail:category-manager"] },
{ resource: "ShopifyConfig",     action: "config",   roles: ["SYSTEM_ADMIN"] },
{ resource: "RetailReport",      action: "read",     roles: ["retail:store-manager","retail:buyer","retail:category-manager","FINANCE_MANAGER"] },
```

---

## §8 Tests

### 8.1 Promotion Stacking Tests

```typescript
describe("PromotionEngine — stacking", () => {
  // Scenario: SKU-A ราคา 1,000 THB; มี 3 promotions active พร้อมกัน:
  //   P1: PERCENT_OFF 10% (priority: 100, isStackable: true)
  //   P2: FIXED_OFF 50 THB (priority: 50, isStackable: true)
  //   P3: TIERED qty ≥ 3 → additional 5% (priority: 10, isStackable: true)

  it("single promo only: non-stackable promo blocks others", async () => {
    const nonStack = createPromotion({ type: "PERCENT_OFF", isStackable: false, priority: 100 });
    const stack = createPromotion({ type: "FIXED_OFF", isStackable: true, priority: 50 });
    const result = await engine.applyPromotions(cartWith2Promos);
    expect(result).toHaveLength(1);  // only highest priority non-stackable applies
    expect(result[0].promotionId).toBe(nonStack.id);
  });

  it("stackable promos: all 3 apply in priority order", async () => {
    const result = await engine.applyPromotions(cartWith3StackablePromos);
    expect(result).toHaveLength(3);
    // ลำดับ: P1 ทำก่อน (priority 100) → base 900 → P2 ทำต่อ → 850 → P3 qty check
    expect(result[0].promotionId).toBe(p1.id);
  });

  it("BUY_X_GET_Y: buy 2 get 1 free → cheapest item free", async () => {
    // cart: SKU-A 200 THB × 2, SKU-B 100 THB × 1
    // promo: BUY_2_GET_1 cheapest → SKU-B ฟรี
    const result = await engine.applyPromotions(cartBuy2Get1);
    expect(result[0].discountAmount).toBe(10000n);  // 100 THB = 10000n satang
  });

  it("TIERED: qty 1-2 → 0%, qty 3-5 → 10%, qty 6+ → 15%", async () => {
    const cart5 = cartWithQty(5);
    const cart6 = cartWithQty(6);
    const r5 = await engine.applyPromotions(cart5);
    const r6 = await engine.applyPromotions(cart6);
    expect(r5[0].description).toContain("10%");
    expect(r6[0].description).toContain("15%");
  });

  it("promotion latency < 50ms (p95)", async () => {
    const times = await Promise.all(Array.from({ length: 20 }, () => {
      const start = Date.now();
      return engine.applyPromotions(sampleCart).then(() => Date.now() - start);
    }));
    const p95 = times.sort()[Math.floor(times.length * 0.95)];
    expect(p95).toBeLessThan(50);
  });
});
```

### 8.2 Loyalty Tests

```typescript
describe("LoyaltyService", () => {
  it("earnPoints: 1,000 THB purchase → 1,000 points (1 pt/THB program)", async () => {
    const result = await loyaltyService.earnPoints({
      amountSatang: 100000n, // 1,000 THB
      programId: programWith1ptPerThb.id,
      // ...
    });
    expect(result.pointsEarned).toBe(1000);
    expect(result.newBalance).toBe(1000);
  });

  it("earnPoints: idempotent — same idempotencyKey → no duplicate", async () => {
    const key = "EARN-TXN-001-CUST-001";
    await loyaltyService.earnPoints({ idempotencyKey: key, ... });
    await loyaltyService.earnPoints({ idempotencyKey: key, ... });
    const account = await getLoyaltyAccount(customerId, programId);
    expect(account.balance).toBe(1000);  // ไม่ได้ 2000
  });

  it("redeemPoints: 500 points → 5 THB credit", async () => {
    // setup: account.balance = 1000
    const result = await loyaltyService.redeemPoints({ points: 500, ... });
    expect(result.thbCredit).toBe(500n);  // 5 THB = 500 satang
    expect(result.newBalance).toBe(500);
  });

  it("redeemPoints: insufficient balance → reject INSUFFICIENT_POINTS", async () => {
    // account.balance = 100
    await expect(
      loyaltyService.redeemPoints({ points: 500, ... })
    ).rejects.toThrow(/INSUFFICIENT_POINTS/);
  });

  it("checkTier: spend 20,000 THB lifetime → tier upgrades to GOLD", async () => {
    // setup: lifetimeSpend = 1,999,999n satang (just below gold threshold)
    // earn transaction pushes over 2,000,000n
    const result = await loyaltyService.earnPoints({ amountSatang: 200n, ... });
    expect(result.tierUpgrade).toBe("GOLD");
  });
});
```

### 8.3 Gift Card Tests

```typescript
describe("GiftCardService", () => {
  it("issue → balance = initialBalance", async () => {
    const result = await giftCardService.issue({ initialBalance: 50000n, ... });
    const check = await giftCardService.checkBalance(result.cardNumber, companyId);
    expect(check.balance).toBe(50000n);
    expect(check.status).toBe("ACTIVE");
  });

  it("partial redeem → remaining balance correct", async () => {
    // issue: 500 THB; redeem: 200 THB
    const card = await giftCardService.issue({ initialBalance: 50000n, ... });
    const redeem = await giftCardService.redeem({ cardNumber: card.cardNumber, amount: 20000n, ... });
    expect(redeem.remainingBalance).toBe(30000n);
  });

  it("redeem more than balance → reject INSUFFICIENT_BALANCE", async () => {
    await expect(
      giftCardService.redeem({ amount: 60000n, ... })  // card has only 50000n
    ).rejects.toThrow(/INSUFFICIENT_BALANCE/);
  });

  it("redeem on expired card → reject CARD_EXPIRED", async () => {
    const expiredCard = await issueCardWithPastExpiry();
    await expect(
      giftCardService.redeem({ cardNumber: expiredCard.cardNumber, ... })
    ).rejects.toThrow(/CARD_EXPIRED/);
  });

  it("reload: add 200 THB → new balance = remaining + 200 THB", async () => {
    // card: 300 THB remaining; reload: 200 THB
    const result = await giftCardService.reload(cardId, 20000n, ...);
    expect(result.newBalance).toBe(50000n);
  });
});
```

### 8.4 Markdown Approval Tests

```typescript
describe("Markdown approval workflow", () => {
  it("propose → reject → propose again → approve → price applied", async () => {
    const approval1 = await priceService.proposeMarkdown({
      productPriceId, newPrice: 80000n, reason: "SEASONAL", proposedBy: managerId, ...
    });
    // reject
    await priceService.rejectMarkdown(approval1.approvalId, categoryManagerId, "Price too low", companyId);
    const rejected = await getApproval(approval1.approvalId);
    expect(rejected.status).toBe("REJECTED");

    // propose again (new idempotencyKey)
    const approval2 = await priceService.proposeMarkdown({
      productPriceId, newPrice: 85000n, reason: "SEASONAL", proposedBy: managerId, ...
    });
    // approve
    await priceService.applyApprovedMarkdown(approval2.approvalId, categoryManagerId, companyId);
    const price = await getProductPrice(productPriceId);
    expect(price.markdown).toBe(85000n);
    expect(price.markdownReason).toBe("SEASONAL");
  });

  it("markdown ≤ 1,000 THB: store-manager can self-approve", async () => {
    // ไม่ต้องผ่าน category-manager
    const approval = await priceService.proposeMarkdown({ newPrice: 90000n, ... });
    const applied = await priceService.applyApprovedMarkdown(approval.approvalId, managerId, companyId);
    expect(applied.effectivePrice).toBe(90000n);
  });
});
```

### 8.5 Shopify Import Test

```typescript
describe("Shopify product import", () => {
  it("import 100 products → all variants created + spot-check", async () => {
    // mock Shopify API: 100 products × avg 3 variants = 300 variants
    const result = await shopifyImportService.importProducts(companyId, mappingConfig);
    expect(result.imported).toBe(300);
    expect(result.failed).toHaveLength(0);

    // spot-check: first variant barcode matches
    const variant = await catalogService.searchByBarcode("1234567890123", companyId);
    expect(variant).not.toBeNull();
    expect(variant!.shopifyVariantId).toBeDefined();
  });

  it("import 1,000 products < 5 minutes (performance gate)", async () => {
    // ⚠ integration test — ต้องรันกับ Shopify sandbox หรือ mock server
    const start = Date.now();
    await shopifyImportService.importProducts(companyId, mappingConfig);
    expect(Date.now() - start).toBeLessThan(5 * 60 * 1000);  // 5 minutes
  }, 360_000);

  it("idempotent import: re-import same products → update, no duplicate", async () => {
    await shopifyImportService.importProducts(companyId, mappingConfig);
    const countBefore = await prisma.productVariant.count({ where: { companyId } });
    await shopifyImportService.importProducts(companyId, mappingConfig);
    const countAfter = await prisma.productVariant.count({ where: { companyId } });
    expect(countAfter).toBe(countBefore);  // ไม่เพิ่ม record
  });
});
```

---

## §9 Acceptance Criteria (WU-314)

> Mirror จาก `EXECUTION_PLAN.md` WU-314 acceptance criteria + เพิ่มเติม

### 9.1 Functional (จาก WU-314)

☐ Retail data model ครบ: SKU variants (ProductVariant), promotions (Promotion + PromotionRule), loyalty points (LoyaltyAccount), gift cards (GiftCard)<br>
☐ Pre-configured workflows ครบ 4 templates: PO replenishment, markdown approval, return/refund, stocktake (ใช้ WU-205 Workflow Engine)<br>
☐ Retail reports ครบ 10 รายงาน (R-01 ถึง R-10) เชื่อม WU-301 BI Dashboard<br>
☐ POS integration: PromotionEngine.applyPromotions() ใช้ได้ใน WU-310 POS checkout path (per-session promotion pre-load)<br>
☐ E-commerce connector v1: Shopify product import, order import → AR, inventory sync (KX → Shopify hourly)<br>

### 9.2 Performance

☐ Shopify import: 1,000 products < 5 minutes (รวม variants + images + prices)<br>
☐ Promotion stack evaluation: applyPromotions() < 50ms (p95, single request, ≤ 10 active promotions)<br>
☐ Gift card balance check: checkBalance() < 100ms (p99, single lookup)<br>
☐ Retail report R-01 (Sales by SKU): < 5 seconds สำหรับ 90 days × 50 stores<br>

### 9.3 Data Quality

☐ BigInt satang ตลอด — ห้าม Float/Decimal ใน amount/price field<br>
☐ `companyId` + row-level isolation ทุก model<br>
☐ ทุก mutation path มี `idempotencyKey`<br>
☐ Shopify import idempotent: re-import ไม่สร้าง duplicate variants<br>

### 9.4 Retail Business Rules

☐ 10 sample retail reports pre-built ใน WU-301 dashboard<br>
☐ Gift card transactions visible in real-time across POS + Shopify channels<br>
☐ Loyalty tier upgrade triggered correctly เมื่อ lifetimeSpend ข้าม threshold<br>
☐ Markdown approval workflow: amount ≤ THB 1,000 → store-manager self-approve; > THB 1,000 → category-manager required<br>

### 9.5 Technical

☐ `npm run typecheck` pass (ไม่มี error ใหม่)<br>
☐ RBAC: per-store isolation สำหรับ store-staff/store-manager<br>
☐ Audit trail ครบทุก mutation (LOYALTY_EARNED, GIFTCARD_ISSUED, MARKDOWN_APPROVED, RETURN_APPROVED, ฯลฯ)<br>
☐ Shopify accessToken encrypted at rest (AES-256 — WU-102 key management)<br>
☐ PromotionEngine.applyPromotions() ไม่มี side effects — pure computation (testable)<br>

---

## §10 Open Questions / Decisions Needed

### 10.1 Loyalty Point Expiry (ต้องการ decision)

**คำถาม**: กำหนด point expiry เท่าไร?

**Options**: 1 ปี / 2 ปี / ไม่มีหมดอายุ

**Recommendation**: **1 ปี** (12 เดือน) — เหตุผล: (1) กระตุ้นการใช้คะแนนสม่ำเสมอ (2) ลด liability บัญชี (3) เป็น standard ของ Central / The Mall loyalty programs ใน TH

⚠ VERIFY: ตรวจสอบกฎหมายคุ้มครองผู้บริโภค TH และ BoT guidelines เรื่อง stored value expiry ก่อน implement — พรบ.คุ้มครองผู้บริโภค + ประกาศ BoT ที่เกี่ยวข้อง

**Owner**: product owner + legal/compliance

### 10.2 Gift Card Refund Policy (ต้องการ decision)

**คำถาม**: เมื่อลูกค้า return สินค้าที่ซื้อด้วย gift card — refund เป็นอะไร?

**Options**:
- ออก gift card ใหม่ (recommended v1)
- คืนเป็นเงินสด
- store credit (ต้องการ Credit Account model ใหม่)

**Recommendation**: **ออก gift card ใหม่** สำหรับ v1 — ง่ายกว่า, ลด cash outflow, เป็น common practice ใน TH retail

⚠ VERIFY: Thai Consumer Protection Act — ตรวจสอบว่าร้านค้าบังคับออก gift card แทนเงินสดได้ไหม (อาจขึ้นอยู่กับ terms & conditions ที่ประกาศก่อนซื้อ)

**Owner**: product owner + legal

### 10.3 Multi-Currency Pricing (Tourist Market)

**คำถาม**: ร้านค้าในย่าน Tourist (สยาม, เยาวราช, Pattaya) ต้องการแสดงราคา USD/CNY/JPY

**Recommendation**: **Defer ไป MultiCo extension** — ใช้ MULTI_COMPANY_DESIGN §3 FxRate model ที่มีอยู่; v1 = THB only. ถ้าต้องการเร่ง → แสดง FX rate ไว้บนใบเสร็จเป็น informational only (ไม่เปลี่ยน transaction currency)

**Owner**: product owner (ตัดสินใจก่อน Batch G starts)

### 10.4 Subscription Products

**คำถาม**: monthly box / subscription model (เช่น บริษัท beauty box)

**Recommendation**: **Defer ไป v2** — ต้องการ RecurringOrder model + billing engine ที่ซับซ้อน; ไม่อยู่ใน WU-314 scope

**Owner**: product owner

### 10.5 Marketplace Consignment

**คำถาม**: vendor ฝากของขายใน KX store (consignment) — inventory belongs to vendor until sold

**Recommendation**: **Defer ไป v2** — ต้องการ Consignment Inventory model + vendor settlement report ที่ซับซ้อน

**Owner**: product owner + architect

### 10.6 B2B Wholesale Pricing Tier (v1 decision)

**คำถาม**: ต้องการ B2B wholesale pricing ใน v1 ไหม?

**Recommendation**: **ใช้ PriceList.customerSegment = WHOLESALE** ที่ออกแบบไว้แล้ว — create separate PriceList per segment; ไม่ต้องสร้าง model ใหม่ ถือว่าครอบคลุม v1

**Owner**: product owner (confirm before impl)

### 10.7 Shopify API Version

⚠ VERIFY: Shopify กำหนด **quarterly API release** และ deprecated versions ทุก 12 เดือน. ก่อน implement ต้องตรวจสอบ:
1. API version ปัจจุบันที่ยัง supported: https://shopify.dev/docs/api/usage/versioning
2. GraphQL Admin API vs REST Admin API — Shopify recommend GraphQL สำหรับ products/inventory ปัจจุบัน
3. Access scopes ที่ต้องการสำหรับ custom app

**Owner**: technical lead ก่อน claim WU-314

---

## §11 Integration Points

### 11.1 WU-310 POS — Primary Checkout Path

```typescript
// POS checkout ใช้ PromotionEngine + GiftCardService + LoyaltyService

// ใน PosTransactionService.complete():
// 1. PromotionEngine.applyPromotions(cart, customer) → discounts[]
// 2. GiftCardService.redeem() ถ้ามี gift card payment
// 3. complete transaction → outbox: POS_TRANSACTION_COMPLETED
// 4. async outbox → LoyaltyService.earnPoints() (ไม่ block checkout)

// Pre-load สำหรับ POS session open:
// PromotionEngine.getActivePromotions(companyId, "POS") → cache บน terminal
// ลดการ round-trip ระหว่าง checkout
```

### 11.2 WU-206 AR — Invoices / Credit Memos

```typescript
// Shopify order → AR Invoice (สร้าง ArInvoice ตาม AR_SPEC pattern)
// Return/Refund workflow → AR Credit Memo
// Gift card issue (ถ้าออกเป็น invoice) → AR Invoice type GIFT_CARD_ISSUE
```

### 11.3 INV/WMS — Inventory

```typescript
// ProductCatalogService.searchByBarcode() → อ่าน product master + stock level จาก INV
// PO Replenishment workflow: trigger เมื่อ stock < reorderPoint (event-driven)
// Shopify order import → POS_STOCK_DECREMENT_REQUEST outbox → WMS
// Return/Refund workflow (approved) → INVENTORY_RETURN_REQUEST outbox → WMS
// Stocktake workflow (approved) → INVENTORY_ADJUST_REQUEST outbox → WMS + GL
```

### 11.4 WU-205 Workflow Engine

```typescript
// Retail vertical ใช้ WorkflowTemplate records:
// TEMPLATE_ID: "RETAIL_PO_REPLENISHMENT"
// TEMPLATE_ID: "RETAIL_MARKDOWN_APPROVAL"
// TEMPLATE_ID: "RETAIL_RETURN_REFUND"
// TEMPLATE_ID: "RETAIL_STOCKTAKE"

// สร้าง WorkflowInstance ด้วย:
// workflowEngine.start({ templateId, entityId, entityType, initiatorId, companyId, payload })
```

### 11.5 WU-301 BI — Pre-built Dashboards

```typescript
// Retail dashboard (10 reports R-01 ถึง R-10) สร้างเป็น BI template
// Data: MongoDB aggregation pipeline จาก PosTransaction + ProductVariant + LoyaltyAccount
// Refresh: near-realtime ผ่าน WU-312 CDC events (hourly batch fallback)
```

### 11.6 WU-312 CDC — Event Streaming

```typescript
// Events ที่ retail vertical emit หลัง transaction:
// RETAIL_SALE_COMPLETED → payload: { transactionId, total, items[], branchId, customerId, promotionsApplied }
// RETAIL_LOYALTY_EARNED → payload: { customerId, points, newTier?, reference }
// RETAIL_GIFTCARD_ISSUED/REDEEMED → payload: { cardId, amount, reference }
// RETAIL_MARKDOWN_APPLIED → payload: { productPriceId, oldPrice, newPrice, reason }
// SHOPIFY_IMPORT_COMPLETED → payload: { companyId, imported, failed, startTime, endTime }
// → WU-312 CDC consumer: HubSpot/Mailchimp (marketing automation), BI ingestion
```

### 11.7 WU-306 Form Studio — Custom Product Fields

```typescript
// Form Studio ช่วยให้ implementer เพิ่ม custom fields บน ProductVariant โดยไม่แก้ schema:
// ตัวอย่าง fields ตาม vertical:
// Apparel: "Care Instructions", "Fabric Content", "Country of Origin"
// Electronics: "Warranty Period", "Voltage", "Certifications"
// Food/FMCG: "Allergen Info", "Expiry Date", "Storage Instructions"
// → ใช้ CustomFieldService.define(entityType: "ProductVariant", fieldDef) จาก FORM_STUDIO_SPEC §3
```

---

## §12 Sample Retail Data (Seed สำหรับ Demo)

> Seed data สำหรับ demo environment — ใส่ใน `prisma/seed/vertical-pack/retail-seed.ts`

### 12.1 Product Categories (5 categories, hierarchical)

```typescript
// Level 1: Apparel → Level 2: Women's Clothing, Men's Clothing, Accessories
// Level 1: Electronics → Level 2: Smartphones, Audio
const SEED_CATEGORIES = [
  { code: "APPAREL",    nameTh: "เสื้อผ้า",          parentId: null },
  { code: "APP_WOMEN",  nameTh: "เสื้อผ้าผู้หญิง",   parentCode: "APPAREL" },
  { code: "APP_MEN",    nameTh: "เสื้อผ้าผู้ชาย",    parentCode: "APPAREL" },
  { code: "ELEC",       nameTh: "อิเล็กทรอนิกส์",    parentId: null },
  { code: "HOUSEHOLD",  nameTh: "ของใช้ในบ้าน",       parentId: null },
];
```

### 12.2 Products + Variants (50 products)

```typescript
// 20 Apparel products × avg 4 variants = 80 variants (color × size)
// 15 Electronics products × avg 2 variants = 30 variants (color/storage)
// 15 Household products × 1-2 variants = 20 variants
// Total: ~130 ProductVariant records
// Each variant: barcode (EAN-13 format), retail price, cost, size chart link (apparel)
const SEED_PRODUCTS_APPAREL = [
  { name: "เสื้อยืด Basic", category: "APP_WOMEN", variants: [
    { sku: "TSH-W-S-WH", attrs: { color: "White", size: "S" }, price: 39900n, cost: 15000n },
    { sku: "TSH-W-M-WH", attrs: { color: "White", size: "M" }, price: 39900n, cost: 15000n },
    // ...
  ]},
  // ... 19 more
];
```

### 12.3 Promotions (3 active)

```typescript
const SEED_PROMOTIONS = [
  {
    code: "SUMMER20", name: "Summer Sale 20%",
    type: "PERCENT_OFF", startDate: "2026-06-01", endDate: "2026-08-31",
    scopeJson: { categories: ["APPAREL"] },
    rules: [{ condition: { ">=": [{ "var": "cart.total" }, 50000] }, action: { discount_percent: 20 } }],
    // min spend 500 THB
  },
  {
    code: "BUY2GET1", name: "ซื้อ 2 แถม 1",
    type: "BUY_X_GET_Y", startDate: "2026-05-16", endDate: "2026-06-15",
    scopeJson: { categories: ["APP_WOMEN"] },
    rules: [{ condition: { ">=": [{ "var": "cart.qty" }, 3] }, action: { free_qty: 1, cheapest: true } }],
  },
  {
    code: "GOLD15", name: "GOLD Member 15% Off",
    type: "PERCENT_OFF", startDate: "2026-01-01", endDate: "2026-12-31",
    scopeJson: { customerSegments: ["GOLD", "PLATINUM"] },
    rules: [{ condition: { "in": [{ "var": "customer.tier" }, ["GOLD","PLATINUM"]] }, action: { discount_percent: 15 } }],
  },
];
```

### 12.4 Customers + Loyalty Accounts (100 customers)

```typescript
// 100 customers กระจายตาม tier:
// BRONZE: 50 customers (lifetime spend < 5,000 THB)
// SILVER: 30 customers (5,000–20,000 THB)
// GOLD: 15 customers (20,000–100,000 THB)
// PLATINUM: 5 customers (> 100,000 THB)

// แต่ละ customer มี LoyaltyAccount + balance ที่สมเหตุสมผล
```

### 12.5 Sample Transactions (50 transactions)

```typescript
// 50 PosTransaction records กระจายใน 3 วันที่ผ่านมา
// Mix: 40 SALE + 7 REFUND + 3 VOID
// Payment methods: 60% CASH, 30% QR_PROMPTPAY, 10% MANUAL_CARD
// Products: random selection จาก seed products
// Promotions: ~30% ของ transactions มี promotion applied
```

---

## §13 Audit Trail

> ทุก state change ของ Retail Vertical → `auditWrite()` ตาม MASTER §2.4 pattern

| Event | Trigger | Fields ที่บันทึก |
|---|---|---|
| `RETAIL_VARIANT_CREATED` | ProductCatalogService.createVariant() | sku, barcode, productId, companyId |
| `RETAIL_PROMO_APPLIED` | PromotionEngine.applyPromotions() | promotionId, discountAmount, transactionId |
| `LOYALTY_POINTS_EARNED` | LoyaltyService.earnPoints() | customerId, points, newBalance, tierUpgrade? |
| `LOYALTY_POINTS_REDEEMED` | LoyaltyService.redeemPoints() | customerId, points, thbCredit, newBalance |
| `LOYALTY_TIER_UPGRADED` | LoyaltyService.checkTier() | customerId, oldTier, newTier, lifetimeSpend |
| `LOYALTY_POINTS_ADJUSTED` | LoyaltyService.adjustPoints() | accountId, points, reason, adminId |
| `LOYALTY_POINTS_EXPIRED` | LoyaltyService.expirePoints() | accountId, pointsExpired, batchRunId |
| `GIFTCARD_ISSUED` | GiftCardService.issue() | cardId, initialBalance, recipientName, issuedBy |
| `GIFTCARD_REDEEMED` | GiftCardService.redeem() | cardId, amount, remainingBalance, reference |
| `GIFTCARD_RELOADED` | GiftCardService.reload() | cardId, amount, newBalance, actorId |
| `GIFTCARD_VOIDED` | GiftCardService.void() | cardId, reason, actorId |
| `MARKDOWN_PROPOSED` | PriceService.proposeMarkdown() | productPriceId, oldPrice, newPrice, proposedBy |
| `MARKDOWN_APPROVED` | PriceService.applyApprovedMarkdown() | approvalId, approvedBy, effectivePrice |
| `MARKDOWN_REJECTED` | PriceService.rejectMarkdown() | approvalId, rejecterId, note |
| `RETURN_APPROVED` | Return workflow step 3 approved | transactionId, refundAmount, approvedBy |
| `SHOPIFY_IMPORT_COMPLETED` | importFromShopify() batch | companyId, imported, failed, durationMs |

---

## §14 GL Integration

> Retail vertical ไม่ post GL ตรง — ใช้ outbox pattern เหมือน POS + Fixed Asset

### 14.1 Loyalty Points Redemption (Accounting)

```
// Points redeemed = discount ให้ลูกค้า → ต้องบันทึก
DR Loyalty Redemption Expense (6XXX)   thbCredit (satang)
  CR Cash / AR                           thbCredit

// ⚠ VERIFY: IFRIC 13 / TFRS 15 — Loyalty points เป็น performance obligation
// ต้องการ deferred revenue model ไหม?
// Recommendation: ถ้า program ขนาดเล็ก → recognize expense at redemption (simpler)
//                 ถ้า program ใหญ่ → IFRIC 13 deferred revenue (Phase 3 scope)
// Owner: CFO + auditor ของ client
```

### 14.2 Gift Card Accounting

```
// Issue:
DR Cash (or AR)                       initialBalance
  CR Gift Card Liability (2XXX)         initialBalance

// Redeem:
DR Gift Card Liability (2XXX)         amountRedeemed
  CR Sales Revenue (4100)               amountRedeemed

// Void/Expire (breakage):
DR Gift Card Liability (2XXX)         remainingBalance
  CR Breakage Income (4900)             remainingBalance

// ⚠ VERIFY: Thai RD treatment ของ gift card breakage income
// ⚠ VERIFY: TFRS 15 variable consideration สำหรับ gift card เปลี่ยน threshold หรือไม่
// idempotencyKey: "GIFTCARD-GL-{transactionId}"
```

---

## References

- **Cross-references**: [POS_SPEC](./POS_SPEC.th.md) · [GL_ACCOUNTING_SPEC](./GL_ACCOUNTING_SPEC.th.md) · [MULTI_COMPANY_DESIGN](./MULTI_COMPANY_DESIGN.th.md) · [FORM_STUDIO_SPEC](./FORM_STUDIO_SPEC.th.md) · [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md) · [ETAX_SPEC](./ETAX_SPEC.th.md)
- **Thai regulations**:
  - พรบ.คุ้มครองผู้บริโภค พ.ศ.2522 (Section 30-31 return rights) — ⚠ VERIFY version ล่าสุด
  - ETDA guidelines สำหรับ e-commerce returns
  - BoT stored value / loyalty point guidelines
  - ประมวลรัษฎากร (VAT on gift card issuance vs redemption)
- **Standards**:
  - EAN-13 / GTIN-14 barcode standard (GS1 Thailand)
  - IFRIC 13 / TFRS 15 (Loyalty programs — performance obligation)
  - TFRS 15 variable consideration (gift card breakage)
  - ⚠ VERIFY: Shopify GraphQL Admin API version (shopify.dev/docs/api/usage/versioning)
- **Research**: `docs/reports/research/2026-05-15-erp-market-deep-dive.th.md` §3.5 + §6.4
- **WU**: WU-314 (implementation) · WU-310 (POS — depends_on) · WU-206 (AR) · WU-205 (Workflow) · WU-301 (BI) · WU-312 (CDC) · WU-306 (Form Studio)
- **ADR**: `docs/reports/decisions/ARCHITECTURE_DECISION_2026-05.md` (dual-track: วางที่ `service/vertical-pack/retail/`)
- **Outbox schema**: `docs/schemas/outbox_event.schema.json`
- **Claims**: `docs/reports/CLAIMS.json` — ต้อง claim WU-314 ผ่าน `scripts/claim.ts acquire` ก่อน implement; depends_on WU-310 ต้อง done ก่อน

---

> **Version**: v1.0.0 · **Date**: 2026-05-16 · **Status**: draft
> **Author**: erp-module-architect · **Do NOT implement until WU-314 claimed via `scripts/claim.ts acquire` AND WU-310 status=done**
> **Strategic decision**: Retail TH (user-approved 2026-05-16) — ดู WU-314 strategic_decision field ใน EXECUTION_PLAN.md
> ⚠ VERIFY before implement: (1) Shopify API version + GraphQL vs REST decision, (2) Thai Consumer Protection Act return rights, (3) IFRIC 13 / TFRS 15 loyalty deferred revenue threshold, (4) BoT stored value expiry guidelines, (5) Thai RD gift card breakage income treatment
