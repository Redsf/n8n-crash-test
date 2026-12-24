# Crash Test for n8n

**Try it: https://redsf.github.io/n8n-crash-test/**

![Crash Test for n8n](share.png)

Drop in an n8n workflow and find out what breaks it. 25 checks show what fails, where, and how to fix it.

- **8 disasters:** an expired login, an empty search, the same order twice, a broken AI answer, and more.
- **17 build checks:** links to renamed steps, keys in plain text, loops that never come back, webhooks that can't reply, and more.

It reads the workflow's settings and connections and works out what n8n would do. Nothing is run, and nothing leaves the browser. The checks take milliseconds; the page shows them one by one so you can follow along.

**What it can't see:** whether your logins work, what your code does, or what real data looks like.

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
| `test` | Engine tests |

## Credits

- 32 step icons come from [n8n](https://github.com/n8n-io/n8n), modified, under the [Sustainable Use License](licenses/n8n.txt): free, non-commercial sharing only.
- 17 line icons come from [Lucide](licenses/lucide.txt) (ISC). One-colour app logos come from Simple Icons (CC0).
- App names and logos belong to their owners.

Not affiliated with n8n.
