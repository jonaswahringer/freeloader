import Foundation

// ClaudeRouting — the single routing table for every Claude call (ticket 29).
//
// A lane is the unit that carries (model, effort, system-prompt mode, gate
// priority, session persistence). The axis that separates lanes is not subject
// matter but who is waiting × what a bad answer costs:
//
//   wiki           background, N calls per book — the quota & wall-clock hog
//   companion      Define/Explain/follow-ups — reader staring at a spinner
//   judgement      retention grading — the one output with authority over the reader
//   classification cover subject — nil stakes, once per book
//
// Philosophy inherited from /work-smart-not-hard: right-size per task, take the
// lower of two plausible settings, escalate on evidence (see ClaudeMetrics),
// never exceed the whitelist below. On a subscription the currency is quota and
// wall-clock, not dollars — but costUSD is still recorded as a proxy.
//
// Whitelist: haiku and sonnet aliases only. Aliases deliberately float with the
// CLI version — pinning full IDs on a subscription binary we don't control
// would fight the CLI's own upgrade cadence. opus is not whitelisted: no lane's
// stakes justify its quota draw.
//
// All flag combinations verified live on this machine 2026-07-25:
// --system-prompt (replace) keeps Read + --json-schema working on both models;
// --effort parses on haiku and sonnet; --no-session-persistence and
// --setting-sources project are accepted.

enum ClaudeLane: String, Sendable {
    case wiki
    case companion
    case judgement
    case classification

    /// Model alias passed to `--model`.
    var model: String {
        switch self {
        case .wiki: return "sonnet"          // comprehension quality feeds every other lane
        case .companion: return "haiku"      // 2–5 grounded sentences; latency-first
        case .judgement: return "sonnet"     // the reader is judged by this output
        case .classification: return "haiku" // ten-way pick, picks an icon
        }
    }

    /// Effort passed to `--effort`. The raise for judgement is effort, not
    /// model tier; the map's one schema-valid junk wiki generation is why wiki
    /// stays at medium rather than low.
    var effort: String {
        switch self {
        case .wiki: return "medium"
        case .companion: return "low"
        case .judgement: return "high"
        case .classification: return "low"
        }
    }

    /// Interactive lanes jump the gate queue and may use both slots;
    /// background lanes are capped to one slot between them so a reader
    /// never waits behind wiki + subject both in flight.
    var priority: AsyncGate.Priority {
        switch self {
        case .companion, .judgement: return .interactive
        case .wiki, .classification: return .background
        }
    }

    /// Only companion threads are ever resumed; every other lane's sessions
    /// were dead weight on disk.
    var persistsSession: Bool { self == .companion }

    /// Recorded into the wiki manifest (and metrics) so routing changes are
    /// visible in what a wiki was generated with.
    var routingTag: String { "\(model)@\(effort)" }
}

/// Append-only JSONL metrics for every Claude call — the "evidence" in
/// escalate-on-evidence. costUSD/durationMs were previously decoded and thrown
/// away at every call site.
actor ClaudeMetrics {
    static let shared = ClaudeMetrics()

    private var url: URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Freeloader", isDirectory: true)
        return dir.appendingPathComponent("claude-metrics.jsonl")
    }

    /// `note` records what a call *did* — a successful call that changed
    /// nothing is otherwise indistinguishable in this log from one that changed
    /// everything, which is how the ticket-32 structure pass ran for a whole
    /// book, billed every call, and left the book untouched without a single
    /// line here looking wrong. It is not an error, so it does not go in
    /// `error`.
    func record(
        lane: ClaudeLane, reply: ClaudeReply?, error: String? = nil, note: String? = nil
    ) {
        var entry: [String: Any] = [
            "ts": ISO8601DateFormatter().string(from: .now),
            "lane": lane.rawValue,
            "routing": lane.routingTag,
        ]
        if let reply {
            entry["durationMs"] = reply.durationMs ?? -1
            entry["costUSD"] = reply.costUSD ?? -1
        }
        if let error { entry["error"] = error }
        if let note { entry["note"] = note }
        guard let data = try? JSONSerialization.data(withJSONObject: entry) else { return }
        let line = data + Data("\n".utf8)
        let url = self.url
        try? FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        if let handle = try? FileHandle(forWritingTo: url) {
            defer { try? handle.close() }
            _ = try? handle.seekToEnd()
            try? handle.write(contentsOf: line)
        } else {
            try? line.write(to: url)
        }
    }
}
