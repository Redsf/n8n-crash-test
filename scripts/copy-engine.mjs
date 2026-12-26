// The skill carries its own copy of the checks, so its folder works wherever it is installed.
// Run `npm run copy-engine` after changing js/engine. A test fails when the copies differ.
import { cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
cpSync(at('../js/engine'), at('../skills/n8n-crash-test/scripts/engine'), { recursive: true });
