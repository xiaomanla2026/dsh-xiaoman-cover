import {
  svcJson
} from "./chunks/chunk-SHKU2X27.js";

// src/agent.ts
import { randomUUID as randomUUID2 } from "node:crypto";

// node_modules/@deepseek-ai/cosmokit/lib/index.js
function isNullable(value) {
  return value === null || value === void 0;
}
function isPlainObject(data) {
  return data && typeof data === "object" && !Array.isArray(data);
}
function filterKeys(object, filter) {
  return Object.fromEntries(Object.entries(object).filter(([key, value]) => filter(key, value)));
}
function mapValues(object, transform) {
  return Object.fromEntries(Object.entries(object).map(([key, value]) => [key, transform(value, key)]));
}
function pick(source, keys, forced) {
  if (!keys) return { ...source };
  const result = {};
  for (const key of keys) if (forced || source[key] !== void 0) result[key] = source[key];
  return result;
}
function defineProperty(object, key, value) {
  return Object.defineProperty(object, key, {
    writable: true,
    value,
    enumerable: false
  });
}
var write = /* @__PURE__ */ Symbol.for("cosmokit.volatile.write");
function snapshot(value, ancestors = /* @__PURE__ */ new Set()) {
  if (typeof value === "function") throw new TypeError("volatile config cannot contain functions");
  if (value === null || typeof value !== "object") return value;
  if (ancestors.has(value)) throw new TypeError("volatile config cannot contain cycles");
  ancestors.add(value);
  try {
    if (Array.isArray(value)) return Object.freeze(value.map((item) => snapshot(item, ancestors)));
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) throw new TypeError("volatile config objects must be plain objects or arrays");
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, snapshot(item, ancestors)])));
  } finally {
    ancestors.delete(value);
  }
}
function createVolatile(value) {
  let current = snapshot(value);
  return Object.freeze({
    get: () => current,
    [write]: (value2) => {
      current = value2;
    }
  });
}
function isVolatile(value) {
  return typeof value === "object" && value !== null && write in value;
}
function is(type, value) {
  if (arguments.length === 1) return (value2) => is(type, value2);
  return type in globalThis && value instanceof globalThis[type] || Object.prototype.toString.call(value).slice(8, -1) === type;
}
function isArrayBufferLike(value) {
  return is("ArrayBuffer", value) || is("SharedArrayBuffer", value);
}
function isArrayBufferSource(value) {
  return isArrayBufferLike(value) || ArrayBuffer.isView(value);
}
var Binary;
(function(Binary2) {
  Binary2.is = isArrayBufferLike;
  Binary2.isSource = isArrayBufferSource;
  function fromSource(source) {
    if (ArrayBuffer.isView(source)) return source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength);
    else return source;
  }
  Binary2.fromSource = fromSource;
  function toBase64(source) {
    source = fromSource(source);
    if (typeof Buffer !== "undefined") return Buffer.from(source).toString("base64");
    let binary = "";
    const bytes = new Uint8Array(source);
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }
  Binary2.toBase64 = toBase64;
  function fromBase64(source) {
    if (typeof Buffer !== "undefined") return fromSource(Buffer.from(source, "base64"));
    return Uint8Array.from(atob(source), (c) => c.charCodeAt(0));
  }
  Binary2.fromBase64 = fromBase64;
  function toHex(source) {
    source = fromSource(source);
    if (typeof Buffer !== "undefined") return Buffer.from(source).toString("hex");
    return Array.from(new Uint8Array(source), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  Binary2.toHex = toHex;
  function fromHex(source) {
    if (typeof Buffer !== "undefined") return fromSource(Buffer.from(source, "hex"));
    const hex = source.length % 2 === 0 ? source : source.slice(0, source.length - 1);
    const buffer = [];
    for (let i = 0; i < hex.length; i += 2) buffer.push(parseInt(`${hex[i]}${hex[i + 1]}`, 16));
    return Uint8Array.from(buffer).buffer;
  }
  Binary2.fromHex = fromHex;
})(Binary || (Binary = {}));
var base64ToArrayBuffer = Binary.fromBase64;
var arrayBufferToBase64 = Binary.toBase64;
var hexToArrayBuffer = Binary.fromHex;
var arrayBufferToHex = Binary.toHex;
function clone(source, refs = /* @__PURE__ */ new Map()) {
  if (!source || typeof source !== "object") return source;
  if (is("Date", source)) return new Date(source.valueOf());
  if (is("RegExp", source)) return new RegExp(source.source, source.flags);
  if (isArrayBufferLike(source)) return source.slice(0);
  if (ArrayBuffer.isView(source)) return source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength);
  const cached = refs.get(source);
  if (cached) return cached;
  if (Array.isArray(source)) {
    const result2 = [];
    refs.set(source, result2);
    source.forEach((value, index) => {
      result2[index] = Reflect.apply(clone, null, [value, refs]);
    });
    return result2;
  }
  const result = Object.create(Object.getPrototypeOf(source));
  refs.set(source, result);
  for (const key of Reflect.ownKeys(source)) {
    const descriptor = { ...Reflect.getOwnPropertyDescriptor(source, key) };
    if ("value" in descriptor) descriptor.value = Reflect.apply(clone, null, [descriptor.value, refs]);
    Reflect.defineProperty(result, key, descriptor);
  }
  return result;
}
function deepEqual(a, b, strict) {
  const ancestors = /* @__PURE__ */ new Set();
  function compare(a2, b2) {
    if (a2 === b2) return true;
    if (isVolatile(a2) || isVolatile(b2)) return isVolatile(a2) && isVolatile(b2);
    if (!strict && isNullable(a2) && isNullable(b2)) return true;
    if (typeof a2 !== typeof b2 || typeof a2 !== "object" || !a2 || !b2) return false;
    if (ancestors.has(a2)) return false;
    function check(test, then) {
      return test(a2) ? test(b2) ? then(a2, b2) : false : test(b2) ? false : void 0;
    }
    ancestors.add(a2);
    try {
      return check(Array.isArray, (a3, b3) => {
        if (a3.length !== b3.length) return false;
        for (let index = 0; index < a3.length; index++) if (!compare(a3[index], b3[index])) return false;
        return true;
      }) ?? check(is("Date"), (a3, b3) => a3.valueOf() === b3.valueOf()) ?? check(is("URL"), (a3, b3) => a3.href === b3.href) ?? check(is("RegExp"), (a3, b3) => a3.source === b3.source && a3.flags === b3.flags) ?? check(isArrayBufferLike, (a3, b3) => {
        if (a3.byteLength !== b3.byteLength) return false;
        const viewA = new Uint8Array(a3);
        const viewB = new Uint8Array(b3);
        for (let i = 0; i < viewA.length; i++) if (viewA[i] !== viewB[i]) return false;
        return true;
      }) ?? ((!strict || [a2, b2].every((value) => Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) && Object.keys({
        ...a2,
        ...b2
      }).every((key) => compare(a2[key], b2[key])));
    } finally {
      ancestors.delete(a2);
    }
  }
  return compare(a, b);
}
function tokenize(source, delimiters, delimiter) {
  const output = [];
  let state = 0;
  for (let i = 0; i < source.length; i++) {
    const code = source.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      if (state === 1) {
        const next = source.charCodeAt(i + 1);
        if (next >= 97 && next <= 122) output.push(delimiter);
        output.push(code + 32);
      } else {
        if (state !== 0) output.push(delimiter);
        output.push(code + 32);
      }
      state = 1;
    } else if (code >= 97 && code <= 122) {
      output.push(code);
      state = 2;
    } else if (delimiters.includes(code)) {
      if (state !== 0) output.push(delimiter);
      state = 0;
    } else output.push(code);
  }
  return String.fromCharCode(...output);
}
function paramCase(source) {
  return tokenize(source, [45, 95], 45);
}
var hyphenate = paramCase;
var Time;
(function(Time2) {
  Time2.millisecond = 1;
  Time2.second = 1e3;
  Time2.minute = Time2.second * 60;
  Time2.hour = Time2.minute * 60;
  Time2.day = Time2.hour * 24;
  Time2.week = Time2.day * 7;
  let timezoneOffset = (/* @__PURE__ */ new Date()).getTimezoneOffset();
  function setTimezoneOffset(offset) {
    timezoneOffset = offset;
  }
  Time2.setTimezoneOffset = setTimezoneOffset;
  function getTimezoneOffset() {
    return timezoneOffset;
  }
  Time2.getTimezoneOffset = getTimezoneOffset;
  function getDateNumber(date2 = /* @__PURE__ */ new Date(), offset) {
    if (typeof date2 === "number") date2 = new Date(date2);
    if (offset === void 0) offset = timezoneOffset;
    return Math.floor((date2.valueOf() / Time2.minute - offset) / 1440);
  }
  Time2.getDateNumber = getDateNumber;
  function fromDateNumber(value, offset) {
    const date2 = new Date(value * Time2.day);
    if (offset === void 0) offset = timezoneOffset;
    return new Date(+date2 + offset * Time2.minute);
  }
  Time2.fromDateNumber = fromDateNumber;
  const numeric = /\d+(?:\.\d+)?/.source;
  const timeRegExp = new RegExp(`^${[
    "w(?:eek(?:s)?)?",
    "d(?:ay(?:s)?)?",
    "h(?:our(?:s)?)?",
    "m(?:in(?:ute)?(?:s)?)?",
    "s(?:ec(?:ond)?(?:s)?)?"
  ].map((unit) => `(${numeric}${unit})?`).join("")}$`);
  function parseTime(source) {
    const capture = timeRegExp.exec(source);
    if (!capture) return 0;
    return (parseFloat(capture[1]) * Time2.week || 0) + (parseFloat(capture[2]) * Time2.day || 0) + (parseFloat(capture[3]) * Time2.hour || 0) + (parseFloat(capture[4]) * Time2.minute || 0) + (parseFloat(capture[5]) * Time2.second || 0);
  }
  Time2.parseTime = parseTime;
  function parseDate(date2) {
    const parsed = parseTime(date2);
    if (parsed) date2 = Date.now() + parsed;
    else if (/^\d{1,2}(:\d{1,2}){1,2}$/.test(date2)) date2 = `${(/* @__PURE__ */ new Date()).toLocaleDateString()}-${date2}`;
    else if (/^\d{1,2}-\d{1,2}-\d{1,2}(:\d{1,2}){1,2}$/.test(date2)) date2 = `${(/* @__PURE__ */ new Date()).getFullYear()}-${date2}`;
    return date2 ? new Date(date2) : /* @__PURE__ */ new Date();
  }
  Time2.parseDate = parseDate;
  function format(ms) {
    const abs = Math.abs(ms);
    if (abs >= Time2.day - Time2.hour / 2) return Math.round(ms / Time2.day) + "d";
    else if (abs >= Time2.hour - Time2.minute / 2) return Math.round(ms / Time2.hour) + "h";
    else if (abs >= Time2.minute - Time2.second / 2) return Math.round(ms / Time2.minute) + "m";
    else if (abs >= Time2.second) return Math.round(ms / Time2.second) + "s";
    return ms + "ms";
  }
  Time2.format = format;
  function toDigits(source, length = 2) {
    return source.toString().padStart(length, "0");
  }
  Time2.toDigits = toDigits;
  function template(template2, time = /* @__PURE__ */ new Date()) {
    return template2.replace("yyyy", time.getFullYear().toString()).replace("yy", time.getFullYear().toString().slice(2)).replace("MM", toDigits(time.getMonth() + 1)).replace("dd", toDigits(time.getDate())).replace("hh", toDigits(time.getHours())).replace("mm", toDigits(time.getMinutes())).replace("ss", toDigits(time.getSeconds())).replace("SSS", toDigits(time.getMilliseconds(), 3));
  }
  Time2.template = template;
})(Time || (Time = {}));

// node_modules/@deepseek-ai/cordis/lib/index.js
var DisposableList = class {
  sn = 0;
  map = /* @__PURE__ */ new Map();
  weak = /* @__PURE__ */ new WeakMap();
  get length() {
    return this.map.size;
  }
  push(value) {
    const sn = ++this.sn;
    this.map.set(sn, value);
    this.weak.set(value, sn);
    return () => this.map.delete(sn);
  }
  delete(value) {
    const sn = this.weak.get(value);
    if (!sn) return false;
    return this.map.delete(sn);
  }
  clear() {
    const values = [...this.map.values()];
    this.map.clear();
    return values.reverse();
  }
  [Symbol.iterator]() {
    return this.map.values();
  }
  [/* @__PURE__ */ Symbol.for("nodejs.util.inspect.custom")]() {
    return [...this];
  }
};
var symbols = {
  shadow: /* @__PURE__ */ Symbol.for("cordis.shadow"),
  caller: /* @__PURE__ */ Symbol.for("cordis.caller"),
  receiver: /* @__PURE__ */ Symbol.for("cordis.receiver"),
  original: /* @__PURE__ */ Symbol.for("cordis.original"),
  decorator: /* @__PURE__ */ Symbol.for("cordis.decorator"),
  initHooks: /* @__PURE__ */ Symbol.for("cordis.initHooks"),
  checkProto: /* @__PURE__ */ Symbol.for("cordis.checkProto"),
  root: /* @__PURE__ */ Symbol.for("cordis.root"),
  effect: /* @__PURE__ */ Symbol.for("cordis.effect"),
  filter: /* @__PURE__ */ Symbol.for("cordis.filter"),
  isolate: /* @__PURE__ */ Symbol.for("cordis.isolate"),
  intercept: /* @__PURE__ */ Symbol.for("cordis.intercept"),
  init: /* @__PURE__ */ Symbol.for("cordis.init"),
  check: /* @__PURE__ */ Symbol.for("cordis.check"),
  invoke: /* @__PURE__ */ Symbol.for("cordis.invoke"),
  metadata: /* @__PURE__ */ Symbol.for("cordis.metadata"),
  extend: /* @__PURE__ */ Symbol.for("cordis.extend"),
  tracker: /* @__PURE__ */ Symbol.for("cordis.tracker"),
  mergeIntercept: /* @__PURE__ */ Symbol.for("cordis.mergeIntercept"),
  resolveIntercept: /* @__PURE__ */ Symbol.for("cordis.resolveIntercept")
};
var GeneratorFunction = function* () {
}.constructor;
var AsyncGeneratorFunction = async function* () {
}.constructor;
function isConstructor(func) {
  if (!func.prototype) return false;
  if (func instanceof GeneratorFunction) return false;
  if (AsyncGeneratorFunction !== Function && func instanceof AsyncGeneratorFunction) return false;
  return true;
}
function joinPrototype(proto1, proto2) {
  if (proto1 === Object.prototype) return proto2;
  const result = Object.create(joinPrototype(Object.getPrototypeOf(proto1), proto2));
  for (const key of Reflect.ownKeys(proto1)) Object.defineProperty(result, key, Object.getOwnPropertyDescriptor(proto1, key));
  return result;
}
function isObject(value) {
  return value && (typeof value === "object" || typeof value === "function");
}
function getPropertyDescriptor(target, prop) {
  let proto = target;
  while (proto) {
    const desc = Reflect.getOwnPropertyDescriptor(proto, prop);
    if (desc) return desc;
    proto = Object.getPrototypeOf(proto);
  }
}
function getTraceable(ctx, value) {
  if (!isObject(value)) return value;
  if (Object.hasOwn(value, symbols.shadow)) return Object.getPrototypeOf(value);
  const tracker = value[symbols.tracker];
  if (!tracker) return value;
  return createTraceable(ctx, value, tracker);
}
function withProps(target, props) {
  if (!props) return target;
  return new Proxy(target, {
    get: (target2, prop, receiver) => {
      if (prop in props && prop !== "constructor") return Reflect.get(props, prop, receiver);
      return Reflect.get(target2, prop, receiver);
    },
    set: (target2, prop, value, receiver) => {
      if (prop in props && prop !== "constructor") return Reflect.set(props, prop, value, receiver);
      return Reflect.set(target2, prop, value, receiver);
    }
  });
}
function withProp(target, prop, value) {
  return withProps(target, Object.defineProperty(/* @__PURE__ */ Object.create(null), prop, {
    value,
    writable: false
  }));
}
function createShadow(useSite, target, property2, receiver) {
  if (!property2) return receiver;
  const value = getPropertyDescriptor(target, property2)?.value;
  if (!value) return receiver;
  const defSite = value[symbols.shadow] ?? value;
  return withProp(receiver, property2, useSite.extend({ [symbols.shadow]: defSite }));
}
function createShadowMethod(ctx, value, outer, shadow) {
  return new Proxy(value, { apply: (target, thisArg, args) => {
    if (thisArg === outer) thisArg = shadow;
    return getTraceable(ctx, Reflect.apply(target, thisArg, args));
  } });
}
function createTraceable(ctx, value, tracker) {
  const defSite = ctx[symbols.shadow] ?? ctx;
  const useSite = ctx[symbols.shadow] ? Object.getPrototypeOf(ctx) : ctx;
  const proxy = new Proxy(value, {
    get: (target, prop, receiver) => {
      if (prop === symbols.original) return target;
      if (prop === symbols.caller) return defSite;
      if (prop === tracker.property) return useSite;
      if (typeof prop === "symbol") return Reflect.get(target, prop, receiver);
      if (tracker.associate && useSite.reflect.props[`${tracker.associate}.${prop}`]) return Reflect.get(ctx, `${tracker.associate}.${prop}`, withProp(ctx, symbols.receiver, receiver));
      let shadow, innerValue;
      const desc = getPropertyDescriptor(target, prop);
      if (desc && "value" in desc) innerValue = desc.value;
      else {
        shadow = createShadow(useSite, target, tracker.property, receiver);
        innerValue = Reflect.get(target, prop, shadow);
      }
      const innerTracker = innerValue?.[symbols.tracker];
      if (innerTracker) return createTraceable(useSite, innerValue, innerTracker);
      else if (!tracker.noShadow && typeof innerValue === "function") {
        shadow ??= createShadow(useSite, target, tracker.property, receiver);
        return createShadowMethod(useSite, innerValue, receiver, shadow);
      } else return innerValue;
    },
    set: (target, prop, value2, receiver) => {
      if (prop === symbols.original) return false;
      if (prop === symbols.caller) return false;
      if (prop === tracker.property) return false;
      if (typeof prop === "symbol") return Reflect.set(target, prop, value2, receiver);
      if (tracker.associate && useSite.reflect.props[`${tracker.associate}.${prop}`]) return Reflect.set(ctx, `${tracker.associate}.${prop}`, value2, withProp(ctx, symbols.receiver, receiver));
      const shadow = createShadow(useSite, target, tracker.property, receiver);
      return Reflect.set(target, prop, value2, shadow);
    },
    apply: (target, thisArg, args) => {
      return applyTraceable(tracker.noShadow ? proxy : createShadow(useSite, target, tracker.property, proxy), target, thisArg, args);
    }
  });
  return proxy;
}
function applyTraceable(proxy, value, thisArg, args) {
  if (!value[symbols.invoke]) return Reflect.apply(value, thisArg, args);
  return value[symbols.invoke].apply(proxy, args);
}
function createCallable(name2, proto, tracker) {
  const self = function(...args) {
    const proxy = createTraceable(self["ctx"], self, tracker);
    return Reflect.apply(proxy, this, args);
  };
  defineProperty(self, "name", name2);
  return Object.setPrototypeOf(self, proto);
}
function handleError(info, reason, getOuterStack) {
  const innerLines = info.error.stack.split("\n");
  if (typeof reason?.stack !== "string") {
    const outerError = new Error(reason);
    const lines2 = outerError.stack.split("\n");
    lines2.splice(1, Infinity, ...getOuterStack());
    outerError.stack = lines2.join("\n");
    throw outerError;
  }
  const lines = reason.stack.split("\n");
  let index = lines.indexOf(innerLines[2]);
  if (index === -1) throw reason;
  index -= info.offset;
  while (index > 0) {
    if (!lines[index - 1].endsWith(" (<anonymous>)")) break;
    index -= 1;
  }
  lines.splice(index, Infinity, ...getOuterStack());
  reason.stack = lines.join("\n");
  throw reason;
}
function composeError(callback, getOuterStack = buildOuterStack()) {
  const info = {
    offset: 1,
    error: /* @__PURE__ */ new Error()
  };
  try {
    const result = callback(info);
    if (isObject(result) && "then" in result) return result.then(void 0, (reason) => handleError(info, reason, getOuterStack));
    else return result;
  } catch (reason) {
    handleError(info, reason, getOuterStack);
  }
}
function buildOuterStack(offset = 0) {
  const outerError = /* @__PURE__ */ new Error();
  return () => outerError.stack.split("\n").slice(3 + offset);
}
var kValidationError = /* @__PURE__ */ Symbol.for("ValidationError");
var ValidationError = class ValidationError2 extends TypeError {
  issues;
  name = "ValidationError";
  /**
  * Build the aggregated message from schema issues.
  *
  * @param issues — the standard-schema issues, one message line each.
  */
  constructor(issues) {
    super(`invalid config:
` + issues.map((issue) => {
      if (issue.path?.length) return `  - ${issue.message} (at ${ValidationError2.formatPath(issue.path)})`;
      else return `  - ${issue.message}`;
    }).join("\n"));
    this.issues = issues;
  }
  /**
  * Test whether a value is a config `ValidationError`, including one from another copy of Cordis.
  *
  * @param error — the value to test.
  * @returns `true` if `error` carries the global validation-error brand.
  */
  static is(error) {
    return !!error?.[kValidationError];
  }
  /**
  * Convert an issue path to plain property keys.
  *
  * @param path — the standard-schema issue path; segments may be `{ key }` objects.
  * @returns the property keys, or an empty array when the issue has no path.
  */
  static normalizePath(path = []) {
    return path.map((segment) => typeof segment === "object" ? segment.key : segment);
  }
  /**
  * Format an issue path as a dotted string.
  *
  * @param path — the standard-schema issue path.
  * @returns the keys joined with `.`.
  */
  static formatPath(path) {
    return ValidationError2.normalizePath(path).map(String).join(".");
  }
};
Object.defineProperty(ValidationError.prototype, kValidationError, { value: true });
function resolveConfig(runtime, config) {
  if (!runtime.Config) return config;
  const result = runtime.Config["~standard"].validate(config);
  if ("then" in result) throw new TypeError("Async config validation is not supported");
  if (result.issues) throw new ValidationError(result.issues);
  else return result.value;
}
var effectInertia = /* @__PURE__ */ new WeakMap();
function runDisposable(dispose) {
  const result = dispose();
  return effectInertia.get(dispose)?.() ?? result;
}
function emitPluginDisposed(context, fiber) {
  const args = ["internal/plugin", fiber];
  let callbacks;
  try {
    callbacks = context.events.dispatch("emit", args);
  } catch (error) {
    context.logger.error(error);
    return;
  }
  for (const callback of callbacks) try {
    const returned = callback(...args);
    Promise.resolve(returned).catch((error) => context.logger.error(error));
  } catch (error) {
    context.logger.error(error);
  }
}
var CordisError = class CordisError2 extends Error {
  code;
  /**
  * @param code — the stable error code; also the default message.
  * @param message — optional human-readable override.
  */
  constructor(code, message) {
    super(message ?? CordisError2.Code[code]);
    this.code = code;
  }
};
(function(CordisError3) {
  CordisError3.Code = { INACTIVE_EFFECT: "cannot create effect on inactive context" };
})(CordisError || (CordisError = {}));
var INACTIVE = "__INACTIVE__";
var Fiber = class {
  parent;
  inject;
  runtime;
  /** Unique id within the registry; 0 for the root fiber, `null` once disposed. */
  uid;
  /** The context this fiber's plugin runs in (extends the parent context). */
  ctx;
  /** Raw plugin input retained for the next activation. */
  config;
  /** Current lifecycle state; transitions emit `internal/status`. */
  state = 0;
  /** Dispose this fiber: unload the plugin, then settle once cleanup finished. */
  dispose;
  /** Required implementations retained through dependent teardown. */
  committed;
  /** Service implementations owned by this fiber, including isolated provisions. */
  provisions = /* @__PURE__ */ new Set();
  /** The in-flight load/unload transition, if one is currently running. */
  inertia;
  _hooks = /* @__PURE__ */ Object.create(null);
  _disposables = new DisposableList();
  context;
  _error;
  _revision = 0;
  _configRevision = 0;
  _effectiveConfig;
  _runner;
  _store = /* @__PURE__ */ Object.create(null);
  _release;
  /**
  * Create a fiber. Plugin authors normally obtain fibers from `ctx.plugin()`
  * rather than constructing them directly.
  *
  * @param parent — the context the plugin was loaded from.
  * @param config — raw config, validated against the runtime's schema.
  * @param inject — resolved dependency map (service name → intercept config).
  * @param runtime — the shared plugin runtime, or `null` for the root fiber.
  * @param getOuterStack — captures the caller stack for effect diagnostics.
  */
  constructor(parent, config, inject2, runtime, getOuterStack) {
    this.parent = parent;
    this.inject = inject2;
    this.runtime = runtime;
    this.config = config;
    const collect = (dispose) => {
      this._disposables.push(dispose);
    };
    if (runtime) {
      this.uid = parent.registry.counter;
      this.ctx = this.context = parent.extend({ fiber: this });
      this._runner = {
        epoch: INACTIVE,
        getOuterStack,
        execute: function() {
          const config2 = this.resolveConfig(this.config);
          this._effectiveConfig = config2;
          if (isConstructor(runtime.callback)) {
            const instance = new runtime.callback(this.ctx, config2);
            for (const hook of instance?.[symbols.initHooks] ?? []) hook();
            return instance?.[symbols.init]?.();
          } else return runtime.callback(this.ctx, config2);
        },
        collect
      };
      this.dispose = parent.fiber.effect(() => {
        const remove = runtime.fibers.push(this);
        return async () => {
          this.uid = null;
          emitPluginDisposed(this.context, this);
          if (this.ctx.registry.has(runtime.callback)) {
            remove();
            if (!runtime.fibers.length) this.ctx.registry.delete(runtime.callback);
          }
          this._setEpoch(INACTIVE);
          if (!this.inertia) this._updateState(() => {
            this.inertia = this._unload();
            return 5;
          });
          while (this.inertia) await this.inertia;
          this._updateState(() => {
          });
        };
      }, "ctx.plugin()");
      try {
        this.context.emit("internal/plugin", this);
      } catch (error) {
        Promise.resolve(this.dispose()).catch((reason) => this.ctx.logger.error(reason));
        throw error;
      }
      if (this.uid !== null && parent.fiber.state !== 5) {
        for (const name2 of Object.keys(this.inject)) this._checkImpl(name2);
        this._refresh();
      }
    } else {
      this.uid = 0;
      this.ctx = this.context = parent;
      this.state = 2;
      this.committed = /* @__PURE__ */ Object.create(null);
      this._runner = {
        epoch: "0",
        getOuterStack,
        execute: () => {
        },
        collect
      };
      this.dispose = () => this.restart();
    }
  }
  /** The plugin's display name, inherited from the nearest named ancestor, else `'root'`. */
  get name() {
    let fiber = this;
    do {
      if (fiber.runtime?.name) return fiber.runtime.name;
      fiber = fiber.parent.fiber;
    } while (fiber !== fiber.parent.fiber);
    return "root";
  }
  /**
  * Throw if the fiber has already been disposed.
  *
  * @returns nothing when the fiber is still active.
  * @throws {CordisError} `INACTIVE_EFFECT` when the fiber's uid has been cleared.
  */
  assertActive() {
    if (this.uid !== null) return;
    throw new CordisError("INACTIVE_EFFECT");
  }
  _execute(runner) {
    const oldEpoch = runner.epoch;
    return composeError((info) => {
      const safeCollect = (dispose) => {
        if (typeof dispose === "function") runner.collect(dispose);
        else if (!isNullable(dispose)) throw new TypeError("Invalid effect");
      };
      const effect = runner.execute.call(this);
      if (typeof effect === "function") return runner.collect(effect);
      else if (isNullable(effect)) {
      } else if (!isObject(effect)) throw new TypeError("Invalid effect");
      else if ("then" in effect) return effect.then(safeCollect);
      else if (Symbol.iterator in effect) {
        info.error = /* @__PURE__ */ new Error();
        const iter = effect[Symbol.iterator]();
        while (true) {
          const result = iter.next();
          safeCollect(result.value);
          if (result.done) return;
        }
      } else if (Symbol.asyncIterator in effect) {
        const iter = effect[Symbol.asyncIterator]();
        return (async () => {
          await Promise.resolve();
          info.error = /* @__PURE__ */ new Error();
          while (true) {
            if (runner.epoch !== oldEpoch) return;
            const result = await iter.next();
            safeCollect(result.value);
            if (result.done) return;
          }
        })();
      } else throw new TypeError("Invalid effect");
    }, runner.getOuterStack);
  }
  effect(execute, label = "anonymous") {
    this.assertActive();
    if (this.state === 5) throw new CordisError("INACTIVE_EFFECT");
    const disposables = [];
    let disposing = false;
    let disposalTask;
    const dispose = () => {
      if (disposing) return disposalTask;
      disposing = true;
      let task2;
      for (const disposable of disposables.splice(0).reverse()) if (task2) task2 = task2.then(() => runDisposable(disposable));
      else {
        const result = runDisposable(disposable);
        if (isObject(result) && "then" in result) task2 = result;
      }
      return disposalTask = task2;
    };
    const meta = {
      label,
      children: []
    };
    const runner = {
      execute,
      epoch: true,
      collect: (dispose2) => {
        disposables.push(dispose2);
        this._disposables.delete(dispose2);
        if (dispose2[symbols.effect]) meta.children.push(dispose2[symbols.effect]);
      },
      getOuterStack: buildOuterStack()
    };
    let task;
    let executing = true;
    let resolveSetup;
    let rejectSetup;
    let setupBarrier;
    let setupFailed = false;
    let inFlight;
    let removeWrapper = () => false;
    const waitForSetup = () => {
      setupBarrier ??= new Promise((resolve2, reject) => {
        resolveSetup = resolve2;
        rejectSetup = reject;
      });
      return setupBarrier;
    };
    const disposeAfter = (setup) => {
      return Promise.resolve(setup).then(() => dispose(), async (reason) => {
        await dispose();
        throw reason;
      });
    };
    const finalizeDisposal = (callback) => {
      let result;
      try {
        result = callback();
      } catch (error) {
        removeWrapper();
        throw error;
      }
      if (isObject(result) && "then" in result) {
        const pending = Promise.resolve(result).finally(() => {
          removeWrapper();
          if (inFlight === pending) inFlight = void 0;
        });
        return inFlight = pending;
      }
      removeWrapper();
      return result;
    };
    const wrapper = defineProperty(() => {
      if (!runner.epoch) return setupFailed ? inFlight : void 0;
      runner.epoch = false;
      return finalizeDisposal(() => {
        if (executing) return disposeAfter(waitForSetup());
        return task ? disposeAfter(task) : dispose();
      });
    }, symbols.effect, meta);
    effectInertia.set(wrapper, () => inFlight);
    removeWrapper = this._disposables.push(wrapper);
    try {
      task = this._execute(runner);
    } catch (reason) {
      executing = false;
      setupFailed = true;
      runner.epoch = false;
      let cleanup;
      try {
        cleanup = finalizeDisposal(dispose);
      } finally {
        rejectSetup?.(reason);
      }
      if (isObject(cleanup) && "then" in cleanup) cleanup.catch((error) => this.ctx.logger.error(error));
      throw reason;
    }
    executing = false;
    if (setupBarrier) Promise.resolve(task).then(resolveSetup, rejectSetup);
    task?.catch(() => {
      if (!runner.epoch) return dispose();
      return finalizeDisposal(dispose);
    }).catch((error) => this.ctx.logger.error(error));
    const disposeAsync = () => {
      if (!runner.epoch) return;
      runner.epoch = false;
      return finalizeDisposal(dispose);
    };
    wrapper.then = async (onFulfilled, onRejected) => {
      return Promise.resolve(task).then(() => disposeAsync).then(onFulfilled, onRejected);
    };
    return wrapper;
  }
  /**
  * Return metadata for currently registered effects.
  *
  * @returns one {@link EffectMeta} tree per labeled live effect.
  */
  getEffects() {
    return [...this._disposables].map((dispose) => dispose[symbols.effect]).filter(Boolean);
  }
  _getState() {
    if (this.uid === null) return 4;
    if (this._error) return 3;
    if (this._runner.epoch !== INACTIVE) return 2;
    return 0;
  }
  _updateState(callback) {
    const oldState = this.state;
    this.state = callback() ?? this._getState();
    if (oldState === this.state) return;
    this.context.emit("internal/status", this, oldState);
    if (oldState !== 2 && this.state !== 2) return;
    for (const key of Reflect.ownKeys(this.ctx.reflect.store)) {
      const impl = this.ctx.reflect.store[key];
      if (impl.ctx.fiber !== this) continue;
      this.ctx.isolate(impl.name, impl.isolate).reflect.notify([impl.name]);
    }
  }
  _checkImpl(name2) {
    const impl = this.ctx.reflect._getImpl(name2, true);
    if (!impl) return delete this._store[name2];
    try {
      if (impl.check && !impl.check.call(getTraceable(this.ctx, impl.value))) return delete this._store[name2];
    } catch (error) {
      impl.ctx.logger.error(error);
      return delete this._store[name2];
    }
    this._store[name2] = impl;
  }
  _refresh() {
    let epoch = `${this._revision}`;
    for (const name2 of Object.keys(this.inject)) {
      const impl = this._store[name2];
      if (!impl) {
        epoch = INACTIVE;
        break;
      }
      epoch += ":" + impl.uid;
    }
    this._setEpoch(epoch);
  }
  _setEpoch(epoch) {
    const oldEpoch = this._runner.epoch;
    if (epoch === oldEpoch) return;
    if (this._error) return;
    this._runner.epoch = epoch;
    if (this.inertia) return;
    this._updateState(() => {
      if (epoch !== INACTIVE && oldEpoch === INACTIVE) {
        this.inertia = this._reload();
        return 1;
      } else {
        this.inertia = this._unload();
        return 5;
      }
    });
  }
  /** Raw input retained for the next activation, without evaluating expressions or validating it. */
  get rawConfig() {
    return this.ctx.fiber.config;
  }
  /** Retain raw input without changing the running config or triggering an update. */
  set rawConfig(config) {
    this.ctx.fiber.config = config;
    this.ctx.fiber._configRevision++;
  }
  /**
  * The object passed to plugin activation or the latest successful update that retained the instance.
  * Candidate resolution does not publish it; volatile updates retain its references.
  * Undefined before activation and readable after unload; callers requiring a live instance check `state`.
  */
  get effectiveConfig() {
    return this.ctx.fiber._effectiveConfig;
  }
  /**
  * Evaluate and validate a candidate using this fiber's `internal/config` hooks and runtime schema.
  * Does not publish the result, replace raw input, or commit running volatile references.
  * Required injections must be available when a hook uses them.
  * @param config Raw candidate input.
  * @returns The candidate's resolved config, retaining the schema's result identity.
  * @throws {ValidationError} when the runtime schema rejects the candidate; hook errors propagate.
  */
  resolveConfig(config) {
    const fiber = this.ctx.fiber;
    return fiber.context.waterfall("internal/config", fiber, () => config);
  }
  async _reload() {
    this.committed = { ...this._store };
    for (const impl of Object.values(this.committed)) {
      if (impl.ctx.fiber === this) continue;
      impl.dependents.add(this);
    }
    const oldEpoch = this._runner.epoch;
    try {
      await Promise.resolve();
      if (this._runner.epoch === oldEpoch) await this._execute(this._runner);
    } catch (reason) {
      this.ctx.logger.error(reason);
      if (this._runner.epoch === oldEpoch) {
        this._error = reason;
        this._runner.epoch = INACTIVE;
      }
    }
    this._updateState(() => {
      if (this._runner.epoch === oldEpoch) this.inertia = void 0;
      else {
        this.inertia = this._unload();
        return 5;
      }
    });
  }
  async _unload() {
    while ([...this.provisions].some((impl) => impl.dependents.size)) await new Promise((resolve2) => this._release = resolve2);
    this._release = void 0;
    await Promise.all(this._disposables.clear().map(async (dispose) => {
      try {
        await composeError(async (info) => {
          await Promise.resolve();
          info.error = /* @__PURE__ */ new Error();
          await runDisposable(dispose);
        }, this._runner.getOuterStack);
      } catch (reason) {
        this.ctx.logger.error(reason);
      }
    }));
    for (const impl of Object.values(this.committed ?? {})) {
      if (!impl.dependents.delete(this) || impl.dependents.size) continue;
      impl.release?.();
      impl.ctx.fiber._release?.();
    }
    this.committed = void 0;
    this._updateState(() => {
      if (this._runner.epoch === INACTIVE) this.inertia = void 0;
      else {
        this.inertia = this._reload();
        return 1;
      }
    });
  }
  /**
  * Wait for current lifecycle work and rethrow startup errors.
  *
  * @returns this fiber, once it has settled into a stable state.
  * @throws the config-validation or plugin-startup error, if any.
  */
  async await() {
    while (this.inertia) await this.inertia;
    if (this._error) throw this._error;
    return this;
  }
  /**
  * Dispose and immediately reload this plugin with its current config.
  *
  * @returns a promise resolving once the reload settled.
  * @throws {CordisError} `INACTIVE_EFFECT` when the fiber is already disposed.
  */
  async restart() {
    const fiber = this.ctx.fiber;
    fiber.assertActive();
    fiber._revision++;
    fiber._refresh();
    await fiber.await();
  }
  /**
  * Resolve a candidate, retain its raw config and apply it through the update waterfall.
  * @param config Raw config; pending fibers defer resolution until activation.
  * @param noSave Suppress the persistence notification when true.
  * @returns The awaited update/restart result, or undefined when a synchronous listener handles it.
  * @throws {ValidationError} when an active fiber's candidate is invalid.
  */
  update(config, noSave = false) {
    const fiber = this.ctx.fiber;
    fiber.assertActive();
    const loaded = fiber._runner.epoch !== INACTIVE;
    const resolved = loaded ? fiber.resolveConfig(config) : void 0;
    if (!noSave) fiber.context.emit("internal/commit", fiber, config);
    fiber.config = config;
    fiber._error = void 0;
    const configRevision = ++fiber._configRevision;
    const epoch = fiber._runner.epoch;
    const committed = fiber.committed;
    let restarted = false;
    const restart = () => {
      restarted = true;
      return fiber.restart();
    };
    const publish = () => {
      if (!restarted && fiber.uid !== null && fiber._configRevision === configRevision && fiber._runner.epoch === epoch && fiber.committed === committed) fiber._effectiveConfig = resolved;
    };
    const result = loaded ? fiber.context.waterfall(fiber, "internal/update", resolved, restart) : restart();
    if (result === void 0) {
      publish();
      return;
    }
    const task = Promise.resolve(result).then(publish);
    task.catch(() => {
    });
    return task;
  }
};
function isBailed(value) {
  return value !== null && value !== false && value !== void 0;
}
var EventsService = class {
  ctx;
  _hooks = /* @__PURE__ */ Object.create(null);
  constructor(ctx) {
    this.ctx = ctx;
    defineProperty(this, symbols.tracker, {
      property: "ctx",
      noShadow: true
    });
    this.on("internal/listener", function(name2, listener, options) {
      if (name2 === "internal/update" && !options.global) {
        const hooks = this.fiber._hooks["internal/update"] ??= new DisposableList();
        const method = options.prepend ? "unshift" : "push";
        return this.fiber.effect(() => hooks[method](listener), 'ctx.on("internal/update")');
      }
    });
    this.on("internal/update", function(config, next) {
      const cbs = [...this._hooks["internal/update"] || []];
      const _next = () => {
        return (cbs.shift() ?? next).call(this, config, _next);
      };
      return _next();
    }, {
      global: true,
      prepend: true
    });
    this.on("internal/config", (fiber, next) => {
      const config = next();
      return fiber.runtime ? resolveConfig(fiber.runtime, config) : config;
    });
  }
  _resolve(type, args) {
    const thisArg = typeof args[0] === "object" || typeof args[0] === "function" ? args.shift() : null;
    const name2 = args.shift();
    if ((typeof name2 !== "string" || !name2.startsWith("internal/")) && this._hooks["internal/dispatch"]?.length) this.emit("internal/dispatch", type, name2, args, thisArg);
    const filter = thisArg?.[Context.filter];
    return [
      thisArg,
      (this._hooks[name2] || []).filter((hook) => hook.global || !filter || filter.call(thisArg, hook.ctx)).map((hook) => hook.callback),
      name2
    ];
  }
  /**
  * Resolve bound callbacks using the event's context filter.
  * @param type Dispatch mode reported to observers.
  * @param args Dispatch arguments, consumed through the event name.
  * @returns Matching callbacks bound to the dispatch receiver.
  * DSH retains callback enumeration for per-listener error containment.
  */
  dispatch(type, args) {
    const [thisArg, callbacks] = this._resolve(type, args);
    return callbacks.map((callback) => callback.bind(thisArg));
  }
  /**
  * Run listeners concurrently and wait for all of them.
  *
  * @param args — optional `this`, the event name, then listener arguments.
  * @returns a promise resolving once every listener has settled.
  */
  async parallel(...args) {
    const [thisArg, callbacks, name2] = this._resolve("parallel", args);
    const errors = (await Promise.allSettled(callbacks.map(async (callback) => Reflect.apply(callback, thisArg, args)))).filter((result) => result.status === "rejected");
    if (!errors.length) return;
    const label = typeof name2 === "symbol" ? String(name2) : `"${name2}"`;
    throw new AggregateError(errors.map((error) => error.reason), `one or more listeners of event ${label} failed`);
  }
  /**
  * Run listeners synchronously without waiting for returned promises.
  *
  * @param args — optional `this`, the event name, then listener arguments.
  */
  emit(...args) {
    const [thisArg, callbacks] = this._resolve("emit", args);
    for (const callback of callbacks) Reflect.apply(callback, thisArg, args);
  }
  /**
  * Run listeners in order, awaiting each, until one returns a bail value.
  *
  * @param args — optional `this`, the event name, then listener arguments.
  * @returns the first bail value (see {@link isBailed}), if any.
  */
  async serial(...args) {
    const [thisArg, callbacks] = this._resolve("serial", args);
    for (const callback of callbacks) {
      const result = await Reflect.apply(callback, thisArg, args);
      if (isBailed(result)) return result;
    }
  }
  /**
  * Run listeners synchronously until one returns a bail value.
  *
  * @param args — optional `this`, the event name, then listener arguments.
  * @returns the first bail value (see {@link isBailed}), if any.
  */
  bail(...args) {
    const [thisArg, callbacks] = this._resolve("bail", args);
    for (const callback of callbacks) {
      const result = Reflect.apply(callback, thisArg, args);
      if (isBailed(result)) return result;
    }
  }
  /**
  * Compose listeners around the final `next` callback.
  *
  * The last dispatch argument is treated as the innermost `next`. Listeners
  * run outermost-first; a listener that does not call `next()` vetoes the
  * rest of the chain, including the built-in behavior.
  *
  * @param args — optional `this`, the event name, listener arguments, then `next`.
  * @returns the outermost listener's return value.
  */
  waterfall(...args) {
    const [thisArg, callbacks] = this._resolve("waterfall", args);
    const inner = args.pop();
    const dispatch = () => {
      const callback = callbacks.shift();
      if (!callback) return inner();
      let called = false;
      const next = () => {
        if (called) throw new Error("next() called multiple times");
        called = true;
        return dispatch();
      };
      return Reflect.apply(callback, thisArg, [...args, next]);
    };
    return dispatch();
  }
  register(label, name2, callback, options) {
    const method = options.prepend ? "unshift" : "push";
    return this.ctx.fiber.effect(() => {
      (this._hooks[name2] ??= [])[method]({
        ctx: this.ctx,
        callback,
        ...options
      });
      return () => this.unregister(name2, callback);
    }, label);
  }
  unregister(name2, callback) {
    const hooks = this._hooks[name2];
    if (!hooks) return;
    const index = hooks.findIndex((hook) => hook.callback === callback);
    if (index >= 0) {
      hooks.splice(index, 1);
      if (!hooks.length) delete this._hooks[name2];
      return true;
    }
  }
  /**
  * Register an event listener owned by the current fiber.
  *
  * The listener is removed automatically when the fiber unloads. Throws
  * `CordisError('INACTIVE_EFFECT')` if the fiber is already disposed.
  *
  * @param name — the event name to listen for.
  * @param listener — called with the dispatch arguments.
  * @param options — listener options; a boolean is shorthand for `prepend`.
  * @returns a disposer removing the listener; `true` if it was still registered.
  */
  on(name2, listener, options) {
    if (typeof options !== "object") options = { prepend: options };
    this.ctx.fiber.assertActive();
    listener = this.ctx.reflect.bind(listener);
    const result = this.bail(this.ctx, "internal/listener", name2, listener, options);
    if (result) return result;
    const label = `ctx.on(${typeof name2 === "string" ? JSON.stringify(name2) : name2.toString()})`;
    return this.register(label, name2, listener, options);
  }
  /**
  * Register an event listener that disposes itself after the first call.
  *
  * @param name — the event name to listen for.
  * @param listener — called at most once with the dispatch arguments.
  * @param options — listener options; a boolean is shorthand for `prepend`.
  * @returns a disposer removing the listener; `true` if it was still registered.
  */
  once(name2, listener, options) {
    const dispose = this.on(name2, function(...args) {
      dispose();
      return listener.apply(this, args);
    }, options);
    return dispose;
  }
};
function enhanceError(error) {
  const lines = error.stack.split("\n");
  lines.splice(0, 2, `Error: ${error.message}`);
  error.stack = lines.join("\n");
  return error;
}
var RESERVED_WORDS = ["prototype", "then"];
function isSpecialProperty(prop) {
  return typeof prop === "symbol" || RESERVED_WORDS.includes(prop) || parseInt(prop).toString() === prop || prop.startsWith("_");
}
function locate(ctx, name2) {
  const key = ctx[symbols.isolate][name2];
  let table = ctx[symbols.isolate];
  let fiber = ctx.fiber;
  while (true) {
    let impl;
    for (const provision of fiber.provisions) if (provision.name === name2 && provision.ctx[symbols.isolate][name2] === key) impl = provision;
    if (impl) return { impl };
    while (table !== fiber.ctx[symbols.isolate]) {
      if (!table || Object.hasOwn(table, name2)) return;
      table = Object.getPrototypeOf(table);
    }
    impl = fiber.committed?.[name2];
    if (impl || name2 in fiber.inject) return {
      fiber,
      impl
    };
    if (!fiber.runtime) return;
    fiber = fiber.parent.fiber;
  }
}
var ReflectService = class {
  ctx;
  /** Proxy traps implementing service resolution for every context object. */
  static handler = {
    get: (target, prop, ctx) => {
      if (isSpecialProperty(prop)) return Reflect.get(target, prop, ctx);
      if (Reflect.has(target, prop)) return getTraceable(ctx, Reflect.get(target, prop, ctx));
      const error = /* @__PURE__ */ new Error(`cannot get property "${prop}" without inject`);
      try {
        const def = target.reflect.props[prop];
        if (def?.type === "accessor") return def.get.call(ctx, ctx[symbols.receiver], error);
        const defSite = ctx[symbols.shadow] ?? ctx;
        if (!defSite.fiber.runtime) return ctx.reflect.get(prop, false);
        return ctx.events.waterfall("internal/get", ctx, prop, error, () => {
          const result = locate(defSite, prop);
          if (!result) throw error;
          if (result.impl) return getTraceable(ctx, result.impl.value);
          error.message = `cannot get required service "${prop}" in inactive context`;
          throw error;
        });
      } catch (e) {
        throw e === error ? enhanceError(e) : e;
      }
    },
    set: (target, prop, value, ctx) => {
      if (isSpecialProperty(prop)) return Reflect.set(target, prop, value, ctx);
      const error = /* @__PURE__ */ new Error(`cannot set property "${prop}" without provide`);
      const def = target.reflect.props[prop];
      if (!def) {
        if (!ctx.fiber.runtime) return Reflect.set(target, prop, value, ctx);
        throw enhanceError(error);
      }
      try {
        if (def.type === "accessor") {
          if (!def.set) return false;
          return def.set.call(ctx, value, ctx[symbols.receiver], error);
        }
        return ctx.events.waterfall("internal/set", ctx, prop, value, error, () => {
          return ctx.reflect.set(prop, value, error);
        });
      } catch (e) {
        throw e === error ? enhanceError(e) : e;
      }
    },
    has: (target, prop) => {
      if (isSpecialProperty(prop)) return Reflect.has(target, prop);
      if (Reflect.has(target, prop)) return true;
      return !!target.reflect.props[prop];
    }
  };
  /** Service implementations, keyed by isolation label. */
  store = /* @__PURE__ */ Object.create(null);
  /** Declared context properties (services and accessors), by name. */
  props = /* @__PURE__ */ Object.create(null);
  _implCounter = 0;
  constructor(ctx) {
    this.ctx = ctx;
    defineProperty(this, symbols.tracker, {
      property: "ctx",
      noShadow: true
    });
    this.mixin("reflect", [
      "get",
      "set",
      "provide",
      "accessor",
      "mixin"
    ]);
    this.mixin("fiber", ["runtime", "effect"]);
    this.mixin("registry", ["inject", "plugin"]);
    this.mixin("events", [
      "on",
      "once",
      "parallel",
      "emit",
      "serial",
      "bail",
      "waterfall"
    ]);
  }
  /**
  * Read a service from the store without the inject requirement.
  *
  * @param name — the service name.
  * @param strict — when `true`, only return implementations whose providing
  * fiber is currently active.
  * @returns the service value, or `undefined` when not (yet) provided.
  */
  get(name2, strict = true) {
    return getTraceable(this.ctx, this._getImpl(name2, strict)?.value);
  }
  _getImpl(name2, strict = true) {
    const key = this.ctx[symbols.isolate][name2];
    const impl = key && this.store[key];
    if (!impl) return;
    if (strict && impl.ctx.fiber.state !== 2) return;
    return impl;
  }
  /**
  * Overwrite a provided service's value.
  *
  * @param name — the service name.
  * @param value — the new service value.
  * @param error — carrier for the caller stack in diagnostics.
  * @returns `true` on success.
  * @throws when `name` was never provided, or was provided by another fiber.
  */
  set(name2, value, error) {
    const key = this.ctx[symbols.isolate][name2];
    const impl = this.store[key];
    if (!impl) throw new Error(`cannot set property "${name2}" without provide`);
    if (impl.ctx.fiber !== this.ctx.fiber) throw new Error(`cannot set property "${name2}" in multiple fibers`);
    impl.value = value;
    return true;
  }
  /**
  * Register a service implementation owned by the current fiber.
  *
  * See the `ctx.provide()` overload above for the full contract.
  *
  * @param name — the service name.
  * @param value — the service value.
  * @param check — optional availability predicate for dependents.
  * @returns a disposer that unregisters the service.
  */
  provide(name2, value, check) {
    return this.ctx.fiber.effect(() => {
      if (!this.props[name2]) this.props[name2] ??= { type: "service" };
      else if (this.props[name2].type !== "service") throw new Error(`property "${name2}" is already declared as ${this.props[name2].type}`);
      this.props[name2] = { type: "service" };
      this.ctx[symbols.root][symbols.isolate][name2] ??= Symbol(name2);
      const key = this.ctx[symbols.isolate][name2];
      const impl = {
        uid: ++this._implCounter,
        name: name2,
        value,
        ctx: this.ctx,
        check,
        isolate: key,
        dependents: /* @__PURE__ */ new Set()
      };
      if (this.store[key]) throw new Error(`service "${name2}" has been registered at <${this.store[key].ctx.fiber.name}>`);
      this.store[key] = impl;
      this.ctx.fiber.provisions.add(impl);
      if (this.ctx.fiber.state === 2) this.notify([name2]);
      return async () => {
        if (this.store[impl.isolate] === impl) delete this.store[impl.isolate];
        this.ctx.isolate(name2, impl.isolate).reflect.notify([name2]);
        await new Promise((resolve2) => {
          impl.release = resolve2;
          if (!impl.dependents.size) resolve2();
        });
        impl.release = void 0;
        this.ctx.fiber.provisions.delete(impl);
      };
    }, `ctx.provide(${JSON.stringify(name2)})`);
  }
  /**
  * Re-evaluate every fiber that requires one of the given services.
  *
  * @param names — the service names that changed.
  * @param filter — restricts notification to matching isolation scopes.
  */
  notify(names, filter = (ctx, name2) => ctx[symbols.isolate][name2] === this.ctx[symbols.isolate][name2]) {
    for (const runtime of this.ctx.registry.values()) for (const fiber of runtime.fibers) {
      let hasUpdate = false;
      for (const name2 of names) {
        if (!(name2 in fiber.inject)) continue;
        if (!filter(fiber.ctx, name2)) continue;
        hasUpdate = true;
        fiber._checkImpl(name2);
      }
      if (!hasUpdate) continue;
      fiber._refresh();
    }
    for (const name2 of names) {
      const self = Object.create(this.ctx);
      self[symbols.filter] = (target) => filter(target, name2);
      this.ctx.events.emit(self, "internal/service", name2, this._getImpl(name2, false)?.value);
    }
  }
  /**
  * Define a computed context property backed by get/set hooks.
  *
  * @param name — the context property name.
  * @param options — the `get` hook and optional `set` hook.
  * @returns a disposer that removes the accessor.
  */
  accessor(name2, options) {
    return this.ctx.fiber.effect(() => {
      if (name2 in this.props) throw new Error(`property "${name2}" is already declared as ${this.props[name2].type}`);
      this.props[name2] = {
        type: "accessor",
        ...options
      };
      return () => delete this.props[name2];
    }, `ctx.accessor(${JSON.stringify(name2)})`);
  }
  /**
  * Expose selected members of a service directly on `ctx`.
  *
  * See the `ctx.mixin()` overload above for the full contract.
  *
  * @param source — a context property name or a source object.
  * @param mixins — keys to forward, or a source-key → ctx-key map.
  * @returns a disposer that removes all created accessors.
  */
  mixin(source, mixins) {
    const self = this;
    return this.ctx.fiber.effect(function* () {
      const entries = Array.isArray(mixins) ? mixins.map((key) => [key, key]) : Object.entries(mixins);
      const getTarget = (ctx, error) => {
        return ctx[source];
      };
      for (const [key, value] of entries) yield self.accessor(value, {
        get(receiver, error) {
          const service = getTarget(this, error);
          if (isNullable(service)) return service;
          const mixin = receiver ? withProps(receiver, service) : service;
          const value2 = Reflect.get(service, key, mixin);
          if (typeof value2 !== "function") return value2;
          return value2.bind(mixin ?? service);
        },
        set(value2, receiver, error) {
          const service = getTarget(this, error);
          const mixin = receiver ? withProps(receiver, service) : service;
          return Reflect.set(service, key, value2, mixin);
        }
      });
    }, `ctx.mixin(${JSON.stringify(source)})`);
  }
  /**
  * Attach this context's tracing wrapper to a value.
  *
  * @param value — the value to wrap.
  * @returns the traceable wrapper (or the value itself when not applicable).
  */
  trace(value) {
    return getTraceable(this.ctx, value);
  }
  /**
  * Wrap a callback so calls trace `this` and arguments to this context.
  *
  * @param callback — the function to wrap.
  * @returns a proxy delegating to `callback` with traced values.
  */
  bind(callback) {
    return new Proxy(callback, {
      apply: (target, thisArg, args) => {
        return Reflect.apply(target, this.trace(thisArg), args.map((arg) => this.trace(arg)));
      },
      construct: (target, args, newTarget) => {
        return Reflect.construct(target, args.map((arg) => this.trace(arg)), newTarget);
      }
    });
  }
};
var Service = class Service2 {
  ctx;
  /** Symbol key of an instance method run after construction (class plugins). */
  static init = symbols.init;
  /** Symbol key of the availability predicate passed to `ctx.provide()`. */
  static check = symbols.check;
  /** Symbol key of the call body making a service callable (e.g. `ctx.logger()`). */
  static invoke = symbols.invoke;
  /** Symbol key of the phantom intercept-metadata type parameter. */
  static metadata = symbols.metadata;
  /** Symbol key of the helper deriving an extended service instance. */
  static extend = symbols.extend;
  /** Symbol key of the tracker metadata used for context tracing. */
  static tracker = symbols.tracker;
  /** Symbol key of the intercept-metadata merge hook below. */
  static mergeIntercept = symbols.mergeIntercept;
  /** Symbol key of the intercept-metadata resolution helper below. */
  static resolveIntercept = symbols.resolveIntercept;
  /** The service name this instance is registered under. */
  name;
  /**
  * Register this instance as `name` in the current context.
  *
  * Calls `ctx.reflect.provide(name, this, this[Service.check])`, so the
  * service is unregistered automatically when the owning fiber unloads.
  * Services with a `[Service.invoke]` body return a callable instance.
  *
  * @param ctx — the context to register in (stored as `this.ctx`).
  * @param name — the service name; defaults to the static `provide` field.
  */
  constructor(ctx, name2) {
    this.ctx = ctx;
    name2 ??= this.constructor["provide"];
    let self = this;
    const tracker = {
      associate: name2,
      property: "ctx"
    };
    if (self[symbols.invoke]) self = createCallable(name2, joinPrototype(Object.getPrototypeOf(this), Function.prototype), tracker);
    self.ctx = ctx;
    self.name = name2;
    defineProperty(self, symbols.tracker, tracker);
    self.ctx.reflect.provide(name2, self, this[symbols.check]);
    return self;
  }
  [symbols.filter](ctx) {
    return ctx[symbols.isolate][this.name] === this.ctx[symbols.isolate][this.name];
  }
  [symbols.extend](props) {
    let self;
    if (this[Service2.invoke]) self = createCallable(this.name, this, this[symbols.tracker]);
    else self = Object.create(this);
    return Object.assign(self, props);
  }
  /**
  * Merge intercept metadata values, lowest precedence first.
  *
  * Override to customize merging; the default is a shallow `Object.assign`.
  *
  * @param values — the metadata values in increasing precedence.
  * @returns the merged metadata.
  */
  [symbols.mergeIntercept](...values) {
    return Object.assign({}, ...values);
  }
  /**
  * Resolve the intercept metadata visible to the current caller.
  *
  * The metadata injected by the fiber that admits the access applies first,
  * then intercepts added by ancestor contexts, closest to the root first.
  * The values are combined with `[Service.mergeIntercept]`.
  *
  * @returns the merged metadata.
  */
  [symbols.resolveIntercept]() {
    const values = [];
    let intercept = this.ctx[Context.intercept];
    while (this.name in intercept) {
      if (Object.hasOwn(intercept, this.name)) values.unshift(intercept[this.name]);
      intercept = Object.getPrototypeOf(intercept);
    }
    const value = locate(this[symbols.caller] ?? this.ctx, this.name)?.fiber?.inject[this.name];
    if (!isNullable(value)) values.unshift(value);
    return (this[symbols.mergeIntercept] ?? Service2.prototype[symbols.mergeIntercept]).apply(this, values);
  }
  static [Symbol.hasInstance](instance) {
    if (!instance) return false;
    let constructor = instance.constructor;
    while (constructor) {
      constructor = constructor.prototype?.constructor;
      if (constructor === this) return true;
      constructor &&= Object.getPrototypeOf(constructor);
    }
    return false;
  }
};
var defaultFormatters = {
  s: (value) => String(value),
  d: (value) => Math.trunc(Number(value)),
  i: (value) => Math.trunc(Number(value)),
  f: (value) => Number(value),
  o: (value) => JSON.stringify(value),
  O: (value) => JSON.stringify(value),
  c: () => "",
  C: (value, exporter, message) => {
    return Logger.color(exporter, Logger.code(message.name, exporter.colors), value);
  }
};
function isAggregateError(error) {
  return error instanceof Error && Array.isArray(error["errors"]);
}
var Logger = class {
  service;
  static color(exporter, code, value, decoration = "") {
    if (!exporter.colors) return "" + value;
    return `\x1B[3${code < 8 ? code : "8;5;" + code}${exporter.colors >= 2 ? decoration : ""}m${value}\x1B[0m`;
  }
  static code(name2, level) {
    let hash = 0;
    for (let i = 0; i < name2.length; i++) {
      hash = (hash << 3) - hash + name2.charCodeAt(i) + 13;
      hash |= 0;
    }
    const colors = !level ? [] : level >= 2 ? c256 : c16;
    return colors[Math.abs(hash) % colors.length];
  }
  static format(exporter, message) {
    const args = message.args.slice();
    if (args[0] instanceof Error) {
      args[0] = args[0].stack || args[0].message;
      args.unshift("%s");
    } else if (typeof args[0] !== "string") args.unshift("%o");
    let format = args.shift();
    format = format.replace(/%([a-zA-Z%])/g, (match, char) => {
      if (match === "%%") return "%";
      const formatter = exporter.formatters?.[char] ?? defaultFormatters[char];
      if (typeof formatter === "function") return formatter(args.shift(), exporter, message);
      return match;
    });
    const oFormatter = exporter.formatters?.o ?? defaultFormatters.o;
    for (let arg of args) {
      if (typeof arg === "object" && arg) arg = oFormatter(arg, exporter, message);
      format += " " + arg;
    }
    const { maxLength = 10240 } = exporter;
    return format.split(/\r?\n/g).map((line) => {
      return line.slice(0, maxLength) + (line.length > maxLength ? "..." : "");
    }).join("\n");
  }
  constructor(options, service) {
    this.service = service;
    Object.assign(this, options);
    this.error = this._method("error", 0);
    this.info = this._method("info", 2);
    this.warn = this._method("warn", 1);
    this.debug = this._method("debug", 3);
  }
  _method(type, level) {
    return (...args) => {
      if (args.length === 1 && args[0] instanceof Error) {
        if (args[0].cause) this[type](args[0].cause);
        else if (isAggregateError(args[0]) && args[0].errors.length) {
          args[0].errors.forEach((error) => this[type](error));
          return;
        }
      }
      const sn = ++this.service._snMessage;
      const ts = Date.now();
      for (const exporter of this.service.exporters.values()) {
        if ((exporter.levels?.[this.name] ?? exporter.levels?.default ?? this.level ?? 2) < level) continue;
        const message = {
          sn,
          ts,
          type,
          level,
          name: this.name,
          ...this.meta,
          args
        };
        exporter.export(message);
      }
    };
  }
};
var c16 = [
  6,
  2,
  3,
  4,
  5,
  1
];
var c256 = [
  20,
  21,
  26,
  27,
  32,
  33,
  38,
  39,
  40,
  41,
  42,
  43,
  44,
  45,
  56,
  57,
  62,
  63,
  68,
  69,
  74,
  75,
  76,
  77,
  78,
  79,
  80,
  81,
  92,
  93,
  98,
  99,
  112,
  113,
  129,
  134,
  135,
  148,
  149,
  160,
  161,
  162,
  163,
  164,
  165,
  166,
  167,
  168,
  169,
  170,
  171,
  172,
  173,
  178,
  179,
  184,
  185,
  196,
  197,
  198,
  199,
  200,
  201,
  202,
  203,
  204,
  205,
  206,
  207,
  208,
  209,
  214,
  215,
  220,
  221
];
var LoggerService = class LoggerService2 {
  bufferSize = 1e3;
  buffer = [];
  ctx;
  _snMessage = 0;
  _snExporter = 0;
  exporters = /* @__PURE__ */ new Map();
  constructor(ctx) {
    const tracker = {
      property: "ctx",
      noShadow: true
    };
    const self = createCallable("logger", joinPrototype(Object.getPrototypeOf(this), Function.prototype), tracker);
    Object.assign(self, this);
    self.ctx = ctx;
    defineProperty(self, symbols.tracker, tracker);
    self.exporter({
      colors: 3,
      export: (message) => {
        self.buffer.push(message);
        const overflow = self.buffer.length - self.bufferSize;
        if (overflow === 1) self.buffer.shift();
        else if (overflow > 1) self.buffer.splice(0, overflow);
      }
    });
    return self;
  }
  /**
  * Register an exporter and dispose it with the current fiber.
  *
  * @param exporter — the sink that receives structured log messages.
  * @returns a disposer that removes the exporter.
  */
  exporter(exporter) {
    return this.ctx.effect(() => {
      const id = ++this._snExporter;
      this.exporters.set(id, exporter);
      return () => this.exporters.delete(id);
    }, "ctx.logger.exporter()");
  }
  [symbols.invoke](name2) {
    const caller = this[symbols.caller];
    const config = Service.prototype[Service.resolveIntercept].call(this);
    const fiber = (caller ?? this.ctx).fiber;
    name2 ??= config.name;
    name2 ??= hyphenate(fiber.name);
    return new Logger({
      name: name2,
      level: config.level,
      meta: { fiber: new WeakRef(fiber) }
    }, this);
  }
  static {
    for (const type of [
      "error",
      "info",
      "warn",
      "debug"
    ]) LoggerService2.prototype[type] = function(...args) {
      return this()[type](...args);
    };
  }
};
function isApplicable(object) {
  return object && typeof object === "object" && typeof object.apply === "function";
}
function Inject(name2, config) {
  return function(value, decorator) {
    if (decorator.kind === "class") {
      if (!Object.hasOwn(value, "inject")) {
        defineProperty(value, "inject", Object.create(Object.getPrototypeOf(value).inject ?? null));
        defineProperty(value.inject, symbols.checkProto, true);
      }
      value.inject[name2] = config;
    } else if (decorator.kind === "method") {
      const inject2 = (value[symbols.decorator] ??= {}).inject ??= /* @__PURE__ */ Object.create(null);
      inject2[name2] = config;
      decorator.addInitializer(function() {
        const property2 = this[symbols.tracker]?.property;
        (this[symbols.initHooks] ??= []).push(() => {
          this.ctx.inject(inject2, (ctx) => {
            return value.call(property2 ? withProps(this, { [property2]: ctx }) : this);
          });
        });
      });
    } else throw new Error("@Inject() can only be used on class or class methods");
  };
}
(function(Inject2) {
  function resolve2(inject2, result = /* @__PURE__ */ Object.create(null)) {
    if (!inject2) return result;
    if (Array.isArray(inject2)) for (const name2 of inject2) result[name2] = null;
    else if (Reflect.has(inject2, symbols.checkProto)) {
      Object.assign(result, resolve2(Object.getPrototypeOf(inject2)));
      for (const name2 of Object.keys(inject2)) result[name2] = inject2[name2] ?? null;
    } else for (const name2 of Object.keys(inject2)) result[name2] = inject2[name2] ?? null;
    return result;
  }
  Inject2.resolve = resolve2;
})(Inject || (Inject = {}));
var RegistryService = class {
  ctx;
  _counter = 0;
  _internal = /* @__PURE__ */ new Map();
  constructor(ctx) {
    this.ctx = ctx;
    defineProperty(this, symbols.tracker, {
      property: "ctx",
      noShadow: true
    });
  }
  /** Allocate the next fiber uid (increments on every read). */
  get counter() {
    return ++this._counter;
  }
  /** Number of registered plugin runtimes. */
  get size() {
    return this._internal.size;
  }
  /**
  * Resolve a supported plugin shape to its executable callback.
  *
  * @param plugin — a function, class, or `{ apply }` object plugin.
  * @returns the callback identifying the plugin, or `undefined` if invalid.
  */
  resolve(plugin) {
    try {
      if (typeof plugin === "function") return plugin;
      if (isApplicable(plugin)) return plugin.apply;
    } catch {
    }
  }
  /**
  * Look up the runtime record for a plugin.
  *
  * @param plugin — any supported plugin shape.
  * @returns the runtime, or `undefined` when the plugin is not registered.
  */
  get(plugin) {
    const key = this.resolve(plugin);
    return key && this._internal.get(key);
  }
  /**
  * Check whether a plugin has a registered runtime.
  *
  * @param plugin — any supported plugin shape.
  * @returns `true` when at least one fiber of the plugin exists.
  */
  has(plugin) {
    const key = this.resolve(plugin);
    return !!key && this._internal.has(key);
  }
  /**
  * Dispose every running fiber for a plugin and remove its runtime record.
  *
  * @param plugin — any supported plugin shape.
  * @returns the removed runtime, or `undefined` when none was registered.
  */
  delete(plugin) {
    const key = this.resolve(plugin);
    const runtime = key && this._internal.get(key);
    if (!runtime) return;
    this._internal.delete(key);
    for (const fiber of runtime.fibers) fiber.dispose();
    return runtime;
  }
  /** Iterate the registered plugin callbacks. */
  keys() {
    return this._internal.keys();
  }
  /** Iterate the registered plugin runtimes. */
  values() {
    return this._internal.values();
  }
  /** Iterate `[callback, runtime]` pairs. */
  entries() {
    return this._internal.entries();
  }
  /**
  * Visit every registered runtime.
  *
  * @param callback — receives each runtime and its identifying callback.
  */
  forEach(callback) {
    return this._internal.forEach(callback);
  }
  /**
  * Start a callback once the requested dependencies are available.
  *
  * @param inject — required services, as an array or a name → config map.
  * @param callback — plugin body called with `(ctx, config)`.
  * @returns the fiber; awaiting it settles once loading finished.
  */
  inject(inject2, callback) {
    return this.plugin({
      inject: inject2,
      apply: callback,
      name: callback.name
    });
  }
  /**
  * Start a plugin in the current context and return its fiber.
  *
  * Creates (or reuses) the plugin's runtime record, then starts a new fiber
  * under the current context. Throws if `plugin` is not a supported shape or
  * if the current fiber is already disposed.
  *
  * @param plugin — a function, class, or `{ apply }` object plugin.
  * @param config — the plugin config, validated against its `Config` schema.
  * @param getOuterStack — captures the caller stack for effect diagnostics.
  * @returns the fiber; awaiting it settles once loading finished.
  */
  plugin(plugin, config, getOuterStack = buildOuterStack()) {
    const callback = this.resolve(plugin);
    if (!callback) throw new Error('invalid plugin, expect function or object with an "apply" method, received ' + typeof plugin);
    this.ctx.fiber.assertActive();
    let runtime = this._internal.get(callback);
    if (!runtime) {
      let name2 = plugin.name;
      if (name2 === "apply") name2 = void 0;
      runtime = {
        name: name2,
        callback,
        fibers: new DisposableList(),
        Config: plugin.Config
      };
      this._internal.set(callback, runtime);
    }
    const fiber = new Fiber(this.ctx, config, Inject.resolve(plugin.inject), runtime, getOuterStack);
    const wrapped = Object.create(fiber);
    wrapped.then = (onFulfilled, onRejected) => {
      return fiber.await().then(onFulfilled, onRejected);
    };
    return wrapped;
  }
};
var Context = class Context2 {
  /** Symbol key of the root context: `ctx[Context.root]` is the application's root context, shared by every child context. */
  static root = symbols.root;
  /** Symbol key under which a disposer exposes its {@link EffectMeta} diagnostics tree. */
  static effect = symbols.effect;
  /** Symbol key for a context's listener filter, consulted on every event dispatch. */
  static filter = symbols.filter;
  /** Symbol key of the isolation map: `ctx[Context.isolate]` maps each service name to its scope label. */
  static isolate = symbols.isolate;
  /** Symbol key of the intercept map: `ctx[Context.intercept]` maps each service name to its intercept metadata. */
  static intercept = symbols.intercept;
  /**
  * Returns true for Cordis context proxies and context prototypes.
  *
  * Works across realms and across multiple copies of cordis, because the
  * brand is keyed by a global symbol rather than by `instanceof`.
  *
  * @param value — the value to test.
  * @returns `true` if `value` is a Cordis context, narrowing its type.
  */
  static is(value) {
    return !!value?.[Context2.is];
  }
  static {
    Context2.is[Symbol.toPrimitive] = () => /* @__PURE__ */ Symbol.for("cordis.is");
    Context2.prototype[Context2.is] = true;
  }
  /** Create the root context and install the built-in services. */
  constructor() {
    this[symbols.isolate] = /* @__PURE__ */ Object.create(null);
    this[symbols.intercept] = /* @__PURE__ */ Object.create(null);
    const self = new Proxy(this, ReflectService.handler);
    this[symbols.root] = self;
    this.baseUrl = void 0;
    this.fiber = new Fiber(self, {}, /* @__PURE__ */ Object.create(null), null, () => []);
    this.reflect = new ReflectService(self);
    this.registry = new RegistryService(self);
    this.events = new EventsService(self);
    this.logger = new LoggerService(self);
    this.fiber._disposables.clear();
    return self;
  }
  [/* @__PURE__ */ Symbol.for("nodejs.util.inspect.custom")]() {
    return `Context <${this.fiber.name}>`;
  }
  /**
  * Create a child context with extra metadata on top of the current scope.
  *
  * The child prototypally inherits every property of this context; own
  * properties of `meta` shadow the inherited ones. The parent is not mutated.
  *
  * @param meta — own properties (including symbol keys) to define on the child.
  * @returns a child context inheriting from this one.
  */
  extend(meta = {}) {
    const shadow = Reflect.getOwnPropertyDescriptor(this, symbols.shadow)?.value;
    const self = Object.create(getTraceable(this, this));
    for (const prop of Reflect.ownKeys(meta)) Object.defineProperty(self, prop, Reflect.getOwnPropertyDescriptor(meta, prop));
    if (!shadow) return self;
    return Object.assign(Object.create(self), { [symbols.shadow]: shadow });
  }
  /**
  * Create a child context with an independent service scope for `name`.
  *
  * Below the returned context, reads and writes of the service `name`
  * resolve against the new label instead of the parent's, so a different
  * implementation can be provided without affecting the parent scope.
  * Passing the same `label` to two `isolate()` calls joins their scopes.
  * The returned context and plugins started below it never fall back to the
  * enclosing plugin's injected `name`, even when `label` equals the parent's
  * label; until a provider in the new scope supplies `name`, reading it throws.
  *
  * @param name — the service name to isolate.
  * @param label — scope label to join; defaults to a fresh unique symbol.
  * @returns a child context whose `name` service resolves in the new scope.
  */
  isolate(name2, label) {
    const shadow = Object.create(this[symbols.isolate]);
    shadow[name2] = label ?? Symbol(name2);
    return this.extend({ [symbols.isolate]: shadow });
  }
  intercept(name2, config) {
    const intercept = Object.create(this[symbols.intercept]);
    intercept[name2] = config;
    return this.extend({ [symbols.intercept]: intercept });
  }
};

// node_modules/@deepseek-ai/dsh-scope/lib/index.js
var NamedEntries = class {
  duplicateError;
  data = /* @__PURE__ */ new Map();
  constructor(duplicateError) {
    this.duplicateError = duplicateError;
  }
  /**
  * Insert one unique name.
  * @param name - name unique within this table.
  * @param value - borrowed value to retain.
  * @returns an idempotent undo that removes only this insertion.
  */
  insert(name2, value) {
    const data = this.data;
    if (data.has(name2)) throw this.duplicateError(name2);
    data.set(name2, value);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      data.delete(name2);
      if (data.size === 0 && this.data === data) this.data = /* @__PURE__ */ new Map();
    };
  }
  /**
  * Read one named value.
  * @param name - name to resolve.
  * @returns the retained value, or `undefined` when absent.
  */
  get(name2) {
    return this.data.get(name2);
  }
  /**
  * Test one name for membership.
  * @param name - name to test.
  * @returns whether the table contains that name.
  */
  has(name2) {
    return this.data.has(name2);
  }
  /**
  * Iterate live names in insertion order.
  * @returns the native live key iterator.
  */
  keys() {
    return this.data.keys();
  }
  /**
  * Iterate live entries in insertion order.
  * @returns the native live entry iterator.
  */
  entries() {
    return this.data.entries();
  }
  /**
  * Iterate live values in insertion order.
  * @returns the native live value iterator.
  */
  values() {
    return this.data.values();
  }
  /**
  * Test whether this table has no entries.
  * @returns whether the table is empty.
  */
  isEmpty() {
    return this.data.size === 0;
  }
};
var AnonymousEntries = class {
  data = /* @__PURE__ */ new Map();
  /**
  * Append one independently owned value.
  * @param value - borrowed value to retain.
  * @returns an idempotent undo for this exact append.
  */
  append(value) {
    const data = this.data;
    const key = /* @__PURE__ */ Symbol();
    data.set(key, value);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      data.delete(key);
      if (data.size === 0 && this.data === data) this.data = /* @__PURE__ */ new Map();
    };
  }
  /**
  * Iterate live values in insertion order.
  * @returns the native live value iterator.
  */
  values() {
    return this.data.values();
  }
  /**
  * Test whether this table has no entries.
  * @returns whether the table is empty.
  */
  isEmpty() {
    return this.data.size === 0;
  }
};
var ScopedLayers = class {
  createLayer;
  onChange;
  /** The eagerly constructed context-global layer. */
  global;
  scoped = /* @__PURE__ */ new Map();
  constructor(createLayer, onChange) {
    this.createLayer = createLayer;
    this.onChange = onChange;
    this.global = createLayer(void 0);
  }
  /**
  * Read an existing exact-scope overlay. Deliberately chain-blind: callers
  * addressing one scope's OWN contributions (its restrictions, its guards)
  * must not silently pick up an ancestor's — use {@link chainLayers} where
  * inheritance is the point.
  * @param scope - exact scope key; `undefined` denotes no overlay.
  * @returns the existing scoped layer, or `undefined` without creating one.
  */
  peek(scope) {
    if (scope === void 0) return void 0;
    return this.scoped.get(scope);
  }
  /**
  * Existing overlays along the scope's parent chain ({@link scopeChainOf}),
  * farthest ancestor first and the exact scope last, so a caller layering
  * them in order gives the nearest scope the final word.
  * @param scope - viewing scope, or `undefined` for no overlays.
  * @returns the existing layers, nearest last; absent overlays are skipped.
  */
  chainLayers(scope) {
    const layers = [];
    for (const key of scopeChainOf(scope).reverse()) {
      const layer = this.scoped.get(key);
      if (layer !== void 0) layers.push(layer);
    }
    return layers;
  }
  /**
  * Materialize global named entries followed by scope-chain shadows,
  * farthest ancestor first, so the nearest scope's entry wins a name.
  * @param scope - viewing scope, or `undefined` for the global view.
  * @param pick - select the named table from a layer.
  * @returns an insertion-ordered effective map.
  */
  merge(scope, pick2) {
    const merged = new Map(pick2(this.global).entries());
    for (const layer of this.chainLayers(scope)) for (const [name2, value] of pick2(layer).entries()) merged.set(name2, value);
    return merged;
  }
  /**
  * Attach one synchronous layer mutation to its registration context.
  * @param ctx - context that determines both scope visibility and effect ownership.
  * @param action - atomic mutation returning its synchronous undo.
  * @param options - Cordis effect label and optional change notification.
  * @returns the exact disposer returned by `ctx.effect()`.
  */
  effect(ctx, action, options) {
    const scope = scopeOf(ctx);
    const notify = options.notify ?? true;
    return ctx.effect(function* () {
      let layer;
      let created = false;
      if (scope === void 0) layer = this.global;
      else {
        const existing = this.scoped.get(scope);
        if (existing === void 0) {
          layer = this.createLayer(scope);
          this.scoped.set(scope, layer);
          created = true;
        } else layer = existing;
      }
      let undo;
      try {
        undo = action(layer);
      } catch (error) {
        if (scope !== void 0 && created && layer.isEmpty()) this.scoped.delete(scope);
        throw error;
      }
      yield () => {
        undo();
        if (scope !== void 0 && layer.isEmpty()) this.scoped.delete(scope);
        if (notify) this.onChange();
      };
      if (notify) this.onChange();
    }.bind(this), options.label);
  }
};
var kScope = /* @__PURE__ */ Symbol("dsh.scope");
var carrierKeys = /* @__PURE__ */ new WeakMap();
var scopeParents = /* @__PURE__ */ new WeakMap();
function scopeChainOf(key) {
  const chain = [];
  for (let cursor = key; cursor !== void 0; cursor = scopeParents.get(cursor)) chain.push(cursor);
  return chain;
}
function scopeOf(ctx) {
  return ctx[kScope];
}
function scopeTarget(base, key) {
  const baseFilter = base[Context.filter];
  const carrier = { [Context.filter](ctx) {
    if (baseFilter !== void 0 && !baseFilter.call(base, ctx)) return false;
    const tag = scopeOf(ctx);
    if (tag === void 0) return true;
    for (let cursor = key; cursor !== void 0; cursor = scopeParents.get(cursor)) if (cursor === tag) return true;
    return false;
  } };
  carrierKeys.set(carrier, key);
  return carrier;
}

// node_modules/@deepseek-ai/dsh-llm/lib/index.js
import { createRequire } from "node:module";

// node_modules/@deepseek-ai/dsh-error/lib/index.js
var HarnessError = class extends Error {
  /** Stable machine-routable failure class (e.g. `RATE_LIMIT`); route on this, never by parsing `message`. */
  code;
  constructor(message, code, options) {
    super(message, options);
    this.code = code;
    this.name = new.target.name;
  }
};

// node_modules/@deepseek-ai/dsh-util-values/lib/index.js
var SIMPLE_ESCAPES = {
  '"': '"',
  "\\": "\\",
  "/": "/",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "	"
};
var CONTENT_ESCAPE = /[\\\u0000-\u001f]/u;
function isWhitespace(c) {
  return c === " " || c === "\n" || c === "\r" || c === "	";
}
function isHex(c) {
  return c >= "0" && c <= "9" || c >= "a" && c <= "f" || c >= "A" && c <= "F";
}
var PartialArguments = class PartialArguments2 {
  /** The view of a call with no arguments available. */
  static EMPTY = PartialArguments2.fromObject({});
  /**
  * View finished argument text without scanning it until a reader asks.
  * @param text - the complete argument JSON text.
  * @returns a sealed view.
  */
  static fromText(text2) {
    const view = new PartialArguments2();
    view.append(text2);
    view.sealed = true;
    return view;
  }
  /**
  * View an already parsed argument payload, such as a PTC dispatch object.
  * @param value - the parsed argument value.
  * @returns a sealed view; a non-object payload has no fields.
  */
  static fromObject(value) {
    const view = new PartialArguments2();
    view.object = typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
    view.sealed = true;
    return view;
  }
  /**
  * The source: text so far or a parsed object, plus whether it can still grow.
  * These are the only enumerable fields, so two views over the same source
  * compare equal structurally however far each has been read.
  */
  chunks = [];
  object;
  sealed = false;
  #ends = [];
  #size = 0;
  #consumed = 0;
  #mode = "root";
  #escape = false;
  #keyStart = 0;
  #keyEscaped = false;
  #key = "";
  #current = null;
  #nestedEnds = [];
  #nestedInString = false;
  #invalidAt;
  #invalidValue = false;
  #entries = /* @__PURE__ */ new Map();
  #order = [];
  #reads = /* @__PURE__ */ new Map();
  /** Whether this view rejects further appends; does not scan text or register reads. */
  get isSealed() {
    return this.sealed;
  }
  /** Whether indexing or a content read found invalid JSON; unread value contents are not validated. */
  get invalid() {
    this.scan();
    return this.#mode === "invalid" || this.#invalidValue;
  }
  /**
  * Retain streamed argument text without scanning or comparing observed answers.
  * @param fragment - the text following every fragment appended before.
  */
  append(fragment) {
    if (this.sealed) throw new Error("PartialArguments: cannot append to a sealed view");
    if (fragment.length === 0) return;
    this.chunks.push(fragment);
    this.#size += fragment.length;
    this.#ends.push(this.#size);
  }
  /**
  * Reconcile a streamed prefix with authoritative complete text without joining the fragments.
  * @param text - the final argument text, which replaces missing or conflicting deltas.
  * @returns this view sealed with its caches retained when every character matches; otherwise a new sealed view.
  */
  settle(text2) {
    if (this.object !== void 0 || text2.length !== this.#size) return PartialArguments2.fromText(text2);
    let offset = 0;
    for (const chunk of this.chunks) {
      if (!text2.startsWith(chunk, offset)) return PartialArguments2.fromText(text2);
      offset += chunk.length;
    }
    this.chunks = text2.length === 0 ? [] : [text2];
    this.#ends = text2.length === 0 ? [] : [text2.length];
    this.sealed = true;
    return this;
  }
  /**
  * Compare observed answers and advance their publication baseline. Unread views remain unscanned.
  * @returns whether any observed answer changed since its first read or the preceding refresh.
  */
  refresh() {
    if (this.#reads.size === 0) return false;
    this.scan();
    let changed = false;
    let completions = false;
    for (const read of this.#reads.values()) {
      if (read.completion) {
        completions = true;
        continue;
      }
      changed = this.refreshRead(read) || changed;
    }
    if (completions) {
      for (const read of this.#reads.values()) if (read.completion) changed = this.refreshRead(read) || changed;
    }
    if (this.sealed) this.#reads.clear();
    return changed;
  }
  refreshRead(read) {
    const now = read.answer();
    if (Object.is(now, read.last)) return false;
    read.last = now;
    return true;
  }
  /**
  * Check whether no further fields can arrive.
  * @returns whether the outer object closed, indexing failed, or the view is sealed; unread values are not validated.
  */
  closed() {
    return this.remember("closed", "", () => this.closedNow());
  }
  /**
  * List discovered fields in first-appearance order.
  * @returns top-level keys seen so far, in first-appearance order.
  */
  keys() {
    return this.remember("keys", "", () => this.keysNow(), (keys) => keys.length);
  }
  /**
  * Check whether a top-level field has appeared.
  * @param key - argument name.
  * @returns whether the field has appeared (a string opened or another value began).
  */
  has(key) {
    return this.remember("has", key, () => this.hasNow(key));
  }
  /**
  * Check whether a field's closing delimiter has arrived, without validating its contents.
  * @param key - argument name.
  * @returns whether its delimiter arrived and no content reader has reported an error for this value.
  */
  complete(key) {
    return this.remember("complete", key, () => this.completeNow(key));
  }
  /**
  * Read string length without materializing its text.
  * @param key - argument name.
  * @param options - change granularity for a streaming string.
  * @returns decoded UTF-16 length of the string field so far; undefined when absent or not a string.
  */
  stringLength(key, options) {
    const step = Math.max(1, Math.floor(options?.step ?? 1));
    const offset = options?.offset ?? 0;
    return this.remember(`length:${step}:${offset}`, key, () => this.lengthNow(key), (length) => length === void 0 ? void 0 : Math.ceil((length + offset) / step));
  }
  /**
  * Check a string against a decoded UTF-16 length limit without materializing it.
  * @param key - argument name.
  * @param maxLength - decoded UTF-16 limit, floored to at least zero.
  * @returns whether the string is longer than the limit; false when absent or not a string.
  */
  stringExceeds(key, maxLength) {
    const limit = Math.max(0, Math.floor(maxLength));
    return this.remember(`exceeds:${limit}`, key, () => (this.lengthNow(key, limit + 1) ?? 0) > limit);
  }
  /**
  * Read a decoded string, including a streaming prefix.
  * @param key - argument name.
  * @returns the string field's decoded text so far; undefined when absent or not a string.
  */
  text(key) {
    return this.remember("text", key, () => this.textNow(key));
  }
  /**
  * Read at most the first decoded UTF-16 units of a string.
  * @param key - argument name.
  * @param maxLength - maximum decoded UTF-16 length, floored to at least one.
  * @returns the bounded string prefix; undefined when absent or not a string.
  */
  textPrefix(key, maxLength) {
    const limit = Math.max(1, Math.floor(maxLength));
    return this.remember(`prefix:${limit}`, key, () => this.textPrefixNow(key, limit));
  }
  /**
  * Read a completed non-string argument.
  * @param key - argument name.
  * @returns the parsed non-string value once it closed; undefined while open, absent, or a string.
  */
  value(key) {
    return this.remember("value", key, () => this.valueNow(key));
  }
  /** Answer a question and, on a streaming view, remember it for change detection. */
  remember(kind, key, read, comparison) {
    this.scan();
    const result = read();
    if (!this.sealed) {
      const id = `${kind}/${key}`;
      if (!this.#reads.has(id)) this.#reads.set(id, {
        completion: kind === "complete",
        answer: comparison === void 0 ? read : () => comparison(read()),
        last: comparison === void 0 ? result : comparison(result)
      });
    }
    return result;
  }
  closedNow() {
    return this.sealed || this.#mode === "closed" || this.#mode === "invalid";
  }
  keysNow() {
    return this.object === void 0 ? this.#order : Object.keys(this.object);
  }
  hasNow(key) {
    return this.object === void 0 ? this.#entries.has(key) : Object.hasOwn(this.object, key);
  }
  completeNow(key) {
    if (this.object !== void 0) return Object.hasOwn(this.object, key);
    const entry = this.#entries.get(key);
    return entry !== void 0 && entry.end >= 0 && (entry.kind === "string" ? entry.invalidAt === void 0 : !entry.invalid);
  }
  lengthNow(key, limit = Number.POSITIVE_INFINITY) {
    if (this.object !== void 0) {
      const field = Object.hasOwn(this.object, key) ? this.object[key] : void 0;
      return typeof field === "string" ? field.length : void 0;
    }
    const entry = this.#entries.get(key);
    if (entry?.kind !== "string") return void 0;
    if (entry.text !== void 0 && entry.text.at === entry.end) return entry.text.length;
    const read = entry.length ??= {
      at: entry.start,
      length: 0,
      text: ""
    };
    this.readString(entry, read, limit, false);
    return read.length;
  }
  textNow(key) {
    if (this.object !== void 0) {
      const field = Object.hasOwn(this.object, key) ? this.object[key] : void 0;
      return typeof field === "string" ? field : void 0;
    }
    const entry = this.#entries.get(key);
    if (entry?.kind !== "string") return void 0;
    if (entry.text === void 0 && entry.end >= 0 && entry.needsDecoding && entry.invalidAt === void 0) {
      let text2;
      try {
        text2 = JSON.parse(`"${this.slice(entry.start, entry.end)}"`);
      } catch (_error) {
      }
      if (text2 !== void 0) entry.text = {
        at: entry.end,
        length: text2.length,
        text: text2
      };
    }
    const read = entry.text ??= {
      at: entry.start,
      length: 0,
      text: ""
    };
    this.readString(entry, read, Number.POSITIVE_INFINITY, true);
    return read.text;
  }
  textPrefixNow(key, maxLength) {
    if (this.object !== void 0) {
      const field = Object.hasOwn(this.object, key) ? this.object[key] : void 0;
      return typeof field === "string" ? field.slice(0, maxLength) : void 0;
    }
    const entry = this.#entries.get(key);
    if (entry?.kind !== "string") return void 0;
    const prefixes = entry.prefixes ??= /* @__PURE__ */ new Map();
    let read = prefixes.get(maxLength);
    if (read === void 0) {
      read = {
        at: entry.start,
        length: 0,
        text: ""
      };
      prefixes.set(maxLength, read);
    }
    this.readString(entry, read, maxLength, true);
    return read.text;
  }
  valueNow(key) {
    if (this.object !== void 0) {
      if (!Object.hasOwn(this.object, key)) return void 0;
      const field = this.object[key];
      return typeof field === "string" ? void 0 : field;
    }
    const entry = this.#entries.get(key);
    if (entry?.kind !== "value" || entry.end < 0 || entry.invalid) return void 0;
    if (entry.parsed === void 0) try {
      entry.parsed = JSON.parse(this.slice(entry.start, entry.end));
    } catch (_error) {
      entry.invalid = true;
      this.#invalidValue = true;
    }
    return entry.parsed;
  }
  chunkAt(at) {
    let low = 0;
    let high = this.#ends.length;
    while (low < high) {
      const mid = low + high >>> 1;
      if (this.#ends[mid] <= at) low = mid + 1;
      else high = mid;
    }
    return low;
  }
  /** Materialize only a requested range, never the cumulative source. */
  slice(start, end) {
    if (start >= end) return "";
    const first = this.chunkAt(start);
    const last = this.chunkAt(end - 1);
    const base = first === 0 ? 0 : this.#ends[first - 1];
    if (first === last) return this.chunks[first].slice(start - base, end - base);
    const parts = [this.chunks[first].slice(start - base)];
    for (let i = first + 1; i < last; i++) parts.push(this.chunks[i]);
    parts.push(this.chunks[last].slice(0, end - this.#ends[last - 1]));
    return parts.join("");
  }
  readString(entry, read, limit, materialize) {
    const end = Math.min(entry.end < 0 ? this.#consumed : entry.end, entry.invalidAt ?? Number.POSITIVE_INFINITY, this.#invalidAt ?? Number.POSITIVE_INFINITY);
    if (!entry.needsDecoding) {
      const length = Math.min(end - read.at, limit - read.length);
      if (length <= 0) return;
      if (materialize) read.text += this.slice(read.at, read.at + length);
      read.at += length;
      read.length += length;
      return;
    }
    let chunkIndex = this.chunkAt(read.at);
    while (read.at < end && read.length < limit) {
      const base = chunkIndex === 0 ? 0 : this.#ends[chunkIndex - 1];
      const chunk = this.chunks[chunkIndex];
      const remaining = chunk.slice(read.at - base, Math.min(chunk.length, end - base));
      const boundary = remaining.search(CONTENT_ESCAPE);
      const length = Math.min(boundary < 0 ? remaining.length : boundary, limit - read.length);
      if (length > 0) {
        if (materialize) read.text += remaining.slice(0, length);
        read.at += length;
        read.length += length;
        if (read.at === base + chunk.length) chunkIndex++;
        continue;
      }
      const type = remaining.length > 1 ? remaining[1] : read.at + 1 < end ? this.chunks[chunkIndex + 1][0] : void 0;
      let decoded;
      let width = 2;
      if (remaining[0] === "\\" && type === void 0 && entry.end < 0) return;
      if (remaining[0] === "\\" && type === "u") {
        const hex = this.slice(read.at + 2, Math.min(end, read.at + 6));
        let valid = true;
        for (let i = 0; i < hex.length; i++) if (!isHex(hex[i])) valid = false;
        if (valid) {
          if (hex.length < 4 && entry.end < 0) return;
          if (hex.length === 4) decoded = String.fromCharCode(Number.parseInt(hex, 16));
        }
        width = 6;
      } else if (remaining[0] === "\\" && type !== void 0) decoded = SIMPLE_ESCAPES[type];
      if (decoded === void 0) {
        entry.invalidAt = read.at;
        this.#invalidValue = true;
        return;
      }
      if (materialize) read.text += decoded;
      read.length++;
      read.at += width;
      while (chunkIndex < this.chunks.length && read.at >= this.#ends[chunkIndex]) chunkIndex++;
    }
  }
  /** Locate new field ranges without decoding or parsing their contents. */
  scan() {
    if (this.object !== void 0 || this.#consumed === this.#size) return;
    for (let i = this.chunkAt(this.#consumed); i < this.chunks.length && this.#invalidAt === void 0; i++) {
      const pending = this.chunks[i];
      const base = i === 0 ? 0 : this.#ends[i - 1];
      for (let index = this.#consumed - base; index < pending.length && this.#mode !== "invalid"; index++) {
        if (this.#mode === "string" || this.#mode === "nested" && this.#nestedInString) {
          const end = this.stringBoundary(pending, index);
          this.#consumed += end - index;
          index = end;
          if (index === pending.length) break;
        }
        this.step(pending[index], this.#consumed);
        this.#consumed++;
      }
    }
  }
  /** Only raw quotes and their preceding backslash runs can terminate a string. */
  stringBoundary(fragment, start) {
    let at = start;
    while (true) {
      const quote = fragment.indexOf('"', at);
      const end = quote < 0 ? fragment.length : quote;
      if (this.#mode === "string") {
        const entry = this.#current;
        if (!entry.needsDecoding && CONTENT_ESCAPE.test(fragment.slice(at, end))) entry.needsDecoding = true;
      }
      let slashStart = end;
      while (slashStart > at && fragment[slashStart - 1] === "\\") slashStart--;
      const escaped = (end - slashStart) % 2 === 1 !== (slashStart === at && this.#escape);
      this.#escape = quote < 0 && escaped;
      if (quote < 0 || !escaped) return end;
      at = quote + 1;
    }
  }
  step(c, at) {
    switch (this.#mode) {
      case "root":
        if (isWhitespace(c)) return;
        if (c === "{") {
          this.#mode = "key-or-end";
          return;
        }
        this.fail();
        return;
      case "key-or-end":
        if (isWhitespace(c)) return;
        if (c === "}") {
          this.#mode = "closed";
          return;
        }
        if (c === '"') {
          this.beginKey(at);
          return;
        }
        this.fail();
        return;
      case "key-only":
        if (isWhitespace(c)) return;
        if (c === '"') {
          this.beginKey(at);
          return;
        }
        this.fail();
        return;
      case "key":
        this.stepKey(c, at);
        return;
      case "colon":
        if (isWhitespace(c)) return;
        if (c === ":") {
          this.#mode = "value";
          return;
        }
        this.fail();
        return;
      case "value":
        this.beginValue(c, at);
        return;
      case "string": {
        const entry = this.#current;
        entry.end = at;
        this.#current = null;
        this.#mode = "comma-or-end";
        return;
      }
      case "scalar":
        this.stepScalar(c, at);
        return;
      case "nested":
        this.stepNested(c, at);
        return;
      case "comma-or-end":
        if (isWhitespace(c)) return;
        if (c === ",") {
          this.#mode = "key-only";
          return;
        }
        if (c === "}") {
          this.#mode = "closed";
          return;
        }
        this.fail();
        return;
      case "closed":
        if (isWhitespace(c)) return;
        this.fail();
        return;
      /* v8 ignore next 2 -- scan() stops stepping once the view is invalid. */
      case "invalid":
        return;
      /* v8 ignore next 2 -- Every scanner mode has a handler above. */
      default:
        assertNever(this.#mode);
    }
  }
  fail() {
    this.#invalidAt = this.#consumed;
    this.#mode = "invalid";
    this.#current = null;
  }
  beginKey(at) {
    this.#mode = "key";
    this.#keyStart = at + 1;
    this.#keyEscaped = false;
    this.#escape = false;
  }
  stepKey(c, at) {
    if (c < " ") {
      this.fail();
      return;
    }
    if (this.#escape) {
      this.#escape = false;
      return;
    }
    if (c === "\\") {
      this.#escape = true;
      this.#keyEscaped = true;
      return;
    }
    if (c !== '"') return;
    const raw = this.slice(this.#keyStart, at);
    if (this.#keyEscaped) try {
      this.#key = JSON.parse(`"${raw}"`);
    } catch (_error) {
      this.fail();
      return;
    }
    else this.#key = raw;
    this.#mode = "colon";
  }
  open(entry) {
    if (!this.#entries.has(this.#key)) this.#order.push(this.#key);
    this.#entries.set(this.#key, entry);
    this.#current = entry;
  }
  beginValue(c, at) {
    if (isWhitespace(c)) return;
    if (c === '"') {
      this.open({
        kind: "string",
        start: at + 1,
        end: -1,
        needsDecoding: false,
        invalidAt: void 0,
        length: void 0,
        text: void 0,
        prefixes: void 0
      });
      this.#escape = false;
      this.#mode = "string";
      return;
    }
    if (c === "}" || c === "," || c === ":" || c === "]") {
      this.fail();
      return;
    }
    this.open({
      kind: "value",
      start: at,
      end: -1,
      parsed: void 0,
      invalid: false
    });
    if (c === "{" || c === "[") {
      this.#mode = "nested";
      this.#nestedEnds = [c === "{" ? "}" : "]"];
      this.#nestedInString = false;
      this.#escape = false;
      return;
    }
    this.#mode = "scalar";
  }
  stepScalar(c, at) {
    if (c !== "," && c !== "}" && !isWhitespace(c)) return;
    this.closeValue(at);
    this.#mode = c === "," ? "key-only" : c === "}" ? "closed" : "comma-or-end";
  }
  stepNested(c, at) {
    if (this.#nestedInString) {
      this.#nestedInString = false;
      return;
    }
    if (c === '"') {
      this.#nestedInString = true;
      return;
    }
    if (c === "{" || c === "[") {
      this.#nestedEnds.push(c === "{" ? "}" : "]");
      return;
    }
    if (c === "}" || c === "]") {
      if (this.#nestedEnds.pop() !== c) {
        this.fail();
        return;
      }
      if (this.#nestedEnds.length === 0) {
        this.closeValue(at + 1);
        this.#mode = "comma-or-end";
      }
    }
  }
  closeValue(end) {
    const entry = this.#current;
    entry.end = end;
    this.#current = null;
  }
};
function assertNever(value, context) {
  const rendered = JSON.stringify(value) ?? String(value);
  throw new Error(`unreachable variant${context ? ` in ${context}` : ""}: ${rendered}`);
}
function hasIntrinsicConstructor(prototype, name2) {
  const constructor = Object.getOwnPropertyDescriptor(prototype, "constructor")?.value;
  if (typeof constructor !== "function") return false;
  try {
    return constructor.name === name2 && constructor.prototype === prototype && Function.prototype.toString.call(constructor) === Function.prototype.toString.call(name2 === "Array" ? Array : Object);
  } catch {
    return false;
  }
}
function isIntrinsicObjectPrototype(value) {
  return value === Object.prototype || Object.getPrototypeOf(value) === null && hasIntrinsicConstructor(value, "Object");
}
function hasPlainArrayPrototype(value) {
  const prototype = Object.getPrototypeOf(value);
  if (prototype === Array.prototype) return true;
  if (!Array.isArray(prototype) || !hasIntrinsicConstructor(prototype, "Array")) return false;
  const objectPrototype = Object.getPrototypeOf(prototype);
  return typeof objectPrototype === "object" && objectPrototype !== null && isIntrinsicObjectPrototype(objectPrototype);
}
function hasPlainObjectPrototype(value) {
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || typeof prototype === "object" && isIntrinsicObjectPrototype(prototype);
}
function enumerableStringKeys(value) {
  const keys = Reflect.ownKeys(value);
  if (keys.some((key) => typeof key !== "string" || !Object.prototype.propertyIsEnumerable.call(value, key))) return void 0;
  return keys;
}
function walkJsonValue(value, detach) {
  const ancestors = /* @__PURE__ */ new Set();
  let root;
  let parent;
  const assign = (item) => {
    if (parent === void 0) {
      if (detach) root = item;
    } else if (parent.kind === "array") {
      if (parent.target !== void 0) parent.target[parent.key] = item;
    } else if (parent.target !== void 0) Object.defineProperty(parent.target, parent.key, {
      value: item,
      enumerable: true,
      configurable: true,
      writable: true
    });
  };
  const frames = [];
  let current = value;
  for (; ; ) {
    if (current === null) assign(null);
    else if (typeof current === "boolean" || typeof current === "string") assign(current);
    else if (typeof current === "number") {
      if (!Number.isFinite(current) || Object.is(current, -0)) return void 0;
      assign(current);
    } else {
      if (typeof current !== "object") return void 0;
      if (ancestors.has(current)) return void 0;
      if (Array.isArray(current)) {
        if (!hasPlainArrayPrototype(current)) return void 0;
        const length = current.length;
        if (Reflect.ownKeys(current).length !== length + 1) return void 0;
        const target = detach ? [] : void 0;
        if (target !== void 0) assign(target);
        let indices;
        if (!Number.isInteger(length)) {
          indices = [];
          for (let index = length - 1; index >= 0; index--) indices.push(index);
        }
        frames.push({
          kind: "array",
          source: current,
          length: indices?.length ?? length,
          index: 0,
          key: 0,
          indices,
          target
        });
      } else {
        if (!hasPlainObjectPrototype(current)) return void 0;
        const keys = enumerableStringKeys(current);
        if (keys === void 0) return void 0;
        const target = detach ? {} : void 0;
        if (target !== void 0) assign(target);
        frames.push({
          kind: "object",
          source: current,
          keys,
          index: 0,
          key: "",
          target
        });
      }
      ancestors.add(current);
    }
    for (; ; ) {
      const frame = frames.at(-1);
      if (frame === void 0) return detach ? root : true;
      const length = frame.kind === "array" ? frame.length : frame.keys.length;
      if (frame.index >= length) {
        ancestors.delete(frame.source);
        frames.pop();
        continue;
      }
      const index = frame.index++;
      parent = frame;
      if (frame.kind === "array") {
        const key = frame.indices === void 0 ? index : frame.indices[frame.indices.length - index - 1];
        if (key === void 0) return void 0;
        if (!Object.prototype.hasOwnProperty.call(frame.source, key)) return void 0;
        frame.key = key;
        current = frame.source[key];
      } else {
        const key = frame.keys[index];
        if (key === void 0) return void 0;
        frame.key = key;
        current = frame.source[key];
      }
      break;
    }
  }
}
function snapshotJsonValue(value) {
  return walkJsonValue(value, true);
}
function isJsonValue(value) {
  return walkJsonValue(value, false) === true;
}
function deepFreeze(value) {
  const seen = /* @__PURE__ */ new WeakSet();
  const pending = [{
    kind: "visit",
    node: value
  }];
  while (pending.length > 0) {
    const task = pending.pop();
    if (task === void 0) continue;
    if (task.kind === "property") {
      pending.push({
        kind: "visit",
        node: task.source[task.key]
      });
      continue;
    }
    const node = task.node;
    if (node === null || typeof node !== "object") continue;
    if (node instanceof AbortSignal) continue;
    if (seen.has(node)) continue;
    seen.add(node);
    Object.freeze(node);
    const keys = Object.keys(node);
    for (let index = keys.length - 1; index >= 0; index--) {
      const key = keys[index];
      if (key === void 0) continue;
      pending.push({
        kind: "property",
        source: node,
        key
      });
    }
  }
  return value;
}

// node_modules/@deepseek-ai/dsh-typert-protocol/lib/index.js
var RemoteError = class extends HarnessError {
  code;
  details;
  /** Structural marker: cross-realm/bundle identification never uses instanceof. */
  isDSHRemoteError = true;
  /**
  * @param code - stable failure code declared in {@link RemoteErrorDetailsMap}.
  * @param message - human diagnostic carried across the wire.
  * @param details - structured payload typed by the code.
  * @param options - standard Error options (`cause` survives in-process only).
  */
  constructor(code, message, details, options) {
    super(message, code, options);
    this.code = code;
    this.details = details;
    this.name = "RemoteError";
  }
};
var TYPERT_REMOTE_SEGMENT_PATTERN = /^[A-Za-z0-9_$.-]+$/;
function isTypertRemoteSegment(value) {
  return value !== "." && value !== ".." && TYPERT_REMOTE_SEGMENT_PATTERN.test(value);
}
var REMOTE_METHOD_DESCRIPTOR = "@deepseek-ai/dsh-typert-protocol/remote-methods";
function bindTypertRemote(service, serviceKey, options = {}) {
  validateName("service key", serviceKey);
  const namespace = options.namespace ?? serviceKey;
  validateName("namespace", namespace);
  const ctx = Reflect.get(service, "ctx");
  if (Context.is(ctx)) provideInvocationAccessor(ctx);
  return Object.freeze({
    service,
    serviceKey,
    namespace
  });
}
var TypertRemoteService = class extends Service {
  /** Visible binding consumed by the Gateway's source-mode discovery. */
  typertRemote;
  /**
  * Register the Service and bind the same key to Typert Gateway.
  * @param ctx - owning Cordis Context.
  * @param serviceKey - exact Cordis service key and default wire namespace.
  * @param options - optional wire namespace.
  */
  constructor(ctx, serviceKey, options = {}) {
    super(ctx, serviceKey);
    this.typertRemote = bindTypertRemote(this, this.name, options);
  }
};
function provideInvocationAccessor(ctx) {
  if (Object.hasOwn(ctx[Context.root].reflect.props, "invocation")) return;
  ctx[Context.root].accessor("invocation", { get: () => void 0 });
}
function Remote(methodExportOrOptions, context) {
  if (typeof methodExportOrOptions === "string") {
    validateName("Remote export name", methodExportOrOptions);
    return remoteDecorator({ kind: "direct" }, { exportName: methodExportOrOptions });
  }
  if (typeof methodExportOrOptions === "object") return remoteDecorator({ kind: "direct" }, markerOptions(methodExportOrOptions, REMOTE_OPTION_KEYS, 'Remote options require name, mode: "stream", or resources'));
  if (context === void 0) throw new TypeError("typert-protocol: Remote decorator context is missing");
  addMarkerInitializer(context, { kind: "direct" });
}
var REMOTE_OPTION_KEYS = /* @__PURE__ */ new Set([
  "name",
  "mode",
  "resources"
]);
function markerOptions(options, accepted, requirement) {
  const keys = Reflect.ownKeys(options);
  if (keys.length === 0 || keys.some((key) => typeof key !== "string" || !accepted.has(key)) || Object.hasOwn(options, "mode") && options.mode !== "stream") throw new TypeError(`typert-protocol: ${requirement}`);
  const { mode, name: name2, resources } = options;
  if (name2 !== void 0) validateName("Remote export name", name2);
  return {
    ...mode === void 0 ? {} : { mode },
    ...name2 === void 0 ? {} : { exportName: name2 },
    ...resources === void 0 ? {} : { resources: resourceReaders(resources) }
  };
}
function resourceReaders(resources) {
  const readers = {};
  for (const [kind, reader] of Object.entries(resources)) {
    if (typeof reader !== "function") throw new TypeError(`typert-protocol: Remote resource reader "${kind}" must be a function`);
    readers[kind] = reader;
  }
  if (Object.keys(readers).length === 0) throw new TypeError("typert-protocol: Remote resources require at least one reader");
  return Object.freeze(readers);
}
function remoteDecorator(invocation, options = {}) {
  return function(_method, context) {
    addMarkerInitializer(context, invocation, options);
  };
}
function readRemoteMethodDescriptor(prototype) {
  const property2 = Object.getOwnPropertyDescriptor(prototype, REMOTE_METHOD_DESCRIPTOR);
  if (property2 === void 0) return void 0;
  const descriptor = property2.value;
  if (descriptor === null || typeof descriptor !== "object") throw new TypeError("typert-protocol: Remote method descriptor must be an object");
  const version2 = Reflect.get(descriptor, "version");
  if (version2 !== 1) throw new TypeError(`typert-protocol: unsupported Remote method descriptor version ${String(version2)}`);
  const methods = Reflect.get(descriptor, "methods");
  if (!Array.isArray(methods)) throw new TypeError("typert-protocol: Remote method descriptor methods must be an array");
  return descriptor;
}
function addMarkerInitializer(context, invocation, options = {}) {
  if (context.private || context.static || typeof context.name !== "string") throw new TypeError("typert-protocol: Remote decorators require a public instance method with a string name");
  const method = context.name;
  context.addInitializer(function() {
    const prototype = Object.getPrototypeOf(this);
    if (prototype === null) throw new TypeError(`typert-protocol: cannot mark Remote method "${method}" on an object without a prototype`);
    mark(prototype, method, invocation, options);
  });
}
function mark(prototype, method, invocation, { mode, exportName, resources }) {
  const descriptor = readRemoteMethodDescriptor(prototype);
  const marker = Object.freeze({
    method,
    ...exportName === void 0 || exportName === method ? {} : { exportName },
    ...mode === void 0 ? {} : { mode },
    invocation: Object.freeze(invocation),
    ...resources === void 0 ? {} : { resources }
  });
  const current = descriptor?.methods.find((candidate) => candidate.method === method);
  if (current !== void 0) {
    if (current.exportName === marker.exportName && current.mode === marker.mode && current.resources === marker.resources && sameInvocation(current.invocation, invocation)) return;
    throw new Error(`typert-protocol: Remote method "${method}" has conflicting invocation markers`);
  }
  Object.defineProperty(prototype, REMOTE_METHOD_DESCRIPTOR, {
    configurable: true,
    value: Object.freeze({
      version: 1,
      methods: Object.freeze([...descriptor?.methods ?? [], marker])
    })
  });
}
function sameInvocation(left, right) {
  if (left.kind === "direct") return right.kind === "direct";
  if (right.kind === "direct") return false;
  return left.context === right.context;
}
function validateName(subject, value) {
  if (!isTypertRemoteSegment(value)) throw new TypeError(`typert-protocol: ${subject} must contain only RPC endpoint segment characters`);
}

// node_modules/@deepseek-ai/dsh-util-crypto/lib/index.js
function randomUUID() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes, (byte, index) => {
    return (index === 6 ? byte & 15 | 64 : index === 8 ? byte & 63 | 128 : byte).toString(16).padStart(2, "0");
  }).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// node_modules/@deepseek-ai/dsh-brand/lib/index.js
function brandString(value) {
  return value;
}

// node_modules/@deepseek-ai/schemastery/lib/index.mjs
var kSchema = /* @__PURE__ */ Symbol.for("schemastery");
var kValidationError2 = /* @__PURE__ */ Symbol.for("ValidationError");
globalThis.__schemastery_index__ ??= 0;
globalThis.__schemastery_refs__ = void 0;
var ValidationError3 = class extends TypeError {
  options;
  name = "ValidationError";
  constructor(message, options) {
    let prefix = "$";
    for (const segment of options.path || []) if (typeof segment === "string") prefix += "." + segment;
    else if (typeof segment === "number") prefix += "[" + segment + "]";
    else if (typeof segment === "symbol") prefix += `[Symbol(${segment.toString()})]`;
    if (prefix.startsWith(".")) prefix = prefix.slice(1);
    super((prefix === "$" ? "" : `${prefix} `) + message);
    this.options = options;
  }
  static is(error) {
    return !!error?.[kValidationError2];
  }
};
Object.defineProperty(ValidationError3.prototype, kValidationError2, { value: true });
var Schema = function(options) {
  const schema = function(data, options2 = {}) {
    return Schema.resolve(data, schema, options2)[0];
  };
  if (options.refs) {
    const refs = mapValues(options.refs, (options2) => new Schema(options2));
    const getRef = (uid) => refs[uid];
    for (const key in refs) {
      const options2 = refs[key];
      options2.sKey = getRef(options2.sKey);
      options2.inner = getRef(options2.inner);
      options2.list = options2.list && options2.list.map(getRef);
      options2.dict = options2.dict && mapValues(options2.dict, getRef);
    }
    return refs[options.uid];
  }
  Object.assign(schema, options);
  if (typeof schema.callback === "string") try {
    schema.callback = new Function("return " + schema.callback)();
  } catch {
  }
  Object.defineProperty(schema, "uid", { value: globalThis.__schemastery_index__++ });
  Object.setPrototypeOf(schema, Schema.prototype);
  schema.meta ||= {};
  schema.toString = schema.toString.bind(schema);
  return schema;
};
Schema.prototype = Object.create(Function.prototype);
Schema.prototype[kSchema] = true;
Object.defineProperty(Schema.prototype, "~standard", { get() {
  return {
    version: 1,
    vendor: "schemastery",
    validate: (value) => {
      try {
        return { value: Schema.resolve(value, this, {})[0] };
      } catch (error) {
        if (ValidationError3.is(error)) return { issues: [{
          message: error.message,
          path: error.options.path
        }] };
        throw error;
      }
    }
  };
} });
Schema.ValidationError = ValidationError3;
Schema.prototype.toJSON = function toJSON() {
  if (globalThis.__schemastery_refs__) {
    globalThis.__schemastery_refs__[this.uid] ??= JSON.parse(JSON.stringify({ ...this }));
    return this.uid;
  }
  globalThis.__schemastery_refs__ = { [this.uid]: { ...this } };
  globalThis.__schemastery_refs__[this.uid] = JSON.parse(JSON.stringify({ ...this }));
  const result = {
    uid: this.uid,
    refs: globalThis.__schemastery_refs__
  };
  globalThis.__schemastery_refs__ = void 0;
  return result;
};
Schema.prototype.set = function set(key, value) {
  this.dict[key] = value;
  return this;
};
Schema.prototype.push = function push(value) {
  this.list.push(value);
  return this;
};
function mergeDesc(original, messages) {
  const result = typeof original === "string" ? { "": original } : { ...original };
  for (const locale in messages) {
    const value = messages[locale];
    if (value?.$description || value?.$desc) result[locale] = value.$description || value.$desc;
    else if (typeof value === "string") result[locale] = value;
  }
  return result;
}
function getInner(value) {
  return value?.$value ?? value?.$inner;
}
function extractKeys(data) {
  return filterKeys(data ?? {}, (key) => !key.startsWith("$"));
}
Schema.prototype.i18n = function i18n(messages) {
  const schema = Schema(this);
  const desc = mergeDesc(schema.meta.description, messages);
  if (Object.keys(desc).length) schema.meta.description = desc;
  if (schema.dict) schema.dict = mapValues(schema.dict, (inner, key) => {
    return inner.i18n(mapValues(messages, (data) => getInner(data)?.[key] ?? data?.[key]));
  });
  if (schema.list) schema.list = schema.list.map((inner, index) => {
    return inner.i18n(mapValues(messages, (data = {}) => {
      if (Array.isArray(getInner(data))) return getInner(data)[index];
      if (Array.isArray(data)) return data[index];
      return extractKeys(data);
    }));
  });
  if (schema.inner) schema.inner = schema.inner.i18n(mapValues(messages, (data) => {
    if (getInner(data)) return getInner(data);
    return extractKeys(data);
  }));
  if (schema.sKey) schema.sKey = schema.sKey.i18n(mapValues(messages, (data) => data?.$key));
  return schema;
};
Schema.prototype.extra = function extra(key, value) {
  const schema = Schema(this);
  schema.meta = {
    ...schema.meta,
    [key]: value
  };
  return schema;
};
for (const key of [
  "required",
  "disabled",
  "collapse",
  "hidden",
  "loose"
]) Object.assign(Schema.prototype, { [key](value = true) {
  const schema = Schema(this);
  schema.meta = {
    ...schema.meta,
    [key]: value
  };
  return schema;
} });
Schema.prototype.deprecated = function deprecated() {
  const schema = Schema(this);
  schema.meta.badges ||= [];
  schema.meta.badges.push({
    text: "deprecated",
    type: "danger"
  });
  return schema;
};
Schema.prototype.experimental = function experimental() {
  const schema = Schema(this);
  schema.meta.badges ||= [];
  schema.meta.badges.push({
    text: "experimental",
    type: "warning"
  });
  return schema;
};
Schema.prototype.pattern = function pattern(regexp) {
  const schema = Schema(this);
  const pattern2 = pick(regexp, ["source", "flags"]);
  schema.meta = {
    ...schema.meta,
    pattern: pattern2
  };
  return schema;
};
Schema.prototype.simplify = function simplify(value) {
  if (isVolatile(value)) value = value.get();
  if (deepEqual(value, this.meta.default, this.type === "dict")) return null;
  if (isNullable(value)) return value;
  if (this.type === "object" || this.type === "dict") {
    const result = {};
    for (const key in value) {
      const item = (this.type === "object" ? this.dict[key] : this.inner)?.simplify(value[key]);
      if (this.type === "dict" || !isNullable(item)) result[key] = item;
    }
    if (deepEqual(result, this.meta.default, this.type === "dict")) return null;
    return result;
  } else if (this.type === "array" || this.type === "tuple") {
    const result = [];
    value.forEach((value2, index) => {
      const schema = this.type === "array" ? this.inner : this.list[index];
      const item = schema ? schema.simplify(value2) : value2;
      result.push(item);
    });
    return result;
  } else if (this.type === "intersect") {
    const result = {};
    for (const item of this.list) Object.assign(result, item.simplify(value));
    return result;
  } else if (this.type === "union") for (const schema of this.list) try {
    Schema.resolve(value, schema, {});
    return schema.simplify(value);
  } catch {
  }
  return value;
};
Schema.prototype.toString = function toString(inline) {
  return formatters[this.type]?.(this, inline) ?? `Schema<${this.type}>`;
};
Schema.prototype.role = function role(role, extra2) {
  const schema = Schema(this);
  schema.meta = {
    ...schema.meta,
    role,
    extra: extra2
  };
  return schema;
};
for (const key of [
  "default",
  "link",
  "comment",
  "description",
  "max",
  "min",
  "step"
]) Object.assign(Schema.prototype, { [key](value) {
  const schema = Schema(this);
  schema.meta = {
    ...schema.meta,
    [key]: value
  };
  return schema;
} });
Schema.prototype.volatile = function volatile() {
  if (this.meta.volatile) throw new TypeError("volatile schema is already wrapped");
  return this.extra("volatile", true);
};
var resolvers = {};
var checkedVolatile = /* @__PURE__ */ Symbol("checked-volatile-schema");
function validateVolatileSchema(schema, path = [], blocked = false, seen = /* @__PURE__ */ new Map()) {
  const states = seen.get(schema) ?? /* @__PURE__ */ new Set();
  if (states.has(blocked)) return;
  states.add(blocked);
  seen.set(schema, states);
  if (schema.meta?.volatile && blocked) throw new ValidationError3("volatile fields require a fixed object path without an enclosing volatile field", { path });
  const nested = blocked || !!schema.meta?.volatile;
  if (schema.dict) for (const [key, child] of Object.entries(schema.dict)) validateVolatileSchema(child, [...path, key], nested, seen);
  if (schema.sKey) validateVolatileSchema(schema.sKey, [...path, "<key>"], true, seen);
  if (schema.inner && (schema.type !== "lazy" || schema.inner[kSchema])) validateVolatileSchema(schema.inner, [...path, "*"], true, seen);
  if (schema.list) for (let index = 0; index < schema.list.length; index++) validateVolatileSchema(schema.list[index], [...path, String(index)], true, seen);
}
Schema.extend = function extend(type, resolve2) {
  resolvers[type] = resolve2;
};
Schema.resolve = function resolve(data, schema, options = {}, strict = false) {
  if (!schema) return [data];
  if (!options[checkedVolatile]) {
    validateVolatileSchema(schema, options.path);
    options = {
      ...options,
      [checkedVolatile]: true
    };
  }
  if (schema.meta?.volatile) {
    const inner = Schema(schema);
    inner.meta = {
      ...schema.meta,
      volatile: false
    };
    const [value, adapted] = Schema.resolve(data, inner, options, strict);
    try {
      return [createVolatile(value), adapted];
    } catch (error) {
      throw new ValidationError3(error instanceof Error ? error.message : String(error), options);
    }
  }
  if (options.ignore?.(data, schema)) return [data];
  if (isNullable(data) && schema.type !== "lazy") {
    if (schema.meta.required) throw new ValidationError3(`missing required value`, options);
    let current = schema;
    let fallback = schema.meta.default;
    while (current?.type === "intersect" && isNullable(fallback)) {
      current = current.list[0];
      fallback = current?.meta.default;
    }
    if (isNullable(fallback)) return [data];
    data = clone(fallback);
  }
  const callback = resolvers[schema.type];
  if (!callback) throw new ValidationError3(`unsupported type "${schema.type}"`, options);
  try {
    return callback(data, schema, options, strict);
  } catch (error) {
    if (!schema.meta.loose) throw error;
    return [schema.meta.default];
  }
};
Schema.from = function from(source) {
  if (isNullable(source)) return Schema.any();
  else if ([
    "string",
    "number",
    "boolean"
  ].includes(typeof source)) return Schema.const(source).required();
  else if (source[kSchema]) return source;
  else if (typeof source === "function") switch (source) {
    case String:
      return Schema.string().required();
    case Number:
      return Schema.number().required();
    case Boolean:
      return Schema.boolean().required();
    case Function:
      return Schema.function().required();
    default:
      return Schema.is(source).required();
  }
  else throw new TypeError(`cannot infer schema from ${source}`);
};
Schema.lazy = function lazy(builder) {
  const toJSON2 = () => {
    if (!schema.inner[kSchema]) {
      schema.inner = schema.builder();
      schema.inner.meta = {
        ...schema.meta,
        ...schema.inner.meta
      };
    }
    return schema.inner.toJSON();
  };
  const schema = new Schema({
    type: "lazy",
    builder,
    inner: { toJSON: toJSON2 }
  });
  return schema;
};
Schema.natural = function natural() {
  return Schema.number().step(1).min(0);
};
Schema.percent = function percent() {
  return Schema.number().step(0.01).min(0).max(1).role("slider");
};
Schema.date = function date() {
  return Schema.union([Schema.is(Date), Schema.transform(Schema.string().role("datetime"), (value, options) => {
    const date2 = new Date(value);
    if (isNaN(+date2)) throw new ValidationError3(`invalid date "${value}"`, options);
    return date2;
  }, true)]);
};
Schema.regExp = function regExp(flag = "") {
  return Schema.union([Schema.is(RegExp), Schema.transform(Schema.string().role("regexp", { flag }), (value, options) => {
    try {
      return new RegExp(value, flag);
    } catch (e) {
      throw new ValidationError3(e.message, options);
    }
  }, true)]);
};
Schema.arrayBuffer = function arrayBuffer(encoding) {
  return Schema.union([
    Schema.is(ArrayBuffer),
    Schema.is(SharedArrayBuffer),
    Schema.transform(Schema.any(), (value, options) => {
      if (Binary.isSource(value)) return Binary.fromSource(value);
      throw new ValidationError3(`expected ArrayBufferSource but got ${value}`, options);
    }, true),
    ...encoding ? [Schema.transform(Schema.string(), (value, options) => {
      try {
        return encoding === "base64" ? Binary.fromBase64(value) : Binary.fromHex(value);
      } catch (e) {
        throw new ValidationError3(e.message, options);
      }
    }, true)] : []
  ]);
};
Schema.extend("lazy", (data, schema, options, strict) => {
  if (!schema.inner[kSchema]) {
    schema.inner = schema.builder();
    schema.inner.meta = {
      ...schema.meta,
      ...schema.inner.meta
    };
    validateVolatileSchema(schema.inner, options.path, true);
  }
  return Schema.resolve(data, schema.inner, options, strict);
});
Schema.extend("any", (data) => {
  return [data];
});
Schema.extend("never", (data, _, options) => {
  throw new ValidationError3(`expected nullable but got ${data}`, options);
});
Schema.extend("const", (data, { value }, options) => {
  if (deepEqual(data, value)) return [value];
  throw new ValidationError3(`expected ${value} but got ${data}`, options);
});
function checkWithinRange(data, meta, description, options, skipMin = false) {
  const { max = Infinity, min = -Infinity } = meta;
  if (data > max) throw new ValidationError3(`expected ${description} <= ${max} but got ${data}`, options);
  if (data < min && !skipMin) throw new ValidationError3(`expected ${description} >= ${min} but got ${data}`, options);
}
Schema.extend("string", (data, { meta }, options) => {
  if (typeof data !== "string") throw new ValidationError3(`expected string but got ${data}`, options);
  if (meta.pattern) {
    const regexp = new RegExp(meta.pattern.source, meta.pattern.flags);
    if (!regexp.test(data)) throw new ValidationError3(`expect string to match regexp ${regexp}`, options);
  }
  checkWithinRange(data.length, meta, "string length", options);
  return [data];
});
function decimalShift(data, digits) {
  const str = data.toString();
  if (str.includes("e")) return data * Math.pow(10, digits);
  const index = str.indexOf(".");
  if (index === -1) return data * Math.pow(10, digits);
  const frac = str.slice(index + 1);
  const integer = str.slice(0, index);
  if (frac.length <= digits) return +(integer + frac.padEnd(digits, "0"));
  return +(integer + frac.slice(0, digits) + "." + frac.slice(digits));
}
function isMultipleOf(data, min, step) {
  step = Math.abs(step);
  if (!/^\d+\.\d+$/.test(step.toString())) return (data - min) % step === 0;
  const index = step.toString().indexOf(".");
  const digits = step.toString().slice(index + 1).length;
  return Math.abs(decimalShift(data, digits) - decimalShift(min, digits)) % decimalShift(step, digits) === 0;
}
Schema.extend("number", (data, { meta }, options) => {
  if (typeof data !== "number") throw new ValidationError3(`expected number but got ${data}`, options);
  checkWithinRange(data, meta, "number", options);
  const { step } = meta;
  if (step && !isMultipleOf(data, meta.min ?? 0, step)) throw new ValidationError3(`expected number multiple of ${step} but got ${data}`, options);
  return [data];
});
Schema.extend("boolean", (data, _, options) => {
  if (typeof data === "boolean") return [data];
  throw new ValidationError3(`expected boolean but got ${data}`, options);
});
Schema.extend("bitset", (data, { bits, meta }, options) => {
  let value = 0, keys = [];
  if (typeof data === "number") {
    value = data;
    for (const key in bits) if (data & bits[key]) keys.push(key);
  } else if (Array.isArray(data)) {
    keys = data;
    for (const key of keys) {
      if (typeof key !== "string") throw new ValidationError3(`expected string but got ${key}`, options);
      if (key in bits) value |= bits[key];
    }
  } else throw new ValidationError3(`expected number or array but got ${data}`, options);
  if (value === meta.default) return [value];
  return [value, keys];
});
Schema.extend("function", (data, _, options) => {
  if (typeof data === "function") return [data];
  throw new ValidationError3(`expected function but got ${data}`, options);
});
Schema.extend("is", (data, { constructor }, options) => {
  if (typeof constructor === "function") {
    if (data instanceof constructor) return [data];
    throw new ValidationError3(`expected ${constructor.name} but got ${data}`, options);
  } else {
    if (isNullable(data)) throw new ValidationError3(`expected ${constructor} but got ${data}`, options);
    let prototype = Object.getPrototypeOf(data);
    while (prototype) {
      if (prototype.constructor?.name === constructor) return [data];
      prototype = Object.getPrototypeOf(prototype);
    }
    throw new ValidationError3(`expected ${constructor} but got ${data}`, options);
  }
});
function property(data, key, schema, options) {
  try {
    const [value, adapted] = Schema.resolve(data[key], schema, {
      ...options,
      path: [...options.path || [], key]
    });
    if (adapted !== void 0) data[key] = adapted;
    return value;
  } catch (e) {
    if (!options?.autofix) throw e;
    delete data[key];
    return schema.meta.volatile ? createVolatile(schema.meta.default) : schema.meta.default;
  }
}
Schema.extend("array", (data, { inner, meta }, options) => {
  if (!Array.isArray(data)) throw new ValidationError3(`expected array but got ${data}`, options);
  checkWithinRange(data.length, meta, "array length", options, !isNullable(inner.meta.default));
  return [data.map((_, index) => property(data, index, inner, options))];
});
Schema.extend("dict", (data, { inner, sKey }, options, strict) => {
  if (!isPlainObject(data)) throw new ValidationError3(`expected object but got ${data}`, options);
  const result = {};
  for (const key in data) {
    let rKey;
    try {
      rKey = Schema.resolve(key, sKey, options)[0];
    } catch (error) {
      if (strict) continue;
      throw error;
    }
    result[rKey] = property(data, key, inner, options);
    data[rKey] = data[key];
    if (key !== rKey) delete data[key];
  }
  return [result];
});
Schema.extend("tuple", (data, { list }, options, strict) => {
  if (!Array.isArray(data)) throw new ValidationError3(`expected array but got ${data}`, options);
  const result = list.map((inner, index) => property(data, index, inner, options));
  if (strict) return [result];
  result.push(...data.slice(list.length));
  return [result];
});
function merge(result, data) {
  for (const key in data) {
    if (key in result) continue;
    result[key] = data[key];
  }
}
Schema.extend("object", (data, { dict }, options, strict) => {
  if (!isPlainObject(data)) throw new ValidationError3(`expected object but got ${data}`, options);
  const result = {};
  for (const key in dict) {
    const value = property(data, key, dict[key], options);
    if (!isNullable(value) || key in data) result[key] = value;
  }
  if (!strict) merge(result, data);
  return [result];
});
Schema.extend("union", (data, { list, toString: toString2 }, options, strict) => {
  const messages = [];
  for (const inner of list) try {
    return Schema.resolve(data, inner, options, strict);
  } catch (error) {
    messages.push(error);
  }
  throw new ValidationError3(`expected ${toString2()} but got ${JSON.stringify(data)}`, options);
});
Schema.extend("intersect", (data, { list, toString: toString2 }, options, strict) => {
  if (!list.length) return [data];
  let result;
  for (const inner of list) {
    const value = Schema.resolve(data, inner, options, true)[0];
    if (isNullable(value)) continue;
    if (isNullable(result)) result = value;
    else if (typeof result !== typeof value) throw new ValidationError3(`expected ${toString2()} but got ${JSON.stringify(data)}`, options);
    else if (typeof value === "object") merge(result ??= {}, value);
    else if (result !== value) throw new ValidationError3(`expected ${toString2()} but got ${JSON.stringify(data)}`, options);
  }
  if (!strict && isPlainObject(data)) merge(result, data);
  return [result];
});
Schema.extend("transform", (data, { inner, callback, preserve }, options) => {
  const [result, adapted = data] = Schema.resolve(data, inner, options, true);
  if (preserve) return [callback(result)];
  else return [callback(result), callback(adapted)];
});
var formatters = {};
function defineMethod(name2, keys, format) {
  formatters[name2] = format;
  Object.assign(Schema, { [name2](...args) {
    const schema = new Schema({ type: name2 });
    keys.forEach((key, index) => {
      switch (key) {
        case "sKey":
          schema.sKey = args[index] ?? Schema.string();
          break;
        case "inner":
          schema.inner = Schema.from(args[index]);
          break;
        case "list":
          schema.list = args[index].map(Schema.from);
          break;
        case "dict":
          schema.dict = mapValues(args[index], Schema.from);
          break;
        case "bits":
          schema.bits = {};
          for (const key2 in args[index]) {
            if (typeof args[index][key2] !== "number") continue;
            schema.bits[key2] = args[index][key2];
          }
          break;
        case "callback": {
          const callback = schema.callback = args[index];
          callback["toJSON"] ||= () => callback.toString();
          break;
        }
        case "constructor": {
          const constructor = schema.constructor = args[index];
          if (typeof constructor === "function") constructor["toJSON"] ||= () => constructor["name"];
          break;
        }
        default:
          schema[key] = args[index];
      }
    });
    if (name2 === "object" || name2 === "dict") schema.meta.default = {};
    else if (name2 === "array" || name2 === "tuple") schema.meta.default = [];
    else if (name2 === "bitset") schema.meta.default = 0;
    return schema;
  } });
}
defineMethod("is", ["constructor"], ({ constructor }) => {
  if (typeof constructor === "function") return constructor.name;
  else return constructor;
});
defineMethod("any", [], () => "any");
defineMethod("never", [], () => "never");
defineMethod("const", ["value"], ({ value }) => typeof value === "string" ? JSON.stringify(value) : value);
defineMethod("string", [], () => "string");
defineMethod("number", [], () => "number");
defineMethod("boolean", [], () => "boolean");
defineMethod("bitset", ["bits"], () => "bitset");
defineMethod("function", [], () => "function");
defineMethod("array", ["inner"], ({ inner }) => `${inner.toString(true)}[]`);
defineMethod("dict", ["inner", "sKey"], ({ inner, sKey }) => `{ [key: ${sKey.toString()}]: ${inner.toString()} }`);
defineMethod("tuple", ["list"], ({ list }) => `[${list.map((inner) => inner.toString()).join(", ")}]`);
defineMethod("object", ["dict"], ({ dict }) => {
  if (Object.keys(dict).length === 0) return "{}";
  return `{ ${Object.entries(dict).map(([key, inner]) => {
    return `${key}${inner.meta.required ? "" : "?"}: ${inner.toString()}`;
  }).join(", ")} }`;
});
defineMethod("union", ["list"], ({ list }, inline) => {
  const result = list.map(({ toString: format }) => format()).join(" | ");
  return inline ? `(${result})` : result;
});
defineMethod("intersect", ["list"], ({ list }) => {
  return `${list.map((inner) => inner.toString(true)).join(" & ")}`;
});
defineMethod("transform", [
  "inner",
  "callback",
  "preserve"
], ({ inner }, isInner) => inner.toString(isInner));

// node_modules/@deepseek-ai/dsh-timeout/lib/index.js
var MAX_TIMER_DELAY_MS = 2147483647;

// node_modules/@deepseek-ai/dsh-llm/lib/index.js
var LLM_FAILURE_CODES = {
  ABORTED: {},
  ACCOUNT_QUOTA: {},
  ACCOUNT_SIGN_IN_REQUIRED: {},
  ACCOUNT_TOKEN_INVALID: {},
  AUTH: {},
  CLIENT_UPGRADE_REQUIRED: {},
  CONTENT_REFUSED: {},
  CONTEXT_WINDOW_EXCEEDED: {},
  DISCOVERY_FAILED: {},
  DISCOVERY_UNSUPPORTED: {},
  DUPLICATE_ADAPTER: {},
  DUPLICATE_DIRECTORY: {},
  DUPLICATE_DISCOVERY: {},
  EMPTY_RESPONSE: { retryChoice: true },
  FILES_API: {},
  IMAGE_OFFLOAD_REQUIRED: {},
  INVALID_ADAPTER: {},
  INVALID_CATALOG: {},
  INVALID_CONFIG: {},
  INVALID_CREDENTIAL: {},
  INVALID_DIRECTORY: {},
  INVALID_DISCOVERY: {},
  INVALID_MODEL_CONTEXT: {},
  INVALID_MODEL_INFO: {},
  INVALID_MODEL_MAX_TOKENS: {},
  INVALID_MODEL_REASONING: {},
  INVALID_PREPARED_CALL: {},
  INVALID_REPLAY_STATE: {},
  INVALID_REQUEST: {},
  INVALID_RESPONSE: {},
  INVALID_TOOL_ARGUMENTS: { retryChoice: true },
  MALFORMED_RESPONSE: { retryChoice: true },
  MISSING_CREDENTIAL: {},
  MODEL_SWITCH_COMPACTION_FAILED: {},
  MODEL_UNSUPPORTED: {},
  NO_ADAPTER: {},
  NO_CREDENTIAL_STORE: {},
  NO_DISCOVERY: {},
  PI_AI_ERROR: {},
  QUOTA: { retryChoice: true },
  RATE_LIMIT: { retryChoice: true },
  REGISTRATION_DISPOSED: {},
  REQUEST_EXTENSION: {},
  REQUEST_HEADERS: {},
  SERVER: { retryChoice: true },
  STREAM_CLOSED: { retryChoice: true },
  TIMEOUT: { retryChoice: true },
  TRANSPORT: { retryChoice: true },
  UNKNOWN: {},
  UNKNOWN_MODEL: {},
  UNSTORABLE_PROVIDER_ID: {},
  UNSUPPORTED_CONTENT: {},
  UNSUPPORTED_OPTION: {},
  UNSUPPORTED_REASONING_EFFORT: {}
};
var RETRY_CODE_CHOICES = Object.freeze(Object.keys(LLM_FAILURE_CODES).filter((code) => "retryChoice" in LLM_FAILURE_CODES[code]));
var EMPTY_RESPONSE_CODE = "EMPTY_RESPONSE";
var STRUCTURED_CONTEXT_OVERFLOW = new RegExp(String.raw`(?:^|[^a-z0-9])context[\s_-](?:length|window)[\s_-]` + String.raw`(?:exceed(?:ed|s)?|overflow(?:ed)?|limit[\s_-]exceeded)(?:$|[^a-z0-9])`, "i");
var TOO_LARGE_FOR_CONTEXT = new RegExp(String.raw`\b(?:request|prompt|input|messages?)\s+(?:is\s+|are\s+)?` + String.raw`too\s+(?:large|long)\s+for\s+(?:(?:this|the)\s+)?` + String.raw`(?:model(?:'s)?\s+)?context(?:\s+window)?\b`, "i");
var EXCEEDS_MODEL_CONTEXT = new RegExp(String.raw`\b(?:input|prompt|request|messages?)\b.{0,40}` + String.raw`\b(?:exceed(?:s|ed)?|overflows?|is\s+larger\s+than)\b.{0,40}` + String.raw`\b(?:the\s+)?(?:model(?:'s)?\s+)?context(?:\s+(?:length|window))?\b`, "i");
function freezeMessage(message) {
  return deepFreeze(structuredClone(message));
}
function createMessage(input) {
  return deepFreeze(structuredClone({
    ...input,
    id: brandString(randomUUID())
  }));
}
function createToolResultMessage(input) {
  return createMessage({
    role: "tool",
    source: {
      kind: "tool",
      callId: input.callId
    },
    toolCallId: input.callId,
    content: input.content,
    isError: input.isError
  });
}
var DEFAULT_MAX_RETRIES = 5;
var DEFAULT_INITIAL_DELAY_MS = 500;
var DEFAULT_MAX_DELAY_MS = 1e4;
var DEFAULT_JITTER_RATIO = 0.1;
var DEFAULT_RETRYABLE_CODES = Object.freeze([
  EMPTY_RESPONSE_CODE,
  "INVALID_TOOL_ARGUMENTS",
  "RATE_LIMIT",
  "SERVER",
  "TIMEOUT",
  "TRANSPORT"
]);
var backoffSchema = Schema.object({
  initialDelayMs: Schema.number().min(Number.MIN_VALUE).max(MAX_TIMER_DELAY_MS).default(DEFAULT_INITIAL_DELAY_MS),
  maxDelayMs: Schema.number().min(Number.MIN_VALUE).max(MAX_TIMER_DELAY_MS).default(DEFAULT_MAX_DELAY_MS),
  jitterRatio: Schema.number().min(0).max(1).default(DEFAULT_JITTER_RATIO)
});
var normalPolicySchema = Schema.object({
  mode: Schema.const("normal").required(),
  maxRetries: Schema.number().step(1).min(0).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_MAX_RETRIES),
  retryableCodes: Schema.array(Schema.union([...RETRY_CODE_CHOICES.map((code) => Schema.const(code)), Schema.string().min(1)])).min(1).default([...DEFAULT_RETRYABLE_CODES]),
  backoff: backoffSchema
});
var alwaysPolicySchema = Schema.object({
  mode: Schema.const("always").required(),
  backoff: backoffSchema
});
var RetryPolicySchema = Schema.union([normalPolicySchema, alwaysPolicySchema]);
var NORMAL_POLICY_KEYS = /* @__PURE__ */ new Set([
  "mode",
  "maxRetries",
  "retryableCodes",
  "backoff"
]);
var ALWAYS_POLICY_KEYS = /* @__PURE__ */ new Set([
  "mode",
  "maxRetries",
  "retryableCodes",
  "backoff"
]);
var BACKOFF_KEYS = /* @__PURE__ */ new Set([
  "initialDelayMs",
  "maxDelayMs",
  "jitterRatio"
]);
function validateKeys(value, allowed, path) {
  for (const key of Object.keys(value)) if (!allowed.has(key)) throw new Error(`${path}: unknown key "${key}"`);
}
function resolveBackoff(config, path) {
  if (config !== void 0) validateKeys(config, BACKOFF_KEYS, path);
  const initialDelayMs = config?.initialDelayMs ?? DEFAULT_INITIAL_DELAY_MS;
  const maxDelayMs = config?.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
  const jitterRatio = config?.jitterRatio ?? DEFAULT_JITTER_RATIO;
  if (!Number.isFinite(initialDelayMs) || initialDelayMs <= 0 || initialDelayMs > MAX_TIMER_DELAY_MS) throw new Error(`${path}.initialDelayMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`);
  if (!Number.isFinite(maxDelayMs) || maxDelayMs <= 0 || maxDelayMs > MAX_TIMER_DELAY_MS) throw new Error(`${path}.maxDelayMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`);
  if (initialDelayMs > maxDelayMs) throw new Error(`${path}.initialDelayMs must be less than or equal to maxDelayMs`);
  if (!Number.isFinite(jitterRatio) || jitterRatio < 0 || jitterRatio > 1) throw new Error(`${path}.jitterRatio must be between 0 and 1`);
  return Object.freeze({
    initialDelayMs,
    maxDelayMs,
    jitterRatio
  });
}
function resolveRetryPolicy(config, path) {
  if (config === void 0) return Object.freeze({
    mode: "normal",
    maxRetries: DEFAULT_MAX_RETRIES,
    retryableCodes: DEFAULT_RETRYABLE_CODES,
    ...resolveBackoff(void 0, `${path}.backoff`)
  });
  switch (config.mode) {
    case "normal": {
      validateKeys(config, NORMAL_POLICY_KEYS, path);
      const maxRetries = config.maxRetries ?? DEFAULT_MAX_RETRIES;
      const retryableCodes = config.retryableCodes ?? [...DEFAULT_RETRYABLE_CODES];
      if (!Number.isSafeInteger(maxRetries) || maxRetries < 0) throw new Error(`${path}.maxRetries must be a non-negative safe integer`);
      if (retryableCodes.length === 0) throw new Error(`${path}.retryableCodes must not be empty`);
      if (retryableCodes.some((code) => typeof code !== "string" || code.length === 0)) throw new Error(`${path}.retryableCodes must contain only non-empty strings`);
      if (new Set(retryableCodes).size !== retryableCodes.length) throw new Error(`${path}.retryableCodes must not contain duplicates`);
      return Object.freeze({
        mode: "normal",
        maxRetries,
        retryableCodes: Object.freeze([...retryableCodes]),
        ...resolveBackoff(config.backoff, `${path}.backoff`)
      });
    }
    case "always":
      validateKeys(config, ALWAYS_POLICY_KEYS, path);
      return Object.freeze({
        mode: "always",
        ...resolveBackoff(config.backoff, `${path}.backoff`)
      });
    default:
      throw new Error(`${path}.mode must be "normal" or "always"`);
  }
}
function callConfigEquals(a, b) {
  if (a.provider !== b.provider || a.model !== b.model || a.reasoningEffort !== b.reasoningEffort || a.temperature !== b.temperature || a.maxTokens !== b.maxTokens) return false;
  if (a.stop === void 0 || b.stop === void 0) return a.stop === b.stop;
  return a.stop.length === b.stop.length && a.stop.every((s, i) => s === b.stop?.[i]);
}
function normalizeLlmFailure(value) {
  const error = value instanceof Error ? value : new HarnessError(thrownMessage(value), "UNKNOWN", { cause: value });
  const carried = ownFailureSnapshot(error);
  if (carried !== void 0 && carried.code === ownErrorCode(error)) return carried;
  return Object.freeze({
    message: errorMessage(error),
    code: harnessErrorCode(error)
  });
}
function thrownMessage(value) {
  try {
    const message = String(value);
    return message.length > 0 ? message : "LLM adapter failed";
  } catch (_hostileThrownValue) {
    return "LLM adapter failed";
  }
}
function ownErrorCode(error) {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    return descriptor !== void 0 && "value" in descriptor ? descriptor.value : void 0;
  } catch (_sdkPropertyTrap) {
    return;
  }
}
function ownFailureSnapshot(error) {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(error, "failure");
    return descriptor !== void 0 && "value" in descriptor ? failureSnapshot(descriptor.value) : void 0;
  } catch (_sdkPropertyTrap) {
    return;
  }
}
function failureSnapshot(value) {
  if (typeof value !== "object" || value === null) return void 0;
  try {
    const candidate = value;
    const message = candidate.message;
    const code = candidate.code;
    const status = candidate.status;
    const providerRetryAfterMs = candidate.providerRetryAfterMs;
    const requestId = candidate.requestId;
    const offloadImages = candidate.offloadImages;
    if (typeof message !== "string" || message.length === 0 || typeof code !== "string" || code.length === 0 || status !== void 0 && (!Number.isInteger(status) || status < 100 || status > 599) || providerRetryAfterMs !== void 0 && (!Number.isFinite(providerRetryAfterMs) || providerRetryAfterMs <= 0) || requestId !== void 0 && (typeof requestId !== "string" || requestId.length === 0) || offloadImages !== void 0 && (!Number.isSafeInteger(offloadImages) || offloadImages <= 0)) return void 0;
    return Object.freeze({
      message,
      code,
      ...status === void 0 ? {} : { status },
      ...providerRetryAfterMs === void 0 ? {} : { providerRetryAfterMs },
      ...requestId === void 0 ? {} : { requestId },
      ...offloadImages === void 0 ? {} : { offloadImages }
    });
  } catch (_sdkFailureGetter) {
    return;
  }
}
function errorMessage(error) {
  let message;
  try {
    message = error.message;
  } catch (_sdkMessageGetter) {
  }
  if (typeof message === "string" && message.length > 0) return message;
  return "LLM adapter failed";
}
function harnessErrorCode(error) {
  return error instanceof HarnessError ? error.code : "UNKNOWN";
}
function quoted(value) {
  return JSON.stringify(value);
}
function textOnlyImageText(ref) {
  return `[image omitted because this model accepts text only; attachment sha256:${String(ref.attachmentId).slice(7, 15)}]`;
}
function contentHasImage(content) {
  return content.some((block) => block.type === "image");
}
function contentHasFile(content) {
  for (const block of content) if (block.type === "file") return true;
  return false;
}
function fileHandleText(ref, readonlyPath) {
  const digest = String(ref.attachmentId).slice(7, 15);
  const identity = `File ${quoted(ref.name)} (${ref.bytes} bytes, sha256:${digest})`;
  if (readonlyPath === void 0) return `[${identity} was uploaded, but the current execution environment cannot access a readable path. Report that limitation if its contents are needed; do not claim to have read it.]`;
  return `[${identity}: verbatim read-only copy saved at ${quoted(readonlyPath)}. Read that path with your file tools when its contents are needed; copy it to a writable location before modifying it. When delegating file work, include this saved path in the delegation prompt; only subagents sharing this execution environment can read it.]`;
}
function replaceFilesWithHandles(blocks, resolvePath) {
  let next;
  for (const [index, block] of blocks.entries()) {
    if (block.type === "file") {
      next ??= blocks.slice(0, index);
      next.push({
        type: "text",
        text: fileHandleText(block.attachment, resolvePath(block.attachment))
      });
      continue;
    }
    next?.push(block);
  }
  return next ?? blocks;
}
function projectFilesToText(messages, resolvePath) {
  if (!messages.some((message) => contentHasFile(message.content))) return messages;
  return messages.map((message) => {
    const content = replaceFilesWithHandles(message.content, resolvePath);
    return content === message.content ? message : {
      ...message,
      content
    };
  });
}
function replaceImagesForTextModel(blocks) {
  let next;
  for (const [index, block] of blocks.entries()) {
    if (block.type === "image") {
      next ??= blocks.slice(0, index);
      next.push({
        type: "text",
        text: textOnlyImageText(block.attachment)
      });
      continue;
    }
    next?.push(block);
  }
  return next ?? blocks;
}
function projectImagesForTextModel(messages) {
  if (!messages.some((message) => contentHasImage(message.content))) return messages;
  return messages.map((message) => {
    const content = replaceImagesForTextModel(message.content);
    return content === message.content ? message : {
      ...message,
      content
    };
  });
}
function withoutDeveloperMessages(messages) {
  const retained = messages.filter((message) => message.role !== "developer");
  return retained.length === messages.length ? messages : retained;
}
function toolDeclarations(history) {
  const declarations = new Map(history.tools.map((tool) => [tool.name, tool]));
  for (const update of history.updates) for (const tool of update.additions) if (!declarations.has(tool.name)) declarations.set(tool.name, {
    ...tool,
    deferLoading: true
  });
  return declarations;
}
function rebaseAdditionOnlyHistory(history, messages) {
  const available = new Map(history.tools.map((tool) => [tool.name, tool]));
  let baseline = history.tools;
  let retainedFrom = 0;
  for (const [index, update] of history.updates.entries()) {
    const additions = new Map(update.additions.map((tool) => [tool.name, tool]));
    let reset = available.size === 0 && additions.size > 0;
    for (const block of messages.get(update.messageId)) if (block.type === "tool-addition") {
      const { deferLoading: _loading, ...tool } = additions.get(block.toolName);
      available.set(tool.name, tool);
    } else if (block.type === "tool-removal") {
      reset = true;
      available.delete(block.toolName);
    }
    if (reset) {
      baseline = [...available.values()];
      retainedFrom = index + 1;
    }
  }
  return retainedFrom === 0 ? history : {
    tools: baseline,
    updates: history.updates.slice(retainedFrom)
  };
}
function projectToolUpdates(messages, tools, toolUpdate, history) {
  if (toolUpdate === void 0) {
    let immediateTools = tools;
    if (tools?.some((tool) => tool.deferLoading === true)) immediateTools = tools.map(({ deferLoading: _loading, ...tool }) => tool);
    return {
      messages: withoutDeveloperMessages(messages),
      tools: immediateTools
    };
  }
  if (history === void 0) return {
    messages: withoutDeveloperMessages(messages),
    tools
  };
  const updates = new Map(messages.flatMap((message) => message.role === "developer" ? [[message.id, message.content]] : []));
  if (history.updates.some((update) => !updates.has(update.messageId))) return {
    messages: withoutDeveloperMessages(messages),
    tools
  };
  const projectedHistory = toolUpdate === "addition-only" ? rebaseAdditionOnlyHistory(history, updates) : history;
  const declarations = toolDeclarations(projectedHistory);
  const updateIds = new Set(history.updates.map((update) => update.messageId));
  const retainedUpdateIds = new Set(projectedHistory.updates.map((update) => update.messageId));
  const offered = new Set(projectedHistory.tools.filter((tool) => !tool.deferLoading).map((tool) => tool.name));
  const projectedMessages = [];
  for (const message of messages) {
    if (message.role !== "developer") {
      projectedMessages.push(message);
      continue;
    }
    if (!updateIds.has(message.id)) continue;
    const content = message.content.filter((block) => {
      switch (block.type) {
        case "tool-addition":
          if (!retainedUpdateIds.has(message.id)) return false;
          if (!declarations.has(block.toolName) || offered.has(block.toolName)) return false;
          offered.add(block.toolName);
          return true;
        case "tool-removal":
          if (toolUpdate !== "in-history") return false;
          return offered.delete(block.toolName);
        default:
          return true;
      }
    });
    if (content.length === 0) continue;
    if (content.length === message.content.length) projectedMessages.push(message);
    else projectedMessages.push({
      ...message,
      content
    });
  }
  return {
    messages: projectedMessages.length === messages.length && projectedMessages.every((message, index) => message === messages[index]) ? messages : projectedMessages,
    tools: [...declarations.values()]
  };
}
var { version } = createRequire(import.meta.url)("../package.json");
var __runInitializers = function(thisArg, initializers, value) {
  var useValue = arguments.length > 2;
  for (var i = 0; i < initializers.length; i++) value = useValue ? initializers[i].call(thisArg, value) : initializers[i].call(thisArg);
  return useValue ? value : void 0;
};
var __esDecorate = function(ctor, descriptorIn, decorators, contextIn, initializers, extraInitializers) {
  function accept(f) {
    if (f !== void 0 && typeof f !== "function") throw new TypeError("Function expected");
    return f;
  }
  var kind = contextIn.kind, key = kind === "getter" ? "get" : kind === "setter" ? "set" : "value";
  var target = !descriptorIn && ctor ? contextIn["static"] ? ctor : ctor.prototype : null;
  var descriptor = descriptorIn || (target ? Object.getOwnPropertyDescriptor(target, contextIn.name) : {});
  var _, done = false;
  for (var i = decorators.length - 1; i >= 0; i--) {
    var context = {};
    for (var p in contextIn) context[p] = p === "access" ? {} : contextIn[p];
    for (var p in contextIn.access) context.access[p] = contextIn.access[p];
    context.addInitializer = function(f) {
      if (done) throw new TypeError("Cannot add initializers after decoration has completed");
      extraInitializers.push(accept(f || null));
    };
    var result = (0, decorators[i])(kind === "accessor" ? {
      get: descriptor.get,
      set: descriptor.set
    } : descriptor[key], context);
    if (kind === "accessor") {
      if (result === void 0) continue;
      if (result === null || typeof result !== "object") throw new TypeError("Object expected");
      if (_ = accept(result.get)) descriptor.get = _;
      if (_ = accept(result.set)) descriptor.set = _;
      if (_ = accept(result.init)) initializers.unshift(_);
    } else if (_ = accept(result)) if (kind === "field") initializers.unshift(_);
    else descriptor[key] = _;
  }
  if (target) Object.defineProperty(target, contextIn.name, descriptor);
  done = true;
};
var LlmError = class LlmError2 extends HarnessError {
  /** Serializable facts retained beside this live Error. */
  failure;
  /**
  * @param message - non-empty human-readable failure summary.
  * @param code - built-in stable provider-neutral machine code.
  * @param options - optional cause and validated serializable provider facts.
  */
  constructor(message, code, options) {
    if (typeof message !== "string" || message.length === 0) throw new Error("LlmError message must be a non-empty string");
    if (typeof code !== "string" || code.length === 0) throw new Error("LlmError code must be a non-empty string");
    if (options?.status !== void 0 && (!Number.isInteger(options.status) || options.status < 100 || options.status > 599)) throw new Error("LlmError status must be an integer from 100 through 599");
    if (options?.providerRetryAfterMs !== void 0 && (!Number.isFinite(options.providerRetryAfterMs) || options.providerRetryAfterMs <= 0)) throw new Error("LlmError providerRetryAfterMs must be a positive finite number");
    if (options?.requestId !== void 0 && (typeof options.requestId !== "string" || options.requestId.length === 0)) throw new Error("LlmError requestId must be a non-empty string");
    super(message, code, options);
    this.name = "LlmError";
    this.failure = Object.freeze({
      message,
      code,
      ...options?.status === void 0 ? {} : { status: options.status },
      ...options?.providerRetryAfterMs === void 0 ? {} : { providerRetryAfterMs: options.providerRetryAfterMs },
      ...options?.requestId === void 0 ? {} : { requestId: options.requestId },
      ...options?.offloadImages === void 0 ? {} : { offloadImages: options.offloadImages }
    });
  }
  /**
  * Raise an observed failure again with its own code, which any provider may have chosen.
  * @param failure - the serializable failure, typically from a stream's terminal chunk.
  * @param options - optional cause.
  * @returns an error carrying the failure's message, code, and provider facts.
  */
  static fromFailure(failure, options) {
    return new LlmError2(failure.message, failure.code, {
      ...failure,
      ...options
    });
  }
};
var LlmRuntime = (() => {
  let _classSuper = TypertRemoteService;
  let _instanceExtraInitializers = [];
  let _listProviders_decorators;
  let _listConfigurableProviders_decorators;
  let _remoteDiscoverModels_decorators;
  return class LlmRuntime extends _classSuper {
    static {
      const _metadata = typeof Symbol === "function" && Symbol.metadata ? Object.create(_classSuper[Symbol.metadata] ?? null) : void 0;
      _listProviders_decorators = [Remote];
      _listConfigurableProviders_decorators = [Remote];
      _remoteDiscoverModels_decorators = [Remote("discoverModels")];
      __esDecorate(this, null, _listProviders_decorators, {
        kind: "method",
        name: "listProviders",
        static: false,
        private: false,
        access: {
          has: (obj) => "listProviders" in obj,
          get: (obj) => obj.listProviders
        },
        metadata: _metadata
      }, null, _instanceExtraInitializers);
      __esDecorate(this, null, _listConfigurableProviders_decorators, {
        kind: "method",
        name: "listConfigurableProviders",
        static: false,
        private: false,
        access: {
          has: (obj) => "listConfigurableProviders" in obj,
          get: (obj) => obj.listConfigurableProviders
        },
        metadata: _metadata
      }, null, _instanceExtraInitializers);
      __esDecorate(this, null, _remoteDiscoverModels_decorators, {
        kind: "method",
        name: "remoteDiscoverModels",
        static: false,
        private: false,
        access: {
          has: (obj) => "remoteDiscoverModels" in obj,
          get: (obj) => obj.remoteDiscoverModels
        },
        metadata: _metadata
      }, null, _instanceExtraInitializers);
      if (_metadata) Object.defineProperty(this, Symbol.metadata, {
        enumerable: true,
        configurable: true,
        writable: true,
        value: _metadata
      });
    }
    adapters = (__runInitializers(this, _instanceExtraInitializers), /* @__PURE__ */ new Map());
    directory = /* @__PURE__ */ new Map();
    discoveries = /* @__PURE__ */ new Map();
    constructor(ctx) {
      super(ctx, "llm");
    }
    /** Notify topology observers without letting one broken listener veto the commit. */
    emitAdaptersUpdated() {
      for (const listener of this.ctx.events.dispatch("emit", ["llm/adapters-updated"])) try {
        const returned = listener();
        if (returned != null && typeof returned.then === "function") Promise.resolve(returned).then(void 0, (error) => {
          this.warnAdaptersListenerFailure(error);
        });
      } catch (error) {
        this.warnAdaptersListenerFailure(error);
      }
    }
    /** Contained-listener diagnostic shared by the sync and async failure paths. */
    warnAdaptersListenerFailure(error) {
      this.ctx.logger.warn("llm: an llm/adapters-updated listener failed");
      this.ctx.logger.warn(error);
    }
    /**
    * Register an adapter for the given provider routes. Throws `LlmError` with code
    * `DUPLICATE_ADAPTER` if any provider already has an adapter (all-or-nothing).
    * Disposed with the fiber.
    * @param providers - every provider route this adapter should serve.
    * @param adapter - the adapter that streams calls for those providers.
    * @returns the disposer, carrying {@link AdapterRegistrationHandle.replace}.
    */
    registerAdapter(providers, adapter) {
      const owned = /* @__PURE__ */ new Set();
      let released = false;
      const dispose = this.ctx.effect(function* () {
        if (providers.length === 0) throw new LlmError("an adapter must register at least one provider", "INVALID_ADAPTER");
        this.commitRoutes(owned, this.prepareRoutes(providers, adapter, owned));
        yield () => {
          released = true;
          for (const provider of owned) this.adapters.delete(provider);
          owned.clear();
          this.emitAdaptersUpdated();
        };
      }.bind(this), "llm.registerAdapter()");
      const handle = (() => void dispose());
      handle.replace = (next) => {
        if (released) throw new LlmError("a disposed adapter registration cannot replace its routes", "REGISTRATION_DISPOSED");
        this.commitRoutes(owned, this.prepareRoutes(next, adapter, owned));
      };
      return handle;
    }
    /**
    * Validate one candidate route set for `adapter`, treating routes this
    * registration already holds as available. Nothing is mutated: a rejected
    * candidate leaves the registry exactly as it was.
    */
    prepareRoutes(providers, adapter, owned) {
      const unique = /* @__PURE__ */ new Set();
      const registrations = [];
      for (const provider of providers) {
        if (provider.length === 0) throw new LlmError("adapter provider names must be non-empty", "INVALID_ADAPTER");
        if (unique.has(provider) || this.adapters.has(provider) && !owned.has(provider)) throw new LlmError(`an adapter for provider "${provider}" is already registered`, "DUPLICATE_ADAPTER");
        const info = adapter.providerInfo(provider);
        if (typeof info.id !== "string" || info.id !== provider || typeof info.name !== "string" || info.name.length === 0) throw new LlmError(`adapter metadata for provider "${provider}" must preserve its id and have a non-empty name`, "INVALID_ADAPTER");
        unique.add(provider);
        const retryPolicy = adapter.providerRetryPolicy(provider) ?? resolveRetryPolicy(void 0, `llm: provider "${provider}" retryPolicy`);
        registrations.push({
          adapter,
          provider: {
            id: info.id,
            name: info.name
          },
          retryPolicy
        });
      }
      return registrations;
    }
    /**
    * Swap this registration's routes for the prepared ones in one synchronous
    * section, so no observer can see the registry between the release and the
    * re-registration. The route set's one mutation point is also where
    * `llm/adapters-updated` is published, so a `replace` announces itself
    * exactly like a first registration.
    */
    commitRoutes(owned, registrations) {
      for (const provider of owned) this.adapters.delete(provider);
      owned.clear();
      for (const registration of registrations) {
        this.adapters.set(registration.provider.id, registration);
        owned.add(registration.provider.id);
      }
      this.emitAdaptersUpdated();
    }
    /**
    * Describe provider routes with a registered adapter.
    * @returns detached provider metadata in registration order.
    */
    listProviders() {
      return [...this.adapters.values()].map(({ provider }) => ({ ...provider }));
    }
    /**
    * Declare provider routes an adapter plugin can activate through
    * configuration. Registration is all-or-nothing: an empty list, invalid
    * entry, or a provider already declared by any registration throws
    * `LlmError` without registering the rest. Disposed with the fiber.
    * @param entries - every configurable provider this plugin owns.
    * @returns a handle that withdraws all of them, and can atomically replace them.
    */
    registerConfigurableProviders(entries) {
      let held = [];
      let disposed = false;
      const commit = (candidates) => {
        const detached = [];
        const own = new Set(held.map((entry) => entry.provider));
        for (const entry of candidates) {
          if (entry.provider.length === 0 || entry.displayName.length === 0 || entry.settingsNs.length === 0) throw new LlmError("configurable providers need a non-empty provider, displayName, and settingsNs", "INVALID_DIRECTORY");
          if (entry.settingsPath.some((segment) => segment.length === 0)) throw new LlmError(`configurable provider "${entry.provider}" has an empty settingsPath segment`, "INVALID_DIRECTORY");
          if (this.directory.has(entry.provider) && !own.has(entry.provider) || detached.some((seen) => seen.provider === entry.provider)) throw new LlmError(`configurable provider "${entry.provider}" is already declared`, "DUPLICATE_DIRECTORY");
          detached.push(detachDirectoryEntry(entry));
        }
        for (const entry of held) this.directory.delete(entry.provider);
        for (const entry of detached) this.directory.set(entry.provider, entry);
        held = detached;
        this.emitAdaptersUpdated();
      };
      const dispose = this.ctx.effect(function* () {
        if (entries.length === 0) throw new LlmError("a configurable-provider registration must declare at least one provider", "INVALID_DIRECTORY");
        commit(entries);
        yield () => {
          disposed = true;
          for (const entry of held) this.directory.delete(entry.provider);
          held = [];
          this.emitAdaptersUpdated();
        };
      }.bind(this), "llm.registerConfigurableProviders()");
      const handle = (() => void dispose());
      handle.replace = (next) => {
        if (disposed) throw new LlmError("this configurable-provider registration was disposed", "REGISTRATION_DISPOSED");
        commit(next);
      };
      return handle;
    }
    /**
    * List every declared configurable provider, registered or dormant.
    * @returns detached directory entries in declaration order.
    */
    listConfigurableProviders() {
      return [...this.directory.values()].map(detachDirectoryEntry);
    }
    /**
    * Offer to interrogate provider endpoints on behalf of the settings
    * namespace this plugin owns. The namespace is the key because that is what
    * a configuration surface already holds from the configurable-provider
    * directory, and because a provider being *added* has no route to name yet.
    * Disposed with the fiber.
    * @param settingsNs - the namespace whose profiles this discovery serves.
    * @param discover - interrogates one endpoint and must honor the supplied signal.
    * @returns the disposer that withdraws the offer.
    */
    registerModelDiscovery(settingsNs, discover) {
      const dispose = this.ctx.effect(function* () {
        if (settingsNs.length === 0) throw new LlmError("model discovery needs a non-empty settings namespace", "INVALID_DISCOVERY");
        if (this.discoveries.has(settingsNs)) throw new LlmError(`model discovery for "${settingsNs}" is already registered`, "DUPLICATE_DISCOVERY");
        this.discoveries.set(settingsNs, discover);
        yield () => {
          this.discoveries.delete(settingsNs);
        };
      }.bind(this), "llm.registerModelDiscovery()");
      return () => void dispose();
    }
    /**
    * Interrogate one provider endpoint for the models it advertises. The
    * request describes a draft, not a stored route, so nothing here reads or
    * writes settings or credentials — the caller owns both, and the reply is
    * candidate metadata a surface may offer for adoption.
    * @param settingsNs - namespace whose registered discovery serves this draft.
    * @param request - the endpoint, protocol, and one-shot credential to use.
    * @param signal - caller cancellation.
    * @returns the advertised models, deduplicated in endpoint order.
    */
    async discoverModels(settingsNs, request, signal) {
      const discover = this.discoveries.get(settingsNs);
      if (discover === void 0) throw new LlmError(`no model discovery is registered for "${settingsNs}"`, "NO_DISCOVERY");
      if ((request.provider ?? "").length === 0 && (request.baseURL ?? "").length === 0) throw new LlmError("model discovery needs a provider route or a baseURL", "INVALID_DISCOVERY");
      const discovered = signal === void 0 ? await discover(request) : await discover(request, signal);
      const seen = /* @__PURE__ */ new Set();
      const models = [];
      for (const model of discovered) {
        if (typeof model.id !== "string" || model.id.length === 0 || seen.has(model.id)) continue;
        seen.add(model.id);
        models.push({
          id: model.id,
          ...model.name === void 0 ? {} : { name: model.name },
          ...model.contextWindow === void 0 ? {} : { contextWindow: model.contextWindow },
          ...model.maxTokens === void 0 ? {} : { maxTokens: model.maxTokens },
          ...model.inputModalities === void 0 ? {} : { inputModalities: [...model.inputModalities] }
        });
      }
      return models;
    }
    /**
    * Remote adapter for one draft provider interrogation.
    * @param settingsNs - namespace whose registered discovery serves this draft.
    * @param request - endpoint, protocol, and one-shot credential to use.
    * @param signal - caller cancellation supplied by the Remote carrier.
    * @returns advertised models in endpoint order.
    * @throws RemoteError with `llm/model-discovery-rejected` when discovery refuses or fails.
    */
    async remoteDiscoverModels(settingsNs, request, signal) {
      try {
        return await this.discoverModels(settingsNs, request, signal);
      } catch (error) {
        throw new RemoteError("llm/model-discovery-rejected", error instanceof Error ? error.message : String(error), {
          settingsNs,
          ...request.baseURL === void 0 ? {} : { baseURL: request.baseURL }
        }, { cause: error });
      }
    }
    /**
    * Resolve the retry policy captured when one provider route was registered.
    * @param provider - registered provider route to inspect.
    * @returns the provider-owned policy, with normal defaults already resolved.
    */
    providerRetryPolicy(provider) {
      return this.registration(provider).retryPolicy;
    }
    /**
    * Resolve provider-side request-image pricing for one exact route, or
    * `undefined` when the provider is unregistered or declares none. Unknown
    * providers degrade to `undefined` rather than throwing because callers
    * price durable history whose route may no longer be mounted.
    * @param provider - provider route named by a request header.
    * @param model - exact model id named by the same header.
    * @returns the owning adapter's image pricing for the route, when declared.
    */
    imageRequestPricing(provider, model) {
      return this.adapters.get(provider)?.adapter.imageRequestPricing(provider, model);
    }
    /**
    * Resolve the image projection for an exact registered model route.
    * @param provider - registered provider route.
    * @param model - exact model id.
    * @param image - normalized image reference.
    * @returns maximum dimensions and byte budgets used by the request serializer; readImageRequest returns the actual encoded dimensions.
    */
    imageRequestTarget(provider, model, image) {
      return this.registration(provider).adapter.imageRequestTarget(provider, model, image);
    }
    /**
    * Resolve the exact text one durable file occurrence contributes to every
    * provider request in the current execution environment.
    * @param ref - durable verbatim file reference from model history.
    * @returns the same deterministic handle text used at adapter dispatch.
    */
    fileRequestText(ref) {
      return fileHandleText(ref, this.fileReadPath(ref));
    }
    /** Detach typed adapter-owned modality metadata. */
    detachedModalities(modalities) {
      return modalities === void 0 ? void 0 : [...modalities];
    }
    /**
    * Discover models advertised by one registered provider. Catalog membership
    * does not constrain core routing. Catalog-driven entry points may restrict
    * selection and submission to the advertised models.
    * @param provider - registered provider route to inspect.
    * @returns detached model metadata in adapter-preferred order.
    */
    async listModels(provider) {
      const models = await this.registration(provider).adapter.listModels(provider);
      const seen = /* @__PURE__ */ new Set();
      return models.map((model) => {
        if (typeof model.provider !== "string" || model.provider !== provider || typeof model.id !== "string" || model.id.length === 0 || typeof model.name !== "string" || model.name.length === 0 || model.description !== void 0 && typeof model.description !== "string" || seen.has(model.id)) throw new LlmError(`adapter returned invalid or duplicate model metadata for provider "${provider}"`, "INVALID_CATALOG");
        seen.add(model.id);
        const inputModalities = this.detachedModalities(model.inputModalities);
        const badge = model.badge;
        return {
          provider: model.provider,
          id: model.id,
          name: model.name,
          ...model.description === void 0 ? {} : { description: model.description },
          ...inputModalities === void 0 ? {} : { inputModalities },
          ...badge === void 0 ? {} : { badge: {
            text: typeof badge.text === "string" ? badge.text : { ...badge.text },
            tone: badge.tone
          } }
        };
      });
    }
    /**
    * Report whether a registered provider advertises a model in its current
    * catalog. Catalog-driven entry points use it to accept only listed models.
    * @param provider - provider route to inspect.
    * @param model - provider-owned model id.
    * @returns false when the provider is unregistered or its catalog omits the model.
    * @throws the provider's catalog failure, unchanged.
    */
    async isModelInCatalog(provider, model) {
      if (!this.adapters.has(provider)) return false;
      return (await this.listModels(provider)).some((entry) => entry.id === model);
    }
    /**
    * Resolve and validate all metadata from the adapter that owns one exact
    * route. The result is detached from adapter-owned objects; catalog
    * membership remains advisory and does not control request routing.
    * @param provider - registered provider route to inspect.
    * @param model - exact model id passed to the adapter.
    * @param signal - optional cancellation for adapter-owned asynchronous lookup.
    * @returns exact model identity plus available context and reasoning metadata.
    */
    async resolveModelInfo(provider, model, signal) {
      return this.resolveModelInfoFor(this.registration(provider), model, signal);
    }
    async resolveModelInfoFor(registration, model, signal) {
      const resolved = await registration.adapter.resolveModel(registration.provider.id, model, signal);
      return this.normalizeModelInfo(registration, model, resolved);
    }
    /** Validate and detach one adapter-returned exact model result. */
    normalizeModelInfo(registration, model, resolved) {
      const provider = registration.provider.id;
      if (typeof resolved.provider !== "string" || resolved.provider !== provider || typeof resolved.id !== "string" || resolved.id !== model || typeof resolved.name !== "string" || resolved.name.length === 0 || resolved.description !== void 0 && typeof resolved.description !== "string") throw new LlmError(`adapter returned invalid exact model metadata for provider "${provider}" model "${model}"`, "INVALID_MODEL_INFO");
      const context = resolved.context;
      if (context !== void 0 && (!Number.isInteger(context.contextWindow) || context.contextWindow <= 0)) throw new LlmError(`adapter returned invalid context metadata for provider "${provider}" model "${model}"`, "INVALID_MODEL_CONTEXT");
      const inputModalities = this.detachedModalities(resolved.inputModalities);
      const systemPromptUpdate = resolved.systemPromptUpdate;
      if (systemPromptUpdate !== void 0 && systemPromptUpdate !== "in-history") throw new LlmError(`adapter returned invalid system prompt update mode for provider "${provider}" model "${model}"`, "INVALID_MODEL_INFO");
      const toolUpdate = resolved.toolUpdate;
      if (toolUpdate !== void 0 && toolUpdate !== "in-history" && toolUpdate !== "addition-only") throw new LlmError(`adapter returned invalid tool update mode for provider "${provider}" model "${model}"`, "INVALID_MODEL_INFO");
      const defaultMaxTokens = resolved.defaultMaxTokens;
      if (defaultMaxTokens !== void 0 && (!Number.isSafeInteger(defaultMaxTokens) || defaultMaxTokens <= 0)) throw new LlmError(`adapter returned invalid default maxTokens for provider "${provider}" model "${model}"`, "INVALID_MODEL_MAX_TOKENS");
      const info = {
        provider,
        id: model,
        name: resolved.name,
        ...resolved.description === void 0 ? {} : { description: resolved.description },
        ...inputModalities === void 0 ? {} : { inputModalities },
        ...context === void 0 ? {} : { context: { contextWindow: context.contextWindow } },
        ...defaultMaxTokens === void 0 ? {} : { defaultMaxTokens },
        ...resolved.systemPromptUpdate === void 0 ? {} : { systemPromptUpdate: resolved.systemPromptUpdate },
        ...resolved.toolUpdate === void 0 ? {} : { toolUpdate: resolved.toolUpdate }
      };
      const reasoning = resolved.reasoning;
      if (reasoning === void 0) return info;
      if (reasoning.efforts.length === 0) throw new LlmError(`adapter returned invalid reasoning metadata for provider "${provider}" model "${model}"`, "INVALID_MODEL_REASONING");
      const seen = /* @__PURE__ */ new Set();
      const efforts = reasoning.efforts.map((effort) => {
        if (typeof effort.id !== "string" || effort.id.length === 0 || typeof effort.name !== "string" || effort.name.length === 0 || effort.description !== void 0 && typeof effort.description !== "string" || seen.has(effort.id)) throw new LlmError(`adapter returned invalid or duplicate reasoning effort metadata for provider "${provider}" model "${model}"`, "INVALID_MODEL_REASONING");
        seen.add(effort.id);
        return {
          id: effort.id,
          name: effort.name,
          ...effort.description === void 0 ? {} : { description: effort.description }
        };
      });
      if (reasoning.defaultEffort !== void 0 && !seen.has(reasoning.defaultEffort)) throw new LlmError(`adapter returned an unknown default reasoning effort for provider "${provider}" model "${model}"`, "INVALID_MODEL_REASONING");
      return {
        ...info,
        reasoning: {
          efforts,
          ...reasoning.defaultEffort === void 0 ? {} : { defaultEffort: reasoning.defaultEffort }
        }
      };
    }
    /**
    * Validate a conversation call config against its exact model capability and
    * materialize adapter-configured defaults. Unsupported explicit efforts
    * reject before provider I/O; no clamping or aliasing is performed. This
    * standalone query does not bind a later dispatch; use {@link prepareCall}
    * when logging and streaming must share one adapter registration.
    * @param config - provider/model route and optional request controls.
    * @param signal - optional cancellation for adapter-owned capability lookup.
    * @returns a detached config only when a default must be materialized.
    */
    async resolveCallConfig(config, signal) {
      return (await this.resolveCallFor(this.registration(config.provider), config, signal)).config;
    }
    async resolveCallFor(registration, config, signal) {
      const info = await this.resolveModelInfoFor(registration, config.model, signal);
      return this.resolveCallWithInfo(config, info);
    }
    /** Validate request controls against one already-bound exact model result. */
    resolveCallWithInfo(config, info) {
      const defaulted = config.maxTokens === void 0 && info.defaultMaxTokens !== void 0 ? {
        ...config,
        maxTokens: info.defaultMaxTokens
      } : config;
      const reasoning = info.reasoning;
      const requested = defaulted.reasoningEffort;
      let resolvedConfig = defaulted;
      if (reasoning === void 0) {
        if (requested !== void 0) throw new LlmError(`provider "${config.provider}" model "${config.model}" does not support reasoning effort "${requested}"`, "UNSUPPORTED_REASONING_EFFORT");
      } else {
        const effective = requested ?? reasoning.defaultEffort;
        if (effective !== void 0) {
          if (!reasoning.efforts.some((effort) => effort.id === effective)) throw new LlmError(`provider "${config.provider}" model "${config.model}" does not support reasoning effort "${effective}"`, "UNSUPPORTED_REASONING_EFFORT");
          if (requested !== effective) resolvedConfig = {
            ...defaulted,
            reasoningEffort: effective
          };
        }
      }
      return {
        config: resolvedConfig,
        ...info.context === void 0 ? {} : { context: info.context },
        modelInfo: info
      };
    }
    /**
    * Resolve one call under its current adapter registration. The returned
    * one-shot handle keeps that registration across header logging and dispatch,
    * so HMR cannot combine one adapter's capability result with another adapter.
    * An optional synchronous callback selects concrete controls using captured
    * model metadata. Defaults and validation apply to its result. Callback
    * failures and cancellation reject preparation before dispatch.
    * @param config - provider/model route and optional concrete request controls.
    * @param signal - optional cancellation for adapter-owned capability lookup.
    * @param configure - pure control selection, called once before defaults and validation.
    * @returns a prepared config and its registration-bound stream entry point.
    */
    async prepareCall(config, signal, configure) {
      signal?.throwIfAborted();
      const { provider, model, ...controls } = config;
      const registration = this.registration(provider);
      const adapterCall = await registration.adapter.prepareCall(provider, model, signal);
      signal?.throwIfAborted();
      const modelInfo = this.normalizeModelInfo(registration, model, adapterCall.model);
      const proposed = configure === void 0 ? config : {
        ...configure(deepFreeze(structuredClone(controls)), deepFreeze(modelInfo)),
        provider,
        model
      };
      signal?.throwIfAborted();
      const resolved = this.resolveCallWithInfo(proposed, modelInfo);
      const resolvedConfig = deepFreeze(structuredClone(resolved.config));
      const context = resolved.context === void 0 ? void 0 : deepFreeze(structuredClone(resolved.context));
      const adapterDefaults = deepFreeze({
        ...proposed.reasoningEffort === void 0 && resolvedConfig.reasoningEffort !== void 0 ? { reasoningEffort: true } : {},
        ...proposed.maxTokens === void 0 && resolvedConfig.maxTokens !== void 0 ? { maxTokens: true } : {}
      });
      let dispatched = false;
      return Object.freeze({
        config: resolvedConfig,
        retryPolicy: registration.retryPolicy,
        adapterDefaults,
        ...context === void 0 ? {} : { context },
        ...modelInfo.inputModalities === void 0 ? {} : { inputModalities: Object.freeze([...modelInfo.inputModalities]) },
        ...modelInfo.systemPromptUpdate === void 0 ? {} : { systemPromptUpdate: modelInfo.systemPromptUpdate },
        ...modelInfo.toolUpdate === void 0 ? {} : { toolUpdate: modelInfo.toolUpdate },
        stream: (options) => {
          if (dispatched) throw new LlmError("a prepared LLM call can only be dispatched once", "INVALID_PREPARED_CALL");
          if (!callConfigEquals(options, resolvedConfig)) throw new LlmError("prepared LLM call config changed before adapter dispatch", "INVALID_PREPARED_CALL");
          dispatched = true;
          return this.streamWithRegistration(options, {
            registration,
            config: resolvedConfig,
            modelInfo,
            dispatch: (options2) => adapterCall.stream(options2)
          });
        }
      });
    }
    registration(provider) {
      const registration = this.adapters.get(provider);
      if (!registration) throw new LlmError(`no adapter registered for provider "${provider}"`, "NO_ADAPTER");
      return registration;
    }
    /** Remove replay state whose historical route is owned by another adapter. */
    forAdapter(options, adapter) {
      const messages = options.messages.map((message) => {
        if (message.role !== "assistant") return message;
        const source = message.source;
        if (source.replayState === void 0) return message;
        if (this.adapters.get(source.provider)?.adapter === adapter) return message;
        return freezeMessage({
          ...message,
          source: {
            kind: "model",
            provider: source.provider,
            model: source.model
          }
        });
      });
      if (messages.every((message, index) => message === options.messages[index])) return options;
      const filtered = {
        ...options,
        messages
      };
      return Object.isFrozen(options) ? deepFreeze(filtered) : filtered;
    }
    /**
    * Resolve the current execution-world read path of one durable file
    * reference through the mounted attachment and filesystem providers.
    */
    fileReadPath(ref) {
      let hostPath;
      try {
        hostPath = this.ctx.get("attachments")?.fileHostPath(ref);
      } catch {
        return;
      }
      if (hostPath === void 0) return void 0;
      return this.ctx.get("fs")?.processPathFromHostPath(hostPath);
    }
    /**
    * Final adapter boundary. Adapter selection, dispatch, iterator construction,
    * and iteration failures become one terminal failure chunk. Middleware and
    * downstream consumer failures remain thrown plugin or consumer errors.
    */
    async *adapterStream(options, prepared) {
      let iterator;
      try {
        const registration = prepared?.registration ?? this.registration(options.provider);
        const adapter = registration.adapter;
        let modelInfo;
        let resolvedConfig;
        let dispatch;
        if (prepared === void 0) {
          const adapterCall = await adapter.prepareCall(options.provider, options.model, options.signal);
          modelInfo = this.normalizeModelInfo(registration, options.model, adapterCall.model);
          resolvedConfig = this.resolveCallWithInfo(options, modelInfo).config;
          dispatch = (options2) => adapterCall.stream(options2);
        } else {
          modelInfo = prepared.modelInfo;
          resolvedConfig = prepared.config;
          dispatch = prepared.dispatch;
        }
        if (prepared !== void 0 && !callConfigEquals(options, resolvedConfig)) throw new LlmError("prepared LLM call config changed before adapter dispatch", "INVALID_PREPARED_CALL");
        const resolvedOptions = callConfigEquals(options, resolvedConfig) ? options : Object.isFrozen(options) ? deepFreeze({
          ...options,
          ...resolvedConfig
        }) : {
          ...options,
          ...resolvedConfig
        };
        let projectedMessages = resolvedOptions.messages;
        if (projectedMessages.some((message) => contentHasFile(message.content))) projectedMessages = projectFilesToText(projectedMessages, (ref) => this.fileReadPath(ref));
        if (modelInfo.inputModalities !== void 0 && !modelInfo.inputModalities.includes("image") && projectedMessages.some((message) => contentHasImage(message.content))) projectedMessages = projectImagesForTextModel(projectedMessages);
        const projectedTools = projectToolUpdates(projectedMessages, resolvedOptions.tools, modelInfo.toolUpdate, resolvedOptions.toolHistory);
        projectedMessages = projectedTools.messages;
        let projectedOptions = resolvedOptions;
        if (projectedMessages !== resolvedOptions.messages || projectedTools.tools !== resolvedOptions.tools) {
          projectedOptions = {
            ...resolvedOptions,
            messages: projectedMessages,
            ...projectedTools.tools === void 0 ? {} : { tools: projectedTools.tools }
          };
          if (Object.isFrozen(resolvedOptions)) deepFreeze(projectedOptions);
        }
        iterator = dispatch(this.forAdapter(projectedOptions, adapter))[Symbol.asyncIterator]();
      } catch (error) {
        yield adapterFailureChunk(error, options.signal);
        return;
      }
      let completed = false;
      try {
        while (true) {
          let item;
          try {
            const next = await iterator.next();
            item = next.done ? { done: true } : {
              done: false,
              value: next.value
            };
          } catch (error) {
            completed = true;
            yield adapterFailureChunk(error, options.signal);
            return;
          }
          if (item.done) {
            completed = true;
            return;
          }
          yield item.value;
        }
      } finally {
        if (!completed) {
          const close = iterator.return?.bind(iterator);
          if (close) await close();
        }
      }
    }
    /**
    * Stream one model call as raw chunks (token-level deltas). Replay state is
    * retained only when the same adapter instance owns its historical provider
    * and the target provider. Final adapter selection remains fixed through
    * asynchronous exact-model resolution and dispatch. Adapter selection,
    * dispatch, and iteration failures become terminal `error` or `aborted`
    * finish chunks; middleware, nested-call, cleanup, and consumer failures
    * remain thrown.
    * @param options - the full request; `options.provider` selects the adapter.
    * @returns the chunk stream, possibly wrapped by `llm/stream` listeners.
    */
    stream(options) {
      return this.streamWithRegistration(options);
    }
    streamWithRegistration(options, prepared) {
      return this.ctx.waterfall(this, "llm/stream", options, () => this.adapterStream(options, prepared));
    }
  };
})();
function adapterFailureChunk(error, signal) {
  const failure = normalizeLlmFailure(error);
  return {
    type: "finish",
    reason: signal?.aborted || failure.code === "ABORTED" ? {
      kind: "aborted",
      failure
    } : {
      kind: "error",
      failure
    }
  };
}
function detachDirectoryEntry(entry) {
  const { nativeAuth } = entry;
  return {
    ...entry,
    settingsPath: [...entry.settingsPath],
    ...entry.baseURLEnv === void 0 ? {} : { baseURLEnv: [...entry.baseURLEnv] },
    ...nativeAuth === void 0 ? {} : { nativeAuth: {
      ...nativeAuth,
      env: [...nativeAuth.env]
    } }
  };
}

// node_modules/@deepseek-ai/dsh-tools/lib/shared-B6s8-yfD.js
var ToolBatchExecutionError = class extends Error {
  partial;
  constructor(cause, partial) {
    super("Tool batch execution failed", { cause });
    this.partial = partial;
    this.name = "ToolBatchExecutionError";
  }
};
var ToolRegistryUnavailableError = class extends HarnessError {
  constructor() {
    super("The selected tool registry is unavailable. Load a native or PTC tool registry in this composition before running the agent.", "TOOL_REGISTRY_UNAVAILABLE");
    this.name = "ToolRegistryUnavailableError";
  }
};
var JsonSchemaError = class extends HarnessError {
  /** Individual schema violations in walk order. */
  violations;
  constructor(violations) {
    super(`unsupported JSON schema: ${violations.join("; ")}`, "UNSUPPORTED_SCHEMA");
    this.name = "JsonSchemaError";
    this.violations = violations;
  }
};
var CONSTRAINT_KEYWORDS = /* @__PURE__ */ new Set([
  "type",
  "oneOf",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "enum",
  "const"
]);
var ANNOTATION_KEYWORDS = /* @__PURE__ */ new Set([
  "description",
  "title",
  "default",
  "examples"
]);
var SCHEMA_TYPES = [
  "object",
  "array",
  "string",
  "number",
  "integer",
  "boolean",
  "null"
];
function hasIntrinsicConstructor2(prototype, name2) {
  const constructor = Object.getOwnPropertyDescriptor(prototype, "constructor")?.value;
  if (typeof constructor !== "function") return false;
  try {
    return constructor.name === name2 && constructor.prototype === prototype && Function.prototype.toString.call(constructor) === `function ${name2}() { [native code] }`;
  } catch {
    return false;
  }
}
function isIntrinsicObjectPrototype2(value) {
  return Object.getPrototypeOf(value) === null && hasIntrinsicConstructor2(value, "Object");
}
function isPlainJsonRecord(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  try {
    const prototype = Object.getPrototypeOf(value);
    return prototype === null || typeof prototype === "object" && isIntrinsicObjectPrototype2(prototype);
  } catch {
    return false;
  }
}
function hasPlainArrayPrototype2(value) {
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(prototype) || !hasIntrinsicConstructor2(prototype, "Array")) return false;
  const objectPrototype = Object.getPrototypeOf(prototype);
  return typeof objectPrototype === "object" && objectPrototype !== null && isIntrinsicObjectPrototype2(objectPrototype);
}
function hasOnlyEnumerableStringKeys(value) {
  try {
    return Reflect.ownKeys(value).every((key) => typeof key === "string" && Object.prototype.propertyIsEnumerable.call(value, key));
  } catch {
    return false;
  }
}
function isJsonSchemaRecord(value) {
  return isPlainJsonRecord(value) && hasOnlyEnumerableStringKeys(value);
}
function isPlainJsonArray(value) {
  if (!Array.isArray(value)) return false;
  try {
    if (!hasPlainArrayPrototype2(value) || Reflect.ownKeys(value).length !== value.length + 1) return false;
    for (let index = 0; index < value.length; index++) if (!Object.hasOwn(value, index)) return false;
    return true;
  } catch {
    return false;
  }
}
function isJsonNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && !Object.is(value, -0);
}
function scalarMatches(type, value) {
  switch (type) {
    case "string":
      return typeof value === "string";
    case "number":
      return isJsonNumber(value);
    case "integer":
      return isJsonNumber(value) && Number.isInteger(value);
    case "boolean":
      return typeof value === "boolean";
    case "null":
      return value === null;
    /* v8 ignore next -- JsonSchemaScalarType is closed; this retains compile-time exhaustiveness. */
    default:
      return assertNever(type, "JsonSchemaType");
  }
}
var ONE_OF_SIBLING_KEYWORDS = [
  "properties",
  "required",
  "additionalProperties",
  "items",
  "enum",
  "const"
];
function checkObjectSchemaTail(node, path, properties, violations) {
  const hasRequired = Object.hasOwn(node, "required");
  const required = hasRequired ? node.required : void 0;
  if (hasRequired) if (!isPlainJsonArray(required) || required.some((entry) => typeof entry !== "string")) violations.push(`${path}.required must be an array of strings`);
  else {
    const declared = isJsonSchemaRecord(properties) ? properties : {};
    for (const key of required) if (!Object.hasOwn(declared, key)) violations.push(`${path}.required names "${key}" which is not in properties`);
  }
  if (Object.hasOwn(node, "additionalProperties") && typeof node.additionalProperties !== "boolean") violations.push(`${path}.additionalProperties must be a boolean`);
}
function checkSchemaNode(root, rootPath, violations, seen) {
  const tasks = [{
    kind: "enter",
    node: root,
    path: rootPath
  }];
  for (let task = tasks.pop(); task !== void 0; task = tasks.pop()) {
    if (task.kind === "leave") {
      seen.delete(task.node);
      continue;
    }
    if (task.kind === "one-of-tail") {
      for (const key of ONE_OF_SIBLING_KEYWORDS) if (Object.hasOwn(task.node, key)) violations.push(`${task.path}.${key} is not supported beside oneOf`);
      continue;
    }
    if (task.kind === "object-tail") {
      checkObjectSchemaTail(task.node, task.path, task.properties, violations);
      continue;
    }
    const { node, path } = task;
    if (!isJsonSchemaRecord(node)) {
      violations.push(`${path} must be a schema object`);
      continue;
    }
    if (seen.has(node)) {
      violations.push(`${path} is circular`);
      continue;
    }
    seen.add(node);
    tasks.push({
      kind: "leave",
      node
    });
    for (const key of Object.keys(node)) {
      if (CONSTRAINT_KEYWORDS.has(key)) continue;
      if (ANNOTATION_KEYWORDS.has(key)) {
        try {
          if (!isJsonValue(node[key])) violations.push(`${path}.${key} annotation must be lossless JSON data`);
        } catch {
          violations.push(`${path}.${key} annotation must be lossless JSON data`);
        }
        continue;
      }
      violations.push(`${path}.${key} is not a supported keyword (subset: type/oneOf/properties/required/additionalProperties/items/enum/const + annotations)`);
    }
    if (Object.hasOwn(node, "description") && typeof node.description !== "string") violations.push(`${path}.description must be a string`);
    if (Object.hasOwn(node, "title") && typeof node.title !== "string") violations.push(`${path}.title must be a string`);
    const hasType = Object.hasOwn(node, "type");
    const hasOneOf = Object.hasOwn(node, "oneOf");
    if (hasType && hasOneOf) {
      violations.push(`${path} cannot declare both type and oneOf`);
      continue;
    }
    if (!hasType && !hasOneOf) {
      for (const key of ONE_OF_SIBLING_KEYWORDS) if (Object.hasOwn(node, key)) violations.push(`${path}.${key} requires type or oneOf`);
      continue;
    }
    if (hasOneOf) {
      const oneOf = node.oneOf;
      tasks.push({
        kind: "one-of-tail",
        node,
        path
      });
      if (!isPlainJsonArray(oneOf) || oneOf.length < 2) violations.push(`${path}.oneOf must be an array of at least two schemas`);
      else for (let index = oneOf.length - 1; index >= 0; index--) tasks.push({
        kind: "enter",
        node: oneOf[index],
        path: `${path}.oneOf[${index}]`
      });
      continue;
    }
    const type = node.type;
    if (typeof type !== "string" || !SCHEMA_TYPES.includes(type)) {
      violations.push(Array.isArray(type) ? `${path}.type must be a single type string (type arrays are not supported)` : `${path}.type must be one of ${SCHEMA_TYPES.join("/")}`);
      continue;
    }
    const schemaType = type;
    for (const [key, types] of Object.entries({
      properties: ["object"],
      required: ["object"],
      additionalProperties: ["object"],
      items: ["array"],
      enum: [
        "string",
        "number",
        "integer",
        "boolean",
        "null"
      ],
      const: [
        "string",
        "number",
        "integer",
        "boolean",
        "null"
      ]
    })) if (Object.hasOwn(node, key) && !types.includes(schemaType)) violations.push(`${path}.${key} is not supported on type "${schemaType}"`);
    switch (schemaType) {
      case "object": {
        const properties = Object.hasOwn(node, "properties") ? node.properties : void 0;
        tasks.push({
          kind: "object-tail",
          node,
          path,
          properties
        });
        if (Object.hasOwn(node, "properties")) if (!isJsonSchemaRecord(properties)) violations.push(`${path}.properties must be an object of schemas`);
        else {
          const entries = Object.entries(properties);
          for (let index = entries.length - 1; index >= 0; index--) {
            const entry = entries[index];
            if (entry === void 0) continue;
            tasks.push({
              kind: "enter",
              node: entry[1],
              path: `${path}.properties.${entry[0]}`
            });
          }
        }
        break;
      }
      case "array":
        if (Object.hasOwn(node, "items")) tasks.push({
          kind: "enter",
          node: node.items,
          path: `${path}.items`
        });
        break;
      case "string":
      case "number":
      case "integer":
      case "boolean":
      case "null": {
        const hasEnum = Object.hasOwn(node, "enum");
        const allowed = hasEnum ? node.enum : void 0;
        const enumValid = isPlainJsonArray(allowed) && allowed.length > 0 && allowed.every((entry) => scalarMatches(schemaType, entry));
        if (hasEnum && !enumValid) violations.push(`${path}.enum must be a non-empty array of ${schemaType} values`);
        const hasConst = Object.hasOwn(node, "const");
        const declaredConst = hasConst ? node.const : void 0;
        const constValid = scalarMatches(schemaType, declaredConst);
        if (hasConst) {
          if (!constValid) violations.push(`${path}.const must be a ${schemaType} value`);
          else if (enumValid && !allowed.includes(declaredConst)) violations.push(`${path}.const must be one of ${path}.enum when both are declared`);
        }
        break;
      }
      /* v8 ignore next -- schemaType was narrowed from the closed SCHEMA_TYPES table above. */
      default:
        assertNever(schemaType, "JsonSchemaType");
    }
  }
}
function assertSupportedJsonSchema(schema) {
  const violations = [];
  checkSchemaNode(schema, "schema", violations, /* @__PURE__ */ new Set());
  if (violations.length > 0) throw new JsonSchemaError(violations);
}
function safelyIsJsonValue(value) {
  try {
    return isJsonValue(value);
  } catch {
    return false;
  }
}
function diagnosticPath(path) {
  return path === "" ? "arguments" : path;
}
function propertyPath(path, key) {
  return path === "" ? key : `${path}.${key}`;
}
function losslessValueViolation(path) {
  return [`"${diagnosticPath(path)}" must be a lossless JSON value`];
}
function appendViolations(target, source) {
  for (const violation of source) target.push(violation);
}
function valueFrame(node, value, path) {
  return {
    node,
    value,
    path,
    catches: false,
    phase: "start",
    children: [],
    childIndex: 0,
    violations: [],
    tailViolations: [],
    matches: 0
  };
}
function checkScalarValue(node, value, path) {
  const allowed = Object.hasOwn(node, "enum") ? node.enum : void 0;
  if (allowed !== void 0 && !allowed.includes(value)) return [`"${diagnosticPath(path)}" must be one of ${JSON.stringify(allowed)}`];
  if (Object.hasOwn(node, "const") && value !== node.const) return [`"${diagnosticPath(path)}" must be ${JSON.stringify(node.const)}`];
  return [];
}
function checkValue(schema, value, path) {
  const frames = [valueFrame(schema, value, path)];
  let rootResult;
  const receive = (result) => {
    const parent = frames.at(-1);
    if (parent === void 0) {
      rootResult = result;
      return;
    }
    if (parent.kind === "oneOf") {
      if (result.length === 0) parent.matches++;
    } else appendViolations(parent.violations, result);
  };
  const finish = (result) => {
    frames.pop();
    receive(result);
  };
  while (frames.length > 0) {
    const frame = frames.at(-1);
    if (frame === void 0) break;
    try {
      if (frame.phase === "children") {
        if (frame.childIndex < frame.children.length) {
          const child = frame.children[frame.childIndex];
          if (child === void 0) throw new Error("missing schema-value child frame");
          frame.childIndex++;
          frames.push(valueFrame(child.node, child.value, child.path));
          continue;
        }
        if (frame.kind === "oneOf") {
          finish(frame.matches === 1 ? [] : [`"${diagnosticPath(frame.path)}" must match exactly one oneOf branch (matched ${frame.matches})`]);
          continue;
        }
        appendViolations(frame.violations, frame.tailViolations);
        if (frame.violations.length > 0) finish(frame.violations);
        else if (frame.kind === "object") finish(safelyIsJsonValue(frame.value) ? [] : [`"${diagnosticPath(frame.path)}" must be a lossless JSON object`]);
        else finish(safelyIsJsonValue(frame.value) ? [] : [`"${diagnosticPath(frame.path)}" must be a dense lossless JSON array`]);
        continue;
      }
      const nodeType = Object.hasOwn(frame.node, "type") ? frame.node.type : void 0;
      frame.catches = !(nodeType !== void 0 && !SCHEMA_TYPES.includes(nodeType));
      const oneOf = Object.hasOwn(frame.node, "oneOf") ? frame.node.oneOf : void 0;
      if (oneOf !== void 0) {
        frame.kind = "oneOf";
        frame.children = Array.from(oneOf, (branch) => ({
          node: branch,
          value: frame.value,
          path: frame.path
        }));
        frame.childIndex = 0;
        frame.matches = 0;
        frame.phase = "children";
        continue;
      }
      if (nodeType === void 0) {
        finish(safelyIsJsonValue(frame.value) ? [] : losslessValueViolation(frame.path));
        continue;
      }
      switch (nodeType) {
        case "object": {
          if (!isPlainJsonRecord(frame.value)) {
            finish([`"${diagnosticPath(frame.path)}" must be an object`]);
            break;
          }
          const properties = Object.hasOwn(frame.node, "properties") ? frame.node.properties ?? {} : {};
          const violations = [];
          const required = Object.hasOwn(frame.node, "required") ? frame.node.required ?? [] : [];
          for (const key of required) if (!Object.hasOwn(frame.value, key) || frame.value[key] === void 0) violations.push(`missing required property "${propertyPath(frame.path, key)}"`);
          const children = [];
          for (const [key, child] of Object.entries(properties)) {
            if (!Object.hasOwn(frame.value, key) || frame.value[key] === void 0) continue;
            children.push({
              node: child,
              value: frame.value[key],
              path: propertyPath(frame.path, key)
            });
          }
          const tailViolations = [];
          if (Object.hasOwn(frame.node, "additionalProperties") && frame.node.additionalProperties === false) {
            for (const key of Object.keys(frame.value)) if (!Object.hasOwn(properties, key)) tailViolations.push(`"${propertyPath(frame.path, key)}" is not a declared property (additionalProperties: false)`);
          }
          frame.kind = "object";
          frame.children = children;
          frame.childIndex = 0;
          frame.violations = violations;
          frame.tailViolations = tailViolations;
          frame.phase = "children";
          break;
        }
        case "array": {
          if (!Array.isArray(frame.value)) {
            finish([`"${diagnosticPath(frame.path)}" must be an array`]);
            break;
          }
          const items = Object.hasOwn(frame.node, "items") ? frame.node.items : void 0;
          const children = items === void 0 ? [] : frame.value.flatMap((entry, index) => [{
            node: items,
            value: entry,
            path: `${frame.path}[${index}]`
          }]);
          frame.kind = "array";
          frame.children = children;
          frame.childIndex = 0;
          frame.violations = [];
          frame.phase = "children";
          break;
        }
        case "string":
          finish(typeof frame.value === "string" ? checkScalarValue(frame.node, frame.value, frame.path) : [`"${diagnosticPath(frame.path)}" must be a string`]);
          break;
        case "number":
          finish(typeof frame.value !== "number" ? [`"${diagnosticPath(frame.path)}" must be a number`] : !isJsonNumber(frame.value) ? [`"${diagnosticPath(frame.path)}" must be a finite JSON number`] : checkScalarValue(frame.node, frame.value, frame.path));
          break;
        case "integer":
          finish(!isJsonNumber(frame.value) || !Number.isInteger(frame.value) ? [`"${diagnosticPath(frame.path)}" must be an integer`] : checkScalarValue(frame.node, frame.value, frame.path));
          break;
        case "boolean":
          finish(typeof frame.value === "boolean" ? checkScalarValue(frame.node, frame.value, frame.path) : [`"${diagnosticPath(frame.path)}" must be a boolean`]);
          break;
        case "null":
          finish(frame.value === null ? checkScalarValue(frame.node, frame.value, frame.path) : [`"${diagnosticPath(frame.path)}" must be null`]);
          break;
        default:
          finish(assertNever(nodeType, "JsonSchemaType"));
      }
    } catch (error) {
      let failed = frames.pop();
      while (failed !== void 0 && !failed.catches) failed = frames.pop();
      if (failed === void 0) throw error;
      receive(losslessValueViolation(failed.path));
    }
  }
  return rootResult ?? losslessValueViolation(path);
}
function validateJsonSchemaValue(schema, value, path = "value") {
  return checkValue(schema, value, path);
}
var APPROVAL_ERROR_NAME = "ApprovalError";
var APPROVAL_REJECTED = "APPROVAL_REJECTED";
var APPROVAL_CANCELLED = "APPROVAL_CANCELLED";
var APPROVAL_UNAVAILABLE = "APPROVAL_UNAVAILABLE";
var RUN_CODE_NAME = "run_code";
var ToolCompositionError = class extends HarnessError {
  /**
  * @param message - names the ambiguous tool or the inclusion cycle.
  */
  constructor(message) {
    super(message, "INVALID_TOOL_COMPOSITION");
    this.name = "ToolCompositionError";
  }
};
var TOOL_ABORTED = "ABORTED";
var TOOL_ABORTED_BEFORE_DISPATCH = "ABORTED_BEFORE_DISPATCH";
var ToolNotFoundError = class extends HarnessError {
  /**
  * @param toolName - the name the caller asked for.
  * @param callable - the entries the caller can call directly, which the message
  *   lists; given when the name is a tool the caller can reach only from those
  *   entries, such as a program binding, and omitted otherwise. An empty list
  *   adds nothing to the message.
  */
  constructor(toolName, callable = []) {
    super(callable.length === 0 ? `unknown tool "${toolName}"` : `unknown tool "${toolName}"; tools you can call directly: ${callable.join(", ")}`, "UNKNOWN_TOOL");
    this.name = "ToolNotFoundError";
  }
};
var ToolOutputError = class extends HarnessError {
  /** Schema/value violations in validation order. */
  violations;
  constructor(toolName, violations) {
    super(`tool "${toolName}" returned invalid output: ${violations.join("; ")}`, "INVALID_TOOL_OUTPUT");
    this.name = "ToolOutputError";
    this.violations = violations;
  }
};
var AmbiguousCandidate = class {
  definitions;
  /** @param definitions - the conflicting definitions in the order the place offers them. */
  constructor(definitions) {
    this.definitions = definitions;
  }
};
function mergeToolCandidate(existing, definition) {
  if (existing === void 0 || existing === definition) return definition;
  const definitions = existing instanceof AmbiguousCandidate ? existing.definitions : [existing];
  return definitions.includes(definition) ? existing : new AmbiguousCandidate([...definitions, definition]);
}
function assertToolDefinition(definition) {
  const name2 = definition.name;
  const output = definition.output;
  if (output === void 0 || typeof output !== "object" || typeof output.render !== "function" || output.presentationMeta !== void 0 && typeof output.presentationMeta !== "function") throw new TypeError(`tool "${name2}" must declare output { schema, render, presentationMeta? }`);
  assertSupportedJsonSchema(output.schema);
  const timeoutMs = definition.timeoutMs;
  if (timeoutMs !== void 0 && (!Number.isFinite(timeoutMs) || timeoutMs <= 0)) throw new TypeError(`tool "${name2}" timeoutMs must be a positive finite number`);
  if (name2 === "run_code") throw new Error(`tool name "${RUN_CODE_NAME}" is reserved for the PTC program entry and cannot be registered or shadowed`);
}
function collectToolCandidates(own, sources, scope) {
  const candidates = /* @__PURE__ */ new Map();
  const add = (definition) => {
    candidates.set(definition.name, mergeToolCandidate(candidates.get(definition.name), definition));
  };
  for (const definition of own) add(definition);
  for (const source of sources) for (const definition of source.getAll(scope)) add(definition);
  return candidates;
}
function findToolCandidate(own, sources, name2, scope) {
  let found = own;
  for (const source of sources) {
    const definition = source.get(name2, scope);
    if (definition !== void 0) found = mergeToolCandidate(found, definition);
  }
  return found;
}
function resolveToolCandidate(name2, candidate) {
  if (candidate instanceof AmbiguousCandidate) throw ambiguousTool(name2, candidate);
  return candidate;
}
function resolveToolCandidates(candidates) {
  const definitions = [];
  for (const [name2, candidate] of candidates) {
    if (candidate instanceof AmbiguousCandidate) throw ambiguousTool(name2, candidate);
    definitions.push(candidate);
  }
  return definitions;
}
function listToolCandidates(candidates) {
  return [...candidates.values()].flatMap((candidate) => candidate instanceof AmbiguousCandidate ? candidate.definitions : [candidate]);
}
function resolveToolList(definitions) {
  return resolveToolCandidates(collectToolCandidates(definitions, [], void 0));
}
function ambiguousTool(name2, candidate) {
  return new ToolCompositionError(`tool "${name2}" has several definitions in the scope that decides it (described as ${candidate.definitions.map((definition) => JSON.stringify(summaryLine(definition.description))).join(", ")}); register or include one definition per name`);
}
function summaryLine(description) {
  const line = description.split("\n", 1).join("");
  return line.length > 80 ? `${line.slice(0, 79)}\u2026` : line;
}
async function executeToolBatch(input, pipeline) {
  const { calls: toolCalls, signal, agent, toolStep, maxParallelToolCalls } = input;
  if (maxParallelToolCalls !== void 0 && (!Number.isInteger(maxParallelToolCalls) || maxParallelToolCalls < 1)) throw new RangeError("maxParallelToolCalls must be a positive integer");
  const settlement = new BatchSettlement(input);
  try {
    const planned = toolCalls.map((block) => ({
      block,
      exec: {
        callId: block.id,
        name: block.name,
        arguments: parseArguments(block.arguments),
        ...agent === void 0 ? {} : { agent },
        ...toolStep === void 0 ? {} : { toolStep },
        signal
      }
    }));
    let next = 0;
    let concluded = false;
    while (next < planned.length) {
      const first = planned[next];
      const mode = pipeline.executionMode(first.exec).kind;
      const group = mode === "parallel" ? planned.slice(next) : [first];
      const outcome = await runGroup(pipeline, settlement, maxParallelToolCalls ?? 10, group, mode, signal);
      next += outcome.consumed;
      concluded ||= outcome.concluded;
      if (outcome.aborted) {
        for (const call of planned.slice(next)) settlement.skip(call.block);
        return settlement.result(concluded);
      }
    }
    return settlement.result(concluded);
  } catch (error) {
    throw new ToolBatchExecutionError(error, settlement.result());
  }
}
function parseArguments(raw) {
  try {
    return raw ? JSON.parse(raw) : {};
  } catch (_error) {
    return raw;
  }
}
async function runGroup(pipeline, settlement, maxParallelToolCalls, group, mode, signal) {
  const slots = group.map(() => void 0);
  const callSeqs = group.map(() => void 0);
  let nextToStart = 0;
  let committed = 0;
  let started = 0;
  let aborted = signal.aborted;
  let concluded = false;
  let schedulerFailure;
  const throwSchedulerFailure = () => {
    if (schedulerFailure !== void 0) throw schedulerFailure.error;
  };
  const commitReady = async () => {
    while (committed < group.length) {
      const slot = slots[committed];
      if (slot === void 0) break;
      const call = group[committed];
      const result = await pipeline.complete(slot.exec, slot);
      settlement.commit(call.block, result, callSeqs[committed]);
      concluded ||= result.concludesTurn === true;
      committed++;
    }
  };
  const inFlight = /* @__PURE__ */ new Map();
  const startCall = async (index) => {
    const call = group[index];
    callSeqs[index] = settlement.start(call.block);
    started++;
    const prepared = await pipeline.prepare(call.exec);
    throwSchedulerFailure();
    switch (prepared.kind) {
      case "dispatch": {
        const promise = pipeline.dispatch(prepared.exec).then((outcome) => {
          slots[index] = {
            ...outcome,
            exec: prepared.exec
          };
          return index;
        }, (error) => {
          schedulerFailure ??= { error };
          return index;
        });
        inFlight.set(index, promise);
        break;
      }
      case "post-result":
      case "final-result":
        slots[index] = prepared;
        break;
      /* v8 ignore next -- closed-union exhaustiveness guard */
      default:
        assertNever(prepared, "tool-call scheduler prepare result");
    }
  };
  const fillPool = async () => {
    while (!aborted && nextToStart < group.length && inFlight.size < maxParallelToolCalls) {
      const nextCall = group[nextToStart];
      if (nextToStart > 0 && mode === "parallel" && pipeline.executionMode(nextCall.exec).kind !== "parallel") break;
      await startCall(nextToStart);
      nextToStart++;
      throwSchedulerFailure();
      await commitReady();
      throwSchedulerFailure();
      if (signal.aborted) aborted = true;
    }
  };
  try {
    await fillPool();
    while (inFlight.size > 0) {
      const settledIndex = await Promise.race(inFlight.values());
      inFlight.delete(settledIndex);
      throwSchedulerFailure();
      await commitReady();
      throwSchedulerFailure();
      if (signal.aborted) aborted = true;
      await fillPool();
    }
  } catch (error) {
    schedulerFailure ??= { error };
    await Promise.allSettled(inFlight.values());
    throw schedulerFailure.error;
  }
  if (aborted) {
    for (const call of group.slice(started)) settlement.skip(call.block);
    return {
      consumed: group.length,
      aborted: true,
      concluded
    };
  }
  if (committed !== started) throw new Error("tool-call scheduler: uncommitted settled calls");
  return {
    consumed: started,
    aborted: false,
    concluded
  };
}
var BatchSettlement = class {
  input;
  results = [];
  contexts = [];
  constructor(input) {
    this.input = input;
  }
  start(block) {
    if (this.input.log === void 0) return void 0;
    const { agent, log: { turn, step } } = this.input;
    return agent.session.append("tool/call", {
      turn,
      step,
      callId: block.id,
      name: block.name,
      arguments: block.arguments
    }).seq;
  }
  commit(block, result, callSeq) {
    if (this.input.log !== void 0) {
      const { agent, log: { turn, step } } = this.input;
      agent.session.append("tool/result", {
        turn,
        step,
        message: createToolResultMessage({
          callId: block.id,
          content: result.content,
          isError: result.isError
        }),
        ...result.error?.info ? { error: result.error.info } : {},
        ...result.meta !== void 0 ? { meta: result.meta } : {}
      }, {
        surfaceOp: "append",
        sourceEventSeqs: [callSeq]
      });
    }
    this.results.push({
      callId: block.id,
      result
    });
    this.contexts.push(...result.additionalContexts ?? []);
  }
  skip(block) {
    this.commit(block, {
      content: [{
        type: "text",
        text: "Error: tool call aborted before dispatch"
      }],
      isError: true,
      error: {
        message: "tool call aborted before dispatch",
        info: {
          name: "AbortError",
          code: TOOL_ABORTED_BEFORE_DISPATCH
        }
      }
    }, this.start(block));
  }
  result(concluded = this.results.some(({ result }) => result.concludesTurn === true)) {
    return {
      results: this.results,
      additionalContexts: this.contexts,
      concluded
    };
  }
};
var ToolExecutionPipeline = class {
  ctx;
  source;
  tools;
  /**
  * @param ctx - registry context owning policy events and approval lookup.
  * @param source - registry lookup and refusals for every call this pipeline runs.
  */
  constructor(ctx, source) {
    this.ctx = ctx;
    this.source = source;
    this.tools = ctx.tools;
  }
  resolveExecution(exec) {
    return this.source.get(exec.name, exec.agent, exec.toolStep);
  }
  /**
  * Run one source lookup or refusal for a call being prepared or dispatched.
  * A composition failure, such as two definitions that appear under the
  * call's name during a step, is logged once with its message, and the call
  * fails with a message the model can act on.
  * @param call - name, call id, and Agent of the call the lookup serves.
  * @param lookup - source lookup or refusal.
  * @returns the lookup result.
  * @throws ToolCompositionError with the model-facing message when the lookup meets a composition failure.
  */
  lookup(call, lookup) {
    try {
      return lookup();
    } catch (error) {
      if (!(error instanceof ToolCompositionError)) throw error;
      const caller = call.agent === void 0 ? "" : ` from Agent ${call.agent.id}`;
      this.ctx.logger.warn(`tool "${call.name}" (call ${call.callId}${caller}) cannot run: ${error.message}`);
      throw new ToolCompositionError(`tool "${call.name}" cannot run because it is misconfigured in this environment; do not retry it; use another tool or tell the user`);
    }
  }
  /**
  * The definition prepare captured for one call, while the source still offers exactly it; checked as dispatch starts.
  * @throws ToolNotFoundError when prepare captured none or the source now resolves another definition or none.
  * @throws ToolCompositionError when the lookup meets a composition failure.
  */
  capturedDefinition(exec) {
    const definition = this.dispatchedDefinition(exec);
    if (this.lookup(exec, () => this.resolveExecution(exec)) !== definition) throw new ToolNotFoundError(exec.name);
    return definition;
  }
  /**
  * The definition whose output contract a dispatched call's result follows. A
  * call that started keeps it even if its source withdraws the tool meanwhile.
  * @throws ToolNotFoundError when prepare captured no definition.
  */
  dispatchedDefinition(exec) {
    const definition = exec.definition;
    if (definition === void 0) throw new ToolNotFoundError(exec.name);
    return definition;
  }
  /** Context deferred by a running tool body, keyed by its scheduler-owned execution. */
  deferredContexts = /* @__PURE__ */ new WeakMap();
  /** Executions whose tool body declared the current turn complete. */
  concludingExecutions = /* @__PURE__ */ new WeakSet();
  /** Original caller cancellation, kept outside the wrapper-mutable execution object. */
  cancellationStates = /* @__PURE__ */ new WeakMap();
  /** Definition-owned final content transform snapshotted before policy begins. */
  contentFinalizers = /* @__PURE__ */ new WeakMap();
  /** Execution-prepared content installed before post-execute policy. */
  contentProjectors = /* @__PURE__ */ new WeakMap();
  /**
  * Classify a pending call through the caller's visible tool definition. Only
  * an exact `true` is parallel; unknown, hidden, undeclared, invalid, or
  * throwing classifiers are exclusive, and so is a call whose lookup throws,
  * which preparation then fails alone.
  * @param exec - call name, parsed arguments, and optional agent scope.
  * @returns the fail-closed scheduling mode.
  */
  executionMode(exec) {
    try {
      const tool = this.resolveExecution(exec);
      if (!tool?.isConcurrencySafe) return { kind: "exclusive" };
      return tool.isConcurrencySafe(exec.arguments) === true ? { kind: "parallel" } : { kind: "exclusive" };
    } catch {
      return { kind: "exclusive" };
    }
  }
  createExecution(exec) {
    const deferredContexts = [];
    const token = createExecutionToken();
    const callId = exec.callId;
    const rootCallId = exec.rootCallId ?? callId;
    const name2 = exec.name;
    const agent = exec.agent;
    const parent = exec.parent;
    const signal = exec.signal;
    let visible;
    let refusal;
    try {
      const call = {
        name: name2,
        callId,
        ...agent !== void 0 ? { agent } : {}
      };
      visible = this.lookup(call, () => this.source.get(name2, agent, exec.toolStep));
      const rejection = this.lookup(call, () => this.source.reject?.(exec));
      if (rejection !== void 0) refusal = { error: rejection };
    } catch (error) {
      refusal = { error };
    }
    if (refusal !== void 0) visible = void 0;
    const concludingExecutions = this.concludingExecutions;
    const base = {
      token,
      callId,
      rootCallId,
      name: name2,
      signal,
      ...agent !== void 0 ? { agent } : {},
      ...exec.toolStep !== void 0 ? { toolStep: exec.toolStep } : {},
      ...visible !== void 0 ? { definition: visible } : {},
      ...parent !== void 0 ? { parent } : {},
      ...exec.schema !== void 0 ? { schema: exec.schema } : {},
      deferContext(context) {
        deferredContexts.push(context);
      },
      concludeTurn() {
        concludingExecutions.add(this);
      }
    };
    const capturedFinalizer = visible?.finalizeContent?.bind(visible);
    const capturedProjector = visible?.projectContent?.bind(visible);
    try {
      const detached = snapshotJsonValue(exec.arguments);
      if (detached === void 0) throw new TypeError("tool execution arguments must be losslessly JSON-serializable");
      const execution = {
        ...base,
        arguments: deepFreeze(detached)
      };
      this.deferredContexts.set(execution, deferredContexts);
      this.contentFinalizers.set(execution, capturedFinalizer);
      this.cancellationStates.set(execution, {
        callerSignal: signal,
        bodyInvoked: false
      });
      if (refusal !== void 0) return {
        kind: "final-result",
        exec: execution,
        result: signal.aborted ? toolAbortedBeforeDispatchResult() : toolErrorResult(refusal.error)
      };
      this.contentProjectors.set(execution, capturedProjector);
      return {
        kind: "ready",
        exec: execution
      };
    } catch (error) {
      const execution = {
        ...base,
        arguments: void 0
      };
      this.contentFinalizers.set(execution, capturedFinalizer);
      return {
        kind: "final-result",
        exec: execution,
        result: toolErrorResult(error)
      };
    }
  }
  /**
  * Snapshot input, assign its correlation token, settle a call the source
  * refuses, and run ordered pre-execute policy and guards for the others.
  * A refused call reaches no policy, approval, guard, or execution wrapper.
  * Cancellation skips a body that has not started and takes precedence over
  * a refusal.
  * @param input - the caller-supplied execution input.
  * @returns the prepared execution plus the next scheduler stage.
  */
  async prepare(input) {
    const created = this.createExecution(input);
    if (created.kind !== "ready") return created;
    const exec = created.exec;
    if (this.callerCancelled(exec)) return {
      kind: "final-result",
      exec,
      result: toolAbortedBeforeDispatchResult()
    };
    try {
      const carrier = scopeTarget(this.tools, exec.agent);
      const gate = await this.ctx.waterfall(carrier, "tools/pre-execute", exec, () => Promise.resolve({ kind: "allow" }));
      const askResolution = gate.kind === "ask" ? await this.serviceAsk(exec, gate) : {
        decision: gate,
        approvalCancelled: false
      };
      const { decision } = askResolution;
      if (this.callerCancelled(exec) && askResolution.approvalCancelled) return {
        kind: "post-result",
        exec,
        result: toolAbortedBeforeDispatchResult()
      };
      if (decision.kind === "cancel") return {
        kind: "post-result",
        exec,
        result: toolAbortedBeforeDispatchResult()
      };
      const denial = decision.kind === "allow" ? this.tools.checkGuards(exec) : decision;
      if (denial !== void 0) {
        const { reason: denialReason, info: denialInfo } = denial;
        return {
          kind: "post-result",
          exec,
          result: this.materializeFinalResult({
            content: [{
              type: "text",
              text: `Error: ${denialReason}`
            }],
            isError: true,
            error: {
              message: denialReason,
              ...denialInfo === void 0 ? {} : { info: denialInfo }
            }
          })
        };
      }
      if (this.callerCancelled(exec)) return {
        kind: "post-result",
        exec,
        result: toolAbortedBeforeDispatchResult()
      };
      return {
        kind: "dispatch",
        exec
      };
    } catch (error) {
      return {
        kind: "final-result",
        exec,
        result: toolErrorResult(error)
      };
    }
  }
  /** Whether the original caller signal is currently aborted. */
  callerCancelled(exec) {
    const state = this.cancellationStates.get(exec);
    if (state === void 0) throw new Error("tool registry scheduler invariant violated: missing cancellation state");
    return state.callerSignal.aborted;
  }
  /** Canonical cancellation outcome selected by whether the tool body started. */
  cancellationResult(exec, prior) {
    const state = this.cancellationStates.get(exec);
    if (state === void 0) throw new Error("tool registry scheduler invariant violated: missing cancellation state");
    return state.bodyInvoked ? toolAbortedResult(prior) : toolAbortedBeforeDispatchResult(prior);
  }
  /**
  * Dispatch the registered body with the original caller signal fused back
  * into any around-wrapper replacement. Cancellation never abandons the body:
  * a started promise reaches quiescence before its outcome becomes `ABORTED`.
  * After cancellation, a thrown signal reason or an `Error` named
  * `AbortError` without `HarnessError` identity keeps its message and gains
  * the `ABORTED` identity, whichever operation inside the body aborted; a
  * thrown `HarnessError` and any other failure stay unchanged.
  */
  async dispatchToolBody(exec) {
    const state = this.cancellationStates.get(exec);
    if (state === void 0) throw new Error("tool registry scheduler invariant violated: missing cancellation state");
    const wrapperSignal = exec.signal;
    const fused = fuseToolSignals(state.callerSignal, wrapperSignal);
    const signal = fused.signal;
    if (isAborted(signal)) {
      fused.dispose();
      return toolAbortedBeforeDispatchResult();
    }
    exec.signal = signal;
    try {
      const tool = this.capturedDefinition(exec);
      state.bodyInvoked = true;
      const returned = await tool.execute(exec.arguments, exec);
      const result = this.createSuccessResult(exec, tool, returned);
      return isAborted(signal) ? toolAbortedResult(result) : result;
    } catch (error) {
      return isAborted(signal) && isUnclassifiedCancellation(error, signal) ? toolErrorResult(error, {
        name: "AbortError",
        code: TOOL_ABORTED
      }) : toolErrorResult(error);
    } finally {
      fused.dispose();
      exec.signal = wrapperSignal;
    }
  }
  /**
  * Run around-dispatch and the tool body. Tool and unknown-tool failures still
  * receive post-execute; pipeline failures are already final. Started bodies
  * drain on cancellation before a successful outcome becomes `ABORTED`. After
  * caller cancellation, a wrapper that throws the caller signal's reason or an
  * `Error` named `AbortError` without `HarnessError` identity keeps its message
  * and gains `ABORTED`, or `ABORTED_BEFORE_DISPATCH` when the body never
  * started; a wrapper's `HarnessError` and other failures stay unchanged.
  * @param exec - the execution returned by this pipeline's prepare stage.
  * @returns whether the result still needs post-execute.
  */
  async dispatch(exec) {
    try {
      const mutableExec = exec;
      const carrier = scopeTarget(this.tools, exec.agent);
      const result = await this.ctx.waterfall(carrier, "tools/execute", mutableExec, () => this.dispatchToolBody(mutableExec));
      const normalized = this.normalizeDispatchResult(exec, result);
      const deferredContexts = this.deferredContexts.get(exec);
      if (deferredContexts === void 0) throw new Error("tool registry scheduler invariant violated: unprepared execution");
      const resultWithDeferredContexts = deferredContexts.length === 0 ? normalized : this.markCanonical(exec, {
        ...normalized,
        additionalContexts: [...deferredContexts, ...normalized.additionalContexts ?? []]
      });
      return {
        kind: "post-result",
        result: this.callerCancelled(exec) && !resultWithDeferredContexts.isError ? this.cancellationResult(exec, resultWithDeferredContexts) : resultWithDeferredContexts
      };
    } catch (error) {
      return {
        kind: "final-result",
        result: this.wrapperFailureResult(exec, error)
      };
    }
  }
  /** Classify a failure thrown around dispatch; see {@link dispatch}. */
  wrapperFailureResult(exec, error) {
    const state = this.cancellationStates.get(exec);
    if (state === void 0) throw new Error("tool registry scheduler invariant violated: missing cancellation state");
    if (!isAborted(state.callerSignal) || !isUnclassifiedCancellation(error, state.callerSignal)) return toolErrorResult(error);
    return toolErrorResult(error, {
      name: "AbortError",
      code: state.bodyInvoked ? TOOL_ABORTED : TOOL_ABORTED_BEFORE_DISPATCH
    });
  }
  /**
  * Run post-execute when required, apply definition-owned content finalization,
  * and publish the lossless, frozen result. Policy and finalization failures
  * become error results. Cancellation replaces a successful outcome before
  * final materialization; tool-owned errors remain intact.
  * @param exec - the execution returned by this pipeline's prepare stage.
  * @param outcome - the preparation or dispatch result awaiting completion.
  * @returns the same materialized result delivered to final observers.
  */
  async complete(exec, outcome) {
    switch (outcome.kind) {
      case "final-result":
        return this.finish(exec, outcome.result);
      case "post-result":
        break;
      /* v8 ignore next -- closed-union exhaustiveness guard */
      default:
        return assertNever(outcome, "scheduled tool outcome");
    }
    const { result } = outcome;
    try {
      const project = this.contentProjectors.get(exec);
      this.contentProjectors.delete(exec);
      const content = project?.(exec, result);
      const projected = content === void 0 ? result : this.markCanonical(exec, this.materializeFinalResult({
        ...result,
        content
      }));
      const postResult = await this.postExecute(exec, projected);
      return this.finish(exec, this.callerCancelled(exec) && !postResult.isError ? this.cancellationResult(exec, postResult) : postResult);
    } catch (error) {
      return this.finish(exec, toolErrorResult(error));
    }
  }
  /**
  * Materialize the candidate, apply definition-owned content finalization,
  * then materialize and notify the authoritative result.
  * @param exec - the prepared execution.
  * @param result - final result.
  * @returns the materialized final result.
  * @internal
  */
  finish(exec, result) {
    let materializedResult;
    try {
      materializedResult = this.materializeFinalResult(result);
    } catch (error) {
      materializedResult = this.materializeFinalResult(toolErrorResult(error));
    }
    let finalResult;
    try {
      finalResult = this.materializeFinalResult(this.applyFinalContent(exec, materializedResult));
    } catch (error) {
      finalResult = this.materializeFinalResult(toolErrorResult(error));
    }
    this.notifyResult(exec, finalResult);
    return finalResult;
  }
  /** Apply the snapshotted tool-owned content transform without exposing other result fields. */
  applyFinalContent(exec, result) {
    const finalizeContent = this.contentFinalizers.get(exec);
    if (finalizeContent === void 0) return result;
    const content = finalizeContent(exec, result);
    return content === void 0 ? result : {
      ...result,
      content
    };
  }
  /** Notify observers without exposing a mutation or error channel into the outcome. */
  notifyResult(exec, result) {
    Object.freeze(exec);
    const { name: toolName, callId } = exec;
    const reportFailure = (error) => {
      this.ctx.logger.warn(`tool "${toolName}" (${callId}): tools/result observer failed: ${toolErrorMessage(error)}`);
    };
    const callbacks = this.ctx.events.dispatch("emit", [
      scopeTarget(this.tools, exec.agent),
      "tools/result",
      exec,
      result
    ]);
    for (const callback of callbacks) try {
      const returned = callback(exec, result);
      Promise.resolve(returned).catch(reportFailure);
    } catch (error) {
      reportFailure(error);
    }
  }
  /**
  * Resolve an `ask` decision to allow/deny through the approval seam. The
  * seam is consumed opportunistically with `ctx.get('approval')` — a
  * deployment that composes no ApprovalService keeps the historical degrade
  * to deny, and an unmount mid-session degrades the same way on the next ask.
  * An agent-less execution also degrades: without an agent there is no
  * session to audit to and no UI to route to. Otherwise the outcome maps
  * one-to-one — `allowed-once` proceeds; the three non-grants deny with
  * distinct reasons so the model can tell a human "no" from an absent
  * approval channel. Every denial carries `ApprovalError` with
  * `APPROVAL_REJECTED`, `APPROVAL_CANCELLED`, or `APPROVAL_UNAVAILABLE`.
  */
  async serviceAsk(exec, ask) {
    const approval = this.ctx.get("approval");
    if (approval === void 0) return {
      decision: approvalDenial(ask.reason ?? `tool "${exec.name}" requires approval (not yet supported)`, APPROVAL_UNAVAILABLE),
      approvalCancelled: false
    };
    if (exec.agent === void 0) return {
      decision: approvalDenial(`tool "${exec.name}" requires approval, but the call has no agent to route it through`, APPROVAL_UNAVAILABLE),
      approvalCancelled: false
    };
    const outcome = await approval.request({
      agent: exec.agent,
      toolName: exec.name,
      callId: exec.callId,
      ...ask.reason !== void 0 ? { reason: ask.reason } : {},
      ...ask.displayReason !== void 0 ? { displayReason: ask.displayReason } : {},
      signal: exec.signal
    });
    switch (outcome) {
      case "allowed-once":
        return {
          decision: { kind: "allow" },
          approvalCancelled: false
        };
      case "rejected":
        return {
          decision: approvalDenial(`the user rejected tool "${exec.name}"`, APPROVAL_REJECTED),
          approvalCancelled: false
        };
      case "cancelled":
        return {
          decision: approvalDenial(`approval for tool "${exec.name}" was cancelled`, APPROVAL_CANCELLED),
          approvalCancelled: true
        };
      case "unavailable":
        return {
          decision: approvalDenial(`tool "${exec.name}" requires approval, but no approval channel is available`, APPROVAL_UNAVAILABLE),
          approvalCancelled: false
        };
      default:
        return assertNever(outcome, "ApprovalOutcome");
    }
  }
  /**
  * Run the `tools/post-execute` waterfall over a dispatched `result` and apply
  * its {@link PostToolDecision}: `accept` keeps the call successful (replacing
  * `content` when given), `block` turns it into an `isError` whose content is
  * the corrective `feedback`. Either decision may attach `additionalContexts`,
  * which are ferried on the returned result for the loop's active-batch FIFO.
  * Context deferred by the tool body survives an accepted result but is
  * discarded when the outer call is blocked; a block exposes only context the
  * blocking decision explicitly supplied.
  * Runs inside `execute`'s outer try/catch (a throwing listener → isError).
  */
  async postExecute(exec, result) {
    const decision = await this.ctx.waterfall(scopeTarget(this.tools, exec.agent), "tools/post-execute", exec, result, () => Promise.resolve({ kind: "accept" }));
    const decisionContexts = decision.additionalContexts ?? [];
    if (decision.kind === "block") {
      const message = failureMessageFromContent(decision.feedback);
      return this.markCanonical(exec, {
        content: decision.feedback,
        isError: true,
        error: {
          message,
          ...decision.info === void 0 ? {} : { info: decision.info }
        },
        ...decisionContexts.length > 0 ? { additionalContexts: decisionContexts } : {}
      });
    }
    if (Object.hasOwn(decision, "content") && Object.hasOwn(decision, "value")) throw new TypeError("tools/post-execute accept decision cannot replace both value and content");
    const additionalContexts = [...result.additionalContexts ?? [], ...decisionContexts];
    if (Object.hasOwn(decision, "value")) {
      if (result.isError) throw new TypeError("tools/post-execute cannot replace the value of a failed result");
      const replaced = this.createSuccessResult(exec, this.dispatchedDefinition(exec), decision.value);
      return this.markCanonical(exec, {
        ...replaced,
        ...additionalContexts.length > 0 ? { additionalContexts } : {}
      });
    }
    return this.markCanonical(exec, {
      ...result,
      ...decision.content !== void 0 ? { content: decision.content } : {},
      ...additionalContexts.length > 0 ? { additionalContexts } : {}
    });
  }
  /** Registry-normalized results and the exact dispatch that validated each value. */
  canonicalResults = /* @__PURE__ */ new WeakMap();
  /** Mark one registry-normalized result as canonical only for its owning dispatch. */
  markCanonical(exec, result) {
    this.canonicalResults.set(result, exec.token);
    return result;
  }
  /** Snapshot, validate, render, and optionally project one successful body value. */
  createSuccessResult(exec, tool, candidate) {
    const detached = snapshotToolValue(tool.name, candidate);
    const violations = validateJsonSchemaValue(tool.output.schema, detached, "value");
    if (violations.length > 0) throw new ToolOutputError(tool.name, violations);
    const value = deepFreeze(detached);
    let rendered;
    try {
      rendered = tool.output.render(exec.arguments, value);
    } catch (error) {
      throw projectionError(tool.name, "render", error);
    }
    const content = snapshotProjection(tool.name, "render", rendered);
    let meta;
    if (tool.output.presentationMeta !== void 0) {
      let projected;
      try {
        projected = tool.output.presentationMeta(exec.arguments, value);
      } catch (error) {
        throw projectionError(tool.name, "presentationMeta", error);
      }
      meta = snapshotProjection(tool.name, "presentationMeta", projected);
    }
    const concludesTurn = this.concludingExecutions.has(exec);
    return this.markCanonical(exec, this.materializeFinalResult({
      isError: false,
      value,
      content,
      ...meta !== void 0 ? { meta } : {},
      ...concludesTurn ? { concludesTurn: true } : {}
    }));
  }
  /** Normalize an around-dispatch wrapper's authored result through the owning output contract. */
  normalizeDispatchResult(exec, result) {
    if (this.canonicalResults.get(result) === exec.token) return result;
    if (result.isError) return this.markCanonical(exec, {
      isError: true,
      error: result.error,
      content: result.content,
      ...result.meta !== void 0 ? { meta: result.meta } : {},
      ...result.additionalContexts !== void 0 ? { additionalContexts: result.additionalContexts } : {}
    });
    const normalized = this.createSuccessResult(exec, this.dispatchedDefinition(exec), result.value);
    return this.markCanonical(exec, {
      ...normalized,
      ...result.additionalContexts !== void 0 ? { additionalContexts: result.additionalContexts } : {}
    });
  }
  /** Materialize the authoritative commit outcome once, immediately before `tools/result`. */
  materializeFinalResult(result) {
    const presentation = {
      content: result.content,
      ...result.meta !== void 0 ? { meta: result.meta } : {},
      ...result.additionalContexts !== void 0 ? { additionalContexts: result.additionalContexts } : {}
    };
    if (result.isError) return materializePresentation({
      isError: true,
      error: result.error,
      ...presentation
    });
    return deepFreeze({
      ...materializePresentation({
        isError: false,
        ...presentation,
        ...result.concludesTurn === true ? { concludesTurn: true } : {}
      }),
      value: result.value
    });
  }
};
function projectionError(toolName, projector, error) {
  return new ToolOutputError(toolName, [`output.${projector} failed: ${toolErrorMessage(error)}`]);
}
function snapshotProjection(toolName, projector, candidate) {
  try {
    const detached = snapshotJsonValue(candidate);
    if (detached === void 0) throw new ToolOutputError(toolName, [`output.${projector} returned non-lossless JSON`]);
    return detached;
  } catch (error) {
    if (error instanceof ToolOutputError) throw error;
    throw projectionError(toolName, projector, error);
  }
}
function snapshotToolValue(toolName, candidate) {
  try {
    const detached = snapshotJsonValue(candidate);
    if (detached === void 0) throw new ToolOutputError(toolName, ["value is not lossless JSON"]);
    return detached;
  } catch (error) {
    if (error instanceof ToolOutputError) throw error;
    throw new ToolOutputError(toolName, [`value snapshot failed: ${toolErrorMessage(error)}`]);
  }
}
function toolErrorMessage(error) {
  try {
    if (error instanceof Error) return error.message;
    if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") return error.message;
    return String(error);
  } catch {
    return "<unprintable thrown value>";
  }
}
function failureMessageFromContent(content) {
  const text2 = content.map((block) => block.type === "text" ? block.text : `[${block.type} content]`).join("\n");
  return text2.length > 0 ? text2 : "tool result blocked by post-execute policy";
}
function materializePresentation(candidate) {
  const detached = snapshotJsonValue(candidate);
  if (detached === void 0) throw new TypeError("tool result must be losslessly JSON-serializable");
  return deepFreeze(detached);
}
function errorInfo(error) {
  try {
    return error instanceof HarnessError ? {
      name: error.name,
      code: error.code
    } : void 0;
  } catch {
    return;
  }
}
function approvalDenial(reason, code) {
  return {
    kind: "deny",
    reason,
    info: {
      name: APPROVAL_ERROR_NAME,
      code
    }
  };
}
function isUnclassifiedCancellation(error, signal) {
  if (errorInfo(error) !== void 0) return false;
  try {
    return error === signal.reason || error instanceof Error && error.name === "AbortError";
  } catch {
    return false;
  }
}
function createExecutionToken() {
  return /* @__PURE__ */ Symbol("dsh.tool.execution");
}
function toolErrorResult(error, info = errorInfo(error)) {
  const message = toolErrorMessage(error);
  return {
    content: [{
      type: "text",
      text: `Error: ${message}`
    }],
    isError: true,
    error: {
      message,
      ...info ? { info } : {}
    }
  };
}
function isAborted(signal) {
  return signal.aborted;
}
function fuseToolSignals(caller, wrapper) {
  if (caller === wrapper) return {
    signal: caller,
    dispose() {
    }
  };
  const controller = new AbortController();
  let listening = false;
  const dispose = () => {
    if (!listening) return;
    listening = false;
    caller.removeEventListener("abort", abortFromCaller);
    wrapper.removeEventListener("abort", abortFromWrapper);
  };
  const abortFrom = (source) => {
    const reason = source.reason;
    controller.abort(reason);
    dispose();
  };
  const abortFromCaller = () => {
    abortFrom(caller);
  };
  const abortFromWrapper = () => {
    abortFrom(wrapper);
  };
  if (wrapper.aborted) abortFromWrapper();
  else if (caller.aborted) abortFromCaller();
  else {
    listening = true;
    caller.addEventListener("abort", abortFromCaller, { once: true });
    wrapper.addEventListener("abort", abortFromWrapper, { once: true });
  }
  return {
    signal: controller.signal,
    dispose
  };
}
function toolAbortedResult(prior) {
  const additionalContexts = prior?.additionalContexts ?? [];
  return {
    content: [{
      type: "text",
      text: "Error: tool call aborted"
    }],
    isError: true,
    error: {
      message: "tool call aborted",
      info: {
        name: "AbortError",
        code: TOOL_ABORTED
      }
    },
    ...additionalContexts.length > 0 ? { additionalContexts } : {}
  };
}
function toolAbortedBeforeDispatchResult(prior) {
  const additionalContexts = prior?.additionalContexts ?? [];
  return {
    content: [{
      type: "text",
      text: "Error: tool call aborted before dispatch"
    }],
    isError: true,
    error: {
      message: "tool call aborted before dispatch",
      info: {
        name: "AbortError",
        code: TOOL_ABORTED_BEFORE_DISPATCH
      }
    },
    ...additionalContexts.length > 0 ? { additionalContexts } : {}
  };
}

// node_modules/@deepseek-ai/dsh-tools/lib/index.js
var ANNOTATION_KEYS = [
  "description",
  "title",
  "default",
  "examples"
];
function authorError(message) {
  throw new JsonSchemaError([message]);
}
function copyAnnotations(source, target) {
  if (Object.hasOwn(source, "description")) target.description = source.description;
  if (Object.hasOwn(source, "title")) target.title = source.title;
  if (Object.hasOwn(source, "default")) target.default = source.default;
  if (Object.hasOwn(source, "examples")) target.examples = source.examples;
}
function assertAuthorKeys(source, path, allowed) {
  for (const key of Object.keys(source)) if (!allowed.includes(key)) authorError(`${path}.${key} is not supported by the value schema DSL`);
}
function assignCompiledNode(destination, node) {
  switch (destination.kind) {
    case "root":
      destination.holder.value = node;
      break;
    case "property":
      Object.defineProperty(destination.target, destination.key, {
        value: node,
        enumerable: true,
        configurable: true,
        writable: true
      });
      break;
    case "item":
      destination.target.items = node;
      break;
    case "one-of":
      destination.target[destination.index] = node;
      break;
  }
}
function assignCompiledPropertyMap(destination, compiled) {
  if (destination.kind === "root") destination.holder.value = compiled;
  else destination.target.properties = compiled.properties;
}
function runSchemaCompiler(initial) {
  const seen = /* @__PURE__ */ new Set();
  const tasks = [initial];
  for (let task = tasks.pop(); task !== void 0; task = tasks.pop()) {
    if (task.kind === "leave") {
      seen.delete(task.input);
      continue;
    }
    if (task.kind === "property-map-tail") {
      if (task.required.length > 0) {
        task.compiled.required = task.required;
        if (task.destination.kind === "object") task.destination.target.required = task.required;
      }
      continue;
    }
    if (task.kind === "property") {
      if (!isJsonSchemaRecord(task.property)) authorError(`${task.path} must be a value schema object`);
      if (Object.hasOwn(task.property, "required") && task.property.required !== true) authorError(`${task.path}.required must be true when present`);
      if (Object.hasOwn(task.property, "required") && task.property.required === true) task.required.push(task.key);
      tasks.push({
        kind: "value",
        input: task.property,
        path: task.path,
        allowRequired: true,
        destination: {
          kind: "property",
          target: task.properties,
          key: task.key
        }
      });
      continue;
    }
    if (task.kind === "property-map") {
      if (!isJsonSchemaRecord(task.input)) authorError(`${task.path} must be an object of value schemas`);
      if (seen.has(task.input)) authorError(`${task.path} is circular`);
      seen.add(task.input);
      const compiled = { properties: {} };
      const required = [];
      assignCompiledPropertyMap(task.destination, compiled);
      tasks.push({
        kind: "leave",
        input: task.input
      });
      tasks.push({
        kind: "property-map-tail",
        compiled,
        required,
        destination: task.destination
      });
      const entries = Object.entries(task.input);
      for (let index = entries.length - 1; index >= 0; index--) {
        const entry = entries[index];
        if (entry === void 0) continue;
        tasks.push({
          kind: "property",
          property: entry[1],
          path: `${task.path}.${entry[0]}`,
          key: entry[0],
          properties: compiled.properties,
          required
        });
      }
      continue;
    }
    const { input, path } = task;
    if (!isJsonSchemaRecord(input)) authorError(`${path} must be a value schema object`);
    if (seen.has(input)) authorError(`${path} is circular`);
    seen.add(input);
    const authorKeys = [...ANNOTATION_KEYS, ...task.allowRequired ? ["required"] : []];
    const node = {};
    assignCompiledNode(task.destination, node);
    tasks.push({
      kind: "leave",
      input
    });
    if (Object.hasOwn(input, "oneOf")) {
      assertAuthorKeys(input, path, [
        ...authorKeys,
        "oneOf",
        "type"
      ]);
      if (Object.hasOwn(input, "type")) authorError(`${path} cannot declare both type and oneOf`);
      if (!isPlainJsonArray(input.oneOf)) authorError(`${path}.oneOf must be an array of at least two value schemas`);
      const branches = [];
      node.oneOf = branches;
      copyAnnotations(input, node);
      for (let index = input.oneOf.length - 1; index >= 0; index--) tasks.push({
        kind: "value",
        input: input.oneOf[index],
        path: `${path}.oneOf[${index}]`,
        allowRequired: false,
        destination: {
          kind: "one-of",
          target: branches,
          index
        }
      });
      continue;
    }
    const inputType = Object.hasOwn(input, "type") ? input.type : void 0;
    switch (inputType) {
      case "json":
        assertAuthorKeys(input, path, [...authorKeys, "type"]);
        copyAnnotations(input, node);
        break;
      case "object":
        assertAuthorKeys(input, path, [
          ...authorKeys,
          "type",
          "properties",
          "additionalProperties"
        ]);
        if (!Object.hasOwn(input, "additionalProperties") || typeof input.additionalProperties !== "boolean") authorError(`${path}.additionalProperties must be explicitly true or false`);
        node.type = "object";
        copyAnnotations(input, node);
        node.additionalProperties = input.additionalProperties;
        if (Object.hasOwn(input, "properties")) tasks.push({
          kind: "property-map",
          input: input.properties,
          path: `${path}.properties`,
          destination: {
            kind: "object",
            target: node
          }
        });
        break;
      case "array":
        assertAuthorKeys(input, path, [
          ...authorKeys,
          "type",
          "items"
        ]);
        node.type = "array";
        copyAnnotations(input, node);
        if (Object.hasOwn(input, "items")) tasks.push({
          kind: "value",
          input: input.items,
          path: `${path}.items`,
          allowRequired: false,
          destination: {
            kind: "item",
            target: node
          }
        });
        break;
      case "string":
      case "number":
      case "integer":
      case "boolean":
      case "null":
        assertAuthorKeys(input, path, [
          ...authorKeys,
          "type",
          "enum",
          "const"
        ]);
        node.type = inputType;
        copyAnnotations(input, node);
        if (Object.hasOwn(input, "enum")) {
          if (!isPlainJsonArray(input.enum)) authorError(`${path}.enum must be a non-empty array of scalar values`);
          node.enum = Array.from(input.enum, (entry) => entry);
        }
        if (Object.hasOwn(input, "const")) node.const = input.const;
        break;
      default:
        authorError(`${path}.type must be string/number/integer/boolean/null/array/object/json, or use oneOf`);
    }
  }
}
function compilePropertyMap(input, path) {
  const holder = {};
  runSchemaCompiler({
    kind: "property-map",
    input,
    path,
    destination: {
      kind: "root",
      holder
    }
  });
  return holder.value ?? authorError(`${path} did not compile`);
}
function compileValueSchema(input, path) {
  const holder = {};
  runSchemaCompiler({
    kind: "value",
    input,
    path,
    allowRequired: false,
    destination: {
      kind: "root",
      holder
    }
  });
  return holder.value ?? authorError(`${path} did not compile`);
}
function valueSchemaSpecToJsonSchema(spec) {
  const schema = compileValueSchema(spec, "schema");
  assertSupportedJsonSchema(schema);
  return schema;
}
function parameterSchemaSpecToJsonSchema(spec) {
  const compiled = compilePropertyMap(spec, "parameters");
  const schema = {
    type: "object",
    properties: compiled.properties,
    ...compiled.required === void 0 ? {} : { required: compiled.required }
  };
  assertSupportedJsonSchema(schema);
  return schema;
}
var ToolArgsError = class extends HarnessError {
  /** Individual violations in schema-walk order. */
  violations;
  constructor(violations) {
    super(`invalid arguments: ${violations.join("; ")}`, "INVALID_ARGS");
    this.name = "ToolArgsError";
    this.violations = violations;
  }
};
function defineTool(options) {
  const userExecute = options.execute;
  const userFinalizeContent = options.finalizeContent;
  const userProjectContent = options.projectContent;
  const userRender = options.output.render;
  const userPresentationMeta = options.output.presentationMeta;
  const userPresentCall = options.presentCall;
  const userPresentResult = options.presentResult;
  const userIsConcurrencySafe = options.isConcurrencySafe;
  if (options.timeoutMs !== void 0 && (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0)) throw new Error(`defineTool(${options.name}): timeoutMs must be a positive finite number`);
  const parameters = parameterSchemaSpecToJsonSchema(options.parameters);
  const outputSchema = valueSchemaSpecToJsonSchema(options.output.schema);
  const validate = (args) => validateJsonSchemaValue(parameters, args, "");
  const tool = {
    name: options.name,
    description: options.description,
    parameters,
    output: {
      schema: outputSchema,
      render(args, value) {
        return userRender(args, value);
      },
      ...userPresentationMeta !== void 0 ? { presentationMeta(args, value) {
        return userPresentationMeta(args, value);
      } } : {}
    },
    ...options.deferLoading === true ? { deferLoading: options.deferLoading } : {},
    ...options.timeoutMs !== void 0 ? { timeoutMs: options.timeoutMs } : {},
    ...options.guidance !== void 0 ? { guidance: options.guidance } : {},
    async execute(args, exec) {
      const violations = validate(args);
      if (violations.length > 0) throw new ToolArgsError(violations);
      return userExecute(args, exec);
    }
  };
  if (userProjectContent) tool.projectContent = (exec, result) => userProjectContent(exec, result);
  if (userFinalizeContent) tool.finalizeContent = (exec, result) => userFinalizeContent(exec, result);
  if (userPresentCall) tool.presentCall = (args) => {
    if (validate(args).length > 0) return void 0;
    return userPresentCall(args);
  };
  if (userPresentResult) tool.presentResult = (args, result) => {
    if (validate(args).length > 0) return void 0;
    return userPresentResult(args, result);
  };
  if (userIsConcurrencySafe) tool.isConcurrencySafe = (args) => {
    if (validate(args).length > 0) return false;
    return userIsConcurrencySafe(args);
  };
  return tool;
}
function projectToolSchema(definition, detachParameters) {
  const { name: name2, description, parameters, deferLoading } = definition;
  const detached = detachParameters ? snapshotJsonValue(parameters) : parameters;
  if (detached === void 0) throw new Error(`tool "${name2}" parameters must be lossless JSON before schema projection`);
  return {
    name: name2,
    description,
    parameters: detached,
    ...deferLoading === true ? { deferLoading } : {}
  };
}
var ToolLayer = class {
  tools;
  includes = new AnonymousEntries();
  restrictions = new AnonymousEntries();
  constructor(scope) {
    this.tools = new NamedEntries((name2) => /* @__PURE__ */ new Error(scope === void 0 ? `tool "${name2}" is already registered (for a per-agent variant, register through that agent's \`agent.ctx\` instead)` : `tool "${name2}" is already registered in this scope`));
  }
  /** Whether every contribution table in this layer is empty. */
  isEmpty() {
    return this.tools.isEmpty() && this.includes.isEmpty() && this.restrictions.isEmpty();
  }
  /** Whether every compiled restriction in this layer admits an inherited tool name. */
  admits(name2) {
    for (const filter of this.restrictions.values()) if (filter.allow !== void 0 && !filter.allow.has(name2) || filter.deny !== void 0 && filter.deny.has(name2)) return false;
    return true;
  }
  /** Registrations, then included entries, as the viewing scope resolves them. */
  candidates(scope) {
    return collectToolCandidates(this.tools.values(), this.includes.values(), scope);
  }
  /** The registration or included entry with one name, as the viewing scope resolves it. */
  candidate(name2, scope) {
    return findToolCandidate(this.tools.get(name2), this.includes.values(), name2, scope);
  }
  /** Every name this layer can offer: registrations plus each inclusion's unscoped entries. */
  names() {
    return [...this.tools.keys(), ...[...this.includes.values()].flatMap((source) => source.getAll().map((tool) => tool.name))];
  }
};
var GuardLayer = class {
  guards = new AnonymousEntries();
  isEmpty() {
    return this.guards.isEmpty();
  }
};
var ToolsService = class extends Service {
  static inject = ["systemPrompt"];
  static Config = Schema.object({
    mode: Schema.never().description("Removed. Mount a native or PTC root tool registry instead."),
    maxParallelSubCalls: Schema.never().description("Moved to the PTC tool registry configuration.")
  });
  /** Emit `tools/change` from this service's own context, which outlives a caller that unloads. */
  notifyChange = () => {
    this.ctx.emit("tools/change");
  };
  layers = new ScopedLayers((scope) => new ToolLayer(scope), this.notifyChange);
  /** Root selections by scope key; ended scopes release theirs, while an unloaded selection stays recorded. */
  roots = /* @__PURE__ */ new WeakMap();
  /** The `roots` key of the unscoped selection, which serves every scope without its own. */
  unscoped = {};
  guards = new ScopedLayers(() => new GuardLayer(), () => {
  });
  viewing = false;
  /** Whether `ctx.tools` is calling into a root, which must not read `ctx.tools`. */
  callingRoot = false;
  /** Roots that already include the registrations, which serve every scope that selects them. */
  includedRoots = /* @__PURE__ */ new WeakSet();
  /** Registered tools with guidance by section name; their registrations render the shared section. */
  guidanceTools = /* @__PURE__ */ new Map();
  /** The registrations each scope sees, which every selected root includes. */
  registrations = {
    get: (name2, scope) => this.registered(name2, scope),
    getAll: (scope) => listToolCandidates(this.visible(scope))
  };
  constructor(ctx) {
    super(ctx, "tools");
    ctx.systemPrompt.tools(({ scope, toolStep }) => {
      const declared = toolStep !== void 0 && toolStep.agent === scope ? toolStep.declarations : this.getAll(scope);
      return {
        schemas: declared.map((definition) => projectToolSchema(definition, false)),
        knownNames: [.../* @__PURE__ */ new Set([...declared.map((definition) => definition.name), ...this.names(scope).known])]
      };
    });
  }
  /**
  * Register in the calling scope. The tool reaches the root the scope
  * selects and the roots its descendant scopes select: a native root offers
  * it as an entry, a PTC root binds it in programs. Nearer scopes shadow
  * farther ones; duplicates within one scope, a name an inclusion in the
  * scope already offers, and the reserved `run_code` name fail. A tool's
  * `guidance` registers its system prompt section in the same effect; the
  * section renders while the viewing scope's registrations resolve the tool.
  * @param tool - tool schema, execution, and optional finalization, presentation, or guidance.
  * @returns the exact disposer that unregisters the tool and its guidance.
  * @throws ToolCompositionError when the scope's inclusions already offer another definition with the name.
  */
  register(tool) {
    assertToolDefinition(tool);
    this.read(() => {
      const offered = findToolCandidate(void 0, this.ownLayer()?.includes.values() ?? [], tool.name, void 0);
      if (offered !== void 0) resolveToolCandidate(tool.name, mergeToolCandidate(offered, tool));
    });
    const guidance = tool.guidance;
    if (guidance === void 0) return this.layers.effect(this.ctx, (layer) => layer.tools.insert(tool.name, tool), { label: "tools.register()" });
    const section = guidance.section ?? `tool:${tool.name}`;
    return this.ctx.effect(function* () {
      yield this.layers.effect(this.ctx, (layer) => layer.tools.insert(tool.name, tool), { label: "tools.register()" });
      const tools = this.guidanceTools.get(section) ?? [];
      this.guidanceTools.set(section, tools);
      tools.push(tool);
      yield () => {
        tools.splice(tools.indexOf(tool), 1);
        if (tools.length === 0) this.guidanceTools.delete(section);
      };
      yield this.ctx.systemPrompt.section({
        name: section,
        order: this.ctx.systemPrompt.getSectionOrder(guidance.order),
        interpolate: false,
        ...guidance.retirement === void 0 ? {} : { retirement: guidance.retirement },
        text: (context) => this.guidanceText(tools, guidance, context)
      });
    }.bind(this), "tools.register()");
  }
  /**
  * Render a guidance section for the viewing scope.
  * @param tools - the tools that share the section.
  * @param guidance - guidance of the registration the system prompt renders.
  * @param context - the assembly context, whose scope views the tools.
  * @returns the section text, or empty text when the scope's registrations resolve none of the tools.
  * @throws ToolCompositionError when the deciding scope offers several definitions under one of the names.
  */
  guidanceText(tools, guidance, context) {
    const available = new Set(tools.filter((tool) => this.registered(tool.name, context.scope) === tool).map((tool) => tool.name));
    if (available.size === 0) return "";
    return typeof guidance.text === "string" ? guidance.text : guidance.text([...available].sort());
  }
  /**
  * Include another registry's entries in the calling scope; they reach roots
  * as registrations do. Each query reads the source for the viewing scope.
  * Descendant scopes inherit the entries, so their restrictions apply; the
  * including scope's own restrictions do not.
  * @param registry - source that keeps ownership of its definitions.
  * @returns the exact disposer that removes this inclusion.
  * @throws ToolCompositionError when the scope already offers another definition under one of the source's names,
  * when the source itself offers several definitions under one of them, or when the source includes this service.
  */
  include(registry) {
    this.read(() => {
      const layer = this.ownLayer();
      const sources = [...layer?.includes.values() ?? [], registry];
      for (const name2 of new Set(registry.getAll().map((definition) => definition.name))) resolveToolCandidate(name2, findToolCandidate(layer?.tools.get(name2), sources, name2, void 0));
    });
    return this.layers.effect(this.ctx, (layer) => layer.includes.append(registry), { label: "tools.include()" });
  }
  /**
  * The calling scope's existing layer; the global layer for an unscoped context.
  * Conflicts are checked against every name a contribution can offer, before it
  * publishes, so a conflicting plugin fails at load. Later changes inside an
  * included registry fail the queries that reach them.
  */
  ownLayer() {
    const scope = scopeOf(this.ctx);
    return scope === void 0 ? this.layers.global : this.layers.peek(scope);
  }
  /**
  * Run one read of contributions, rejecting a read that re-enters through an inclusion.
  * @param read - lookup over this service's layers and their inclusions.
  * @returns the lookup result.
  * @throws ToolCompositionError when an included registry reads this service again.
  */
  read(read) {
    if (this.viewing) throw inclusionCycle();
    this.viewing = true;
    try {
      return read();
    } finally {
      this.viewing = false;
    }
  }
  /**
  * Restrict inherited tools for the calling scope. Restrictions intersect;
  * the scope's own registrations and inclusions stay visible. `allow` names
  * must be ones an inherited registration or inclusion can offer; an
  * inclusion contributes its unscoped entries, so a tool a provider adds to
  * Agents later can be allowed in advance. `deny` accepts any name, so a
  * scope can deny a tool before anything offers it.
  * @param filter - inherited-tool mask: `allow` (keep only) and/or `deny` (remove).
  * @returns the exact disposer that lifts this restriction.
  * @throws Error when the context is unscoped, the filter is empty, a name is `run_code`, or an `allow` name is not inherited.
  */
  restrict(filter) {
    const scope = scopeOf(this.ctx);
    if (scope === void 0) throw new Error("tools.restrict() requires a scoped context (agent.ctx): a context-global restriction would mask every agent \u2014 deny the tool for the intended agent instead");
    const allow = filter.allow;
    const deny = filter.deny;
    if (allow === void 0 && deny === void 0) throw new Error("tools.restrict({}) is a no-op: pass `allow` and/or `deny` (an empty filter is almost always a materialized-empty-config bug)");
    const compiled = {
      ...allow !== void 0 ? { allow: new Set(allow) } : {},
      ...deny !== void 0 ? { deny: new Set(deny) } : {}
    };
    if ([...allow ?? [], ...deny ?? []].includes("run_code")) throw new Error(`tools.restrict() cannot name reserved PTC program entry "${RUN_CODE_NAME}"; restrict the tools programs call instead`);
    const known = this.names(scope).restrictable;
    const unknown = (allow ?? []).filter((name2) => !known.has(name2));
    if (unknown.length > 0) throw new Error(`tools.restrict() names unknown inherited tool${unknown.length > 1 ? "s" : ""} ${unknown.map((n) => `"${n}"`).join(", ")}; known inherited tools: ${[...known].sort().join(", ") || "(none)"}`);
    return this.layers.effect(this.ctx, (layer) => layer.restrictions.append(compiled), { label: "tools.restrict()" });
  }
  /**
  * Resolve the deciding candidates a scope sees. Restrictions across the scope
  * chain intersect over inherited tools; the viewing scope's own contributions
  * remain exempt. The nearest place offering a name decides it.
  * @param scope - the viewing scope, or undefined for the unscoped view.
  * @returns visible candidates by name.
  */
  visible(scope) {
    return this.read(() => {
      const layers = this.layers.chainLayers(scope);
      const own = this.layers.peek(scope);
      const inherited = this.layers.global.candidates(scope);
      for (const layer of layers) {
        if (layer === own) continue;
        for (const [name2, candidate] of layer.candidates(scope)) inherited.set(name2, candidate);
      }
      const visible = /* @__PURE__ */ new Map();
      for (const [name2, candidate] of inherited) if (layers.every((layer) => layer.admits(name2))) visible.set(name2, candidate);
      for (const [name2, candidate] of own?.candidates(scope) ?? []) visible.set(name2, candidate);
      return visible;
    });
  }
  /**
  * Collect the names a scope's contributions can offer before restrictions,
  * including every entry its inclusions offer to any Agent.
  * @param scope - the viewing scope, or undefined for the unscoped view.
  * @returns known and restrictable names.
  */
  names(scope) {
    return this.read(() => {
      const layers = this.layers.chainLayers(scope);
      const own = this.layers.peek(scope);
      const inheritedLayers = [this.layers.global, ...layers.filter((layer) => layer !== own)];
      const restrictable = new Set(inheritedLayers.flatMap((layer) => layer.names()));
      return {
        restrictable,
        known: /* @__PURE__ */ new Set([...restrictable, ...own?.names() ?? []])
      };
    });
  }
  /**
  * Resolve one registration as a scope sees it: nearer contributions shadow
  * farther ones, and a restricted inherited tool reads as absent.
  * @param name - the tool name as registered or included.
  * @param scope - the viewing scope (the agent); omitted selects the unscoped view.
  * @returns the registration the scope resolves, or undefined when none is visible.
  * @throws ToolCompositionError when the deciding scope offers several definitions.
  */
  registered(name2, scope) {
    return resolveToolCandidate(name2, this.read(() => {
      const layers = this.layers.chainLayers(scope);
      const own = this.layers.peek(scope);
      const owned = own?.candidate(name2, scope);
      if (owned !== void 0) return owned;
      if (!layers.every((layer) => layer.admits(name2))) return void 0;
      for (const layer of layers.toReversed()) {
        if (layer === own) continue;
        const inherited = layer.candidate(name2, scope);
        if (inherited !== void 0) return inherited;
      }
      return this.layers.global.candidate(name2, scope);
    }));
  }
  /**
  * Resolve one entry of the root a scope selects: a native root resolves the
  * scope's registrations, a PTC root only its program entry.
  * @param name - entry name.
  * @param scope - the viewing scope (the agent); omitted reads the root the unscoped context selects.
  * @returns the root's entry, or undefined when the root has none with that name.
  * @throws ToolRegistryUnavailableError when the scope's selected root is missing or unloaded.
  * @throws ToolCompositionError when the deciding scope offers several definitions, or when the root
  * or an included registry reads `ctx.tools`.
  */
  get(name2, scope) {
    return this.callRoot(() => this.selectRoot(scope).get(name2, scope));
  }
  /**
  * List the entries of the root a scope selects, which its model steps
  * declare: a native root lists the scope's registrations after shadowing and
  * restrictions, a PTC root only its program entry.
  * @param scope - the viewing scope (the agent); omitted reads the root the unscoped context selects.
  * @returns the root's entries.
  * @throws ToolRegistryUnavailableError when the scope's selected root is missing or unloaded.
  * @throws ToolCompositionError when a visible name has several definitions in its deciding scope, or
  * when the root or an included registry reads `ctx.tools`.
  */
  getAll(scope) {
    return this.callRoot(() => resolveToolList(this.selectRoot(scope).getAll(scope)));
  }
  /**
  * Run one call into a root registry. A root receives the registrations from
  * `setRoot()`, so a root that reads `ctx.tools` during the call would read
  * itself; that read fails instead of recursing. A read that arrives while the
  * registrations are being read comes from an included registry and fails as
  * an inclusion cycle.
  * @param call - lookup or inclusion on a root registry.
  * @returns the call's result.
  * @throws ToolCompositionError when the root or an included registry reads `ctx.tools` during the call.
  */
  callRoot(call) {
    if (this.viewing) throw inclusionCycle();
    if (this.callingRoot) throw new ToolCompositionError("a root tool registry must not include or read ctx.tools; ctx.tools.setRoot() gives the root the registrations each scope sees");
    this.callingRoot = true;
    try {
      return call();
    } finally {
      this.callingRoot = false;
    }
  }
  /**
  * Select the root registry for the calling scope; an unscoped call selects
  * the root for every scope without its own. Agents use the nearest selected root. The
  * root includes the registrations each viewing scope sees, and keeps them
  * after unloading so accepted batches settle their calls; selecting the
  * same registry again does not include them twice. A root must not include
  * or read `ctx.tools`: such a read fails with `ToolCompositionError` when
  * the root is selected or, for a root that reads it later, in the lookup or
  * batch that reaches it. Register tools through `ctx.tools`: a tool
  * registered directly in a root skips the scope's conflict check, so another
  * definition registered under its name through `ctx.tools` is accepted and
  * the next `ctx.tools.getAll()` throws. Selecting or unloading a root emits
  * `tools/change`; an observer that throws fails the selection, which
  * restores the scope's earlier selection, or none, and emits `tools/change`
  * again.
  * @param registry - initialized root owned by the contributing plugin.
  * @returns the effect disposer. Unloading leaves the selection unavailable until it is replaced.
  * @throws Error when the calling scope already has a live root.
  * @throws ToolCompositionError when the root's own entries conflict with the registrations, or when the root reads `ctx.tools`.
  * @throws the error a `tools/change` observer throws for the selection.
  */
  setRoot(registry) {
    const scope = scopeOf(this.ctx);
    const key = scope ?? this.unscoped;
    const existing = this.roots.get(key);
    if (existing?.registry !== void 0) throw new Error("Only one root tool registry may be installed in each scope");
    const record = { registry };
    const select = (selection) => {
      if (selection === void 0) this.roots.delete(key);
      else this.roots.set(key, selection);
    };
    return this.ctx.effect(function* () {
      const undo = this.callRoot(() => {
        const removeInclusion = this.includedRoots.has(registry) ? void 0 : registry.include(this.registrations);
        try {
          resolveToolList(registry.getAll(scope));
        } catch (error) {
          removeInclusion?.();
          throw error;
        }
        return removeInclusion;
      });
      select(record);
      let committed = false;
      yield () => {
        if (committed) record.registry = void 0;
        else {
          select(existing);
          undo?.();
        }
        this.notifyChange();
      };
      this.notifyChange();
      committed = true;
      this.includedRoots.add(registry);
    }.bind(this), "tools.setRoot()");
  }
  /**
  * Resolve the nearest root selected along the scope chain, ending with the unscoped selection.
  * @param scope - Agent or preset scope; omitted reads only the unscoped selection.
  * @returns the selected root; throws when it is missing or unloaded.
  */
  selectRoot(scope) {
    const registry = [...scopeChainOf(scope), this.unscoped].map((key) => this.roots.get(key)).find((found) => found !== void 0)?.registry;
    if (registry === void 0) throw new ToolRegistryUnavailableError();
    return registry;
  }
  /**
  * Execute a complete batch of calls to the entries of the root the Agent
  * selects, or the unscoped context's root for a standalone call. Each call runs the entry the root
  * resolves for the Agent; with a model step, only the exact entry the step
  * declared, and any other call fails as `UNKNOWN_TOOL`. A call naming a
  * tool the Agent can reach only from the root's entries, such as a program
  * binding, fails as `UNKNOWN_TOOL` before `tools/pre-execute`, approval,
  * guards, and execution wrappers, and its message names the entries the
  * Agent can call directly. An accepted batch settles through the root it
  * started with even if that root unloads. With log, root call/result events are committed to
  * the Agent's Session; without log, they are omitted. One outcome is
  * returned per input call in input order, including skipped calls on abort,
  * and the batch never settles while started work is still running.
  * Internal failures reject with ToolBatchExecutionError after draining,
  * preserving committed outcomes and context; callers must stop dependent
  * work and repair missing log results.
  * @param input - original calls, cancellation, optional concurrency override, Agent, model step, and logging step.
  * @returns settled results, deferred context, and whether a success concludes the turn.
  * @throws ToolRegistryUnavailableError when the Agent's selected root is missing or unloaded.
  */
  async execute(input) {
    const root = this.selectRoot(input.agent);
    return executeToolBatch(input, new ToolExecutionPipeline(this.ctx, {
      get: (name2, scope, toolStep) => {
        const entry = this.callRoot(() => root.get(name2, scope));
        return entry !== void 0 && (toolStep?.declares(entry) ?? true) ? entry : void 0;
      },
      reject: (exec) => {
        if (this.callRoot(() => root.get(exec.name, exec.agent)) !== void 0) return void 0;
        if (this.registered(exec.name, exec.agent) === void 0) return void 0;
        const callable = exec.toolStep === void 0 ? this.callRoot(() => root.getAll(exec.agent)) : exec.toolStep.declarations.filter((entry) => this.callRoot(() => root.get(entry.name, exec.agent)) === entry);
        return new ToolNotFoundError(exec.name, [...new Set(callable.map((entry) => entry.name))]);
      }
    }));
  }
  /**
  * Register a monotonic denial in the calling scope.
  * @param guard - evaluated after extensible pre-execute policy by the shared pipeline.
  * @returns the effect disposer that removes this guard.
  */
  guard(guard) {
    return this.guards.effect(this.ctx, (layer) => layer.guards.append(guard), { label: "tools.guard()" });
  }
  /**
  * Check global and inherited guards after pre-execute policy and approval resolve.
  * @param exec - invocation whose guards are checked before dispatch.
  * @returns the first denial with its optional structured identity, or undefined when no guard denies.
  */
  checkGuards(exec) {
    for (const layer of [this.guards.global, ...this.guards.chainLayers(exec.agent)]) for (const guard of layer.guards.values()) {
      const denial = guard(exec);
      if (denial !== void 0) return typeof denial === "string" ? { reason: denial } : denial;
    }
  }
};
function inclusionCycle() {
  return new ToolCompositionError("tool registry inclusion cycle reaches ctx.tools");
}

// src/pitch.ts
var FPS = 100;
var NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
var midiOf = (hz) => 69 + 12 * Math.log2(hz / 440);
var hzOf = (m) => 440 * 2 ** ((m - 69) / 12);
var noteName = (m) => `${NAMES[(Math.round(m) % 12 + 12) % 12]}${Math.floor(Math.round(m) / 12) - 1}`;
var HOARSE_FROM = 42;
var HOARSE = [
  0.68,
  0.73,
  0.68,
  0.74,
  0.57,
  0.56,
  0.39,
  0.34,
  0.24,
  0.19,
  0.24,
  0.14,
  0.16,
  0.14,
  0.14,
  0.17,
  0.1,
  0.08,
  0.07,
  0.08,
  0.05,
  0.05,
  0.05,
  0.05,
  0.04,
  0.04,
  0.04,
  0.05,
  0.03,
  0.03,
  0.04,
  0.03,
  0.04,
  0.07,
  0.06,
  0.28,
  0.56,
  0.83,
  0.97,
  0.98,
  1,
  0.99,
  1,
  1
];
var hoarseAt = (m) => HOARSE[Math.min(HOARSE.length - 1, Math.max(0, Math.round(m) - HOARSE_FROM))];
var HER_LOW = 58;
var HER_HIGH = 76;
var marksOf = (ops) => ops.flatMap((o) => o.kind === "cut" ? [{ kind: "cut", a: o.a }] : o.kind === "join" ? [{ kind: "join", a: o.a, b: o.b }] : []);
var medianMidi = (f, a, b) => {
  const ms = [];
  for (let i = a; i < b; i++) if (f[i] > 0) ms.push(midiOf(f[i]));
  ms.sort((x, y) => x - y);
  return ms.length ? ms[ms.length >> 1] : 0;
};
function notesOf(f, marks = [], offset = 0) {
  let out = autoNotes(f);
  for (const m of marks) {
    if (m.kind === "cut") {
      const c = m.a - offset;
      out = out.flatMap((n) => c - n.a >= 2 && n.b - c >= 2 ? [{ a: n.a, b: c, midi: medianMidi(f, n.a, c) }, { a: c, b: n.b, midi: medianMidi(f, c, n.b) }] : [n]);
    } else {
      const a = m.a - offset, b = m.b - offset;
      const hit = out.filter((n) => n.a < b && n.b > a);
      if (hit.length < 2) continue;
      const lo = Math.min(...hit.map((n) => n.a)), hi = Math.max(...hit.map((n) => n.b));
      out = [...out.filter((n) => !hit.includes(n)), { a: lo, b: hi, midi: medianMidi(f, lo, hi) }].sort((x, y) => x.a - y.a);
    }
  }
  return out;
}
function autoNotes(f, opts = {}) {
  const split = Math.max(0.05, opts.splitSemitones ?? 0.8);
  const minFrames = Math.max(1, opts.minFrames ?? 8);
  const minJump = Math.max(1, opts.minJumpFrames ?? 2);
  const maxGap = Math.max(0, opts.maxGapFrames ?? 4);
  const rawNotes = [];
  let i = 0;
  while (i < f.length) {
    if (!(f[i] > 0)) {
      i++;
      continue;
    }
    const runStart = i;
    while (i < f.length && f[i] > 0) i++;
    const runEnd = i;
    let a = runStart;
    while (a < runEnd) {
      let ref = midiOf(f[a]);
      if (runEnd - a >= 3) {
        const s = [midiOf(f[a]), midiOf(f[a + 1]), midiOf(f[a + 2])].sort((x, y) => x - y);
        ref = s[1];
      }
      let b = a + 1;
      while (b < runEnd) {
        const m = midiOf(f[b]);
        if (Math.abs(m - ref) > split) {
          let sustained = b + minJump <= runEnd;
          if (sustained) {
            for (let k = b; k < b + minJump; k++) {
              if (Math.abs(midiOf(f[k]) - ref) <= split) {
                sustained = false;
                break;
              }
            }
          }
          if (sustained) break;
        }
        b++;
      }
      rawNotes.push({ a, b, midi: medianMidi(f, a, b) });
      a = b;
    }
  }
  const merged = rawNotes.map((n) => ({ ...n }));
  for (let idx = 0; idx < merged.length; ) {
    const n = merged[idx];
    if (n.b - n.a >= minFrames || merged.length === 1) {
      idx++;
      continue;
    }
    if (idx > 0) {
      const p = merged[idx - 1];
      p.b = n.b;
      p.midi = medianMidi(f, p.a, p.b);
      merged.splice(idx, 1);
      if (idx > 1) idx--;
    } else {
      const q = merged[1];
      q.a = n.a;
      q.midi = medianMidi(f, q.a, q.b);
      merged.splice(0, 1);
    }
  }
  const out = [];
  for (const n of merged) {
    const prev = out[out.length - 1];
    if (prev) {
      const gap = n.a - prev.b;
      if (gap >= 0 && gap <= maxGap && Math.abs(n.midi - prev.midi) < split) {
        prev.b = n.b;
        prev.midi = medianMidi(f, prev.a, prev.b);
        continue;
      }
    }
    out.push({ ...n });
  }
  return out;
}
function smoothCorrection(base, target, retuneMs, transitionMs) {
  const out = Float32Array.from(target);
  const dt = 1 / FPS;
  const useOnePole = retuneMs > 0;
  const alpha = useOnePole ? 1 - Math.exp(-dt / Math.max(1e-3, retuneMs / 3 / 1e3)) : 1;
  const useSpring = transitionMs > 0;
  const omega = useSpring ? 4.5 / Math.max(1e-3, transitionMs / 1e3) : 0;
  let active = false;
  let opState = 0;
  let x = 0;
  let v = 0;
  for (let i = 0; i < target.length; i++) {
    const b = base[i], t = target[i];
    if (!(b > 0) || !(t > 0)) {
      out[i] = t;
      active = false;
      opState = 0;
      x = 0;
      v = 0;
      continue;
    }
    const desired = 1200 * Math.log2(t / b);
    if (!active) {
      active = true;
      opState = 0;
      x = 0;
      v = 0;
    }
    if (useOnePole) opState += alpha * (desired - opState);
    else opState = desired;
    let cents;
    if (useSpring) {
      const steps = 4;
      const h = dt / steps;
      for (let s = 0; s < steps; s++) {
        const acc = omega * omega * (opState - x) - 2 * omega * v;
        v += acc * h;
        x += v * h;
      }
      cents = x;
    } else cents = opState;
    out[i] = b * 2 ** (cents / 1200);
  }
  return out;
}
function compose(raw, plan, ops, options = {}) {
  return composeDetailed(raw, plan, ops, options).f0;
}
function composeDetailed(raw, plan, ops, options = {}) {
  const retuneMs = Math.max(0, options.retuneMs ?? 0);
  const transitionMs = Math.max(0, options.transitionMs ?? 0);
  const toleranceCents = Math.max(0, options.toleranceCents ?? 0);
  const maxCorrectionCents = Math.max(0, options.maxCorrectionCents ?? 250);
  const outOfRange = options.outOfRange ?? "keep";
  const base = plan ?? raw;
  const f = Float32Array.from(base);
  const decisions = [];
  for (let k = 0; k < ops.length; k++) {
    const op = ops[k];
    if (op.kind === "cut" || op.kind === "join" || op.kind === "key") continue;
    const a = Math.max(0, op.a), b = Math.min(f.length, op.b);
    if (op.kind === "snap" || op.kind === "tune") {
      const center = op.kind === "snap" ? 1 : op.center, flatten = op.kind === "snap" ? 0 : op.flatten;
      for (const n of notesOf(f.subarray(a, b), marksOf(ops.slice(0, k)), a)) {
        const centerShift = (Math.round(n.midi) - n.midi) * center;
        const cents = Math.abs(centerShift) * 100;
        let appliedCenter = centerShift;
        let status = "corrected";
        if (cents <= toleranceCents) {
          status = "within_tolerance";
          appliedCenter = 0;
        } else if (cents > maxCorrectionCents && outOfRange === "keep") {
          status = "out_of_range";
          appliedCenter = 0;
        }
        const targetMidi = n.midi + appliedCenter;
        for (let i = a + n.a; i < a + n.b; i++) {
          if (f[i] > 0) {
            if (status === "out_of_range") continue;
            f[i] = hzOf(targetMidi + (midiOf(f[i]) - n.midi) * (1 - flatten));
          }
        }
        decisions.push({
          opIndex: k,
          kind: op.kind,
          a: a + n.a,
          b: a + n.b,
          sungMidi: n.midi,
          targetMidi: status === "out_of_range" ? null : targetMidi,
          correctionCents: appliedCenter * 100,
          status
        });
      }
      continue;
    }
    for (let i = a; i < b; i++) {
      if (op.kind === "source") f[i] = op.source === "raw" ? raw[i] : (plan ?? raw)[i];
      else if (op.kind === "draw") {
        const hz = op.hz[i - op.a];
        if (f[i] > 0 && hz > 0) f[i] = hz;
      } else if (f[i] > 0) f[i] *= 2 ** (op.semitones / 12);
    }
  }
  const f0 = retuneMs > 0 || transitionMs > 0 ? smoothCorrection(base, f, retuneMs, transitionMs) : f;
  const corrected = decisions.filter((d) => d.status === "corrected");
  const absCents = corrected.map((d) => Math.abs(d.correctionCents)).filter((x) => x > 0);
  const report = {
    decisions,
    summary: {
      notesTotal: decisions.length,
      notesCorrected: corrected.length,
      notesWithinTolerance: decisions.filter((d) => d.status === "within_tolerance").length,
      notesOutOfRange: decisions.filter((d) => d.status === "out_of_range").length,
      meanAbsCorrectionCents: absCents.length ? absCents.reduce((s, x) => s + x, 0) / absCents.length : 0,
      maxAbsCorrectionCents: absCents.length ? Math.max(...absCents) : 0
    }
  };
  return { f0, report };
}

// src/pitchdesk.ts
var clock = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
var pct = (x) => `${Math.round(x * 100)}%`;
var keyText = (k) => k === 0 ? "\u539F\u8C03" : k > 0 ? `\u5347 ${k}` : `\u964D ${-k}`;
var SECTION = { chorus: "\u54CD\u7684\u6BB5\uFF08\u591A\u534A\u662F\u526F\u6B4C\uFF09", verse: "\u4E2D\u7B49\u7684\u6BB5", quiet: "\u8F7B\u7684\u6BB5" };
var sectionAt = (sections, t) => sections.find((s) => t >= s.startSec && t < s.endSec)?.kind;
function look(doc, f, notes, a, b) {
  const key = doc.state.key;
  const inside = notes.filter((n) => n.a < b && n.b > a);
  let hoarse = 0, total = 0;
  for (const n of inside) {
    const d = n.b - n.a;
    hoarse += hoarseAt(n.midi + key) * d;
    total += d;
  }
  const out = inside.filter((n) => Math.round(n.midi + key) > HER_HIGH || Math.round(n.midi + key) < HER_LOW);
  const base = doc.plan ?? doc.raw;
  let fixed = 0, edited = 0;
  for (let i = Math.max(0, a); i < Math.min(f.length, b); i++) {
    if (doc.raw[i] > 0 && base[i] > 0 && Math.abs(midiOf(base[i]) - midiOf(doc.raw[i])) > 1) fixed++;
    if (f[i] > 0 && base[i] > 0 && Math.abs(midiOf(f[i]) - midiOf(base[i])) > 0.3) edited++;
  }
  const sung = inside.map((n) => n.midi + key);
  return {
    inside,
    out,
    fixed: fixed / FPS,
    edited: edited / FPS,
    hoarse: total ? hoarse / total : 0,
    low: sung.length ? Math.min(...sung) : null,
    high: sung.length ? Math.max(...sung) : null
  };
}
function phrasesOf(notes) {
  const out = [];
  for (const n of notes) {
    const last = out[out.length - 1];
    if (last && n.a / FPS - last.end < 0.6) last.end = n.b / FPS;
    else out.push({ start: n.a / FPS, end: n.b / FPS, text: "" });
  }
  return out;
}
function compute(doc, ops = doc.state.ops) {
  const f = compose(doc.raw, doc.plan, ops);
  return { f, notes: notesOf(f, marksOf(ops)) };
}
function overview(doc) {
  const { f, notes } = compute(doc);
  const { song, state } = doc;
  const lines = song.lyrics.length ? song.lyrics : phrasesOf(notes);
  const seen = /* @__PURE__ */ new Map();
  const rows = [];
  lines.forEach((l, i) => {
    const a = Math.round(l.start * FPS), b = Math.round((l.end || l.start + 4) * FPS);
    const s = look(doc, f, notes, a, b);
    if (!s.inside.length) return;
    const nth = l.text ? (seen.get(l.text) ?? 0) + 1 : 0;
    if (l.text) seen.set(l.text, nth);
    const sec = sectionAt(song.sections, l.start);
    const flags = [
      `\u5531 ${noteName(s.low)}\u2013${noteName(s.high)}`,
      `\u6C99 ${pct(s.hoarse)}`,
      s.out.length ? `\u51FA\u97F3\u57DF ${s.out.length} \u4E2A\uFF08${[...new Set(s.out.map((n) => noteName(n.midi + state.key)))].join(" ")}\uFF09` : "",
      s.fixed >= 0.1 ? `\u81EA\u52A8\u4FEE\u8FC7 ${s.fixed.toFixed(1)} \u79D2` : "",
      s.edited >= 0.1 ? `\u6539\u8FC7 ${s.edited.toFixed(1)} \u79D2` : ""
    ].filter(Boolean);
    rows.push(`${i + 1}. [${clock(l.start)}\u2013${clock(l.end || l.start + 4)}] ${l.text ? `\u300C${l.text}\u300D` : "\uFF08\u4E00\u53E5\uFF09"}${nth > 1 ? `\uFF08\u8FD9\u53E5\u7B2C ${nth} \u6B21\u51FA\u73B0\uFF09` : ""}${sec ? ` \xB7 ${SECTION[sec] ?? sec}` : ""} \xB7 ${flags.join(" \xB7 ")}`);
  });
  const all = look(doc, f, notes, 0, f.length);
  return [
    `\u300A${song.title}\u300B${song.artist ? ` ${song.artist}` : ""} \xB7 ${clock(song.durationSec)} \xB7 \u6B4C\u5E93 id\uFF1A${song.id}`,
    `\u8C03\uFF1A\u73B0\u5728${keyText(state.key)}\uFF08\u5B66\u7684\u65F6\u5019\u81EA\u52A8\u9009\u7684\u662F${keyText(state.autoKey)}\uFF09\u3002\u5979\u5531\u7740\u4E0D\u54D1\u7684\u97F3\u57DF\u662F ${noteName(HER_LOW)}\u2013${noteName(HER_HIGH)}\uFF0C\u300C\u6C99\u300D\u662F\u5979\u5531\u90A3\u4E9B\u97F3\u65F6\u6C99\u54D1\u7684\u6BD4\u4F8B\uFF08\u5927\u80A5\u9C7C\u9ED8\u8BA4\u58F0\u97F3\u5B9E\u6D4B\uFF1B10% \u4EE5\u4E0B\u542C\u7740\u5E72\u51C0\uFF0C30% \u4EE5\u4E0A\u660E\u663E\u54D1\uFF0C\u9AD8\u8FC7 E5 \u4F1A\u7834\uFF09\u3002\u97F3\u540D\u90FD\u662F\u5979\u5B9E\u9645\u5531\u7684\u97F3\uFF08\u7B97\u4E0A\u4E86\u79FB\u8C03\uFF09\u3002`,
    `\u6574\u9996\uFF1A\u5531 ${all.low !== null ? `${noteName(all.low)}\u2013${noteName(all.high)}` : "\u2014"}\uFF0C\u5E73\u5747\u6C99 ${pct(all.hoarse)}\uFF0C\u51FA\u97F3\u57DF\u7684\u97F3 ${all.out.length} \u4E2A\uFF0C\u81EA\u52A8\u4FEE\u6B63\u6539\u8FC7 ${all.fixed.toFixed(1)} \u79D2\uFF08\u548C\u58F0\u628A\u97F3\u6D4B\u4F4E\u4E86\u4E00\u4E2A\u516B\u5EA6\u7684\u5730\u65B9\uFF0C\u5347\u56DE\u53BB\u4E86\uFF09\uFF0C\u6539\u8FC7 ${all.edited.toFixed(1)} \u79D2\uFF0C\u6539\u52A8 ${state.ops.length} \u6B65\u3002`,
    "",
    ...rows,
    "",
    "\u8981\u770B\u67D0\u4E00\u6BB5\u6BCF\u4E2A\u97F3\uFF1Amusic_pitch \u5E26\u4E0A start\u3001end\uFF08\u79D2\uFF09\u3002"
  ].join("\n");
}
function detail(doc, start, end) {
  const { f, notes } = compute(doc);
  const key = doc.state.key;
  const a = Math.max(0, Math.round(start * FPS)), b = Math.min(f.length, Math.round(end * FPS));
  const base = doc.plan ?? doc.raw;
  const inside = notes.filter((n) => n.a < b && n.b > a);
  const lyric = doc.song.lyrics.filter((l) => l.end > start && l.start < end).map((l) => l.text).join(" / ");
  const rows = inside.map((n, k) => {
    const m = n.midi + key;
    const cents = Math.round((n.midi - Math.round(n.midi)) * 100);
    const prev = inside[k - 1];
    const jump = prev ? Math.round(n.midi - prev.midi) : 0;
    const rawM = medianOf(doc.raw, n.a, n.b), baseM = medianOf(base, n.a, n.b);
    const flags = [
      Math.round(m) > HER_HIGH ? "\u9AD8\u51FA\u97F3\u57DF" : Math.round(m) < HER_LOW ? "\u4F4E\u51FA\u97F3\u57DF" : "",
      rawM !== null && Math.abs(n.midi - rawM) > 6 ? `\u539F\u6765\u6D4B\u5230\u7684\u662F ${noteName(rawM + key)}\uFF08\u5DEE ${Math.round(n.midi - rawM)} \u4E2A\u534A\u97F3\uFF09` : "",
      baseM !== null && Math.abs(n.midi - baseM) > 0.3 ? `\u6539\u8FC7\uFF08\u81EA\u52A8\u4FEE\u7684\u662F ${noteName(baseM + key)}\uFF09` : "",
      Math.abs(jump) >= 10 ? `\u6BD4\u4E0A\u4E00\u4E2A\u97F3${jump > 0 ? "\u9AD8" : "\u4F4E"} ${Math.abs(jump)} \u4E2A\u534A\u97F3` : ""
    ].filter(Boolean);
    return `- ${clock(n.a / FPS)}\u2013${clock(n.b / FPS)} ${noteName(m)}${cents ? `\uFF08${cents > 0 ? "\u504F\u9AD8" : "\u504F\u4F4E"} ${Math.abs(cents)} \u97F3\u5206\uFF09` : ""} \xB7 \u6C99 ${pct(hoarseAt(m))}${flags.length ? ` \xB7 ${flags.join(" \xB7 ")}` : ""}`;
  });
  return [
    `\u300A${doc.song.title}\u300B${clock(start)}\u2013${clock(end)}${lyric ? `\u300C${lyric}\u300D` : ""}\uFF1A${inside.length} \u4E2A\u97F3\uFF08\u8C03\uFF1A${keyText(key)}\uFF1B\u97F3\u540D\u662F\u5979\u5B9E\u9645\u5531\u7684\u97F3\uFF09`,
    ...rows,
    `\u6B4C\u5E93 id\uFF1A${doc.song.id}`
  ].join("\n");
}
function medianOf(f, a, b) {
  const ms = [];
  for (let i = a; i < b; i++) if (f[i] > 0) ms.push(midiOf(f[i]));
  if (!ms.length) return null;
  ms.sort((x, y) => x - y);
  return ms[ms.length >> 1];
}
function toOp(c, frames) {
  const a = Math.max(0, Math.round(c.start * FPS)), b = Math.min(frames, Math.round(c.end * FPS));
  if (!(b > a)) throw new Error(`\u65F6\u95F4\u4E0D\u5BF9\uFF1A${c.start}\u2013${c.end}`);
  switch (c.action) {
    case "shift":
      return { a, b, kind: "shift", semitones: Math.max(-24, Math.min(24, Math.round(Number(c.semitones ?? 0) * 10) / 10)) };
    case "snap":
      return { a, b, kind: "snap" };
    case "reset":
      return { a, b, kind: "source", source: "plan" };
    case "use_measured":
      return { a, b, kind: "source", source: "raw" };
    case "tune":
      return { a, b, kind: "tune", center: clamp01((c.center ?? 100) / 100), flatten: clamp01((c.flatten ?? 0) / 100) };
    default:
      throw new Error(`\u4E0D\u8BA4\u8BC6\u7684\u6539\u6CD5 ${String(c.action)}`);
  }
}
var clamp01 = (x) => Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0));

// src/pitchskill.ts
var PITCH_SKILL = {
  name: "xiaoman-pitch",
  description: "\u5531\u6B4C\u63D2\u4EF6\u4FEE\u97F3\uFF1A\u7528\u6237\u8BF4\u5979\u5531\u7684\u67D0\u9996\u6B4C\u54D1\u3001\u8DD1\u8C03\u3001\u9AD8\u97F3\u7834\u4E86\u3001\u67D0\u53E5\u4E0D\u5BF9\u65F6\uFF0C\u600E\u4E48\u4ECE\u97F3\u9AD8\u62A5\u544A\u91CC\u627E\u5230\u662F\u54EA\u51E0\u4E2A\u97F3\u3001\u600E\u4E48\u6539\u3002",
  whenToUse: "\u7528\u6237\u5BF9\u6B4C\u5E93\u91CC\u67D0\u9996\u6B4C\u7684\u5531\u6CD5\u4E0D\u6EE1\u610F\uFF0C\u6216\u8005\u60F3\u6539\u8C03\u3001\u6539\u67D0\u53E5\u7684\u97F3\u9AD8\u65F6",
  source: "runtime",
  content: `# \u7528\u5BF9\u8BDD\u4FEE\u97F3

\u5979\u5B66\u4E00\u9996\u6B4C\uFF0C\u662F\u6309\u300C\u5979\u8981\u5531\u7684\u97F3\u9AD8\u7EBF\u300D\u628A\u539F\u5531\u7684\u5E72\u58F0\u6362\u6210\u5979\u7684\u58F0\u97F3\u3002\u97F3\u9AD8\u7EBF\u6765\u81EA\u4E24\u6B65\uFF1A\u5148\u6D4B\u539F\u5531\u7684\u97F3\uFF08RMVPE\uFF09\uFF0C\u518D\u81EA\u52A8\u4FEE\u4E00\u79CD\u5E38\u89C1\u7684\u9519\u2014\u2014\u51E0\u4E2A\u4EBA\u5DEE\u4E00\u4E2A\u516B\u5EA6\u4E00\u8D77\u5531\uFF08\u548C\u58F0\uFF09\u65F6\uFF0C\u6D4B\u5230\u7684\u97F3\u4F1A\u88AB\u62C9\u4F4E\u4E00\u4E2A\u516B\u5EA6\uFF0C\u81EA\u52A8\u4FEE\u6B63\u628A\u8FD9\u4E9B\u5730\u65B9\u5347\u56DE\u53BB\u3002\u53E6\u5916\u5B66\u7684\u65F6\u5019\u4F1A\u9009\u4E00\u4E2A\u8C03\uFF08\u6574\u9996\u5347\u964D\u51E0\u4E2A\u534A\u97F3\uFF09\uFF0C\u8BA9\u5979\u5C3D\u91CF\u5531\u5728\u81EA\u5DF1\u4E0D\u54D1\u7684\u97F3\u57DF\u91CC\u3002

\u6240\u4EE5\u5979\u5531\u5F97\u4E0D\u597D\uFF0C\u51E0\u4E4E\u90FD\u662F\u8FD9\u4E09\u79CD\u539F\u56E0\u4E4B\u4E00\uFF0C\u6BCF\u79CD\u5728 music_pitch \u7684\u62A5\u544A\u91CC\u90FD\u770B\u5F97\u51FA\u6765\uFF1A

| \u7528\u6237\u600E\u4E48\u8BF4 | \u62A5\u544A\u91CC\u901A\u5E38\u662F\u4EC0\u4E48\u6837 | \u4E00\u822C\u600E\u4E48\u6539 |
|---|---|---|
| \u300C\u8FD9\u53E5\u54D1\u300D\u300C\u6C99\u6C99\u7684\u300D\u300C\u5531\u4E0D\u4E0A\u53BB / \u4E0B\u4E0D\u6765\u300D | \u8FD9\u53E5\u300C\u6C99\u300D\u5F88\u9AD8\uFF0830% \u4EE5\u4E0A\uFF09\uFF1B\u97F3\u5728 A#3 \u4EE5\u4E0B\uFF0C\u6216\u8005\u51FA\u97F3\u57DF | \u6574\u9996\u5927\u90E8\u5206\u90FD\u4F4E\uFF1A\u6574\u9996\u5347\u8C03\uFF08key\uFF09\u3002\u53EA\u662F\u8FD9\u51E0\u4E2A\u97F3\u4F4E\uFF1A\u5148\u770B\u662F\u4E0D\u662F\u516B\u5EA6\u9519\u4E86\uFF08\u89C1\u4E0B\u4E00\u884C\uFF09\uFF0C\u662F\u5C31\u5347 12\uFF1B\u4E0D\u662F\u5C31\u53EA\u80FD\u6362\u8C03\u6216\u8005\u63A5\u53D7 |
| \u300C\u7A81\u7136\u6389\u4E0B\u53BB / \u8DF3\u4E0A\u53BB\u4E00\u4E2A\u516B\u5EA6\u300D\u300C\u8FD9\u4E2A\u5B57\u5531\u5F97\u50CF\u7537\u58F0\u300D | \u67D0\u4E2A\u97F3\u6BD4\u524D\u540E\u7684\u97F3\u4F4E\uFF08\u6216\u9AD8\uFF0910 \u4E2A\u534A\u97F3\u4EE5\u4E0A\uFF1B\u300C\u539F\u6765\u6D4B\u5230\u7684\u662F X\u300D\u5DEE 12\uFF1B\u6216\u8005\u300C\u81EA\u52A8\u4FEE\u8FC7\u300D\u7684\u5730\u65B9\u672C\u6765\u6CA1\u9519 | \u88AB\u548C\u58F0\u62C9\u4F4E\u7684\uFF1Ashift +12\u3002\u81EA\u52A8\u4FEE\u6B63\u5347\u9519\u4E86\u7684\uFF1Ause_measured\uFF08\u7528\u539F\u6765\u6D4B\u5230\u7684\uFF09 |
| \u300C\u9AD8\u97F3\u7834\u4E86\u300D\u300C\u523A\u8033\u300D | \u97F3\u5728 F5 \u4EE5\u4E0A\uFF0C\u300C\u6C99\u300D\u63A5\u8FD1 100% | \u8FD9\u51E0\u4E2A\u97F3\u964D 12\uFF0C\u6216\u8005\u6574\u9996\u964D\u8C03 |
| \u300C\u6709\u70B9\u8DD1\u8C03\u300D\u300C\u4E0D\u51C6\u300D | \u97F3\u504F\u9AD8 / \u504F\u4F4E\u51E0\u5341\u97F3\u5206 | snap\uFF08\u5BF9\u51C6\u534A\u97F3\uFF09\uFF1B\u53EA\u60F3\u7A0D\u5FAE\u51C6\u4E00\u70B9\u7528 tune\uFF0Ccenter 50\u201380 |
| \u300C\u592A\u6B7B\u677F\u4E86\u300D\u300C\u50CF\u673A\u5668\u300D | \u6539\u8FC7\u7684\u5730\u65B9\u62C9\u76F4\u592A\u591A | reset \u6062\u590D\uFF0C\u6216\u8005 tune \u7684 flatten \u8C03\u5C0F |

\u300C\u6C99\u300D\u662F\u6309\u5927\u80A5\u9C7C\u9ED8\u8BA4\u58F0\u97F3\u5B9E\u6D4B\u7684\uFF1A\u5531 A#3\u2013E5 \u65F6 10% \u4EE5\u4E0B\uFF0C\u542C\u7740\u5E72\u51C0\uFF1B\u8D8A\u5F80\u4E0B\u8D8A\u6C99\uFF08G3 \u5927\u7EA6 15%\uFF0CD3 \u5927\u7EA6 40%\uFF09\uFF0CF5 \u5F80\u4E0A\u5C31\u7834\u4E86\u3002\u7528\u6237\u6362\u4E86\u522B\u7684\u58F0\u97F3\u6A21\u578B\uFF0C\u8FD9\u4E2A\u6570\u53EA\u80FD\u53C2\u8003\u3002

## \u600E\u4E48\u627E\u5230\u7528\u6237\u8BF4\u7684\u90A3\u4E00\u53E5

1. music_pitch \u4E0D\u5E26\u65F6\u95F4\uFF0C\u5148\u770B\u6574\u9996\uFF1A\u6BCF\u53E5\u4E00\u884C\uFF0C\u6709\u6B4C\u8BCD\u3001\u65F6\u95F4\u3001\u51FA\u73B0\u7B2C\u51E0\u6B21\u3001\u5728\u54CD\u7684\u6BB5\uFF08\u591A\u534A\u662F\u526F\u6B4C\uFF09\u8FD8\u662F\u8F7B\u7684\u6BB5\u3002
   - \u4F8B\uFF1A\u300C\u526F\u6B4C\u7B2C\u4E8C\u904D\u90A3\u4E2A\u9AD8\u97F3\u300D\u2192 \u627E\u91CD\u590D\u51FA\u73B0\u7684\u3001\u5728\u300C\u54CD\u7684\u6BB5\u300D\u91CC\u7684\u90A3\u53E5\uFF0C\u53D6\u7B2C 2 \u6B21\u51FA\u73B0\u7684\u90A3\u884C\u3002
   - \u4F8B\uFF1A\u300C\u521A\u5F00\u59CB\u90A3\u53E5\u300D\u2192 \u7B2C\u4E00\u884C\u3002\u300C\u4E00\u5206\u534A\u5DE6\u53F3\u300D\u2192 \u65F6\u95F4\u5728 1:30 \u9644\u8FD1\u7684\u51E0\u884C\u3002
2. \u5E26\u4E0A\u90A3\u53E5\u7684 start\u3001end \u518D\u770B\u4E00\u6B21\uFF0C\u6BCF\u4E2A\u97F3\u4E00\u884C\uFF1A\u54EA\u4E2A\u97F3\u9AD8\u51FA\u97F3\u57DF\u3001\u54EA\u4E2A\u97F3\u6BD4\u524D\u4E00\u4E2A\u8DF3\u4E86\u4E00\u4E2A\u516B\u5EA6\u3001\u54EA\u4E2A\u97F3\u81EA\u52A8\u4FEE\u8FC7\u3002
3. \u53EA\u6539\u6709\u95EE\u9898\u7684\u90A3\u51E0\u4E2A\u97F3\u7684\u65F6\u95F4\u6BB5\uFF08start/end \u6536\u7D27\u5230\u90A3\u51E0\u4E2A\u97F3\uFF09\uFF0C\u522B\u7684\u5730\u65B9\u4E0D\u52A8\u3002

## \u6539\u5B8C

- music_pitch_edit \u6539\u5B8C\u4F1A\u6574\u9996\u91CD\u65B0\u5531\uFF08\u7EA6 20 \u79D2\uFF09\uFF0C\u64AD\u653E\u5668\u91CC\u76F4\u63A5\u6362\u6210\u65B0\u7684\uFF0C\u8FD4\u56DE\u6539\u540E\u7684\u90A3\u51E0\u4E2A\u97F3\u3002
- \u8DDF\u7528\u6237\u8BF4\u6E05\u695A\u6539\u4E86\u54EA\u91CC\u3001\u4E3A\u4EC0\u4E48\uFF08\u4F8B\uFF1A\u300C2:14 \u90A3\u53E5\u300E\u6545\u4E8B\u7684\u5C0F\u9EC4\u82B1\u300F\u91CC\u300E\u82B1\u300F\u88AB\u548C\u58F0\u5E26\u4F4E\u4E86\u4E00\u4E2A\u516B\u5EA6\uFF0C\u6211\u5347\u56DE\u53BB\u4E86\u300D\uFF09\uFF0C\u8BA9\u7528\u6237\u542C\u4E00\u4E0B\u3002
- \u7528\u6237\u89C9\u5F97\u4E0D\u5BF9\uFF1Amusic_pitch_undo \u64A4\u56DE\uFF1B\u7528\u6237\u4E5F\u53EF\u4EE5\u81EA\u5DF1\u5728\u4FEE\u97F3\u9875\u91CC\u770B\u3001\u542C\u3001\u64A4\u9500\uFF08\u5BF9\u8BDD\u91CC\u7684\u5361\u7247\u4E0A\u6709\u300C\u6253\u5F00\u4FEE\u97F3\u9875\u300D\uFF09\u3002
- \u8FD9\u9996\u5982\u679C\u662F\u4EE5\u524D\u5B66\u7684\uFF0C\u6CA1\u7559\u4FEE\u97F3\u8981\u7528\u7684\u5206\u8F68\uFF0C\u62A5\u544A\u4F1A\u8BF4\u8981\u91CD\u5B66\uFF1Amusic_learn \u5E26 relearn=true\uFF08\u65E7\u7684\u90A3\u7248\u5B66\u6210\u4E4B\u524D\u4E00\u76F4\u5728\uFF09\u3002

## \u8C03\uFF08key\uFF09

- \u6574\u9996\u5347\u964D\uFF0C\u4F34\u594F\u4E5F\u8DDF\u7740\u79FB\uFF0C\u4F46\u4F34\u594F\u53EA\u79FB\u4E0D\u5230\u516B\u5EA6\u7684\u90A3\u90E8\u5206\uFF08+7 \u548C -5 \u5BF9\u4F34\u594F\u662F\u4E00\u6837\u7684\uFF09\uFF0C\u6240\u4EE5\u5979\u5531\u9AD8\u516B\u5EA6\u3001\u4F4E\u516B\u5EA6\u90FD\u8FD8\u5728\u8C03\u4E0A\u3002
- \u5B66\u7684\u65F6\u5019\u81EA\u52A8\u9009\u7684\u8C03\uFF0C\u662F\u8BA9\u6574\u9996\u300C\u6C99\u300D\u7684\u5E73\u5747\u503C\u6700\u5C0F\u7684\u90A3\u4E2A\u3002\u6574\u9996\u5927\u90E8\u5206\u53E5\u5B50\u90FD\u6C99\u7684\u65F6\u5019\uFF0C\u6362\u8C03\u6BD4\u4E00\u4E2A\u4E2A\u97F3\u53BB\u6539\u66F4\u6709\u6548\uFF1B\u53EA\u662F\u4E00\u4E24\u53E5\u7684\u95EE\u9898\uFF0C\u6539\u90A3\u51E0\u4E2A\u97F3\u3002
`
};

// src/agent.ts
var name = "dsh-xiaoman-cover-agent";
var inject = ["tools"];
var text = { schema: { type: "string" }, render: (_a, value) => [{ type: "text", text: value }] };
var gb = (b) => b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`;
var clock2 = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
var API = "/api/dsh-xiaoman-cover";
var watching = /* @__PURE__ */ new Map();
var watchTimer = null;
var watchBusy = false;
function tellSession(ctx, job) {
  if (!job.session || job.reason === "\u53D6\u6D88\u4E86") return;
  const agents = ctx.get?.("agents");
  const agent = agents?.get?.(job.session);
  if (!agent?.followup) {
    console.warn(`[dsh-xiaoman-cover] \u5B66\u5B8C\u6CA1\u80FD\u544A\u8BC9\u4F1A\u8BDD ${job.session}\uFF1A${agents ? "\u4F1A\u8BDD\u4E0D\u5728\u7EBF" : "\u62FF\u4E0D\u5230 agents \u670D\u52A1"}`);
    return;
  }
  const took = job.startedAt && job.endedAt ? `\uFF08\u7528\u65F6 ${clock2((job.endedAt - job.startedAt) / 1e3)}\uFF09` : "";
  const safe = (v) => String(v ?? "").replace(/[\r\n\t]+/g, " ").replace(/[\[\]<>]/g, "").slice(0, 120);
  const title = safe(job.title), reason = safe(job.reason ?? "\u539F\u56E0\u4E0D\u660E");
  const msg = job.state === "done" ? job.label && String(job.label).includes("\u6CA1\u91CD\u5B66") ? `[\u5531\u6B4C\u63D2\u4EF6] \u300A${title}\u300B\u4EE5\u524D\u5B66\u8FC7\uFF0C\u8FD9\u6B21\u6CA1\u91CD\u5B66\uFF08\u8981\u91CD\u5B66\u5C31\u8DDF\u6211\u8BF4\u300C\u91CD\u5B66\u300D\uFF09\u3002` : job.relearn ? `[\u5531\u6B4C\u63D2\u4EF6] \u300A${title}\u300B\u91CD\u65B0\u5B66\u597D\u4E86${took}\uFF0C\u60F3\u542C\u5C31\u8DDF\u6211\u8BF4\u653E\u300A${title}\u300B\u3002` : `[\u5531\u6B4C\u63D2\u4EF6] \u300A${title}\u300B\u5B66\u4F1A\u4E86${took}\uFF0C\u64AD\u653E\u5668\u4F1A\u81EA\u52A8\u653E\uFF08\u6B63\u5728\u653E\u522B\u7684\u5C31\u6392\u5728\u4E0B\u4E00\u9996\uFF09\u3002` : `[\u5531\u6B4C\u63D2\u4EF6] \u300A${title}\u300B\u6CA1\u5B66\u6210\uFF1A${reason}`;
  void Promise.resolve(agent.followup(Object.freeze({ id: randomUUID2(), role: "user", content: [{ type: "text", text: msg }], source: { kind: "dsh-xiaoman-cover" } }))).catch(() => {
  });
}
function watchJob(jobId, ctx, session) {
  watching.set(jobId, { ctx, session, miss: 0 });
  if (watchTimer) return;
  watchTimer = setInterval(() => void pollWatched(), 2e3);
  try {
    watchTimer.unref?.();
  } catch {
  }
}
async function pollWatched() {
  if (watchBusy) return;
  watchBusy = true;
  try {
    await pollWatchedInner();
  } finally {
    watchBusy = false;
  }
}
async function pollWatchedInner() {
  if (!watching.size) {
    if (watchTimer) {
      clearInterval(watchTimer);
      watchTimer = null;
    }
    return;
  }
  let jobs = [];
  try {
    const r = await svcJson(`${API}/jobs`);
    jobs = Array.isArray(r.jobs) ? r.jobs : [];
  } catch {
    return;
  }
  for (const [id, w] of Array.from(watching.entries())) {
    const j = jobs.find((x) => x && x.id === id);
    if (!j) {
      w.miss = (w.miss || 0) + 1;
      if (w.miss > 15) watching.delete(id);
      continue;
    }
    w.miss = 0;
    if (j.state === "done" || j.state === "failed" || j.state === "canceled" || j.state === "cancelled") {
      watching.delete(id);
      try {
        tellSession(w.ctx, { ...j, session: w.session });
      } catch (e) {
        console.warn("[dsh-xiaoman-cover] \u5B66\u5B8C\u901A\u77E5\u5931\u8D25\uFF1A" + e.message);
      }
    }
  }
}
var toF32 = (b64) => {
  const buf = Buffer.from(b64, "base64");
  const ab = new ArrayBuffer(buf.byteLength);
  new Uint8Array(ab).set(buf);
  return new Float32Array(ab);
};
var fromF32 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");
async function findSong(want) {
  const w = want.trim();
  if (!w) return null;
  const r = await svcJson(`${API}/library`);
  const songs = Array.isArray(r.songs) ? r.songs : [];
  return songs.find((s) => s.id === w) ?? songs.find((s) => s.title === w) ?? songs.find((s) => s.title.includes(w) || w.includes(s.title)) ?? null;
}
async function openPitch(want) {
  const w = String(want ?? "").trim();
  if (!w) throw new Error("\u6B4C\u540D\u6216\u6B4C\u5E93 id \u662F\u4EC0\u4E48\uFF1F");
  const hit = await findSong(w);
  if (!hit) throw new Error(`\u6B4C\u5E93\u91CC\u6CA1\u6709\u300C${want}\u300D`);
  const id = String(hit.id);
  let ed = null;
  for (let i = 0; i < 150; i++) {
    try {
      ed = await svcJson(`${API}/edit?id=${encodeURIComponent(id)}`);
    } catch (e) {
      const msg = e.message;
      if (!msg.includes("\u6B63\u5728\u6D4B\u8FD9\u9996\u6B4C\u7684\u97F3\u9AD8")) throw e;
      ed = { ok: false, measuring: true };
    }
    if (ed && ed.ok) break;
    if (!(ed && ed.measuring)) throw new Error(ed?.error ?? "\u8FD9\u9996\u7684\u97F3\u9AD8\u8BFB\u4E0D\u5230");
    await new Promise((r) => setTimeout(r, 2e3));
  }
  if (!ed?.ok) throw new Error("\u8FD9\u9996\u7684\u97F3\u9AD8\u8FD8\u6CA1\u6D4B\u597D\uFF0C\u8FC7\u4E00\u4F1A\u513F\u518D\u770B");
  let song = { id, title: hit.title ?? id, artist: hit.artist ?? "", lyrics: ed.lyrics ?? [], sections: [], durationSec: ed.durationSec ?? 0 };
  try {
    const sr = await svcJson(`${API}/song?id=${encodeURIComponent(id)}`);
    if (sr?.song) song = sr.song;
  } catch {
  }
  if (!Array.isArray(song.lyrics)) song.lyrics = ed.lyrics ?? [];
  if (!Array.isArray(song.sections)) song.sections = [];
  return { id, doc: { song, raw: toF32(String(ed.raw ?? "")), plan: ed.plan ? toF32(String(ed.plan)) : null, state: ed.state ?? { autoKey: 0, key: 0, ops: [] } } };
}
async function savePitch(id, doc, ops, key) {
  const k = Math.max(-24, Math.min(24, Math.round(key)));
  const f0 = fromF32(doc.plan ?? doc.raw);
  const r = await svcJson(`${API}/edit-save`, { method: "POST", body: { id, f0, key: k, ops: ops.slice(0, 2e3) } });
  const pingEdited = async () => {
    try {
      await svcJson(`${API}/player`, { method: "POST", body: { action: "edited", song: id } });
    } catch {
    }
  };
  if (typeof r?.sec === "number") {
    await pingEdited();
    return { sec: r.sec };
  }
  const deadline = Date.now() + 15 * 6e4;
  for (; ; ) {
    const jr = await svcJson(`${API}/jobs`);
    const cands = (jr.jobs ?? []).filter((x) => x && x.kind === "resing" && (x.songId === id || x.id === `resing::${id}`)).sort((a, b) => Number(b.startedAt ?? 0) - Number(a.startedAt ?? 0));
    const j = cands[0];
    if (j) {
      if (j.state === "done") {
        await pingEdited();
        return { sec: j.startedAt && j.endedAt ? Math.max(0, Math.round((j.endedAt - j.startedAt) / 1e3)) : 0 };
      }
      if (j.state === "failed") throw new Error(String(j.reason || "\u91CD\u5531\u6CA1\u6210"));
      if (j.state === "canceled" || j.state === "cancelled") throw new Error("\u91CD\u5531\u88AB\u53D6\u6D88\u4E86");
    }
    if (Date.now() > deadline) throw new Error("\u6574\u9996\u91CD\u5531\u8D85\u8FC7 15 \u5206\u949F\u8FD8\u6CA1\u5B8C");
    await new Promise((r2) => setTimeout(r2, 1500));
  }
}
function apply(ctx) {
  const reg = (tool, label) => ctx.effect(() => ctx.tools.register(tool), label);
  reg(defineTool({
    name: "music_status",
    description: "\u5531\u6B4C\u63D2\u4EF6\uFF08dsh-xiaoman-cover\uFF09\u7684\u72B6\u6001\uFF1A\u5B66\u6B4C\u51C6\u5907\u597D\u4E86\u6CA1\u6709\u3001\u8FD8\u7F3A\u4EC0\u4E48\uFF08\u73AF\u5883\u3001\u6A21\u578B\u3001\u5979\u7684\u58F0\u97F3\uFF09\u3001\u663E\u5361\u3001\u6B4C\u5E93\u6709\u51E0\u9996\u3001\u6B63\u5728\u5B66\u54EA\u9996\u3002\u7528\u6237\u60F3\u542C\u6B4C\u3001\u60F3\u5B66\u6B4C\uFF0C\u6216\u8005\u95EE\u5531\u6B4C\u63D2\u4EF6\u600E\u4E48\u6837\u4E86\uFF0C\u5148\u770B\u8FD9\u4E2A\u3002\u7F3A\u73AF\u5883\u6216\u6A21\u578B\u5C31\u76F4\u63A5 music_prepare\uFF0C\u4E0D\u7528\u95EE\u7528\u6237\uFF08\u9ED8\u8BA4\u5C31\u662F\u6700\u597D\u7684\uFF09\uFF1B\u552F\u4E00\u8981\u7528\u6237\u7ED9\u7684\u662F\u5979\u7684\u58F0\u97F3\u6A21\u578B\uFF08DDSP-SVC 6.3 \u8BAD\u7684 .pt\uFF09\u3002",
    parameters: {},
    output: text,
    async execute() {
      const [s, lib, jb] = await Promise.all([
        svcJson(`${API}/studio`),
        svcJson(`${API}/library`),
        svcJson(`${API}/jobs`)
      ]);
      const songs = lib.songs ?? [];
      const jobs = jb.jobs ?? [];
      const running = jobs.find((j) => j.state === "running" && j.kind !== "resing");
      const resingRunning = jobs.find((j) => j.state === "running" && j.kind === "resing");
      const queued = jobs.filter((j) => j.state === "queued");
      const ended = jobs.filter((j) => (j.state === "done" || j.state === "failed") && j.kind !== "resing" && !j.rerun).slice(-3);
      const needs = Array.isArray(s.needs) ? s.needs : [];
      const lines = [
        s.mode === "manual" ? "\u5B66\u6B4C\uFF1A\u7528\u7684\u662F\u7528\u6237\u81EA\u5DF1\u914D\u7684\u73AF\u5883\uFF08\u624B\u52A8\u6A21\u5F0F\uFF09\u3002" : s.ready ? "\u5B66\u6B4C\uFF1A\u51C6\u5907\u597D\u4E86\uFF0C\u53EF\u4EE5\u5B66\u3002" : `\u5B66\u6B4C\uFF1A\u8FD8\u6CA1\u51C6\u5907\u597D\uFF0C\u7F3A ${needs.map((n) => `${n.name}${n.bytes ? `\uFF08${gb(n.bytes)}\uFF09` : ""}`).join("\u3001")}\u3002`,
        s.preparing ? `\u6B63\u5728\u4E00\u952E\u51C6\u5907\uFF1A${(s.env?.steps ?? []).filter((x) => x.state !== "pending").map((x) => `${x.name} ${x.state === "done" ? "\u2713" : x.state === "running" ? "\u8FDB\u884C\u4E2D" : x.state === "failed" ? `\u5931\u8D25\uFF1A${x.detail ?? ""}` : ""}`).join("\uFF1B")}` : "",
        s.prepareError ? `\u4E0A\u6B21\u51C6\u5907\u5931\u8D25\uFF1A${s.prepareError}` : "",
        s.env?.gpu ? `\u663E\u5361\uFF1A${s.env.gpu.name}\uFF0C${Math.round(s.env.gpu.memoryMB / 1024)} GB` : "",
        `\u5979\u7684\u58F0\u97F3\uFF1A${(s.voices ?? []).length ? (s.voices ?? []).map((v) => v.name + (v.id === s.voice ? "\uFF08\u5728\u7528\uFF09" : "")).join("\u3001") : "\u8FD8\u6CA1\u6709\uFF08\u8981\u4E00\u4E2A\u58F0\u97F3\u6A21\u578B .pt\uFF0C\u7528 music_import_voice \u5BFC\u5165\uFF09"}`,
        `\u914D\u65B9\uFF1A${s.recipe?.name ?? ""}`,
        `\u6B4C\u5E93\uFF1A${songs.length} \u9996`,
        running ? `\u6B63\u5728\u5B66\u300A${running.title}\u300B\uFF1A${running.label} ${Math.round(running.progress * 100)}%` : "",
        resingRunning ? `\u6B63\u5728\u91CD\u5531\u300A${resingRunning.title}\u300B${Math.round((resingRunning.progress ?? 0) * 100)}%` : "",
        queued.length ? `\u6392\u961F\uFF1A${queued.map((j) => `\u300A${j.title}\u300B`).join("\u3001")}` : "",
        ended.length ? `\u6700\u8FD1\u5B66\u7684\uFF1A${ended.map((j) => `\u300A${j.title}\u300B${j.state === "done" ? "\u5B66\u4F1A\u4E86" : `\u6CA1\u5B66\u6210\uFF08${j.reason ?? "\u539F\u56E0\u4E0D\u660E"}\uFF09`}`).join("\uFF1B")}` : ""
      ];
      return lines.filter(Boolean).join("\n");
    }
  }), "music_status");
  reg(defineTool({
    name: "music_prepare",
    description: "\u4E00\u952E\u51C6\u5907\u5B66\u6B4C\uFF1A\u88C5\u5B66\u6B4C\u73AF\u5883\uFF08Python + PyTorch\uFF0C\u63D2\u4EF6\u81EA\u5DF1\u7684\u76EE\u5F55\uFF0C\u4E0D\u78B0\u7528\u6237\u522B\u7684\u73AF\u5883\uFF09\u3001\u4E0B\u8F7D\u5F53\u524D\u914D\u65B9\u8981\u7684\u6A21\u578B\u3002\u540E\u53F0\u8FDB\u884C\uFF0C\u51E0\u5206\u949F\u5230\u534A\u5C0F\u65F6\uFF08\u770B\u7F51\u901F\uFF09\uFF0C\u8FDB\u5EA6\u7528 music_status \u770B\u3002\u7528\u6237\u4E0D\u7528\u505A\u4EFB\u4F55\u9009\u62E9\uFF0C\u76F4\u63A5\u8C03\u3002",
    parameters: {},
    output: text,
    async execute() {
      const s = await svcJson(`${API}/studio`);
      const needs = Array.isArray(s.needs) ? s.needs : [];
      if (!needs.length) return "\u5DF2\u7ECF\u51C6\u5907\u597D\u4E86\uFF0C\u4E0D\u7528\u518D\u88C5\u3002";
      const work = needs.filter((n) => n.kind !== "voice");
      if (work.length) void svcJson(`${API}/prepare`, { method: "POST", body: {} }).catch(() => {
      });
      const voice = needs.find((n) => n.kind === "voice");
      return [
        work.length ? `\u5F00\u59CB\u51C6\u5907\uFF1A${work.map((n) => `${n.name}${n.bytes ? `\uFF08${gb(n.bytes)}\uFF09` : ""}`).join("\u3001")}\u3002\u5728\u540E\u53F0\u8FDB\u884C\uFF0C\u7528 music_status \u770B\u8FDB\u5EA6\u3002` : "",
        voice ? "\u8FD8\u7F3A\u5979\u7684\u58F0\u97F3\uFF1A\u9700\u8981\u4E00\u4E2A\u58F0\u97F3\u6A21\u578B\u6587\u4EF6\uFF08DDSP-SVC 6.3 \u8BAD\u51FA\u6765\u7684 .pt\uFF09\u3002\u95EE\u7528\u6237\u6A21\u578B\u6587\u4EF6\u5728\u54EA\uFF0C\u7528 music_import_voice \u5BFC\u5165\uFF1B\u6216\u8005\u8BA9\u7528\u6237\u5728\u5531\u6B4C\u9762\u677F\u7684\u300C\u5B66\u6B4C\u8BBE\u7F6E\u300D\u91CC\u628A\u6587\u4EF6\u62D6\u8FDB\u53BB\u3002" : ""
      ].filter(Boolean).join("\n");
    }
  }), "music_prepare");
  reg(defineTool({
    name: "music_import_voice",
    description: "\u5BFC\u5165\u5979\u7684\u58F0\u97F3\uFF1A\u4E00\u4E2A DDSP-SVC 6.3 \u8BAD\u51FA\u6765\u7684 .pt\uFF08\u540C\u4E00\u6587\u4EF6\u5939\u91CC\u7684 .index \u4F1A\u4E00\u8D77\u5E26\u4E0A\uFF09\u3002\u5BFC\u5165\u540E\u5B66\u6B4C\u5C31\u7528\u8FD9\u4E2A\u58F0\u97F3\u3002",
    parameters: {
      path: { type: "string", required: true, description: ".pth \u6587\u4EF6\u5728\u8FD9\u53F0\u7535\u8111\u4E0A\u7684\u5B8C\u6574\u8DEF\u5F84" },
      name: { type: "string", description: "\u7ED9\u8FD9\u4E2A\u58F0\u97F3\u8D77\u4E2A\u540D\u5B57\uFF08\u53EF\u9009\uFF09" }
    },
    output: text,
    async execute(args) {
      const body = { path: String(args.path ?? "") };
      if (args.name) body.name = String(args.name);
      const r = await svcJson(`${API}/voice-import`, { method: "POST", body });
      return `\u5BFC\u5165\u597D\u4E86\uFF08${r.id ?? ""}\uFF09\u3002\u4E4B\u540E\u5B66\u6B4C\u7528\u8FD9\u4E2A\u58F0\u97F3\u3002`;
    }
  }), "music_import_voice");
  reg(defineTool({
    name: "music_train",
    description: "\u8BAD\u4E00\u4E2A\u5979\u81EA\u5DF1\u7684\u97F3\u8272\u6A21\u578B\uFF1A\u7ED9\u4E00\u4E2A\u5E72\u58F0 wav \u76EE\u5F55\uFF08\u6E05\u5531\u3001\u6717\u8BFB\u7684\u5E72\u58F0\uFF0C\u8D8A\u5E72\u51C0\u8D8A\u597D\uFF09\uFF0C\u540E\u53F0\u7528\u5B98\u65B9 DDSP-SVC 6.3 \u8D70\u300C\u9884\u5904\u7406 \u2192 \u8BAD\u7EC3\u300D\u3002\u8981\u663E\u5361\uFF1AN \u5361 CUDA\u3001A \u5361 ROCm \u90FD\u80FD\u8DD1\uFF0C\u6CA1\u663E\u5361\u53EA\u80FD CPU\uFF08\u5F88\u6162\uFF09\u3002\u8BED\u6599\u81F3\u5C11 3 \u4E2A wav\u3002\u8BAD\u5B8C\u7ED9\u540C\u76EE\u5F55\u4E0B model_*.pt \u7684\u8DEF\u5F84\uFF0C\u7528\u6237\u53EF\u4EE5\u5728\u5B66\u6B4C\u8BBE\u7F6E\u91CC\u628A\u5B83\u8BBE\u6210\u6362\u58F0\u6A21\u578B\u3002",
    parameters: {
      datasetDir: { type: "string", required: true, description: "\u5E72\u58F0 wav \u6240\u5728\u76EE\u5F55\uFF08\u7EDD\u5BF9\u8DEF\u5F84\uFF0C\u4F1A\u9012\u5F52\u627E\u4E24\u5C42\uFF09" },
      name: { type: "string", description: "\u6A21\u578B\u540D\uFF08\u5EFA\u8BAD\u7EC3\u76EE\u5F55\u7528\uFF09\uFF1B\u4E0D\u7ED9\u5C31\u6309\u65E5\u671F\u751F\u6210" },
      epochs: { type: "number", description: "\u8BAD\u7EC3\u8F6E\u6570\uFF0C\u9ED8\u8BA4 100\uFF08\u8BED\u6599\u591A\u5C31\u5C11\u8F6E\uFF09" }
    },
    output: text,
    async execute(args) {
      try {
        const body = { datasetDir: String(args.datasetDir ?? "") };
        if (args.name) body.name = args.name;
        if (typeof args.epochs === "number") body.epochs = args.epochs;
        const r = await svcJson(`${API}/train-start`, { method: "POST", body });
        const job = r.job ?? {};
        return `\u5F00\u59CB\u8BAD\u7EC3\u300C${job.name ?? ""}\u300D\uFF08\u9ED8\u8BA4 100 \u8F6E\uFF09\uFF1A\u5148\u9884\u5904\u7406\u518D\u8BAD\u7EC3\uFF0C\u90FD\u5728\u540E\u53F0\u3002\u8FDB\u5EA6\u7528 music_train_status \u770B\uFF1B\u7EC3\u597D\u7684 model_*.pt \u4F1A\u5728 ${job.dir ?? ""} \u91CC\u3002`;
      } catch (err) {
        return err.message;
      }
    }
  }), "music_train");
  reg(defineTool({
    name: "music_train_status",
    description: "\u770B\u8BAD\u97F3\u8272\u6A21\u578B\u7684\u8FDB\u5EA6\uFF1A\u6392\u961F/\u9884\u5904\u7406/\u8BAD\u7EC3\u5230\u54EA\u4E00\u6B65\u3001\u6700\u8FD1\u51E0\u884C\u65E5\u5FD7\u3001\u7EC3\u597D\u7684 model_*.pt \u5728\u54EA\u3002",
    parameters: {},
    output: text,
    async execute() {
      const r = await svcJson(`${API}/train`);
      const jobs = r.jobs ?? [];
      if (!jobs.length) return "\u8FD8\u6CA1\u8BAD\u8FC7\u3002\u8981\u8BAD\u5C31\u7ED9 music_train \u4E00\u4E2A\u5E72\u58F0\u76EE\u5F55\u3002";
      return jobs.slice(-3).map((j) => `\u300C${j.name}\u300D${j.state}\uFF1A${j.label}${j.reason ? `\uFF08${j.reason}\uFF09` : ""}
\u76EE\u5F55\uFF1A${j.dir}${Array.isArray(j.tail) && j.tail.length ? `
\u65E5\u5FD7\uFF1A${j.tail.slice(-3).join(" / ")}` : ""}`).join("\n\n");
    }
  }), "music_train_status");
  reg(defineTool({
    name: "music_search",
    description: "\u627E\u6B4C\uFF1A\u5148\u5728\u5979\u5DF2\u7ECF\u5B66\u4F1A\u7684\u6B4C\u91CC\u627E\uFF0C\u518D\u53BB B \u7AD9\u641C\u89C6\u9891\u3002B \u7AD9\u7ED3\u679C\u91CC\u6311\u4E00\u4E2A\u300C\u6709\u4EBA\u58F0\u5728\u5531\u4E00\u6574\u9996\u6B4C\u300D\u7684\u89C6\u9891\u53BB\u5B66\uFF08\u4E0D\u8981\u7EAF\u97F3\u4E50\u3001\u6559\u5B66\u3001\u5408\u96C6\uFF09\uFF1B\u539F\u5531\u3001\u9AD8\u97F3\u8D28\u7684\u7248\u672C\u6700\u597D\u3002\u4E5F\u53EF\u4EE5\u76F4\u63A5\u7ED9 BV \u53F7\u6216\u89C6\u9891\u94FE\u63A5\u3002",
    parameters: { query: { type: "string", required: true, description: "\u6B4C\u540D\uFF0C\u53EF\u4EE5\u52A0\u6B4C\u624B\uFF1B\u6216\u8005 BV \u53F7 / \u89C6\u9891\u94FE\u63A5" } },
    output: text,
    async execute(args) {
      const q = String(args.query ?? "").trim();
      const lib = await svcJson(`${API}/library`);
      const mine = (lib.songs ?? []).filter((s) => `${s.title} ${s.artist}`.toLowerCase().includes(q.toLowerCase().split(/\s+/)[0] ?? "")).slice(0, 5);
      let hits = [];
      if (q) {
        try {
          const r = await svcJson(`${API}/search`, { method: "POST", body: { q } });
          hits = Array.isArray(r.hits) ? r.hits : [];
        } catch {
          hits = [];
        }
      }
      return [
        `${mine.length ? `\u5979\u4F1A\u5531 ${mine.length} \u9996` : "\u5979\u8FD8\u4E0D\u4F1A\u5531"}\uFF1BB \u7AD9\u4E0A${hits.length ? `\u627E\u5230 ${Math.min(hits.length, 8)} \u4E2A` : "\u6CA1\u627E\u5230"}\u3002`,
        mine.length ? `\u5979\u5DF2\u7ECF\u4F1A\u5531\uFF1A
${mine.map((s) => `- \u300A${s.title}\u300B${s.artist ? ` ${s.artist}` : ""}\uFF08\u6B4C\u5E93 id\uFF1A${s.id}\uFF09`).join("\n")}` : "\u5979\u8FD8\u4E0D\u4F1A\u5531\u8FD9\u9996\u3002",
        hits.length ? `B \u7AD9\u4E0A\uFF1A
${hits.slice(0, 8).map((h) => `- ${h.bvid}  ${h.title}  \xB7 ${h.up} \xB7 ${clock2(Number(h.durationSec) || 0)}${h.views ? ` \xB7 ${h.views} \u64AD\u653E` : ""}  \uFF08\u731C\u7684\u6B4C\u540D\uFF1A${h.guess ?? ""}\uFF09`).join("\n")}` : "B \u7AD9\u4E0A\u6CA1\u641C\u5230\uFF08\u6216\u8005\u641C\u7D22\u6682\u65F6\u7528\u4E0D\u4E86\uFF09\u3002"
      ].join("\n\n");
    }
  }), "music_search");
  reg(defineTool({
    name: "music_learn",
    description: "\u8BA9\u5979\u5B66\u4E00\u9996\u6B4C\uFF08B \u7AD9\u89C6\u9891\uFF0C\u6216\u672C\u5730\u97F3\u9891\u6587\u4EF6\uFF09\uFF1A\u5728\u7528\u6237\u7535\u8111\u4E0A\u5206\u79BB\u4EBA\u58F0\u3001\u6362\u6210\u5979\u7684\u58F0\u97F3\uFF0C\u4E00\u9996\u5927\u7EA6 3 \u5206\u949F\uFF08\u770B\u663E\u5361\uFF09\u3002\u5728\u540E\u53F0\u5B66\uFF0C\u5B66\u4F1A\u4E86\u64AD\u653E\u5668\u4F1A\u81EA\u52A8\u653E\uFF08\u6B63\u5728\u653E\u522B\u7684\u5C31\u6392\u5728\u4E0B\u4E00\u9996\uFF09\uFF0C\u4E0D\u7528\u7B49\u5B83\u5B66\u5B8C\uFF1A\u544A\u8BC9\u7528\u6237\u5927\u6982\u51E0\u5206\u949F\u540E\u4F1A\u653E\uFF0C\u8FD9\u4E00\u8F6E\u5C31\u53EF\u4EE5\u7ED3\u675F\u3002\u5B66\u5B8C\uFF08\u6216\u6CA1\u5B66\u6210\uFF09\u4F1A\u5728\u8FD9\u4E2A\u4F1A\u8BDD\u91CC\u6536\u5230\u4E00\u6761\u300C[\u5531\u6B4C\u63D2\u4EF6]\u300D\u6D88\u606F\u3002\u6B4C\u540D\u8981\u51C6\uFF08\u5BF9\u6B4C\u8BCD\u8981\u7528\uFF09\u3002",
    parameters: {
      bvid: { type: "string", description: "BV \u53F7\u6216\u89C6\u9891\u94FE\u63A5\uFF08\u4ECE B \u7AD9\u5B66\u65F6\u7ED9\uFF09" },
      file: { type: "string", description: "\u672C\u5730\u97F3\u9891\u6587\u4EF6\u7684\u7EDD\u5BF9\u8DEF\u5F84\uFF08wav/mp3/flac/m4a\uFF09\u2014\u2014\u6709 F \u76D8\u65E0\u635F\u5E93\u6216\u7F51\u76D8\u4E0B\u597D\u7684\u6587\u4EF6\u65F6\u7528\u8FD9\u4E2A\uFF0C\u97F3\u8D28\u6BD4 B \u7AD9\u597D" },
      title: { type: "string", required: true, description: "\u6B4C\u540D\uFF08\u5E72\u51C0\u7684\u6B4C\u540D\uFF0C\u4E0D\u8981\u300CMV\u300D\u300C\u9AD8\u97F3\u8D28\u300D\u8FD9\u4E9B\uFF09" },
      artist: { type: "string", description: "\u539F\u5531\u6B4C\u624B\uFF08\u77E5\u9053\u5C31\u586B\uFF0C\u5BF9\u6B4C\u8BCD\u66F4\u51C6\uFF09" },
      page: { type: "number", description: "\u5206 P\uFF08\u9ED8\u8BA4\u7B2C 1 \u4E2A\uFF09" },
      relearn: { type: "boolean", description: "\u5DF2\u7ECF\u4F1A\u5531\u4E5F\u91CD\u5B66\u4E00\u904D\uFF08\u4EE5\u524D\u5B66\u7684\u6B4C\u6CA1\u7559\u4FEE\u97F3\u8981\u7528\u7684\u5206\u8F68\uFF0C\u8981\u4FEE\u97F3\u5F97\u5148\u91CD\u5B66\uFF1B\u65E7\u7684\u90A3\u7248\u5B66\u6210\u4E4B\u524D\u4E00\u76F4\u5728\uFF09" }
    },
    output: text,
    async execute(args, exec) {
      const local = String(args.file ?? "").trim();
      const bv = String(args.bvid ?? "").trim();
      if (!local && !bv) return "\u8981\u4E48\u7ED9\u672C\u5730\u6587\u4EF6\u8DEF\u5F84\uFF0C\u8981\u4E48\u7ED9 BV \u53F7\u3002";
      const body = { bvid: local ? "" : bv, title: String(args.title ?? ""), autoplay: !args.relearn };
      if (local) body.file = local;
      if (args.artist) body.artist = String(args.artist);
      if (args.page !== void 0) body.page = args.page;
      if (args.relearn) body.relearn = true;
      if (exec?.agent?.id) body.session = exec.agent.id;
      let r;
      try {
        r = await svcJson(`${API}/learn`, { method: "POST", body });
      } catch (err) {
        return `${err.message}
\u53EF\u4EE5\u5148\u8C03 music_prepare\u3002`;
      }
      const job = r.job ?? {};
      const session = exec?.agent?.id;
      if (session && job.id) watchJob(String(job.id), ctx, session);
      let busy = false;
      try {
        const jr = await svcJson(`${API}/jobs`);
        busy = (jr.jobs ?? []).some((j) => j.state === "running" && j.id !== job.id);
      } catch {
      }
      return job.state === "queued" && busy ? `\u6392\u4E0A\u4E86\u300A${job.title}\u300B\uFF0C\u524D\u9762\u8FD8\u6709\u6B4C\u5728\u5B66\u3002\u5728\u540E\u53F0\u5B66\uFF0C\u5B66\u4F1A\u4E86\u4F1A\u81EA\u52A8\u653E\uFF0C\u5B66\u5B8C\u4F1A\u544A\u8BC9\u4F60\uFF0C\u4E0D\u7528\u7B49\u3002` : `\u5F00\u59CB\u5B66\u300A${job.title}\u300B\uFF0C\u5728\u540E\u53F0\u5B66\uFF0C\u5927\u7EA6 3 \u5206\u949F\uFF0C\u5B66\u4F1A\u4E86\u4F1A\u81EA\u52A8\u653E\uFF0C\u5B66\u5B8C\u4F1A\u544A\u8BC9\u4F60\uFF0C\u4E0D\u7528\u7B49\u3002`;
    }
  }), "music_learn");
  reg(defineTool({
    name: "music_play",
    description: "\u653E\u4E00\u9996\u5DF2\u7ECF\u5B66\u4F1A\u7684\u6B4C\uFF1A\u5728\u7528\u6237\u7684 DSH \u7F51\u9875\u91CC\u76F4\u63A5\u653E\u51FA\u6765\uFF08\u4E0D\u7528\u6253\u5F00\u5531\u6B4C\u9875\u9762\uFF09\u3002\u7528\u6237\u60F3\u770B\u6B4C\u8BCD\u548C\u753B\u9762\uFF0C\u5BF9\u8BDD\u91CC\u7684\u5361\u7247\u4E0A\u6709\u300C\u53BB\u5531\u6B4C\u300D\u6309\u94AE\u3002",
    parameters: { song: { type: "string", required: true, description: "\u6B4C\u5E93 id\uFF08music_search \u7ED9\u7684\uFF09\uFF0C\u6216\u8005\u6B4C\u540D" } },
    output: text,
    async execute(args) {
      const want = String(args.song ?? "").trim();
      if (!want) return "\u8981\u653E\u54EA\u9996\uFF1F\u544A\u8BC9\u6211\u6B4C\u540D\u6216\u6B4C\u5E93 id\u3002";
      const hit = await findSong(want);
      if (!hit) return `\u6B4C\u5E93\u91CC\u6CA1\u6709\u300C${want}\u300D\u3002\u53EF\u4EE5\u5148\u7528 music_search \u627E\u3001music_learn \u5B66\u3002`;
      await svcJson(`${API}/player`, { method: "POST", body: { action: "play", song: hit.id } });
      return `\u5728\u653E\u300A${hit.title}\u300B\u3002`;
    }
  }), "music_play");
  reg(defineTool({
    name: "music_control",
    description: "\u63A7\u5236\u64AD\u653E\u5668\uFF1A\u6682\u505C\u3001\u7EE7\u7EED\u3001\u505C\u3001\u4E0B\u4E00\u9996\u3001\u4E0A\u4E00\u9996\u3001\u8DF3\u5230\u7B2C\u51E0\u79D2\u3001\u8C03\u97F3\u91CF\u3002\u7528\u6237\u8BF4\u300C\u6682\u505C\u4E00\u4E0B\u300D\u300C\u6362\u4E0B\u4E00\u9996\u300D\u300C\u58F0\u97F3\u5C0F\u70B9\u300D\u300C\u5012\u56DE\u53BB\u300D\u65F6\u7528\u3002\u53EA\u63A7\u5236\u6B63\u5728\u653E\u7684\u90A3\u9996\uFF0C\u4E0D\u6362\u6B4C\uFF08\u6362\u6B4C\u7528 music_play\uFF09\u3002",
    parameters: {
      action: { type: "string", required: true, description: "pause \u6682\u505C / resume \u7EE7\u7EED / stop \u505C / next \u4E0B\u4E00\u9996 / prev \u4E0A\u4E00\u9996 / seek \u8DF3\u5230\u7B2C\u51E0\u79D2 / volume \u97F3\u91CF" },
      value: { type: "number", description: "seek \u7ED9\u79D2\u6570\uFF1Bvolume \u7ED9 0\u20131\uFF080.6 \u5927\u7EA6\u662F\u5E73\u65F6\u97F3\u91CF\uFF09" }
    },
    output: text,
    async execute(args) {
      const action = String(args.action ?? "").trim();
      const allowed = ["pause", "resume", "stop", "next", "prev", "seek", "volume"];
      if (!allowed.includes(action)) return "\u4E0D\u652F\u6301\u8FD9\u4E2A\u52A8\u4F5C\uFF1A" + action;
      if (action === "seek" || action === "volume") {
        const v = Number(args.value);
        if (!Number.isFinite(v)) return action === "seek" ? "\u8DF3\u5230\u7B2C\u51E0\u79D2\uFF1F\u7ED9\u4E2A\u79D2\u6570\u3002" : "\u97F3\u91CF\u7ED9 0 \u5230 1 \u4E4B\u95F4\u3002";
        await svcJson(`${API}/player`, { method: "POST", body: { action, value: v } });
      } else {
        await svcJson(`${API}/player`, { method: "POST", body: { action } });
      }
      return "\u597D\u7684\u3002";
    }
  }), "music_control");
  const songParam = { type: "string", required: true, description: "\u6B4C\u5E93 id \u6216\u6B4C\u540D" };
  reg(defineTool({
    name: "music_pitch",
    description: "\u4FEE\u97F3\uFF1A\u770B\u4E00\u9996\u6B4C\u5979\u8981\u5531\u7684\u97F3\u9AD8\u3002\u4E0D\u5E26\u65F6\u95F4\uFF1A\u6574\u9996\u6BCF\u53E5\u6B4C\u8BCD\u4E00\u884C\u2014\u2014\u65F6\u95F4\u3001\u5531\u5230\u54EA\u4E9B\u97F3\uFF08\u5979\u5B9E\u9645\u5531\u7684\u97F3\uFF0C\u7B97\u4E0A\u4E86\u79FB\u8C03\uFF09\u3001\u6C99\u4E0D\u6C99\uFF08\u6309\u5979\u7684\u58F0\u97F3\u5B9E\u6D4B\uFF09\u3001\u51FA\u6CA1\u51FA\u97F3\u57DF\u3001\u81EA\u52A8\u4FEE\u6B63\u6539\u8FC7\u54EA\u91CC\u3001\u6539\u8FC7\u54EA\u91CC\u3001\u8FD9\u53E5\u662F\u7B2C\u51E0\u6B21\u51FA\u73B0\u3001\u5728\u54CD\u7684\u6BB5\uFF08\u591A\u534A\u662F\u526F\u6B4C\uFF09\u8FD8\u662F\u8F7B\u7684\u6BB5\u3002\u5E26 start/end\uFF08\u79D2\uFF09\uFF1A\u8FD9\u4E00\u6BB5\u6BCF\u4E2A\u97F3\u4E00\u884C\uFF0C\u548C\u539F\u6765\u6D4B\u5230\u7684\u5DEE\u591A\u5C11\u3001\u6BD4\u524D\u4E00\u4E2A\u97F3\u8DF3\u4E86\u591A\u5C11\u3002\u7528\u6237\u8BF4\u54EA\u91CC\u5531\u5F97\u54D1\u3001\u8DD1\u8C03\u3001\u9AD8\u97F3\u7834\u4E86\u3001\u67D0\u53E5\u4E0D\u5BF9\uFF0C\u5148\u7528\u8FD9\u4E2A\u627E\u5230\u662F\u54EA\u51E0\u4E2A\u97F3\u3002\u600E\u4E48\u5224\u65AD\u3001\u600E\u4E48\u6539\u89C1\u6280\u80FD xiaoman-pitch\u3002",
    parameters: {
      song: songParam,
      start: { type: "number", description: "\u4ECE\u7B2C\u51E0\u79D2\uFF08\u770B\u4E00\u6BB5\u65F6\u5E26\u4E0A\uFF09" },
      end: { type: "number", description: "\u5230\u7B2C\u51E0\u79D2" }
    },
    output: text,
    async execute(args) {
      try {
        const { doc } = await openPitch(String(args.song ?? ""));
        return typeof args.start === "number" && typeof args.end === "number" && args.end > args.start ? detail(doc, args.start, args.end) : overview(doc);
      } catch (err) {
        return err.message;
      }
    }
  }), "music_pitch");
  reg(defineTool({
    name: "music_pitch_edit",
    description: "\u4FEE\u97F3\uFF1A\u6539\u4E00\u9996\u6B4C\u5979\u8981\u5531\u7684\u97F3\u9AD8\uFF0C\u6539\u5B8C\u6574\u9996\u91CD\u65B0\u5531\u3001\u91CD\u65B0\u6DF7\u97F3\uFF08\u7EA6 20 \u79D2\uFF09\uFF0C\u64AD\u653E\u5668\u91CC\u6362\u6210\u65B0\u7684\uFF1B\u4FEE\u97F3\u9875\u5F00\u7740\u4E5F\u4F1A\u5237\u65B0\u3002\u4E00\u6B21\u53EF\u4EE5\u6539\u597D\u51E0\u5904\u3002\u6539\u6CD5\uFF08start/end \u662F\u79D2\uFF09\uFF1Ashift \u5347\u964D semitones \u4E2A\u534A\u97F3\uFF0812 = \u4E00\u4E2A\u516B\u5EA6\uFF0C\u53EF\u4EE5\u5E26\u5C0F\u6570\uFF09\uFF1Bsnap \u6BCF\u4E2A\u97F3\u5BF9\u51C6\u6700\u8FD1\u7684\u534A\u97F3\uFF08\u98A4\u97F3\u7559\u7740\uFF09\uFF1Btune \u5BF9\u51C6 center%\uFF080\u2013100\uFF09\u3001\u628A\u97F3\u91CC\u7684\u8D77\u4F0F\u62C9\u76F4 flatten%\uFF080\u2013100\uFF0C\u592A\u591A\u4F1A\u50CF\u673A\u5668\uFF09\uFF1Breset \u6062\u590D\u6210\u81EA\u52A8\u4FEE\u6B63\u7684\u7ED3\u679C\uFF1Buse_measured \u7528\u539F\u6765\u6D4B\u5230\u7684\u97F3\uFF08\u4E0D\u8981\u81EA\u52A8\u4FEE\u6B63\uFF09\u3002key \u662F\u6574\u9996\u5347\u964D\u51E0\u4E2A\u534A\u97F3\uFF08\u4F34\u594F\u8DDF\u7740\u79FB\uFF09\uFF0C\u4E0D\u6539\u5C31\u4E0D\u586B\u3002\u6539\u52A8\u548C\u4FEE\u97F3\u9875\u662F\u540C\u4E00\u4EFD\u8BB0\u5F55\uFF0C\u7528\u6237\u5728\u4FEE\u97F3\u9875\u91CC\u80FD\u770B\u5230\u3001\u80FD\u64A4\u9500\u3002",
    parameters: {
      song: songParam,
      changes: {
        type: "array",
        description: "\u8FD9\u4E00\u6B21\u7684\u6539\u52A8\uFF0C\u6309\u987A\u5E8F\u505A",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            start: { type: "number", required: true, description: "\u4ECE\u7B2C\u51E0\u79D2" },
            end: { type: "number", required: true, description: "\u5230\u7B2C\u51E0\u79D2" },
            action: { type: "string", required: true, enum: ["shift", "snap", "tune", "reset", "use_measured"], description: "\u600E\u4E48\u6539" },
            semitones: { type: "number", description: "shift \u7528\uFF1A\u5347\u51E0\u4E2A\u534A\u97F3\uFF08\u8D1F\u6570\u662F\u964D\uFF09" },
            center: { type: "number", description: "tune \u7528\uFF1A\u5F80\u534A\u97F3\u5BF9\u51C6\u591A\u5C11\uFF080\u2013100\uFF0C\u9ED8\u8BA4 100\uFF09" },
            flatten: { type: "number", description: "tune \u7528\uFF1A\u8D77\u4F0F\u62C9\u76F4\u591A\u5C11\uFF080\u2013100\uFF0C\u9ED8\u8BA4 0\uFF09" }
          }
        }
      },
      key: { type: "number", description: "\u6574\u9996\u5347\u964D\u51E0\u4E2A\u534A\u97F3\uFF08\u5979\u5531\u7684\u8C03\uFF09\uFF1B\u4E0D\u6539\u5C31\u4E0D\u586B" }
    },
    output: text,
    async execute(args) {
      try {
        const { id, doc } = await openPitch(String(args.song ?? ""));
        const changes = Array.isArray(args.changes) ? args.changes : [];
        if (!changes.length && typeof args.key !== "number") return "\u6CA1\u8BF4\u8981\u6539\u4EC0\u4E48\u3002";
        const added = changes.map((c) => toOp(c, doc.raw.length));
        const key = typeof args.key === "number" ? Math.round(args.key) : doc.state.key;
        if (key !== doc.state.key) added.push({ a: 0, b: 0, kind: "key", key: doc.state.key });
        const { sec } = await savePitch(id, doc, [...doc.state.ops, ...added], key);
        const { doc: after } = await openPitch(id);
        const parts = changes.map((c) => detail(after, Math.max(0, c.start - 0.3), c.end + 0.3).split("\n").slice(0, -1).join("\n"));
        return [
          `\u6539\u597D\u4E86\uFF0C\u6574\u9996\u91CD\u65B0\u5531\u5B8C\uFF08${sec} \u79D2\uFF09\uFF0C\u64AD\u653E\u5668\u91CC\u5DF2\u7ECF\u662F\u65B0\u7684\u3002${typeof args.key === "number" && key !== doc.state.key ? `\u8C03\u4ECE${doc.state.key >= 0 ? "\u5347" : "\u964D"} ${Math.abs(doc.state.key)} \u6362\u6210${key >= 0 ? "\u5347" : "\u964D"} ${Math.abs(key)}\u3002` : ""}`,
          ...parts,
          `\u8FD9\u9996\u73B0\u5728\u4E00\u5171 ${after.state.ops.length} \u6B65\u6539\u52A8\uFF1Bmusic_pitch_undo \u80FD\u64A4\u9500\uFF0C\u4FEE\u97F3\u9875\u91CC\u4E5F\u80FD\u770B\u3001\u80FD\u64A4\u9500\u3002`,
          `\u6B4C\u5E93 id\uFF1A${id}`
        ].join("\n");
      } catch (err) {
        return `\u6CA1\u6539\u6210\uFF1A${err.message}`;
      }
    }
  }), "music_pitch_edit");
  reg(defineTool({
    name: "music_pitch_undo",
    description: "\u4FEE\u97F3\uFF1A\u64A4\u9500\u4E00\u9996\u6B4C\u6700\u8FD1\u51E0\u6B65\u6539\u52A8\uFF08\u4E0D\u7BA1\u662F\u7528\u6237\u5728\u4FEE\u97F3\u9875\u6539\u7684\u8FD8\u662F\u4F60\u6539\u7684\uFF09\uFF0C\u64A4\u5B8C\u91CD\u65B0\u5531\u6574\u9996\uFF08\u7EA6 20 \u79D2\uFF09\u3002",
    parameters: { song: songParam, steps: { type: "number", description: "\u64A4\u51E0\u6B65\uFF08\u9ED8\u8BA4 1\uFF09" } },
    output: text,
    async execute(args) {
      try {
        const { id, doc } = await openPitch(String(args.song ?? ""));
        const want = Math.max(1, Math.min(doc.state.ops.length, Math.round(args.steps ?? 1)));
        if (!doc.state.ops.length) return "\u8FD9\u9996\u6CA1\u6709\u6539\u52A8\u53EF\u4EE5\u64A4\u9500\u3002";
        let ops = doc.state.ops.slice();
        let key = doc.state.key;
        let removed = 0;
        while (removed < want && ops.length) {
          const last = ops[ops.length - 1];
          ops = ops.slice(0, -1);
          if (last.kind === "key") {
            key = Number(last.key) || 0;
          }
          removed += 1;
        }
        const { sec } = await savePitch(id, doc, ops, key);
        return `\u64A4\u9500\u4E86 ${removed} \u6B65\uFF0C\u91CD\u65B0\u5531\u5B8C\uFF08${sec} \u79D2\uFF09\u3002\u8FD8\u5269 ${ops.length} \u6B65\u6539\u52A8\u3002
\u6B4C\u5E93 id\uFF1A${id}`;
      } catch (err) {
        return `\u6CA1\u64A4\u6210\uFF1A${err.message}`;
      }
    }
  }), "music_pitch_undo");
  ctx.effect(() => {
    const skills = ctx.get?.("skills");
    if (!skills?.register) return () => {
    };
    return skills.register(PITCH_SKILL);
  }, "dsh-xiaoman-cover: pitch skill");
}
export {
  apply,
  inject,
  name
};
//# sourceMappingURL=agent.js.map
