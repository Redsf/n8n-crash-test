---
name: n8n-crash-test
description: Crash test an n8n workflow and fix what breaks. Runs 25 offline checks for silent failures (expired logins, empty searches, duplicate events, broken AI answers, open webhooks, missing error alerts, dead links between steps), then repairs a copy and proves the repair. Use whenever someone shares n8n workflow JSON or a folder of workflows and asks to review, check, audit, debug, harden or fix it, asks if it is ready for production or safe to hand to a client, or says a workflow "shows success but did nothing". Also use after building or editing an n8n workflow, before calling it done.
---

# n8n crash test

An n8n run can show "Success" while nothing happened. This skill finds those places by reading the workflow file, then fixes them in a copy.

The script needs Node.js 21 or newer. It works offline and never changes the file it reads. Paths below start at this skill's folder.

## 1. Check

```bash
node scripts/crash.mjs check workflow.json
```

- **Pasted JSON:** save it to a file first, or pipe it in with `check -`.
- **A folder:** pass the folder to get every workflow, most urgent first. Then check the worst ones one at a time.
- **A live n8n:** if n8n tools are connected, get the workflow through them and save it to a file.
- **`--json`** gives the same result as data.

If the output says the error workflow is unknown, ask the person whether one is set. Steps copied from the n8n canvas leave that setting out, so "nobody is told" may be a false alarm. Run again with `--alarm` if they have one.

## 2. Report

Lead with the score and the problems marked FIX FIRST. For each one, name the step, say what the person would notice in real life, and give the fix. Group problems that share a fix. Point out where n8n would still show "Success", because nobody would find those by looking at the run list.

Judge each finding before repeating it. The script reads settings and connections, so it can miss a guard written in an unusual way. Look at the step itself, and if a finding doesn't hold, say so and say why.

Say once that this was a read of the file: nothing was run, and logins, live data and prompt quality were not tested.

## 3. Fix, when asked

Work on a copy. The original is the person's way back.

1. Start with the safe part:
   ```bash
   node scripts/crash.mjs retries workflow.json --out workflow-fixed.json
   ```
   It adds retries only to steps that read data, because repeating a read is harmless.
2. Make the other fixes by editing the copy. Read [references/fixes.md](references/fixes.md) first. It has the exact JSON for each problem code, and which fixes need the person to decide something.
3. Keep step names, ids, positions and unrelated settings as they are. Other steps refer to steps by name.

Some fixes can do harm, so think before each one:

- **Retries on steps that send, charge or create.** A retry repeats the whole step for every item, so one failure in a list of 50 emails can send the first ones again. Leave those steps without retries and mention it.
- **Values only the person knows,** such as an error workflow id, a channel or a credential. Use a clear placeholder like `REPLACE_WITH_ERROR_WORKFLOW_ID` and list each one. Inventing a value makes a workflow that looks finished and isn't.
- **Keys found in plain text.** Don't repeat the key in your answer. Say which step holds it and that it must be cancelled and replaced, since anyone with the file already has it.
- **Changes in behaviour,** such as dropping repeats or stopping on a blank field. Say what will now happen differently.

## 4. Prove it

```bash
node scripts/crash.mjs compare workflow.json workflow-fixed.json
```

Read all of it. "NEW problems" should be empty, apart from placeholders you added on purpose and "noRetry" on a new step that sends something. The steps and connections listed as changed must be the ones you meant to change. If anything else shows up, undo it.

Then tell the person the score before and after, what changed, what is left and why, and what they must fill in. Ask them to import the copy and test it with sample data before switching it on. Don't write to a live n8n unless they ask you to.

A better score is not the goal. Don't add a step just to satisfy a check if it does nothing useful.
