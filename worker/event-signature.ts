import { X509Certificate } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { AsnParser } from '@peculiar/asn1-schema'
import { Certificate } from '@peculiar/asn1-x509'
import { compactVerify } from 'jose'

// SHA-256 of Apple's published DER certificate at /certificateauthority/AppleRootCA-G3.cer.
export const appleRoot =
  '63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79'

export function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid notification')
}

function hasExtension(certificate: X509Certificate, oid: string) {
  const { extensions } = AsnParser.parse(certificate.raw, Certificate).tbsCertificate
  return extensions?.some((extension) => extension.extnID === oid)
}

function certificate(encoded: string) {
  const der = Buffer.from(encoded, 'base64')
  const cert = new X509Certificate(der)
  check(der.equals(cert.raw))
  return cert
}

async function verifyChain(chain: string[], fingerprint: string) {
  const root = certificate(chain[2])
  check(root.fingerprint256 === fingerprint)
  const intermediate = certificate(chain[1])
  check(
    intermediate.ca && intermediate.issuer === root.subject && intermediate.verify(root.publicKey),
  )
  const leaf = certificate(chain[0])
  check(!leaf.ca && leaf.issuer === intermediate.subject && leaf.verify(intermediate.publicKey))
  check(hasExtension(intermediate, '1.2.840.113635.100.6.2.1'))
  check(hasExtension(leaf, '1.2.840.113635.100.6.11.1'))
  const key = await crypto.subtle.importKey(
    'spki',
    new Uint8Array(leaf.publicKey.export({ type: 'spki', format: 'der' })),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  )
  const certificates = [root, intermediate, leaf]
  return {
    key,
    start: Math.max(...certificates.map((cert) => Date.parse(cert.validFrom))),
    end: Math.min(...certificates.map((cert) => Date.parse(cert.validTo))),
  }
}

// Cache only validated public keys. Check certificate dates and signatures on every use.
export function verifier(fingerprint: string) {
  const chains = new Map<string, Awaited<ReturnType<typeof verifyChain>>>()
  return async (token: unknown) => {
    check(typeof token === 'string')
    let validity: { start: number; end: number } | undefined
    const { payload } = await compactVerify(
      token,
      async ({ x5c, b64, crit }) => {
        check(Array.isArray(x5c) && x5c.length === 3 && !crit && b64 === undefined)
        check(x5c.every((value) => typeof value === 'string' && /^[a-zA-Z0-9+/]+=*$/.test(value)))
        const id = x5c.join('.')
        const validated = chains.get(id) ?? (await verifyChain(x5c, fingerprint))
        if (chains.size >= 8 && !chains.has(id)) chains.clear()
        chains.set(id, validated)
        validity = validated
        return validated.key
      },
      { algorithms: ['ES256'] },
    )
    const claims = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload)) as Record<
      string,
      unknown
    >
    const signed = claims.signedDate
    check(validity)
    check(
      typeof signed === 'number' && Number.isSafeInteger(signed) && signed <= Date.now() + 60_000,
    )
    check(signed >= validity.start - 60_000 && signed <= validity.end + 60_000)
    return { ...claims, signedDate: signed } as Record<string, unknown> & { signedDate: number }
  }
}
