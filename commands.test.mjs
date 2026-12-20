import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { allocate, commands } from './commands.mjs'
const { readDirectory, writeDirectory, directoryHealth, resolveCode, describeResolved, describeDirectory } = await import('./src/id1.ts')
const host = new URL('./commands.mjs', import.meta.url).href
const run = (cwd, name, ...args) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, ['--input-type=module', '-e', `const { commands } = await import(${JSON.stringify(host)}); const r = await commands[${JSON.stringify(name)}].run({ args: ${JSON.stringify(args)} }); console.log(r.out); process.exit(r.code)`], { cwd })
  let output = '', error = ''
  child.stdout.on('data', value => output += value)
  child.stderr.on('data', value => error += value)
  child.on('error', reject)
  child.on('exit', code => code ? reject(new Error(error)) : resolve(output.trim()))
})
const SHAPES = 'LLNNNN\nLLNNLL\nLLLLNN\nLLLLLL\nXXXXXX\n'
test('a fresh process resolves the same saved ID after the source moves', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'id1-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const directory = SHAPES + 'SH Shop\nfiNNLL File\nfnLLLL Function\nSH fi12Ab file:cart.ts\nSH fnAbCd function:total\nSH fi12Ab fnAbCd\n'
  const saved = 'SH fnAbCd'
  await writeFile(join(cwd, '.id'), directory)
  await writeFile(join(cwd, 'cart.ts'), 'export function total() {}')
  assert.match(await run(cwd, 'resolve', saved), /source +cart\.ts:1$/)
  await writeFile(join(cwd, 'price.ts'), '\nexport function sum() {}')
  await writeFile(join(cwd, '.id'), directory.replace('cart.ts', 'price.ts').replace('function:total', 'function:sum'))
  const next = await run(cwd, 'resolve', saved)
  assert.match(next, /claimed +function:sum/)
  assert.match(next, /source +price\.ts:2$/)
})

test('allocations round trip and are unique within each namespace', () => {
  const directory = readDirectory('LLNNNN\nLLNNLL\nLLLLNN\nLLLLLL\nXXXXXX\nAB First\nCD Second\ncoLLLL Component\nAB coAbCd button\nAB coWxYz fridge\nCD coAbCd button\n')
  assert.deepEqual(directoryHealth(directory), [])
  assert.deepEqual(directory.allocations.map(entry => entry.key), ['button', 'fridge', 'button'])
  assert.deepEqual(readDirectory(writeDirectory(directory)), directory)
  directory.allocations.push({ ...directory.allocations[0], key: 'other' })
  assert.ok(directoryHealth(directory).some(error => error.includes('already belongs')))
})
test('parallel processes preserve claims and repeated keys', async () => {
  const root = await mkdtemp(join(tmpdir(), 'id1-'))
  try {
    await writeFile(join(root, '.id'), 'LLNNNN\nLLNNLL\nLLLLNN\nLLLLLL\nXXXXXX\nAB First\ncoLLLL Component\nAB coAbCd preserved\n')
    await Promise.all(Array.from({ length: 12 }, (_, index) => run(root, 'allocate', 'AB', `key-${index % 6}`, 'coLLLL')))
    const directory = readDirectory(await readFile(join(root, '.id'), 'utf8'))
    assert.equal(directory.allocations.length, 7)
    assert.equal(directory.allocations[0].code, 'coAbCd')
    assert.deepEqual(directoryHealth(directory), [])
    assert.deepEqual(await commands.health.run({ cwd: root }), { code: 0, out: 'healthy' })
    assert.equal((await commands.resolve.run({ cwd: root, args: ['AB coAbCd'] })).code, 0)
    await writeFile(join(root, 'a.ts'), "const x = 'AB coAbCd'\n")
    assert.deepEqual(await commands.hardcoded.run({ cwd: root }), { code: 1, out: `${join(root, 'a.ts')}:1 AB coAbCd` })
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('a line of one ID and words says what it is, and a line of only IDs is a junction', () => {
  const text = SHAPES + 'AR Architecture\ncoLLLL Component\ntdLLLL Tool definition\nAR Lamp01 lamp\nAR coAbCd button Lamp button\nAR coKind kind\nAR tdQrSt Press it\nAR Lamp01 coAbCd\nAR Lamp01 coAbCd tdQrSt\nAR coAbCd coKind\n'
  const directory = readDirectory(text)
  assert.deepEqual(directoryHealth(directory), [])
  assert.deepEqual(directory.allocations.map(({ key, name }) => [key, name]), [['lamp', undefined], ['button', 'Lamp button'], ['kind', undefined], ['Press it', undefined]])
  assert.deepEqual(directory.junctions.map(entry => entry.chain), [['Lamp01', 'coAbCd'], ['Lamp01', 'coAbCd', 'tdQrSt'], ['coAbCd', 'coKind']])
  assert.equal(writeDirectory(directory), text)
  assert.deepEqual(directoryHealth(readDirectory(text.replace('AR coAbCd button Lamp button\n', ''))).filter(error => !error.includes('coAbCd, which has no line of its own')).length, 0)
  assert.ok(directoryHealth(readDirectory(text.replace('AR coAbCd coKind', 'AR coAbCd coKinb'))).some(error => error === 'Junction AR coAbCd coKinb names coKinb, which has no line of its own'))
  assert.ok(directoryHealth(readDirectory(text + 'AR coAbCd coKind\n')).some(error => error.includes('declared twice')))
})
test('a hyphen joins nothing', () => {
  const directory = readDirectory(SHAPES + 'AR Architecture\nAR Lamp01 lamp\nAR coAbCd button\nAR Lamp01-coAbCd Lamp button\n')
  assert.deepEqual(directory.junctions, [])
  assert.deepEqual(directoryHealth(directory), ['Unknown .id entry: AR Lamp01-coAbCd Lamp button'])
})
test('the file\'s own namespace stays on line 6 and the rest go in alphabetical order', async () => {
  const directory = readDirectory('LLNNNN\nLLNNLL\nLLLLNN\nLLLLLL\nXXXXXX\nST Studio\nWO Workshop\nBA Bath\nenNNNN Engineer\nST en4821 engineer\nST Al4821 Alma\nST en4821 Al4821\n')
  assert.ok(directoryHealth(directory).some(error => error.includes('alphabetical')))
  const text = writeDirectory(directory)
  assert.deepEqual(text.split('\n').slice(5, 8), ['ST Studio', 'BA Bath', 'WO Workshop'])
  assert.deepEqual(directoryHealth(readDirectory(text)), [])
  const root = await mkdtemp(join(tmpdir(), 'id1-'))
  try {
    await writeFile(join(root, '.id'), text)
    const { out } = await commands.overview.run({ cwd: root })
    assert.ok(out.startsWith('Structure\n'))
    assert.ok(out.includes('Junctions\n\nST en4821 Al4821  Alma'))
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('a line is one entry, whatever capitals its name holds', () => {
  const directory = readDirectory(SHAPES + 'AR Architecture for US clients\nSH Shop\ncoLLLL Component for US clients\n')
  assert.deepEqual(directory.namespaces, [{ shorthand: 'AR', name: 'Architecture for US clients' }, { shorthand: 'SH', name: 'Shop' }])
  assert.deepEqual(directory.taxonomies.map(entry => entry.name), ['Component for US clients'])
  assert.deepEqual(directoryHealth(directory), [])
})
test('the first line of a namespace declares it, even when its name looks like an allocation', () => {
  const directory = readDirectory(SHAPES + 'DS Design system 1\nAR Design studio\nAR Design studio\n')
  assert.deepEqual(directory.namespaces, [{ shorthand: 'DS', name: 'Design system 1' }, { shorthand: 'AR', name: 'Design studio' }])
  assert.deepEqual(directory.allocations, [{ namespace: 'AR', code: 'Design', key: 'studio' }])
})
test('comments and blank lines are skipped, also among the shapes', () => {
  const text = SHAPES.replace('LLNNLL\n', 'LLNNLL\n\n# words\n') + 'SH Shop\n'
  assert.deepEqual(readDirectory('# shapes\n' + text), readDirectory(SHAPES + 'SH Shop\n'))
  assert.deepEqual(readDirectory('# shapes\n' + text).shapes, {})
})
test('a junction reads the same above or below its allocations', () => {
  const lines = ['AR coAbCd coKind', 'AR coAbCd button', 'AR coKind kind']
  const above = readDirectory(SHAPES + 'AR Architecture\n' + lines.join('\n')), below = readDirectory(SHAPES + 'AR Architecture\n' + [...lines.slice(1), lines[0]].join('\n'))
  assert.deepEqual(above, below)
  assert.deepEqual(above.junctions, [{ namespace: 'AR', chain: ['coAbCd', 'coKind'] }])
  assert.deepEqual(directoryHealth(above), [])
})
test('a six-letter word stays a key unless a line starts with it', () => {
  const directory = readDirectory(SHAPES + 'AR Architecture\nAR coAbCd system\nAR coKind kind\nAR coAbCd coKind\n')
  assert.deepEqual(directory.allocations.map(entry => entry.key), ['system', 'kind'])
  assert.deepEqual(directory.junctions, [{ namespace: 'AR', chain: ['coAbCd', 'coKind'] }])
  assert.deepEqual(directoryHealth(directory), [])
  directory.allocations.push({ namespace: 'AR', code: 'coLamp', key: 'coKind' })
  assert.ok(directoryHealth(directory).some(error => error.includes('reads as a junction')))
  directory.allocations.splice(-1, 1, { namespace: 'AR', code: 'coLamp', key: 'two words' })
  assert.ok(directoryHealth(directory).some(error => error.includes('one word')))
})
test('a line nothing reads fails health', async () => {
  const root = await mkdtemp(join(tmpdir(), 'id1-'))
  try {
    await writeFile(join(root, '.id'), SHAPES + 'SH Shop\nsomething else\n')
    assert.deepEqual(await commands.health.run({ cwd: root }), { code: 1, out: 'Unknown .id entry: something else' })
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('allocate refuses a key that is an ID or holds a space, and never mints an existing key', async () => {
  const root = await mkdtemp(join(tmpdir(), 'id1-'))
  try {
    await writeFile(join(root, '.id'), SHAPES + 'SH Shop\ncoLLLL Component\nSH coAbCd button\nSH coQrSt coWxYz\n')
    await assert.rejects(allocate(join(root, '.id'), 'SH', 'coAbCd', 'coLLLL'), /reads as a junction/)
    await assert.rejects(allocate(join(root, '.id'), 'SH', 'two words', 'coLLLL'), /one word/)
    await assert.rejects(allocate(join(root, '.id'), 'SH', 'other', 'coWxYz'), /pool is full/)
    assert.equal((await allocate(join(root, '.id'), 'SH', 'other', 'coWxYa')).code, 'coWxYa')
    assert.deepEqual(commands.health.run({ cwd: root }), { code: 0, out: 'healthy' })
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('allocate never draws a pair another taxonomy reserves', async () => {
  const root = await mkdtemp(join(tmpdir(), 'id1-'))
  try {
    const reserved = [...'abcdefghijklmnoprstuvwxyz']
    await writeFile(join(root, '.id'), SHAPES + 'SH Shop\n' + reserved.map(letter => `c${letter}LLLL Kind ${letter}\n`).join(''))
    for (let index = 0; index < 12; index++) assert.ok(!reserved.includes((await allocate(join(root, '.id'), 'SH', `key${index}`, 'cLLLLL')).code[1]))
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('a first line declares a namespace, and a later one is an ID and its words', () => {
  const directory = readDirectory(SHAPES + 'DS Design system 1\nDS Design system 1\n')
  assert.deepEqual(directory.namespaces, [{ shorthand: 'DS', name: 'Design system 1' }])
  assert.deepEqual(directory.allocations, [{ namespace: 'DS', code: 'Design', key: 'system', name: '1' }])
})
test('a second ID for a record is a junction of the two', () => {
  const directory = readDirectory(SHAPES + 'AR Architecture\nenNNNN Engineer\nAR enQrSt engineer\nAR Al4821 Alma\nAR Al4821 enQrSt\n')
  assert.deepEqual(directoryHealth(directory), [])
  for (const id of ['Al4821', 'enQrSt']) assert.ok(describeResolved(directory, resolveCode(directory, `AR ${id}`)).endsWith('\n  junction   Al4821 enQrSt'))
  assert.ok(describeDirectory(directory).includes('Junctions\n\nAR Al4821 enQrSt  engineer'))
})
