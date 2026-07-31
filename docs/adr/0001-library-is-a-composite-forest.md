# Model the library as a composite forest

The shelf uses one recursive hierarchy: books are leaves, library collections are composites,
and either may sit at the root. We chose a forest instead of tags or many-to-many membership
because navigation has one unambiguous path, moving a subtree is predictable, and an imported
book series can stay together while still being nested inside a reader-created collection.
Collection deletion preserves and reparents its contents because collections organize reading
material; they do not own it.
