-- Replace a whole report atomically, including corrections that remove a country.
CREATE TABLE sales_reports (
  day TEXT PRIMARY KEY NOT NULL,
  portfolio TEXT NOT NULL,
  summary TEXT CHECK (summary IS NULL OR json_valid(summary)),
  attempted INTEGER NOT NULL,
  due INTEGER NOT NULL,
  state TEXT NOT NULL
) STRICT;
