PROMPT_ID: workspace_ui.en
VERSION: v0.1.0
STOP_AT_STAGE: 0

SCOPE
- Design the Workspace Hub (post-login landing) with role-aware widgets and quick links.
- Support widget resize/reorder plus responsive behaviour on desktop/tablet/mobile.

PREREQUISITES
- Route: `/workspace`
- Consume navigation permissions from `resolveNavigation(session.role)` and expand into modular widgets.
- Draft the widget registry contract (`packages/domain/workspace/widgets.ts`) for future stages.

Stage 0 (STOP_AT_STAGE = 0)
0. Analyse user journeys, sketch the grid layout/widgets, and log findings in WORKLOG with a short RFC and relevant artefacts.

**STOP HERE**
