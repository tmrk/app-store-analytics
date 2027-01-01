import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const names = [
  '@fontsource-variable/inter',
  'lucide-preact',
  'preact',
  'jose',
  'asn1js',
  '@peculiar/utils',
  '@peculiar/asn1-x509',
  '@peculiar/asn1-schema',
]
const notices = names.map((name) => {
  const path = join('node_modules', name)
  const licence = readdirSync(path).find((file) => /^licen[cs]e(\.md|\.txt)?$/i.test(file))
  if (!licence) throw Error('Missing licence for ' + name)
  return name + '\n\n' + readFileSync(join(path, licence), 'utf8')
})
writeFileSync(join(process.argv[2], 'notices.txt'), notices.join('\n\n'))
