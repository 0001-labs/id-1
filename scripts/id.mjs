import { commands } from '../commands.mjs'

const [name, ...args] = process.argv.slice(2)
const { code, out } = await commands[name].run({ args })
console.log(out)
process.exitCode = code
