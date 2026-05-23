# Next.js `x-middleware-subrequest` CVE-2025-29927 — Defense-in-Depth

**Goal**: ปิดช่องโหว่ middleware-bypass ด้วย `x-middleware-subrequest` + ป้องกันรอง (header spoofing, cache poisoning, DoS, auth drift) + ทดสอบอัตโนมัติ

## 1. Version Floor (CI guard)
- Next.js minimum: **12.3.5 / 13.5.9 / 14.2.25 / 15.2.3**
- `package.json` `engines` / `resolutions` / `pnpm.overrides` → fail build ถ้าต่ำกว่า
- Dep scan + SBOM → PR alert ถ้า downgrade หรือเวอร์ชันเสี่ยง

## 2. Strip Internal Headers (Edge/WAF/Proxy)
ลบ headers ก่อนถึงแอป: `x-middleware-subrequest` · `x-invoke-path` · `x-vercel-*` · `x-forwarded-*` (allow-list เฉพาะที่ใช้) · `cf-*` (ถ้าไม่จำเป็น)

**nginx**:
```nginx
map $http_x_middleware_subrequest $block_mid { default 1; }
server {
  location / {
    proxy_set_header x-middleware-subrequest "";
    proxy_set_header x-invoke-path "";
    more_clear_headers "x-vercel-*" "cf-*";
    proxy_pass http://app;
  }
}
```

**Caddy**:
```caddy
:80 {
  reverse_proxy app:3000 {
    header_down -x-middleware-subrequest
    header_down -x-invoke-path
    header_down -x-vercel-*
  }
}
```

**Cloudflare Worker / Edge**:
```js
const REMOVE = ['x-middleware-subrequest', 'x-invoke-path'];
const req = new Request(event.request);
REMOVE.forEach(h => req.headers.delete(h));
```

## 3. App-Level Block (middleware.ts)
```ts
// src/middleware.ts (defense-in-depth — Edge already stripped, แต่ block ซ้ำกัน reverse-proxy bypass)
export function middleware(req: NextRequest) {
  if (req.headers.get('x-middleware-subrequest')) {
    return new NextResponse('Forbidden', { status: 403 });
  }
  // ... normal middleware logic
}
```

## 4. Re-auth at Handler (no trust in middleware alone)
```ts
// src/app/api/protected/route.ts
export async function GET(req: Request) {
  // ห้ามพึ่ง middleware-only — handler ต้องเรียก requireAuth() อีกครั้ง
  const session = await requireAuth(req);
  if (!session) return new Response('Unauthorized', { status: 401 });
  // ... business logic
}
```

## 5. Cache Hardening
- Protected routes → `Cache-Control: no-store` + `Vary: Cookie, Authorization`
- ห้าม shared cache (CDN) เก็บ response ของ authenticated path
- ตรวจ `set-cookie` ใน proxy log ว่าไม่ leak ผ่าน cache

## 6. E2E "Forged Header" Test
```ts
// tests/e2e/security/forged-header.spec.ts
test('forged x-middleware-subrequest is rejected', async ({ request }) => {
  const res = await request.get('/admin/users', {
    headers: { 'x-middleware-subrequest': 'pages/_middleware' }
  });
  expect([401, 403]).toContain(res.status());
});
```

## 7. CI Workflow
- Label: `security` หรือ `security-e2e` → trigger `.github/workflows/security-e2e.yml`
- Run Playwright spec ใน `tests/e2e/security/**`
- Upload HTML report เป็น artifact + screenshot
- ✅ Block merge ถ้า forged-header test fail

## 8. Acceptance
☐ Next.js version ≥ minimum + CI guard กัน downgrade · ☐ Proxy/WAF strip target headers (มี log หลักฐาน) · ☐ Middleware app block header (defense-in-depth) · ☐ Handler มี `requireAuth()` ซ้ำ (ไม่พึ่ง middleware เพียงอย่างเดียว) · ☐ Protected route `no-store` + `Vary` · ☐ E2E forged-header test pass (401/403)

## 9. References
- CVE-2025-29927 Next.js advisory
- OWASP ASVS V14 (Configuration)
- [MASTER §11.7](../../MASTER_PROMPT.th.md#sec-11) (project-level enforcement)
