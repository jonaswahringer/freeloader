# Freeloader Library

The library is the reader's durable shelf of readable books and the groups they use to
organize them.

## Language

**Book**:
A readable work with chapters, reading progress, and reader-created material. A book is a
leaf on the shelf and cannot contain other shelf items.
_Avoid_: Node, file

**Library Collection**:
A named shelf group that may contain books and other library collections. Collections carry
membership only; they do not own or erase the reading material inside them.
_Avoid_: Folder, book collection, container

**Root**:
The top level of the shelf, containing every book and library collection that has no parent
collection.
_Avoid_: Home folder, uncategorized

**Shelf Item**:
Either a book or a library collection when treated uniformly for browsing and organization.
_Avoid_: Entry, asset
