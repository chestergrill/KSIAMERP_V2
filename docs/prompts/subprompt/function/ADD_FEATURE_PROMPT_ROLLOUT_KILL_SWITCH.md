# 📦 FEATURE_ROLLOUT_AND_KILL_SWITCH

## Version

-   v1 --- 2025-10-19 สร้างครั้งแรก

------------------------------------------------------------------------

## 1. Feature Overview

-   **ชื่อฟีเจอร์:** Feature-Flag Rollout & Kill-Switch\
-   **วัตถุประสงค์:** เพื่อเปิดฟีเจอร์ใหม่ให้ผู้ใช้แบบค่อยเป็นค่อยไป
    (Progressive Rollout) และสามารถปิดได้ทันทีเมื่อเกิดเหตุขัดข้อง\
-   **โมดูลที่เกี่ยวข้อง:** `lib/security/featureFlag.ts`,
    `service/deploy/`, `app/settings/rollout`

------------------------------------------------------------------------

## 2. Functional Requirements

  -----------------------------------------------------------------------
  หมวด                   รายละเอียด
  ---------------------- ------------------------------------------------
  **Input**              environment, rolloutGroup, percentage

  **Process**            ตรวจค่า flag → ตัดสินใจ render หรือ block
                         endpoint

  **Output**             boolean / redirect / logging event

  **Dependencies**       Redis / DB / Config / Telemetry

  **Fallback / Error     ปิดฟีเจอร์อัตโนมัติเมื่อ error rate \> threshold
  Handling**             
  -----------------------------------------------------------------------

------------------------------------------------------------------------

## 3. Integration Pattern

-   **Port & Adapter:**
    -   Port: `FeatureControlPort`\
    -   Adapter: `FeatureFlagAdapter`\
-   **Server Action / API:**
    -   `/api/feature/toggle`\
    -   `/server/feature/getStatus`
-   **UI Binding:**
    -   `FeatureToggleSwitch` component ในหน้า Admin → System Settings

------------------------------------------------------------------------

## 4. Test & Rollout Plan

-   [ ] Unit Test สำหรับ logic flag\
-   [ ] Integration Test กับ REST/Server Actions\
-   [ ] Canary rollout 10% → 50% → 100%\
-   [ ] Kill-switch ตรวจ metric → ปิดอัตโนมัติ\
-   [ ] Logging & Analytics → ตรวจ SRM anomaly

------------------------------------------------------------------------

## 5. Monitoring Metrics

  Metric            Threshold   Action
  ----------------- ----------- ---------------------
  Error Rate        \>2%        ปิดฟีเจอร์อัตโนมัติ
  p95 Latency       \>500ms     เตือนใน log
  Conversion Drop   \>5%        rollback version

------------------------------------------------------------------------

## 6. Prompt Integration (สำหรับ Master Prompt)

    📦 FEATURE_ROLLOUT_AND_KILL_SWITCH
    เพิ่มฟีเจอร์ “Feature-Flag Rollout & Kill-Switch” เพื่อควบคุมการเปิดใช้งานและหยุดฟีเจอร์ได้ทันทีเมื่อพบปัญหา  
    โครงสร้างไฟล์:  
    - lib/security/featureFlag.ts  
    - service/deploy/  
    - app/settings/rollout  
    รวม test + rollout + metric monitoring พร้อม kill-switch auto disable  

------------------------------------------------------------------------

## 7. Notes & Next Steps

-   [ ] เพิ่มใน `module-list.md`\
-   [ ] อัปเดต `docs/prompts/subprompts/feature_flag_rollout.md`\
-   [ ] Sync กับ CI/CD pipeline
