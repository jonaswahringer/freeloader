// Drives an app from the inside for checks: keys, mouse, scrolling, drops, and
// what is selected or focused. It is a library that device-check/drive.sh loads
// into the app at launch, so the app itself holds no test code and macOS needs to
// grant no Accessibility access. It reads one command per line and answers in one.
//
// It never uses the real clipboard.
#import <AppKit/AppKit.h>
#import <objc/runtime.h>
#import <QuartzCore/QuartzCore.h>
#import <mach/mach.h>
#import <sys/sysctl.h>
#pragma clang diagnostic ignored "-Wobjc-protocol-method-implementation"

static double processStart(void) {
  struct kinfo_proc info;
  size_t size = sizeof info;
  int query[] = {CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()};
  sysctl(query, 4, &info, &size, NULL, 0);
  return info.kp_proc.p_starttime.tv_sec + info.kp_proc.p_starttime.tv_usec / 1e6;
}

static void say(NSString *format, ...) {
  va_list arguments;
  va_start(arguments, format);
  NSString *line = [[NSString alloc] initWithFormat:format arguments:arguments];
  va_end(arguments);
  line = [[line stringByReplacingOccurrencesOfString:@"\n" withString:@"⏎"] stringByReplacingOccurrencesOfString:@"\u2029" withString:@"⏎"];
  fprintf(stdout, "> %s\n", line.UTF8String);
  fflush(stdout);
}

static NSWindow *front(void) {
  if (NSApp.keyWindow) return NSApp.keyWindow;
  for (NSWindow *window in NSApp.orderedWindows)
    if (window.canBecomeKeyWindow) return window;
  return nil;
}

static void walk(NSView *view, void (^visit)(NSView *)) {
  visit(view);
  for (NSView *child in view.subviews) walk(child, visit);
}

/// The text view of the chapter, or the largest scroll view's content.
static NSTextView *chapterText(void) {
  __block NSTextView *found = nil;
  walk(front().contentView, ^(NSView *view) {
    if ([view isKindOfClass:NSTextView.class] && ((NSTextView *)view).string.length > found.string.length) found = (NSTextView *)view;
  });
  return found;
}

static NSScrollView *widestScroll(void) {
  __block NSScrollView *found = nil;
  walk(front().contentView, ^(NSView *view) {
    if ([view isKindOfClass:NSScrollView.class] && view.frame.size.width > found.frame.size.width) found = (NSScrollView *)view;
  });
  return found;
}

#pragma mark Events

static NSEventModifierFlags flags(NSString *names) {
  NSEventModifierFlags result = 0;
  if ([names containsString:@"cmd"]) result |= NSEventModifierFlagCommand;
  if ([names containsString:@"alt"]) result |= NSEventModifierFlagOption;
  if ([names containsString:@"shift"]) result |= NSEventModifierFlagShift;
  if ([names containsString:@"ctrl"]) result |= NSEventModifierFlagControl;
  return result;
}

static void key(NSString *name, NSString *modifiers) {
  NSDictionary<NSString *, NSArray *> *special = @{
    @"tab" : @[ @"\t", @48 ], @"space" : @[ @" ", @49 ], @"return" : @[ @"\r", @36 ], @"escape" : @[ @"\e", @53 ],
    @"down" : @[ @"\uF701", @125 ], @"up" : @[ @"\uF700", @126 ], @"pagedown" : @[ @"\uF72D", @121 ], @"end" : @[ @"\uF72B", @119 ], @"home" : @[ @"\uF729", @115 ],
  };
  NSString *characters = special[name] ? special[name][0] : name;
  unsigned short code = special[name] ? [special[name][1] unsignedShortValue] : 0;
  for (NSNumber *type in @[ @(NSEventTypeKeyDown), @(NSEventTypeKeyUp) ])
    [NSApp sendEvent:[NSEvent keyEventWithType:type.unsignedIntegerValue location:NSZeroPoint modifierFlags:flags(modifiers) timestamp:NSProcessInfo.processInfo.systemUptime
                                  windowNumber:front().windowNumber context:nil characters:characters charactersIgnoringModifiers:characters isARepeat:NO keyCode:code]];
}

/// `x` and `y` count from the top left of the window's content.
static NSEvent *mouse(NSEventType type, double x, double y, int clicks, NSEventModifierFlags modifiers) {
  NSWindow *window = front();
  return [NSEvent mouseEventWithType:type location:NSMakePoint(x, window.contentView.frame.size.height - y) modifierFlags:modifiers
                           timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window.windowNumber context:nil eventNumber:0 clickCount:clicks pressure:1];
}

static void click(double x, double y, int clicks, NSEventModifierFlags modifiers) {
  for (int i = 1; i <= clicks; i++) {
    // Views that track the mouse take the release from the queue.
    [NSApp postEvent:mouse(NSEventTypeLeftMouseUp, x, y, i, modifiers) atStart:NO];
    [NSApp sendEvent:mouse(NSEventTypeLeftMouseDown, x, y, i, modifiers)];
  }
}

static void drag(double x0, double y0, double x1, double y1) {
  for (int i = 1; i <= 10; i++) [NSApp postEvent:mouse(NSEventTypeLeftMouseDragged, x0 + (x1 - x0) * i / 10, y0 + (y1 - y0) * i / 10, 1, 0) atStart:NO];
  [NSApp postEvent:mouse(NSEventTypeLeftMouseUp, x1, y1, 1, 0) atStart:NO];
  [NSApp sendEvent:mouse(NSEventTypeLeftMouseDown, x0, y0, 1, 0)];
}

#pragma mark Dropping a file

@interface Drop : NSObject <NSDraggingInfo>
@property NSPasteboard *draggingPasteboard;
@property NSPoint draggingLocation;
@end
@implementation Drop
@synthesize draggingFormation, animatesToDestination, numberOfValidItemsForDrop;
- (NSWindow *)draggingDestinationWindow { return front(); }
- (NSDragOperation)draggingSourceOperationMask { return NSDragOperationEvery; }
- (NSPoint)draggedImageLocation { return self.draggingLocation; }
- (NSImage *)draggedImage { return nil; }
- (id)draggingSource { return nil; }
- (NSInteger)draggingSequenceNumber { return 1; }
- (void)slideDraggedImageTo:(NSPoint)point {}
- (NSSpringLoadingHighlight)springLoadingHighlight { return NSSpringLoadingHighlightNone; }
- (void)resetSpringLoading {}
- (void)enumerateDraggingItemsWithOptions:(NSDraggingItemEnumerationOptions)options forView:(NSView *)view classes:(NSArray<Class> *)classes
                            searchOptions:(NSDictionary *)search usingBlock:(void (^)(NSDraggingItem *, NSInteger, BOOL *))block {}
@end

static void drop(NSString *path) {
  NSPasteboard *board = [NSPasteboard pasteboardWithUniqueName];
  [board writeObjects:@[ [NSURL fileURLWithPath:path] ]];
  Drop *info = [Drop new];
  info.draggingPasteboard = board;
  NSSize size = front().contentView.frame.size;
  info.draggingLocation = NSMakePoint(size.width * 0.6, size.height / 2);
  // As AppKit does: the deepest view there that takes this type.
  NSView *view = [front().contentView hitTest:info.draggingLocation];
  while (view && ![view.registeredDraggedTypes firstObjectCommonWithArray:board.types]) view = view.superview;
  if (!view) return say(@"drop: no view takes files");
  NSDragOperation operation = [view draggingEntered:info];
  BOOL done = operation != NSDragOperationNone && (![view respondsToSelector:@selector(prepareForDragOperation:)] || [view prepareForDragOperation:info]) && [view performDragOperation:info];
  say(@"drop: %@ operation %lu accepted %d", view.className, (unsigned long)operation, done);
  [board releaseGlobally];
}

#pragma mark Scrolling

/// Scrolls as a fling does, by the same call that a trackpad's events end in, 60 times
/// a second. It measures how long the main thread works for each step, which has to stay
/// under 16.7 ms. It can't use the screen's own clock, which stands still while the
/// screen is off.
static void fling(NSScrollView *scroll, double speed, double seconds) {
  const double frame = 1 / 60.0;
  NSMutableArray<NSNumber *> *work = [NSMutableArray new];
  double end = CACurrentMediaTime() + seconds;
  while (CACurrentMediaTime() < end) {
    double start = CACurrentMediaTime();
    CGEventRef wheel = CGEventCreateScrollWheelEvent(NULL, kCGScrollEventUnitPixel, 1, (int32_t)(-speed * frame));
    CGEventSetIntegerValueField(wheel, kCGScrollWheelEventIsContinuous, 1);
    [scroll scrollWheel:[NSEvent eventWithCGEvent:wheel]];
    CFRelease(wheel);
    [scroll.window displayIfNeeded];
    [CATransaction flush];
    // What React Native and the app do in answer belongs to the same frame.
    while (CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0, true) == kCFRunLoopRunHandledSource) {}
    [work addObject:@((CACurrentMediaTime() - start) * 1000)];
    CFRunLoopRunInMode(kCFRunLoopDefaultMode, MAX(0, start + frame - CACurrentMediaTime()), false);
  }
  [work sortUsingSelector:@selector(compare:)];
  NSUInteger late = [work indexesOfObjectsPassingTest:^BOOL(NSNumber *ms, NSUInteger i, BOOL *stop) { return ms.doubleValue > frame * 1000; }].count;
  say(@"scrolled to %.0f of %.0f in %lu steps, work per step: median %.1f, 99%% %.1f, most %.1f ms, over 16.7 ms: %lu",
      scroll.contentView.bounds.origin.y, scroll.documentView.frame.size.height, (unsigned long)work.count,
      work[work.count / 2].doubleValue, work[work.count * 99 / 100].doubleValue, work.lastObject.doubleValue, (unsigned long)late);
}

/// The app draws its own front window into a picture, title bar included. That is
/// not a recording of the screen, so it needs no permission and works behind a lock
/// screen, but blurred materials come out plain.
static void shot(NSString *path) {
  NSView *frame = front().contentView.superview;
  [CATransaction flush];
  NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:frame.bounds.size.width * 2 pixelsHigh:frame.bounds.size.height * 2 bitsPerSample:8
                                                                samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
  bitmap.size = frame.bounds.size;
  [frame.effectiveAppearance performAsCurrentDrawingAppearance:^{
    [frame.layer renderInContext:[NSGraphicsContext graphicsContextWithBitmapImageRep:bitmap].CGContext];
  }];
  [[bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:path atomically:YES];
  say(@"shot %@ %ldx%ld", path.lastPathComponent, (long)bitmap.pixelsWide, (long)bitmap.pixelsHigh);
}

#pragma mark Commands

static void listMenu(NSMenu *menu, NSString *indent, NSMutableString *out) {
  [menu update];
  for (NSMenuItem *item in menu.itemArray) {
    if (item.isHidden) continue;
    if (item.isSeparatorItem) continue;
    NSString *modifiers = item.keyEquivalent.length == 0 ? @"" : [NSString stringWithFormat:@" [%@%@%@%@%@]",
      item.keyEquivalentModifierMask & NSEventModifierFlagControl ? @"⌃" : @"", item.keyEquivalentModifierMask & NSEventModifierFlagOption ? @"⌥" : @"",
      item.keyEquivalentModifierMask & NSEventModifierFlagShift ? @"⇧" : @"", item.keyEquivalentModifierMask & NSEventModifierFlagCommand ? @"⌘" : @"", item.keyEquivalent.uppercaseString];
    [out appendFormat:@"%@%@%@%@%@; ", indent, item.title, modifiers, item.isEnabled ? @"" : @" (off)", item.state == NSControlStateValueOn ? @" ✓" : @""];
    if (item.submenu) listMenu(item.submenu, @"› ", out);
  }
}

static NSString *describe(id responder) {
  NSString *label = [responder isKindOfClass:NSView.class] ? [responder accessibilityLabel] : nil;
  return [NSString stringWithFormat:@"%@ \"%@\"", [responder className], label ?: @""];
}

static void run(NSArray<NSString *> *words, NSString *rest) {
  NSString *command = words[0];
  double (^number)(NSUInteger) = ^(NSUInteger i) { return i < words.count ? words[i].doubleValue : 0; };
  NSTextView *text = chapterText();
  if ([command isEqual:@"key"]) key(words[1], words.count > 2 ? words[2] : @"");
  else if ([command isEqual:@"click"]) click(number(1), number(2), MAX(1, (int)number(3)), words.count > 4 ? flags(words[4]) : 0);
  else if ([command isEqual:@"drag"]) drag(number(1), number(2), number(3), number(4));
  else if ([command isEqual:@"drop"]) drop(rest);
  else if ([command isEqual:@"shot"]) shot(rest);
  else if ([command isEqual:@"open"]) [NSApp.delegate application:NSApp openURLs:@[ [NSURL fileURLWithPath:rest] ]];
  else if ([command isEqual:@"frame"]) [front() setFrame:NSMakeRect(number(1), number(2), number(3), number(4)) display:YES];
  else if ([command isEqual:@"dark"]) NSApp.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
  else if ([command isEqual:@"light"]) NSApp.appearance = [NSAppearance appearanceNamed:NSAppearanceNameAqua];
  else if ([command isEqual:@"menus"]) {
    NSMutableString *out = [NSMutableString new];
    listMenu(NSApp.mainMenu, @"", out);
    say(@"menus: %@", out);
  } else if ([command isEqual:@"contextmenu"]) {
    NSMutableString *out = [NSMutableString new];
    listMenu([text menuForEvent:mouse(NSEventTypeRightMouseDown, number(1), number(2), 1, 0)], @"", out);
    say(@"contextmenu: %@", out);
  } else if ([command isEqual:@"windows"]) {
    for (NSWindow *window in NSApp.windows)
      if (window.isVisible && [window isKindOfClass:NSOpenPanel.class]) say(@"open panel%@", window.isKeyWindow ? @" key" : @"");
    for (NSWindow *window in NSApp.orderedWindows)
      if (window.isVisible) say(@"window %ld \"%@\" %@%@ file %@", (long)window.windowNumber, window.title, NSStringFromRect(window.frame), window.isKeyWindow ? @" key" : @"", window.representedURL.lastPathComponent);
  } else if ([command isEqual:@"selection"]) {
    NSResponder *responder = front().firstResponder;
    NSTextView *selected = [responder isKindOfClass:NSTextView.class] ? (NSTextView *)responder : text;
    NSRange range = selected.selectedRange;
    // What Copy would put on the clipboard, on one of our own.
    NSPasteboard *board = [NSPasteboard pasteboardWithUniqueName];
    if (range.length > 0) [selected writeSelectionToPasteboard:board types:selected.writablePasteboardTypes];
    say(@"selection %@ in %@, copies \"%@\"", NSStringFromRange(range), describe(responder), [board stringForType:NSPasteboardTypeString]);
    [board releaseGlobally];
  } else if ([command isEqual:@"focus"]) say(@"focus: %@", describe(front().firstResponder));
  else if ([command isEqual:@"focuson"]) {
    walk(front().contentView, ^(NSView *each) {
      if (each.acceptsFirstResponder && [each.accessibilityLabel isEqual:rest]) say(@"focus on \"%@\" %d", rest, [front() makeFirstResponder:each]);
    });
  } else if ([command isEqual:@"keyviews"]) {
    // Every stop Tab makes, and whether macOS lets Tab stop at more than text fields.
    say(@"full keyboard access %d", NSApp.isFullKeyboardAccessEnabled);
    NSButton *button = [NSButton buttonWithTitle:@"Plain" target:nil action:nil];
    [front().contentView addSubview:button];
    say(@"for comparison, an AppKit button can be a stop %d", button.canBecomeKeyView);
    [button removeFromSuperview];
    NSView *view = text;
    for (int i = 0; i < 12 && view; i++, view = view.nextValidKeyView) say(@"stop %@ \"%@\"", view.className, view.accessibilityLabel);
    walk(front().contentView, ^(NSView *each) {
      if (each.acceptsFirstResponder) say(@"accepts focus: %@ \"%@\" can be a stop %d", each.className, each.accessibilityLabel, each.canBecomeKeyView);
    });
  }
  else if ([command isEqual:@"lookup"]) {
    [text showDefinitionForAttributedString:[text.textStorage attributedSubstringFromRange:text.selectedRange] atPoint:NSMakePoint(200, 200)];
    say(@"lookup asked");
  } else if ([command isEqual:@"top"]) {
    // Below the margin above the first line, for which AppKit answers with the end of the text.
    CGFloat y = MAX(text.enclosingScrollView.contentView.bounds.origin.y, text.textContainerOrigin.y) + 2;
    NSUInteger at = [text characterIndexForInsertionAtPoint:NSMakePoint(text.textContainerOrigin.x + 1, y)];
    NSString *string = text.string;
    say(@"top line at %lu: \"%@\"", (unsigned long)at, [string substringWithRange:NSMakeRange(at, MIN(60, string.length - at))]);
  } else if ([command isEqual:@"text"]) say(@"text: %lu characters, TextKit %d", (unsigned long)text.string.length, text.textLayoutManager ? 2 : 1);
  else if ([command isEqual:@"scrollto"]) {
    NSScrollView *scroll = widestScroll();
    [scroll.contentView scrollToPoint:NSMakePoint(0, number(1) * MAX(0, scroll.documentView.frame.size.height - scroll.contentSize.height))];
    [scroll reflectScrolledClipView:scroll.contentView];
  } else if ([command isEqual:@"fling"]) fling(widestScroll(), number(1), number(2));
  else if ([command isEqual:@"memory"]) {
    task_vm_info_data_t info;
    mach_msg_type_number_t count = TASK_VM_INFO_COUNT;
    task_info(mach_task_self(), TASK_VM_INFO, (task_info_t)&info, &count);
    say(@"memory %.0f MB", info.phys_footprint / 1048576.0);
  } else if ([command isEqual:@"accent"]) {
    NSColor *accent = [NSColor.controlAccentColor colorUsingColorSpace:NSColorSpace.sRGBColorSpace];
    say(@"accent %.2f %.2f %.2f", accent.redComponent, accent.greenComponent, accent.blueComponent);
  } else if ([command isEqual:@"quit"]) [NSApp terminate:nil];
  else say(@"unknown command %@", command);
}

/// Reports once text or a start screen can be seen, which is when a reader would say it has started.
static void watchForText(void) {
  static BOOL seen = NO;
  dispatch_source_t timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_main_queue());
  dispatch_source_set_timer(timer, DISPATCH_TIME_NOW, 5 * NSEC_PER_MSEC, NSEC_PER_MSEC);
  dispatch_source_set_event_handler(timer, ^{
    static BOOL window = NO;
    if (!window && front().isVisible) {
      window = YES;
      say(@"first window after %.0f ms", (NSDate.date.timeIntervalSince1970 - processStart()) * 1000);
    }
    __block BOOL found = chapterText().string.length > 0;
    walk(front().contentView, ^(NSView *view) { found = found || [view.className containsString:@"Paragraph"]; });
    if (!found || seen) return;
    seen = YES;
    [CATransaction flush];
    say(@"first text after %.0f ms", (NSDate.date.timeIntervalSince1970 - processStart()) * 1000);
    dispatch_source_cancel(timer);
  });
  dispatch_resume(timer);
}

/// "native text" or "react text": whether the front window shows some.
static BOOL shows(NSString *what) {
  __block BOOL found = NO;
  dispatch_sync(dispatch_get_main_queue(), ^{
    if ([what hasPrefix:@"native"]) found = chapterText().string.length > 0;
    else walk(front().contentView, ^(NSView *view) { found = found || [view.className containsString:@"ParagraphSelectable"]; });
    [front() displayIfNeeded];
    [CATransaction flush];
  });
  return found;
}

@implementation NSDocumentController (Check)
/// The list of recent files belongs to the user, and is shared by all apps.
- (void)noteNewRecentDocumentURL:(NSURL *)url { say(@"recent file %@", url.lastPathComponent); }
@end

__attribute__((constructor)) static void start(void) {
  dispatch_async(dispatch_get_main_queue(), ^{ watchForText(); });
  NSThread *thread = [[NSThread alloc] initWithBlock:^{
    double sent = CACurrentMediaTime();
    char *line = NULL;
    size_t capacity = 0;
    ssize_t length;
    while ((length = getline(&line, &capacity, stdin)) > 0) {
      NSString *command = [[[NSString alloc] initWithBytes:line length:length encoding:NSUTF8StringEncoding] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
      if (command.length == 0) continue;
      NSArray<NSString *> *words = [command componentsSeparatedByString:@" "];
      NSString *rest = words.count > 1 ? [command substringFromIndex:words[0].length + 1] : @"";
      if ([words[0] isEqual:@"wait"]) [NSThread sleepForTimeInterval:rest.doubleValue];
      else if ([words[0] isEqual:@"until"]) {
        while (CACurrentMediaTime() < sent + 30 && !shows(rest)) usleep(5000);
        say(@"%@ after %.0f ms", rest, (CACurrentMediaTime() - sent) * 1000);
      } else {
        sent = CACurrentMediaTime();
        // Not dispatch_sync: a click can start a loop that only ends with the next event.
        CFRunLoopPerformBlock(CFRunLoopGetMain(), kCFRunLoopCommonModes, ^{ run(words, rest); });
        CFRunLoopWakeUp(CFRunLoopGetMain());
        if (![words[0] isEqual:@"open"] && ![words[0] isEqual:@"key"]) [NSThread sleepForTimeInterval:[words[0] isEqual:@"fling"] ? words[2].doubleValue + 0.5 : 0.15];
      }
    }
  }];
  [thread start];
}
