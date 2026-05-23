# Prompt Module: Liquid Glass Accessible Theme

**Version:** v1.0  
**Category:** UI/UX Theme Design  
**Module:** THEME_LIQUID_GLASS_ACCESSIBLE  

---

## Objective
สร้างธีม “Liquid Glass” ที่มีความโปร่งใส (blur + glass effect) แต่ยังคงผ่านเกณฑ์การเข้าถึง (WCAG 2.2 AA) ทั้งในโหมดพื้นหลังสว่างและมืด รวมถึงรองรับผู้ใช้ที่ตั้งค่า *prefers-reduced-transparency*

---

## Prompt Definition

> **Prompt name:** THEME_LIQUID_GLASS_ACCESSIBLE  
> **Type:** UI Theme / Frontend Visual Spec  
> **Applies to:** ERP AppBar, Sidebar, Card, Form, Buttons, Tables  
> **Deliverables:** HTML / CSS / Next.js Component-ready

### Prompt Template
```
Design an accessible Liquid Glass UI theme for ERP system with the following rules:
1. Maintain backdrop blur and semi-transparent glass effect.
2. Ensure text contrast ratio ≥ 4.5:1 for normal text and ≥ 3:1 for large/bold text (WCAG 2.2 AA).
3. Use overlay + inner shadow to increase perceived contrast without losing glass transparency.
4. Define CSS variables for key tokens:
   - --glass-overlay
   - --glass-inner-shadow
   - --blur-strength
   - --txt, --txt-muted, --txt-on-dark
   - --primary, --ring, --focus
5. Support media query: `prefers-reduced-transparency` → disable blur, use opaque background.
6. Include focus states (outline 3px auto or color `--focus`).
7. Provide responsive AppBar, left menu, cards, and form controls.
8. Include Thai localization text for example UI.
9. Validate using WCAG AA criteria (4.5:1 contrast ratio).

Deliver output as standalone HTML demo showing accessible glass theme layout with cards, buttons, and forms.
```

---

## Example Output
See demo file: `liquid-glass-accessible.html`  
✅ Includes AppBar, Left Menu, Cards, Buttons, Forms, Responsive Layout, and WCAG AA compliant contrasts.

---

## References
- WCAG 2.2 — Contrast Minimum (SC 1.4.3) and Non-text Contrast (SC 1.4.11)  
- Media Queries Level 5 — `prefers-reduced-transparency`
- Design Token Guidelines (W3C Design Tokens Community Group)

---

## Change History
| Version | Date | Summary |
|----------|------|----------|
| v1.0 | 2025-10-19 | Initial release with overlay + inner-shadow glass tokens and HTML demo |
