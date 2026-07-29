import CoreGraphics
import Foundation

// Fixture book two: a software manual. Code-and-diagram heavy, sans body,
// numbered sub-headings the importer can key on, and a reference appendix.

enum RuntimeManual {
    static let doc = Doc(
        title: "The Ferrite Runtime",
        author: "Nadia Okonkwo and the Ferrite Core Team",
        subtitle: "Architecture and Operations Guide, Release 4.2",
        fileName: "02-ferrite-runtime-technical",
        theme: .technical,
        coverArt: nil,
        chapters: [
            executionModel,
            submission,
            leases,
            scheduling,
            operations,
            reference,
        ]
    )

    // MARK: - 1

    static let executionModel = Chapter(
        title: "1. The Execution Model",
        runningTitle: "The Execution Model",
        blocks: [
            .epigraph("A queue is a promise that work will happen later. A runtime is the part that has to keep it.",
                      attribution: "Ferrite design note 001, 2021"),

            .paragraph("""
            Ferrite is a durable job runtime: you hand it a unit of work, it hands you an \
            identifier, and from that moment it is Ferrite's problem until the work either \
            succeeds or exhausts its attempts. That sentence is short and the consequences are \
            not. Durability means the job survives the process that submitted it, the node that \
            accepted it, and the worker that was halfway through running it when someone pulled \
            a rack. Everything in this manual is downstream of that one commitment.
            """, dropCap: true),

            .paragraph("""
            The runtime is deliberately small. There are three moving parts---a **journal** that \
            records every state transition, a **scheduler** that decides which job a worker gets \
            next, and a **lease** protocol that keeps two workers from running the same job at \
            the same time. Everything else in the distribution is tooling around those three. If \
            you understand the lease you understand about seventy per cent of Ferrite's \
            behaviour under failure, which is why Chapter 3 is the longest chapter in the book.
            """),

            .heading(level: 1, text: "1.1 Jobs, queues, and workers"),

            .paragraph("""
            A *job* is an immutable payload plus a small envelope of scheduling metadata: the \
            queue it belongs to, a priority, an attempt counter, an optional `not_before` \
            timestamp, and an optional idempotency key. Ferrite never interprets the payload. It \
            is a byte string as far as the runtime is concerned, capped by default at 256 KiB \
            [^The cap is `submit.max_payload_bytes`. Raising it above 1 MiB is supported but not \
            recommended; put large bodies in object storage and enqueue the key instead.] and \
            written verbatim to the journal.
            """, indent: false),

            .paragraph("""
            A *queue* is a name, not a resource. Queues are created implicitly on first \
            submission and cost nothing when empty; a deployment with forty thousand of them is \
            unremarkable. Fairness, rate limits and concurrency ceilings are all attached to the \
            queue name, which is how you get isolation without provisioning anything.
            """),

            .paragraph("""
            A *worker* is any process holding a client connection that calls `acquire`. Workers \
            are not registered, not named in configuration, and not health-checked by the \
            scheduler. They appear, take leases, and disappear. A worker that vanishes is \
            indistinguishable from a worker that is merely slow until its lease expires, and \
            Ferrite treats those two cases identically on purpose.
            """),

            .figure(.layers(rows: [
                ["Client SDK", "ferritectl", "HTTP gateway"],
                ["Scheduler (dispatch, fairness, backoff)", "Lease reaper"],
                ["Journal (segmented WAL)", "Index (state, not_before, priority)"],
            ]), number: "Figure 1.1",
                 caption: "The three tiers. Only the journal is durable; the index is a materialised view that can be rebuilt from segments in roughly 40 seconds per million jobs."),

            .heading(level: 1, text: "1.2 The lifecycle"),

            .paragraph("""
            Every job walks the same five-state path. There is no user-extensible state machine \
            and there will not be one---the closed set is what lets the reaper reason about a job \
            it has never seen before.
            """, indent: false),

            .code("""
            // ferrite-core/src/state.rs
            // The canonical job lifecycle. Every transition is appended to the
            // journal before it becomes visible to any reader.
            #[derive(Clone, Copy, PartialEq, Eq, Debug)]
            pub enum State {
                Ready,      // eligible for lease acquisition
                Leased,     // held by exactly one worker until lease_expiry
                Succeeded,  // terminal; payload retained for retention_days
                Failed,     // terminal once attempts == max_attempts
                Parked,     // terminal-ish; requires operator intervention
            }

            impl State {
                /// Terminal states are never re-leased, even by a replayed journal.
                pub fn is_terminal(self) -> bool {
                    matches!(self, State::Succeeded | State::Failed)
                }
            }
            """, language: "rust", caption: "Listing 1.1 - The closed state set, from ferrite-core."),

            .paragraph("""
            `Parked` is the escape hatch. A job lands there when it trips a poison-pill detector, \
            when its payload fails to decode against a schema the queue declares, or when an \
            operator parks it by hand during an incident. Parked jobs are invisible to dispatch \
            and count against nothing; they sit until someone requeues or deletes them.
            """),

            .figure(.flow(steps: [
                "submit(spec)",
                "journal append: Ready",
                "dispatch selects candidate",
                "lease granted, TTL starts",
                "worker runs handler",
                "complete / fail / expire",
            ], branches: [2: "not_before in future: sleep", 5: "fail: backoff, back to Ready"]),
                    number: "Figure 1.2",
                    caption: "The happy path with its two common detours. Expiry and explicit failure converge on the same backoff calculation."),

            .heading(level: 1, text: "1.3 What Ferrite does not do"),

            .paragraph("""
            Being explicit about the negative space saves a lot of disappointment later.
            """, indent: false),

            .bullets([
                "**No workflow engine.** There are no DAGs, no fan-out/fan-in primitives, no step functions. A job may enqueue other jobs; that is the whole composition story.",
                "**No cross-job transactions.** Two jobs completing is two journal writes. If you need them atomic, make them one job.",
                "**No exactly-once delivery.** Ferrite guarantees at-least-once delivery with a fencing token that makes effectively-once achievable in the handler. Chapter 3 explains the difference and why the distinction matters.",
                "**No payload search.** The index carries state, queue, priority and timestamps. If you want to find jobs by a field inside the payload, project that field into a tag at submission time.",
                "**No scheduling beyond `not_before`.** Cron-shaped recurrence lives in `ferrite-timer`, a separate component that submits ordinary jobs.",
            ]),

            .callout(label: "Note", body: "Everything in this manual describes release 4.2. Behaviour marked 4.1 or earlier is retained for readers running mixed-version clusters during an upgrade; the wire protocol is compatible across the whole 4.x series."),

            .heading(level: 1, text: "1.4 Consistency and the journal"),

            .paragraph("""
            The journal is an append-only segmented write-ahead log. Every state transition is a \
            record; the index is a projection of those records and holds no authority. This is \
            not a fashionable design and it is not a clever one, but it makes the recovery story \
            trivial to describe: replay segments in order, apply each record, stop. Recovery is \
            deterministic because transitions are idempotent under replay---applying `Leased` \
            twice with the same token is a no-op.
            """, indent: false),

            .paragraph("""
            Durability of a submission is controlled by `journal.fsync`, which takes three values. \
            `always` fsyncs before acknowledging, costing roughly 1.1 ms per submission on NVMe \
            and considerably more on network block storage. `batch`, the default, groups writes \
            in a 4 ms window and acknowledges the whole group, which is where the published \
            throughput numbers come from. `never` exists for tests and benchmarks and should be \
            treated as a data-loss switch.[^In 4.0 the default was `always`, and the 4.1 release \
            notes were not sufficiently loud about the change. If you upgraded through that \
            release without touching your configuration, you are running `batch`.]
            """),

            .space(10),
            .rule,
        ]
    )

    // MARK: - 2

    static let submission = Chapter(
        title: "2. Submitting Work",
        runningTitle: "Submitting Work",
        blocks: [
            .paragraph("""
            Submission is the only part of Ferrite most application programmers will ever touch, \
            so it is worth getting the vocabulary exact. `submit` takes a **job specification**, \
            writes it to the journal, and returns a **handle**: an identifier plus a flag saying \
            whether the call created a new job or matched an existing one. The call is \
            synchronous with respect to durability. When it returns, the job exists.
            """, indent: false, dropCap: true),

            .heading(level: 1, text: "2.1 The job specification"),

            .paragraph("""
            Only `queue` and `payload` are required. Everything else has a default that is \
            correct for the boring case, which describes most cases.
            """, indent: false),

            .code("""
            import Ferrite

            // Submission is idempotent on `key`: a repeat inside the dedupe window
            // returns the original job id rather than enqueuing a second copy.
            let client = try Ferrite.Client(endpoint: "ferrite://scheduler.svc:7420")

            let spec = JobSpec(
                queue: "invoices.render",
                key: "invoice-" + order.id,          // optional idempotency key
                payload: try JSONEncoder().encode(order),
                priority: .high,                     // .low | .normal | .high | .urgent
                maxAttempts: 6,
                leaseTTL: .seconds(30),
                notBefore: order.dueDate.addingTimeInterval(-3600),
                tags: ["tenant": order.tenantID]     // projected into the index
            )

            let handle = try await client.submit(spec)
            print(handle.id, handle.deduplicated)    // 01JN4YQ2R8... false
            """, language: "swift", caption: "Listing 2.1 - Submitting a job from the Swift SDK."),

            .paragraph("""
            The identifier is a ULID: 26 characters, lexicographically sortable by creation time, \
            and safe to log. It is not a secret and carries no authority---possession of an id \
            lets you read a job's status, nothing more.[^Authorisation is per-queue and enforced \
            at the gateway. See `ferrite-gateway`(8), which is out of scope here.]
            """),

            .heading(level: 2, text: "2.1.1 Idempotency keys"),

            .paragraph("""
            If `key` is set, Ferrite computes the tuple `(queue, key)` and consults a dedupe \
            index scoped to `submit.dedupe_window`, which defaults to 24 hours. A hit returns the \
            original handle with `deduplicated` set. A miss inserts. The window is a ring buffer \
            sized by count rather than time, so a queue submitting far above its provisioned rate \
            can evict entries early; the counter `ferrite.dedupe.evicted.premature` is the one to \
            watch.
            """, indent: false),

            .callout(label: "Warning", body: "Dedupe is per queue, not global. Submitting the same key to `invoices.render` and `invoices.email` creates two jobs, which is almost always what you want and occasionally a nasty surprise. If you need cross-queue dedupe, prefix the key yourself."),

            .heading(level: 1, text: "2.2 The wire envelope"),

            .paragraph("""
            SDKs differ in ergonomics and agree on the envelope. It is worth knowing its shape \
            because it is what appears in journal dumps, in `ferritectl job get -o json`, and in \
            the dead-letter export.
            """, indent: false),

            .code("""
            {
              "v": 2,
              "id": "01JN4YQ2R8K3F0X6VE9T7ZQH5C",
              "queue": "invoices.render",
              "key": "invoice-88213",
              "priority": 30,
              "state": "ready",
              "attempts": 0,
              "max_attempts": 6,
              "not_before": "2026-03-11T04:00:00Z",
              "lease_ttl_ms": 30000,
              "tags": { "tenant": "acme-eu" },
              "payload_encoding": "identity",
              "payload": "eyJvcmRlciI6ODgyMTMsImxpbmVzIjo0fQ=="
            }
            """, language: "json", caption: "Listing 2.2 - A job envelope, version 2. Payloads above 4 KiB are zstd-compressed and `payload_encoding` becomes `zstd`."),

            .paragraph("""
            Envelope version 1 is still accepted by 4.2 schedulers and is emitted by 3.x clients. \
            It lacks `tags` and encodes priority as a string. Version 2 has been the default since \
            4.0 and there is no plan for a version 3 inside the 4.x series.
            """),

            .heading(level: 1, text: "2.3 Acquiring and completing"),

            .paragraph("""
            The worker side is a loop. Acquire, run, report, repeat. The SDKs wrap it in a \
            supervisor with signal handling and structured concurrency, but the underlying shape \
            is small enough to write by hand, and doing so once is a good way to understand what \
            the supervisor is protecting you from.
            """, indent: false),

            .code("""
            // worker.go -- the loop every Ferrite SDK is a wrapper around.
            func run(ctx context.Context, w *ferrite.Worker) error {
                for {
                    lease, err := w.Acquire(ctx, ferrite.AcquireOpts{
                        Queues:   []string{"invoices.render"},
                        Wait:     5 * time.Second, // long-poll; 0 returns immediately
                        Prefetch: 1,
                    })
                    if err == ferrite.ErrNoWork {
                        continue
                    } else if err != nil {
                        return err
                    }
                    // Heartbeat runs on its own goroutine and cancels jobCtx on loss.
                    hb, jobCtx := lease.Heartbeat(ctx)
                    err = handle(jobCtx, lease.Payload())
                    hb.Stop()
                    if err != nil {
                        _ = lease.Fail(ctx, err) // scheduler applies the backoff policy
                        continue
                    }
                    _ = lease.Complete(ctx)
                }
            }
            """, language: "go", caption: "Listing 2.3 - A minimal worker loop in Go."),

            .paragraph("""
            Note the ordering: the heartbeat is stopped before the outcome is reported, not after. \
            Reporting a result on a lease whose heartbeat is still running is legal but wasteful, \
            and in a partition it produces a renewal for a job that has already completed---which \
            the scheduler answers with `E_LEASE_GONE` and a log line that looks alarming and is \
            not.
            """),

            .figure(.sequence(
                actors: ["Worker", "Scheduler", "Journal", "Reaper"],
                messages: [
                    (0, 1, "acquire(queues, wait=5s)"),
                    (1, 2, "append Leased + token"),
                    (1, 0, "lease(id, token, expiry)"),
                    (0, 1, "renew(id, token)"),
                    (0, 1, "complete(id, token)"),
                    (1, 2, "append Succeeded"),
                    (3, 2, "scan expiries, append Ready"),
                ]),
                    number: "Figure 2.1",
                    caption: "A successful acquisition. The reaper never talks to the worker; it only ever rewrites state that a worker failed to defend."),

            .heading(level: 3, text: "Prefetch"),

            .paragraph("""
            `Prefetch` above 1 grants several leases in one round trip. It roughly halves \
            acquisition overhead for jobs under about 50 ms of work, and it is a liability for \
            anything longer, because the whole batch shares a single TTL clock and a worker that \
            stalls on job one will let jobs two through eight expire while holding them. The rule \
            of thumb: prefetch only when mean handler duration is smaller than the round-trip \
            time to the scheduler.
            """, indent: false),

            .callout(label: "Tip", body: "If you are unsure whether prefetch is helping, compare `ferrite.acquire.rtt.p50` against `ferrite.handler.duration.p50` for the queue. If the first is not at least a third of the second, leave prefetch at 1."),

            .pageBreak,
        ]
    )

    // MARK: - 3

    static let leases = Chapter(
        title: "3. Leases and Delivery Semantics",
        runningTitle: "Leases and Delivery",
        blocks: [
            .paragraph("""
            A lease is a time-bounded, exclusive claim on a job, identified by a monotonically \
            increasing **fencing token**. It is the only mutual-exclusion primitive in Ferrite, \
            and it is deliberately weak: it excludes concurrent *dispatch*, not concurrent \
            *execution*. Understanding that gap is the difference between a system that quietly \
            double-charges customers and one that does not.
            """, indent: false, dropCap: true),

            .heading(level: 1, text: "3.1 What a lease guarantees"),

            .paragraph("""
            While a lease is valid, the scheduler will not grant the same job to any other worker. \
            That is the whole guarantee. It says nothing about what the previous holder is doing. \
            A worker that has been paused by the kernel for forty seconds still believes it holds \
            a 30-second lease, and will happily write to your database the instant it is \
            scheduled again. The lease has expired; the process has not noticed.
            """, indent: false),

            .quote("""
            We spent two days looking for a bug in the reaper. There was no bug in the reaper. \
            There was a worker suspended by memory pressure for 51 seconds that woke up and \
            finished a job someone else had already finished. The lease did exactly what it \
            promised. We had believed a different promise.
            """, attribution: "Incident review 2024-0416, dead-letter duplication in billing.settle"),

            .paragraph("""
            The remedy is the fencing token. Every lease grant carries a token that is strictly \
            greater than any token previously issued for that job. Pass it through to whatever \
            resource the handler mutates and have that resource reject writes carrying a token \
            lower than the highest it has seen. This turns at-least-once delivery into \
            effectively-once *effects*, which is the property you actually wanted.[^The technique \
            is not ours; it is the standard fencing argument from Kleppmann's critique of \
            distributed locks, and it predates that by decades in the storage literature.]
            """),

            .figure(.stateMachine(
                states: ["Ready", "Leased", "Renewing", "Succeeded", "Failed", "Parked"],
                transitions: [
                    (0, 1, "acquire"),
                    (1, 2, "renew"),
                    (2, 1, "ok"),
                    (1, 0, "expire / nack"),
                    (1, 3, "complete"),
                    (1, 4, "attempts exhausted"),
                    (1, 5, "poison detected"),
                    (5, 0, "operator requeue"),
                ]),
                    number: "Figure 3.1",
                    caption: "Lease-level transitions. Only `expire / nack` increments the attempt counter without the worker's consent."),

            .heading(level: 1, text: "3.2 Lease renewal"),

            .paragraph("""
            A lease is granted for `lease.ttl`, 30 seconds by default, and may be extended by \
            calling `renew` before it expires. Renewal is not cumulative: it sets a new expiry at \
            `now() + ttl`, and the total lifetime is bounded by `lease.max_ttl`, 300 seconds, past \
            which renewal is refused with `E_LEASE_TTL`. Jobs that genuinely need to run for ten \
            minutes should raise `max_ttl` on the queue rather than fight the default.
            """, indent: false),

            .paragraph("""
            The SDKs renew at one third of the TTL, which tolerates two consecutive lost renewals \
            before expiry. The important part of the implementation is not the timer; it is what \
            happens when a renewal fails. The correct behaviour is to treat the lease as lost \
            immediately and cancel the handler, not to wait and try again.
            """),

            .code("""
            // Renewal is best-effort: assume the lease is gone the moment a renewal
            // fails, not when the next attempt comes due.
            impl Lease {
                pub async fn renew_forever(mut self, mut cancel: Receiver<()>) {
                    loop {
                        sleep(self.ttl / 3).await;
                        match self.client.renew(self.id, self.token, self.ttl).await {
                            Ok(expiry) => {
                                self.expiry = expiry;
                                self.failures = 0;
                            }
                            Err(Fenced { holder }) => {
                                warn!(job = %self.id, holder = %holder, "lease fenced");
                                return self.abort.cancel();
                            }
                            Err(_transient) => {
                                self.failures += 1;
                                if self.failures >= 3 {
                                    return self.abort.cancel();
                                }
                            }
                        }
                    }
                }
            }
            """, language: "rust", caption: "Listing 3.1 - The renewal loop, showing the fenced and transient branches."),

            .heading(level: 2, text: "3.2.1 Acquisition on the storage side"),

            .paragraph("""
            When Ferrite is configured with the PostgreSQL journal backend, acquisition is a \
            single statement. Doing it in one statement rather than a read-then-write transaction \
            is what keeps a hundred workers from serialising on the head of a hot queue.
            """, indent: false),

            .code("""
            -- Lease acquisition as one atomic statement. SKIP LOCKED is what keeps
            -- N workers from serialising on the head of the queue; without it the
            -- 95th percentile acquisition latency rises roughly linearly with N.
            UPDATE ferrite_jobs
               SET state = 'leased',
                   lease_owner = $1,
                   lease_token = nextval('ferrite_token_seq'),
                   lease_expiry = now() + $2::interval,
                   attempts = attempts + 1
             WHERE id = (
                   SELECT id FROM ferrite_jobs WHERE state = 'ready' AND not_before <= now() AND queue = ANY($3)
                    ORDER BY priority DESC, not_before ASC, id ASC
                    LIMIT 1
                    FOR UPDATE SKIP LOCKED)
            RETURNING id, queue, payload, attempts, lease_token, lease_expiry;
            """, language: "sql", caption: "Listing 3.2 - Acquisition against the PostgreSQL backend."),

            .paragraph("""
            The attempt counter increments on grant, not on failure. This is intentional and \
            occasionally confusing: a worker that dies without reporting anything has still \
            consumed an attempt, because that is the only way expiry-looping poison pills \
            terminate. A job with `max_attempts: 6` gets six *dispatches*, not six *failures*.
            """),

            .heading(level: 1, text: "3.3 Error codes"),

            .paragraph("""
            The lease API returns a small, stable set of errors. Everything else surfaces as a \
            transport error and should be retried with the client's own backoff.
            """, indent: false),

            .table(Table(
                number: "Table 3.1",
                caption: "Lease API error codes and the correct client response.",
                headers: ["Code", "Numeric", "Meaning", "Client action"],
                rows: [
                    ["E_LEASE_GONE", "12", "Lease expired or already reported", "Abandon handler; do not retry"],
                    ["E_FENCED", "23", "A higher token was issued", "Abandon immediately; another worker owns it"],
                    ["E_LEASE_TTL", "31", "Renewal would exceed max_ttl", "Fail the job; raise queue max_ttl"],
                    ["E_QUEUE_FULL", "17", "in-flight ceiling reached", "Back off; safe to retry"],
                    ["E_NOT_LEASED", "40", "Token valid, job not in Leased", "Bug; report with job id"],
                    ["E_PARKED", "44", "Job was parked mid-flight", "Stop; operator owns it now"],
                ],
                alignments: [.left, .right, .left, .left])),

            .callout(label: "Deprecated in 4.2", body: "`E_LEASE_STOLEN` (code 22) is no longer emitted. It was indistinguishable from `E_FENCED` in every case we could construct, and clients that special-cased it were doing so incorrectly. Schedulers still accept it on the wire from 4.1 workers and map it to `E_FENCED`; it will be removed in 5.0."),

            .heading(level: 1, text: "3.4 Writing an idempotent handler"),

            .numbered([
                "Derive a deterministic effect key from the job payload, not from the job id---retries share the id but a requeue after a park does not.",
                "Read the fencing token from the lease and carry it into every downstream write.",
                "Make the first write of the handler the one that claims the effect key, so a duplicate handler fails fast rather than halfway.",
                "Treat a lower-token rejection as success, not as an error. The work was done; someone else did it.",
                "Never make cancellation optional. If the SDK cancels the handler context, unwind---do not finish out of politeness.",
            ]),

            .paragraph("""
            Handlers written this way are dull to read and behave well at three in the morning, \
            which is the correct trade.
            """),

            .space(10),
            .rule,
        ]
    )

    // MARK: - 4

    static let scheduling = Chapter(
        title: "4. Scheduling, Backoff, and Backpressure",
        runningTitle: "Scheduling and Backoff",
        blocks: [
            .paragraph("""
            Dispatch answers one question several thousand times a second: of all the jobs \
            eligible right now, which one does this worker get? Ferrite's answer is a three-key \
            sort---priority descending, `not_before` ascending, id ascending---applied inside a \
            fairness policy that decides which queues are even considered. The sort is cheap. The \
            fairness policy is where the interesting decisions live.
            """, indent: false, dropCap: true),

            .heading(level: 1, text: "4.1 Fairness policies"),

            .paragraph("""
            `dispatch.fairness` takes three values. `strict_priority` drains higher priorities \
            completely before touching lower ones, and will starve a low-priority queue \
            indefinitely under sustained load---which is sometimes exactly right and usually a \
            trap. `round_robin` ignores priority across queues and cycles them evenly. \
            `weighted`, the default since 4.1, samples queues in proportion to priority weight \
            with a floor, so a low-priority queue always receives some share.
            """, indent: false),

            .paragraph("""
            The floor is `dispatch.min_share`, default 0.02. A queue at the lowest priority in a \
            cluster running twenty saturated queues still gets two per cent of dispatch capacity, \
            which is enough to keep its age metric bounded even if it is not enough to keep up. \
            Starvation is thereby converted from an outage into a latency problem, which is a \
            trade most operators take.[^Setting `min_share` to 0 restores exact 4.0 behaviour. \
            Do this only if you have a queue that genuinely must never preempt another.]
            """),

            .heading(level: 1, text: "4.2 Retry and backoff"),

            .paragraph("""
            A failed or expired attempt returns the job to `Ready` with a `not_before` computed \
            from the attempt counter. The default policy is exponential with a cap and \
            decorrelated jitter:
            """, indent: false),

            .formula("t_{n} = min(C, U(b, 3 x t_{n-1}))", number: "(4.1)"),

            .paragraph("""
            where `b` is `backoff.base` (2 s), `C` is `backoff.cap` (15 min), and `U` is a uniform \
            draw. Decorrelated jitter is the default rather than full jitter because it recovers \
            faster from a cleared outage while still breaking up the retry convoy that plain \
            exponential produces.[^Both are described in the 2015 AWS Architecture Blog post on \
            exponential backoff and jitter, which remains the clearest treatment of the trade-off.]
            """),

            .code("""
            # ferrite/backoff.py -- reference implementation of the default policy.
            import random

            def next_delay(attempt: int, base: float = 2.0, cap: float = 900.0,
                           jitter: str = "decorrelated") -> float:
                \"\"\"Seconds to wait before attempt N+1. `attempt` is 1-based.\"\"\"
                raw = min(cap, base * (2 ** (attempt - 1)))
                if jitter == "full":
                    return random.uniform(0.0, raw)
                if jitter == "decorrelated":
                    # Walk up from the previous delay, never past the cap.
                    prev = min(cap, base * (2 ** max(attempt - 2, 0)))
                    return min(cap, random.uniform(base, prev * 3.0))
                return raw   # jitter == "none": deterministic, only sane in tests
            """, language: "python", caption: "Listing 4.1 - The backoff policy, extracted for testing."),

            .figure(.lineChart(
                title: "Retry delay by attempt",
                xLabels: ["1", "2", "3", "4", "5", "6", "7", "8"],
                series: [
                    ("no jitter", [2, 4, 8, 16, 32, 64, 128, 256]),
                    ("full jitter (mean)", [1, 2, 4, 8, 16, 32, 64, 128]),
                    ("decorrelated (mean)", [3, 5, 11, 21, 44, 88, 172, 340]),
                ]),
                    number: "Figure 4.1",
                    caption: "Mean delay in seconds against attempt number, cap disabled for legibility. Decorrelated jitter is more aggressive early and converges on the cap sooner."),

            .heading(level: 1, text: "4.3 Backpressure"),

            .paragraph("""
            Ferrite applies backpressure at two points. `dispatch.max_in_flight_per_queue` caps \
            concurrently leased jobs per queue at 2048 by default; exceeding it makes `acquire` \
            return no work for that queue rather than erroring. `submit.max_depth` caps the number \
            of `Ready` jobs and, when exceeded, makes `submit` fail with `E_QUEUE_FULL`. The first \
            protects downstream systems, the second protects the journal.
            """, indent: false),

            .paragraph("""
            Sizing the first is a Little's Law exercise. If you want a queue's steady-state \
            throughput to be L jobs per second and the mean handler duration is W seconds, then \
            the in-flight ceiling N must satisfy:
            """),

            .formula("N >= L x W x (1 + s), where s = sigma_{W} / W", number: "(4.2)"),

            .paragraph("""
            The inflation term `s` is the coefficient of variation of handler duration, and it is \
            the part people forget. A queue whose handlers take 100 ms on average but occasionally \
            30 seconds needs far more headroom than the mean suggests. Measure it; do not estimate \
            it.
            """),

            .callout(label: "Warning", body: "Setting `max_in_flight_per_queue` above your worker fleet's actual concurrency does nothing useful and hides the signal you would otherwise get from `ferrite.dispatch.throttled`. If that counter is flat at zero, your ceiling is not doing any work."),

            .heading(level: 1, text: "4.4 Configuring the scheduler"),

            .paragraph("""
            Scheduler configuration is a single YAML file, reloaded on `SIGHUP`. Keys not present \
            take their documented default; there is no merge with a site file and no include \
            directive.
            """, indent: false),

            .code("""
            # /etc/ferrite/scheduler.yaml -- values shown are the 4.2 defaults.
            lease:
              ttl: 30s
              max_ttl: 300s            # renew() past this returns E_LEASE_TTL
              reaper_interval: 2s
            dispatch:
              batch_size: 128
              fairness: weighted       # round_robin | weighted | strict_priority
              min_share: 0.02
              max_in_flight_per_queue: 2048
            backoff:
              policy: exponential      # exponential | linear | fixed | none
              base: 2s
              cap: 15m
              jitter: decorrelated     # none | full | decorrelated
            journal:
              fsync: batch             # always | batch | never (never is test-only)
              segment_bytes: 268435456
              retention_days: 14
            """, language: "yaml", caption: "Listing 4.2 - The scheduler configuration file with defaults shown."),

            .heading(level: 1, text: "4.5 Measured behaviour"),

            .paragraph("""
            The following figures come from the standard `bench/mixed` profile: three schedulers \
            on 8-core instances, PostgreSQL 16 journal on local NVMe, 240 workers, payloads \
            averaging 1.4 KiB, handler duration drawn from a lognormal with a 40 ms median. They \
            are reproducible and they are not a promise about your workload.
            """, indent: false),

            .table(Table(
                number: "Table 4.1",
                caption: "Acquisition and end-to-end latency at three offered rates, milliseconds.",
                headers: ["Offered rate (job/s)", "acquire p50", "acquire p99", "e2e p50", "e2e p99", "CPU %"],
                rows: [
                    ["2,000", "1.4", "6.2", "44.1", "118", "21"],
                    ["8,000", "1.9", "9.8", "47.0", "161", "58"],
                    ["16,000", "3.1", "24.5", "58.3", "402", "83"],
                    ["24,000", "8.7", "91.0", "142.6", "1,880", "97"],
                ])),

            .figure(.barChart(
                title: "Sustained throughput by journal fsync mode",
                unit: "jobs/s",
                values: [("always", 3100), ("batch", 16400), ("never", 21200)]),
                    number: "Figure 4.2",
                    caption: "The gap between `batch` and `never` is the ceiling imposed by everything other than durability. Past `batch`, you are buying very little."),

            .paragraph("""
            The knee at roughly 18,000 jobs per second is journal-bound, not CPU-bound; the CPU \
            column in Table 4.1 rises because schedulers spin waiting on group commit. Adding \
            scheduler nodes past that point does not help. Adding journal shards does.
            """),

            .pageBreak,
        ]
    )

    // MARK: - 5

    static let operations = Chapter(
        title: "5. Running Ferrite in Production",
        runningTitle: "Operations",
        blocks: [
            .paragraph("""
            Ferrite is designed to be boring to operate, which mostly means it is designed so that \
            the wrong action is hard to take by accident. Nodes cordon before they drain, drains \
            time out rather than hang, and no single command deletes durable state without a \
            confirmation token. What follows is the set of procedures we run ourselves.
            """, indent: false, dropCap: true),

            .heading(level: 1, text: "5.1 The four signals"),

            .paragraph("""
            Ferrite exports a couple of hundred metrics and you should alert on four of them.
            """, indent: false),

            .definitions([
                ("queue age p99", "How long the oldest waiting job has waited. This is the only metric that maps directly onto a user-visible promise. Alert on it per queue, at a threshold you derived from a stated SLO."),
                ("dispatch throttled rate", "Grants refused because of an in-flight ceiling. Nonzero is fine and expected; a sustained rise means your ceiling or your fleet is wrong."),
                ("lease expiry rate", "Leases reaped without a report. A healthy cluster sits near zero. A step change here is a worker fleet problem, not a scheduler problem."),
                ("journal commit p99", "Time to durability. Everything else in the system inherits this number, so a regression here shows up everywhere at once and is easy to misattribute."),
            ]),

            .quote("""
            Alert on the promise, not on the mechanism. If you page someone for a metric they \
            cannot connect to a user waiting for something, you have taught them to ignore pages.
            """, attribution: "Ferrite operations handbook, section 2"),

            .heading(level: 1, text: "5.2 Rolling restart runbook"),

            .paragraph("""
            Schedulers are stateless with respect to job data, but they hold leases in memory as \
            an optimisation and restarting one without draining forces those jobs to wait out \
            their TTL. The procedure below takes about two minutes per node and produces no \
            expiry spike.
            """, indent: false),

            .numbered([
                "Confirm the cluster is healthy: `ferritectl cluster status` reports all nodes `ready` and journal lag under 200 ms.",
                "Check that the fleet has headroom---if `dispatch.throttled` is already nonzero, removing a node will make it worse. Wait for a quieter window.",
                "Cordon the target node. It stops granting new leases immediately and keeps serving renewals and completions.",
                "Drain with a 120-second timeout. Any lease still held after the timeout is released deliberately, which reschedules those jobs cleanly rather than expiring them.",
                "Verify `leases_held` is zero before restarting. If it is not, the drain timed out and you should investigate before proceeding, not restart anyway.",
                "Restart the process and wait for the node to report `ready`, which requires it to have caught up on the journal tail.",
                "Uncordon. Watch `ferrite.dispatch.granted` for the node to confirm it is taking work again.",
                "Wait sixty seconds before moving to the next node so that queue age has a chance to recover.",
            ]),

            .code("""
            #!/usr/bin/env bash
            set -euo pipefail

            # Drain one scheduler node before a restart. Safe to re-run.
            NODE="${1:?usage: drain.sh <node-id>}"

            ferritectl node cordon "$NODE"                  # stop new lease grants
            ferritectl node drain  "$NODE" --timeout 120s   # release in-flight leases

            remaining=$(ferritectl node status "$NODE" -o json | jq '.leases_held')
            if [ "$remaining" -gt 0 ]; then
              echo "node still holds $remaining leases; refusing to restart" >&2
              exit 1
            fi

            systemctl restart ferrite-scheduler
            ferritectl node wait-ready "$NODE" --timeout 90s
            ferritectl node uncordon "$NODE"
            """, language: "bash", caption: "Listing 5.1 - Steps 3 through 7, automated."),

            .callout(label: "Tip", body: "`ferritectl node drain` is idempotent and a cordoned node that is already drained returns instantly, so the script above is safe to run again after a failure. Resist the urge to add `--force`; it exists for a disaster case that a rolling restart is not."),

            .heading(level: 1, text: "5.3 Reading an incident"),

            .paragraph("""
            Ferrite logs are structured JSON, one object per line, with a stable `event` field. \
            The events worth learning by sight are `lease.fenced`, `job.parked`, \
            `journal.commit_slow` and `dispatch.starved`. A fencing event looks like this:
            """, indent: false),

            .code("""
            {
              "ts": "2026-03-11T04:17:52.118Z",
              "level": "warn",
              "event": "lease.fenced",
              "node": "sched-b7",
              "job": "01JN4YQ2R8K3F0X6VE9T7ZQH5C",
              "queue": "invoices.render",
              "attempt": 4,
              "held_by": "worker-eu-west-1c-0042",
              "fenced_by": "worker-eu-west-1a-0117",
              "lease_age_ms": 31840,
              "ttl_ms": 30000,
              "reason": "renew_after_expiry"
            }
            """, language: "json", caption: "Listing 5.2 - A fencing event. `lease_age_ms` slightly above `ttl_ms` is the signature of a slow worker, not a clock problem."),

            .paragraph("""
            When `lease_age_ms` exceeds `ttl_ms` by a few hundred milliseconds, a worker missed its \
            renewal window---garbage collection, memory pressure, a blocking call on the heartbeat \
            thread. When it exceeds it by seconds, suspect the network. When it is *below* \
            `ttl_ms`, you have clock skew between schedulers, and you should check NTP before \
            reading anything else in the log.[^Ferrite computes expiry on the scheduler that \
            granted the lease and compares on whichever scheduler receives the renewal. Skew above \
            about 500 ms produces exactly this signature.]
            """),

            .figure(.heatmap(
                title: "Lease expiries per hour, by queue",
                rowLabels: ["invoices.render", "billing.settle", "search.index", "media.transcode"],
                colLabels: ["00", "04", "08", "12", "16", "20"],
                values: [
                    [2, 1, 4, 9, 7, 3],
                    [0, 0, 1, 2, 1, 0],
                    [11, 14, 38, 61, 44, 19],
                    [3, 2, 5, 88, 96, 12],
                ]),
                    number: "Figure 5.1",
                    caption: "Two different pathologies. `search.index` tracks load, which suggests an undersized fleet; `media.transcode` spikes in a narrow window, which turned out to be a nightly batch sharing a GPU."),

            .heading(level: 2, text: "5.3.1 Dead letters"),

            .paragraph("""
            A job that exhausts `max_attempts` becomes `Failed` and its envelope is written to the \
            dead-letter export, a rotating NDJSON file under `journal.dead_letter_dir`. Nothing \
            reads that file automatically. Requeue selected jobs with `ferritectl dlq requeue \
            --filter`, which accepts the same tag predicates as the query API and refuses to run \
            without either a filter or an explicit `--all`.
            """, indent: false),

            .callout(label: "Note", body: "Requeuing resets the attempt counter but not the job id, so a requeued job's fencing tokens continue upward from where they left off. Handlers keyed on the id will correctly treat the requeue as the same logical unit of work."),

            .space(10),
            .rule,
        ]
    )

    // MARK: - 6

    static let reference = Chapter(
        title: "Appendix A. Reference",
        runningTitle: "Appendix A: Reference",
        blocks: [
            .paragraph("""
            This appendix collects the configuration surface, the C ABI, the journal schema and \
            the glossary. It is generated from the same source as the online reference and is \
            accurate as of 4.2.3.
            """, indent: false),

            .heading(level: 1, text: "A.1 Configuration keys"),

            .table(Table(
                number: "Table A.1",
                caption: "Scheduler configuration keys, defaults, and reload behaviour. Keys marked restart require a process restart; the rest take effect on SIGHUP.",
                headers: ["Key", "Type", "Default", "Reload"],
                rows: [
                    ["lease.ttl", "duration", "30s", "hup"],
                    ["lease.max_ttl", "duration", "300s", "hup"],
                    ["lease.reaper_interval", "duration", "2s", "hup"],
                    ["dispatch.batch_size", "int", "128", "hup"],
                    ["dispatch.fairness", "enum", "weighted", "hup"],
                    ["dispatch.min_share", "float", "0.02", "hup"],
                    ["dispatch.max_in_flight_per_queue", "int", "2048", "hup"],
                    ["backoff.base", "duration", "2s", "hup"],
                    ["backoff.cap", "duration", "15m", "hup"],
                    ["backoff.jitter", "enum", "decorrelated", "hup"],
                    ["submit.max_payload_bytes", "int", "262144", "hup"],
                    ["submit.dedupe_window", "duration", "24h", "restart"],
                    ["journal.fsync", "enum", "batch", "restart"],
                    ["journal.segment_bytes", "int", "268435456", "restart"],
                    ["journal.retention_days", "int", "14", "hup"],
                    ["journal.dead_letter_dir", "path", "/var/lib/ferrite/dlq", "restart"],
                ],
                alignments: [.left, .left, .right, .left])),

            .heading(level: 1, text: "A.2 The C ABI"),

            .paragraph("""
            Bindings for languages without a first-party SDK are generated from a single header. \
            It is stable for the whole 4.x series; additions go on the end of enums and after the \
            last declaration.[^The Python, Ruby and Node bindings are all generated from this \
            header. The Go and Rust clients are native and do not use it.]
            """, indent: false),

            .code("""
            /* ferrite.h -- the ABI every generated binding is built from.
               Stable across 4.x. Additions append; nothing is renumbered. */
            #ifndef FERRITE_H
            #define FERRITE_H

            #include <stdint.h>
            #include <stddef.h>

            typedef struct ferrite_client ferrite_client;
            typedef struct ferrite_lease  ferrite_lease;

            typedef enum {
                FERRITE_OK            = 0,
                FERRITE_E_LEASE_GONE  = 12,
                FERRITE_E_QUEUE_FULL  = 17,
                FERRITE_E_FENCED      = 23,
                FERRITE_E_LEASE_TTL   = 31
            } ferrite_status;

            ferrite_status ferrite_client_open(const char *endpoint, ferrite_client **out);
            ferrite_status ferrite_submit(ferrite_client *c, const char *queue,
                                          const uint8_t *payload, size_t len, char id_out[27]);
            ferrite_status ferrite_lease_renew(ferrite_lease *l, uint32_t ttl_ms);
            void           ferrite_client_close(ferrite_client *c);

            #endif /* FERRITE_H */
            """, language: "c", caption: "Listing A.1 - ferrite.h, abridged to the calls a minimal binding needs."),

            .heading(level: 1, text: "A.3 Journal schema"),

            .paragraph("""
            The PostgreSQL backend uses two tables and one sequence. The partial index on \
            `state = 'ready'` is what makes acquisition cheap; without it, a queue with a large \
            terminal-state history degrades badly.
            """, indent: false),

            .code("""
            -- Applied by `ferritectl migrate up`. Never edit in place; the tool
            -- refuses to run against a schema it did not write.
            CREATE TABLE ferrite_jobs (
                id            char(26)     PRIMARY KEY,
                queue         text         NOT NULL,
                dedupe_key    text,
                state         text         NOT NULL,
                priority      smallint     NOT NULL DEFAULT 20,
                attempts      int          NOT NULL DEFAULT 0,
                max_attempts  int          NOT NULL DEFAULT 5,
                not_before    timestamptz  NOT NULL DEFAULT now(),
                lease_owner   text,
                lease_token   bigint,
                lease_expiry  timestamptz,
                tags          jsonb        NOT NULL DEFAULT '{}',
                payload       bytea        NOT NULL
            );

            CREATE SEQUENCE ferrite_token_seq AS bigint START 1;

            CREATE INDEX ferrite_ready_idx ON ferrite_jobs (queue, priority DESC, not_before)
                WHERE state = 'ready';
            CREATE UNIQUE INDEX ferrite_dedupe_idx ON ferrite_jobs (queue, dedupe_key)
                WHERE dedupe_key IS NOT NULL;
            """, language: "sql", caption: "Listing A.2 - The 4.2 journal schema."),

            .callout(label: "Warning", body: "`ferrite_token_seq` must never be reset, reseeded, or recreated with a lower start value. Fencing tokens derive their entire safety property from monotonicity, and a restore that resets the sequence silently reintroduces every duplicate-execution bug the tokens exist to prevent."),

            .heading(level: 1, text: "A.4 Glossary"),

            .definitions([
                ("attempt", "One dispatch of a job to a worker. Incremented on lease grant, not on failure, so an expired lease consumes an attempt."),
                ("cordon", "A node state in which existing leases are served but no new ones are granted. Reversible with `uncordon` and the first step of every drain."),
                ("dead letter", "A job that has exhausted `max_attempts`. Written to the dead-letter export and never dispatched again unless requeued."),
                ("fencing token", "A per-job monotonically increasing integer issued with each lease. Passed to downstream resources so that a stale worker's writes can be rejected."),
                ("journal", "The append-only log of state transitions. The sole source of truth; the index is a rebuildable projection of it."),
                ("lease", "A time-bounded exclusive claim on a job. Excludes concurrent dispatch, not concurrent execution."),
                ("park", "To move a job out of dispatch without marking it failed, pending operator action. Parked jobs count against no ceiling and age no metric."),
                ("prefetch", "The number of leases granted in a single acquisition round trip. Useful only when handler duration is below scheduler round-trip time."),
                ("reaper", "The background loop that scans for expired leases and returns their jobs to `Ready`. Runs every `lease.reaper_interval`."),
                ("segment", "A fixed-size chunk of the journal, rotated at `journal.segment_bytes` and eligible for deletion after `journal.retention_days`."),
            ]),

            .space(10),
            .rule,

            .paragraph("""
            Corrections to this manual belong in the `ferrite-docs` repository. Behavioural \
            questions that the manual answers ambiguously are bugs in the manual; questions it \
            answers wrongly are bugs in one of the two.
            """, indent: false),
        ]
    )
}
