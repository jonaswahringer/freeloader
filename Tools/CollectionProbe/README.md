# Collection probe

Runs the real SwiftData collection model in memory and checks the Composite contract: a
collection can contain another collection and a book, both item types can return to the root,
and a collection cannot move below its own descendant.

```sh
swiftc -O -parse-as-library -o /tmp/collection-probe \
  $(rg --files Freeloader -g '*.swift' | rg -v 'FreeloaderApp.swift$') \
  Tools/CollectionProbe/main.swift \
  && /tmp/collection-probe
```
