# FORECAST_CP_GUARD — Master Prompt Extension (v1.0.0)
**Purpose:** Add a Change‑Point Guard layer to stabilize real‑time forecasts during end‑of‑month spikes and regime shifts (promotions, season changes, channel swaps).  
**Applies to:** ERP/AI forecasting pipeline (selector + retraining), real‑time & batch.

---

## 1) Objective
Design a lightweight, pluggable layer **before model selection** that:
- Detects structural breaks (change points) online or in mini-batch.
- Auto-switches to short-window, high-reactivity config and **simple models** (ARIMA/ETS/Prophet/XGB‑Lag) when triggered.
- Reverts to normal regime once stability is observed.

---

## 2) Inputs (explicit)
- `series_id` (item-store or item-region key)
- `y[t]` recent observations (timestamped)
- Optional covariates: promotion flags, holiday, price, stockouts
- Business SLAs: `max_switch_latency_min`, `target_WAPE`, `critical_levels` (e.g., item-store)

---

## 3) Detector Options
- **BOCPD** (Bayesian Online Change Point Detection) with hazard `1/H`, `min_segment`
- **E‑Divisive** (batch/mini-batch, nonparametric) with `min_size`, `alpha`
- **Z‑Score Residual Spike** as cheap prefilter (median absolute deviation over rolling window)

**Trigger rule (default):**
- BOCPD: `p_change > 0.8` for ≥ 3 ticks  
- OR E‑Divisive: `p_value < 0.05` and segment length ≥ `min_size`  
- Debounce: require gap ≥ `cooldown_ticks` since last trigger

**Stability rule (exit):**
- BOCPD: `p_change < 0.2` for ≥ 7 ticks **AND** `WAPE_7d < target_WAPE`

---

## 4) Actions on Trigger
1. **Shorten window:** normal `N`→`N_short` (e.g., 90→21 days)
2. **Re‑weight residuals:** exponential decay `lambda ∈ [0.7, 0.9]`
3. **Selector constraint:** allow only `{ARIMA, ETS, Prophet, XGB_LAG}`
4. **Horizon clamp:** reduce horizon to `H_clamp` (e.g., 7–14) if SLA permits
5. **Safety bias:** cap negative bias on safety stock (e.g., `p90` uplift during fallback)

**Exit (Revert to Normal):**
- Restore `N`, residual weights `uniform`, re‑enable deep models

---

## 5) Policy (YAML Contract)
```yaml
feature_flag: FORECAST_CP_GUARD
detector:
  type: BOCPD            # BOCPD | EDIV | ZSPIKE
  hazard: 0.02           # ~1/50
  min_segment: 7
  trigger_prob: 0.8
  trigger_ticks: 3
  cooldown_ticks: 5
  exit_prob: 0.2
  exit_ticks: 7
  alpha: 0.05            # for EDIV
fallback:
  models: [ARIMA, ETS, Prophet, XGB_LAG]
  window_days: 14
  horizon_clamp: 14
  residual_weighting: exp_decay
  lambda: 0.85
  safety_stock_uplift: p90
revert:
  require_wape7d_below_target: true
  wape_target: 0.25
  min_stability_days: 7
telemetry:
  emit_events: true
  webhook_on_switch: true
  audit_fields: [series_id, ts, reason, params, pre_mape7d, post_mape7d]
guardrails:
  max_fallback_ratio_month: 0.2    # ≤20% time in fallback
  max_switch_latency_min: 5
```

---

## 6) Pseudocode (Adapter placed **before** selector)
```pseudo
signal = detector.update(y_t)

if signal.triggered:
  cfg.window = SHORT
  cfg.residual_weights = EXP_DECAY(lambda=0.85)
  cfg.horizon = H_CLAMP
  selector.allow = {ARIMA, ETS, Prophet, XGB_LAG}
  notify("cp_guard.switch_on", context)

elif signal.stable:
  cfg.window = NORMAL
  cfg.residual_weights = UNIFORM
  cfg.horizon = H_NORMAL
  selector.allow = {ALL}
  notify("cp_guard.switch_off", context)

model = selector.fit_predict(cfg)
```

---

## 7) Acceptance Criteria
- **Detection latency:** ≤ `max_switch_latency_min`
- **During shocks:** WAPE_7d improves vs. baseline by ≥ X%
- **Bias:** signed error within ±Y% under fallback
- **Ops:** ≤ 20% monthly time in fallback; zero silent failures (audit trail exists)

---

## 8) Monitoring & Alerts
- Dash KPIs: `%fallback_time`, `WAPE_7/14`, `Bias`, `Stockout/Overstock`
- Alerts: on switch ON/OFF, on guardrail breach, on detector flapping

---

## 9) Rollout Plan
- Stage 1: Shadow mode (emit signals, do not switch) on 10% series
- Stage 2: Switch-on for **critical_levels** (top demand, top margin)
- Stage 3: Org-wide enable with per‑domain thresholds

---

## 10) Notes for Integration (Hexagonal / Next.js)
- Implement as **Port**: `ChangePointPort` with adapters for BOCPD/EDIV
- Config via `policy.yaml`; hot‑reloadable Feature Flag `FORECAST_CP_GUARD`
- Expose `/forecast/cp_guard/status` for Ops UI
- Log audit to `forecast_audit` table (series_id, ts, action, params, metrics)

---

## 11) Quick Defaults (ready-to-run)
- `BOCPD hazard = 1/50`, `min_segment=7`
- `trigger: prob>0.8 for 3 ticks`, `cooldown=5`
- `fallback: window=14d, lambda=0.85, models=[ARIMA, ETS, Prophet, XGB_LAG]`
- `stability exit: prob<0.2 for 7 ticks AND WAPE7d < target`

---

## 12) Test Matrix (must pass before GA)
- Synthetic regime shift (level/variance/season break)
- End‑of‑month spike & promo spike
- Data latency/missing ticks
- Cold‑start short series
- Detector flapping scenario (debounce works)
```

---

## 13) Prompt Usage (to an AI assistant / codegen)
> **Instruction:** Implement the `FORECAST_CP_GUARD` layer as specified above.  
> **Deliverables:** (1) `policy.yaml` with defaults, (2) Adapter library for detectors, (3) Selector hook to enforce fallback allow‑list, (4) Telemetry+webhook, (5) Unit tests for detector rules & debouncing, (6) Docs with runbook.  
> **Constraints:** Hexagonal architecture, dev‑container compatible, no changes to domain core.
```

---

## 14) Changelog
- v1.0.0 — Initial prompt with BOCPD/EDiv, policy schema, hooks, tests.
