# LLM_ADAPTER_SPEC (TH) — Prompt เสริม

**v1.0.0** (2026-05-16) · **🟡 SPEC** (P2 — Batch H; WU-313) · **Parent**: [MASTER §2 + §1](../../MASTER_PROMPT.th.md) · **Related**: [AGENT_ROUTING_SPEC](./AGENT_ROUTING_SPEC.th.md) · [OSMA_PREFLIGHT_GATE](./OSMA_PREFLIGHT_GATE.th.md) · [FIXED_ASSET_SPEC](./FIXED_ASSET_SPEC.th.md)

> **Status**: draft (review pending) · **Source**: `docs/reports/research/2026-05-15-erp-market-deep-dive.th.md` §4.2.4 (Sovereign AI mega-trend) + §7 (moat #5 — first-mover gov/banking PDPA-strict) + WU-313 acceptance criteria

---

## 1. วัตถุประสงค์

LLM Adapter เป็น **unified abstraction layer** สำหรับทุก LLM call ใน KX ERP:

- **Pattern-defining**: WU-313 วางรากฐานที่ WU-307 (Agent Router), WU-402 (AI Chat), WU-303 (Forecast) ทุกตัวใช้ร่วมกัน — swap provider โดยไม่เปลี่ยน business logic
- **Sovereign AI**: รองรับ on-prem deployment สำหรับลูกค้า PDPA-strict (ภาครัฐ/ธนาคารไทย) — ข้อมูลไม่ออกนอกประเทศ
- **Cost optimization**: เลือก model ตาม task complexity — routing ใช้ cheap model, CFO analysis ใช้ reasoning-heavy model
- **Vendor independence**: ไม่ผูก Anthropic/OpenAI — swap ได้ต่อ-agent

**ถ้าไม่มี**: (1) AI agents ผูก provider เดียว — ภาครัฐ/ธนาคารใช้ไม่ได้ → สูญเสีย gov segment เด็ดขาด; (2) cost บานปลายเมื่อ scale; (3) เมื่อ provider ขึ้นราคาหรือปิดตัว → rewrite ทุก service

### 1.1 Scope

| ในขอบเขต | นอกขอบเขต |
|---|---|
| Unified `LlmAdapter` interface (complete/embed/classify) | LLM training / fine-tuning (defer ML platform) |
| Provider adapters: Anthropic, OpenAI, Mistral, LocalLlama, Typhoon, Qwen | Model hosting infrastructure management |
| PII redaction layer ก่อนส่ง external LLM | Speech-to-text / ASR |
| Config per agent (provider + model + temperature + fallback) | Prompt management / prompt versioning (ดู Agent spec แต่ละตัว) |
| Streaming + structured output (JSON mode) | Multi-modal (image/video LLM) ยกเว้น text |
| Rate limiting + cost tracking per agent | Billing / invoicing ให้ลูกค้า |
| On-prem deployment (vLLM / Ollama / llama.cpp / TGI) | Kubernetes orchestration (ดู deploy agent) |
| Circuit breaker + auto-failover | Multi-region load balancing |
| Audit log ทุก LLM call (redacted) | Log aggregation pipeline |

### 1.2 Relationship ระหว่างโมดูล

```
WU-307 Agent Router
  └── LlmAdapter.classify(text, labels)  ← intent classification (Tier 2)

WU-402 AI Chat
  └── LlmAdapter.complete(messages[])    ← chat completion + streaming

WU-303 Forecast Runtime
  └── LlmAdapter.embed(text)             ← embedding vector สำหรับ RAG similarity

OSMA Preflight Gate
  └── LlmAdapter.complete(...)           ← อาจใช้ LLM validate guardrails
       └── LlmAuditLog                   ← ทุก call log ไปยัง OSMA audit trail
```

---

## 2. สถาปัตยกรรม

> **Dual-track per WU-101 ADR**: WU-313 เป็น Phase 3 module ใหม่ → **ตามแผน** วางที่ `service/llm-adapter/` (legacy pattern สำหรับ Phase 3 ที่ทีมยังไม่ approve Hexagonal migration) หรือ `src/domain/services/llm-adapter/` (Hexagonal target) — ต้องตัดสินใจก่อน claim WU-313 ห้ามสร้างทั้งสองที่พร้อมกัน บันทึก decision ใน WORKLOG

### 2.1 Port Pattern

```
┌─────────────────────────────────────────────────────┐
│               LlmAdapter (Port)                      │
│  complete(messages, opts) → LlmResponse              │
│  embed(text, opts) → number[]                        │
│  classify(text, labels, opts) → ClassifyResult       │
└─────────────┬───────────────────────────────────────┘
              │
    ┌─────────▼──────────────────────────────────────┐
    │         LlmAdapterFactory                       │
    │  forAgent(agentId: string) → LlmAdapter         │
    │  (reads LlmConfig from DB, caches per-agent)    │
    └─────────┬──────────────────────────────────────┘
              │  returns one of:
    ┌─────────▼──────────────────────────────────────────────────────┐
    │  AnthropicAdapter  │  OpenAIAdapter  │  MistralAdapter          │
    │  LocalLlamaAdapter │  TyphoonAdapter │  QwenAdapter             │
    └────────────────────────────────────────────────────────────────┘
              │
    ┌─────────▼──────────────────────────────────────┐
    │         PiiRedactionLayer (เรียกก่อนส่ง HTTP)   │
    │  redact(messages) → redactedMessages + log       │
    └────────────────────────────────────────────────┘
```

### 2.2 File Structure (Dual-track)

```
service/llm-adapter/               ← legacy path (ถ้าไม่ approve Hexagonal)
├── index.ts                       ← re-export LlmAdapterFactory
├── factory.ts                     ← LlmAdapterFactory impl
├── config.ts                      ← config loader (Prisma LlmConfig query)
├── pii/
│   ├── redactor.ts                ← PiiRedactor class (detect + mask)
│   ├── patterns.ts                ← Thai + universal PII regex patterns
│   └── piiTypes.ts                ← PiiType enum + RedactionLog interface
├── providers/
│   ├── anthropic.ts               ← AnthropicAdapter
│   ├── openai.ts                  ← OpenAIAdapter
│   ├── mistral.ts                 ← MistralAdapter
│   ├── localLlama.ts              ← LocalLlamaAdapter (vLLM / Ollama endpoint)
│   ├── typhoon.ts                 ← TyphoonAdapter (SCB10X Typhoon API)
│   └── qwen.ts                    ← QwenAdapter
├── circuitBreaker.ts              ← per-provider circuit breaker
├── costTracker.ts                 ← token count → cost estimate per call
├── audit.ts                       ← LlmAuditLogger
└── llm-adapter.test.ts            ← contract tests (provider-agnostic)

src/domain/ports/llm-adapter.ts    ← interface (ทั้งสอง path ใช้ร่วม)
src/app/api/llm-adapter/
└── route.ts                       ← Next.js API adapter (POST) — internal only
```

### 2.3 Provider Summary

| Provider | ประเภท | Use case หลัก | ⚠ VERIFY |
|---|---|---|---|
| **Anthropic Claude** | Cloud (US) | Reasoning-heavy, CFO/CEO assistants | ⚠ ชื่อ model/version — ตรวจ Anthropic docs ล่าสุด (as of 2026-05) |
| **OpenAI GPT** | Cloud (US) | General, widely benchmarked | ⚠ ตรวจ model tiers ล่าสุดจาก OpenAI platform |
| **Mistral** | Cloud (EU) / on-prem OSS | EU sovereign, GDPR-safe | ⚠ EU data center SLA — ตรวจ Mistral docs |
| **Llama on-prem** | On-prem (self-hosted) | PDPA-strict: gov/banking | ⚠ Llama 3.x/4 licensing — ตรวจ Meta AI license |
| **Typhoon** | Cloud TH (SCB10X) | Thai-language tasks | ⚠ Typhoon API availability + pricing ณ วันที่ implement |
| **Qwen** | Cloud (Alibaba) / on-prem OSS | Multilingual, cost-effective | ⚠ Qwen license + data residency — ตรวจก่อน gov deployment |

---

## 3. PII Redaction Layer (Critical for Compliance)

> **สำคัญ**: ทุก call ไปยัง **external** LLM provider ต้องผ่าน `PiiRedactor.redact()` ก่อนเสมอ — ห้าม bypass แม้แต่ใน dev/staging. On-prem provider (LocalLlama, Typhoon on-prem) สามารถ skip redaction ได้ (data อยู่ใน-ประเทศ) แต่ยังต้อง log ว่า "on-prem — no redaction applied".

### 3.1 Thai PII Pattern

```typescript
// ⚠ VERIFY: ตรวจสอบ pattern กับ PDPA compliance officer ก่อน deploy จริง
// Pattern ด้านล่างเป็น starting set — ต้องทดสอบกับ native Thai tester

export const THAI_PII_PATTERNS: PiiPattern[] = [
  {
    type: PiiType.NATIONAL_ID,
    // เลขบัตรประชาชน 13 หลัก — อาจมีขีด เช่น 1-2345-67890-12-3
    pattern: /\b\d{1}[-\s]?\d{4}[-\s]?\d{5}[-\s]?\d{2}[-\s]?\d{1}\b/g,
    replacement: "[NID_REDACTED]",
    reversible: false,
  },
  {
    type: PiiType.PHONE_TH,
    // เบอร์มือถือไทย 10 หลัก (0[6-9]XXXXXXXX) + เบอร์บ้าน
    pattern: /\b0[2-9]\d{7,8}\b/g,
    replacement: "[PHONE_REDACTED]",
    reversible: false,
  },
  {
    type: PiiType.EMAIL,
    pattern: /[\w.+%-]+@[\w-]+\.[a-zA-Z]{2,}/g,
    replacement: "[EMAIL_REDACTED]",
    reversible: false,
  },
  {
    type: PiiType.BANK_ACCOUNT,
    // เลขบัญชีธนาคารไทย 10-12 หลัก (อาจมีขีด)
    pattern: /\b\d{3}[-\s]?\d{1}[-\s]?\d{5}[-\s]?\d{1}\b|\b\d{10,12}\b/g,
    replacement: "[BANK_REDACTED]",
    reversible: false,
  },
  {
    type: PiiType.CREDIT_CARD,
    pattern: /\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/g,
    replacement: "[CARD_REDACTED]",
    reversible: false,
  },
  {
    type: PiiType.PASSPORT,
    // หนังสือเดินทางไทย: อักษร 2 ตัว + เลข 7 ตัว
    pattern: /\b[A-Z]{2}\d{7}\b/g,
    replacement: "[PASSPORT_REDACTED]",
    reversible: false,
  },
];
```

### 3.2 Redaction Log (PDPA Audit)

```typescript
// บันทึกทุกครั้งที่ redact — ไม่บันทึก original value (ห้ามเด็ดขาด)
export interface PiiRedactionRecord {
  callId: string;               // correlation กับ LlmAuditLog
  agentId: string;
  tenantId: string;
  timestamp: string;            // ISO UTC
  redactedFields: {
    messageIndex: number;       // message ที่ i ใน messages[]
    piiType: PiiType;
    occurrences: number;        // จำนวนที่พบ (ไม่บันทึก value)
  }[];
  providerTarget: string;       // "anthropic" | "openai" | "mistral" | ...
  onPrem: boolean;              // true = ไม่ส่งออกนอก → redaction optional
}
```

### 3.3 On-Prem vs Cloud Flow

```
ถ้า provider.type === "on_prem":
  → skip PiiRedactor (data stays in-country)
  → log: { onPrem: true, redactedFields: [] }
  → proceed to LLM call

ถ้า provider.type === "cloud":
  → PiiRedactor.redact(messages) → { redacted, log }
  → log PiiRedactionRecord (async, non-blocking)
  → ใช้ redacted messages สำหรับ HTTP call เท่านั้น
  → ห้าม log original messages ที่มี PII ไม่ว่ากรณีใด (§5 Absolute Prohibition)
```

### 3.4 Library Recommendation

| Option | เหตุผล |
|---|---|
| **Custom regex** (recommendation สำหรับ Thai PII) | Thai PII pattern เฉพาะทาง เช่น NID 13-digit มี checksum — regex ที่ tune เองแม่นยำกว่า generic library สำหรับ Thai context |
| `presidio` (Microsoft, FOSS, Apache 2.0, 12k+ stars) | ดีสำหรับ EN/EU PII — ใช้เป็น fallback สำหรับ non-Thai entities (credit card, IBAN) |
| LLM-based PII detector | ⚠ ใช้เฉพาะ local small model เท่านั้น — ห้ามส่ง PII ไปยัง cloud LLM เพื่อตรวจ PII |

**สรุป**: ใช้ custom regex สำหรับ Thai patterns + `presidio` เป็น fallback สำหรับ universal patterns

> ⚠ VERIFY: `presidio` v2.x API ตรวจจาก PyPI ล่าสุด หรือถ้าใช้ JS → ตรวจ `@microsoft/recognizers-text` package ว่ายังมีการ maintain อยู่ (stars/last commit)

---

## 4. Service Contracts (Ports)

> Architecture: Dual-track per WU-101 ADR — interface ที่ `src/domain/ports/llm-adapter.ts` ใช้ได้ทั้งสอง path

### 4.1 Port Definition (`src/domain/ports/llm-adapter.ts`)

```typescript
// ห้าม import Prisma หรือ HTTP client ใน file นี้ — interface เท่านั้น

export type LlmProvider =
  | "anthropic"
  | "openai"
  | "mistral"
  | "local_llama"
  | "typhoon"
  | "qwen";

export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LlmCompleteOptions {
  temperature?: number;           // default: ตาม LlmConfig ของ agent
  maxTokens?: number;             // default: ตาม LlmConfig ของ agent
  stream?: boolean;               // default: false
  jsonMode?: boolean;             // structured output — provider ต้องรองรับ
  systemPrompt?: string;          // override system prompt (ถ้าไม่ระบุ ใช้ LlmConfig)
  timeoutMs?: number;             // default: 30_000
}

export interface LlmResponse {
  content: string;
  provider: LlmProvider;
  model: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  latencyMs: number;
  fromFallback: boolean;          // true ถ้า primary provider ล้มแล้วใช้ fallback
}

export interface LlmStreamChunk {
  delta: string;                  // content fragment
  done: boolean;
}

export interface LlmEmbedOptions {
  model?: string;                 // override embedding model (default: bge-m3 หรือ provider default)
  dimensions?: number;            // ถ้า provider รองรับ Matryoshka
}

export interface ClassifyResult {
  label: string;
  confidence: number;             // 0.0–1.0
  alternativeLabels?: { label: string; confidence: number }[];
  reasoning?: string;
  usage: { promptTokens: number; completionTokens: number };
}

export interface LlmAdapter {
  /**
   * Chat completion — รองรับ streaming (opts.stream=true → ใช้ completeStream แทน)
   * PII redaction เกิดก่อน call ถ้า provider.type === "cloud"
   */
  complete(messages: LlmMessage[], opts?: LlmCompleteOptions): Promise<LlmResponse>;

  /**
   * Streaming variant — คืน AsyncIterable<LlmStreamChunk>
   * ใช้กับ WU-402 AI Chat (SSE)
   */
  completeStream(
    messages: LlmMessage[],
    opts?: Omit<LlmCompleteOptions, "stream">
  ): AsyncIterable<LlmStreamChunk>;

  /**
   * Text embedding — สำหรับ RAG similarity search (WU-303 Forecast)
   * ⚠ VERIFY: embedding model แยกจาก completion model — ดู §10.4
   */
  embed(text: string, opts?: LlmEmbedOptions): Promise<number[]>;

  /**
   * Zero/few-shot classification — ใช้โดย WU-307 Agent Router (Tier 2)
   * label = หนึ่งใน labels ที่ส่งมา
   */
  classify(text: string, labels: string[], opts?: LlmCompleteOptions): Promise<ClassifyResult>;

  /** Provider identity — ใช้สำหรับ audit + circuit breaker */
  readonly provider: LlmProvider;

  /** Health check — ping provider, return latencyMs */
  healthCheck(): Promise<{ available: boolean; latencyMs: number }>;
}
```

### 4.2 LlmAdapterFactory

```typescript
// src/domain/ports/llm-adapter.ts (ต่อ)

export interface LlmAdapterFactory {
  /**
   * คืน configured LlmAdapter สำหรับ agentId ที่ระบุ
   * โหลด LlmConfig จาก DB (cached per TTL)
   * ถ้าไม่มี config สำหรับ agentId → ใช้ DEFAULT_AGENT_CONFIG
   */
  forAgent(agentId: string): Promise<LlmAdapter>;

  /**
   * คืน adapter สำหรับ provider ที่ระบุตรง ๆ (ไม่ผ่าน agent config)
   * ใช้สำหรับ admin health dashboard
   */
  forProvider(provider: LlmProvider): LlmAdapter;
}
```

### 4.3 Default Provider per Agent Class

| Agent Class | Provider แนะนำ | Model แนะนำ | เหตุผล |
|---|---|---|---|
| **Routing / classification** (WU-307 Tier 2) | `anthropic` หรือ `openai` | ⚠ VERIFY small/fast model | ต้องการ latency < 200ms p95 |
| **Domain assistants** (sale, procurement, wms) | `anthropic` | ⚠ VERIFY mid-tier model | balance cost/quality |
| **Reasoning-heavy** (cfo-assistant, ceo-assistant) | `anthropic` | ⚠ VERIFY reasoning model | accuracy > cost |
| **Thai-language** (Thai content, TH legal) | `typhoon` หรือ local Llama TH fine-tune | ⚠ VERIFY Typhoon current model | Thai tokenization + culture |
| **On-prem (gov/banking)** | `local_llama` หรือ `qwen` on-prem | Llama 3.1 70B INT4 / Qwen 2.5 72B | Data stays in-country |
| **Embedding (RAG)** | ดู §10.4 | `bge-m3` multilingual (แยกจาก completion) | Multilingual incl. TH |

> ⚠ VERIFY: ชื่อ model/version ข้างต้นทั้งหมด — LLM landscape เปลี่ยนเร็วมาก ตรวจสอบจาก provider docs โดยตรง ก่อน implement (as of 2026-05)

---

## 5. Prisma Schema

> ⚠ เพิ่ม model ใน `prisma/schema.prisma` ต้องรอ user confirm + รัน `prisma db push` — ดู MASTER §DB. ยังไม่รัน push จนกว่าจะ confirm.

### 5.1 LlmConfig (per-agent config)

```prisma
// ⚠ เพิ่มใน prisma/schema.prisma หลัง confirm
model LlmConfig {
  id               String      @id @default(auto()) @map("_id") @db.ObjectId
  agentId          String      @unique            // "sale-assistant", "cfo-assistant", ...
  tenantId         String?     @db.ObjectId       // null = global default; ถ้ามี = tenant override
  provider         LlmProvider
  model            String                         // ⚠ VERIFY: ชื่อ model จาก provider docs
  temperature      Float       @default(0.3)
  maxTokens        Int         @default(2048)
  systemPromptTmpl String?                        // handlebars template, null = agent default
  fallbackProvider LlmProvider?                   // auto-failover ถ้า primary down
  fallbackModel    String?
  dailyTokenBudget Int?                           // null = unlimited
  monthlyTokenBudget Int?
  isActive         Boolean     @default(true)
  createdAt        DateTime    @default(now())
  updatedAt        DateTime    @updatedAt
  createdBy        String      @db.ObjectId
  updatedBy        String      @db.ObjectId

  @@index([agentId, tenantId])
  @@index([provider])
}

enum LlmProvider {
  ANTHROPIC
  OPENAI
  MISTRAL
  LOCAL_LLAMA
  TYPHOON
  QWEN
}
```

### 5.2 LlmCallLog (audit trail — append-only)

```prisma
model LlmCallLog {
  id                  String      @id @default(auto()) @map("_id") @db.ObjectId
  callId              String      @unique            // UUID v4 — idempotency + correlation
  agentId             String
  tenantId            String?     @db.ObjectId
  provider            LlmProvider
  model               String
  callType            LlmCallType
  // ห้ามเก็บ prompt content ดิบ — เก็บ hash เท่านั้น
  promptHash          String                         // SHA-256 of original prompt
  promptRedacted      String                         // prompt หลัง PII redact (สำรองไว้ audit)
  promptTokens        Int
  completionTokens    Int
  totalTokens         Int
  costEstimateUsdMicro Int?                          // ⚠ VERIFY: pricing per provider — หน่วย micro-USD (×10^-6)
  latencyMs           Int
  fromFallback        Boolean     @default(false)
  onPrem              Boolean     @default(false)
  piiRedactionCount   Int         @default(0)        // จำนวน occurrences ที่ redact
  errorCode           String?                        // ถ้าล้มเหลว
  osmaCorrelationId   String?                        // link ไปยัง OSMA audit (ถ้าเรียกจาก OSMA flow)
  timestamp           DateTime    @default(now())

  @@index([agentId, timestamp])
  @@index([tenantId, timestamp])
  @@index([provider, timestamp])
  @@index([callType, timestamp])
}

enum LlmCallType {
  COMPLETE
  STREAM
  EMBED
  CLASSIFY
  HEALTH_CHECK
}
```

---

## 6. Rate Limiting + Cost Management

### 6.1 Token Budget Architecture

```typescript
export interface TokenBudgetCheck {
  agentId: string;
  tenantId?: string;
  estimatedTokens: number;       // prompt + expected completion
}

export interface BudgetResult {
  allowed: boolean;
  remaining: { daily: number | null; monthly: number | null };
  blockReason?: "DAILY_EXCEEDED" | "MONTHLY_EXCEEDED";
}

export interface TokenBudgetService {
  check(input: TokenBudgetCheck): Promise<BudgetResult>;
  record(agentId: string, tenantId: string | null, tokens: number): Promise<void>;
  getUsage(agentId: string, tenantId: string | null, period: "daily" | "monthly"): Promise<number>;
}
```

### 6.2 Circuit Breaker per Provider

```typescript
// Circuit breaker state per provider
// States: CLOSED (normal) → OPEN (failed) → HALF_OPEN (testing)

interface CircuitBreakerConfig {
  failureThreshold: number;      // เช่น 5 failures ใน window
  windowMs: number;              // เช่น 60_000 (1 นาที)
  recoveryTimeMs: number;        // เช่น 30_000 ก่อนลอง HALF_OPEN
  halfOpenMaxRequests: number;   // เช่น 3 requests ทดสอบ
}

// Default config (⚠ VERIFY: ปรับตาม SLA ของ provider จริง)
const DEFAULT_CIRCUIT_CONFIG: CircuitBreakerConfig = {
  failureThreshold: 5,
  windowMs: 60_000,
  recoveryTimeMs: 30_000,
  halfOpenMaxRequests: 3,
};
```

เมื่อ circuit OPEN:
1. ไม่ส่ง request ไปยัง provider นั้น
2. ถ้า LlmConfig มี `fallbackProvider` → switch ไปใช้ทันที
3. ถ้าไม่มี fallback → throw `LlmProviderUnavailableError`
4. Log event: `LLM_CIRCUIT_OPEN { provider, agentId, failureCount }`

**Failover latency target**: < 5s p95 (ตาม WU-313 acceptance)

### 6.3 Cost Tracking

```typescript
// ⚠ VERIFY: ราคาต่อ token เปลี่ยนบ่อย — ตรวจจาก provider pricing page โดยตรง
// หน่วยเป็น micro-USD per 1,000 tokens (×10^-6 USD / 1k tokens)

const APPROXIMATE_PRICING_2026_05: Record<LlmProvider, { inputPer1kMicro: number; outputPer1kMicro: number }> = {
  // ⚠ VERIFY: ตัวเลขด้านล่างเป็นประมาณการ ณ mid-2026 — ต้องตรวจ pricing page จริง
  anthropic:   { inputPer1kMicro: 3_000,  outputPer1kMicro: 15_000 },  // ⚠ VERIFY
  openai:      { inputPer1kMicro: 2_500,  outputPer1kMicro: 10_000 },  // ⚠ VERIFY
  mistral:     { inputPer1kMicro: 2_000,  outputPer1kMicro: 6_000  },  // ⚠ VERIFY
  local_llama: { inputPer1kMicro: 0,      outputPer1kMicro: 0      },  // on-prem — ไม่มี API cost
  typhoon:     { inputPer1kMicro: 1_500,  outputPer1kMicro: 4_500  },  // ⚠ VERIFY Typhoon pricing
  qwen:        { inputPer1kMicro: 1_000,  outputPer1kMicro: 3_000  },  // ⚠ VERIFY Qwen pricing
};
```

---

## 7. On-Prem Deployment

> **สำคัญ**: §7 เป็น deployment guide overview — รายละเอียด production setup ดูที่ `docs/deployment/sovereign-ai-guide.th.md` (TBD โดย deploy agent ภายหลัง WU-313)

### 7.1 On-Prem Runtime Options

| Runtime | จุดแข็ง | จุดอ่อน | แนะนำสำหรับ |
|---|---|---|---|
| **vLLM** (★15k+) | Production throughput สูงสุด, PagedAttention, OpenAI-compatible API, continuous batching | ต้องการ CUDA GPU, memory overhead สูง | Production server — 2+ A100 |
| **TGI** (HuggingFace, ★9k+) | HuggingFace ecosystem, streaming native, Flash Attention | ซับซ้อน config กว่า Ollama | Production ถ้า team ใช้ HF ecosystem |
| **Ollama** (★80k+) | ง่ายมาก (single binary), dev-friendly, CPU รองรับ | Throughput ต่ำกว่า vLLM สำหรับ production scale | Dev/staging หรือ single-user demo |
| **llama.cpp** (★60k+) | ทำงานได้บน CPU (ไม่ต้องมี GPU), quantization หลาย format | Throughput ต่ำที่สุด | Air-gapped ที่ไม่มี GPU |

**คำแนะนำ**: ใช้ **vLLM** สำหรับ production on-prem (throughput + OpenAI-compatible API → LocalLlamaAdapter ใช้ endpoint เดียวกับ OpenAI SDK เปลี่ยนแค่ base URL)

### 7.2 Recommended Baseline Hardware

> ⚠ VERIFY: ตัวเลข throughput ด้านล่างเป็นประมาณการทั่วไป — ขึ้นกับ model quantization + batch size + hardware revision จริง ต้องวัดด้วย benchmark จริงก่อน sign SLA กับลูกค้า

| Model | Hardware | Quantization | Throughput (approx) | Use Case |
|---|---|---|---|---|
| Llama 3.1 70B | 2× NVIDIA A100 80GB | GPTQ INT4 | ⚠ VERIFY: เป้าหมาย > 20 tok/s | General purpose, reasoning |
| Llama 3.1 8B | 1× A100 40GB | FP16 | ⚠ VERIFY | Routing / fast tasks |
| Typhoon 7B (SCB10X) | 1× A100 40GB | FP16 / INT8 | ⚠ VERIFY | Thai-language tasks |
| Qwen 2.5 72B | 2× A100 80GB | GPTQ INT4 | ⚠ VERIFY | Multilingual, alternative to Llama |

### 7.3 LocalLlamaAdapter Config

```typescript
// LocalLlamaAdapter ใช้ OpenAI-compatible API (vLLM / Ollama expose endpoint เดียวกัน)
// → เปลี่ยนแค่ LLAMA_BASE_URL + API key ว่าง

interface LocalLlamaConfig {
  baseUrl: string;               // เช่น "http://192.168.1.50:8000/v1"
  model: string;                 // เช่น "llama-3.1-70b-instruct"
  apiKey: string;                // "empty" หรือ internal token
  maxConcurrentRequests: number; // ขึ้นกับ VRAM + batch size
  timeoutMs: number;             // on-prem อาจช้ากว่า cloud — ตั้ง 60_000
}
```

---

## 8. RBAC + Security

### 8.1 Permissions

| Resource | Action | Roles | หมายเหตุ |
|---|---|---|---|
| `LlmAdapter` | `llm-adapter:invoke` | roles ที่มี agent permission (RBAC ของ agent ปลายทาง) | gated by OSMA สำหรับ mutation actions |
| `LlmConfig` | `llm-config:read` | `SYS_ADMIN`, `AI_OPS` | อ่าน config per agent |
| `LlmConfig` | `llm-config:write` | `SYS_ADMIN` | เปลี่ยน provider / model / budget |
| `LlmCallLog` | `llm-log:read` | `SYS_ADMIN`, `AI_OPS`, `INTERNAL_AUDITOR` | audit trail — ดู redacted prompt |
| `LlmCallLog` | `llm-cost:read` | `CFO`, `SYS_ADMIN` | cost dashboard |

RBAC rules เพิ่มใน `service/rbac/rbacService.ts`:

```typescript
// เพิ่ม rules ใหม่ (ปัจจุบัน 19 rules)
{ resource: "LlmAdapter",  action: "invoke",      roles: ["*_AUTHENTICATED"] }, // gated via agent RBAC
{ resource: "LlmConfig",   action: "read",        roles: ["SYS_ADMIN", "AI_OPS"] },
{ resource: "LlmConfig",   action: "write",       roles: ["SYS_ADMIN"] },
{ resource: "LlmCallLog",  action: "read",        roles: ["SYS_ADMIN", "AI_OPS", "INTERNAL_AUDITOR"] },
{ resource: "LlmCallLog",  action: "cost:read",   roles: ["CFO", "SYS_ADMIN"] },
```

### 8.2 API Key Management

```
⚡ SRF | CAUTION | Conf: HIGH

- ห้ามเก็บ API key ใน env var โดยตรงสำหรับ production
- production: ใช้ secrets manager (AWS Secrets Manager / HashiCorp Vault / GCP Secret Manager)
- rotation policy: cloud providers → 90 วัน (auto-rotate ถ้า secrets manager รองรับ)
- per-tenant multi-tenant: แต่ละ tenant อาจมี API key ของตัวเอง (ดู §10.3)
- on-prem: ใช้ internal token (random 32-byte hex) — เก็บใน secrets manager เช่นเดียวกัน
- ห้าม log API key ไม่ว่ากรณีใด (§5 Absolute Prohibition)
```

### 8.3 Audit Log per LLM Call

ทุก LLM call → `LlmCallLog` ต้องบันทึก:
- `promptHash`: SHA-256 ของ original prompt (ก่อน redact) — ใช้ verify ได้โดยไม่ต้องเก็บ content
- `promptRedacted`: prompt หลัง PII redact — สำหรับ compliance review
- provider + model + tokens + cost + latency + onPrem flag
- ห้ามเก็บ: original prompt ที่มี PII, API key, completion content (เก็บแค่ hash)

---

## 9. Tests

### 9.1 Contract Tests (Provider-Agnostic)

```typescript
// ทุก provider adapter ต้องผ่าน test suite เดียวกัน
// ใช้ mock HTTP (msw หรือ nock) — ไม่เรียก real API ใน CI

describe("LlmAdapter contract — {provider}", () => {
  // --- complete() ---
  it("complete: คืน content string ไม่ว่างเปล่า", async () => {});
  it("complete: คืน usage.totalTokens > 0", async () => {});
  it("complete: timeout → throw LlmTimeoutError ภายใน opts.timeoutMs", async () => {});
  it("complete: jsonMode=true → content parseable as JSON", async () => {});
  it("complete: provider error 429 → throw LlmRateLimitError (ไม่ใช่ generic Error)", async () => {});
  it("complete: provider error 5xx → throw LlmProviderError + ไม่ retry อัตโนมัติ (circuit breaker handle)", async () => {});

  // --- completeStream() ---
  it("completeStream: คืน AsyncIterable ที่มี chunks และ chunk สุดท้าย done=true", async () => {});
  it("completeStream: join ทุก delta → เทียบเท่า complete() content", async () => {});

  // --- embed() ---
  it("embed: คืน number[] ความยาว > 0", async () => {});
  it("embed: ข้อความเหมือนกัน → vector เหมือนกัน (deterministic)", async () => {});
  it("embed: ข้อความต่างกัน → cosine similarity < 1.0", async () => {});

  // --- classify() ---
  it("classify: คืน label จาก labels[] ที่ส่งมา (ไม่ hallucinate label ใหม่)", async () => {});
  it("classify: คืน confidence 0.0–1.0", async () => {});

  // --- healthCheck() ---
  it("healthCheck: available=true เมื่อ mock provider ตอบ", async () => {});
  it("healthCheck: available=false + latencyMs=-1 เมื่อ mock provider timeout", async () => {});
});
```

### 9.2 Failover Tests

```typescript
describe("LlmAdapterFactory + Circuit Breaker failover", () => {
  it("primary provider returns 503 × 5 → circuit opens → fallback provider used", async () => {
    // Simulate: primary down, LlmConfig.fallbackProvider set
    // Expect: fromFallback=true ใน response
    // Expect: LlmCallLog.fromFallback=true
    // Expect: switch < 5s p95
  });

  it("primary provider recovers after recoveryTimeMs → circuit half-open → then CLOSED", async () => {});

  it("primary down + no fallbackProvider configured → throw LlmProviderUnavailableError", async () => {});

  it("all providers down → throw LlmAllProvidersUnavailableError", async () => {});
});
```

### 9.3 PII Redaction Tests

```typescript
describe("PiiRedactor — Thai PII patterns", () => {
  // เป้าหมาย: recall ≥ 95% บน 100 test cases สำหรับแต่ละ PII type

  // National ID (13 หลัก)
  it.each([
    ["1234567890123", "[NID_REDACTED]"],
    ["1-2345-67890-12-3", "[NID_REDACTED]"],       // มีขีด
    ["ส่ง 1234567890123 ให้ด้วย", "ส่ง [NID_REDACTED] ให้ด้วย"],
  ])("NID: '%s' → contains '%s'", (input, expected) => {});

  // Phone (Thai mobile 10 หลัก)
  it.each([
    ["0812345678", "[PHONE_REDACTED]"],
    ["086-123-4567", "[PHONE_REDACTED]"],           // มีขีด
    ["โทร 0912345678 ด่วน", "โทร [PHONE_REDACTED] ด่วน"],
  ])("Phone TH: '%s' → contains '%s'", (input, expected) => {});

  // Bank account
  it.each([
    ["1234567890", "[BANK_REDACTED]"],
    ["123-4-56789-0", "[BANK_REDACTED]"],           // SCB format
  ])("Bank account: '%s' → contains '%s'", (input, expected) => {});

  // False positive check
  it("ตัวเลขทั่วไป 10 หลักที่ไม่ใช่ phone/account: ไม่ redact ผิด", () => {
    // เช่น "สินค้า 5000000000 บาท" — ⚠ pattern อาจต้อง tune
  });

  // Recall metric test
  it("recall ≥ 95% บน 100 Thai PII test cases (NID + Phone + Bank + Email combined)", async () => {
    // load test fixture จาก __fixtures__/thai-pii-100.json
    // นับ true positive / false negative
  });

  // On-prem skip
  it("on-prem provider → PiiRedactor ไม่ถูกเรียก (skip redaction)", () => {});
});
```

### 9.4 Cost Calculation Tests

```typescript
describe("Cost Tracker", () => {
  it("Anthropic: 1000 prompt + 200 completion tokens → cost ≈ expected micro-USD", () => {
    // ⚠ VERIFY: ใช้ค่า pricing จาก §6.3 — อัปเดตก่อน test จริง
  });

  it("local_llama: cost = 0 เสมอ (on-prem)", () => {});

  it("budget exceeded: check() returns allowed=false + blockReason", async () => {});
});
```

### 9.5 E2E Integration Test

```
Scenario: WU-307 Router Tier 2 classification ผ่าน LLM Adapter

1. POST /api/agent-router (message ที่ rule-based ไม่ match → Tier 2)
   → RouterService.classify() → LlmClassifier.classify()
   → LlmAdapterFactory.forAgent("agent-router-classifier")
   → AnthropicAdapter.classify(message, agentLabels)
   → label = "sale-assistant", confidence = 0.87

2. LlmCallLog บันทึก: agentId="agent-router-classifier", callType=CLASSIFY
   promptHash=SHA256(...), piiRedactionCount ≥ 0

3. GET /api/llm-adapter/admin/logs?agentId=agent-router-classifier
   → LlmCallLog record exists ✅

4. GET /api/llm-adapter/admin/cost?tenantId=...&period=2026-05
   → cost summary แสดง total tokens + estimated cost ✅
```

---

## 10. Acceptance Criteria (WU-313)

> Mirror จาก `EXECUTION_PLAN.md` WU-313 acceptance + เพิ่มเติม

### 10.1 Functional (จาก WU-313)

☐ Adapter pattern ครบ: Anthropic / OpenAI / Mistral / Llama on-prem / Typhoon TH<br>
☐ Config per agent: provider + model + temperature + maxTokens + fallbackProvider<br>
☐ PII redaction layer ก่อนส่ง external LLM — PDPA audit log บันทึก<br>
☐ On-prem deployment: `LocalLlamaAdapter` ทำงานกับ vLLM endpoint (OpenAI-compatible)<br>

### 10.2 Technical (เพิ่มเติม)

☐ Provider failover < 5s p95: primary down → fallback ภายใน 5 วินาที<br>
☐ PII redaction recall ≥ 95% บน 100 Thai PII test cases (NID + Phone + Bank + Email)<br>
☐ Contract tests: ทุก provider adapter ผ่าน test suite เดียวกัน (§9.1)<br>
☐ Circuit breaker: state machine ครบ CLOSED → OPEN → HALF_OPEN → CLOSED<br>
☐ Token budget: check ก่อน call, record หลัง call — ไม่ exceed limit<br>
☐ Audit log: ทุก call บันทึก LlmCallLog พร้อม promptHash (ไม่มี PII raw)<br>
☐ Streaming: completeStream() ทำงานกับ WU-402 AI Chat SSE (ทดสอบ integration)<br>
☐ On-prem (goal): Llama 70B INT4 บน 2× A100 GPU ให้ throughput > 20 tok/s — ⚠ ต้องวัดจาก hardware จริง<br>
☐ `npm run typecheck` pass (ไม่มี error ใหม่)<br>
☐ Unit tests + contract tests + failover tests pass (§9)<br>

### 10.3 Non-Functional

☐ API key ไม่อยู่ใน env var สำหรับ production — ใช้ secrets manager<br>
☐ Log ไม่มี PII raw ไม่ว่ากรณีใด — verified by redaction test §9.3<br>
☐ LlmConfig cached — ไม่ query DB ทุก request (TTL ≥ 60s)<br>

---

## 11. Integration Points

### 11.1 WU-307 Agent Router (downstream — uses this adapter)

- `LlmAdapterFactory.forAgent("agent-router-classifier")` → `LlmAdapter.classify(message, agentLabels)`
- Tier 2 classification: LLM เลือก agent จาก 17 labels
- Dependency: WU-307 implement LlmClassifier โดย DI LlmAdapter — ไม่ call provider โดยตรง

### 11.2 WU-402 AI Chat (downstream — uses this adapter)

- `LlmAdapter.completeStream(messages)` → SSE stream ไปยัง chat UI
- Streaming protocol: **SSE** (HTTP-native) แนะนำแทน WebSocket — เหตุผล: HTTP/2 multiplexing, ไม่ต้องการ persistent connection management, compatible กับ Next.js `ReadableStream`
- ⚠ VERIFY: WebSocket ถ้า use case ต้องการ bidirectional (เช่น user interrupt) → พิจารณา WU-402 spec แยก

### 11.3 WU-303 Forecast Runtime (downstream — uses embeddings)

- `LlmAdapter.embed(text)` → `number[]` สำหรับ vector similarity search บน historical series
- Embedding model แนะนำแยกจาก completion model → ดู §10.4

### 11.4 OSMA Preflight Gate (cross-cutting)

- LLM adapter log ทุก call ไปยัง `LlmCallLog` พร้อม `osmaCorrelationId`
- ถ้า OSMA gate ใช้ LLM ภายใน (validation reasoning) → ใช้ `local_llama` provider เสมอ เพื่อไม่ให้ OSMA validation ส่งข้อมูล sensitive ออกนอก
- OSMA audit trail อ่าน `LlmCallLog` ผ่าน `osmaCorrelationId` สำหรับ full audit chain

---

## 12. Open Questions / Decisions

### 12.1 Default Provider per Agent Class (ต้องการ decision)

**คำถาม**: กำหนด default provider อย่างเป็นทางการสำหรับแต่ละ agent class?

**Recommendation** (ดู §4.3):
- Cost-sensitive (routing): small/fast model จาก Anthropic หรือ OpenAI (⚠ VERIFY model name)
- Reasoning-heavy (CFO/CEO): reasoning model จาก Anthropic (⚠ VERIFY model name)
- Thai-specific: Typhoon (ถ้า API พร้อม) หรือ Llama ที่ fine-tune ภาษาไทย
- Gov/banking: `local_llama` บน-prem เสมอ

⚠ VERIFY: ตรวจ Typhoon API commercial availability + SLA ก่อน commit เป็น default สำหรับ Thai language

**Owner**: technical lead + product owner

### 12.2 On-Prem Hosting Strategy (ต้องการ decision)

**คำถาม**: on-prem สำหรับลูกค้าแต่ละรายใช้ dedicated cluster หรือ shared inference?

| Option | ข้อดี | ข้อเสีย |
|---|---|---|
| A: Dedicated per customer | Data isolation สมบูรณ์, SLA ง่าย | ต้นทุน hardware สูง (2× A100 per customer) |
| B: Shared inference cluster (multi-tenant) | ต้นทุนต่ำ, utilization ดี | ต้องทำ tenant isolation ระดับ request/VLAN |
| C: Customer-managed (self-hosted) | Zero data sharing — ลูกค้า control เอง | KX support ยาก; ลูกค้าต้องมี DevOps team |

**Recommendation**: Phase 1 → Option C (customer-managed, KX ให้ guide + Docker Compose); Phase 2+ → Option A (managed dedicated) สำหรับ enterprise tier

**Owner**: CTO + product owner

### 12.3 Multi-Tenant API Key (ต้องการ decision)

**คำถาม**: tenant แต่ละรายใช้ API key ของตัวเองหรือ KX shared key?

**ตัวเลือก**:
- A: KX shared key — ง่ายต่อการ manage แต่ cost รวมยาก แบ่งให้ tenant
- B: Per-tenant key — tenant จ่าย direct, privacy ดีกว่า แต่ onboarding ซับซ้อน

**Recommendation**: Option A สำหรับ Phase 3; migrate ไป Option B เมื่อต้องการ per-tenant cost isolation (Phase 4+)

**Owner**: product owner + finance

### 12.4 Embedding Model (ต้องการ decision)

**คำถาม**: ใช้ embedding model เดียวกับ completion หรือแยก?

**Recommendation**: **แยก** — ใช้ `bge-m3` (BAAI, ★5k+, multilingual ครอบคลุมภาษาไทย) เป็น default embedding model สำหรับ RAG ทุก agent

เหตุผล:
1. Embedding model ต้อง stable (ถ้าเปลี่ยน model → vector ไม่ compatible กัน → rebuild index ทั้งหมด)
2. `bge-m3` รัน on-prem ได้บน CPU + ขนาดเล็ก (560M parameters) → ไม่ต้องการ GPU สำหรับ embedding
3. Completion model เปลี่ยนได้บ่อย ไม่กระทบ embedding index

⚠ VERIFY: ตรวจสอบ `bge-m3` Thai language benchmark เพิ่มเติม — หรือเปรียบเทียบกับ `multilingual-e5-large` (Microsoft) ก่อนตัดสินใจ

**Owner**: technical lead + ML engineer (ถ้ามี)

### 12.5 Streaming Protocol (ต้องการ decision)

**คำถาม**: SSE หรือ WebSocket สำหรับ streaming completion?

**Recommendation**: **SSE** (Server-Sent Events)

เหตุผล: HTTP-native (ทำงานกับ Next.js ReadableStream และ `Response` native), ไม่ต้องการ persistent connection management, HTTP/2 multiplexing ช่วย scale, firewalls ไม่ block (port 443 standard)

ใช้ WebSocket เฉพาะถ้า WU-402 ต้องการ bidirectional (เช่น user interrupt stream ระหว่าง response) — พิจารณาใน WU-402 spec

**Owner**: technical lead + WU-402 owner

### 12.6 LLM Provider สำหรับ OSMA Gate Itself

**คำถาม**: ถ้า OSMA ใช้ LLM ภายใน (reasoning validation) → ใช้ provider ไหน?

**Recommendation**: `local_llama` บน-prem เสมอ — ข้อมูลที่ผ่าน OSMA gate อาจมี sensitive business data → ห้ามส่ง cloud provider

**Owner**: security-reviewer + technical lead

---

## 13. Install Checklist

ก่อน claim WU-313 และเริ่ม implement:

☐ ตัดสินใจ dual-track path: `service/llm-adapter/` หรือ `src/domain/services/llm-adapter/` — บันทึกใน WORKLOG<br>
☐ ตัดสินใจ on-prem hosting strategy (§12.2)<br>
☐ ตัดสินใจ multi-tenant API key approach (§12.3)<br>
☐ ตัดสินใจ embedding model (§12.4) — `bge-m3` vs alternative<br>
☐ ตัดสินใจ streaming protocol (§12.5) — SSE vs WebSocket<br>
☐ ตรวจ Typhoon API commercial availability + pricing ก่อน commit เป็น default<br>
☐ ตรวจ LLM provider pricing ทุกตัวจาก official docs ล่าสุด (§6.3 ⚠ VERIFY)<br>
☐ เตรียม Thai PII test fixture 100 cases (`__fixtures__/thai-pii-100.json`) — ทดสอบกับ native Thai tester<br>
☐ ตัดสินใจ secrets manager สำหรับ API keys (AWS / Vault / GCP)<br>
☐ เพิ่ม RBAC rules ใน `service/rbac/rbacService.ts` (§8.1)<br>
☐ เพิ่ม Prisma models `LlmConfig` + `LlmCallLog` + `LlmProvider` enum (รอ confirm DB push)<br>
☐ Deploy `POST /api/llm-adapter/route.ts` + smoke test ด้วย curl<br>
☐ รัน contract tests ทุก provider (mock HTTP) + PII redaction tests ก่อน merge<br>
☐ `npm run typecheck` pass + บันทึกผลใน `docs/reports/WORKLOG.md`<br>

---

## References

- **Cross-references**: [AGENT_ROUTING_SPEC](./AGENT_ROUTING_SPEC.th.md) · [OSMA_PREFLIGHT_GATE](./OSMA_PREFLIGHT_GATE.th.md) · [WORKFLOW_ENGINE](./WORKFLOW_ENGINE.th.md)
- **WU**: WU-313 (implementation) · WU-307 (Agent Router — downstream) · WU-402 (AI Chat — downstream) · WU-303 (Forecast Runtime — embedding downstream)
- **ADR**: `docs/reports/decisions/ARCHITECTURE_DECISION_2026-05.md` (dual-track service layer)
- **Source research**: `docs/reports/research/2026-05-15-erp-market-deep-dive.th.md` §4.2.4 (Sovereign AI) + §7 (moat #5) + §5.2 gap row 9 + §6.2 revised AI strategy order
- **Deployment guide (TBD)**: `docs/deployment/sovereign-ai-guide.th.md` — เขียนโดย deploy agent ภายหลัง WU-313 spec confirm
- **RBAC rules**: `service/rbac/rbacService.ts` (ปัจจุบัน 19 rules)
- **Prisma**: `prisma/schema.prisma` (exclusive lock — รอ confirm ก่อน push)
- **Libraries**: `presidio` (PII fallback) · `vLLM` (on-prem recommended) · `bge-m3` (embedding model)

---

> **Version**: v1.0.0 · **Date**: 2026-05-16 · **Status**: draft (review pending)
> **Source**: research §4.2.4 + §7 (moat #5)
> **Author**: erp-module-architect · **Do NOT implement until WU-313 claimed via `scripts/claim.ts acquire`**
