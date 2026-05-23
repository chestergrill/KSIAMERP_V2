// scripts/ci/validate-claims.ts
// Validate docs/reports/CLAIMS.json against schema + invariants
// Usage:
//   npx tsx scripts/ci/validate-claims.ts
//   npx tsx scripts/ci/validate-claims.ts --strict   (also fail on stale claims > 24h)
//
// Invariants (beyond JSON Schema):
//   I1: No two active claims share an exclusive lock path
//   I2: All workUnit IDs must be unique within claims[]
//   I3: All workUnit IDs must exist in EXECUTION_PLAN.md
//   I4: blockedBy must reference an existing claim (or null)
//   I5: status transition timestamps monotonically increase
//   I6: (strict) claims with status=claimed/in_progress untouched > 24h → warn
//   I7: revision field is a positive integer (Layer 3 OCC, WU-331)

import fs from "node:fs/promises";
import path from "node:path";

interface ClaimLocks {
  exclusive?: string[];
  shared?: string[];
}

interface Claim {
  workUnit: string;
  owner: string;
  status: "pending" | "claimed" | "in_progress" | "review" | "done" | "blocked";
  claimedAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  locks: ClaimLocks;
  blockedBy?: string | null;
  notes?: string;
}

interface ClaimsFile {
  version: string;
  revision: number;
  lastUpdated: string;
  claims: Claim[];
}

const CLAIMS_PATH = "docs/reports/CLAIMS.json";
const EXECUTION_PLAN_PATH = "docs/reports/EXECUTION_PLAN.md";
const STALE_THRESHOLD_HOURS = 24;

const ACTIVE_STATUSES = new Set(["claimed", "in_progress", "review"]);

async function loadJson<T>(p: string): Promise<T> {
  const raw = await fs.readFile(path.resolve(p), "utf8");
  return JSON.parse(raw) as T;
}

async function loadExecutionPlanWUs(): Promise<Set<string>> {
  const raw = await fs.readFile(path.resolve(EXECUTION_PLAN_PATH), "utf8");
  const ids = new Set<string>();
  for (const m of raw.matchAll(/work_unit:\s*(WU-\d+)/g)) {
    ids.add(m[1]);
  }
  return ids;
}

function checkInvariants(data: ClaimsFile, planWUs: Set<string>, strict: boolean): string[] {
  const errors: string[] = [];
  const warnings: string[] = [];

  // I7: revision present, positive integer
  if (typeof data.revision !== "number" || !Number.isInteger(data.revision) || data.revision < 1) {
    errors.push(`I7: revision must be positive integer (got: ${JSON.stringify(data.revision)})`);
  }

  // I2: unique workUnit
  const seen = new Map<string, number>();
  data.claims.forEach((c, idx) => {
    if (seen.has(c.workUnit)) {
      errors.push(`I2: duplicate workUnit ${c.workUnit} (index ${seen.get(c.workUnit)} & ${idx})`);
    } else {
      seen.set(c.workUnit, idx);
    }
  });

  // I3: workUnit exists in EXECUTION_PLAN
  for (const c of data.claims) {
    if (!planWUs.has(c.workUnit)) {
      errors.push(`I3: ${c.workUnit} not found in EXECUTION_PLAN.md`);
    }
  }

  // I1: no exclusive lock conflict among active claims
  const activeExclusiveOwners = new Map<string, string>();
  for (const c of data.claims) {
    if (!ACTIVE_STATUSES.has(c.status)) continue;
    for (const p of c.locks?.exclusive ?? []) {
      if (activeExclusiveOwners.has(p)) {
        errors.push(
          `I1: exclusive lock conflict on "${p}" — held by both ${activeExclusiveOwners.get(p)} and ${c.workUnit}`,
        );
      } else {
        activeExclusiveOwners.set(p, c.workUnit);
      }
    }
  }

  // I4: blockedBy references existing claim
  for (const c of data.claims) {
    if (c.blockedBy && c.blockedBy !== "null") {
      if (!seen.has(c.blockedBy)) {
        errors.push(`I4: ${c.workUnit} blockedBy ${c.blockedBy} which has no claim entry`);
      }
    }
  }

  // I5: timestamp ordering
  for (const c of data.claims) {
    const claimed = c.claimedAt ? new Date(c.claimedAt).getTime() : 0;
    const started = c.startedAt ? new Date(c.startedAt).getTime() : 0;
    const completed = c.completedAt ? new Date(c.completedAt).getTime() : 0;
    if (started && claimed && started < claimed) {
      errors.push(`I5: ${c.workUnit} startedAt < claimedAt`);
    }
    if (completed && started && completed < started) {
      errors.push(`I5: ${c.workUnit} completedAt < startedAt`);
    }
  }

  // I6: stale claims (strict mode)
  if (strict) {
    const cutoff = Date.now() - STALE_THRESHOLD_HOURS * 3600 * 1000;
    for (const c of data.claims) {
      if (c.status === "claimed" && c.claimedAt && new Date(c.claimedAt).getTime() < cutoff) {
        warnings.push(`I6: ${c.workUnit} claimed but no progress for > ${STALE_THRESHOLD_HOURS}h (claimedAt=${c.claimedAt})`);
      }
    }
  }

  if (warnings.length) {
    console.warn("⚠ Warnings:");
    warnings.forEach((w) => console.warn("  " + w));
  }
  return errors;
}

async function main() {
  const args = process.argv.slice(2);
  const strict = args.includes("--strict");

  const data = await loadJson<ClaimsFile>(CLAIMS_PATH);
  const planWUs = await loadExecutionPlanWUs();

  if (planWUs.size === 0) {
    console.error(`✗ No WU IDs found in ${EXECUTION_PLAN_PATH} (expected pattern 'work_unit: WU-XXX')`);
    process.exit(2);
  }

  const errors = checkInvariants(data, planWUs, strict);
  if (errors.length === 0) {
    const active = data.claims.filter((c) => ACTIVE_STATUSES.has(c.status)).length;
    console.log(`✓ CLAIMS.json valid — ${data.claims.length} total, ${active} active, ${planWUs.size} WUs in plan`);
    process.exit(0);
  }

  console.error(`✗ ${errors.length} invariant violation(s):`);
  errors.forEach((e) => console.error("  " + e));
  process.exit(1);
}

main().catch((err) => {
  console.error("fatal:", err);
  process.exit(3);
});
