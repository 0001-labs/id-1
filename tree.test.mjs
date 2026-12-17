import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { commands } from './commands.mjs'
const { readDirectory } = await import('./src/id1.ts')
const { treePath, namespaceTree } = await import('./src/tree.ts')
const { layoutGraph } = await import('./src/util/graph.ts')
const { createExplorer } = await import('./src/util/explorer.ts')

const SHAPES = 'LLNNNN\nLLNNLL\nLLLLNN\nLLLLLL\nXXXXXX\n'
const files = {
  ST: SHAPES + 'ST Studio\nLT Lighting\nWO Workshop\ncoLLLL Component\nST coAbCd button\n',
  LT: SHAPES + 'LT Lighting\ncoLLLL Component\nLT coQrSt colour\n',
  WO: SHAPES + 'WO Workshop\nBA Bath\nLT Lighting\nST Studio\ncoLLLL Component\nWO coWxYz film\n',
  BA: SHAPES + 'BA Bath\ncoLLLL Component\nBA coLamp lamp\n',
}
const directories = Object.fromEntries(Object.entries(files).map(([namespace, text]) => [namespace, readDirectory(text)]))

test('the first file to list a namespace is its parent, and a child opens only when asked for', () => {
  const opened = [], catalogues = namespace => { opened.push(namespace); return directories[namespace] }
  assert.deepEqual(treePath(directories.ST, catalogues, 'WO'), ['ST', 'WO'])
  assert.deepEqual(opened, [])
  assert.deepEqual(treePath(directories.ST, catalogues, 'BA'), ['ST', 'WO', 'BA'])
  assert.ok(!opened.includes('BA'))
  assert.equal(treePath(directories.ST, catalogues, 'ZZ'), null)
  assert.deepEqual(namespaceTree(directories.ST, catalogues), { entries: [['ST'], ['ST', 'LT'], ['ST', 'WO'], ['ST', 'WO', 'BA']].map(path => ({ path, name: directories[path.at(-1)].namespaces[0].name })), problems: [] })
})
test('two files at one depth listing the same new namespace is a problem', () => {
  const tied = { ...directories, LT: readDirectory(files.LT.replace('LT Lighting\n', 'LT Lighting\nBA Bath\n')) }
  assert.match(namespaceTree(tied.ST, namespace => tied[namespace]).problems[0], /BA is listed by LT and WO/)
})
test('resolve and tree follow the master across folders', async () => {
  const root = await mkdtemp(join(tmpdir(), 'id1-'))
  const at = { ST: 'studio', LT: 'lighting', WO: 'workshop', BA: 'workshop/bath', ZZ: 'stray' }
  try {
    for (const [namespace, folder] of Object.entries(at)) {
      await mkdir(join(root, folder), { recursive: true })
      await writeFile(join(root, folder, '.id'), files[namespace] ?? SHAPES + 'ZZ Stray\n')
    }
    const master = join(root, 'studio/.id'), roots = [root]
    const tree = commands.tree.run({ master, roots })
    assert.equal(tree.code, 0)
    assert.equal(tree.out, ['ST Studio      1  studio/.id', '  LT Lighting  1  lighting/.id', '  WO Workshop  1  workshop/.id', '    BA Bath    1  workshop/bath/.id', '               4', '', 'Unregistered', 'ZZ Stray       0  stray/.id'].join('\n'))
    const far = commands.resolve.run({ cwd: join(root, 'studio'), args: ['BA', 'coLamp'], master, roots }).out
    assert.ok(far.startsWith('ST › WO › BA  workshop/bath/.id\ncoLamp'))
    assert.ok(far.includes('claimed    lamp'))
    const up = commands.resolve.run({ cwd: join(root, 'workshop/bath'), args: ['coAbCd'], master, roots }).out
    assert.ok(up.startsWith('ST  studio/.id\ncoAbCd'))
    assert.ok(up.includes('claimed    button'))
    assert.ok(!commands.resolve.run({ cwd: join(root, 'workshop/bath'), args: ['coAbCd'] }).out.includes('claimed'))
    assert.ok(commands.resolve.run({ cwd: tmpdir(), args: ['LT', 'coQrSt'], master, roots }).out.includes('claimed    colour'))
    assert.ok(!commands.resolve.run({ cwd: join(root, 'studio'), args: ['ZZ', 'coLamp'], master, roots }).out.includes('ZZ'))
    await mkdir(join(root, 'copy'))
    await writeFile(join(root, 'copy/.id'), files.BA)
    assert.match(commands.tree.run({ master, roots }).out, /Namespace BA is the namespace of 2 files/)
    assert.throws(() => commands.resolve.run({ cwd: join(root, 'studio'), args: ['BA', 'coLamp'], master, roots }), /2 files/)
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('the graph shows the children of each open step', () => {
  const entries = namespaceTree(directories.ST, namespace => directories[namespace]).entries
  assert.deepEqual(layoutGraph(entries, []).nodes.map(node => node.path.join(' ')), ['ST'])
  const { nodes, edges } = layoutGraph(entries, ['ST', 'WO'])
  assert.deepEqual(nodes.map(node => [node.path.at(-1), node.column, node.row, node.open]), [['ST', 0, 0, true], ['LT', 1, 0, false], ['WO', 1, 1, true], ['BA', 2, 0, false]])
  assert.deepEqual(edges, [{ from: [0, 0], to: [1, 0] }, { from: [0, 0], to: [1, 1] }, { from: [1, 1], to: [2, 0] }])
})
test('the explorer opens a namespace to the namespaces under it', () => {
  const node = (namespace, code) => ({ qualifiedId: `${namespace} ${code}`, namespace, shape: 'LLLLLL', label: code, group: '' })
  const { entries } = createExplorer({ name: 'Studio', namespace: 'ST', namespaces: [{ pair: 'ST', name: 'Studio' }, { pair: 'WO', name: 'Workshop' }, { pair: 'BA', name: 'Bath', under: 'WO' }], nodes: [node('ST', 'coAbCd'), node('WO', 'coWxYz'), node('BA', 'coLamp')], links: [], taxonomy: [], shapes: [], identifiers: [] })
  assert.deepEqual(entries(['namespaces']).map(entry => [entry.id, entry.count]), [['ST', 1], ['WO', 2]])
  assert.deepEqual(entries(['WO']).map(entry => [entry.path, entry.id]), [[['WO', 'BA'], 'BA'], [['WO', 'WO coWxYz'], 'coWxYz']])
  assert.deepEqual(entries(['WO', 'BA']).map(entry => entry.id), ['coLamp'])
})
test('resolve asks the host what each code is and prints the record it returns', async () => {
  const root = await mkdtemp(join(tmpdir(), 'id1-'))
  try {
    await writeFile(join(root, '.id'), files.LT)
    const asked = [], ask = async question => { asked.push(question); return question.id === 'coLive' ? { kind: 'Component', title: 'Live one', parent: 'Lighting', items: [{ id: 'coQrSt' }], link: 'https://example.test/coLive' } : null }
    const { code, out } = await commands.resolve.run({ cwd: root, args: ['LT', 'coLive', 'LT', 'coQrSt', 'LT', 'coNone'], ask })
    assert.equal(code, 0)
    assert.deepEqual(asked, [{ namespace: 'LT', id: 'coLive' }, { namespace: 'LT', id: 'coQrSt' }, { namespace: 'LT', id: 'coNone' }])
    assert.ok(out.includes('  record     Component · Live one\n  within     Lighting\n  holds      1\n  link       https://example.test/coLive'))
    assert.equal(out.split('record').length, 2)
  } finally { await rm(root, { recursive: true, force: true }) }
})
