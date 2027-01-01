-- Keep each source's revision separate because Apple updates them independently.
CREATE TABLE analytics_counts (
  day TEXT NOT NULL,
  app TEXT NOT NULL,
  metric TEXT NOT NULL CHECK (metric IN ('downloads', 'impressions')),
  processed TEXT NOT NULL,
  total INTEGER NOT NULL CHECK (total >= 0),
  PRIMARY KEY (day, app, metric)
);

CREATE TABLE analytics_jobs (
  app TEXT NOT NULL,
  metric TEXT NOT NULL,
  checked INTEGER NOT NULL,
  status TEXT NOT NULL,
  PRIMARY KEY (app, metric)
);

-- A null retry time marks a complete instance.
CREATE TABLE analytics_instances (
  app TEXT NOT NULL,
  instance TEXT NOT NULL,
  retry INTEGER,
  PRIMARY KEY (app, instance)
);
