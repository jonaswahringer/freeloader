import AppKit
import ExpoModulesCore

/// A chapter in one NSTextView. React Native's own Text can't select across
/// paragraphs, and has no Look Up, Find or Services; NSTextView has all of them.
/// It draws what it is given: every decision about style is made in JavaScript.
final class ChapterTextView: ExpoView {
  private static let widestColumn: CGFloat = 680
  private static let narrowestMargin: CGFloat = 32

  private let onPosition = EventDispatcher()
  private let onSelection = EventDispatcher()

  private let scroll = NSScrollView()
  // TextKit 2 sets only what is on screen, which keeps long chapters quick.
  private let text = NSTextView(usingTextLayoutManager: true)
  private var chapter = StyledChapter.empty
  /// The pictures of the chapter. They stay when only the text size changes.
  private var library = PictureLibrary.empty
  private var isContentNew = false
  /// The first character on screen. It stays there when the window is resized.
  private var top = 0
  private var wanted: TextPlace?
  private var report: DispatchWorkItem?
  private var isMovingItself = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    text.isEditable = false
    text.isRichText = true
    text.usesFindBar = true
    text.isIncrementalSearchingEnabled = true
    text.drawsBackground = false
    text.isVerticallyResizable = true
    text.autoresizingMask = [.width]
    text.textContainer?.widthTracksTextView = true
    text.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude)
    text.setAccessibilityLabel("Chapter")
    scroll.documentView = text
    scroll.hasVerticalScroller = true
    scroll.drawsBackground = false
    scroll.contentView.postsBoundsChangedNotifications = true
    addSubview(scroll)
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(scrolled), name: NSView.boundsDidChangeNotification, object: scroll.contentView)
    center.addObserver(self, selector: #selector(selected), name: NSTextView.didChangeSelectionNotification, object: text)
  }

  /// The chapter's paragraphs, as styled-text.ts writes them.
  var content = "[]" {
    didSet { isContentNew = isContentNew || content != oldValue }
  }
  /// The pictures in them, by id.
  var pictures = "{}" {
    didSet {
      guard pictures != oldValue else { return }
      library = PictureLibrary(json: pictures) ?? .empty
      isContentNew = true
    }
  }

  func showContent() {
    guard isContentNew else { return }
    isContentNew = false
    guard let chapter = StyledChapter(json: content, pictures: library) else { return }
    // The same chapter in another size keeps its place.
    let place = wanted ?? (chapter.paragraphCount == self.chapter.paragraphCount ? self.chapter.place(at: top) : TextPlace())
    self.chapter = chapter
    text.textStorage?.setAttributedString(chapter.string)
    placeNumbers()
    wanted = place
    needsLayout = true
  }

  func go(to place: TextPlace?) {
    guard let place else { return }
    wanted = place
    needsLayout = true
  }

  override func layout() {
    super.layout()
    guard bounds.width > 0 else { return }
    let resized = scroll.frame != bounds
    isMovingItself = true
    defer { isMovingItself = false }
    if resized {
      scroll.frame = bounds
      let margin = max(Self.narrowestMargin, (scroll.contentSize.width - Self.widestColumn) / 2)
      text.textContainerInset = NSSize(width: margin, height: Self.narrowestMargin)
      placeNumbers()
    }
    if let place = wanted {
      wanted = nil
      top = chapter.location(of: place)
      moveToTop(top)
    } else if resized {
      moveToTop(top)
    }
  }

  private func placeNumbers() {
    guard let storage = text.textStorage, let container = text.textContainer, container.size.width > 0 else { return }
    chapter.placeNumbers(in: storage, width: container.size.width - 2 * container.lineFragmentPadding)
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    // So that arrow keys, Page Down and ⌘F work without a click first.
    if let window, window.firstResponder === window || window.firstResponder == nil { window.makeFirstResponder(text) }
  }

  // MARK: Position

  /// Text above the screen is only estimated until it is set, so one jump may land beside the target.
  private func moveToTop(_ location: Int) {
    guard location > 0 else { return scroll.contentView.scroll(to: .zero) }
    for _ in 0..<6 {
      guard let y = lineTop(at: location) else { return }
      // The view itself grows only after it has drawn, and can't scroll further than its height.
      let height = (text.textLayoutManager?.usageBoundsForTextContainer.maxY ?? 0) + 2 * text.textContainerInset.height
      if height > text.frame.height { text.setFrameSize(NSSize(width: text.frame.width, height: height)) }
      let highest = max(0, text.frame.height - scroll.contentSize.height)
      let target = min(y, highest)
      if abs(scroll.contentView.bounds.minY - target) < 1 { break }
      scroll.contentView.scroll(to: NSPoint(x: 0, y: target))
      text.textLayoutManager?.textViewportLayoutController.layoutViewport()
    }
    scroll.reflectScrolledClipView(scroll.contentView)
  }

  private func lineTop(at location: Int) -> CGFloat? {
    guard let manager = text.textLayoutManager, let content = manager.textContentManager,
          let start = content.location(content.documentRange.location, offsetBy: location) else { return nil }
    manager.ensureLayout(for: NSTextRange(location: start))
    guard let fragment = manager.textLayoutFragment(for: start) else { return nil }
    let offset = content.offset(from: fragment.rangeInElement.location, to: start)
    let line = fragment.textLineFragments.last { $0.characterRange.location <= offset }
    return fragment.layoutFragmentFrame.minY + (line?.typographicBounds.minY ?? 0) + text.textContainerOrigin.y
  }

  /// Asks the layout itself: `characterIndexForInsertion` answers with the end of
  /// the text for the empty margin above the first line.
  private func firstVisible() -> Int {
    let y = scroll.contentView.bounds.minY - text.textContainerOrigin.y + 2
    guard y > 0, let manager = text.textLayoutManager, let content = manager.textContentManager,
          let fragment = manager.textLayoutFragment(for: CGPoint(x: 0, y: y)) else { return 0 }
    let line = fragment.textLineFragments.last { fragment.layoutFragmentFrame.minY + $0.typographicBounds.minY <= y }
    return content.offset(from: content.documentRange.location, to: fragment.rangeInElement.location) + (line?.characterRange.location ?? 0)
  }

  @objc private func scrolled() {
    guard !isMovingItself else { return }
    top = firstVisible()
    // At most four times a second, and once after the last movement.
    guard report == nil else { return }
    let work = DispatchWorkItem { [weak self] in
      guard let self else { return }
      report = nil
      onPosition(body(chapter.place(at: top)))
    }
    report = work
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25, execute: work)
  }

  @objc private func selected() {
    let range = text.selectedRange()
    onSelection(["start": body(chapter.place(at: range.location)), "end": body(chapter.place(at: NSMaxRange(range)))])
  }

  private func body(_ place: TextPlace) -> [String: Any] { ["paragraph": place.paragraph, "offset": place.offset] }
}
