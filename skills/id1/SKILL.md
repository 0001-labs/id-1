---
name: id1
description: Annotate a codebase with ID-1, resolve IDs or verify changes to check characters and concurrent allocation.
---

# ID-1

Each record has one stable six-character ID. The root `.id` holds the vocabulary. Read it first. See the [specification](https://id.0001.dev/docs/spec).

## Annotate a codebase

1. Collect the project’s own nouns from its schema, interface and routes. Use a singular capitalised word for each shape, such as Person or Component. Leave an unused shape as its mask. `L` means letter, `N` digit and `X` either.

   | Mask | Holds | Examples |
   | --- | --- | --- |
   | LLNNNN | Who or what acts | User, Agent, Machine |
   | LLNNLL | A container | List, Folder, Team |
   | LLLLNN | A project or product | Project, App, Site |
   | LLLLLL | One thing | Item, Task, Component |
   | XXXXXX | Something that happened | Event, Action, Call |

2. Choose two capitals for the namespace. Prefer the product’s initials or first two letters. Check the parent catalogue for conflicts.
3. Put the five shape words in order, then the namespace on line six. Add taxonomies only where the ID should reveal a narrower kind. Each starts with a lowercase pair, fits one shape and cannot overlap another taxonomy. A fixed prefix spends capacity. For example, `agNNNN` leaves 10,000 IDs.

   ```text
   Person
   List
   Project
   Part
   Event
   SH Shop
   coLLLL Component
   epLLLL Endpoint
   svNNLL Service
   ```

4. Run `health` until it says `healthy`. Include it in the build. For a static record, `allocate SH button coLLLL` writes a line like `SH coAbCd button`. Use a stable key such as `button`. Retrying it returns the same ID. Never reassign an ID.
5. For database records, store a `code` alongside the durable key. Use `claimCode(pattern, { taken, reserved })`, enforce uniqueness on `foldCode(code)` and build patterns with `patternSource`.

## Read a catalogue

After the namespace, a line is one of two kinds. One ID and words say what that ID is. Only IDs make a junction. The catalogue has no hyphens.

```text
SH Lamp01 lamps
SH coAbCd button Lamp button
SH Lamp01 coAbCd
```

The first word is the key and any more words are its name. Several words starting with a capital are a name alone. Every ID in a junction needs its own line. A junction reads from the first ID to the last, such as a container and what it holds. Use one for a record’s second ID too.

A child with its own catalogue gets a namespace and `.id`. List child namespaces alphabetically after the parent’s own line. The first file listing a namespace is its parent. A child listing its parent is a reference. Pass the top file as `master` and search folders as `roots` for cross-file resolution.

Save the namespace, ID and purpose in the task handoff. On resuming, run `resolve SH coAbCd` first. Verify the claim and current source. Search again if missing or unrelated. Near matches are suggestions. Ask the owning application about unclaimed IDs.

`resolve SH coAbCd1` checks the seventh symbol in releases 8 and 9. For older checked forms, confirm the original ID with the issuing version and regenerate it with `checkedCode`. Keep only six characters in storage.

## Verify changes

Use [Lean 4](https://lean-lang.org/) for the check-character algorithm. Prove that replacing a symbol or swapping distinct neighbours invalidates a checked form, including its last pair. Compare the proof with `src/check.ts` and `vectors.json`.

Use [TLA+ and TLC](https://lamport.azurewebsites.net/tla/tla.html) for allocation. Model competing writers and interrupted recovery. Check that saved claims survive and live writers keep their locks. Replay failures with isolated files.

## Commands

A host registers the [commands](https://id.0001.dev/docs/annotate). Without one, save this as `id.mjs` and run `node id.mjs health`.

```js
import '@0001-labs/id-1/register'
const { commands } = await import('@0001-labs/id-1/commands')
const [name = 'overview', ...args] = process.argv.slice(2)
const { code, out } = await commands[name].run({ args, cwd: process.cwd() })
console.log(out)
process.exitCode = code
```

For [Direct lookup](https://id.0001.dev/docs/annotate#direct-lookup), claim `file:src/cart.ts` and `function:total`. Join their IDs in that order. `resolve` shows their locations automatically. `direct` prints locations alone. Keep IDs on moves and renames.

Available commands are `overview`, `health`, `resolve`, `direct`, `tree`, `hardcoded` and `allocate`.
