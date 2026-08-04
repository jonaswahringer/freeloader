import SwiftUI

// The menu bar the app never had.
//
// Every reading action was bound locally, on a hidden button inside
// `ReadingView` — which works, but means the keyboard map exists nowhere a
// reader can see it. Tooltips are hover-only, so on a first run the app is a
// page with no visible instructions and a set of keys you have to be told
// about. The menu bar is the platform's own answer to that: it lists the verb,
// it lists the key, and it costs nothing to look at.
//
// The scenes publish their capabilities through `@FocusedValue` rather than
// through a shared observable. A focused value is scoped to the window that
// owns it, so a second window reading a different book gets its own commands,
// and the menu items grey out on their own the moment no book is open — which
// is the behaviour a Mac user expects and the thing a global singleton would
// get wrong.

// MARK: Reading

/// What the reading view can do on the menu bar's behalf. `nil` members are
/// the actions that don't apply right now (no next chapter, nothing to undo),
/// and the menu renders them disabled without needing to know why.
struct ReadingCommandActions {
    var isPlaying: Bool = false
    var togglePlay: (() -> Void)?
    var back: (() -> Void)?
    var forward: (() -> Void)?
    var nextChapter: (() -> Void)?
    var previousChapter: (() -> Void)?
    var faster: (() -> Void)?
    var slower: (() -> Void)?
    var biggerText: (() -> Void)?
    var smallerText: (() -> Void)?
    var find: (() -> Void)?
    /// Whether the frontmost book is currently in Focus Stream, so the menu
    /// item can carry the platform's checkmark for an on/off state.
    var focusStream: Bool = false
    var toggleFocusStream: (() -> Void)?
}

struct ReadingCommandsKey: FocusedValueKey {
    typealias Value = ReadingCommandActions
}

/// What the shelf can do. Kept separate from the reading set so that importing
/// stays available while a book is open — it is the one library action that
/// makes sense from anywhere.
struct LibraryCommandActions {
    var importBook: (() -> Void)?
}

struct LibraryCommandsKey: FocusedValueKey {
    typealias Value = LibraryCommandActions
}

extension FocusedValues {
    var readingCommands: ReadingCommandActions? {
        get { self[ReadingCommandsKey.self] }
        set { self[ReadingCommandsKey.self] = newValue }
    }

    var libraryCommands: LibraryCommandActions? {
        get { self[LibraryCommandsKey.self] }
        set { self[LibraryCommandsKey.self] = newValue }
    }
}

// MARK: Menus

struct FreeloaderCommands: Commands {
    @FocusedValue(\.readingCommands) private var reading
    @FocusedValue(\.libraryCommands) private var library

    var body: some Commands {
        // ⌘O is the first thing a Mac user presses when an app's whole input is
        // a file. It goes *after* the stock group rather than replacing it —
        // replacing would take New Window (⌘N) down with it, and a second
        // window on a second book is a reasonable thing to want.
        CommandGroup(after: .newItem) {
            Button("Import Book…") { library?.importBook?() }
                .keyboardShortcut("o", modifiers: .command)
                .disabled(library?.importBook == nil)
        }

        // Every shortcut here carries a modifier, and that is not a style
        // choice. AppKit runs the menu's key equivalents from `sendEvent`,
        // ahead of the responder chain, so a bare Space on "Play" would be
        // swallowed before it ever reached the note composer — the reader
        // could not type a space in their own note. Space and the arrow keys
        // stay bound locally inside `ReadingView`, where they are already
        // gated on "no field has focus"; the menu offers a modified twin so
        // the action is still discoverable.
        CommandMenu("Reading") {
            Button(reading?.isPlaying == true ? "Pause" : "Play") { reading?.togglePlay?() }
                .keyboardShortcut("p", modifiers: .command)
                .disabled(reading?.togglePlay == nil)

            // A Toggle rather than a Button so the menu shows the mode's
            // on/off state the way the platform says to — a checkmark.
            Toggle("Focus Stream", isOn: Binding(
                get: { reading?.focusStream == true },
                set: { _ in reading?.toggleFocusStream?() }
            ))
            .keyboardShortcut("f", modifiers: [.command, .shift])
            .disabled(reading?.toggleFocusStream == nil)

            Divider()

            Button("Back") { reading?.back?() }
                .keyboardShortcut(.leftArrow, modifiers: [.command, .option])
                .disabled(reading?.back == nil)
            Button("Forward") { reading?.forward?() }
                .keyboardShortcut(.rightArrow, modifiers: [.command, .option])
                .disabled(reading?.forward == nil)

            Divider()

            Button("Next Chapter") { reading?.nextChapter?() }
                .keyboardShortcut("]", modifiers: .command)
                .disabled(reading?.nextChapter == nil)
            Button("Previous Chapter") { reading?.previousChapter?() }
                .keyboardShortcut("[", modifiers: .command)
                .disabled(reading?.previousChapter == nil)

            Divider()

            Button("Read Faster") { reading?.faster?() }
                .keyboardShortcut(.upArrow, modifiers: [.command, .option])
                .disabled(reading?.faster == nil)
            Button("Read Slower") { reading?.slower?() }
                .keyboardShortcut(.downArrow, modifiers: [.command, .option])
                .disabled(reading?.slower == nil)

            Divider()

            // The most reflexive pair in any reader — worth the plainest keys
            // left on the board.
            Button("Bigger Text") { reading?.biggerText?() }
                .keyboardShortcut("+", modifiers: .command)
                .disabled(reading?.biggerText == nil)
            Button("Smaller Text") { reading?.smallerText?() }
                .keyboardShortcut("-", modifiers: .command)
                .disabled(reading?.smallerText == nil)
        }

        CommandGroup(after: .textEditing) {
            Button("Find in Book…") { reading?.find?() }
                .keyboardShortcut("f", modifiers: .command)
                .disabled(reading?.find == nil)
        }
    }
}
