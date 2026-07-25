import SwiftUI

/// Ticket 24 — the shelf's own language.
///
/// Deliberately **cool** against the reading page's warm paper
/// (`ReadingPalette`, amber seed 38°): choosing a book and reading one are
/// different activities, so they get different rooms. Everything warm on this
/// screen is a *book* — covers carry the amber the page is made of — so the eye
/// lands on the books rather than the chrome, and opening one is a walk into
/// the warmth rather than a scene change into an unrelated app.
///
/// One seed hue (218°, cool against the page's 38°) drives every field color.
/// The accent is shared with the page on purpose: amber is the app's single
/// accent and it means the same thing in both rooms — *your place in the text*.
enum LibraryPalette {
    /// 218° — cool slate. Everything below is this hue at different weights.
    private static let seed = 0.605

    /// Top of the shelf field.
    static func shelf(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: seed, saturation: 0.14, brightness: 0.115)
            : Color(hue: seed, saturation: 0.045, brightness: 0.955)
    }

    /// Bottom of the shelf field — the gradient gives the surface a horizon
    /// instead of a flat fill, so the hero card reads as sitting *on* it.
    static func shelfDeep(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: seed, saturation: 0.20, brightness: 0.065)
            : Color(hue: seed, saturation: 0.075, brightness: 0.90)
    }

    static func shelfGradient(_ scheme: ColorScheme) -> LinearGradient {
        LinearGradient(
            colors: [shelf(scheme), shelfDeep(scheme)],
            startPoint: .top,
            endPoint: .bottom
        )
    }

    /// Raised surface for the hero card.
    static func card(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: seed, saturation: 0.13, brightness: 0.175)
            : Color(hue: seed, saturation: 0.015, brightness: 1.0)
    }

    static func ink(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: seed, saturation: 0.05, brightness: 0.94)
            : Color(hue: seed, saturation: 0.38, brightness: 0.16)
    }

    static func inkQuiet(_ scheme: ColorScheme) -> Color {
        ink(scheme).opacity(scheme == .dark ? 0.55 : 0.60)
    }

    /// Hairlines, empty progress tracks, card borders.
    static func hairline(_ scheme: ColorScheme) -> Color {
        ink(scheme).opacity(scheme == .dark ? 0.14 : 0.12)
    }

    /// The one accent, shared with the reading page by design.
    static func accent(_ scheme: ColorScheme) -> Color {
        ReadingPalette.brand(scheme)
    }
}
