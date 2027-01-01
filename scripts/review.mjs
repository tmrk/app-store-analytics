import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const git = (...args) => execFileSync('git', args, { maxBuffer: 24_000_000 })
const files = git('ls-files', '-z').toString().split('\0').filter(Boolean)
const staged = process.argv.includes('--staged')
const read = (file) => (staged ? git('show', ':' + file) : readFileSync(file))
const rules = [
  /[\u2014]|\b(seamless|robust|leverage|delve|elevate|empower|unlock|game-changing|cutting-edge|meticulously crafted)\b/i,
  /co-authored-by:|generated.by\s|\b(claude|chatgpt|openai|codex|astra)\b/i,
  /-----BEGIN (?:\w+ )?PRIVATE KEY-----|gh[pousr]_[\w]{30}|github_pat_|AKIA[A-Z\d]{16}/,
  /\b[a-f\d]{32}\b|\b[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\b/i,
  /[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i,
]
for (const file of files) {
  if (/(^|\/)(\.env|\.dev.vars)|\.(pem|p8|key|sqlite)$/.test(file)) throw Error('Remove ' + file)
  if (/\.(png|ico)$/.test(file) || file === 'scripts/review.mjs' || file === 'LICENSE') continue
  read(file)
    .toString()
    .split('\n')
    .forEach((line, i) => {
      const text = line
        .replaceAll('CLAUDE.md', '')
        .replaceAll(/\b[\w.+-]+@example\.(com|org|net)\b/g, '')
      if (rules.some((rule, j) => !(file === 'package-lock.json' && j !== 2) && rule.test(text))) {
        console.error(file + ' line ' + (i + 1) + ' needs review')
        process.exitCode = 1
      }
    })
}
if (!read('CLAUDE.md').equals(read('AGENTS.md'))) throw Error('Contribution rules differ')
