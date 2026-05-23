

// scripts/generate-docs.ts
// Generate REPORT.md / REPORT_th.md tables (3.1/3.2) from SSOT (docs/data/mudules.yaml | modules.yaml)
// Usage:
//   npx tsx scripts/generate-docs.ts         # writes tables into both reports
//   npx tsx scripts/generate-docs.ts --check # verify markers exist in both reports & SSOT is valid

import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import YAML from "yaml";

// ---------------------------
// Types & Schemas
// ---------------------------
const ReadinessEnum = z.enum(["planned", "in_progress", "done"]);
const UIInfo = z
  .object({ area: z.string().optional(), path: z.string().optional(), notes: z.string().optional() })
  .default({});

const ModuleSchema = z.object({
  id: z.string(),
  slug: z.string().optional().default(""),
  priority: z.number(),
  stage: z.number().nullable().optional(),
  domain: z.string(),
  name: z.string(),
  ui: UIInfo,
  owners: z.array(z.string()).optional().default([]),
  deps: z.array(z.string()).optional().default([]),
  readiness: z.object({
    schema: ReadinessEnum,
    service: ReadinessEnum,
    transport: ReadinessEnum,
    ui: ReadinessEnum,
    seed: ReadinessEnum,
    tests: ReadinessEnum,
  }),
  notes: z.string().optional(),
});

const SSOTSchema = z.object({ version: z.number(), modules: z.array(ModuleSchema) });

type Module = z.infer<typeof ModuleSchema>;

// ---------------------------
// Config
// ---------------------------
const repoRoot = process.cwd();
const SSOT_CANDIDATES = [
  path.join(repoRoot, "docs", "data", "mudules.yaml"), // project uses this spelling currently
  path.join(repoRoot, "docs", "data", "modules.yaml"), // fallback
];
const REPORTS = [
  { path: path.join(repoRoot, "docs", "reports", "REPORT.md"), lang: "en" as const },
  { path: path.join(repoRoot, "docs", "reports", "REPORT_th.md"), lang: "th" as const },
];
const M31_START = "<!-- AUTOGEN:MODULES_3_1_START -->";
const M31_END = "<!-- AUTOGEN:MODULES_3_1_END -->";
const M32_START = "<!-- AUTOGEN:MODULES_3_2_START -->";
const M32_END = "<!-- AUTOGEN:MODULES_3_2_END -->";
type ReportLang = (typeof REPORTS)[number]["lang"];

// ---------------------------
// Helpers
// ---------------------------
function readinessEmoji(m: Module) {
  const vals = Object.values(m.readiness);
  const allDone = vals.every((v) => v === "done");
  const anyProgress = vals.some((v) => v !== "planned");
  return allDone ? "🟢" : anyProgress ? "🟡" : "⚪";
}

function escPipes(s: string | undefined) {
  return (s ?? "").replace(/\|/g, "\\|");
}

function sortModules(mods: Module[]) {
  return [...mods].sort(
    (a, b) => a.priority - b.priority || (a.stage ?? 0) - (b.stage ?? 0) || a.name.localeCompare(b.name)
  );
}

function hasRealUiPath(m: Module) {
  const uiPath = m.ui?.path?.trim();
  return Boolean(uiPath && uiPath !== "—");
}

function buildTable31(mods: Module[], lang: ReportLang) {
  const header =
    lang === "th"
      ? [
          "| ลำดับความสำคัญ | สถานะ | ขั้นตอน | โดเมน / ขอบเขต | โมดูล | หมายเหตุ |",
          "| -------- | :----: | :---: | -------------- | ------ | ----- |",
        ]
      : [
          "| Priority | Status | Stage | Domain / Scope | Module | Notes |",
          "| -------- | :----: | :---: | -------------- | ------ | ----- |",
        ];
  const rows = sortModules(mods).map(
    (m) =>
      `| ${m.priority} |   ${readinessEmoji(m)}   |   ${m.stage ?? "—"}   | ${escPipes(m.domain)} | ${escPipes(
        m.name
      )} | ${escPipes(m.notes)} |`
  );
  return header.concat(rows).join("\n");
}

function buildTable32(mods: Module[], lang: ReportLang) {
  const uiMods = sortModules(mods).filter(hasRealUiPath);
  const header =
    lang === "th"
      ? [
          "| ลำดับความสำคัญ | สถานะ | ขั้นตอน | พื้นที่ / หน้าจอ | เส้นทาง | หมายเหตุ |",
          "| :------: | :----: | :---: | ------------- | ---- | ----- |",
        ]
      : [
          "| Priority | Status | Stage | Area / Screen | Path | Notes |",
          "| :------: | :----: | :---: | ------------- | ---- | ----- |",
        ];
  const rows = uiMods.map(
    (m) =>
      `| ${m.priority} |   ${readinessEmoji(m)}   |   ${m.stage ?? "—"}   | ${escPipes(m.ui!.area ?? m.name)} | ${escPipes(
        m.ui!.path!
      )} | ${escPipes(m.ui!.notes)} |`
  );
  return header.concat(rows).join("\n");
}

async function loadSSOT() {
  let lastErr: unknown;
  for (const file of SSOT_CANDIDATES) {
    try {
      const raw = await fs.readFile(file, "utf8");
      const data = SSOTSchema.parse(YAML.parse(normalizeSsotYaml(raw)));
      return { data, file };
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(
    `Cannot load SSOT. Tried:\n- ${SSOT_CANDIDATES.join("\n- ")}\nLast error: ${String(lastErr)}`
  );
}

function normalizeSsotYaml(raw: string) {
  return raw
    .split(/\r?\n/)
    .map((line) => (line.startsWith(">") ? `# ${line.slice(1).trimStart()}` : line))
    .join("\n");
}

async function replaceBetweenMarkers(
  filePath: string,
  startMarker: string,
  endMarker: string,
  content: string
) {
  const file = await fs.readFile(filePath, "utf8");
  const startIdx = file.indexOf(startMarker);
  const endIdx = file.indexOf(endMarker);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    throw new Error(`Markers not found or out of order in ${path.relative(repoRoot, filePath)}`);
  }
  const before = file.slice(0, startIdx + startMarker.length);
  const after = file.slice(endIdx);
  const next = `${before}\n${content}\n${after}`;
  await fs.writeFile(filePath, next, "utf8");
}

// ---------------------------
// Main
// ---------------------------
async function main() {
  const { data, file: ssotPath } = await loadSSOT();

  // Check mode only validates input + markers
  const checkOnly = process.argv.includes("--check");
  if (checkOnly) {
    for (const report of REPORTS) {
      const content = await fs.readFile(report.path, "utf8");
      const ok31 = content.includes(M31_START) && content.includes(M31_END);
      const ok32 = content.includes(M32_START) && content.includes(M32_END);
      if (!ok31 || !ok32) {
        throw new Error(
          `Missing markers in ${path.relative(repoRoot, report.path)}. Required markers:\n${M31_START}\n${M31_END}\n${M32_START}\n${M32_END}`
        );
      }
    }
    console.log(`SSOT OK (${path.relative(repoRoot, ssotPath)}), markers present in REPORT.md + REPORT_th.md ✔`);
    return;
  }

  // Write into REPORT.md + REPORT_th.md
  for (const report of REPORTS) {
    await replaceBetweenMarkers(report.path, M31_START, M31_END, buildTable31(data.modules, report.lang));
    await replaceBetweenMarkers(report.path, M32_START, M32_END, buildTable32(data.modules, report.lang));
  }

  console.log(`Updated REPORT.md + REPORT_th.md tables from ${path.relative(repoRoot, ssotPath)} ✅`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
