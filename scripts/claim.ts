// scripts/claim.ts
// Agent-callable helper for claiming Work Units atomically via CLAIMS.json
//
// Commands:
//   check <WU-XXX>                                   — preview availability (no write)
//   acquire <WU-XXX> --owner=<name> [--notes=<msg>]   — claim WU (write + validate)
//   update <WU-XXX> --status=<state> [--notes=<msg>]  — update status (in_progress/review/blocked)
//   release <WU-XXX> --result=done|blocked            — finalize claim
//   force-release <WU-XXX> --reason=<msg>             — manual reset (audit-logged)
//   list [--active | --all]                           — print claims
//
// Race-prevention (WU-331 v2 + WU-332 v3):
//   Layer 1   — dirty check: refuses to mutate if CLAIMS.json has uncommitted changes
//   Layer 1.5 — remote-aware: refuses to mutate if remote @{u} has CLAIMS.json updates not yet pulled (v3)
//   Layer 2   — auto-commit: every mutation commits ONLY CLAIMS.json (--only pathspec, v3) atomically
//   Layer 3   — OCC: revision counter detects stale reads (re-checked just before write)
//
// Escape hatches (use sparingly; justify in WORKLOG):
//   --no-commit       skip Layer 2 (for tests + batch operations)
//   --no-occ          skip Layer 3 (legacy callsites — DO NOT use in agents)
//   --no-remote-check skip Layer 1.5 (offline / sandbox / no remote configured)

import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const CLAIMS_PATH = "docs/reports/CLAIMS.json";
const EXECUTION_PLAN_PATH = "docs/reports/EXECUTION_PLAN.md";

type Status = "pending" | "claimed" | "in_progress" | "review" | "done" | "blocked";

interface Locks { exclusive?: string[]; shared?: string[] }
interface Claim {
  workUnit: string;
  owner: string;
  status: Status;
  claimedAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  locks: Locks;
  blockedBy?: string | null;
  notes?: string;
}
interface ClaimsFile {
  $schema?: string;
  version: string;
  revision: number;
  lastUpdated: string;
  claims: Claim[];
}

const ACTIVE_STATUSES = new Set<Status>(["claimed", "in_progress", "review"]);
const nowIso = () => new Date().toISOString();

function parseFlags(args: string[]): Record<string, string> {
  const flags: Record<string, string> = {};
  for (const a of args) {
    if (a.startsWith("--")) {
      const [k, v] = a.replace(/^--/, "").split("=");
      flags[k] = v ?? "true";
    }
  }
  return flags;
}

// ──────────────────────────────────────────────────────────────────────────
// Layer 1: Dirty check
// ──────────────────────────────────────────────────────────────────────────

function isClaimsDirty(): { dirty: boolean; status?: string } {
  try {
    const out = execSync(`git status --porcelain -- ${CLAIMS_PATH}`, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    if (!out) return { dirty: false };
    return { dirty: true, status: out };
  } catch (err) {
    // Not in a git repo (or git unavailable). Skip dirty check but warn.
    console.warn("[claim.ts] git not available — Layer 1 dirty check skipped");
    return { dirty: false };
  }
}

function enforceCleanTree(): void {
  const { dirty, status } = isClaimsDirty();
  if (dirty) {
    console.error("❌ CLAIMS.json has uncommitted changes — refusing to mutate (Layer 1).");
    console.error(`   git status: ${status}`);
    console.error("   Resolve via: `git diff docs/reports/CLAIMS.json`");
    console.error("                `git add docs/reports/CLAIMS.json && git commit -m \"...\"`");
    console.error("                OR `git checkout HEAD -- docs/reports/CLAIMS.json` to discard");
    process.exit(2);
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Layer 1.5: Remote-aware check (WU-332)
// ──────────────────────────────────────────────────────────────────────────

function enforceRemoteFresh(): void {
  try {
    // Check if upstream is configured
    const upstream = execSync("git rev-parse --abbrev-ref --symbolic-full-name @{u}", {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    if (!upstream) return; // no remote tracking — local-only repo, skip
  } catch {
    // No upstream → not in a tracked branch. Skip silently (sandbox/lab scenario).
    return;
  }

  try {
    execSync("git fetch --quiet", { stdio: ["ignore", "ignore", "pipe"] });
  } catch (err: any) {
    console.warn("[claim.ts] Layer 1.5: git fetch failed — proceeding without remote check");
    console.warn(`  ${err.message ?? err}`);
    return;
  }

  try {
    const remoteAhead = execSync(
      `git log HEAD..@{u} --oneline -- ${CLAIMS_PATH}`,
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ).trim();
    if (remoteAhead) {
      console.error("❌ Remote @{u} has CLAIMS.json updates not yet pulled (Layer 1.5).");
      console.error("   Upstream commits touching CLAIMS.json:");
      remoteAhead.split("\n").forEach((line) => console.error("     " + line));
      console.error("   Resolve via: `git pull --rebase` (then re-run the command)");
      process.exit(4);
    }
  } catch {
    // Could not compute (detached HEAD or weird state). Don't block — Layer 1 + Layer 3 still active.
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Layer 2: Auto-commit
// ──────────────────────────────────────────────────────────────────────────

function autoCommitClaims(action: string, wu: string, status: string, owner: string): void {
  try {
    // WU-332: use --only pathspec so pre-staged code does NOT leak into this commit.
    // `git commit --only <path>` commits ONLY that path's worktree state, ignoring
    // anything else in the index.
    const message = `chore(claims): ${action} ${wu} → ${status} (owner=${owner})`;
    const result = spawnSync("git", ["commit", "--only", "-m", message, "--", CLAIMS_PATH], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (result.status !== 0) {
      console.warn(`[claim.ts] Layer 2 auto-commit failed (exit ${result.status}):`);
      if (result.stderr) console.warn("  " + result.stderr.trim().split("\n").join("\n  "));
      console.warn("  Mutation persisted to disk but NOT committed — run `git status` to inspect.");
      return;
    }
    console.log(`  ↳ committed: ${message}`);
  } catch (err: any) {
    console.warn(`[claim.ts] Layer 2 auto-commit threw: ${err.message ?? err}`);
    console.warn("  Mutation persisted to disk but NOT committed.");
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Layer 3: Optimistic Concurrency Control (revision stamp)
// ──────────────────────────────────────────────────────────────────────────

async function loadClaims(): Promise<ClaimsFile> {
  const raw = await fs.readFile(path.resolve(CLAIMS_PATH), "utf8");
  const data = JSON.parse(raw) as ClaimsFile;
  if (typeof data.revision !== "number") {
    // Backward compat: file pre-dates Layer 3
    data.revision = 1;
  }
  return data;
}

async function saveClaims(data: ClaimsFile, baseRevision: number, skipOcc = false): Promise<void> {
  if (!skipOcc) {
    // Layer 3: re-read just before write to detect concurrent mutation
    const fresh = JSON.parse(
      await fs.readFile(path.resolve(CLAIMS_PATH), "utf8"),
    ) as ClaimsFile;
    const freshRev = typeof fresh.revision === "number" ? fresh.revision : 1;
    if (freshRev !== baseRevision) {
      console.error(`❌ OCC stale read (Layer 3) — was revision ${baseRevision}, now ${freshRev}`);
      console.error("   Another agent updated CLAIMS.json between our read and write.");
      console.error("   Re-run the command. If it keeps failing, run `git status` to inspect.");
      process.exit(3);
    }
  }
  data.revision = baseRevision + 1;
  data.lastUpdated = nowIso();
  await fs.writeFile(path.resolve(CLAIMS_PATH), JSON.stringify(data, null, 2) + "\n");
}

// ──────────────────────────────────────────────────────────────────────────
// Lock parsing from EXECUTION_PLAN.md (unchanged from v1)
// ──────────────────────────────────────────────────────────────────────────

async function readWULocks(wu: string): Promise<Locks> {
  const raw = await fs.readFile(path.resolve(EXECUTION_PLAN_PATH), "utf8");
  let block = "";
  for (const match of raw.matchAll(/```yaml\s*\n([\s\S]*?)\n```/g)) {
    const candidate = match[1];
    if (new RegExp(`^\\s*work_unit:\\s*${wu}\\s*$`, "m").test(candidate)) {
      block = candidate;
      break;
    }
  }
  if (!block) {
    const fallback = new RegExp(
      `work_unit:\\s*${wu}[\\s\\S]*?(?=\\n\`\`\`|\\nwork_unit:|\\n---|$)`,
      "m",
    );
    const m = raw.match(fallback);
    if (!m) return { exclusive: [], shared: [] };
    block = m[0];
  }
  const locks: Required<Locks> = { exclusive: [], shared: [] };
  let current: keyof Required<Locks> | null = null;

  const clean = (value: string) =>
    value
      .replace(/\s+#.*$/, "")
      .replace(/^["']|["']$/g, "")
      .trim();

  const pushInline = (key: keyof Required<Locks>, value: string) => {
    const trimmed = value.trim();
    if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return false;
    const body = trimmed.slice(1, -1).trim();
    if (!body) return true;
    for (const item of body.split(",")) {
      const lock = clean(item);
      if (lock) locks[key].push(lock);
    }
    return true;
  };

  for (const line of block.split(/\r?\n/)) {
    const keyMatch = line.match(/^\s*(exclusive|shared):\s*(.*)$/);
    if (keyMatch) {
      current = keyMatch[1] as keyof Required<Locks>;
      if (pushInline(current, clean(keyMatch[2]))) current = null;
      continue;
    }

    if (current) {
      const itemMatch = line.match(/^\s*-\s+(.+)$/);
      if (itemMatch) {
        const lock = clean(itemMatch[1]);
        if (lock) locks[current].push(lock);
        continue;
      }
      if (line.match(/^\s*[A-Za-z_][A-Za-z0-9_]*:/)) current = null;
    }
  }

  return locks;
}

function findClaim(data: ClaimsFile, wu: string): Claim | undefined {
  return data.claims.find((c) => c.workUnit === wu);
}

function checkConflicts(data: ClaimsFile, wu: string, locks: Locks): string[] {
  const conflicts: string[] = [];
  const wantExclusive = new Set(locks.exclusive ?? []);
  const wantShared = new Set(locks.shared ?? []);
  for (const c of data.claims) {
    if (c.workUnit === wu) continue;
    if (!ACTIVE_STATUSES.has(c.status)) continue;
    for (const p of c.locks?.exclusive ?? []) {
      if (wantExclusive.has(p)) {
        conflicts.push(`${wu} ↔ ${c.workUnit} (owner=${c.owner}) both need exclusive lock "${p}"`);
      }
      if (wantShared.has(p)) {
        conflicts.push(`${wu} shared-read waits for ${c.workUnit} exclusive lock "${p}"`);
      }
    }
    for (const p of c.locks?.shared ?? []) {
      if (wantExclusive.has(p)) {
        conflicts.push(`${wu} exclusive lock waits for ${c.workUnit} shared-read "${p}"`);
      }
    }
  }
  return conflicts;
}

// ──────────────────────────────────────────────────────────────────────────
// Commands
// ──────────────────────────────────────────────────────────────────────────

async function cmdCheck(wu: string) {
  // Read-only — no dirty check, no auto-commit, no OCC
  const data = await loadClaims();
  const existing = findClaim(data, wu);
  const locks = await readWULocks(wu);
  console.log(`▶ ${wu}`);
  console.log("  current:", existing ? `${existing.status} by ${existing.owner}` : "no claim");
  console.log("  locks  :", JSON.stringify(locks));
  console.log("  revision:", data.revision);
  if (existing && ACTIVE_STATUSES.has(existing.status)) {
    console.log("  ✗ NOT AVAILABLE (active claim exists)");
    process.exit(1);
  }
  const conflicts = checkConflicts(data, wu, locks);
  if (conflicts.length) {
    console.log("  ✗ LOCK CONFLICTS:");
    conflicts.forEach((c) => console.log("    " + c));
    process.exit(1);
  }
  console.log("  ✓ available");
}

async function mutate(
  action: string,
  wu: string,
  flags: Record<string, string>,
  apply: (data: ClaimsFile) => Promise<{ status: Status; owner: string }>,
): Promise<void> {
  if (!flags["no-dirty-check"]) enforceCleanTree();
  if (!flags["no-remote-check"]) enforceRemoteFresh();

  const data = await loadClaims();
  const baseRevision = data.revision;

  const result = await apply(data);

  await saveClaims(data, baseRevision, flags["no-occ"] === "true");

  if (flags["no-commit"] !== "true") {
    autoCommitClaims(action, wu, result.status, result.owner);
  } else {
    console.log("  ↳ Layer 2 auto-commit skipped (--no-commit)");
  }
}

async function cmdAcquire(wu: string, flags: Record<string, string>) {
  if (!flags.owner) { console.error("--owner=<name> required"); process.exit(2); }
  await mutate("acquire", wu, flags, async (data) => {
    const existing = findClaim(data, wu);
    if (existing && ACTIVE_STATUSES.has(existing.status)) {
      console.error(`✗ ${wu} already held by ${existing.owner} (${existing.status})`);
      process.exit(1);
    }
    const locks = await readWULocks(wu);
    const conflicts = checkConflicts(data, wu, locks);
    if (conflicts.length) {
      console.error("✗ lock conflict — cannot acquire:");
      conflicts.forEach((c) => console.error("  " + c));
      process.exit(1);
    }
    const newClaim: Claim = {
      workUnit: wu,
      owner: flags.owner,
      status: "claimed",
      claimedAt: nowIso(),
      startedAt: null,
      completedAt: null,
      locks,
      blockedBy: null,
      notes: flags.notes ?? "",
    };
    if (existing) Object.assign(existing, newClaim);
    else data.claims.push(newClaim);
    console.log(`✓ ${wu} claimed by ${flags.owner}`);
    return { status: "claimed", owner: flags.owner };
  });
}

async function cmdUpdate(wu: string, flags: Record<string, string>) {
  if (!flags.status) { console.error("--status=<state> required"); process.exit(2); }
  const status = flags.status as Status;
  if (!["pending","claimed","in_progress","review","done","blocked"].includes(status)) {
    console.error(`invalid status: ${status}`); process.exit(2);
  }
  await mutate("update", wu, flags, async (data) => {
    const c = findClaim(data, wu);
    if (!c) { console.error(`no claim for ${wu}`); process.exit(1); }
    c.status = status;
    const now = nowIso();
    if (status === "in_progress" && !c.startedAt) c.startedAt = now;
    if (status === "done" && !c.completedAt) c.completedAt = now;
    if (status === "blocked") {
      if (!flags.reason) { console.error("--reason required when blocking"); process.exit(2); }
      c.notes = flags.reason;
      c.blockedBy = flags.blockedBy ?? c.blockedBy ?? null;
    }
    if (flags.notes) c.notes = flags.notes;
    console.log(`✓ ${wu} → ${status}`);
    return { status, owner: c.owner };
  });
}

async function cmdRelease(wu: string, flags: Record<string, string>) {
  const result = (flags.result ?? "done") as Status;
  await cmdUpdate(wu, { ...flags, status: result });
}

async function cmdForceRelease(wu: string, flags: Record<string, string>) {
  if (!flags.reason) { console.error("--reason required"); process.exit(2); }
  await mutate("force-release", wu, flags, async (data) => {
    const c = findClaim(data, wu);
    if (!c) { console.error(`no claim for ${wu}`); process.exit(1); }
    console.warn(`⚠ AUDIT: force-release ${wu} (was ${c.status} by ${c.owner}). reason: ${flags.reason}`);
    c.status = "pending";
    c.owner = "<released>";
    c.notes = `force-released: ${flags.reason}`;
    c.claimedAt = null; c.startedAt = null; c.completedAt = null;
    return { status: "pending", owner: "<released>" };
  });
}

async function cmdList(flags: Record<string, string>) {
  // Read-only
  const data = await loadClaims();
  const items = flags.all
    ? data.claims
    : data.claims.filter((c) => ACTIVE_STATUSES.has(c.status));
  console.log(`${items.length} claim(s) [revision ${data.revision}]:`);
  items.forEach((c) => {
    console.log(`  ${c.workUnit} ${c.status.padEnd(12)} owner=${c.owner} ${c.notes ? '— ' + c.notes : ''}`);
  });
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const wu = rest.find((a) => !a.startsWith("--")) ?? "";
  const flags = parseFlags(rest);
  try {
    switch (cmd) {
      case "check": return await cmdCheck(wu);
      case "acquire": return await cmdAcquire(wu, flags);
      case "update": return await cmdUpdate(wu, flags);
      case "release": return await cmdRelease(wu, flags);
      case "force-release": return await cmdForceRelease(wu, flags);
      case "list": return await cmdList(flags);
      default:
        console.error("Usage: claim.ts {check|acquire|update|release|force-release|list} [WU-id] [--flags]");
        console.error("Flags: --no-commit (skip Layer 2), --no-occ (skip Layer 3), --no-remote-check (skip Layer 1.5)");
        process.exit(2);
    }
  } catch (err: any) {
    console.error("fatal:", err.message ?? err);
    process.exit(3);
  }
}

main();
