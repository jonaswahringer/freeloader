import ExpoModulesCore

public final class ChapterTextModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ChapterText")

    View(ChapterTextView.self) {
      Events("onPosition", "onSelection")
      Prop("content") { (view: ChapterTextView, json: String) in view.show(json) }
      Prop("place") { (view: ChapterTextView, place: TextPlace?) in view.go(to: place) }
    }
  }
}

/// A character: its paragraph's index, and its offset in that paragraph's text, in UTF-16 units.
struct TextPlace: Record, Equatable {
  @Field var paragraph = 0
  @Field var offset = 0

  static func == (a: TextPlace, b: TextPlace) -> Bool { a.paragraph == b.paragraph && a.offset == b.offset }
}
