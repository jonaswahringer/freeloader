# Prototype: collections on the shelf

Type: prototype
Status: built and live-verified 2026-07-31
Blocked by: —

## Question

The HTML importer resolved the AOSA hierarchy by making each volume a real book. The shelf
still needs to preserve the fact that those volumes belong together, and readers also need to
make their own groups. A group must be recursive: the user can make an `SWE` collection that
contains the `AOSA` collection beside *The Pragmatic Programmer*.

## Decision

Use the Composite design pattern for shelf contents:

- A **Book** is a leaf. It can be opened for reading and has no shelf children.
- A **Library Collection** is a composite. It can contain books and other library collections.
- A root item is simply a book or collection with no parent collection.
- A collection cannot be moved into itself or any descendant.
- Moving an item changes only shelf membership; it never changes reading content or progress.
- Deleting a collection preserves its direct contents by moving them to its parent, or to the
  root when the deleted collection was already at the root.

The shelf opens a collection in place. The selected collection expands with SwiftUI's zoom
navigation transition, and the navigation bar provides the path back out. Users can create a
collection, move books or collections into any valid destination, and move them back to the
top level.

## Acceptance

1. Importing the AOSA index creates one `AOSA` collection containing one shelf book per
   supported volume.
2. Opening `AOSA` zooms into a shelf containing those volume books.
3. A user can create `SWE`, move `AOSA` and an existing book into it, then navigate
   `SWE` → `AOSA` → volume book.
4. The move UI does not offer the collection itself or its descendants as destinations.
5. Existing books migrate as root leaves and remain readable.
6. Deleting a collection does not delete its books or nested collections.

Related: 24 (shelf visual language), 50 (source-neutral book persistence), 52 (HTML/AOSA
import), 28 (preparation cards must remain visible at the root while imports run).

## Resolution — built and live-verified 2026-07-31

`LibraryCollection` is the recursive composite and `Book` is its leaf. Optional parent links
make the library a forest, so existing books migrate at the root. The model's move interface
rejects self/descendant destinations; the shelf uses that same interface to filter move
menus. Deleting a collection first moves its direct books and child collections to the
parent/root, preserving every reading object.

The shelf now creates root collections and subcollections, distinguishes duplicate
destination names with their full path, shows an honest empty state, and opens nested
collections with a directional scale/move transition plus breadcrumbs. Imports started
inside a collection stay in that collection.

`Tools/CollectionProbe` verifies nesting, leaf moves, root moves, and cycle rejection through
the real SwiftData model. The pre-existing on-disk store opened in the final app without the
temporary-store warning. The live acceptance path `SWE / AOSA / AOSA Volume 2` opened and
the volume remained readable.
