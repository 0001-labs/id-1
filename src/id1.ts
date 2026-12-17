import { checkCharacter, parseCheckedCode } from './check'
import { foldCode, isJunction, parseCode, patternShape, SLOT_SOURCE, type CodeShape } from './identifier'
import { namespacedCode, namespaceHealth, namespaceOf, splitNamespaced, type Namespace } from './namespace'
import { taxonomyHealth, taxonomyOf, type Taxonomy } from './taxonomy'

export type ShapeNames = Partial<Record<CodeShape, string>>
export type Allocation = { namespace: string; code: string; key: string; name?: string }
export type Junction = { namespace: string; chain: string[] }
export type Directory = { shapes: ShapeNames; namespaces: Namespace[]; taxonomies: Taxonomy[]; allocations?: Allocation[]; junctions?: Junction[]; unread?: string[] }
export type NearMatch = { code: string; how: 'look-alike' | 'case' | 'typo' | 'swap'; claim?: Allocation }
export type Resolved = { id: string; shape: CodeShape | null; namespace?: Namespace; taxonomy?: Taxonomy; written?: string; check?: 'passed' | 'failed' | 'needs namespace'; claim?: Allocation; junctions?: Junction[]; near?: NearMatch[] }

const SHAPES: CodeShape[] = ['LLNNNN', 'LLNNLL', 'LLLLNN', 'LLLLLL', 'XXXXXX']
const NAMESPACE_KEY = /^[A-Z]{2}$/
const TAXONOMY_KEY = /^[a-z]{2}[NLXOP]{4}$/
const WRITTEN = /^[A-Za-z0-9]{7}$/
const wordsOf = ({ key, name }: Pick<Allocation, 'key' | 'name'>) => name ? `${key} ${name}` : key

function readWords(words: string): Pick<Allocation, 'key' | 'name'> {
  const space = words.indexOf(' '), nameAlone = /^\p{Lu}/u.test(words)
  return space < 0 || nameAlone ? { key: words } : { key: words.slice(0, space), name: words.slice(space + 1) }
}

export function readDirectory(text: string): Directory {
  const directory: Directory & Required<Pick<Directory, 'allocations' | 'junctions' | 'unread'>> = { shapes: {}, namespaces: [], taxonomies: [], allocations: [], junctions: [], unread: [] }
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'))
  lines.slice(0, SHAPES.length).forEach((line, index) => { if (line !== SHAPES[index]) directory.shapes[SHAPES[index]] = line })
  const entries: { namespace: string; chain: string[]; ids: boolean }[] = []
  for (const line of lines.slice(SHAPES.length)) {
    const [key, ...rest] = line.split(' ')
    if (NAMESPACE_KEY.test(key) && !directory.namespaces.some(entry => entry.shorthand === key)) directory.namespaces.push({ shorthand: key, name: rest.join(' ') })
    else if (NAMESPACE_KEY.test(key) && rest.length > 1 && parseCode(rest[0])) entries.push({ namespace: key, chain: rest, ids: isJunction(rest.join(' ')) })
    else if (TAXONOMY_KEY.test(key)) directory.taxonomies.push({ shorthand: key.replace(/[^a-z]/g, ''), name: rest.join(' '), shape: patternShape(key)!, pattern: key })
    else directory.unread.push(line)
  }
  const starts = (found: typeof entries) => new Set(found.map(({ namespace, chain }) => namespacedCode(namespace, chain[0])))
  const startsALine = starts(entries), hasWords = starts(entries.filter(entry => !entry.ids))
  for (const { namespace, chain, ids } of entries) {
    const [code, ...rest] = chain, ownLineElsewhere = hasWords.has(namespacedCode(namespace, code))
    if (ids && (ownLineElsewhere || rest.every(id => startsALine.has(namespacedCode(namespace, id))))) directory.junctions.push({ namespace, chain })
    else directory.allocations.push({ namespace, code, ...readWords(rest.join(' ')) })
  }
  return directory
}

const ownerFirst = ([owner, ...rest]: Namespace[]) => owner ? [owner, ...[...rest].sort((a, b) => a.shorthand < b.shorthand ? -1 : 1)] : []

export function writeDirectory(directory: Directory): string {
  return [
    SHAPES.map(shape => directory.shapes[shape] ?? shape),
    ownerFirst(directory.namespaces).map(({ shorthand, name }) => `${shorthand} ${name}`),
    [...directory.taxonomies].sort((a, b) => SHAPES.indexOf(a.shape) - SHAPES.indexOf(b.shape)).map(({ pattern, name }) => `${pattern.replace(/\s/g, '')} ${name}`),
    (directory.allocations ?? []).map(entry => `${entry.namespace} ${entry.code} ${wordsOf(entry)}`),
    (directory.junctions ?? []).map(({ namespace, chain }) => `${namespace} ${chain.join(' ')}`),
  ].flat().join('\n') + '\n'
}

export function directoryHealth(directory: Directory): string[] {
  const problems: string[] = []
  for (const [shape, name] of Object.entries(directory.shapes)) if (!SHAPES.includes(shape as CodeShape) || typeof name !== 'string' || !name.trim()) problems.push(`Invalid shape name: ${shape}`)
  const seen = (values: string[], what: string) => {
    const unique = new Set<string>()
    for (const value of values) {
      if (unique.has(value)) problems.push(`${what} ${value} is declared twice`)
      unique.add(value)
    }
  }
  problems.push(...namespaceHealth(directory.namespaces), ...taxonomyHealth(directory.taxonomies))
  seen(directory.namespaces.map(namespace => namespace.shorthand), 'Namespace')
  directory.namespaces.slice(2).forEach((namespace, index) => { const before = directory.namespaces[index + 1]; if (before.shorthand > namespace.shorthand) problems.push(`Namespace ${namespace.shorthand} comes before ${before.shorthand}: after the file's own namespace on line 6, namespaces go in alphabetical order`) })
  seen(directory.taxonomies.map(taxonomy => taxonomy.shorthand), 'Taxonomy')
  const allocations = directory.allocations ?? [], junctions = directory.junctions ?? []
  for (const { shorthand, name } of directory.namespaces) if (isJunction(name)) problems.push(`Namespace ${shorthand} has a name that reads as a junction`)
  problems.push(...recordHealth(directory, allocations))
  seen(allocations.map(entry => `${entry.namespace} ${entry.key}`), 'Allocation key')
  const own = new Set(allocations.map(({ namespace, code }) => namespacedCode(namespace, code)))
  for (const entry of allocations) {
    const allocation = `Allocation ${namespacedCode(entry.namespace, entry.code)}`, words = wordsOf(entry), read = readWords(words)
    if (words.split(' ').every(word => own.has(namespacedCode(entry.namespace, word)))) problems.push(`${allocation} has key ${words}, a claimed ID, so its line reads as a junction`)
    if (!entry.key.trim() || read.key !== entry.key || read.name !== entry.name) problems.push(`${allocation} has key "${entry.key}"; a key is one word, and a name of several words starts with a capital`)
  }
  seen(junctions.map(({ namespace, chain }) => namespacedCode(namespace, chain.join(' '))), 'Junction')
  for (const { namespace, chain } of junctions) {
    const line = `Junction ${namespacedCode(namespace, chain.join(' '))}`
    if (!directory.namespaces.some(entry => entry.shorthand === namespace)) problems.push(`${line} names namespace ${namespace}, which is not declared`)
    if (!isJunction(chain.join(' ')) || new Set(chain).size !== chain.length) problems.push(`${line} must join different IDs`)
    for (const code of chain) if (!own.has(namespacedCode(namespace, code))) problems.push(`${line} names ${code}, which has no line of its own`)
  }
  for (const line of directory.unread ?? []) problems.push(`Unknown .id entry: ${line}`)
  return problems
}

export type CodeRecord = { key: string; code: string; namespace?: string; pattern?: string }

export function recordHealth(directory: Directory, records: CodeRecord[], released: CodeRecord[] = []): string[] {
  const problems: string[] = []
  const owners = new Map<string, string>()
  const before = new Map(released.map(record => [record.key, record]))
  for (const { key, code, namespace, pattern } of records) {
    const qualified = namespacedCode(namespace, code)
    if (!parseCode(code)) problems.push(`${key}: ${code} is not an ID`)
    else if (pattern && taxonomyOf(directory, code)?.pattern.replace(/\s/g, '') !== pattern.replace(/\s/g, '')) problems.push(`${key}: ${code} does not fit ${pattern}`)
    if (namespace && !directory.namespaces.some(entry => entry.shorthand === namespace)) problems.push(`${key}: namespace ${namespace} is not in .id`)
    if (owners.has(qualified)) problems.push(`${key}: ${qualified} already belongs to ${owners.get(qualified)}`)
    owners.set(qualified, key)
    const old = before.get(key)
    if (old && (old.code !== code || (old.namespace ?? '') !== (namespace ?? ''))) problems.push(`${key}: released as ${namespacedCode(old.namespace, old.code)}, now ${qualified}; an ID never changes`)
  }
  return problems
}

const QUOTED_CODE = /(['"`])([A-Z]{2}) ([A-Za-z0-9]{6}(?: [A-Za-z0-9]{6})*)\1/g

export function hardcodedCodes(files: Record<string, string>): { path: string; line: number; code: string }[] {
  const found: { path: string; line: number; code: string }[] = []
  for (const [path, text] of Object.entries(files)) {
    let line = 1, next = text.indexOf('\n')
    for (const match of text.matchAll(QUOTED_CODE)) {
      while (next >= 0 && next < match.index) { line++; next = text.indexOf('\n', next + 1) }
      found.push({ path, line, code: namespacedCode(match[2], match[3]) })
    }
  }
  return found
}

const claimOf = (directory: Directory, namespace: string, code: string) => (directory.allocations ?? []).find(entry => entry.namespace === namespace && entry.code === code)
export const claimedIn = (directory: Directory, namespace: string): string[] => [...new Set((directory.allocations ?? []).filter(entry => entry.namespace === namespace).map(entry => entry.code))]

const LOOKS_LIKE: Record<string, string> = { O: '0', o: '0', I: '1', l: '1', i: '1', '0': 'Oo', '1': 'lI' }
const repairs = (mask: string, id: string) => [...mask].reduce((codes, slot, index) => codes.flatMap(code => (slot === 'X' ? [id[index]] : [id[index], ...(LOOKS_LIKE[id[index]] ?? '')])
  .filter(char => SLOT_SOURCE[slot] ? new RegExp(SLOT_SOURCE[slot]).test(char) : char === slot).map(char => code + char)), ['']).filter(code => code !== id)
const oneOff = (a: string, b: string): NearMatch['how'] | null => {
  const differ = [...a].flatMap((char, index) => char === b[index] ? [] : [index])
  return differ.length === 1 ? 'typo' : differ.length === 2 && differ[1] === differ[0] + 1 && a[differ[0]] === b[differ[1]] && a[differ[1]] === b[differ[0]] ? 'swap' : null
}

function nearMatches(directory: Directory, namespace: string, id: string, check?: string): NearMatch[] {
  const claimed = claimedIn(directory, namespace), held = new Set(claimed)
  if (!claimed.length) return []
  const masks = [...directory.taxonomies.map(taxonomy => taxonomy.pattern.replace(/\s/g, '')), ...SHAPES.slice(0, 4)]
  const found: NearMatch[] = [
    ...masks.flatMap(mask => repairs(mask, id).filter(code => check || held.has(code)).map(code => ({ code, how: 'look-alike' as const }))),
    ...claimed.filter(code => code !== id && foldCode(code) === foldCode(id)).map(code => ({ code, how: code.toLowerCase() === id.toLowerCase() ? 'case' as const : 'look-alike' as const })),
    ...claimed.flatMap(code => { const how = oneOff(code, id); return how ? [{ code, how }] : [] }),
  ]
  return found.filter((entry, index) => found.findIndex(other => other.code === entry.code) === index && (!check || checkCharacter(namespace, entry.code) === check))
    .slice(0, 5).map(entry => { const claim = claimOf(directory, namespace, entry.code); return claim ? { ...entry, claim } : entry })
}

export function resolveCode(directory: Directory, value: string): Resolved[] {
  const { namespace, code } = splitNamespaced(value)
  const written = WRITTEN.test(code) ? code : undefined
  const check = written && (namespace ? (parseCheckedCode(namespace, written) ? 'passed' : 'failed') : 'needs namespace')
  return code.split(' ').map(part => {
    const id = check === 'passed' || check === 'failed' ? part.slice(0, 6) : part
    const shape = parseCode(id)?.shape ?? null, space = namespaceOf(directory, id, namespace)
    const claim = shape && space ? claimOf(directory, space.shorthand, id) : undefined
    const junctions = shape && space ? (directory.junctions ?? []).filter(entry => entry.namespace === space.shorthand && entry.chain.includes(id)).sort((a, b) => Number(b.chain.at(-1) === id) - Number(a.chain.at(-1) === id)) : []
    const near = shape && space && (!claim || check === 'failed') ? nearMatches(directory, space.shorthand, id, check === 'passed' || check === 'failed' ? written![6] : undefined) : []
    return { id, shape, namespace: space, taxonomy: shape ? taxonomyOf(directory, id) : undefined, ...(written && { written }), ...(check && { check }), ...(claim && { claim }), ...(junctions.length ? { junctions } : {}), ...(near.length ? { near } : {}) }
  })
}

export const endName = (directory: Directory, { namespace, chain }: Junction) => { const claim = claimOf(directory, namespace, chain[chain.length - 1]); return claim?.name ?? claim?.key ?? '' }
const shapeName = (directory: Directory, shape: CodeShape) => directory.shapes[shape] ? `${shape} · ${directory.shapes[shape]}` : shape
const claimText = ({ key, name }: Allocation) => name ? `${key} · ${name}` : key
const JUNCTIONS_SHOWN = 5
const junctionLines = (junctions: Junction[] = []) => [...junctions.slice(0, JUNCTIONS_SHOWN).map(({ chain }) => `  junction   ${chain.join(' ')}`), ...(junctions.length > JUNCTIONS_SHOWN ? [`  and ${junctions.length - JUNCTIONS_SHOWN} more junctions`] : [])]
const nearLines = (near: NearMatch[] = []) => near.map(({ code, claim }) => `  did you mean ${code}${claim ? ` · ${claimText(claim)}` : ''}`)

export function describeResolved(directory: Directory, resolved: Resolved[]): string {
  return resolved.map(({ id, shape, namespace, taxonomy, written, check, claim, junctions, near }) => (check === 'failed' ? [
    `${written}  check failed: a character is wrong, or the ID belongs to another namespace`,
    ...nearLines(near),
  ] : [
    `${id}${shape ? '' : '  not an ID'}`,
    ...(shape ? [`  shape      ${shapeName(directory, shape)}`] : []),
    ...(taxonomy ? [`  taxonomy   ${taxonomy.shorthand} · ${taxonomy.name}`] : []),
    ...(namespace ? [`  namespace  ${namespace.shorthand} · ${namespace.name}`] : []),
    ...(claim ? [`  claimed    ${claimText(claim)}`] : []),
    ...junctionLines(junctions),
    ...(check === 'passed' ? [`  check      ${written} passes`] : check ? [`  check      needs the namespace, as in NS ${id}`] : []),
    ...nearLines(near),
  ]).join('\n')).join('\n\n')
}

export function describeDirectory(directory: Directory, problems: string[] = directoryHealth(directory)): string {
  const junctions = directory.junctions ?? []
  return [
    'Structure',
    '',
    ...SHAPES.map(shape => `${shape}  ${directory.shapes[shape] ?? ''}`.trimEnd()),
    '',
    ...directory.namespaces.map(({ shorthand, name }) => `${shorthand}      ${name}`),
    '',
    ...directory.taxonomies.map(({ pattern, name }) => `${pattern}  ${name}`),
    '',
    ...(junctions.length ? ['Junctions', '', ...junctions.map(entry => `${entry.namespace} ${entry.chain.join(' ')}  ${endName(directory, entry)}`), ''] : []),
    problems.length ? `${problems.length} problem${problems.length === 1 ? '' : 's'}: see health` : 'healthy',
  ].join('\n')
}
