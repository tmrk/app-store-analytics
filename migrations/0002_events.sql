CREATE TABLE events (
  notification TEXT PRIMARY KEY NOT NULL,
  day TEXT NOT NULL,
  at TEXT NOT NULL,
  activity TEXT NOT NULL
) WITHOUT ROWID;

CREATE INDEX events_by_day ON events(day DESC, at DESC);
