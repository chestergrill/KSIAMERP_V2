# Prompt Module: PRODUCT_EXPOSURE_FAIRNESS_METRICS

**PROMPT_VERSION:** v1.0\
**MODULE_STATUS:** Reference metric for recommendation analytics
fairness

------------------------------------------------------------------------

## 📘 Module Purpose

This module defines fairness metrics used to evaluate product visibility
distribution in the ERP's recommendation engine.

### 🎯 Objective

To ensure product exposure (visibility via impressions) is **fairly
distributed** across the catalog while maintaining business performance
(e.g., GMV).

------------------------------------------------------------------------

## ⚙️ Metrics Overview

### 1️⃣ Exposure Gini

**Definition:** Measures inequality in impressions per product.\
**Range:** 0--1\
- **0:** Equal visibility across all products\
- **1:** Highly concentrated visibility (few products dominate)

**Formula:** \[ G =
`\frac{\sum_{i=1}^{N}\sum_{j=1}^{N} |imp_i-imp_j|}{2N^2 \cdot \bar{imp}}`{=tex}
\]

**Usage:** - Track fairness in exposure distribution. - Use as
guardrail: e.g., Gini \< 0.7 daily.

**SQL Example:**

``` sql
with imp as (
  select item_id, count(*)::float as imp
  from impressions
  where ts::date = current_date
  group by item_id
), ranked as (
  select item_id, imp,
         row_number() over(order by imp) as r,
         count(*) over() as n,
         avg(imp) over() as imp_avg
  from imp
)
select 1 - (2 * sum((n - r + 0.5) * imp) / (n * sum(imp))) as exposure_gini
from ranked;
```

------------------------------------------------------------------------

### 2️⃣ Catalog Coverage

**Definition:** Percentage of products receiving at least X impressions
during a period T.\
**Formula:** \[ Coverage_X =
`\frac{\#\{i: imp_i \ge X\}}{\#Catalog}`{=tex} \]

**Usage:** - Track how broadly the catalog is shown. - Example:
Coverage(≥5 imp/week) = 62%.

**SQL Example:**

``` sql
with imp as (
  select item_id, count(*) as imp
  from impressions
  where ts >= date_trunc('week', now())
    and ts < date_trunc('week', now()) + interval '7 day'
  group by item_id
),
catalog as (
  select item_id from items where is_recommendable = true
)
select
  100.0 * count(*) filter (where coalesce(imp,0) >= 5) / nullif(count(*),0) as coverage_ge5_pct
from catalog c
left join imp using (item_id);
```

------------------------------------------------------------------------

## 🧭 Implementation Notes

1.  Collect impressions in
    `impressions(item_id, session_id, ts, surface, algo, user_segment)`.
2.  Generate daily/weekly aggregates in
    `metrics_exposure(date, gini, coverage_ge1, ge3, ge5, by_surface, by_algo)`.
3.  Dashboard design:
    -   Gini trend line (daily)
    -   Coverage bar chart (by surface/algo)
4.  Alert rule:
    -   If Gini \> threshold or Coverage \< target → adjust
        diversification weights.

------------------------------------------------------------------------

## 🧩 Integration into Master Prompt

**Add under:** `/docs/prompts/subprompts/analytics_metrics/`\
**Prompt name:** `PRODUCT_EXPOSURE_FAIRNESS_METRICS.md`

**Purpose in Master Prompt:** \> This prompt defines fairness guardrails
for recommendation analytics in ERP systems, balancing GMV optimization
with equitable product visibility.

------------------------------------------------------------------------

## 🔖 Version Log

-   **v1.0:** Initial draft defining Exposure Gini & Catalog Coverage
    formulas, usage, and SQL templates.
