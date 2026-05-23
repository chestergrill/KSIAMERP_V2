# 🧭 Rendering Strategy (Next.js App Router)
**Version:** v1.0 — 2025-10-13  
**Module:** Rendering Strategy  
**Purpose:** กำหนดมาตรฐานการเลือกใช้ SSG / SSR / ISR เพื่อให้ระบบ ERP และเว็บไซต์ภายนอกของลูกค้าเรนเดอร์ได้ถูกต้องตามบริบทของข้อมูล, ประสิทธิภาพ, และระดับการเข้าถึง (public/protected)

---

## 🔧 ข้อกำหนดหลัก

### 1. การแบ่งกลุ่มเพจ
- `(marketing)` → Public Pages → ใช้ **SSG หรือ ISR**
- `(auth)` → Authentication Pages → ใช้ **SSR**
- `(app)` → Protected Pages → ใช้ **SSR หรือ Partial ISR**

### 2. กฎการเลือก Rendering Mode
| Mode | ใช้เมื่อ | ตัวอย่างเพจ | คำสั่งที่ใช้ |
|------|-----------|--------------|---------------|
| **SSG** | ไม่มี personalization หรือ session | `/`, `/about`, `/products` | — |
| **ISR** | Public page ที่อัปเดตเป็นช่วง ๆ | `/blog/[slug]`, `/products/[sku]` | `export const revalidate = <seconds>` |
| **SSR** | ต้องตรวจสอบสิทธิ์ผู้ใช้ | `/auth/login`, `/app/dashboard` | `export const dynamic = "force-dynamic"` |

### 3. Cache Policy
| ประเภท | คำสั่ง | การแคช |
|---------|---------|---------|
| SSR | `cache: "no-store"` | ไม่มีแคช |
| ISR | `next: { revalidate: N }` | แคชตามช่วงเวลา |
| SSG | — | Static build |
| CDN Assets | Cache 1 ปี (ใช้ hash) | — |

### 4. Directory Convention
```
app/
 ├─ (marketing)/ → SSG / ISR
 ├─ (auth)/ → SSR
 ├─ (app)/ → SSR / Partial ISR
 ├─ api/ → Server Actions / REST endpoints
 └─ layout.tsx
```

### 5. Server Action Integration
| ประเภท | Cache Policy |
|----------|----------------|
| Mutations | SSR only (`no-store`) |
| Read-only | ISR หรือ SSG (`revalidate`) |
| Authenticated | ใช้ผ่าน middleware ตรวจ session |

### 6. Phase Plan
| Phase | Scope | Rendering | Objective |
|--------|--------|------------|------------|
| P1 | Marketing + Blog | SSG + ISR | โหลดเร็ว + SEO |
| P2 | Authentication | SSR | ปลอดภัย |
| P3 | Dashboard / ERP | SSR + Partial ISR | ข้อมูลสด |
| P4 | CDN Optimization | Mixed | ลดโหลดระบบ |

### 7. Checklist
- [ ] Default = SSG
- [ ] Dynamic เฉพาะหน้า auth / protected
- [ ] แยก public/private routes
- [ ] กำหนด revalidate ชัดเจนทุกหน้า ISR
- [ ] CDN เปิด cache assets 1 ปี

---

## 📘 ตัวอย่างโค้ด

```tsx
// (marketing)/blog/[slug]/page.tsx
export const revalidate = 3600;
export default async function BlogPost({ params }) {
  const data = await fetch(`${process.env.API}/blog/${params.slug}`, { next: { revalidate: 3600 } });
  return <BlogPostView data={await data.json()} />;
}

// (app)/dashboard/page.tsx
export const dynamic = "force-dynamic";
export default async function Dashboard() {
  const session = await getSession();
  const data = await fetch(`${process.env.API}/dashboard/${session.user.id}`, { cache: "no-store" });
  return <DashboardView data={await data.json()} />;
}
```

---

## 🧩 การเชื่อมกับสถาปัตยกรรม Hexagonal

| Layer | Adapter | Rendering Interaction |
|--------|----------|----------------|
| `lib/actions` | Server Actions | SSR / ISR |
| `lib/stores` | Client Hydration | หลัง SSR |
| `server` | Middleware / Auth | ใช้ใน SSR Routes |
| `service` | External Adapter | ใช้ใน ISR Prebuild |
| `database` | Prisma / Mongo | ใช้ในทุกโหมด |

---

## 📁 การบันทึกไฟล์
> บันทึกเป็น `docs/prompts/subprompts/RENDERING_STRATEGY.th.md`  
> และอ้างอิงใน master prompt ภายใต้หัวข้อ “Frontend Rendering Policy”
