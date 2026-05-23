import type { Prisma } from "@prisma/client";
import { createPrismaInventoryRepository } from "@/domain/services/inventory/prismaRepository";
import { getDatabaseAdapter } from "@/lib/adapters/database";
import { prisma } from "@/lib/prisma";
import { seedPoApprovalWorkflow } from "./workflowSeed";
// import * as argon2 from "argon2";

// ==========================================================================
// WU-201 — Multi-Company + GL seed payload
// Spec: docs/prompts/subprompt/function/GL_ACCOUNTING_SPEC.th.md §2 (TFAC CoA)
//       docs/prompts/subprompt/function/MULTI_COMPANY_DESIGN.th.md §2 + §9
// Strategy: idempotent upsert by natural keys so seed can be re-run safely.
// ==========================================================================

const DEFAULT_COMPANY = {
  code: "KX_DEFAULT",
  legalNameTh: "บริษัท เคเอ็กซ์ ดีฟอลต์ จำกัด",
  legalNameEn: "KX Default Co., Ltd.",
  taxId: "0000000000000",
  taxBranchCode: "00000",
  type: "HEADQUARTERS" as const,
  functionalCurrency: "THB",
  reportingCurrency: "THB",
  fiscalYearStart: 1,
  isActive: true,
  consolidationGroup: "KX_GROUP",
  vatType: "STANDARD" as const,
};

const SYSTEM_WORKFLOW_SEED_ACTOR_ID = "000000000000000000000000";

// TFAC base chart (12 records per WU-201 acceptance). Tree is flat-by-code:
// parents resolved in seed runtime via lookup on `parentCode`.
const TFAC_BASE_ACCOUNTS: ReadonlyArray<{
  code: string;
  nameTh: string;
  nameEn: string;
  type: "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";
  subType?: string;
  parentCode?: string;
  isPostable: boolean;
}> = [
  // Assets
  { code: "1000", nameTh: "สินทรัพย์", nameEn: "Assets", type: "ASSET", isPostable: false },
  { code: "1100", nameTh: "สินทรัพย์หมุนเวียน", nameEn: "Current Assets", type: "ASSET", subType: "CURRENT_ASSET", parentCode: "1000", isPostable: false },
  { code: "1110", nameTh: "เงินสดและรายการเทียบเท่าเงินสด", nameEn: "Cash and Cash Equivalents", type: "ASSET", subType: "CURRENT_ASSET", parentCode: "1100", isPostable: true },
  { code: "1120", nameTh: "ลูกหนี้การค้า", nameEn: "Trade Receivables", type: "ASSET", subType: "CURRENT_ASSET", parentCode: "1100", isPostable: true },
  { code: "1130", nameTh: "สินค้าคงเหลือ", nameEn: "Inventory", type: "ASSET", subType: "CURRENT_ASSET", parentCode: "1100", isPostable: true },
  // Liabilities
  { code: "2000", nameTh: "หนี้สิน", nameEn: "Liabilities", type: "LIABILITY", isPostable: false },
  { code: "2100", nameTh: "หนี้สินหมุนเวียน", nameEn: "Current Liabilities", type: "LIABILITY", subType: "CURRENT_LIABILITY", parentCode: "2000", isPostable: false },
  { code: "2110", nameTh: "เจ้าหนี้การค้า", nameEn: "Trade Payables", type: "LIABILITY", subType: "CURRENT_LIABILITY", parentCode: "2100", isPostable: true },
  { code: "2120", nameTh: "ภาษีขาย (VAT Output)", nameEn: "VAT Output", type: "LIABILITY", subType: "CURRENT_LIABILITY", parentCode: "2100", isPostable: true },
  { code: "2130", nameTh: "ภาษีหัก ณ ที่จ่าย (WHT)", nameEn: "Withholding Tax Payable", type: "LIABILITY", subType: "CURRENT_LIABILITY", parentCode: "2100", isPostable: true },
  // Equity / Revenue / Expense
  { code: "3000", nameTh: "ส่วนของผู้ถือหุ้น", nameEn: "Equity", type: "EQUITY", isPostable: false },
  { code: "4000", nameTh: "รายได้", nameEn: "Revenue", type: "REVENUE", isPostable: true },
  { code: "5000", nameTh: "ค่าใช้จ่าย", nameEn: "Expenses", type: "EXPENSE", isPostable: true },
];

async function seedMultiCompanyAndGl() {
  // 1) Upsert default company (idempotent by `code`)
  const company = await prisma.company.upsert({
    where: { code: DEFAULT_COMPANY.code },
    update: {
      legalNameTh: DEFAULT_COMPANY.legalNameTh,
      legalNameEn: DEFAULT_COMPANY.legalNameEn,
      taxId: DEFAULT_COMPANY.taxId,
      taxBranchCode: DEFAULT_COMPANY.taxBranchCode,
      type: DEFAULT_COMPANY.type,
      functionalCurrency: DEFAULT_COMPANY.functionalCurrency,
      reportingCurrency: DEFAULT_COMPANY.reportingCurrency,
      fiscalYearStart: DEFAULT_COMPANY.fiscalYearStart,
      isActive: DEFAULT_COMPANY.isActive,
      consolidationGroup: DEFAULT_COMPANY.consolidationGroup,
      vatType: DEFAULT_COMPANY.vatType,
    },
    create: DEFAULT_COMPANY,
  });

  // 2) Upsert CoA in two passes so children can reference parent IDs.
  // Pass 1: ensure parents exist (parentCode = undefined OR parent already in DB)
  const codeToId = new Map<string, string>();
  for (const a of TFAC_BASE_ACCOUNTS) {
    if (a.parentCode) continue;
    const account = await prisma.glAccount.upsert({
      where: { companyId_code: { companyId: company.id, code: a.code } },
      update: {
        nameTh: a.nameTh,
        nameEn: a.nameEn,
        type: a.type,
        subType: a.subType,
        isPostable: a.isPostable,
        isActive: true,
        currency: "THB",
      },
      create: {
        companyId: company.id,
        code: a.code,
        nameTh: a.nameTh,
        nameEn: a.nameEn,
        type: a.type,
        subType: a.subType,
        isPostable: a.isPostable,
        isActive: true,
        currency: "THB",
      },
    });
    codeToId.set(a.code, account.id);
  }
  // Pass 2: children (parent guaranteed to exist now)
  for (const a of TFAC_BASE_ACCOUNTS) {
    if (!a.parentCode) continue;
    let parentId = codeToId.get(a.parentCode);
    if (!parentId) {
      // parent might be deeper in the list — fetch from DB
      const parent = await prisma.glAccount.findUnique({
        where: { companyId_code: { companyId: company.id, code: a.parentCode } },
      });
      if (parent) parentId = parent.id;
    }
    const account = await prisma.glAccount.upsert({
      where: { companyId_code: { companyId: company.id, code: a.code } },
      update: {
        nameTh: a.nameTh,
        nameEn: a.nameEn,
        type: a.type,
        subType: a.subType,
        parentId: parentId ?? null,
        isPostable: a.isPostable,
        isActive: true,
        currency: "THB",
      },
      create: {
        companyId: company.id,
        code: a.code,
        nameTh: a.nameTh,
        nameEn: a.nameEn,
        type: a.type,
        subType: a.subType,
        parentId: parentId ?? null,
        isPostable: a.isPostable,
        isActive: true,
        currency: "THB",
      },
    });
    codeToId.set(a.code, account.id);
  }

  const accountCount = await prisma.glAccount.count({ where: { companyId: company.id } });
  console.info(
    `[seed][gl] Company '${company.code}' ready (id=${company.id}). CoA accounts: ${accountCount} (TFAC base seed: ${TFAC_BASE_ACCOUNTS.length}).`
  );
  return company;
}

function getWorkflowSeedActorId() {
  const actorId = process.env.WORKFLOW_SEED_ACTOR_ID || SYSTEM_WORKFLOW_SEED_ACTOR_ID;
  if (!/^[0-9a-fA-F]{24}$/.test(actorId)) {
    throw new Error("WORKFLOW_SEED_ACTOR_ID must be a 24-character MongoDB ObjectId");
  }
  return actorId;
}

export const appModuleData: Prisma.AppModuleCreateInput[] = [
  {
    moduleName: "การตั้งค่าพื้นฐาน",
    icon: "fa fa-cogs",
    childModule: {
      create: [
        {
          moduleName: "บริษัท",
          path: "Setting",
        },
        {
          moduleName: "รายการเอกสาร",
          path: "Setting",
        },
        {
          moduleName: "เลขลำดับเอกสาร",
          path: "Setting",
        },
        {
          moduleName: "แบบฟอร์มเอกสาร",
          path: "Setting",
        },
        {
          moduleName: "ข้อมูลพนักงาน",
          path: "Setting",
        },
        {
          moduleName: "สิทธิการใช้งาน",
          path: "Setting",
        },
        {
          moduleName: "ข้อมูลบัญชี",
          path: "Setting",
        },
        {
          moduleName: "ธนาคาร",
          path: "Setting",
        },
        {
          moduleName: "หน่วยนับสินค้า",
          path: "Setting",
        },
        {
          moduleName: "ประเภทลูกค้า",
          path: "Setting",
        },
        {
          moduleName: "คำนำหน้าชื่อ",
          path: "Setting",
        },
        {
          moduleName: "กำหนดคอมมิชชั่น-ยอดขาย",
          path: "Setting",
        },
        {
          moduleName: "กำหนดคอมมิชชั่น-ผลกำไร",
          path: "Setting",
        },
        {
          moduleName: "เงื่อนไขการชำระเงิน",
          path: "Setting",
        },
        {
          moduleName: "พื้นที่การขาย",
          path: "Setting",
        },
        {
          moduleName: "เขตการขาย",
          path: "Setting",
        },
      ],
    },
  },
  {
    moduleName: "ระบบงานคู่ค้า",
    icon: "fa fa-users",
    childModule: {
      create: [
        {
          moduleName: "คู่ค้า",
          path: "Crm",
        },
        {
          moduleName: "เจ้าหนี้",
          path: "Crm",
        },
        {
          moduleName: "ลูกหนี้",
          path: "Crm",
        },
        {
          moduleName: "ผู้ติดต่อ",
          path: "Crm",
        },
        {
          moduleName: "ประเภทคู่ค้า",
          path: "Crm",
        },
        {
          moduleName: "รายงานความเคลื่อนไหว",
          path: "Crm",
        },
      ],
    },
  },
  {
    moduleName: "ระบบงานขาย",
    icon: "fa fa-briefcase",
    childModule: {
      create: [
        {
          moduleName: "รายการใบเสนอราคา",
          path: "So",
        },
        {
          moduleName: "รายการรับคำสั่งซื้อ",
          path: "So",
        },
        {
          moduleName: "รายการใบกำกับ",
          path: "So",
        },
        {
          moduleName: "บันทึกใบเสนอราคา",
          path: "So",
        },
        {
          moduleName: "บันทึกรับคำสั่งซื้อ",
          path: "So",
        },
        {
          moduleName: "บันทึกใบกำกับ",
          path: "So",
        },
        {
          moduleName: "กำหนดราคาขาย",
          path: "So",
        },
        {
          moduleName: "กำหนดส่วนลดขาย",
          path: "So",
        },
        {
          moduleName: "กำหนดโปรโมชั่น",
          path: "So",
        },
        {
          moduleName: "กำหนดของแถม",
          path: "So",
        },
      ],
    },
  },
  {
    moduleName: "ระบบงานจัดซื้อ",
    icon: "fa fa-cart-arrow-down",
    childModule: {
      create: [
        {
          moduleName: "รายการใบขอซื้อ",
          path: "Po",
        },
        {
          moduleName: "รายการใบสั่งซื้อ",
          path: "Po",
        },
        {
          moduleName: "รายการรับใบเสนอราคา",
          path: "Po",
        },
        {
          moduleName: "รายการใบยืนยันหนี้",
          path: "Po",
        },
        {
          moduleName: "บันทึกใบขอซื้อ",
          path: "Po",
        },
        {
          moduleName: "บันทึกใบสั่งซื้อ",
          path: "Po",
        },
        {
          moduleName: "บันทึกรับใบเสนอราคา",
          path: "Po",
        },
        {
          moduleName: "บันทึกใบยืนยันหนี้",
          path: "Po",
        },
      ],
    },
  },
  {
    moduleName: "ระบบบัญชีลูกหนี้",
    icon: "fa fa-calculator",
    childModule: {
      create: [
        {
          moduleName: "รายการใบแจ้งหนี้ลูกหนี้",
          path: "Ar",
        },
        {
          moduleName: "รายการใบเสร็จรับเงิน",
          path: "Ar",
        },
        {
          moduleName: "รายการใบลดหนี้ลูกหนี้",
          path: "Ar",
        },
        {
          moduleName: "รายการใบเพิ่มหนี้ลูกหนี้",
          path: "Ar",
        },
        {
          moduleName: "บันทึกใบแจ้งหนี้ลูกหนี้",
          path: "Ar",
        },
        {
          moduleName: "บันทึกใบเสร็จรับเงิน",
          path: "Ar",
        },
        {
          moduleName: "บันทึกใบลดหนี้ลูกหนี้",
          path: "Ar",
        },
        {
          moduleName: "บันทึกใบเพิ่มหนี้ลูกหนี้",
          path: "Ar",
        },
      ],
    },
  },
  {
    moduleName: "ระบบบัญชีเจ้าหนี้",
    icon: "fa fa-paypal",
    childModule: {
      create: [
        {
          moduleName: "รายการใบรับวางบิล",
          path: "Ap",
        },
        {
          moduleName: "รายการใบสำคัญจ่าย",
          path: "Ap",
        },
        {
          moduleName: "รายการใบลดหนี้เจ้าหนี้",
          path: "Ap",
        },
        {
          moduleName: "รายการใบเพิ่มหนี้เจ้าหนี้",
          path: "Ap",
        },
        {
          moduleName: "บันทึกใบรับวางบิล",
          path: "Ap",
        },
        {
          moduleName: "บันทึกใบสำคัญจ่าย",
          path: "Ap",
        },
        {
          moduleName: "บันทึกใบลดหนี้เจ้าหนี้",
          path: "Ap",
        },
        {
          moduleName: "บันทึกใบเพิ่มหนี้เจ้าหนี้",
          path: "Ap",
        },
      ],
    },
  },
  {
    moduleName: "ระบบบัญชี",
    icon: "fa fa-heartbeat",
    childModule: {
      create: [
        {
          moduleName: "รายการผังบัญชี",
          path: "Ac",
        },
        {
          moduleName: "รายการใบจ่ายคอมมิชชั่น",
          path: "Ac",
        },
        {
          moduleName: "บันทึกใบจ่ายคอมมิชชั่น",
          path: "Ac",
        },
      ],
    },
  },
  {
    moduleName: "ระบบคลังสินค้า",
    icon: "fa fa-dropbox",
    childModule: {
      create: [
        {
          moduleName: "รายการใบจ่ายสินค้า",
          path: "ic",
        },
        {
          moduleName: "รายการยกเลิกใบจ่ายสินค้า",
          path: "ic",
        },
        {
          moduleName: "รายการใบรับสินค้า",
          path: "ic",
        },
        {
          moduleName: "รายการยกเลิกใบรับสินค้า",
          path: "ic",
        },
        {
          moduleName: "รายการใบขอโอนสินค้า",
          path: "ic",
        },
        {
          moduleName: "รายการใบตรวจนับสินค้า",
          path: "ic",
        },
        {
          moduleName: "บันทึกจ่ายสินค้า",
          path: "ic",
        },
        {
          moduleName: "บันทึกยกเลิกการจ่ายสินค้า",
          path: "ic",
        },
        {
          moduleName: "บันทึกรับสินค้า",
          path: "ic",
        },
        {
          moduleName: "บันทึกยกเลิกการรับสินค้า",
          path: "ic",
        },
        {
          moduleName: "บันทึกใบขอโอนสินค้า",
          path: "ic",
        },
        {
          moduleName: "บันทึกใบตรวจนับสินค้า",
          path: "ic",
        },
        {
          moduleName: "กลุ่มสินค้า",
          path: "ic",
        },
        {
          moduleName: "บันทึกกลุ่มสินค้า",
          path: "ic",
        },
        {
          moduleName: "รายการสินค้า",
          path: "ic_product_list",
        },
        {
          moduleName: "บันทึกสินค้า",
          path: "ic_product_add",
        },
        {
          moduleName: "รายงานความเคลื่อนไหวสินค้า",
          path: "ic",
        },
      ],
    },
  },
  {
    moduleName: "ระบบการเงิน",
    icon: "fa fa-bank",
    childModule: {
      create: [
        {
          moduleName: "รายการเช็คกระทบยอด",
          path: "Bank",
        },
        {
          moduleName: "รายการเงินสดกระทบยอด",
          path: "Bank",
        },
        {
          moduleName: "รายการเงินโอนกระทบยอด",
          path: "Bank",
        },
        {
          moduleName: "บันทึกเช็คกระทบยอด",
          path: "Bank",
        },
        {
          moduleName: "บันทึกเงินสดกระทบยอด",
          path: "Bank",
        },
        {
          moduleName: "บันทึกเงินโอนกระทบยอด",
          path: "Bank",
        },
      ],
    },
  },
  {
    moduleName: "ระบบหลังการขาย",
    icon: "fa fa-wrench",
    childModule: {
      create: [
        {
          moduleName: "รายการใบรับเคลมสินค้า",
          path: "Sv",
        },
        {
          moduleName: "รายการใบรับซ่อมสินค้า",
          path: "Sv",
        },
        {
          moduleName: "รายการใบรับเปลี่ยนสินค้า",
          path: "Sv",
        },
        {
          moduleName: "รายการใบส่งเคลมสินค้า",
          path: "Sv",
        },
        {
          moduleName: "รายการใบส่งเปลี่ยนสินค้า",
          path: "Sv",
        },
        {
          moduleName: "บันทึกใบรับเคลมสินค้า",
          path: "Sv",
        },
        {
          moduleName: "บันทึกใบรับซ่อมสินค้า",
          path: "Sv",
        },
        {
          moduleName: "บันทึกใบรับเปลี่ยนสินค้า",
          path: "Sv",
        },
        {
          moduleName: "บันทึกใบส่งเคลมสินค้า",
          path: "Sv",
        },
        {
          moduleName: "บันทึกใบส่งเปลี่ยนสินค้า",
          path: "Sv",
        },
      ],
    },
  },
  {
    moduleName: "ระบบจัดส่งสินค้า",
    icon: "fa fa-ship",
    childModule: {
      create: [
        {
          moduleName: "รายการผู้รับส่งสินค้า",
          path: "Lo",
        },
        {
          moduleName: "รายการใบงานส่งสินค้า",
          path: "Lo",
        },
        {
          moduleName: "บันทึกผู้รับส่งสินค้า",
          path: "Lo",
        },
        {
          moduleName: "บันทึกใบงานส่งสินค้า",
          path: "Lo",
        },
      ],
    },
  },
  {
    moduleName: "ระบบงานผลิต",
    icon: "fa fa-lightbulb-o",
    childModule: {
      create: [
        {
          moduleName: "รายการใบผลิตสินค้า",
          path: "Mrp",
        },
        {
          moduleName: "รายการใบแยกชิ้นส่วน",
          path: "Mrp",
        },
        {
          moduleName: "รายการใบเปลี่ยนชิ้นส่วน",
          path: "Mrp",
        },
        {
          moduleName: "รายการวางแผนการผลิต",
          path: "Mrp",
        },
        {
          moduleName: "บันทึกผลิตแยกชิ้นส่วน",
          path: "Mrp",
        },
        {
          moduleName: "บันทึกเปลี่ยนชิ้นส่วน",
          path: "Mrp",
        },
        {
          moduleName: "บันทึกวางแผนการผลิต",
          path: "Mrp",
        },
      ],
    },
  },
];
const icCatagoriesData: Prisma.IcCatagoryCreateInput[] = [
  {
    catagoryCode: "1112",
    catagoryName: "ไดสตาร์ท",
  },
];
const unitData: Prisma.UnitCreateInput[] = [
  {
    unitName: "ลูก",
  },
];
const icProductData: Prisma.IcProductCreateInput[] = [
  {
    icProductCode: "K111-9001",
    icProductDescription: "ไดสตาร์ท K-HYBRID 12V (ND 2.0KW}, T9 G32 ISUZU TFR",
    icProductBrand: "K-HYBRID",
    salePrice: 3500,
    actualbalance: 100,
    icCatagory: {
      connect: {
        catagoryCode: "1112",
      },
    },
    baseUnit: {
      connect: {
        unitName: "ลูก",
      },
    },
    saleBaseUnit: {
      connect: {
        unitName: "ลูก",
      },
    },
    buyBaseUnit: {
      connect: {
        unitName: "ลูก",
      },
    },
  },
  {
    icProductCode: "K111-9003",
    icProductDescription:
      "ไดสตาร์ท K-HYBRID 12V (ND 2.0KW}, T11 G40 TOYOTA MTX",
    icProductBrand: "K-HYBRID",
    salePrice: 3500,
    actualbalance: 60,
    icCatagory: {
      connect: {
        catagoryCode: "1112",
      },
    },
    baseUnit: {
      connect: {
        unitName: "ลูก",
      },
    },
    saleBaseUnit: {
      connect: {
        unitName: "ลูก",
      },
    },
    buyBaseUnit: {
      connect: {
        unitName: "ลูก",
      },
    },
  },
  {
    icProductCode: "K111-9007",
    icProductDescription: "ไดสตาร์ท K-HYBRID 12V (ND 2.0KW}, T10 G40 FORD 5000",
    icProductBrand: "K-HYBRID",
    salePrice: 3500,
    actualbalance: 90,
    icCatagory: {
      connect: {
        catagoryCode: "1112",
      },
    },
    baseUnit: {
      connect: {
        unitName: "ลูก",
      },
    },
    saleBaseUnit: {
      connect: {
        unitName: "ลูก",
      },
    },
    buyBaseUnit: {
      connect: {
        unitName: "ลูก",
      },
    },
  },
  {
    icProductCode: "K112-8888L",
    icProductDescription:
      "ไดสตาร์ท K-HYBRID 24V (ND 4.5KW}, T11 G40 HINO ไม่มีหัวหมู",
    icProductBrand: "K-HYBRID",
    salePrice: 4800,
    actualbalance: 200,
    icCatagory: {
      connect: {
        catagoryCode: "1112",
      },
    },
    baseUnit: {
      connect: {
        unitName: "ลูก",
      },
    },
    saleBaseUnit: {
      connect: {
        unitName: "ลูก",
      },
    },
    buyBaseUnit: {
      connect: {
        unitName: "ลูก",
      },
    },
  },
  {
    icProductCode: "K112-8888R",
    icProductDescription:
      "ไดสตาร์ท K-HYBRID 24V (ND 4.5KW}, T11 G40 JCM ไม่มีหัวหมู",
    icProductBrand: "K-HYBRID",
    salePrice: 4800,
    actualbalance: 200,
    icCatagory: {
      connect: {
        catagoryCode: "1112",
      },
    },
    baseUnit: {
      connect: {
        unitName: "ลูก",
      },
    },
    saleBaseUnit: {
      connect: {
        unitName: "ลูก",
      },
    },
    buyBaseUnit: {
      connect: {
        unitName: "ลูก",
      },
    },
  },
];

async function seed() {
  const db = getDatabaseAdapter();
  const allowLegacyReset =
    process.env.SEED_RESET_LEGACY_DATA === "true" &&
    process.env.NODE_ENV !== "production";

  if (allowLegacyReset) {
    console.log(`\n<<<<<<<< Running explicitly enabled legacy reset seed ... >>>>>>>>\n`);

    const result = await db.seed.resetAndSeed({
      appModules: appModuleData,
      users: [],
      categories: icCatagoriesData,
      units: unitData,
      products: icProductData,
    });

    console.log(
      `\n+++++++++ Legacy reset seed complete. Seed users disabled. Current users: ${result.userCount} +++++++++++\n`
    );
  } else {
    console.log(
      "\n[seed] Skipping legacy reset seed. Set SEED_RESET_LEGACY_DATA=true in non-production to rebuild legacy demo data.\n",
    );
  }

  // WU-201 — Multi-Company foundation + GL TFAC base CoA (idempotent upsert).
  console.log(`\n<<<<<<<< Seeding Multi-Company + GL CoA ... >>>>>>>>\n`);
  const company = await seedMultiCompanyAndGl();
  const workflowSeed = await seedPoApprovalWorkflow(prisma, {
    companyId: company.id,
    createdBy: getWorkflowSeedActorId(),
  });
  console.info(
    `[seed][workflow] PO_APPROVAL ready (workflowId=${workflowSeed.workflowId}, steps=${workflowSeed.stepCount}).`,
  );

  const inventoryRepository = createPrismaInventoryRepository({
    prisma: prisma as any,
    autoSeedDemo: true,
  });
  await inventoryRepository.listPhysicalSkus({ companyId: company.id, limit: 250 });
  const inventoryCount = await (prisma as any).inventoryPhysicalSku.count({
    where: { companyId: company.id },
  });
  console.info(`[seed][inventory] Auto-parts SKU demo ready (items=${inventoryCount}).`);

  console.log(
    "\n[seed] User seed is disabled. Create the first admin through the First-Run Wizard or the 'bootstrap/create-sys-admin.ts' script.\n"
  );
}

seed().catch((e) => {
  console.log("========================================");
  console.log("            Error as below");
  console.log("========================================");
  console.error(e);
  process.exit(1);
});

// export default seed
