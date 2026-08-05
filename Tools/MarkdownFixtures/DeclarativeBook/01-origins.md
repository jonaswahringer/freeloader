# Origins

Markdown arrives with **author bold** and [a link](https://example.com), but
the stored reader keeps only the words that can be rendered honestly today.

Links come in two kinds: one that leaves for
[the web](https://example.com/elsewhere), and one that stays inside the book,
like [practice](02-practice.md) or [first principle](#first-principle).

## First principle

> Declared structure does not need repair.

- Keep a marker with every list item.
- Join a wrapped list item when it carries on.

1. Read the source.
2. Preserve the source's hierarchy.

```swift
let book = StructuredBook(title: "Declared")
```

![A map of the book](map.png)

| Source | Result |
| --- | --- |
| Markdown | Structured book |
