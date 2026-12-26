# Crash Test for n8n

**Try it: https://redsf.github.io/n8n-crash-test/**

![Crash Test for n8n](share.png)

Drop in an n8n workflow and find out what breaks it. 25 checks show what fails, where, and how to fix it.

- **8 disasters:** an expired login, an empty search, the same order twice, a broken AI answer, and more.
- **17 build checks:** links to renamed steps, keys in plain text, loops that never come back, webhooks that can't reply, and more.

It reads the workflow's settings and connections and works out what n8n would do. Nothing is run, and nothing leaves the browser. The checks take milliseconds; the page shows them one by one so you can follow along.

**What it can't see:** whether your logins work, what your code does, or what real data looks like.

## Use it inside Claude Code

The same 25 checks, as a skill. Claude checks your workflow, explains what breaks, fixes a copy when you ask, and compares the two so you can see what changed. Your original file stays as it is.

```
/plugin marketplace add Redsf/n8n-crash-test
/plugin install n8n-crash-test@n8n-crash-test
```

Or copy the folder `skills/n8n-crash-test` into `~/.claude/skills`. Then ask something like "crash test this workflow: orders.json".

The checks need Node.js 21 or newer and run on your computer. Claude itself reads your workflow to explain and fix it, so take out any passwords or keys first.

You can also run them without Claude:

```bash
node skills/n8n-crash-test/scripts/crash.mjs check workflow.json   # or a whole folder
```

## Run the app yourself

```bash
python3 -m http.server 8377   # then open http://localhost:8377
npm test
```

| Folder | What it holds |
|---|---|
| `js/engine` | The checks, and the advice for each problem |
| `js/ui` | The screens, n8n-style canvas, node icons and share picture |
| `icons` | App logos shown on the nodes |
| `js/samples.js` | Example workflows |
| `skills` | The Claude skill, with its own copy of the engine (`npm run copy-engine` updates it) |
| `test` | Tests for the engine and the skill |

## Licence and credits

The code is free to use under the [MIT licence](LICENSE), and so is the whole Claude skill folder. MIT does **not** cover the pictures below or the R7 logo:

- 32 step icons (`GLYPHS` in `js/ui/node-icons.js`) come from [n8n](https://github.com/n8n-io/n8n), modified, under the [Sustainable Use License](licenses/n8n.txt): free, non-commercial sharing only.
- 17 line icons come from [Lucide](licenses/lucide.txt) (ISC). One-colour app logos come from Simple Icons (CC0).
- App names and logos belong to their owners.

Not affiliated with n8n.
