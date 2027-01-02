import { execFileSync } from 'node:child_process'
import { smoke } from './smoke.mjs'
import {
  cpSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  statSync,
  realpathSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

const [input, revision] = process.argv.slice(2)
const dry = input === '--dry-run'
const run = (bin, args) => execFileSync(bin, args, { stdio: 'inherit' })
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
function privatePath(file) {
  const path = realpathSync(file)
  assert(!path.startsWith(realpathSync('.') + sep), 'Keep private files outside the checkout')
  assert(!(statSync(path).mode & 0o077), 'Private files require chmod 600')
  return path
}
if (!dry) {
  assert(
    input && /^[a-f0-9]{40}$/.test(revision),
    'Provide an external configuration file and reviewed full commit hash',
  )
  assert(!git('status', '--porcelain'), 'Use a clean checkout')
  assert(git('rev-parse', 'HEAD') === revision, 'Check the reviewed revision')
  assert(
    git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0] === revision,
    'Review the current main branch first',
  )
}
const publicEnv = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) =>
      !key.startsWith('CLOUDFLARE_') && !key.startsWith('APPLE_') && !key.startsWith('CF_'),
  ),
)
execFileSync('npm', ['run', 'check'], { stdio: 'inherit', env: publicEnv })
const settings = dry
  ? {
      prefix: 'test-store',
      host: 'dashboard.example.org',
      team: 'example',
      audience: 'test',
      email: 'reader@example.org',
      account: '0'.repeat(32),
      database: randomUUID(),
      subdomain: 'example',
      mode: 'live',
      apps: [{ id: '1', name: 'Sample', sku: 'test', bundle: 'org.example.sample' }],
    }
  : JSON.parse(readFileSync(privatePath(input), 'utf8'))
const { prefix, host, team, audience, email, account, database, subdomain, mode } = settings
const { currencies = ['USD', 'EUR', 'GBP'], tax = 0, apps = [] } = settings
assert(['demo', 'live'].includes(mode), 'Choose demo or live')
assert(
  typeof prefix === 'string' && /^[a-z][a-z0-9-]{2,40}$/.test(prefix),
  'Choose a unique Worker prefix',
)
assert(
  /^(?:[a-z\d-]+\.)+[a-z]{2,}$/.test(host) && !/workers\.dev$/.test(host),
  'Configure a custom domain',
)
assert(
  /^[a-z\d-]+$/.test(team) && team && audience && /^[^\s@]+@[^\s@]+$/.test(email),
  'Check the Access application',
)
assert(
  /^[a-f0-9]{32}$/.test(account) && /^[\da-f-]{36}$/.test(database),
  'Check account and D1 identifiers',
)
assert(
  Array.isArray(currencies) &&
    currencies.length &&
    currencies.every((c) => typeof c === 'string' && /^[A-Z]{3}$/.test(c)),
  'Check the display currencies',
)
assert(typeof tax === 'number' && tax >= 0 && tax <= 100, 'Check the tax percentage')
const live = mode === 'live'
if (live) {
  assert(
    Array.isArray(apps) &&
      apps.every(
        (a) =>
          /^\d+$/.test(a.id) &&
          ['name', 'sku', 'bundle'].every((k) => typeof a[k] === 'string' && a[k].trim()) &&
          (!a.request || /^[\w-]+$/.test(a.request)),
      ),
    'Check each app',
  )
  for (const field of ['id', 'bundle', 'sku'])
    assert(new Set(apps.map((a) => a[field])).size === apps.length, 'Duplicate ' + field)
  if (subdomain) {
    assert(/^[a-z\d-]+$/.test(subdomain), 'Check the Workers subdomain')
    assert(apps.length, 'List each app to receive its notifications')
  }
}
const directory = mkdtempSync(join(tmpdir(), 'store-release-'))
function file(name, content) {
  const path = join(directory, name + '.json')
  writeFileSync(path, JSON.stringify(content), { mode: 0o600 })
  return path
}
const workers = []
function add(role, options, secrets) {
  const config = file(role, {
    account_id: account,
    name: prefix + '-' + role,
    main: resolve('worker/' + role + '.ts'),
    compatibility_date: '2026-09-01',
    compatibility_flags: ['nodejs_compat'],
    workers_dev: false,
    preview_urls: false,
    observability: { enabled: false },
    d1_databases: [
      {
        binding: 'DB',
        database_name: prefix + '-reports',
        database_id: database,
        migrations_dir: 'migrations',
      },
    ],
    ...options,
  })
  workers.push({ role, config, keys: file(role + '-bindings', secrets) })
}
try {
  cpSync('migrations', join(directory, 'migrations'), { recursive: true })
  const portfolio = live
    ? JSON.stringify(
        apps.map(({ id, name, sku, bundle, request }) => ({ id, name, sku, bundle, request })),
      )
    : '[]'
  add(
    'dashboard',
    {
      assets: { directory: resolve('dist'), binding: 'ASSETS', run_worker_first: true },
      routes: [{ pattern: host, custom_domain: true }],
    },
    {
      HOST: host,
      TEAM: team,
      AUDIENCE: audience,
      EMAIL: email,
      MODE: mode,
      APPS: portfolio,
      CURRENCIES: JSON.stringify(currencies),
      TAX: String(tax),
    },
  )
  if (live) {
    if (subdomain)
      add(
        'inbox',
        { workers_dev: true },
        {
          INBOX_HOST: prefix + '-inbox.' + subdomain + '.workers.dev',
          APPS: JSON.stringify(apps.map(({ id, bundle }) => ({ id, bundle }))),
        },
      )
    // Without a key file, keep the APPLE secrets already stored in Cloudflare.
    const credentials = dry
      ? { APPLE_KEY: 'test', APPLE_KEY_ID: 'test', APPLE_ISSUER: 'test', APPLE_VENDOR: 'test' }
      : settings.keyFile
        ? {
            APPLE_KEY: readFileSync(privatePath(settings.keyFile), 'utf8'),
            APPLE_KEY_ID: settings.keyId,
            APPLE_ISSUER: settings.issuer,
            APPLE_VENDOR: settings.vendor,
          }
        : {}
    if (settings.keyFile)
      assert(
        credentials.APPLE_KEY.includes('PRIVATE KEY') && Object.values(credentials).every(Boolean),
        'Check reporting credentials',
      )
    const crons = ['*/2 * * * *']
    if (dry || apps.some((a) => a.request)) crons.push('5-59/10 * * * *')
    add('importer', { triggers: { crons } }, { ...credentials, APPS: portfolio })
  }
  const wrangler = resolve('node_modules/.bin/wrangler')
  function deploy(worker, simulate) {
    run(wrangler, [
      'deploy',
      '--config',
      worker.config,
      '--secrets-file',
      worker.keys,
      ...(simulate
        ? ['--dry-run', '--outdir', join(directory, worker.role)]
        : ['--message', revision]),
    ])
  }
  for (const worker of workers) deploy(worker, true)
  if (dry) {
    run(wrangler, [
      'd1',
      'migrations',
      'apply',
      'DB',
      '--local',
      '--persist-to',
      join(directory, 'state'),
      '--config',
      workers[0].config,
    ])
    await smoke(join(directory, 'dashboard'))
  } else {
    run(wrangler, ['d1', 'migrations', 'apply', 'DB', '--remote', '--config', workers[0].config])
    for (const worker of workers) deploy(worker, false)
  }
} finally {
  rmSync(directory, { recursive: true, force: true })
}
