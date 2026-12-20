import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { test } from 'node:test'
import ts from 'typescript'
import { commands, openDirect } from './commands.mjs'

const { checkedCode, readDirectory } = await import('./src/directory.ts')
const catalogue = `LLNNNN
Container
LLLLNN
Item
XXXXXX
SH Shop
fiNNLL File
fnLLLL Function
SH fi12Ab file:src/cart.ts
SH fnAbCd function:total
SH fi12Ab fnAbCd
`

async function project(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'id1-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  await mkdir(join(cwd, 'src'))
  await writeFile(join(cwd, '.id'), catalogue)
  await writeFile(join(cwd, 'src/cart.ts'), 'throw Error()\nexport async function total<T>() {}\n')
  return cwd
}

test('Direct is local and exact, even with a host and a checked ID', async t => {
  const cwd = await project(t)
  const lookup = openDirect(cwd)
  assert.deepEqual(lookup('fi12Ab'), { code: 0, out: 'src/cart.ts' })
  assert.deepEqual(lookup(checkedCode('SH', 'fnAbCd')), { code: 0, out: 'src/cart.ts:2' })
  assert.deepEqual(commands.direct.run({ cwd: join(cwd, 'src'), args: ['SH', 'fnAbCd'], ask: assert.fail }), { code: 0, out: 'cart.ts:2' })
  assert.deepEqual(commands.direct.run({ cwd, args: ['SH', 'fi12Ab fnAbCd'] }), { code: 0, out: 'src/cart.ts\nsrc/cart.ts:2' })
  assert.equal(commands.direct.run({ cwd, args: ['fnAbCd', 'fnAbCe'] }).code, 1)
  assert.equal(commands.direct.run({ cwd }).code, 2)
  assert.equal(lookup(checkedCode('SH', 'fnAbCd').replace(/^f/, 'g')).code, 1)
  for (const value of ['AR fnAbCd', 'fnabcd', 'fnAbCe', 'fnAbCd!', 'total', '']) assert.notEqual(lookup(value).code, 0)
  assert.equal(lookup('fnAbCd fi12Ab').code, 2)
  await rm(join(cwd, 'src/cart.ts'))
  assert.equal(lookup('fnAbCd').code, 1)
  assert.equal(lookup('fi12Ab').code, 1)
  assert.match(commands.resolve.run({ cwd, args: ['fnAbCd'] }).out, /source +unavailable/)
  assert.equal(commands.health.run({ cwd }).code, 0)
})

test('resolve includes source by default and uses the owning catalogue across projects', async t => {
  const cwd = await project(t)
  const local = await commands.resolve.run({ cwd, args: ['fi12Ab', 'fnAbCd'], ask: assert.fail })
  assert.match(local.out, /source +src\/cart.ts\n/)
  assert.match(local.out, /source +src\/cart.ts:2$/)
  assert.match(local.out, /claimed +function:total/)
  const master = join(cwd, 'master')
  await writeFile(master, 'LLNNNN\nLLNNLL\nLLLLNN\nLLLLLL\nXXXXXX\nAR Architecture\nSH Shop\n')
  const remote = await commands.resolve.run({ cwd: dirname(cwd), master, roots: [join(cwd, '.id')], args: ['SH', checkedCode('SH', 'fnAbCd')], ask: assert.fail })
  assert.ok(remote.out.endsWith(basename(cwd) + '/src/cart.ts:2'))
  for (const value of ['fnAbCe', 'fnabcd', checkedCode('SH', 'fnAbCd').replace(/^f/, 'g')]) {
    assert.doesNotMatch(commands.resolve.run({ cwd, args: ['SH', value] }).out, /source +/)
  }
})

test('ID filenames are explicit, preserve keys and rewrite imports without touching originals', async t => {
  const cwd = await project(t)
  const text = catalogue + 'SH fi34Cd file:src/shop.ts\n'
  const body = "export { total } from './cart'\nconst path = './cart'\nconst load = import('./cart.js')\n"
  await writeFile(join(cwd, '.id'), text)
  await writeFile(join(cwd, 'src/shop.ts'), body)
  const args = ['output']
  const out = join(cwd, 'output')
  assert.equal((await commands.filenames.run({ cwd })).code, 2)
  assert.equal((await commands.filenames.run({ cwd, args })).code, 0)
  assert.equal((await commands.filenames.run({ cwd, args })).code, 1)
  assert.equal(await readFile(join(out, '.id'), 'utf8'), text)
  assert.equal(await readFile(join(cwd, 'src/shop.ts'), 'utf8'), body)
  assert.equal(await readFile(join(out, 'src/fi34Cd.ts'), 'utf8'), body.replace("from './cart'", "from './fi12Ab'").replace('./cart.js', './fi12Ab.js'))
  assert.equal(openDirect(cwd)('fnAbCd').out, 'src/cart.ts:2')
  assert.equal(openDirect(out)('fnAbCd').out, 'src/fi12Ab.ts:2')
  assert.match(commands.resolve.run({ cwd: out, args: ['fnAbCd'] }).out, /source +src\/fi12Ab.ts:2/)
})

test('an unclaimed relative import stops the export before creating output', async t => {
  const cwd = await project(t)
  await writeFile(join(cwd, 'src/cart.ts'), "import './unclaimed'\n")
  const result = await commands.filenames.run({ cwd, args: ['output'] })
  assert.equal(result.code, 1)
  assert.match(result.out, /unclaimed/)
  await mkdir(join(cwd, 'output'))
})

test('Direct refreshes lines, rejects ambiguity and follows the same IDs after a move and rename', async t => {
  const cwd = await project(t)
  const lookup = openDirect(cwd)
  const file = join(cwd, 'src/cart.ts')
  await writeFile(file, 'function totals() {}\r\n\r\nexport function* total() {}\r\n')
  assert.equal(lookup('fnAbCd').out, 'src/cart.ts:3')
  for (const body of ['function totals() {}', 'function total() {}\nfunction total() {}']) {
    await writeFile(file, body)
    assert.equal(lookup('fnAbCd').code, 1)
  }
  await writeFile(join(cwd, 'sum.ts'), 'export function sum() {}')
  await writeFile(join(cwd, '.id'), catalogue.replace('src/cart.ts', 'sum.ts').replace('function:total', 'function:sum'))
  assert.equal(openDirect(cwd)('fnAbCd').out, 'sum.ts:1')
})

test('Direct refuses escaping paths, invalid claims and missing or ambiguous file junctions', async t => {
  const cwd = await project(t)
  await symlink(join(cwd, 'src'), join(cwd, 'alias'), 'junction')
  for (const path of ['../cart.ts', '/cart.ts', 'alias/cart.ts', 'src']) {
    await writeFile(join(cwd, '.id'), catalogue.replace('src/cart.ts', path))
    assert.equal(openDirect(cwd)('fi12Ab').code, 1)
  }
  for (const content of [
    catalogue.replace('SH fi12Ab fnAbCd', ''),
    catalogue + 'SH fi12Cd file:other.ts\nSH fi12Cd fnAbCd\n',
    catalogue + 'SH fnAbCd function:other\n',
  ]) {
    await writeFile(join(cwd, '.id'), content)
    assert.equal(openDirect(cwd)('fnAbCd').code, 1)
  }
})

test('every Direct target in this package agrees with the TypeScript declaration', async () => {
  const { allocations } = readDirectory(await readFile('.id', 'utf8'))
  const lookup = openDirect()
  const declarations = new Map()
  for (const { key, code } of allocations.filter(entry => entry.key.startsWith('file:'))) {
    const path = key.slice(5)
    assert.deepEqual(lookup(code), { code: 0, out: path })
    const source = ts.createSourceFile(path, await readFile(path, 'utf8'), ts.ScriptTarget.Latest)
    for (const node of source.statements) {
      if (!ts.isFunctionDeclaration(node) || !node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) continue
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source))
      declarations.set('function:' + node.name.text, path + ':' + (line + 1))
    }
  }
  assert.ok(declarations.size)
  for (const { key, code } of allocations.filter(entry => entry.key.startsWith('function:'))) {
    assert.deepEqual(lookup(code), { code: 0, out: declarations.get(key) }, key)
    declarations.delete(key)
  }
  assert.deepEqual([...declarations.keys()], [])
})
