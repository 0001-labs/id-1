import { ALPHABET, CAPITALS, parseCode, type Id } from './identifier'

const NAMESPACE = new RegExp(`^[${CAPITALS}]{2}$`)

function advance(state: number, symbol: string): number {
  const next = ALPHABET.indexOf(symbol)
  if (state === next) return 61
  if (state === 61 || next === 61) return (state + next + 1) % 61
  return (14 * state + 48 * next + 1) % 61
}

function namespaceState(namespace: string): number {
  if (!NAMESPACE.test(namespace)) throw new Error(`Namespace ${namespace} is not two capitals`)
  return advance(advance(61, namespace[0]), namespace[1])
}

function check(state: number, code: string): string {
  for (const symbol of code) state = advance(state, symbol)
  return ALPHABET[state]
}

export function checkCharacter(namespace: string, code: string): string {
  const state = namespaceState(namespace)
  if (!parseCode(code)) throw new Error(`${code} is not an ID-1 ID.`)
  return check(state, code)
}

export const checkedCode = (namespace: string, code: string): string => code + checkCharacter(namespace, code)

export function parseCheckedCode(namespace: string, value: string): Id | null {
  const state = namespaceState(namespace)
  const code = parseCode(value.slice(0, 6))
  return value.length === 7 && code && value[6] === check(state, code.id) ? code.id : null
}
