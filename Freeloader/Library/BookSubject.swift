import Foundation

/// Ticket 24 — what a book is *about*, used only to give it a face on the
/// shelf when there is no trustworthy cover image.
///
/// Two tiers produce it (see `SubjectClassifier`): a free keyword pass over the
/// title/author/chapter titles that runs everywhere and instantly, then — on
/// macOS, once the book's wiki exists — one cheap Claude call that reads the
/// generated study notes and overwrites the guess. The wiki knows what the book
/// is actually about; a title often doesn't.
enum BookSubject: String, CaseIterable, Codable, Sendable {
    case software
    case mathematics
    case science
    case dataScience
    case business
    case history
    case philosophy
    case adventure
    case romance
    case general

    /// SF Symbol drawn on the generated cover. Chosen to read at 20pt on a
    /// list thumbnail, not just at hero size.
    var symbolName: String {
        switch self {
        case .software:     "chevron.left.forwardslash.chevron.right"
        case .mathematics:  "function"
        case .science:      "atom"
        case .dataScience:  "chart.dots.scatter"
        case .business:     "chart.line.uptrend.xyaxis"
        case .history:      "building.columns"
        case .philosophy:   "brain"
        case .adventure:    "mountain.2"
        case .romance:      "sunset"
        case .general:      "book.closed"
        }
    }

    /// Spoken/`help` name — the icon alone is not an accessible label.
    var label: String {
        switch self {
        case .software:     "Software"
        case .mathematics:  "Mathematics"
        case .science:      "Science"
        case .dataScience:  "Data & machine learning"
        case .business:     "Business & economics"
        case .history:      "History"
        case .philosophy:   "Philosophy & psychology"
        case .adventure:    "Adventure"
        case .romance:      "Romance"
        case .general:      "General"
        }
    }

    // MARK: Tier 1 — free keyword pass

    /// Keywords are **word-prefix** stems, not substrings: "program" catches
    /// programming and programmer but "api" no longer catches *sap*ien*s* —
    /// which is how "Sapiens: A Brief History of Humankind" filed itself under
    /// software the first time this ran. Multi-word entries are matched as
    /// plain substrings; they're long enough to be safe.
    ///
    /// Scored by hit count; ties break in `allCases` order, and zero hits
    /// means `.general` rather than a confident wrong guess — a plain book
    /// glyph is honest, a wrong icon is not.
    private static let keywords: [BookSubject: [String]] = [
        .software: ["program", "code", "coding", "software", "developer", "engineer",
                    "swift", "python", "java", "rust", "javascript", "typescript",
                    "compiler", "refactor", "devops", "kubernetes", "docker", "linux",
                    "git", "agile", "architect", "design pattern", "algorithm",
                    "api", "backend", "frontend", "database", "spring", "framework"],
        .mathematics: ["math", "calculus", "algebra", "geometry", "topology",
                       "probability", "statistic", "theorem", "proof", "linear",
                       "discrete", "equation", "modeling", "simulation", "dynamical",
                       "chaos", "complex system", "network science"],
        .science: ["physics", "chemistry", "biology", "quantum", "neuroscience",
                   "astronomy", "evolution", "genetic", "cosmos", "molecul",
                   "relativity", "climate"],
        .dataScience: ["machine learning", "deep learning", "neural", "data",
                       "dataset", "tensorflow", "pytorch", "scikit", "analytics",
                       "artificial intelligence", "regression", "classification",
                       "clustering", "inference"],
        .business: ["business", "econom", "market", "startup", "finance", "invest",
                    "management", "leadership", "negotiat", "entrepreneur",
                    "strategy", "sales", "product manage", "money", "capital"],
        .history: ["history", "historical", "empire", "ancient", "civilization",
                   "revolution", "dynasty", "medieval", "century", "war of"],
        .philosophy: ["philosoph", "ethic", "stoic", "consciousness", "moral",
                      "psycholog", "mind", "habit", "meaning of", "existential",
                      "cognitive", "thinking", "attention", "memory"],
        .adventure: ["adventure", "journey", "expedition", "quest", "wilderness",
                     "survival", "voyage", "odyssey", "summit", "trail"],
        .romance: ["romance", "love", "heart", "kiss", "wedding", "bride",
                   "passion", "desire", "seduc"],
    ]

    static func heuristic(title: String, author: String?, chapterTitles: [String]) -> BookSubject {
        // Chapter titles are the strongest free signal a title-only guess has
        // ("Training Deep Neural Nets" says more than the book's name), so they
        // are weighted the same as the title rather than treated as filler.
        var haystack = title.lowercased()
        if let author { haystack += " " + author.lowercased() }
        haystack += " " + chapterTitles.prefix(40).joined(separator: " ").lowercased()
        let tokens = haystack.split { !$0.isLetter && !$0.isNumber }

        var best: BookSubject = .general
        var bestScore = 0
        for subject in allCases {
            guard let stems = keywords[subject] else { continue }
            let score = stems.reduce(into: 0) { total, stem in
                let hit = stem.contains(" ")
                    ? haystack.contains(stem)
                    : tokens.contains { $0.hasPrefix(stem) }
                if hit { total += 1 }
            }
            if score > bestScore {
                bestScore = score
                best = subject
            }
        }
        return best
    }
}
