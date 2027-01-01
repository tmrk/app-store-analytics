import { execFileSync } from 'node:child_process'
import { randomUUID, sign, X509Certificate } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const encode = (data: unknown) => Buffer.from(JSON.stringify(data)).toString('base64url')

// Generate a short-lived test CA. No private material enters the checkout.
export function signer() {
  const cwd = mkdtempSync(join(tmpdir(), 'notification-'))
  try {
    const issue = (name: string, issuer?: string, extension?: string) => {
      const file = name + '.crt'
      const key = name + '.key'
      const ext = [
        `basicConstraints=critical,CA:${name === 'root' || name === 'issuer' ? 'TRUE' : 'FALSE'}`,
      ]
      if (extension) ext.push(extension + '=DER:05:00')
      writeFileSync(join(cwd, 'extensions'), ext.join('\n'))
      const run = (...args: string[]) => execFileSync('openssl', args, { cwd, stdio: 'pipe' })
      run(
        'req',
        '-new',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:prime256v1',
        '-nodes',
        '-subj',
        '/CN=' + name,
        '-keyout',
        key,
        '-out',
        'request',
      )
      const authority = issuer
        ? ['-CA', issuer + '.crt', '-CAkey', issuer + '.key', '-CAcreateserial']
        : ['-signkey', key]
      run(
        'x509',
        '-req',
        '-in',
        'request',
        '-days',
        '1',
        '-extfile',
        'extensions',
        '-out',
        file,
        ...authority,
      )
      return new X509Certificate(readFileSync(join(cwd, file)))
    }
    const root = issue('root')
    const issuer = issue('issuer', 'root', '1.2.840.113635.100.6.2.1')
    const leaf = issue('leaf', 'issuer', '1.2.840.113635.100.6.11.1')
    const wrong = issue('wrong', 'issuer')
    const key = readFileSync(join(cwd, 'leaf.key'))
    const wrongKey = readFileSync(join(cwd, 'wrong.key'))
    const token = (data: object, invalidPurpose = false) => {
      const x5c = [invalidPurpose ? wrong : leaf, issuer, root].map((c) => c.raw.toString('base64'))
      const body = encode({ alg: 'ES256', x5c }) + '.' + encode({ signedDate: Date.now(), ...data })
      return (
        body +
        '.' +
        sign('sha256', Buffer.from(body), {
          key: invalidPurpose ? wrongKey : key,
          dsaEncoding: 'ieee-p1363',
        }).toString('base64url')
      )
    }

    const app = { id: '1', bundle: 'example.test' }
    const base = { bundleId: app.bundle, environment: 'Production' }
    const transaction = {
      ...base,
      price: 2500,
      currency: 'GBP',
      storefront: 'GBR',
      productId: 'Monthly',
      originalTransactionId: 'test',
      purchaseDate: Date.now() - 3_600_000,
    }
    const data = {
      ...base,
      appAppleId: Number(app.id),
      signedTransactionInfo: token(transaction),
      signedRenewalInfo: token({ environment: 'Production', originalTransactionId: 'test' }),
    }
    const claims = {
      notificationUUID: randomUUID(),
      notificationType: 'DID_RENEW',
      version: '2.0',
      data,
    }
    return { app, token, claims, transaction, fingerprint: root.fingerprint256 }
  } finally {
    rmSync(cwd, { force: true, recursive: true })
  }
}
