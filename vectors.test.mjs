import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import './register.mjs'
const id = { ...await import('./src/directory.ts'), ...await import('./src/namespace.ts'), ...await import('./src/taxonomy.ts') }
const vectors = JSON.parse(readFileSync(new URL('./vectors.json', import.meta.url), 'utf8'))
const bits = hex => [...hex].flatMap(digit => [...parseInt(digit, 16).toString(2).padStart(4, '0')].map(bit => bit === '1'))
const hex = cells => cells.map(Number).join('').match(/.{4}/g).map(nibble => parseInt(nibble, 2).toString(16)).join('')
const blocked = code => id.codeShape(code) === 'LLLLNN' ? id.blockedLLLLNNCode(code) : id.blockedCodeLetters(code)

test('vectors belong to this release', () => {
  const release = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version
  assert.equal(vectors.spec, Number(release.split('.')[0]))
})

test('each code has its shape', () => {
  for (const [shape, codes] of Object.entries(vectors.shapes)) for (const code of codes) {
    assert.deepEqual(id.parseCode(code), { shape, id: code }, code)
    assert.equal(id.codeShape(code), shape, code)
    assert.ok(id.isCodeOf(shape, code), code)
    for (const other of Object.keys(vectors.shapes)) if (other !== shape) assert.ok(!id.isCodeOf(other, code), `${code} ${other}`)
  }
})

test('strings that are not codes', () => {
  for (const value of vectors.notCodes) {
    assert.equal(id.parseCode(value), null, JSON.stringify(value))
    assert.equal(id.codeShape(value), null, JSON.stringify(value))
  }
})

test('taxonomy patterns take their codes and no others', () => {
  for (const { pattern, shape, matches, misses } of vectors.taxonomies) {
    const taxonomy = { shorthand: pattern.slice(0, 2), name: pattern, shape: id.patternShape(pattern), pattern }
    assert.equal(taxonomy.shape, shape, pattern)
    assert.deepEqual(id.taxonomyHealth([taxonomy]), [], pattern)
    for (const code of matches) assert.equal(id.taxonomyOf({ taxonomies: [taxonomy] }, code), taxonomy, `${pattern} ${code}`)
    for (const code of misses) assert.equal(id.taxonomyOf({ taxonomies: [taxonomy] }, code), undefined, `${pattern} ${code}`)
  }
  for (const pattern of vectors.notTaxonomies) {
    const taxonomy = { shorthand: pattern.slice(0, 2), name: pattern, shape: id.patternShape(pattern), pattern }
    assert.notDeepEqual(id.taxonomyHealth([taxonomy]), [], pattern)
  }
})

test('namespaces and their written form', () => {
  const { valid, invalid, written, notWritten } = vectors.namespaces
  for (const shorthand of valid) assert.deepEqual(id.namespaceHealth([{ shorthand, name: shorthand }]), [], shorthand)
  for (const shorthand of invalid) assert.notDeepEqual(id.namespaceHealth([{ shorthand, name: shorthand }]), [], shorthand)
  for (const { text, namespace, code } of written) {
    assert.deepEqual(id.splitNamespaced(text), { namespace, code }, text)
    assert.ok(id.parseCode(code), text)
    assert.equal(id.namespacedCode(namespace, code), text)
  }
  for (const text of notWritten) {
    const { namespace, code } = id.splitNamespaced(text)
    assert.ok(!namespace || !id.parseCode(code), text)
  }
})

test('junctions', () => {
  for (const { text, parts } of vectors.junctions.valid) {
    assert.deepEqual(id.junctionParts(text), parts, text)
    assert.ok(id.isJunction(text), text)
    assert.equal(id.junction(...parts.map(part => part.code)), text)
  }
  for (const text of vectors.junctions.invalid) {
    assert.equal(id.junctionParts(text), null, JSON.stringify(text))
    assert.ok(!id.isJunction(text), JSON.stringify(text))
  }
})

test('one ID and words, or only IDs, on each line', () => {
  const text = 'LLNNNN\nLLNNLL\nLLLLNN\nLLLLLL\nXXXXXX\nAR Architecture\n' + vectors.lines.map(({ line }) => line + '\n').join('')
  const directory = id.readDirectory(text)
  assert.deepEqual(directory.allocations, vectors.lines.filter(({ code }) => code).map(({ line, ...entry }) => ({ namespace: 'AR', ...entry })))
  assert.deepEqual(directory.junctions, vectors.lines.filter(({ chain }) => chain).map(({ chain }) => ({ namespace: 'AR', chain })))
  assert.deepEqual(id.directoryHealth(directory), [])
  assert.equal(id.writeDirectory(directory), text)
})

test('blocked codes are never drawn', () => {
  for (const code of vectors.blocked.never) assert.ok(id.parseCode(code) && blocked(code), code)
  for (const code of vectors.blocked.allowed) assert.ok(id.parseCode(code) && !blocked(code), code)
})

test('check characters', () => {
  for (const { namespace, code, written } of vectors.check.written) {
    assert.equal(id.checkedCode(namespace, code), written, written)
    assert.equal(id.parseCheckedCode(namespace, written), code, written)
  }
  for (const { namespace, written, reason } of vectors.check.rejected) assert.equal(id.parseCheckedCode(namespace, written), null, reason)
})

test('scan strips encode and decode', () => {
  const { strips, rejected, unencodable } = vectors.scan
  for (const { code, bits: strip } of strips) {
    assert.equal(hex(id.encodeScan(code)), strip, code)
    assert.equal(id.decodeScan(bits(strip)), code, code)
  }
  for (const { bits: strip, reason } of rejected) assert.equal(id.decodeScan(bits(strip)), null, reason)
  for (const value of unencodable) assert.equal(id.encodeScan(value), null, JSON.stringify(value))
})
