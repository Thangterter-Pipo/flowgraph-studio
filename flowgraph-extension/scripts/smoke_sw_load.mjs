/** Load the built service worker under a chrome mock to surface init throws. */
import { pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const swUrl = pathToFileURL(resolve(root, 'dist/background/service-worker.js')).href;

const listeners = new Map();
const chromeMock = {
  runtime: {
    id: 'doibgbebcgbecadimjcclbbhpaodijdp',
    onInstalled: { addListener(fn) { listeners.set('onInstalled', fn); } },
    onMessage: { addListener(fn) { listeners.set('onMessage', fn); } },
    onConnect: { addListener() {} },
    onStartup: { addListener() {} },
    getManifest: () => ({ version: '0.1.1' }),
    getURL: (p) => `chrome-extension://doibgbe/${p}`,
    sendMessage: async () => undefined,
    lastError: undefined,
  },
  storage: {
    local: {
      get: async () => ({}),
      set: async () => undefined,
      remove: async () => undefined,
    },
    onChanged: { addListener() {} },
  },
  tabs: {
    query: async () => [],
    get: async () => ({ id: 1, url: '' }),
    create: async () => ({ id: 1 }),
    update: async () => ({ id: 1 }),
    sendMessage: async () => undefined,
    onUpdated: { addListener() {} },
    onActivated: { addListener() {} },
    onRemoved: { addListener() {} },
  },
  scripting: {
    executeScript: async () => [{ result: null }],
  },
  debugger: {
    attach: async () => undefined,
    detach: async () => undefined,
    sendCommand: async () => ({}),
    getTargets: async () => [],
    onEvent: { addListener() {}, removeListener() {} },
    onDetach: { addListener() {} },
  },
  downloads: {
    search: async () => [],
    download: async () => 1,
    onChanged: { addListener() {} },
  },
  sidePanel: {
    setPanelBehavior: async () => undefined,
  },
  windows: {
    getCurrent: async () => ({ id: 1 }),
    onFocusChanged: { addListener() {} },
  },
  identity: {
    getProfileUserInfo: async () => ({ email: '', id: '' }),
  },
};

globalThis.chrome = chromeMock;
globalThis.self = globalThis;
globalThis.importScripts = () => {
  throw new Error('importScripts not available in module SW');
};

try {
  await import(swUrl + '?t=' + Date.now());
  console.log('LOAD_OK listeners=', [...listeners.keys()]);
} catch (error) {
  console.error('LOAD_FAIL', error);
  console.error(error?.stack);
  process.exitCode = 1;
}
