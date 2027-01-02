-- Name each app from the sales reports when the settings list none.
CREATE TABLE apps (
  sku TEXT PRIMARY KEY NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  day TEXT NOT NULL
) STRICT;
