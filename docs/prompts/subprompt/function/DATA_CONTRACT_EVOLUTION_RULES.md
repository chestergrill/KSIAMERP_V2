# 🧩 SUBPROMPT: DATA_CONTRACT_EVOLUTION_RULES

**PROMPT_VERSION:** v1.0 (2025-10-13)\
**Status:** Active \| Core ERP Architecture Guideline

## 🧠 วัตถุประสงค์

กำหนดกติกาและมาตรฐานการจัดการ "Data Contract" ระหว่างโมดูล ERP/AI
ให้รองรับการเติบโตของระบบ โดยไม่ทำให้บริการอื่นล่ม หรือเกิด
incompatibility เมื่อมีการเปลี่ยน schema หรือ API

------------------------------------------------------------------------

### 1️⃣ กรอบแนวคิดหลัก

1.  ใช้หลัก **Semantic Versioning (MAJOR.MINOR.PATCH)** สำหรับทุก
    schema, API, และ event message
    -   เปลี่ยนแบบ breaking → เพิ่ม MAJOR\
    -   เพิ่มฟีเจอร์โดยยัง backward compatible → เพิ่ม MINOR\
    -   แก้ไขเล็กน้อย → PATCH
2.  บังคับใช้ **Compatibility Policy**:
    -   **BACKWARD_COMPATIBLE** สำหรับ service ที่มี consumer หลายราย\
    -   **FULL_COMPATIBLE** เฉพาะ data model กลางที่ใช้ในหลายระบบ\
    -   **FORWARD_COMPATIBLE** สำหรับ event schema ที่ต้องรองรับ replay
3.  ตั้ง **Schema Registry** กลาง (เช่น JSON Schema / Avro)
    -   เก็บ version ทุกครั้งที่มีการเปลี่ยน\
    -   ตรวจสอบความเข้ากันได้ก่อน deploy\
    -   ผูก CI/CD ให้ fail หาก breaking change โดยไม่ bump MAJOR
4.  บังคับใช้ **Contract Testing**
    -   ใช้ **Consumer-Driven Contract (Pact)** ระหว่างโมดูล\
    -   ใช้ **Ajv หรือ JSON Schema Validator** สำหรับ REST และ GraphQL\
    -   เพิ่ม test ใน pipeline: `npm run test:contract`
5.  จัดทำ **Compatibility Matrix**
    -   แสดงว่า service ไหนรองรับ schema version ใด\
    -   บังคับให้ producer/service แจ้ง Deprecation Schedule
6.  รวมสคีมาแบบ DRY
    -   ใช้ JSON Schema กลางใน `contracts/`\
    -   ให้ทั้ง OpenAPI และ AsyncAPI อ้างอิง
7.  **Observability**
    -   ใส่ schema version ในทุก payload\
    -   มี metric monitor error rate ต่อ schema version

------------------------------------------------------------------------

### 2️⃣ Directory และ Workflow มาตรฐาน

    /contracts/
      ├── sales/
      │   ├── invoice.v1.json
      │   └── invoice.v2.json
      ├── inventory/
      │   └── stock_event.avsc
      ├── shared/
      │   └── money.schema.json
    /test/contracts/
      ├── pact/
      └── ajv/
    .github/workflows/
      └── validate-contract.yml

> เพิ่มเติมสำหรับโปรเจ็กต์นี้:

```
docs/contracts/
  compatibility-matrix.md
  CHANGELOG.template.md
docs/schemas/
  *.schema.json (event/api)
```

------------------------------------------------------------------------

### 3️⃣ Policy สำหรับการอัปเดตสัญญา

-   ห้ามลบ field หรือเปลี่ยน type เดิมโดยไม่ bump MAJOR\
-   การเพิ่ม field ใหม่ต้องตั้งค่า default หรือ optional\
-   ทุกการเปลี่ยนต้องแนบ `CHANGELOG.md`\
-   ต้องผ่าน contract test ก่อน merge

### 3.1 Enforcement (ตัวอย่างเชิงปฏิบัติการ)

- PR ที่แก้ไขสคีมาต้องแนบรายการผลกระทบ + อัปเดต `docs/contracts/compatibility-matrix.md`
- ถ้าพบ breaking change → ต้อง bump MAJOR และอัปเดต CHANGELOG ตามแม่แบบ `docs/contracts/CHANGELOG.template.md`

------------------------------------------------------------------------

### 4️⃣ ตัวอย่าง workflow (GitHub Actions)

``` yaml
name: Validate Contracts
on: [pull_request]
jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm ci
      - name: Validate JSON Schemas (sample)
        run: |
          node -e "require('fs').accessSync('docs/schemas',fs.constants.F_OK)"
      - name: Check Compatibility Matrix exists
        run: test -f docs/contracts/compatibility-matrix.md
      - name: Contract tests (placeholder)
        run: echo "Run pact/ajv validators here" && exit 0
```

------------------------------------------------------------------------

### 5️⃣ ตัวอย่าง commit message

    feat(contract): add new optional field `discountRate` to invoice.v2
    BREAKING CHANGE: removed deprecated `rebate` field → bump major version

------------------------------------------------------------------------

### 6️⃣ ข้อดีที่คาดหวัง

✅ ลดความเสี่ยงระบบพังเมื่อ service อัปเดต\
✅ ทุกทีมเข้าใจและยึดสัญญาเดียวกัน\
✅ ปรับปรุง schema ได้โดยไม่หยุดระบบ\
✅ Audit & trace ได้ว่าการเปลี่ยน schema กระทบใครบ้าง

------------------------------------------------------------------------

### 📘 อ้างอิง

Avro Compatibility Guide, Pactflow, OpenAPI, JSON Schema, AsyncAPI,
Confluent Schema Registry

------------------------------------------------------------------------

### 🪜 Checklist สำหรับ Dev Team

-   [ ] ตั้ง Schema Registry ใน DevContainer\
-   [ ] เขียน Ajv validator สำหรับทุกโมดูล\
-   [ ] เพิ่ม Pact test ระหว่าง ERP modules\
-   [ ] กำหนด Compatibility Matrix ใน docs/\
-   [ ] บันทึกทุก schema change ใน CHANGELOG

### 🔧 ตัวอย่างโค้ด (Ajv — แนวคิด)

```ts
// สมมติว่ามีไฟล์ docs/schemas/outbox_event.schema.json
import Ajv from 'ajv';
import schema from '../../docs/schemas/outbox_event.schema.json';

const ajv = new Ajv({ allErrors: true });
const validate = ajv.compile(schema);
const ok = validate(samplePayload);
if (!ok) throw new Error(JSON.stringify(validate.errors));
```
