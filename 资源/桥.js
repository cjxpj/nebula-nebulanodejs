'use strict';

const readline = require('node:readline');
const path = require('node:path');
const fs = require('node:fs');
const util = require('node:util');
const Module = require('node:module');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');

const rawWrite = process.stdout.write.bind(process.stdout);
const SKIP = Symbol('skip');

const refs = new Map();
const refIds = new WeakMap();
let refSeq = 0;

const pendingCallbacks = new Map();
let callbackSeq = 0;

let searchPaths = [];

function sendLine(frame) {
  let line;
  try {
    line = JSON.stringify(frame, (_key, value) => (typeof value === 'bigint' ? value.toString() : value));
  } catch (e) {
    if (frame && frame.id !== undefined) {
      const message = e && e.message ? e.message : String(e);
      line = JSON.stringify({ id: frame.id, ok: false, error: '结果无法序列化为 JSON：' + message });
    } else {
      return;
    }
  }
  rawWrite(line + '\n');
}

function rawSend(frame) {
  sendLine(frame);
}

function sendLog(text) {
  rawSend({ type: 'log', text: String(text) });
}

for (const name of ['log', 'info', 'debug', 'warn', 'error']) {
  console[name] = (...args) => sendLog(util.format(...args));
}

process.stdout.write = (chunk, encoding, cb) => {
  let text = chunk;
  if (typeof text !== 'string') {
    const enc = typeof encoding === 'string' ? encoding : 'utf8';
    text = Buffer.isBuffer(text) ? text.toString(enc) : String(text);
  }
  sendLog(String(text).replace(/\n$/, ''));
  if (typeof encoding === 'function') encoding();
  else if (typeof cb === 'function') cb();
  return true;
};

function formatError(e) {
  if (e && e.stack) return e.stack;
  return String(e);
}

function refKind(value) {
  if (typeof value === 'function') return 'function';
  return 'object';
}

function registerRef(value, receiver, kind) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return null;
  let id = refIds.get(value);
  if (!id) {
    id = 'r' + ++refSeq;
    refIds.set(value, id);
    refs.set(id, { value, receiver, kind: kind || refKind(value) });
  } else if (receiver !== undefined) {
    const entry = refs.get(id);
    if (entry && entry.receiver === undefined) entry.receiver = receiver;
  }
  const entry = refs.get(id);
  return { $nebula_ref: id, $nebula_type: (entry && entry.kind) || (kind || refKind(value)) };
}

function encodeValue(value, seen, depth, receiver) {
  if (value === undefined) return SKIP;
  if (value === null) return null;
  const t = typeof value;
  if (t === 'boolean' || t === 'string') return value;
  if (t === 'number') return Number.isFinite(value) ? value : null;
  if (t === 'bigint') return value.toString();
  if (t === 'symbol') return value.toString();
  if (t === 'function') return registerRef(value, receiver, 'function');
  if (t !== 'object') return String(value);

  if (seen.has(value)) return registerRef(value, undefined, refKind(value));
  if (depth > 100) throw new Error('结果嵌套过深，无法序列化');

  if (value instanceof Date) {
    try {
      return value.toISOString();
    } catch {
      return String(value);
    }
  }
  if (value instanceof RegExp) return String(value);
  if (value instanceof Error) {
    return { name: value.name, message: value.message };
  }
  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value) || value instanceof ArrayBuffer ||
      value instanceof Promise || value instanceof WeakMap || value instanceof WeakSet) {
    return registerRef(value, undefined, 'object');
  }

  if (value instanceof Map) {
    seen.add(value);
    const out = Object.create(null);
    for (const [k, v] of value.entries()) {
      const key = typeof k === 'string' ? k : String(k);
      const ev = encodeValue(v, seen, depth + 1, undefined);
      if (ev !== SKIP) out[key] = ev;
    }
    seen.delete(value);
    return out;
  }
  if (value instanceof Set) {
    seen.add(value);
    const arr = [];
    for (const item of value) {
      const ev = encodeValue(item, seen, depth + 1, undefined);
      arr.push(ev === SKIP ? null : ev);
    }
    seen.delete(value);
    return arr;
  }

  if (Array.isArray(value)) {
    seen.add(value);
    const arr = [];
    for (let i = 0; i < value.length; i++) {
      const ev = encodeValue(value[i], seen, depth + 1, undefined);
      arr.push(ev === SKIP ? null : ev);
    }
    seen.delete(value);
    return arr;
  }

  seen.add(value);
  const out = Object.create(null);
  let keys = [];
  try {
    keys = Object.keys(value);
  } catch {
    keys = [];
  }
  for (const key of keys) {
    let prop;
    try {
      prop = value[key];
    } catch {
      continue;
    }
    const ev = encodeValue(prop, seen, depth + 1, value);
    if (ev !== SKIP) out[key] = ev;
  }
  seen.delete(value);
  return out;
}

function encodeData(value) {
  if (value === undefined) return { skip: true };
  const encoded = encodeValue(value, new Set(), 0, undefined);
  if (encoded === SKIP || encoded === undefined) return { skip: true };
  return { skip: false, data: encoded };
}

function decodeValue(value) {
  if (Array.isArray(value)) return value.map(decodeValue);
  if (value !== null && typeof value === 'object') {
    if (Object.prototype.hasOwnProperty.call(value, '$nebula_ref')) {
      const id = String(value.$nebula_ref);
      const entry = refs.get(id);
      if (!entry) throw new Error('引用不存在或已失效：' + id);
      return entry.value;
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = decodeValue(v);
    return out;
  }
  return value;
}

function resolvePath(pathText) {
  if (typeof pathText !== 'string' || pathText === '') throw new Error('名称不能为空');
  const segs = pathText.split('.');
  let cur = globalThis;
  let receiver;
  for (const seg of segs) {
    if (!seg) throw new Error('名称不合法：' + pathText);
    if (cur === null || cur === undefined) return { found: false };
    let next;
    try {
      next = cur[seg];
    } catch {
      return { found: false };
    }
    if (next === undefined) return { found: false };
    receiver = cur;
    cur = next;
  }
  return { found: true, value: cur, receiver };
}

function resolveTarget(target) {
  if (typeof target === 'string') {
    const trimmed = target.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && Object.prototype.hasOwnProperty.call(parsed, '$nebula_ref')) {
          return resolveTarget(parsed);
        }
      } catch {
        // 不是引用对象文本，按全局路径处理
      }
    }
    const info = resolvePath(trimmed);
    if (!info.found) throw new Error('函数不存在：' + target);
    return { value: info.value, receiver: info.receiver };
  }
  if (target && typeof target === 'object' && Object.prototype.hasOwnProperty.call(target, '$nebula_ref')) {
    const id = String(target.$nebula_ref);
    const entry = refs.get(id);
    if (!entry) throw new Error('引用不存在或已失效：' + id);
    return { value: entry.value, receiver: entry.receiver };
  }
  return { value: decodeValue(target), receiver: undefined };
}

function getSearchPaths() {
  return searchPaths.length ? searchPaths : [process.cwd()];
}

function setSearchPath(raw) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) {
    searchPaths = [];
    return process.cwd();
  }
  const delim = path.delimiter;
  searchPaths = text
    .split(delim)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => path.resolve(s));
  if (!searchPaths.length) searchPaths = [process.cwd()];
  return searchPaths.join(delim);
}

function makeRequireFrom(dir) {
  return createRequire(path.join(dir, '__nebula_require__.js'));
}

function isBuiltin(spec) {
  if (typeof Module.isBuiltin === 'function') return Module.isBuiltin(spec);
  return spec.startsWith('node:') || Module.builtinModules.includes(spec);
}

function resolveLoad(rawName) {
  const spec = String(rawName == null ? '' : rawName).trim();
  if (!spec) throw new Error('模块名不能为空');
  const paths = getSearchPaths();

  if (isBuiltin(spec)) {
    const dir = paths[0] || process.cwd();
    return { req: makeRequireFrom(dir), target: spec, kind: 'builtin' };
  }

  const pathLike = spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('\\') ||
    path.isAbsolute(spec) || /^[A-Za-z]:[\\/]/.test(spec);
  if (pathLike) {
    const dir = paths[0] || process.cwd();
    const target = path.resolve(dir, spec);
    return { req: makeRequireFrom(dir), target, kind: 'path', baseDir: dir };
  }

  for (const dir of paths) {
    const base = path.resolve(dir, spec);
    if (fs.existsSync(base)) {
      return { req: makeRequireFrom(dir), target: base, kind: 'path', baseDir: dir };
    }
    for (const ext of ['.js', '.cjs', '.mjs', '.json']) {
      if (fs.existsSync(base + ext)) {
        return { req: makeRequireFrom(dir), target: base + ext, kind: 'path', baseDir: dir };
      }
    }
  }

  const errors = [];
  for (const dir of paths) {
    try {
      const req = makeRequireFrom(dir);
      const resolved = req.resolve(spec);
      return { req, target: resolved, kind: 'package', baseDir: dir, resolved };
    } catch (e) {
      errors.push(e);
    }
  }
  try {
    const req = makeRequireFrom(process.cwd());
    const resolved = req.resolve(spec);
    return { req, target: resolved, kind: 'package', baseDir: process.cwd(), resolved };
  } catch (e) {
    errors.push(e);
  }
  throw errors[0] || new Error('找不到模块：' + spec);
}

function loadModuleSync(name) {
  const info = resolveLoad(name);
  return info.req(info.target);
}

async function loadModuleAny(name) {
  const info = resolveLoad(name);
  if (info.kind === 'path' && /\.mjs$/i.test(info.target)) {
    return await import(pathToFileURL(info.target).href);
  }
  try {
    return info.req(info.target);
  } catch (e) {
    const message = String(e && e.message ? e.message : e);
    const code = e && e.code;
    const esm = code === 'ERR_REQUIRE_ESM' || code === 'ERR_REQUIRE_ASYNC_MODULE' ||
      /ES Module|import\(\)|Cannot use import statement/i.test(message);
    if (!esm) throw e;
    if (path.isAbsolute(info.target)) {
      return await import(pathToFileURL(info.target).href);
    }
    if (info.resolved) {
      return await import(pathToFileURL(info.resolved).href);
    }
    return await import(info.target);
  }
}

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function rpcCallback(name, args) {
  return new Promise((resolve, reject) => {
    const id = ++callbackSeq;
    pendingCallbacks.set(id, { resolve, reject });
    const list = Array.isArray(args) ? args : [args];
    const encoded = encodeValue(list, new Set(), 0, undefined);
    rawSend({ type: 'callback', id, cb: String(name), args: encoded === SKIP ? [] : encoded });
  });
}

function makeCallback(name) {
  return (...args) => rpcCallback(name, args);
}

function makeNebula() {
  return {
    call(name, ...args) {
      return rpcCallback(String(name), args);
    },
    log(...args) {
      sendLog(util.format(...args));
    },
    require(spec) {
      return loadModuleSync(spec);
    },
  };
}

function makeRequireFn() {
  return (spec) => loadModuleSync(spec);
}

async function runExec(code, args, callbackName) {
  const body = String(code == null ? '' : code);
  const fn = new AsyncFunction('nebula', 'args', 'callback', 'require', body);
  const callback = callbackName ? makeCallback(String(callbackName)) : undefined;
  const decodedArgs = Array.isArray(args) ? args.map(decodeValue) : [];
  return await fn.call(globalThis, makeNebula(), decodedArgs, callback, makeRequireFn());
}

async function runEval(expr) {
  const source = String(expr == null ? '' : expr);
  const fn = new AsyncFunction('nebula', 'args', 'callback', 'require', 'return (' + source + '\n);');
  return await fn.call(globalThis, makeNebula(), [], undefined, makeRequireFn());
}

async function dispatch(msg) {
  const t = msg.type;
  if (t === 'info') {
    return {
      version: process.version,
      pid: process.pid,
      cwd: process.cwd(),
      execPath: process.execPath,
      platform: process.platform,
      arch: process.arch,
    };
  }
  if (t === 'exec') {
    return await runExec(msg.code, msg.args, msg.callback);
  }
  if (t === 'eval') {
    return await runEval(msg.expr);
  }
  if (t === 'get') {
    const info = resolvePath(msg.name);
    return info.found ? info.value : undefined;
  }
  if (t === 'set') {
    const name = msg.name;
    if (typeof name !== 'string' || name === '') throw new Error('名称不能为空');
    if (msg.value === null) {
      delete globalThis[name];
      return undefined;
    }
    globalThis[name] = decodeValue(msg.value);
    return undefined;
  }
  if (t === 'globals') {
    return globalThis;
  }
  if (t === 'call') {
    const targetInfo = resolveTarget(msg.target);
    const fn = targetInfo.value;
    if (typeof fn !== 'function') throw new Error('目标不是函数');
    const args = Array.isArray(msg.args) ? msg.args.map(decodeValue) : [];
    if (typeof msg.callback === 'string' && msg.callback !== '') {
      const cb = makeCallback(msg.callback);
      let replaced = false;
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '@回调' || args[i] === '$回调') {
          args[i] = cb;
          replaced = true;
        }
      }
      if (!replaced) args.push(cb);
    }
    return await fn.apply(targetInfo.receiver, args);
  }
  if (t === 'require') {
    const name = msg.name;
    if (typeof name !== 'string' || name.trim() === '') throw new Error('模块名不能为空');
    return await loadModuleAny(name);
  }
  if (t === 'setpath') {
    return setSearchPath(msg.path);
  }
  throw new Error('未知请求类型：' + String(t));
}

async function handleRequest(msg) {
  try {
    const result = await dispatch(msg);
    const encoded = encodeData(result);
    if (encoded.skip) {
      rawSend({ id: msg.id, ok: true });
    } else {
      rawSend({ id: msg.id, ok: true, data: encoded.data });
    }
  } catch (e) {
    rawSend({ id: msg.id, ok: false, error: formatError(e) });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const text = line.trim();
  if (!text) return;
  let msg;
  try {
    msg = JSON.parse(text);
  } catch (e) {
    sendLog('无法解析请求：' + (e && e.message ? e.message : e));
    return;
  }
  if (msg && msg.type === 'callback_result') {
    const pending = pendingCallbacks.get(msg.id);
    if (!pending) return;
    pendingCallbacks.delete(msg.id);
    if (msg.ok) {
      try {
        pending.resolve(decodeValue(msg.data));
      } catch (e) {
        pending.reject(e);
      }
    } else {
      pending.reject(new Error(msg.error || '回调执行失败'));
    }
    return;
  }
  if (msg && msg.id !== undefined) handleRequest(msg);
});
rl.on('close', () => process.exit(0));

process.on('uncaughtException', (e) => sendLog('未捕获异常：' + formatError(e)));
process.on('unhandledRejection', (e) => sendLog('未处理拒绝：' + formatError(e)));

rawSend({
  type: 'ready',
  version: process.version,
  pid: process.pid,
  cwd: process.cwd(),
});
