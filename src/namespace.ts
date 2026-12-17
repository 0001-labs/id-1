export type Namespace = { shorthand: string; name: string }

export function namespaceOf({ namespaces }: { namespaces: Namespace[] }, _id: string, qualified?: string): Namespace | undefined {
  const shorthand = qualified
  return namespaces.find(namespace => namespace.shorthand === shorthand) ?? (!qualified && namespaces.length === 1 ? namespaces[0] : undefined)
}

export function namespaceHealth(namespaces: Namespace[]): string[] {
  const problems: string[] = []
  for (const { shorthand, name } of namespaces) {
    if (!/^[A-Z]{2}$/.test(shorthand)) problems.push(`Namespace ${shorthand} is not two capitals`)
    if (!name) problems.push(`Namespace ${shorthand} has no name`)
  }
  return problems
}

export const namespacedCode = (namespace: string | undefined, code: string) => namespace ? `${namespace} ${code}` : code

export function splitNamespaced(value: string): { namespace?: string; code: string } {
  const match = /^([A-Z]{2}) (\S+(?: \S+)*)$/.exec(value)
  return match ? { namespace: match[1], code: match[2] } : { code: value }
}

const DASHED = /-([A-Z]{2})-([A-Za-z0-9]{6})(?![A-Za-z0-9])/g

export function dashedNamespaces(files: Record<string, string>): { path: string; line: number; label: string }[] {
  return Object.entries(files).flatMap(([path, text]) => [...text.matchAll(DASHED)]
    .map(match => ({ path, line: text.slice(0, match.index).split('\n').length, label: match[0] })))
}
