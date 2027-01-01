import { readFileSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

/** Run the same queries and migrations in memory, including atomic D1 batches. */
export function databaseFor(...migrations: string[]) {
  const sqlite = new DatabaseSync(':memory:')
  for (const migration of migrations) {
    sqlite.exec(
      readFileSync(new URL('../migrations/' + migration + '.sql', import.meta.url), 'utf8'),
    )
  }

  function prepare(sql: string) {
    const statement = sqlite.prepare(sql)
    function bind(...args: SQLInputValue[]) {
      return {
        bind,
        first: () => statement.get(...args) ?? null,
        run: () => statement.run(...args),
        all: () => ({ results: statement.all(...args).map((row) => ({ ...row })) }),
      }
    }
    return bind()
  }

  function batch(statements: ReturnType<typeof prepare>[]) {
    sqlite.exec('BEGIN')
    try {
      const results = statements.map((statement) => statement.all())
      sqlite.exec('COMMIT')
      return results
    } catch (error) {
      sqlite.exec('ROLLBACK')
      throw error
    }
  }

  return { sqlite, DB: { prepare, batch } as unknown as D1Database }
}
