import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { commands } from './commands.mjs'
const { checkedCode, describeResolved, readDirectory, resolveCode } = await import('./src/directory.ts')

const ID = 'LLNNNN\nLLNNLL\nLLLLNN\nLLLLLL\nXXXXXX\nAR Architecture\nSH Shop\nenNNNN Engineer\ncoLLLL Component\nAR en4712 engineer\nAR coAbCd button\nAR coObCd lamp Lamp itself\nAR Lamp01 lamps\nAR coQrSt Press it\nAR Al4821 Alma\nAR Lamp01 coQrSt\nAR Lamp01 coObCd\nAR Al4821 en4712\n'
const root = await mkdtemp(join(tmpdir(), 'id1-resolve-'))
await writeFile(join(root, '.id'), ID)
const resolve = (...args) => commands.resolve.run({ cwd: root, args })
test.after(() => rm(root, { recursive: true, force: true }))

test('a written form that passes resolves its six characters and says so', () => {
  const written = checkedCode('AR', 'coAbCd')
  const { code, out } = resolve(`AR ${written}`)
  assert.equal(code, 0)
  assert.equal(out, `coAbCd\n  shape      LLLLLL\n  taxonomy   co · Component\n  namespace  AR · Architecture\n  claimed    button\n  check      ${written} passes`)
  assert.deepEqual(resolve('AR', written), { code, out })
})

test('a wrong check character fails with exit 1 and offers the near match', () => {
  const written = 'coAbCe' + checkedCode('AR', 'coAbCd').at(-1)
  assert.deepEqual(resolve(`AR ${written}`), { code: 1, out: `${written}  check failed: a character is wrong, or the ID belongs to another namespace\n  did you mean coAbCd · button` })
})

test('a check character keeps only the near matches it fits, claimed or not', () => {
  const [record] = resolveCode(readDirectory(ID), 'AR coAb0d' + checkedCode('AR', 'coAbod').at(-1))
  assert.equal(record.check, 'failed')
  assert.deepEqual(record.near.map(entry => entry.code), ['coAbod'])
})

test('a seven-character form without a namespace cannot be checked', () => {
  assert.deepEqual(resolve('coAbCd9'), { code: 0, out: 'coAbCd9  not an ID\n  check      needs the namespace, as in NS coAbCd9' })
})

test('a claimed ID says what it is and which junctions hold it', () => {
  assert.ok(resolve('AR coAbCd').out.endsWith('\n  claimed    button'))
  assert.ok(resolve('AR coQrSt').out.endsWith('\n  claimed    Press it\n  junction   Lamp01 coQrSt'))
  assert.ok(resolve('AR Al4821').out.endsWith('\n  claimed    Alma\n  junction   Al4821 en4712'))
  assert.ok(resolve('AR coObCd').out.endsWith('\n  claimed    lamp · Lamp itself\n  junction   Lamp01 coObCd'))
  assert.deepEqual(resolveCode(readDirectory(ID), 'AR coAbCd')[0].claim, { namespace: 'AR', code: 'coAbCd', key: 'button' })
})

test('an ID in many junctions shows five, the ones that end at it first', () => {
  const parts = ['coPaaa', 'coPbbb', 'coPccc', 'coPddd', 'coPeee', 'coPfff']
  const directory = readDirectory(ID + parts.map(part => `AR ${part} part-${part}\nAR Lamp01 ${part}\n`).join('') + 'AR Al4821 Lamp01\n')
  const lines = describeResolved(directory, resolveCode(directory, 'AR Lamp01')).split('\n').slice(-6)
  assert.deepEqual([lines[0], lines[5]], ['  junction   Al4821 Lamp01', '  and 4 more junctions'])
})

test('look-alikes, case slips and swaps of neighbours find the claimed code', () => {
  assert.ok(resolve('AR co0bCd').out.includes('\n  did you mean coObCd · lamp · Lamp itself\n'))
  assert.ok(resolve('AR coabcd').out.endsWith('\n  did you mean coAbCd · button'))
  assert.ok(resolve('AR coAbdC').out.endsWith('\n  did you mean coAbCd · button'))
  assert.ok(resolve('AR en47l2').out.endsWith('\n  did you mean en4712 · engineer'))
  assert.deepEqual(resolveCode(readDirectory(ID), 'AR coabcd')[0].near, [{ code: 'coAbCd', how: 'case', claim: { namespace: 'AR', code: 'coAbCd', key: 'button' } }])
  assert.equal(resolve('AR co0bCd').code, 0)
})

test('an unknown ID prints its shape, and IDs after a namespace all read in it', () => {
  assert.deepEqual(resolve('AR zz9999'), { code: 0, out: 'zz9999\n  shape      LLNNNN\n  namespace  AR · Architecture' })
  const { out } = resolve('AR', 'Lamp01', 'coQrSt')
  assert.equal(out, resolve('AR Lamp01 coQrSt').out)
  assert.equal(out, [resolve('AR Lamp01').out, resolve('AR coQrSt').out].join('\n\n'))
  assert.deepEqual(resolve('SH coabcd'), { code: 0, out: 'coabcd\n  shape      LLLLLL\n  taxonomy   co · Component\n  namespace  SH · Shop' })
})
