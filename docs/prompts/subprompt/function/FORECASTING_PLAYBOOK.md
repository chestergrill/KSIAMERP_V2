# FORECASTING_PLAYBOOK

**Module**: FORECASTING_ANALYTICS · **Paths**: `service/forecasting/*`, `api/forecast/*`, `lib/actions/forecast/*` · **Arch**: Hexagonal, transport-toggle Server Actions | REST · **v1.0** (2025-10-16)

## 1. Goal & Core Ideas
สร้างระบบพยากรณ์ที่ **อธิบายได้** + **ดูแลความเสี่ยงได้** + **เชื่อม ERP ได้ทันที**
- **Context-aware ensemble**: เลือก/ถ่วงน้ำหนัก Prophet · N-BEATS · TFT ตามบริบทข้อมูล
- **Rolling Backtest + Champion-Challenger**: ตัดสินใจจากผลจริง + อัปเดตอัตโนมัติ
- **Unified Metrics**: MAPE / sMAPE / RMSE (ต่อ SKU/Cluster/ช่วง)
- **Explainability**: Prophet components + TFT variable importance/attention
- **MLOps**: registry · pipelines · monitoring · drift alert

**When to use**: Prophet (seasonality/holidays/sparse data) · N-BEATS (univariate, clean) · TFT (multi-horizon + covariates + explainability)

## 2. Directory & Routes
```
app/(forecast)/{page.tsx, jobs/page.tsx, [jobId]/page.tsx}
app/api/forecast/{run/route.ts, result/[id]/route.ts}
lib/actions/forecast/{runForecast.ts, registry.ts, metrics.ts, backtest.ts, selection.ts}
lib/ports/forecastPort.ts
lib/adapters/{prophet,nbeats,tft,storePrisma}Adapter.ts
service/forecasting/{pipeline.ts, config.schema.ts}
test/forecasting/{metrics,backtest,selection}.test.ts
script/seed/forecastSeed.ts
```

## 3. Data Contracts
**Inputs**: `time_series {skuId, ts: [{date,qty}], uom?}` · covariates (calendar/promo/price/weather/lead-time) · horizon (1/4/12 weeks) · granularity (day|week|month)
**Outputs**: `point_forecast [{date,yhat}]` · `intervals [{date,yhat_lower,yhat_upper}]` · explainability · metrics (per window + aggregate) · artifacts (params/window/seed/commit)

## 4. Model Registry
```ts
// lib/actions/forecast/registry.ts
export type ForecastModelKey = "prophet"|"nbeats"|"tft";
export interface ModelSpec {
  key: ForecastModelKey;
  supports: { multivar: boolean; holidays: boolean; explainability: boolean };
  train: (data, cfg) => Promise<TrainedModel>;
  predict: (model, horizon, exog?) => Promise<ForecastOut>;
  backtest?: (data, cfg, plan) => Promise<BacktestReport>;
}
export const registry: Record<ForecastModelKey, ModelSpec> = {
  prophet: /* prophetAdapter */, nbeats: /* nbeatsAdapter */, tft: /* tftAdapter */
};
```

## 5. Pipelines
**Rolling Backtest**: sliding window (train 12m → test 4w, shift 1w × K rounds) → MAPE/sMAPE/RMSE per round/SKU → aggregate median/mean → BacktestReport
**Champion-Challenger** (per SKU/cluster+granularity+horizon): champion = argmin(metric) จาก last N · challengers (top 2) retrain weekly · promote เมื่อ challenger ชนะ ≥ T rounds (เช่น 3/4)
**Transport**: Server Action preferred (intra-app, low-latency); REST mirror สำหรับ external

## 6. Monitoring & Risk
- **Accuracy drift**: rolling MAPE↑/RMSE↑ ต่อเนื่อง → alert
- **Data drift**: ts distribution / covariate shift → alert
- **HITL**: ผู้ใช้ override ค่าก่อน commit เป็นแผนจัดซื้อ/ผลิต
- **Guardrails**: clamp (0..cap), holiday coverage, promo flags
- **Audit**: hash config, seed, code version, approver

## 7. Metrics (snippet)
```ts
export const mape = (y, yhat) => y.reduce((s,yi,i) => s + Math.abs((yi-yhat[i])/Math.max(1e-9,yi)), 0) / y.length;
export const smape = (y, yhat) => (2 * y.reduce((s,yi,i) => s + Math.abs(yhat[i]-yi)/(Math.abs(yi)+Math.abs(yhat[i])+1e-9), 0)) / y.length;
export const rmse  = (y, yhat) => Math.sqrt(y.reduce((s,yi,i) => s + Math.pow(yi-yhat[i],2), 0) / y.length);
```

## 8. Prisma Schema
```prisma
model ForecastJob {
  id String @id @default(cuid())
  createdAt DateTime @default(now())
  status String  // queued|running|done|failed
  horizon Int
  granularity String  // day|week|month
  models String[]  // ["prophet","nbeats","tft"]
  plan Json · config Json · requestedBy String · note String?
  results ForecastResult[]
}
model ForecastResult {
  id String @id @default(cuid())
  jobId String
  model String · skuId String · windowIndex Int
  metrics Json  // {mape, smape, rmse}
  payload Json  // point_forecast, intervals, components/importance
  createdAt DateTime @default(now())
  ForecastJob ForecastJob @relation(fields: [jobId], references: [id])
  @@index([jobId, model, skuId])
}
```

## 9. Pipeline Config (YAML excerpt)
```yaml
version: 1
defaults:
  granularity: week · horizon: 12 · metrics: [mape, smape, rmse]
  backtest: { train_span: 365d, test_span: 28d, step: 7d, rounds: 6 }
models:
  - prophet: { holidays: "TH,CN", seasonality: { yearly: true, weekly: true } }
  - nbeats:  { stacks: 30, forecast_length: 12 }
  - tft:     { hidden_size: 128, dropout: 0.1 }
selection: { promote_after_wins: 3, window_agg: median }
guardrails: { clamp_min: 0, clamp_max: 99th_percentile }
alerts: { channels: ["email","slack"] }
```

## 10. Server Action (excerpt)
```ts
"use server";
const RunSchema = z.object({
  horizon: z.number().min(1).max(52),
  granularity: z.enum(["day","week","month"]).default("week"),
  models: z.array(z.enum(["prophet","nbeats","tft"])).default(["prophet","nbeats","tft"]),
  plan: z.object({ train_span:z.string(), test_span:z.string(), step:z.string(), rounds:z.number().min(1) }),
  datasetId: z.string(),
  note: z.string().optional()
});
export async function runForecast(input) {
  const args = RunSchema.parse(input);
  const job = await prisma.forecastJob.create({ data: { ...args, status: "queued", requestedBy: "system" } });
  try {
    const data = await loadDataset(args.datasetId);
    const reports = await computeBacktests(data, args);
    const selection = selectChampion(reports);
    await persistReports(job.id, reports, selection);
    await prisma.forecastJob.update({ where:{id:job.id}, data:{ status:"done" } });
    return { jobId: job.id, selection };
  } catch (e) {
    await prisma.forecastJob.update({ where:{id:job.id}, data:{ status:"failed" } });
    throw e;
  }
}
```

## 11. REST (mirror)
`POST /api/forecast/run` → `runForecast(args)` · `GET /api/forecast/result/:id` → stored ForecastResult

## 12. Tests (snippet)
```ts
describe("metrics", () => {
  const y = [10,20,30]; const yhat = [11,19,29];
  it("mape", () => expect(mape(y, yhat)).toBeGreaterThan(0));
  it("smape", () => expect(smape(y, yhat)).toBeGreaterThan(0));
  it("rmse", () => expect(rmse(y, yhat)).toBeGreaterThan(0));
});
```

## 13. Governance & Ops
- **Promotion policy** configurable per cluster; record decisions
- **Override + approvals**: maker/checker (HITL)
- **Audit fields**: `{ configHash, dataHash, codeCommit, approver, timestamp }`
- **SLO**: runtime ≤ X min/1k SKUs; freshness D+1 06:00

## 14. Playbook (how-to)
1. Prepare datasets (SKU, calendar, promo) · 2. Tune Prophet baseline (holidays/seasonality) · 3. Add N-BEATS/TFT challengers (TFT covariates) · 4. Enable monitoring (metric thresholds + drift) · 5. Wire to ERP (champion → procurement/production) · 6. Weekly review (auto-report + HITL)

## 15. Release Checklist
☐ Seed holiday calendars (TH/CN) · ☐ Validate granularity per dataset · ☐ CI vitest+typecheck+lint · ☐ Rate-limit `/api/forecast/*` + auth Server Actions · ☐ Logs/metrics/alerts wired

## References
Prophet (Meta) · N-BEATS (Oreshkin et al. ICLR 2020) · TFT (Lim et al. 2021 IJF) · MAPE/sMAPE/RMSE common time-series metrics
