-- Hold the latest reference rates for converting reported proceeds.
CREATE TABLE rates (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  checked INTEGER NOT NULL,
  day TEXT,
  quotes TEXT CHECK (quotes IS NULL OR json_valid(quotes))
) STRICT;
