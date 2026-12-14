import { test } from 'node:test'
import assert from 'node:assert/strict'
import './register.mjs'
const { checkCharacter, checkedCode, parseCheckedCode, ALPHABET, CAPITALS } = await import('./src/directory.ts')

const { check: { written: examples } } = (await import('./vectors.json', { with: { type: 'json' } })).default
const symbols = position => position < 2 ? CAPITALS : ALPHABET
const passes = (namespace, written) => parseCheckedCode(namespace, written) !== null

test('fixed examples follow the definition', () => {
  for (const { namespace, code, written } of examples) {
    assert.equal(checkCharacter(namespace, code), written.at(-1))
    assert.equal(checkedCode(namespace, code), written)
    assert.equal(parseCheckedCode(namespace, written), code)
  }
})

test('each last symbol yields a distinct check character', () => {
  for (const { namespace, code } of examples) {
    const checks = Array.from(ALPHABET, symbol => checkCharacter(namespace, code.slice(0, 5) + symbol))
    assert.deepEqual(new Set(checks), new Set(ALPHABET))
  }
})

test('every single wrong character is caught', () => {
  for (let position = 0; position < 8; position++) for (const a of symbols(position)) for (const b of symbols(position)) if (a !== b) {
    const text = 'ARcoAbCd'.slice(0, position) + a + 'ARcoAbCd'.slice(position + 1)
    const [namespace, code] = [text.slice(0, 2), text.slice(2)]
    const typo = [...text]; typo[position] = b
    const [typoNamespace, typoCode] = [typo.slice(0, 2).join(''), typo.slice(2).join('')]
    assert.notEqual(checkCharacter(namespace, code), checkCharacter(typoNamespace, typoCode), `${text} ${typo.join('')}`)
  }
  for (const symbol of ALPHABET) assert.equal(passes('AR', 'coAbCd' + symbol), symbol === 'k')
})

test('every swap of neighbours is caught', () => {
  for (let position = 0; position < 6; position++) for (const a of ALPHABET) for (const b of ALPHABET) {
    const written = [...checkedCode('AR', ('coAbCd'.slice(0, position) + a + b + 'coAbCd').slice(0, 6))]
    const [left, right] = [written[position], written[position + 1]]
    if (left === right) continue
    ;[written[position], written[position + 1]] = [right, left]
    assert.equal(passes('AR', written.join('')), false, written.join(''))
  }
  for (const a of CAPITALS) for (const b of CAPITALS) if (a !== b) assert.notEqual(checkCharacter(a + b, 'coAbCd'), checkCharacter(b + a, 'coAbCd'))
})

test('0 and z are distinct in the ID and the check character', () => {
  for (const [a, b] of [['co0bCd', 'cozbCd'], ['co0zCd', 'coz0Cd']]) {
    const written = checkedCode('AR', a)
    assert.ok(!passes('AR', b + written.at(-1)))
  }
  assert.ok(!passes('AR', 'coAbCM0'))
  assert.ok(!passes('AR', 'coAbC5z'))
})

test('codes pasted under another namespace rarely pass', () => {
  let passed = 0, total = 0
  for (const a of CAPITALS) for (const b of CAPITALS) for (const c of CAPITALS) for (const d of CAPITALS) if (a + b !== c + d) {
    total++
    if (passes(c + d, checkedCode(a + b, 'coAbCd'))) passed++
  }
  assert.equal(`${passed}/${total}`, '6942/456300')
})

test('bad input is rejected like the other helpers', () => {
  for (const namespace of ['ar', 'A', 'ARS', 'A1']) {
    assert.throws(() => checkCharacter(namespace, 'coAbCd'), /not two capitals/)
    assert.throws(() => checkedCode(namespace, 'coAbCd'), /not two capitals/)
    assert.throws(() => parseCheckedCode(namespace, 'coAbCd9'), /not two capitals/)
  }
  for (const code of ['coAbC', 'coAbCd9', 'co-bCd', '']) {
    assert.throws(() => checkCharacter('AR', code), /is not an ID-1 ID/)
    assert.throws(() => checkedCode('AR', code), /is not an ID-1 ID/)
  }
  for (const text of ['coAbCd', 'coAbCd99', 'co-bCd9', ' coAbCd9', 'AR coAbCd9', '']) assert.equal(parseCheckedCode('AR', text), null)
})
