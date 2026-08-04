import XCTest
@testable import Freeloader

final class FocusStreamTunablesTests: XCTestCase {
    func testFocusSizeUsesCalmerScaleAndCap() {
        XCTAssertEqual(FocusStreamTunables.focusSize(for: 15), 32)
        XCTAssertEqual(FocusStreamTunables.focusSize(for: 24), 40.8, accuracy: 0.001)
        XCTAssertEqual(FocusStreamTunables.focusSize(for: 40), 52)
    }

    func testCenterLaneKeepsEqualSideLanesAvailable() {
        let width: CGFloat = 500
        let lane = FocusStreamTunables.centerLaneWidth(for: width, fontSize: 27)

        XCTAssertLessThanOrEqual(
            lane,
            width - FocusStreamTunables.minimumSideLaneWidth * 2
        )
        XCTAssertGreaterThan(
            lane - FocusStreamTunables.protectedGap * 2,
            0
        )
    }

    func testTransitionFinishesBeforeNextBeatAcrossSupportedPaces() {
        for wpm in stride(from: 200.0, through: 900.0, by: 25) {
            let duration = FocusStreamTunables.transitionDuration(wpm: wpm)
            let interval = 60 / wpm

            XCTAssertLessThan(duration, interval)
            XCTAssertLessThanOrEqual(duration, 0.08)
        }
    }
}
