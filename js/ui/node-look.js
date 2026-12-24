// What each node looks like on the n8n canvas: shape, icon, subtitle, connectors and badges.
import { shortType } from '../engine/graph.js';

export const BOX = 96;
const WIDE = 224;
const ROUND = 80;
const PILL = 240;
const PORT_GAP = 32;
const SLOT = { first: 40, gap: 48, last: 184 };

const LOGOS = {
  gmail: 'gmail', googleSheets: 'google-sheets', googleDrive: 'google-drive', googleDocs: 'google-docs',
  googleCalendar: 'google-calendar', slack: 'slack', twilio: 'twilio', hubspot: 'hubspot', airtable: 'airtable',
  clickUp: 'clickup', erpNext: 'erpnext', linkedIn: 'linkedin', mondayCom: 'monday', notion: 'notion',
  microsoftOutlook: 'outlook', postgres: 'postgres', quickbooks: 'quickbooks', shopify: 'shopify', stripe: 'stripe',
  supabase: 'supabase', telegram: 'telegram', whatsApp: 'whatsapp', wooCommerce: 'woocommerce', xero: 'xero',
  googleGemini: 'gemini', groq: 'groq', qdrant: 'qdrant', bambooHr: 'bamboohr.png',
};
const BUILT_IN = {
  if: 'if', switch: 'switch', filter: 'filter', merge: 'merge', aggregate: 'aggregate', splitOut: 'splitOut', set: 'set',
  code: 'code', function: 'code', functionItem: 'code', toolCode: 'code', html: 'html', crypto: 'crypto', jwt: 'crypto', wait: 'wait',
  noOp: 'noOp', splitInBatches: 'loop', webhook: 'webhook', respondToWebhook: 'webhook', httpRequest: 'http',
  toolHttpRequest: 'http', rssFeedRead: 'rss', extractFromFile: 'extract', schedule: 'schedule', cron: 'schedule',
  interval: 'schedule', error: 'error', manual: 'manual', chat: 'chat', form: 'form', outputParser: 'outputParser', textSplitter: 'textSplitter',
  agent: 'agent', agentTool: 'agent',
  chainLlm: 'chain', chainSummarization: 'chain', chainRetrievalQa: 'chain', textClassifier: 'classifier',
  informationExtractor: 'outputParser', sentimentAnalysis: 'classifier', openAi: 'openai', azureOpenAi: 'openai', anthropic: 'anthropic', pinecone: 'pinecone',
  documentDefaultDataLoader: 'document', memoryBufferWindow: 'memory', memoryManager: 'memory',
  sort: 'sort', limit: 'limit', summarize: 'summarize', removeDuplicates: 'removeDuplicates', dateTime: 'dateTime',
  executeWorkflow: 'subWorkflow', toolWorkflow: 'subWorkflow', stopAndError: 'stop', convertToFile: 'file',
  readWriteFile: 'file', spreadsheetFile: 'file', xml: 'html', emailSend: 'mail', emailReadImap: 'mail', dataTable: 'table',
  executeCommand: 'terminal', ssh: 'terminal', editImage: 'image', toolThink: 'brain', toolCalculator: 'calculator',
  compareDatasets: 'compare', renameKeys: 'rename', itemLists: 'splitOut',
};
const BRAND_NAMES = { twitter: 'x', facebookGraphApi: 'facebook', mongoDb: 'mongodb', mySql: 'mysql', kafka: 'apachekafka', sentryIo: 'sentry', payPal: 'paypal', mistralCloud: 'mistralai' };

// "gmailTrigger", "gmailTool", "lmChatOpenAi" and "embeddingsOpenAi" share their app's icon.
function iconOf(type) {
  if (/^outputParser/.test(type)) return 'outputParser';
  if (/^textSplitter/.test(type)) return 'textSplitter';
  const bare = type.replace(/(Trigger|Tool)$/, '').replace(/^(lmChat|lm|embeddings|vectorStore|memory(?!Buffer|Manager))/, '').replace(/Chat$/, (m) => (/^memory/.test(type) ? '' : m));
  const name = bare.charAt(0).toLowerCase() + bare.slice(1);
  return [type, name].find((n) => n in BUILT_IN || n in LOGOS) ?? name;
}
export function iconFor(node) {
  const key = iconOf(shortType(node));
  if (LOGOS[key]) return { logo: LOGOS[key].includes('.') ? LOGOS[key] : `${LOGOS[key]}.svg` };
  return { name: BUILT_IN[key] ?? BRAND_NAMES[key] ?? key.toLowerCase() };
}

// n8n leaves default choices out of the JSON, so the usual ones are filled in here.
const DEFAULT_ACTION = {
  gmail: ['send', 'message'], slack: ['post', 'message'], googleSheets: ['read', 'sheet'], googleDrive: ['upload', 'file'],
  googleDocs: ['create', 'document'], googleCalendar: ['create', 'event'], twilio: ['send', 'sms'],
  telegram: ['sendMessage', 'message'], notion: ['get', 'block'], airtable: ['get', 'record'], hubspot: ['upsert', 'contact'],
  microsoftOutlook: ['send', 'message'], whatsApp: ['send', 'message'],
};
const FILE_KINDS = { text: 'Text File', fromJson: 'JSON', binaryToPropery: 'File' };
const text = (v) => (typeof v === 'string' && !v.startsWith('=') ? v : '');
function subtitleOf(type, parameters) {
  if (type === 'httpRequest') return [text(parameters.method) || 'GET', String(parameters.url ?? '').replace(/^=/, '')].filter(Boolean).join(': ');
  if (type === 'set') return text(parameters.mode) || 'manual';
  if (type === 'merge') return text(parameters.mode) || 'append';
  if (type === 'switch') return `mode: ${parameters.mode === 'expression' ? 'Expression' : 'Rules'}`;
  if (type === 'extractFromFile') return `Extract From ${FILE_KINDS[parameters.operation] ?? String(parameters.operation ?? 'csv').toUpperCase()}`;
  if (/Trigger$/.test(type)) return '';
  const [action, thing] = DEFAULT_ACTION[type.replace(/Tool$/, '')] ?? [];
  const operation = text(parameters.operation) || action;
  const resource = text(parameters.resource) || thing;
  return operation ? [operation, resource].filter(Boolean).join(': ') : '';
}

const ruleNames = (list) => (Array.isArray(list) ? list.map((r, i) => text(r?.outputKey) || String(i)) : []);
function outputNames(node, type, used) {
  const p = node.parameters ?? {};
  let names = [''];
  if (type === 'if') names = ['true', 'false'];
  else if (type === 'splitInBatches') names = ['done', 'loop'];
  else if (type === 'switch') names = ruleNames(p.rules?.values ?? p.rules?.rules);
  else if (type === 'textClassifier') names = (p.categories?.categories ?? []).map((c) => text(c?.category));
  else if (type === 'webhook') names = [text(p.httpMethod) || 'GET'];
  else if (type === 'filter') names = ['Kept'];
  const shown = Array.from({ length: Math.max(1, names.length, used) }, (_, i) => names[i] ?? '');
  if (node.onError !== 'continueErrorOutput') return shown;
  const last = names.length < used ? used - 1 : names.length;
  return Array.from({ length: last + 1 }, (_, i) => (i === last ? 'Error' : shown[i] || 'Success'));
}

const HELPERS = {
  ai_languageModel: ['Model', 'Model'], ai_memory: ['Memory', 'Memory'], ai_tool: ['Tool', 'Tool'],
  ai_outputParser: ['Output Parser', 'Output Parser'], ai_embedding: ['Embedding', 'Embeddings'], ai_document: ['Document', 'Document'],
  ai_textSplitter: ['Text Splitter', 'Text Splitter'], ai_vectorStore: ['Vector Store', 'Vector Store'], ai_retriever: ['Retriever', 'Retriever'],
};
const OPTIONAL = ['ai_memory', 'ai_tool', 'ai_outputParser'];
const helperName = (kind, side) => HELPERS[kind]?.[side] ?? kind.replace(/^ai_/, '');
function helperSlots(type, kinds) {
  const wanted = type === 'agent' ? new Set(['ai_languageModel', 'ai_memory', 'ai_tool', ...kinds]) : new Set(kinds);
  const optional = OPTIONAL.filter((k) => wanted.has(k));
  const needed = [...wanted].filter((k) => !OPTIONAL.includes(k));
  const slot = (kind, x) => ({ kind, x, needed: needed.includes(kind), label: type === 'agent' && kind === 'ai_languageModel' ? 'Chat Model' : helperName(kind, 0) });
  return [
    ...needed.map((kind, i) => slot(kind, SLOT.first + SLOT.gap * i)),
    ...optional.map((kind, i) => slot(kind, SLOT.last - SLOT.gap * (optional.length - 1 - i))),
  ];
}

const spread = (names, height) => names.map((label, i) => ({ label, y: height / 2 + (i - (names.length - 1) / 2) * PORT_GAP }));
const badgesOf = (node) => [
  node.alwaysOutputData && 'data_usage', node.retryOnFail && 'repeat', /^continue/.test(node.onError ?? '') && 'arrow_forward',
].filter(Boolean);

export function lookOf(node, graph) {
  const type = shortType(node);
  const outgoing = graph.edges.filter((e) => e.from === node.name);
  const incoming = graph.edges.filter((e) => e.to === node.name);
  const count = (edges, key) => edges.filter((e) => e.kind === 'main').reduce((n, e) => Math.max(n, e[key] + 1), 0);
  const helperOut = outgoing.find((e) => e.kind !== 'main');
  const helpers = helperSlots(type, incoming.filter((e) => e.kind !== 'main').map((e) => e.kind));
  const trigger = graph.isTrigger(node);
  const common = { icon: iconFor(node), title: node.name, subtitle: subtitleOf(type, node.parameters ?? {}), badges: badgesOf(node), helpers, trigger };
  if (helperOut) {
    return { ...common, shape: 'round', width: helpers.length ? PILL : ROUND, height: ROUND, inside: helpers.length > 0, inputs: [], outputs: [], serves: helperName(helperOut.kind, 1) };
  }
  const inputs = trigger ? [] : Array.from({ length: Math.max(type === 'merge' ? 2 : 1, count(incoming, 'input')) }, (_, i, all = type === 'merge') => (all ? `Input ${i + 1}` : ''));
  const outputs = outputNames(node, type, count(outgoing, 'output'));
  const height = BOX + PORT_GAP * Math.max(0, Math.max(inputs.length, outputs.length) - 2);
  return { ...common, shape: 'box', width: helpers.length ? WIDE : BOX, height, inside: helpers.length > 0, inputs: spread(inputs, height), outputs: spread(outputs, height) };
}

const ODD_NAMES = { httpRequest: 'HTTP Request', openAi: 'OpenAI', mySql: 'MySQL', mongoDb: 'MongoDB', linkedIn: 'LinkedIn', hubspot: 'HubSpot', whatsApp: 'WhatsApp', clickUp: 'ClickUp', wooCommerce: 'WooCommerce', erpNext: 'ERPNext', rssFeedRead: 'RSS', quickbooks: 'QuickBooks', graphql: 'GraphQL', mondayCom: 'monday.com' };
/** A readable app name, such as “Google Sheets”. */
export function appName(node) {
  const bare = shortType(node).replace(/(Trigger|Tool)$/, '').replace(/^(lmChat|lm|embeddings|vectorStore|memory)(?=[A-Z])/, '');
  const key = bare.charAt(0).toLowerCase() + bare.slice(1);
  return ODD_NAMES[key] ?? (key.charAt(0).toUpperCase() + key.slice(1)).replace(/([a-z0-9])([A-Z])/g, '$1 $2');
}
