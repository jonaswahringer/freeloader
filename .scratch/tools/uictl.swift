// uictl — synthetic input for agent-driven verification of Freeloader.
//
// Built and used by wayfinder sessions (see the map's Notes and the project
// memory): screenshots answer "what does it look like", this answers "what
// happens when the reader does X". Rebuilt here rather than in /tmp because
// /tmp is cleared and every session was paying to rediscover it.
//
//   swiftc -O .scratch/tools/uictl.swift -o /tmp/uictl
//
//   uictl click <x> <y>              single click at logical points
//   uictl dblclick <x> <y>           ONE event with clickCount 2 (two separate
//                                    clicks 0.4s apart are two cursor moves,
//                                    which in Freeloader only move the pacing
//                                    cursor and never raise the selection menu)
//   uictl drag <x1> <y1> <x2> <y2>   press, move in steps, release — the only
//                                    reliable way to raise the selection menu
//   uictl key <pid> <keycode> [cmd|shift|opt]
//                                    posted with postToPid: needs no focus and
//                                    disturbs nothing else on the desktop
//   uictl scrollat <x> <y> <lines>   scroll wheel at a point (negative = down)
//
// Coordinates are LOGICAL POINTS = screenshot pixels / 2 on this Retina display.
//
// Key codes used here: space 49, left 123, right 124, up 126, down 125,
// esc 53, return 36, tab 48, f 3, c 8.

import Cocoa

let args = Array(CommandLine.arguments.dropFirst())

func point(_ i: Int) -> CGPoint {
    CGPoint(x: Double(args[i]) ?? 0, y: Double(args[i + 1]) ?? 0)
}

func move(_ p: CGPoint) {
    CGEvent(mouseEventSource: nil, mouseType: .mouseMoved,
            mouseCursorPosition: p, mouseButton: .left)?.post(tap: .cghidEventTap)
}

func flags(_ names: [String]) -> CGEventFlags {
    var f: CGEventFlags = []
    for n in names {
        switch n {
        case "cmd": f.insert(.maskCommand)
        case "shift": f.insert(.maskShift)
        case "opt": f.insert(.maskAlternate)
        case "ctrl": f.insert(.maskControl)
        default: break
        }
    }
    return f
}

switch args.first {
case "click", "dblclick":
    let p = point(1)
    let clicks = args[0] == "dblclick" ? 2 : 1
    move(p)
    usleep(60_000)
    for type in [CGEventType.leftMouseDown, .leftMouseUp] {
        let e = CGEvent(mouseEventSource: nil, mouseType: type,
                        mouseCursorPosition: p, mouseButton: .left)
        e?.setIntegerValueField(.mouseEventClickState, value: Int64(clicks))
        e?.post(tap: .cghidEventTap)
        usleep(30_000)
    }

case "drag":
    let from = point(1), to = point(3)
    move(from)
    usleep(80_000)
    CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown,
            mouseCursorPosition: from, mouseButton: .left)?.post(tap: .cghidEventTap)
    let steps = 14
    for i in 1...steps {
        let t = Double(i) / Double(steps)
        let p = CGPoint(x: from.x + (to.x - from.x) * t,
                        y: from.y + (to.y - from.y) * t)
        CGEvent(mouseEventSource: nil, mouseType: .leftMouseDragged,
                mouseCursorPosition: p, mouseButton: .left)?.post(tap: .cghidEventTap)
        usleep(18_000)
    }
    CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp,
            mouseCursorPosition: to, mouseButton: .left)?.post(tap: .cghidEventTap)

case "key":
    guard let pid = pid_t(args[1]), let code = UInt16(args[2]) else { exit(2) }
    let mods = flags(Array(args.dropFirst(3)))
    for down in [true, false] {
        let e = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)
        e?.flags = mods
        e?.postToPid(pid)
        usleep(25_000)
    }

case "scrollat":
    let p = point(1)
    let lines = Int32(args[3]) ?? -3
    move(p)
    usleep(50_000)
    CGEvent(scrollWheelEvent2Source: nil, units: .line, wheelCount: 1,
            wheel1: lines, wheel2: 0, wheel3: 0)?.post(tap: .cghidEventTap)

default:
    print("usage: uictl click|dblclick|drag|key|scrollat ...")
    exit(1)
}
