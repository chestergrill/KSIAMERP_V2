// scripts/generate-subprompts.ts
// Generate module subprompts from SSOT (docs/data/mudules.yaml | modules.yaml)
// Usage:  npx tsx scripts/generate-subprompts.ts [--out subprompts] [--lang th|en]

import fs from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";

// ---------------------------
// Types
// ---------------------------
type Readiness = "planned" | "in_progress" | "done";

interface UIInfo {
  area?: string;
  path?: string;
  notes?: string;
}

interface ModuleDoc {
  id: string;
  slug: string;
  priority: number; // P1, P2 ... lower = earlier
  stage?: number | null; // 0..9, optional
  domain: string;
  name: string;
  ui?: UIInfo;
  owners?: string[];
  deps?: string[];
  readiness: Record<
    "schema" | "service" | "transport" | "ui" | "seed" | "tests",
    Readiness
  >;
  acceptance?: string[];
  notes?: string;
  contract?: unknown; // arbitrary structure
}

interface SSOTFile {
  version: number;
  modules: ModuleDoc[];
}

// ---------------------------
// Helpers
// ---------------------------
const repoRoot = process.cwd();
const SSOT_CANDIDATES = [
  path.join(repoRoot, "docs", "data", "modules.yaml") // current project uses this spelling
 // fallback to correct spelling
];

function getArg(flag: string, def: string) {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] ?? def : def;
}

const OUT_DIR = path.resolve(getArg("--out", "subprompts"));
const LANG = (getArg("--lang", "th") as "th" | "en");

function readinessBadge(r: Readiness) {
  return r === "done" ? "🟢" : r === "in_progress" ? "🟡" : "⚪";
}

function overallStatus(m: ModuleDoc) {
  const vals = Object.values(m.readiness);
  const done = vals.every((v) => v === "done");
  const inprog = vals.some((v) => v !== "planned");
  return done ? "🟢 Done" : inprog ? "🟡 In‑Progress" : "⚪ Planned";
}

function fmtJSON(x: unknown) {
  try {
    return JSON.stringify(x, null, 2);
  } catch {
    return String(x ?? "");
  }
}

function thTemplate(m: ModuleDoc) {
  return `# ${m.name} — Subprompt (th)

> Domain: ${m.domain} • Module ID: ${m.id} • UI: ${m.ui?.path ?? "-"}
> Status: ${overallStatus(m)}  
> Readiness: schema=${readinessBadge(m.readiness.schema)}, service=${readinessBadge(m.readiness.service)}, transport=${readinessBadge(m.readiness.transport)}, ui=${readinessBadge(m.readiness.ui)}, seed=${readinessBadge(m.readiness.seed)}, tests=${readinessBadge(m.readiness.tests)}

## บทบาทและข้อจำกัด (RBAC)
- ใช้ **deny-by-default**; ระบุสิทธิ์เฉพาะที่จำเป็นต่อ flow หลักเท่านั้น
- บันทึก **audit** ทุกการเปลี่ยนแปลง พร้อม requestId/traceId

## สัญญา/โครงข้อมูล (Contract)
${m.contract ? "```json\n" + fmtJSON(m.contract) + "\n```" : "- (เติมจาก SSOT: contract)"}

## อินพุต/เอาต์พุต และกฎ Validation
- ระบุฟิลด์บังคับ (required), ขอบเขตค่า (range), และความไม่ซ้ำ (unique)
- ระบุ cross-field validation หากมี

## งาน/คำสั่ง (Intents ที่ AI ต้องช่วย)
- อธิบาย flow: สร้าง/แก้ไข/คำนวณ/ตรวจสอบ ตามโดเมนนี้
- กำหนดรูปแบบคำตอบสั้น ชัดเจน ตรวจสอบย้อนกลับได้

## Test Cases (ย่อ)
${(m.acceptance ?? []).map((a, i) => `- [ ] A${i + 1}: ${a}`).join("\n") || "- [ ] เติม acceptance จาก SSOT"}

## การเชื่อมต่อระบบ
- เรียกผ่าน **service layer** เท่านั้น (ห้ามเรียก prisma ตรง)
- เคารพ **Outbox/transaction policy** และ **idempotency key** (ถ้ามี)

## โน้ต/หมายเหตุ
${m.notes ?? "-"}
`;
}

function enTemplate(m: ModuleDoc) {
  return `# ${m.name} — Subprompt (en)

> Domain: ${m.domain} • Module ID: ${m.id} • UI: ${m.ui?.path ?? "-"}
> Status: ${overallStatus(m)}  
> Readiness: schema=${readinessBadge(m.readiness.schema)}, service=${readinessBadge(m.readiness.service)}, transport=${readinessBadge(m.readiness.transport)}, ui=${readinessBadge(m.readiness.ui)}, seed=${readinessBadge(m.readiness.seed)}, tests=${readinessBadge(m.readiness.tests)}

## RBAC & Constraints
- **Deny-by-default**; grant minimal permissions required for primary flows
- **Audit** every change with requestId/traceId

## Contract / Data Model
${m.contract ? "```json\n" + fmtJSON(m.contract) + "\n```" : "- (Fill from SSOT: contract)"}

## Inputs/Outputs & Validation Rules
- Specify required fields, ranges, and uniqueness constraints
- Add cross-field validation when applicable

## Intents the AI Should Support
- Describe create/update/calculate/verify flows for this domain
- Keep responses concise, unambiguous, and testable

## Test Cases (Short)
${(m.acceptance ?? []).map((a, i) => `- [ ] A${i + 1}: ${a}`).join("\n") || "- [ ] Add acceptance items from SSOT"}

## System Integration
- Use **service layer** only (no direct prisma calls)
- Respect **Outbox/transactions** and **idempotency** guidelines

## Notes
${m.notes ?? "-"}
`;
}

async function readSSOT(): Promise<SSOTFile> {
  let lastErr: unknown;
  for (const candidate of SSOT_CANDIDATES) {
    try {
      const raw = await fs.readFile(candidate, "utf8");
      const data = YAML.parse(raw) as SSOTFile;
      if (!data || typeof data !== "object" || !Array.isArray(data.modules)) {
        throw new Error(`Invalid SSOT structure in ${candidate}`);
      }
      return data;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(
    `Cannot read SSOT. Tried: \n- ${SSOT_CANDIDATES.join("\n- ")}\nLast error: ${String(
      lastErr
    )}`
  );
}

function safeSlug(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$|\s+/g, "");
}

async function generateOne(mod: ModuleDoc, outDir: string, lang: "th" | "en") {
  const slug = safeSlug(mod.slug || mod.id || mod.name);
  const filename = path.join(outDir, `${slug}.${lang}.md`);
  const content = lang === "th" ? thTemplate(mod) : enTemplate(mod);
  await fs.writeFile(filename, content, "utf8");
  console.log(`• ${mod.id} → ${path.relative(repoRoot, filename)}`);
}

async function main() {
  const ssot = await readSSOT();
  await fs.mkdir(OUT_DIR, { recursive: true });

  const mods = [...ssot.modules];
  // Stable ordering: priority ASC, stage ASC, name ASC
  mods.sort((a, b) =>
    a.priority - b.priority || (a.stage ?? 0) - (b.stage ?? 0) || a.name.localeCompare(b.name)
  );

  for (const m of mods) {
    try {
      await generateOne(m, OUT_DIR, LANG);
    } catch (e) {
      console.error(`Failed generating subprompt for ${m.id}:`, e);
      process.exitCode = 1;
    }
  }

  console.log(`\nGenerated ${mods.length} subprompt file(s) to ${path.relative(repoRoot, OUT_DIR)} (lang=${LANG}). ✅`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
