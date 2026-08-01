import Foundation

// ClaudeService — headless Claude Code CLI transport (macOS only).
//
// Wraps `claude -p --output-format json` per the ticket-03 research:
// - subscription auth via the user's Keychain (no API key)
// - explicit binary lookup (GUI apps don't get /opt/homebrew/bin on PATH)
// - prompt fed via stdin (avoids ARG_MAX / quoting issues)
// - `--permission-mode dontAsk --allowedTools Read` so calls never prompt
// - `--max-turns` >= 8 because tool turns count against the cap
// - `--resume <session_id>` threads follow-ups (sessions are cwd-scoped)
// - the child always gets an explicit cwd under Application Support (see
//   `scratchDirectory`) — an inherited one is the whole filesystem
//
// On iPadOS the service reports `.unavailableOnPlatform` and every call
// throws `ClaudeError.unavailable` — callers degrade gracefully.

enum ClaudeAvailability: Equatable, Sendable {
    case available(binary: URL)
    case binaryNotFound
    case unavailableOnPlatform
}

enum ClaudeError: LocalizedError {
    case unavailable(ClaudeAvailability)
    case notLoggedIn
    case maxTurnsExceeded
    case malformedResponse(String)
    case processFailed(exitCode: Int32, stderr: String)
    case timedOut

    /// A failure that reaches a reading surface is TWO strings, not one: the
    /// sentence the reader is owed, and a technical tail that only helps
    /// whoever is debugging. `errorDescription` still carries both — the
    /// metrics log and `String(describing:)` want the whole thing, and a
    /// truncated stderr that never reaches anyone is a bug report thrown away
    /// — but the two halves are separated by a BLANK LINE, and that seam is
    /// what `ClaudeFailure` splits on so cards can print the first part and
    /// fold the second behind "Details". Anything with no blank line is all
    /// summary, which is the right default for the short cases below.
    var errorDescription: String? {
        switch self {
        case .unavailable(.binaryNotFound):
            // No Settings clause: this app has no settings surface, and
            // pointing at one is worse than saying nothing. The command is in
            // the sentence AND on a copy button (the reader can't type into a
            // modal), so the dead end is a dead end no longer.
            return "Claude Code isn’t installed on this Mac yet. Install it with \(ClaudeService.installCommand), then try again."
        case .unavailable(.unavailableOnPlatform):
            return "Claude features need the Mac app for now."
        case .unavailable:
            return "Claude is unavailable."
        case .notLoggedIn:
            return "Claude Code isn’t signed in. Run `claude` once in Terminal, sign in, and try again."
        case .maxTurnsExceeded:
            return "Claude ran out of turns before finishing."
        case .malformedResponse(let detail):
            return "Claude’s reply didn’t arrive in one piece.\n\n\(detail)"
        case .processFailed(let code, let stderr):
            return "Claude stopped before it could answer.\n\nExited with code \(code). \(stderr.prefix(300))"
        case .timedOut:
            return "Claude took too long and was stopped."
        }
    }
}

/// A failure as a reader meets it: one plain sentence, and the technical rest
/// kept reachable rather than kept out of sight.
///
/// It is built from the ALREADY-RENDERED description rather than from the
/// error, because the three controllers behind the cards store their failure
/// as a `String` in their phase enum — the split has to survive that
/// flattening, which is why `ClaudeError.errorDescription` puts the seam in
/// the text itself.
struct ClaudeFailure: Equatable, Sendable {
    let summary: String
    let detail: String?

    init(rendered message: String) {
        let parts = message.components(separatedBy: "\n\n")
        summary = parts[0]
        let rest = parts.dropFirst().joined(separator: "\n\n")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        detail = rest.isEmpty ? nil : rest
    }
}

/// One decoded reply from a `claude -p` invocation.
struct ClaudeReply: Sendable {
    let text: String
    let sessionID: String?
    /// Raw JSON of the `structured_output` field when `jsonSchema` was passed.
    let structuredOutput: Data?
    let costUSD: Double?
    let durationMs: Int?

    func decodeStructured<T: Decodable>(_ type: T.Type) throws -> T {
        guard let structuredOutput else {
            throw ClaudeError.malformedResponse("missing structured_output")
        }
        return try JSONDecoder().decode(type, from: structuredOutput)
    }
}

/// Parameters for one headless call. Model, effort, gate priority and session
/// persistence come from the lane (see ClaudeRouting.swift); the rest are
/// per-call knobs.
struct ClaudeRequest: Sendable {
    var lane: ClaudeLane
    var prompt: String
    /// Replaces Claude Code's coding preamble outright (`--system-prompt`,
    /// not `--append-system-prompt`) — none of our tasks are coding work.
    var systemPrompt: String?
    /// Working directory — set to the book's wiki directory so relative `Read`s
    /// hit wiki files and session storage is scoped per book. Nil falls back to
    /// `ClaudeService.scratchDirectory`, never to an inherited cwd.
    var workingDirectory: URL?
    var allowedTools: [String] = ["Read"]
    var maxTurns: Int = 12
    var resumeSessionID: String?
    /// JSON schema string; when set the reply carries `structuredOutput`.
    var jsonSchema: String?
    /// Wall-clock ceiling on the call, defaulted FROM THE LANE rather than to
    /// one number: five minutes is a sane background budget and an absurd
    /// thing to ask a reader to sit through watching three dots. An
    /// interactive call that hasn't answered in a minute and a half is not
    /// going to; failing there gets the reader a retry button instead of a
    /// spinner they can only escape by closing the panel.
    var timeout: TimeInterval

    init(lane: ClaudeLane, prompt: String) {
        self.lane = lane
        self.prompt = prompt
        self.timeout = lane.priority == .interactive
            ? Self.interactiveTimeout
            : Self.backgroundTimeout
    }

    static let interactiveTimeout: TimeInterval = 90
    static let backgroundTimeout: TimeInterval = 300
}

final class ClaudeService: Sendable {
    static let shared = ClaudeService()

    /// UserDefaults override for the binary path (escape hatch for exotic installs).
    static let binaryPathDefaultsKey = "ClaudeBinaryPath"

    /// The one line that turns "Claude isn't installed" from a wall into an
    /// errand. Lives here so the error copy and the copy-to-clipboard button
    /// can never disagree about what the reader is being told to run.
    static let installCommand = "brew install --cask claude-code"

    private static let binaryCandidates = [
        "/opt/homebrew/bin/claude",
        "/usr/local/bin/claude",
        NSHomeDirectory() + "/.local/bin/claude",
        NSHomeDirectory() + "/.claude/local/claude",
    ]

    /// Cwd for calls that have no book wiki to sit in — the import-time
    /// structure pass and the sample chapter. Deliberately an empty, app-owned
    /// directory: leaving `currentDirectoryURL` unset makes the CLI inherit
    /// ours, and a LaunchServices-launched Mac app runs from `/`, which hands
    /// Claude the whole filesystem as its project root. macOS then asks the
    /// *reader* for Desktop/Documents/Downloads access in the middle of a page.
    static let scratchDirectory: URL =
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Freeloader/Scratch", isDirectory: true)

    /// Global cap: 2 concurrent CLI processes. Background lanes (wiki, subject
    /// classification) share at most 1 slot between them and interactive lanes
    /// jump the queue, so a reader's Define never waits behind an import batch.
    private let gate = AsyncGate(capacity: 2, backgroundCap: 1)

    // MARK: Availability

    var availability: ClaudeAvailability {
        #if os(macOS)
        if let override = UserDefaults.standard.string(forKey: Self.binaryPathDefaultsKey),
           FileManager.default.isExecutableFile(atPath: override) {
            return .available(binary: URL(fileURLWithPath: override))
        }
        for path in Self.binaryCandidates where FileManager.default.isExecutableFile(atPath: path) {
            return .available(binary: URL(fileURLWithPath: path))
        }
        return .binaryNotFound
        #else
        return .unavailableOnPlatform
        #endif
    }

    var isAvailable: Bool {
        if case .available = availability { return true }
        return false
    }

    // MARK: Core call

    func run(_ request: ClaudeRequest) async throws -> ClaudeReply {
        #if os(macOS)
        guard case .available(let binary) = availability else {
            throw ClaudeError.unavailable(availability)
        }
        let priority = request.lane.priority
        await gate.acquire(priority)
        defer { Task { [gate] in await gate.release(priority) } }
        do {
            let reply = try await Self.spawn(binary: binary, request: request)
            await ClaudeMetrics.shared.record(lane: request.lane, reply: reply)
            return reply
        } catch {
            await ClaudeMetrics.shared.record(
                lane: request.lane, reply: nil, error: String(describing: error))
            throw error
        }
        #else
        throw ClaudeError.unavailable(.unavailableOnPlatform)
        #endif
    }

    /// Convenience for ticket 08 &co: ask a question against an assembled
    /// context (see ContextAssembler). Pass `resume` for thread follow-ups.
    func ask(
        _ question: String,
        context: AssembledContext,
        lane: ClaudeLane = .companion,
        resume sessionID: String? = nil,
        jsonSchema: String? = nil,
        maxTurns: Int = 12
    ) async throws -> ClaudeReply {
        var request = ClaudeRequest(
            lane: lane,
            prompt: context.prompt(question: question, isFollowUp: sessionID != nil))
        request.systemPrompt = context.systemPrompt
        request.workingDirectory = context.workingDirectory
        request.resumeSessionID = sessionID
        request.jsonSchema = jsonSchema
        request.maxTurns = maxTurns
        return try await run(request)
    }

    #if os(macOS)
    private static func spawn(binary: URL, request: ClaudeRequest) async throws -> ClaudeReply {
        var args = ["-p", "--output-format", "json", "--permission-mode", "dontAsk"]
        args += ["--allowedTools", request.allowedTools.joined(separator: ",")]
        args += ["--max-turns", String(request.maxTurns)]
        args += ["--model", request.lane.model]
        args += ["--effort", request.lane.effort]
        // The user's personal Claude Code config (skills, hooks, model
        // overrides) was never written with this app in mind — load none of it.
        // `project` is effectively empty: the cwd is under Application Support.
        args += ["--setting-sources", "project"]
        if !request.lane.persistsSession {
            args += ["--no-session-persistence"]
        }
        // Replace the coding preamble; our role IS the system prompt.
        if let system = request.systemPrompt { args += ["--system-prompt", system] }
        if let resume = request.resumeSessionID { args += ["--resume", resume] }
        if let schema = request.jsonSchema { args += ["--json-schema", schema] }

        let process = Process()
        process.executableURL = binary
        process.arguments = args
        let cwd = request.workingDirectory ?? Self.scratchDirectory
        try? FileManager.default.createDirectory(at: cwd, withIntermediateDirectories: true)
        process.currentDirectoryURL = cwd

        let stdin = Pipe(), stdout = Pipe(), stderr = Pipe()
        process.standardInput = stdin
        process.standardOutput = stdout
        process.standardError = stderr

        try process.run()

        // Feed the prompt via stdin off the calling task, then close to signal EOF.
        let promptData = Data(request.prompt.utf8)
        DispatchQueue.global(qos: .utility).async {
            try? stdin.fileHandleForWriting.write(contentsOf: promptData)
            try? stdin.fileHandleForWriting.close()
        }

        // Drain pipes concurrently to avoid buffer deadlock on large outputs.
        async let outData: Data = Self.drain(stdout)
        async let errData: Data = Self.drain(stderr)

        // Watchdog.
        let timeout = request.timeout
        let watchdog = Task.detached {
            try await Task.sleep(for: .seconds(timeout))
            if process.isRunning { process.terminate() }
        }

        await Self.waitForExit(process)
        watchdog.cancel()

        let out = await outData
        let err = await errData

        if process.terminationReason == .uncaughtSignal {
            throw ClaudeError.timedOut
        }
        let errText = String(data: err, encoding: .utf8) ?? ""
        guard process.terminationStatus == 0 || !out.isEmpty else {
            if errText.localizedCaseInsensitiveContains("not logged in") {
                throw ClaudeError.notLoggedIn
            }
            throw ClaudeError.processFailed(exitCode: process.terminationStatus, stderr: errText)
        }
        return try decode(out, stderr: errText)
    }

    private static func drain(_ pipe: Pipe) async -> Data {
        await withCheckedContinuation { continuation in
            DispatchQueue.global(qos: .utility).async {
                let data = (try? pipe.fileHandleForReading.readToEnd()) ?? Data()
                continuation.resume(returning: data)
            }
        }
    }

    private static func waitForExit(_ process: Process) async {
        await withCheckedContinuation { continuation in
            process.terminationHandler = { _ in continuation.resume() }
            if !process.isRunning { process.terminationHandler = nil; continuation.resume() }
        }
    }

    private static func decode(_ data: Data, stderr: String) throws -> ClaudeReply {
        guard let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            let snippet = String(data: data.prefix(300), encoding: .utf8) ?? "<binary>"
            if snippet.localizedCaseInsensitiveContains("not logged in")
                || stderr.localizedCaseInsensitiveContains("not logged in") {
                throw ClaudeError.notLoggedIn
            }
            throw ClaudeError.malformedResponse(snippet)
        }
        let subtype = object["subtype"] as? String
        if subtype == "error_max_turns" { throw ClaudeError.maxTurnsExceeded }
        let text = object["result"] as? String
        if (object["is_error"] as? Bool) == true {
            let message = text ?? "is_error with no result"
            if message.localizedCaseInsensitiveContains("not logged in") {
                throw ClaudeError.notLoggedIn
            }
            throw ClaudeError.malformedResponse(message)
        }
        guard let text else { throw ClaudeError.malformedResponse("missing result field (subtype: \(subtype ?? "nil"))") }
        var structured: Data?
        if let structuredObject = object["structured_output"],
           JSONSerialization.isValidJSONObject(structuredObject) {
            structured = try? JSONSerialization.data(withJSONObject: structuredObject)
        }
        return ClaudeReply(
            text: text,
            sessionID: object["session_id"] as? String,
            structuredOutput: structured,
            costUSD: object["total_cost_usd"] as? Double,
            durationMs: object["duration_ms"] as? Int
        )
    }
    #endif
}

/// Two-priority counting semaphore. Interactive acquisitions may use every
/// slot and always outrank waiting background work; background acquisitions
/// (wiki, subject classification) are additionally capped so at least one slot
/// stays reachable for the reader at all times.
actor AsyncGate {
    enum Priority: Sendable { case interactive, background }

    private let capacity: Int
    private let backgroundCap: Int
    private var inUse = 0
    private var backgroundInUse = 0
    private var interactiveWaiters: [CheckedContinuation<Void, Never>] = []
    private var backgroundWaiters: [CheckedContinuation<Void, Never>] = []

    init(capacity: Int, backgroundCap: Int) {
        self.capacity = capacity
        self.backgroundCap = backgroundCap
    }

    func acquire(_ priority: Priority) async {
        switch priority {
        case .interactive:
            if inUse < capacity { inUse += 1; return }
            await withCheckedContinuation { interactiveWaiters.append($0) }
        case .background:
            if inUse < capacity && backgroundInUse < backgroundCap {
                inUse += 1
                backgroundInUse += 1
                return
            }
            await withCheckedContinuation { backgroundWaiters.append($0) }
        }
    }

    func release(_ priority: Priority) {
        if priority == .background { backgroundInUse -= 1 }
        if !interactiveWaiters.isEmpty {
            interactiveWaiters.removeFirst().resume() // slot handed off, inUse unchanged
        } else if !backgroundWaiters.isEmpty, backgroundInUse < backgroundCap {
            backgroundInUse += 1
            backgroundWaiters.removeFirst().resume() // slot handed off
        } else {
            inUse -= 1
        }
    }
}
