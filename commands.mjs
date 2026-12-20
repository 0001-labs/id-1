import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { link, lstat, mkdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import { createRequire } from 'node:module'
import { setTimeout } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import './register.mjs'
const { readDirectory, writeDirectory, directoryHealth, resolveCode, describeResolved, describeDirectory, hardcodedCodes, claimedIn, mintCode, foldCode, splitNamespaced, parseCode, parseCheckedCode, treePath, namespaceTree } = await import('./src/directory.ts')

export function findDirectory(cwd = process.cwd(), master) {
  let dir = resolve(cwd)
  while (!existsSync(join(dir, '.id')) && dirname(dir) !== dir) dir = dirname(dir)
  const file = join(dir, '.id')
  if (!existsSync(file) && master) return master
  if (!existsSync(file)) throw Object.assign(new Error('No .id file here or above. See https://id.0001.dev/docs/annotate'), { code: 2 })
  return file
}

const read = (cwd, master) => readDirectory(readFileSync(findDirectory(cwd, master), 'utf8'))

async function abandonedToken(lock) {
  try {
    const info = await lstat(lock)
    if (!info.isFile() || info.size > 512) return
    const owner = await readFile(lock, 'utf8')
    const match = /^id1 ([1-9]\d{0,9}) ([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}) (.+)$/.exec(owner)
    if (!match || match[3] !== hostname()) return
    try { process.kill(Number(match[1]), 0) }
    catch (error) { if (error.code === 'ESRCH') return match[2] }
  } catch (error) {
    if (!['ENOENT', 'EISDIR'].includes(error.code)) throw error
  }
}

const temporaryFile = (file, token) => `${file}.${token}.tmp`

async function tryLock(file, lock, marker) {
  try {
    await link(marker, lock)
    return true
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }
  const token = await abandonedToken(lock)
  if (!token) return false
  const guard = lock + '.recover'
  if (!await tryLock(file, guard, marker)) return false
  try {
    if (await abandonedToken(lock) === token) {
      await rm(temporaryFile(file, token), { force: true })
      await unlink(lock)
    }
  } finally { await unlink(guard) }
  return false
}

export async function allocate(file, namespace, key, pattern) {
  if (!namespace || !key || !pattern) throw Object.assign(new Error(`Usage: ${commands.allocate.usage}`), { code: 2 })
  const lock = `${file}.lock`
  const token = randomUUID()
  const temporary = temporaryFile(file, token)
  await writeFile(temporary, `id1 ${process.pid} ${token} ${hostname()}`, { flag: 'wx' })
  let acquired = false
  try {
    for (let attempt = 0; attempt < 100; attempt++) {
      acquired = await tryLock(file, lock, temporary)
      if (acquired) break
      await setTimeout(50)
    }
    if (!acquired) throw new Error(`Allocation locked: ${lock}; check its owner before removing an unknown lock`)
    await unlink(temporary)
    const directory = readDirectory(await readFile(file, 'utf8'))
    const problems = directoryHealth(directory)
    if (problems.length) throw new Error(problems.join('\n'))
    if (!directory.namespaces.some(entry => entry.shorthand === namespace)) throw new Error(`Undeclared namespace: ${namespace}`)
    const existing = directory.allocations?.find(entry => entry.namespace === namespace && entry.key === key)
    if (existing) return existing
    const taken = new Set([...claimedIn(directory, namespace), ...(directory.allocations ?? []).filter(entry => entry.namespace === namespace).map(entry => entry.key)].map(foldCode))
    const entry = { namespace, code: mintCode(pattern, { taken: code => taken.has(foldCode(code)), reserved: directory.taxonomies.map(taxonomy => taxonomy.pattern) }), key }
    directory.allocations = [...(directory.allocations ?? []), entry]
    const errors = directoryHealth(directory)
    if (errors.length) throw new Error(errors.join('\n'))
    await writeFile(temporary, writeDirectory(directory), { flag: 'wx' })
    await rename(temporary, file)
    return entry
  } finally {
    try { await rm(temporary, { force: true }) }
    finally { if (acquired) await unlink(lock) }
  }
}

const SCRIPT = /\.[cm]?[jt]sx?$/
const filesUnder = (paths, keep) => paths.flatMap(function walk(path) {
  if (!statSync(path).isDirectory()) return keep(basename(path)) ? [path] : []
  return readdirSync(path, { withFileTypes: true }).flatMap(entry => !entry.isDirectory() ? (keep(entry.name) ? [join(path, entry.name)] : []) : entry.name.startsWith('.') || ['node_modules', 'dist', 'build'].includes(entry.name) ? [] : walk(join(path, entry.name)))
})
const sources = paths => Object.fromEntries(filesUnder(paths, name => !name.startsWith('.') && (SCRIPT.test(name) || name.endsWith('.swift'))).map(path => [path, readFileSync(path, 'utf8')]))

export function openTree(master, roots = [dirname(master)]) {
  const parse = file => ({ file, directory: readDirectory(readFileSync(file, 'utf8')) })
  const top = parse(resolve(master)), own = top.directory.namespaces[0]?.shorthand
  let found
  const others = () => found ??= Map.groupBy(filesUnder(roots.map(root => resolve(root)), name => name === '.id').filter(file => file !== top.file).map(parse), entry => entry.directory.namespaces[0]?.shorthand)
  const held = namespace => namespace === own ? [top] : others().get(namespace) ?? []
  const twice = () => [...others()].filter(([namespace, entries]) => namespace && entries.length + (namespace === own ? 1 : 0) > 1).map(([namespace, entries]) => `Namespace ${namespace} is the namespace of ${entries.length + (namespace === own ? 1 : 0)} files: ${[...(namespace === own ? [top] : []), ...entries].map(entry => entry.file).join(', ')}`)
  const at = path => {
    const [entry, ...rest] = held(path.at(-1))
    if (rest.length) throw new Error(twice().find(problem => problem.startsWith(`Namespace ${path.at(-1)} `)))
    return entry && { ...entry, path }
  }
  const short = file => { const root = roots.map(root => resolve(root)).find(root => file.startsWith(root + sep)); return root ? relative(root, file) : file }
  return { top, own, others, twice, at, short, catalogue: namespace => held(namespace)[0]?.directory }
}

function locate(tree, here, value) {
  const { namespace } = splitNamespaced(value), own = here.namespaces[0]?.shorthand
  if (namespace) { const path = namespace !== own && treePath(tree.top.directory, tree.catalogue, namespace); return (path && tree.at(path)) || { directory: here } }
  if (!/^[A-Za-z0-9]{6}$/.test(value) || !own) return { directory: here }
  const path = treePath(tree.top.directory, tree.catalogue, own) ?? [own]
  for (const step of [{ directory: here, path }, ...path.slice(0, -1).map((_, index) => tree.at(path.slice(0, index + 1))).reverse()]) {
    const qualified = step && `${step.directory.namespaces[0]?.shorthand} ${value}`
    if (step && resolveCode(step.directory, qualified)[0].claim) return { ...step, value: qualified }
  }
  return { directory: here }
}

function qualifiedIDs(args) {
  const values = []
  let namespace
  for (const word of args.flatMap(arg => arg.split(/\s+/)).filter(Boolean)) {
    if (/^[A-Z]{2}$/.test(word)) namespace = word
    else values.push(namespace ? `${namespace} ${word}` : word)
  }
  return values
}

const idFilename = (path, id) => join(dirname(path), id + extname(path))

function sourceLocation(cwd, root, { key, code }, symbol) {
  const path = key.slice(5)
  if (!path || isAbsolute(path) || path.split(/[\\/]/).includes('..')) return { code: 1, out: `Invalid file path in ${key}` }
  const named = join(root, path)
  const absolute = existsSync(named) ? named : idFilename(named, code)
  if (!statSync(absolute, { throwIfNoEntry: false })?.isFile() || realpathSync(absolute) !== absolute) {
    return { code: 1, out: `Expected a regular file inside the project at ${path}` }
  }
  const location = relative(cwd, absolute)
  if (!symbol) return { code: 0, out: location }
  const declarations = /^(?:export[ \t]+(?:default[ \t]+)?)?(?:async[ \t]+)?function(?:[ \t]*\*[ \t]*|[ \t]+)([\w$]+)[ \t]*[<(]/gm
  const text = readFileSync(absolute, 'utf8')
  const matches = [...text.matchAll(declarations)].filter(match => match[1] === symbol)
  if (matches.length !== 1) return { code: 1, out: `Expected one declaration of ${symbol} in ${path}, found ${matches.length}` }
  return { code: 0, out: `${location}:${text.slice(0, matches[0].index).split('\n').length}` }
}

export function openDirect(cwd = process.cwd()) {
  const file = findDirectory(cwd)
  return directIndex(cwd, file, readDirectory(readFileSync(file, 'utf8')))
}

function directIndex(cwd, file, directory) {
  const here = realpathSync(cwd), root = realpathSync(dirname(file))
  const problems = directoryHealth(directory)
  if (problems.length) return () => ({ code: 1, out: problems.join('\n') })
  const owner = directory.namespaces[0]?.shorthand
  const claims = new Map(directory.allocations.filter(entry => entry.namespace === owner).map(entry => [entry.code, entry]))
  const files = new Map()
  for (const { namespace, chain } of directory.junctions) {
    const [parent, child] = chain
    if (namespace !== owner || chain.length !== 2 || !claims.get(parent)?.key.startsWith('file:')) continue
    files.set(child, files.has(child) ? null : claims.get(parent))
  }
  return value => {
    const { namespace, code } = splitNamespaced(value.trim())
    if (!code || /\s/.test(code)) return { code: 2, out: `Usage: ${commands.direct.usage}` }
    if (!owner || (namespace && namespace !== owner)) return { code: 1, out: 'Use the owning .id for Direct lookup' }
    const id = parseCode(code)?.id ?? parseCheckedCode(owner, code)
    if (!id) return { code: 1, out: `Invalid ID or check character: ${code}` }
    const claim = claims.get(id), key = claim?.key
    if (key?.startsWith('file:')) return sourceLocation(here, root, claim)
    if (!key?.startsWith('function:') || !key.slice(9)) return { code: 1, out: `No Direct target for ${id}` }
    const source = files.get(id)
    if (!source) return { code: 1, out: `${key} needs exactly one file junction` }
    return sourceLocation(here, root, source, key.slice(9))
  }
}

function rewriteImports(ts, text, path, names) {
  const imports = ts.preProcessFile(text, true, true).importedFiles
  for (const { fileName, pos, end } of imports.reverse()) {
    if (!/^\.\.?\//.test(fileName)) continue
    const reference = join(dirname(path), fileName)
    const targets = names.get(reference)
    if (targets?.length !== 1 || text.slice(pos + 1, end + 1) !== fileName) {
      throw new Error(`${path}: expected one catalogued file for ${fileName}`)
    }
    const next = relative(dirname(path), targets[0]).split(sep).join('/')
    text = text.slice(0, pos + 1) + (next.startsWith('../') ? next : './' + next) + text.slice(end + 1)
  }
  return text
}

async function filenames({ cwd = process.cwd(), args = [], typescript } = {}) {
  if (args.length !== 1 || !args[0]) return { code: 2, out: `Usage: ${commands.filenames.usage}` }
  const output = resolve(cwd, args[0])
  let created = false
  try {
    const file = findDirectory(cwd), root = realpathSync(dirname(file))
    const text = await readFile(file, 'utf8'), directory = readDirectory(text)
    const lookup = directIndex(root, file, directory)
    const names = new Map(), files = new Map()
    const add = (key, target) => names.set(key, [...(names.get(key) ?? []), target])
    for (const { namespace, code, key } of directory.allocations) {
      if (namespace !== directory.namespaces[0]?.shorthand || !key.startsWith('file:')) continue
      const source = lookup(code)
      if (source.code) return source
      const path = source.out, next = idFilename(path, code), ext = extname(path)
      if (!SCRIPT.test(path) || /\.d\.[cm]?ts$/.test(path)) throw new Error(`Expected a JavaScript or TypeScript source file: ${path}`)
      if (files.has(path)) throw new Error(`Multiple IDs for ${path}`)
      files.set(path, next)
      add(path, next)
      add(path.slice(0, -ext.length), next.slice(0, -ext.length))
      if (ext.includes('t')) add(path.slice(0, -ext.length) + ext.replace('t', 'j'), next.slice(0, -ext.length) + ext.replace('t', 'j'))
    }
    if (!files.size) throw new Error('No file claims in this namespace')
    const ts = typescript ?? createRequire(import.meta.url)('typescript')
    const writes = new Map()
    for (const [path, next] of files) {
      if (next !== path && files.has(next)) throw new Error(`ID filename conflicts with another claim: ${next}`)
      writes.set(next, rewriteImports(ts, await readFile(join(root, path), 'utf8'), path, names))
    }
    await mkdir(output)
    created = true
    for (const [path, body] of writes) {
      await mkdir(dirname(join(output, path)), { recursive: true })
      await writeFile(join(output, path), body, { flag: 'wx' })
    }
    await writeFile(join(output, '.id'), text, { flag: 'wx' })
    return { code: 0, out: [...files].map(([path, next]) => `${path} → ${next}`).join('\n') }
  } catch (error) {
    if (created) await rm(output, { recursive: true, force: true })
    if (error.code === 'MODULE_NOT_FOUND') return { code: 1, out: 'Install TypeScript in the host project or pass typescript to filenames.run' }
    return { code: 1, out: error.message }
  }
}

export const commands = {
  overview: {
    usage: 'overview',
    summary: 'The structure of .id (shapes, namespaces, taxonomies), its junctions, and whether it is healthy',
    run: ({ cwd } = {}) => ({ code: 0, out: describeDirectory(read(cwd)) }),
  },
  health: {
    usage: 'health',
    summary: 'Check every line of .id; exits 1 with each problem',
    run: ({ cwd } = {}) => { const problems = directoryHealth(read(cwd)); return { code: problems.length ? 1 : 0, out: problems.length ? problems.join('\n') : 'healthy' } },
  },
  resolve: {
    usage: 'resolve [NS] <ID…>',
    summary: 'Describe IDs and show the source location for exact file and function claims; exits 1 when a check fails',
    run: ({ args = [], cwd = process.cwd(), master, roots, ask } = {}) => {
      const values = qualifiedIDs(args)
      if (!values.length) return { code: 2, out: `Usage: ${commands.resolve.usage}` }
      const file = findDirectory(cwd, master), tree = master && openTree(master, roots)
      const here = tree && resolve(file) === tree.top.file ? tree.top.directory : readDirectory(readFileSync(file, 'utf8'))
      const indexes = new Map()
      const resolved = values.map(value => {
        const { directory, path, file: catalogue, value: found = value } = tree ? locate(tree, here, value) : { directory: here }
        const entries = resolveCode(directory, found)
        const [entry] = entries
        const where = path && (path.length > 1 || directory !== here) ? [`${path.join(' › ')}${catalogue ? `  ${tree.short(catalogue)}` : ''}`] : []
        let source
        if (entry.check !== 'failed' && entry.claim?.namespace === directory.namespaces[0]?.shorthand && /^(file|function):/.test(entry.claim?.key)) {
          if (!indexes.has(directory)) indexes.set(directory, directIndex(cwd, catalogue ?? file, directory))
          try { source = indexes.get(directory)(entry.id) }
          catch (error) { source = { code: 1, out: error.message } }
        }
        return { directory, entries, where, source }
      })
      const askable = ({ entries: [entry, ...rest], source }) => !source && !rest.length && entry.shape && entry.check !== 'failed'
      const finish = records => ({ code: resolved.some(({ entries }) => entries.some(entry => entry.check === 'failed')) ? 1 : 0, out: resolved.map(({ directory, entries, where, source }, index) => {
        const record = records[index]
        const location = source ? [`  source     ${source.code ? 'unavailable · ' : ''}${source.out}`] : []
        return [...where, describeResolved(directory, entries), ...location, ...(record ? [`  record     ${[record.kind, record.title, record.status].filter(Boolean).join(' · ')}`, ...(record.parent ? [`  within     ${record.parent}`] : []), ...(record.items ? [`  holds      ${record.items.length}`] : []), ...(record.link ? [`  link       ${record.link}`] : [])] : [])].join('\n')
      }).join('\n\n') })
      return ask ? Promise.all(resolved.map(each => askable(each) ? ask({ namespace: each.entries[0].namespace?.shorthand, id: each.entries[0].id }) : null)).then(finish) : finish([])
    },
  },
  direct: {
    usage: 'direct [NS] <ID…>',
    summary: 'Locate files and named functions in the nearest .id by exact ID',
    run: ({ args = [], cwd } = {}) => {
      const values = qualifiedIDs(args)
      if (!values.length) return { code: 2, out: `Usage: ${commands.direct.usage}` }
      const results = values.map(openDirect(cwd))
      return { code: results.some(result => result.code) ? 1 : 0, out: results.map(result => result.out).join('\n') }
    },
  },
  filenames: {
    usage: 'filenames <new-folder>',
    summary: 'Write a new JavaScript or TypeScript source folder with ID filenames and updated relative imports',
    run: filenames,
  },
  tree: {
    usage: 'tree',
    summary: 'The namespaces under the master .id as a tree, each with its file and how many IDs it claims; exits 1 with each problem',
    run: ({ master, roots } = {}) => {
      if (!master) return { code: 2, out: 'No master .id: the host CLI names one' }
      const tree = openTree(master, roots), { entries, problems } = namespaceTree(tree.top.directory, tree.catalogue)
      const reached = new Set(entries.map(entry => entry.path.at(-1))), all = [...problems, ...tree.twice()]
      const loose = [...tree.others()].filter(([namespace]) => namespace && !reached.has(namespace)).flatMap(([, files]) => files)
      const held = entries.map(({ path }) => path.length === 1 ? tree.top : tree.others().get(path.at(-1))?.[0])
      const counts = new Map([...held.filter(Boolean), ...loose].map(entry => [entry, entry.directory.namespaces.reduce((sum, { shorthand }) => sum + claimedIn(entry.directory, shorthand).length, 0)]))
      const codes = entry => counts.get(entry)
      const rows = [...entries.map(({ path, name }, index) => ({ label: `${'  '.repeat(path.length - 1)}${path.at(-1)} ${name}`, entry: held[index] })), { label: '', total: held.filter(Boolean).reduce((sum, entry) => sum + codes(entry), 0) },
        ...(loose.length ? [{}, { label: 'Unregistered' }, ...loose.map(entry => ({ label: `${entry.directory.namespaces[0].shorthand} ${entry.directory.namespaces[0].name}`, entry }))] : [])]
      const wide = Math.max(...rows.map(row => row.label?.length ?? 0)), digits = Math.max(...rows.map(row => String(row.total ?? (row.entry ? codes(row.entry) : '')).length))
      return { code: all.length ? 1 : 0, out: [
        ...rows.map(({ label = '', entry, total }) => (entry || total !== undefined ? `${label.padEnd(wide)}  ${String(total ?? codes(entry)).padStart(digits)}${entry ? `  ${tree.short(entry.file)}` : ''}` : label)),
        ...(all.length ? ['', ...all] : []),
      ].join('\n') }
    },
  },
  hardcoded: {
    usage: 'hardcoded [path…]',
    summary: 'Quoted "NS ID" strings written into source; exits 1 when any',
    run: ({ args = [], cwd = process.cwd() } = {}) => {
      const found = hardcodedCodes(sources((args.length ? args : ['.']).map(path => resolve(cwd, path))))
      return { code: found.length ? 1 : 0, out: found.length ? found.map(({ path, line, code }) => `${path}:${line} ${code}`).join('\n') : 'no IDs written into source' }
    },
  },
  allocate: {
    usage: 'allocate <namespace> <key> <pattern>',
    summary: 'Claim an ID for a key in .id; the same key returns the same ID',
    run: async ({ args = [], cwd } = {}) => ({ code: 0, out: JSON.stringify(await allocate(findDirectory(cwd), ...args)) }),
  },
}
