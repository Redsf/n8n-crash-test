// Turns pasted n8n JSON into a small graph the disasters can ask questions about.

const MAX_CHARS = 5_000_000;
const MAX_NODES = 600;

export class WorkflowError extends Error {}

const EVERYDAY_NODES = new Set([
  'set', 'code', 'function', 'functionItem', 'if', 'switch', 'filter', 'merge', 'noOp', 'wait', 'splitInBatches',
  'splitOut', 'aggregate', 'limit', 'sort', 'summarize', 'removeDuplicates', 'markdown', 'html', 'crypto', 'dateTime',
  'extractFromFile', 'convertToFile', 'respondToWebhook', 'stickyNote', 'executeWorkflow', 'stopAndError',
  'itemLists', 'compareDatasets', 'renameKeys', 'xml', 'moveBinaryData', 'spreadsheetFile', 'executionData',
  'form', 'debugHelper', 'readWriteFile', 'editImage', 'compression', 'dataTable', 'outputParserStructured',
  'outputParserAutofixing', 'outputParserItemList', 'memoryBufferWindow', 'textSplitterRecursiveCharacterTextSplitter',
  'textSplitterCharacterTextSplitter', 'textSplitterTokenSplitter', 'documentDefaultDataLoader', 'agentTool',
  'agent', 'chainLlm', 'textClassifier', 'informationExtractor', 'sentimentAnalysis', 'chainSummarization',
  'chainRetrievalQa', 'toolWorkflow', 'toolCode', 'toolCalculator', 'toolThink', 'toolVectorStore',
  'vectorStoreInMemory', 'retrieverVectorStore',
]);

// These hold a secret but never call another app.
const LOCAL_NODES = new Set(['crypto', 'jwt']);

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const shortType = (node) => String(node.type ?? '').split('.').pop();

export function readWorkflow(text) {
  if (!text?.trim()) throw new WorkflowError('Paste a workflow first.');
  if (text.length > MAX_CHARS) throw new WorkflowError('That file is too big. The limit is 5 MB.');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new WorkflowError('That is not complete workflow JSON. In n8n, select everything on the canvas, copy it, and paste here.');
  }
  if (Array.isArray(data)) data = data[0];
  if (isObject(data?.workflow)) data = data.workflow;
  if (!Array.isArray(data?.nodes)) throw new WorkflowError('No n8n nodes found in that JSON.');
  const nodes = data.nodes.filter((n) => isObject(n) && typeof n.name === 'string' && typeof n.type === 'string');
  if (nodes.length > MAX_NODES) throw new WorkflowError(`That workflow has more than ${MAX_NODES} nodes.`);
  if (!nodes.some((n) => shortType(n) !== 'stickyNote')) throw new WorkflowError('That workflow has no nodes to test.');
  return { ...data, nodes, connections: isObject(data.connections) ? data.connections : {} };
}

function readEdges(workflow, names) {
  return Object.entries(workflow.connections).flatMap(([from, kinds]) =>
    names.has(from) && isObject(kinds)
      ? Object.entries(kinds).flatMap(([kind, outputs]) =>
          (Array.isArray(outputs) ? outputs : []).flatMap((targets, output) =>
            (Array.isArray(targets) ? targets : [])
              .filter((t) => names.has(t?.node))
              .map((t) => ({ from, to: t.node, kind, output, input: Number.isInteger(t.index) ? t.index : 0 }))))
      : []);
}

export function buildGraph(workflow) {
  const nodes = workflow.nodes.filter((n) => shortType(n) !== 'stickyNote');
  const byName = new Map(nodes.map((n) => [n.name, n]));
  const edges = readEdges(workflow, byName);
  const main = edges.filter((e) => e.kind === 'main');
  const helper = edges.filter((e) => e.kind !== 'main');
  const isOn = (n) => n.disabled !== true;
  const isErrorTrigger = (n) => shortType(n) === 'errorTrigger';
  const next = (name) => main.filter((e) => e.from === name);

  // Breadth-first walk. Returns names in order of distance.
  const walk = (starts, depth = Infinity) => {
    const seen = new Map(starts.map((s) => [s, null]));
    let ring = [...starts];
    for (let d = 0; d < depth && ring.length; d += 1) {
      const found = [];
      for (const name of ring) {
        for (const { to } of next(name)) {
          if (!seen.has(to)) { seen.set(to, name); found.push(to); }
        }
      }
      ring = found;
    }
    return seen;
  };

  const isTrigger = (n) => /trigger$/i.test(shortType(n)) || shortType(n) === 'webhook';
  const triggers = nodes.filter((n) => isOn(n) && isTrigger(n) && !isErrorTrigger(n));
  const roots = triggers.length
    ? triggers
    : nodes.filter((n) => isOn(n) && !isErrorTrigger(n) && !edges.some((e) => e.to === n.name || (e.from === n.name && e.kind !== 'main')));
  const reach = walk(roots.map((n) => n.name));

  // A model or tool hangs off an agent: the agent decides what happens when it fails.
  const hostOf = (node) => {
    let current = node;
    const seen = new Set();
    while (!seen.has(current.name)) {
      seen.add(current.name);
      const up = helper.find((e) => e.from === current.name);
      if (!up) return current;
      current = byName.get(up.to);
    }
    return current;
  };

  const live = nodes.filter((n) => isOn(n) && reach.has(hostOf(n).name));
  const after = (node, depth) => [...walk([node.name], depth).keys()].slice(1).map((n) => byName.get(n)).filter(isOn);
  const pathTo = (node) => {
    const path = [];
    for (let name = hostOf(node).name; name; name = reach.get(name)) path.unshift(name);
    return path;
  };

  const alertsItself = nodes.some((n) => isErrorTrigger(n) && isOn(n) && after(n).length > 0);
  return {
    nodes, byName, edges, main, helper, triggers, live, next, after, hostOf, pathTo, isTrigger,
    settingsKnown: isObject(workflow.settings),
    hasAlarm: Boolean(workflow.settings?.errorWorkflow) || alertsItself,
    isService: (n) => !isTrigger(n) && !LOCAL_NODES.has(shortType(n)) && (isObject(n.credentials) || !EVERYDAY_NODES.has(shortType(n))),
  };
}
