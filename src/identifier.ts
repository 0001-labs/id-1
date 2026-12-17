import { blockedCodeLetters, blockedLLLLNNCode } from './util/blockedWords'

export const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
export const CAPITALS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
export const DIGITS = '0123456789'
export const ALPHABET = DIGITS + LETTERS

export const LLNNNN_CODE = /^[A-Za-z]{2}[0-9]{4}(?![\s\S])/
export const LLNNLL_CODE = /^[A-Za-z]{2}[0-9]{2}[A-Za-z]{2}(?![\s\S])/
export const LLLLNN_CODE = /^[A-Za-z]{4}[0-9]{2}(?![\s\S])/
export const LLLLLL_CODE = /^[A-Za-z]{6}(?![\s\S])/
export const ANY_CODE = /^[A-Za-z0-9]{6}(?![\s\S])/
export const XXXXXX_CODE = new RegExp(`^(?!${[LLNNNN_CODE, LLNNLL_CODE, LLLLNN_CODE, LLLLLL_CODE].map(pattern => pattern.source.slice(1)).join('|')})[A-Za-z0-9]{6}(?![\\s\\S])`)

export type CodeShape = 'LLNNNN' | 'LLNNLL' | 'LLLLNN' | 'LLLLLL' | 'XXXXXX'
declare const idBrand: unique symbol
export type Id<K extends CodeShape = CodeShape> = string & { readonly [idBrand]: K }
export type LLNNNNId = Id<'LLNNNN'>
export type LLNNLLId = Id<'LLNNLL'>
export type LLLLNNId = Id<'LLLLNN'>
export type LLLLLLId = Id<'LLLLLL'>
export type XXXXXXId = Id<'XXXXXX'>
export type ParsedCode = { [K in CodeShape]: { shape: K; id: Id<K> } }[CodeShape]

export const CODE_PATTERN = { LLNNNN: LLNNNN_CODE, LLNNLL: LLNNLL_CODE, LLLLNN: LLLLNN_CODE, LLLLLL: LLLLLL_CODE, XXXXXX: XXXXXX_CODE } as const

export function parseCode(value: unknown): ParsedCode | null {
  if (typeof value !== 'string' || !ANY_CODE.test(value)) return null
  for (const shape of ['LLNNNN', 'LLNNLL', 'LLLLNN', 'LLLLLL'] as const) {
    if (CODE_PATTERN[shape].test(value)) return { shape, id: value } as ParsedCode
  }
  return { shape: 'XXXXXX', id: value as XXXXXXId }
}

export const codeShape = (value: unknown): CodeShape | null => parseCode(value)?.shape ?? null
export const isCodeOf = <K extends CodeShape>(shape: K, value: unknown): value is Id<K> => codeShape(value) === shape

export type Random = () => number

export function secureRandom(): number {
  const value = new Uint32Array(1)
  globalThis.crypto.getRandomValues(value)
  return value[0] / 2 ** 32
}

const pick = (chars: string, random: Random): string => {
  const value = random()
  if (!Number.isFinite(value) || value < 0 || value >= 1) throw new RangeError('Random values must be in [0, 1).')
  return chars[Math.floor(value * chars.length)]
}

const PLAIN: Record<string, string> = { ø: 'o', æ: 'a', œ: 'o', ß: 's', ð: 'd', þ: 't', ł: 'l', đ: 'd', ı: 'i' }

function latinLetters(value: string): string {
  return [...value.normalize('NFKD').toLowerCase()]
    .map(letter => PLAIN[letter] ?? letter)
    .join('')
    .replace(/[^a-z]/g, '')
}

export function nameLetters(name: string, email = ''): string | null {
  const words = name.trim().split(/\s+/)
  for (const source of [words[0] ?? '', name, email.split('@')[0] ?? '']) {
    const letters = latinLetters(source)
    if (letters.length >= 2) return letters[0].toUpperCase() + letters[1]
  }
  return null
}

export class PoolFull extends Error {
  pattern: string
  constructor(pattern: string) {
    super(`The ${pattern} pool is full.`)
    this.name = 'PoolFull'
    this.pattern = pattern
  }
}

const DRAWN_LETTERS = LETTERS.replace(/[IlO]/g, '')
const SLOTS: Record<string, string> = { L: DRAWN_LETTERS, N: DIGITS, X: DIGITS.slice(2) + DRAWN_LETTERS, O: CAPITALS, P: CAPITALS }
export const foldCode = (code: string): string => code.toLowerCase().replace(/0/g, 'o').replace(/[1i]/g, 'l')

const reservedPairs = (reserved: readonly string[] = [], own = '') => new Set(reserved.map(entry => entry.slice(0, 2)).filter(pair => pair !== own))
const usable = (candidate: string, shape: CodeShape, reserved: Set<string>) => parseCode(candidate)?.shape === shape && !(shape === 'LLLLNN' ? blockedLLLLNNCode(candidate) : blockedCodeLetters(candidate)) && !reserved.has(candidate.slice(0, 2))

export type MintOptions = { taken?: (code: string) => boolean; random?: Random; at?: Record<number, string>; reserved?: readonly string[] }

export const patternShape = (pattern: string) => pattern.includes('X') ? 'XXXXXX' : parseCode(pattern.replace(/N/g, '1').replace(/[LOP]/g, 'a'))?.shape ?? null

function slotsOf(pattern: string) {
  const slots = pattern.replace(/\s/g, '')
  const shape = patternShape(slots)
  if (slots.length !== 6 || !shape) throw new Error(`${pattern} is not a six-character pattern.`)
  return { slots, shape }
}

export function mintCode(pattern: string, options: MintOptions = {}): string {
  const random = options.random ?? secureRandom
  const { slots, shape } = slotsOf(pattern)
  const reserved = reservedPairs(options.reserved, [0, 1].map(index => options.at?.[index] ?? (SLOTS[slots[index]] ? '' : slots[index])).join(''))
  for (let attempt = 0; attempt < 1000; attempt++) {
    const candidate = [...slots].map((slot, index) => options.at?.[index] ?? (SLOTS[slot] ? pick(SLOTS[slot], random) : slot)).join('')
    if (usable(candidate, shape, reserved) && !options.taken?.(candidate)) return candidate
  }
  throw new PoolFull([...slots].map((slot, index) => options.at?.[index] ?? slot).join(''))
}

export function codeCandidate<K extends CodeShape>(shape: K, { letters, ...options }: { letters?: string | null; random?: Random; reserved?: readonly string[] } = {}): Id<K> {
  if (letters && !/^[A-Za-z]{2}(?![\s\S])/.test(letters)) throw new Error('A prefix must be exactly two ASCII letters.')
  return mintCode(shape, { ...options, at: letters ? { 0: letters[0], 1: letters[1] } : undefined }) as Id<K>
}

export function backfillCodes<T>(rows: readonly T[], pattern: string, options: Omit<MintOptions, 'at'> & { at?: (row: T) => Record<number, string> | undefined } = {}): [T, string][] {
  const minted = new Set<string>()
  return rows.map(row => {
    const code = mintCode(pattern, { random: options.random, reserved: options.reserved, at: options.at?.(row), taken: code => minted.has(code) || !!options.taken?.(code) })
    minted.add(code)
    return [row, code]
  })
}

export type ClaimOptions = Omit<MintOptions, 'taken'> & { taken: (code: string, key: string) => boolean | Promise<boolean> }

export async function claimCode(pattern: string, { taken, ...options }: ClaimOptions): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = mintCode(pattern, options)
    if (!await taken(code, foldCode(code))) return code
  }
  throw new PoolFull(pattern)
}

export const SLOT_SOURCE: Record<string, string> = { L: '[A-Za-z]', N: '[0-9]', X: '[A-Za-z0-9]', O: '[A-Z]', P: '[A-Z]' }

export function patternSource(pattern: string): string {
  const { slots } = slotsOf(pattern)
  if (!ANY_CODE.test(slots.replace(/[LNOPX]/g, 'a'))) throw new Error(`${pattern} is not a six-character pattern.`)
  const runs: [string, number][] = []
  for (const part of [...slots].map(slot => SLOT_SOURCE[slot] ?? slot)) {
    if (runs.at(-1)?.[0] === part) runs.at(-1)![1]++
    else runs.push([part, 1])
  }
  const body = runs.map(([part, count]) => part.length > 1 && count > 1 ? `${part}{${count}}` : part.repeat(count)).join('')
  if (!slots.includes('X')) return body
  const structured = (Object.keys(CODE_PATTERN) as CodeShape[]).filter(shape => shape !== 'XXXXXX').map(patternSource)
  return `(?!(?:${structured.join('|')})(?![A-Za-z0-9]))${body}`
}

export function caseVariantsLLNNNN(code: string): string[] {
  const [first, second] = [code[0], code[1]].map(letter => [...new Set([letter.toUpperCase(), letter.toLowerCase()])])
  return first.flatMap(a => second.map(b => a + b + code.slice(2)))
}

export function junction(...codes: string[]): string {
  if (codes.length < 2) throw new Error('A junction joins two IDs or more.')
  for (const code of codes) if (!codeShape(code)) throw new Error(`${code} is not an ID-1 ID.`)
  return codes.join(' ')
}

export function junctionParts(value: string): { code: string; shape: CodeShape }[] | null {
  const codes = value.split(' ')
  if (codes.length < 2) return null
  const parts = codes.map(code => ({ code, shape: codeShape(code) }))
  return parts.every((part): part is { code: string; shape: CodeShape } => part.shape !== null) ? parts : null
}

export const isJunction = (value: string): boolean => junctionParts(value) !== null
