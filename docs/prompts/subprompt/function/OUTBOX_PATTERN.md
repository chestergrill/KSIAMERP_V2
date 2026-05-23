# Transactional Outbox --- Reliable Event Publishing in ERP/IoT Systems

## 🎯 Objective

Implement the **Transactional Outbox pattern** to ensure reliable and
consistent event publishing between the ERP database and message brokers
(Kafka, RabbitMQ, etc.), achieving **atomic writes** and preventing
event loss or duplication.

------------------------------------------------------------------------

## 🧩 Concept Overview

**Outbox** is a mechanism that records domain events in a dedicated
database table (`outbox`) as part of the same transaction as the main
business operation.\
A background process (Outbox Relay/Processor) then asynchronously
publishes these events to the message bus.

This guarantees that **if the business data is committed, the event is
recorded**, even if the broker or network fails temporarily.

------------------------------------------------------------------------

## ⚙️ Architecture Pattern

``` mermaid
graph TD
  A[ERP Service] -->|1. Write DB + Outbox| B[(Database)]
  B -->|2. Outbox Processor polls unsent events| C[Event Bus (Kafka/RabbitMQ)]
  C -->|3. Notify downstream services| D[Consumers / Analytics / AI Engine]
```

------------------------------------------------------------------------

## 🧠 Implementation Steps

1.  **Create `outbox` table** with fields:

    -   `id` (UUID)
    -   `aggregate_type`, `aggregate_id`
    -   `event_type`
    -   `payload` (JSON)
    -   `occurred_at`, `published_at` (nullable)
    -   `dedup_key` (for idempotency)

2.  **During business transaction**:

    ``` sql
    BEGIN;
    INSERT INTO orders (...);
    INSERT INTO outbox (event_type, payload, occurred_at) VALUES (...);
    COMMIT;
    ```

3.  **Outbox Processor (Relay)**:

    -   Poll `outbox` for unsent events
    -   Publish message to Kafka / RabbitMQ
    -   Update `published_at` timestamp
    -   Implement retry with backoff (e.g., Full Jitter)

4.  **Ensure Idempotency**:

    -   Use `dedup_key` or unique index in consumer DB
    -   Consumers handle duplicates gracefully

5.  **Integrate Security Layer** (for IoT scenarios):

    -   Use **mTLS** for all device--edge--cloud communication
    -   Manage certificate rotation and revocation
    -   Implement policy-based access control (SPIFFE / OPA)

------------------------------------------------------------------------

## 🔁 Example (TypeScript + Prisma + Kafka)

``` ts
await prisma.$transaction(async (tx) => {
  await tx.order.update({ where:{id}, data:{ status:'CONFIRMED' } });
  await tx.outbox.create({
    data:{
      id: crypto.randomUUID(),
      event_type: 'OrderConfirmed',
      aggregate_type: 'Order',
      aggregate_id: id,
      dedup_key: `order:${id}:v${version}`,
      payload: JSON.stringify({ id, status:'CONFIRMED' }),
      occurred_at: new Date()
    }
  });
});
```

Relay service example:

``` ts
for (;;) {
  const rows = await prisma.outbox.findMany({ where:{ published_at: null }, take:100 });
  for (const ev of rows) {
    await kafkaTxn(async (producer) => {
      await producer.send({
        topic: 'order.events',
        messages: [{ key: ev.aggregate_id, value: ev.payload }]
      });
    });
    await prisma.outbox.update({ where:{ id: ev.id }, data:{ published_at: new Date() } });
  }
  await sleep(300);
}
```

------------------------------------------------------------------------

## ✅ Checklist for Production Readiness

-   [ ] Outbox table created with proper indexing\
-   [ ] Relay service with retry & dead-letter handling\
-   [ ] Kafka idempotent producer enabled (EOS)\
-   [ ] mTLS and cert rotation setup between devices and edge/cloud\
-   [ ] End-to-end tests for crash recovery & duplicates

------------------------------------------------------------------------

## 📘 Notes

-   Outbox ensures **at-least-once delivery**; combine with idempotent
    consumers to achieve effective **exactly-once behavior**.
-   Regularly archive or purge old outbox entries to prevent table
    bloat.
-   Trace events with correlation IDs for observability (device → edge →
    cloud).

------------------------------------------------------------------------

**Prompt Tag:** `OUTBOX_PATTERN`\
**Phase:** P2 (ERP ↔ IoT Integration Layer)\
**Version:** v1.0
