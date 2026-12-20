import { commands } from '../commands.mjs'

const { code, out } = commands.direct.run({ args: process.argv.slice(2) })
console.log(out)
process.exitCode = code
