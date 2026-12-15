// Cross-checks demangleTypeName against llvm-undname.
// usage: llvm-undname < names.txt > undname.txt
//        node scripts/check-demangler.ts names.txt undname.txt
import { readFileSync } from 'node:fs'
import { demangleTypeName } from '../src/core/demangle.ts'

const [namesPath, undnamePath] = process.argv.slice(2)
if (!namesPath || !undnamePath) {
  console.error('usage: node scripts/check-demangler.ts <names file> <llvm-undname output>')
  process.exit(2)
}

// llvm-undname drops the space when the name ends in "_"
const SUFFIX = "`RTTI Type Descriptor Name'"
const lines = (path: string) => readFileSync(path, 'utf8').split(/\r?\n/)

// llvm-undname echoes each input, followed by its result when it succeeds
const reference = new Map<string, string>()
const output = lines(undnamePath)
output.forEach((line, n) => {
  const next = output[n + 1]
  if (line.startsWith('.?A') && next?.endsWith(SUFFIX)) reference.set(line, next.slice(0, -SUFFIX.length).trimEnd())
})

/** `access ret conv scope::f(args) cv'::`n' becomes scope::f(args) cv#n */
function localScopes(text: string): string {
  const scope = /`([^`']*(?:`anonymous namespace'[^`']*)*)'::`(\d+)'/
  for (let m = scope.exec(text); m; m = scope.exec(text)) {
    const decl = m[1]!
    let depth = 0
    let nameStart = 0
    for (let i = 0; i < decl.length; i++) {
      const c = decl[i]
      if (c === '<') depth++
      else if (c === '>') depth--
      else if (depth === 0 && c === ' ') nameStart = i + 1
      else if (depth === 0 && c === '(') break
    }
    const block = m[2] === '2' ? '' : `#${m[2]}`
    text = text.slice(0, m.index) + decl.slice(nameStart) + block + text.slice(m.index + m[0].length)
  }
  return text
}

const cosmetic = (text: string) =>
  text
    .replace(/\b(class|struct|union|enum) /g, '')
    .replace(/\b__(cdecl|thiscall)\b/g, '')
    .replace(/\(void\)/g, '()')
    .replace(/\s+/g, '')

function fromReference(text: string): string {
  // A symbol argument is printed with its whole declaration; keep only the name
  const symbols = text.replace(/([<,] ?)&[A-Za-z_: ]+ [*&]*(?=[A-Za-z_][\w:]*[,>])/g, '$1&')
  return cosmetic(localScopes(symbols).replace(/`anonymous namespace'/g, '(anonymous)'))
}

const fromOurs = (text: string) => cosmetic(text.replace(/\(anonymous [0-9a-f]+\)/g, '(anonymous)'))

const names = [...new Set(lines(namesPath).filter(Boolean))]
let matched = 0
let mismatched = 0
let failed = 0
let truncated = 0
let unverified = 0

for (const mangled of names) {
  let ours
  try {
    ours = demangleTypeName(mangled)
  } catch (error) {
    failed++
    console.log(`FAIL ${mangled}\n  ${(error as Error).message}`)
    continue
  }
  const theirs = reference.get(mangled)
  if (theirs === undefined) {
    if (/ \(truncated [0-9a-f]{32}\)$/.test(ours.name)) truncated++
    else {
      unverified++
      console.log(`NO REFERENCE ${mangled}`)
    }
    continue
  }
  const a = fromOurs(`${ours.kind} ${ours.name}`)
  const b = fromReference(theirs)
  if (a === b) matched++
  else {
    mismatched++
    let at = 0
    while (a[at] === b[at]) at++
    const from = Math.max(0, at - 60)
    console.log(`MISMATCH ${mangled}\n  ours: ${a.slice(from, at + 100)}\n  llvm: ${b.slice(from, at + 100)}`)
  }
}

console.log(
  `names ${names.length}: matched ${matched}, mismatched ${mismatched}, failed ${failed}, ` +
    `truncated (llvm cannot read) ${truncated}, other without reference ${unverified}`,
)
process.exit(mismatched || failed || unverified ? 1 : 0)
