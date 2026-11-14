(() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __esm = (fn, res) => function __init() {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  };
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };

  // src/background/flowImageUpscaleUi.ts
  var flowImageUpscaleUi_exports = {};
  __export(flowImageUpscaleUi_exports, {
    confirmGeneratedImageRightsDialog: () => confirmGeneratedImageRightsDialog,
    decodeImageFile: () => decodeImageFile,
    imageMenuAction: () => imageMenuAction,
    imageResolutionState: () => imageResolutionState,
    sameEditorUrl: () => sameEditorUrl,
    selectImageUpscaleFromEditor: () => selectImageUpscaleFromEditor,
    selectNewFileInput: () => selectNewFileInput,
    selectUpscaleDownload: () => selectUpscaleDownload,
    uploadedImageIdentity: () => uploadedImageIdentity,
    verifyUpscaleRaster: () => verifyUpscaleRaster
  });
  function imageMenuAction(action) {
    const normalize = (text) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/\s+/g, " ").trim();
    const matches = [...document.querySelectorAll('button,[role="menuitem"]')].filter((el) => {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height || el.closest('[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"]') || el.matches(":disabled")) return false;
      for (let parent = el; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
      }
      const label = normalize(el.getAttribute("aria-label") || "");
      const text = normalize(el.innerText || el.textContent || "");
      const icons = [...el.querySelectorAll("i,mat-icon,.material-icons,.material-symbols-outlined")].map((icon) => icon.textContent?.trim());
      if (action === "more") return /^(tuy chon khac|more|more options)$/.test(label);
      if (action === "download") {
        const shortDownloadMenu = el.getAttribute("aria-haspopup") === "menu" && (label === "tai xuong" || icons.includes("download") && /^(download\s*)?tai xuong$/.test(text));
        const editorSubmenu = el.getAttribute("role") === "menuitem" && el.getAttribute("aria-haspopup") === "menu" && /^(download\s+)?download media$/.test(text);
        return shortDownloadMenu || editorSubmenu || label === "download media" && el.getAttribute("aria-haspopup") === "menu" && Boolean(el.closest("flow-editor-header")) || /^(download|tai noi dung nghe nhin xuong)$/.test(label) || icons.includes("download") && /^(download\s*)?(tai noi dung nghe nhin xuong|download media)$/.test(text);
      }
      return text === `${action.toLowerCase()} da tang do phan giai` || text === `${action.toLowerCase()} upscaled`;
    });
    const scoped = matches.filter((el) => el.closest("flow-editor-header,flow-more-options-menu"));
    const candidates = scoped.length ? scoped : matches;
    if (candidates.length !== 1) return false;
    if (action === "download" && candidates[0].getAttribute("aria-expanded") === "true") {
      return true;
    }
    candidates[0].click();
    return true;
  }
  function imageResolutionState(resolution) {
    const normalize = (text) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/\s+/g, " ").trim();
    const matches = [...document.querySelectorAll('button,[role="menuitem"]')].filter((element2) => {
      const box = element2.getBoundingClientRect();
      if (!box.width || !box.height) return false;
      if (element2.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
      const text = normalize(element2.innerText || element2.textContent || "");
      return text === resolution.toLowerCase() + " upscaled" || text === resolution.toLowerCase() + " da tang do phan giai";
    });
    if (!matches.length) return "missing";
    if (matches.length !== 1) return "ambiguous";
    const element = matches[0];
    if (element.matches(':disabled,[aria-disabled="true"]') || element.closest('[aria-disabled="true"]')) return "disabled";
    return "available";
  }
  async function selectImageUpscaleFromEditor(resolution, expectedEditorPath, waitMs = 8e3) {
    if (location.pathname.replace(/\/$/, "") !== expectedEditorPath.replace(/\/$/, "")) {
      return { status: "editor-changed" };
    }
    const header = document.querySelector(
      'flow-editor-header button[aria-label="Download media"][aria-haspopup="menu"]'
    );
    if (!header || !header.getBoundingClientRect().width) return { status: "header-missing" };
    if (header.getAttribute("aria-expanded") !== "true") header.click();
    const normalize = (value) => value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/\s+/g, " ").trim();
    const wanted = resolution.toLowerCase() + " upscaled";
    const localized = resolution.toLowerCase() + " da tang do phan giai";
    const expires = Date.now() + waitMs;
    while (Date.now() <= expires) {
      if (location.pathname.replace(/\/$/, "") !== expectedEditorPath.replace(/\/$/, "")) {
        return { status: "editor-changed" };
      }
      const found = [...document.querySelectorAll('button[role="menuitem"]')].filter((el) => {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height || el.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
        const text = normalize(el.innerText || el.textContent || "");
        return text === wanted || text === localized;
      });
      if (found.length > 1) return { status: "ambiguous" };
      if (found.length === 1) {
        const item = found[0];
        if (item.matches(':disabled,[aria-disabled="true"]') || item.closest('[aria-disabled="true"]')) {
          return { status: "disabled" };
        }
        item.click();
        return { status: "clicked" };
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return { status: "missing" };
  }
  function sameEditorUrl(actual, expected) {
    try {
      const current = new URL(actual);
      const target = new URL(expected);
      return current.origin === target.origin && current.pathname.replace(/\/$/, "") === target.pathname.replace(/\/$/, "");
    } catch {
      return false;
    }
  }
  function selectUpscaleDownload(_items, _before, _since, _editor, _resolution) {
    throw new Error("Image upscale is blocked: exact action/download correlation is unavailable.");
  }
  function verifyUpscaleRaster(source, result, resolution) {
    const scale = resolution === "2K" ? 2 : 4;
    if (!(source.width > 0 && source.height > 0 && result.width > source.width && result.height > source.height) || Math.abs(result.width / source.width - scale) > 0.02 || Math.abs(result.height / source.height - scale) > 0.02 || Math.abs(source.width / source.height - result.width / result.height) > 0.01 || source.pixels.length !== 768 || result.pixels.length !== 768) throw new Error("Upscale image dimensions were not verified.");
    let error = 0;
    for (let i = 0; i < 768; i += 1) {
      if (!Number.isFinite(source.pixels[i]) || !Number.isFinite(result.pixels[i])) throw new Error("Invalid decoded image pixels.");
      error += Math.abs(source.pixels[i] - result.pixels[i]);
    }
    if (error / 768 > 12) throw new Error("Downloaded image content did not match the source image.");
  }
  async function decodeImageFile(file) {
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = new OffscreenCanvas(16, 16);
      const context2 = canvas.getContext("2d");
      if (!context2) throw new Error("Image decoder unavailable.");
      context2.drawImage(bitmap, 0, 0, 16, 16);
      const rgba = context2.getImageData(0, 0, 16, 16).data;
      const pixels = Array.from(rgba).filter((_, index) => index % 4 !== 3);
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return { width: bitmap.width, height: bitmap.height, pixels, base64: btoa(binary), mimeType: file.type };
    } finally {
      bitmap.close();
    }
  }
  function uploadedImageIdentity(fileName, oldIds) {
    const old = new Set(oldIds);
    const images = [...document.querySelectorAll('img[src*="/image/"]')].filter((img) => {
      if (img.alt === fileName || img.closest("button")?.getAttribute("aria-label") === fileName) return true;
      const tile = img.closest("div");
      return Boolean(tile?.querySelector(`button[aria-label=${JSON.stringify(fileName)}]`));
    });
    const ids = new Set(images.map((img) => {
      try {
        const url = new URL(img.currentSrc || img.src);
        return url.protocol === "https:" && url.hostname === "flow-content.google" ? url.pathname.match(/^\/image\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i)?.[1] : void 0;
      } catch {
        return void 0;
      }
    }).filter((id2) => Boolean(id2)));
    if (ids.size !== 1) return "";
    const id = [...ids][0];
    return old.has(id) ? "" : id;
  }
  function selectNewFileInput(inputs, before) {
    const candidates = inputs.filter((input) => input.type === "file" && !before.includes(input) && !input.disabled);
    return candidates.length === 1 ? candidates[0] : void 0;
  }
  function confirmGeneratedImageRightsDialog() {
    const visible = [...document.querySelectorAll('[role="dialog"], mat-dialog-container')].filter((el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0);
    const rights = visible.filter(
      (el) => /rights to use this image|quyền sử dụng hình ảnh này/i.test(el.textContent || "")
    );
    if (!rights.length) return "absent";
    if (rights.length !== 1 || visible.length !== 1) return "ambiguous";
    const dialog = rights[0];
    const heading = (dialog.querySelector('[role="heading"],h1,h2,h3')?.textContent || "").trim();
    if (!/^rights to use this image$|^quyền sử dụng hình ảnh này$/i.test(heading)) {
      const text = (dialog.textContent || "").trim();
      if (!/^rights to use this image|^quyền sử dụng hình ảnh này/i.test(text)) return "ambiguous";
    }
    const buttons = [...dialog.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().width > 0 && !b.disabled && b.getAttribute("aria-disabled") !== "true");
    const accept = buttons.filter((b) => /^(i agree|tôi đồng ý)$/i.test((b.textContent || "").trim()));
    if (accept.length !== 1 || buttons.length !== 2 || !buttons.some((b) => /^(cancel|hủy|huỷ)$/i.test((b.textContent || "").trim()))) return "ambiguous";
    accept[0].click();
    return "confirmed";
  }
  var init_flowImageUpscaleUi = __esm({
    "src/background/flowImageUpscaleUi.ts"() {
    }
  });

  // src/shared/devDiagnostics.ts
  var DEVELOPER_MODE_KEY = "flowgraph.developerMode.v1";
  var ENDPOINT = "http://127.0.0.1:3081/dev-errors";
  var MESSAGES = {
    UNCAUGHT_ERROR: "Uncaught extension error",
    UNHANDLED_REJECTION: "Unhandled extension rejection",
    RPC_FAILED: "Extension RPC failed",
    WORKFLOW_FAILED: "Workflow execution failed",
    DEVLOG_SELF_TEST: "Developer logging integration self-test"
  };
  function createDiagnostics(source, version, send = (...args) => fetch(...args)) {
    let enabled = false;
    let running = false;
    let epoch = 0;
    let windowStart = 0;
    let count = 0;
    let active;
    const queue = [];
    const seen = /* @__PURE__ */ new Map();
    async function drain() {
      if (running) return;
      running = true;
      try {
        while (enabled && queue.length) {
          const body = queue.shift();
          const generation = epoch;
          for (let attempt = 0; attempt < 2 && enabled && generation === epoch; attempt++) {
            const controller = new AbortController();
            active = controller;
            let timer;
            try {
              const timeout = new Promise((_, reject) => {
                timer = setTimeout(() => {
                  controller.abort();
                  reject(new Error("timeout"));
                }, 1500);
              });
              const response = await Promise.race([send(ENDPOINT, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body,
                signal: controller.signal,
                credentials: "omit",
                redirect: "error",
                cache: "no-store"
              }), timeout]);
              if (response.ok || response.status < 500) break;
            } catch {
            } finally {
              clearTimeout(timer);
              active = void 0;
            }
          }
        }
      } finally {
        running = false;
      }
    }
    return {
      setEnabled(value) {
        enabled = value === true;
        if (!enabled) {
          epoch++;
          queue.length = 0;
          seen.clear();
          active?.abort();
        }
      },
      report(code, _discardedError) {
        if (!enabled || !Object.hasOwn(MESSAGES, code)) return;
        const now = Date.now();
        if (now - windowStart >= 6e4) {
          windowStart = now;
          count = 0;
        }
        for (const [key2, time] of seen) if (now - time >= 1e4) seen.delete(key2);
        const id = typeof chrome !== "undefined" ? chrome.runtime?.id : void 0;
        const stack = id ? (new Error().stack ?? "").split("\n").slice(1, 9).flatMap((line) => {
          if (!line.includes(`chrome-extension://${id}/`)) return [];
          const match = line.match(/:(\d{1,7}):(\d{1,7})\)?$/);
          return match ? [`extension:${match[1]}:${match[2]}`] : [];
        }).join("\n") : "";
        const key = `${code}:${stack}`;
        if (seen.has(key) || count >= 20 || queue.length >= 16) return;
        const body = JSON.stringify({
          time: new Date(now).toISOString(),
          source,
          version: /^\d{1,5}(?:\.\d{1,5}){1,3}$/.test(version) ? version : "0.0.0",
          code,
          message: MESSAGES[code],
          stack
        });
        if (new TextEncoder().encode(body).length > 4096) return;
        seen.set(key, now);
        count++;
        queue.push(body);
        void drain();
      }
    };
  }
  function diagnosticsTransportAllowed(nodeEnv = buildNodeEnv()) {
    return nodeEnv !== "production";
  }
  function buildNodeEnv() {
    try {
      return "production";
    } catch {
      return "production";
    }
  }
  var installed;
  function reportDiagnostic(code) {
    installed?.report(code);
  }
  function installDiagnostics(source) {
    if (!diagnosticsTransportAllowed()) return;
    if (installed || typeof chrome === "undefined" || !chrome.runtime?.id || globalThis.location?.protocol !== "chrome-extension:" || globalThis.location.hostname !== chrome.runtime.id || !chrome.storage?.local) return;
    const logger = createDiagnostics(source, chrome.runtime.getManifest().version);
    installed = logger;
    let changed = false;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && DEVELOPER_MODE_KEY in changes) {
        changed = true;
        logger.setEnabled(changes[DEVELOPER_MODE_KEY].newValue === true);
      }
    });
    void chrome.storage.local.get(DEVELOPER_MODE_KEY).then((data) => {
      if (!changed) logger.setEnabled(data[DEVELOPER_MODE_KEY] === true);
    }).catch(() => {
    });
    globalThis.addEventListener("error", () => logger.report("UNCAUGHT_ERROR"));
    globalThis.addEventListener("unhandledrejection", () => logger.report("UNHANDLED_REJECTION"));
  }

  // src/background/FlowUiLease.ts
  var FlowUiMutex = class {
    tail = Promise.resolve();
    async acquire(check = () => {
    }) {
      let release;
      const next = new Promise((resolve) => {
        release = resolve;
      });
      const previous = this.tail;
      this.tail = previous.then(() => next, () => next);
      try {
        check();
        while (true) {
          let done = false;
          await Promise.race([
            previous.then(() => {
              done = true;
            }),
            new Promise((resolve) => setTimeout(resolve, 150))
          ]);
          check();
          if (done) break;
        }
      } catch (error) {
        release();
        throw error;
      }
      let released = false;
      return () => {
        if (!released) {
          released = true;
          release();
        }
      };
    }
  };
  var FlowUiLease = class {
    constructor(mutex, check) {
      this.mutex = mutex;
      this.check = check;
    }
    release;
    async acquire() {
      if (!this.release) this.release = await this.mutex.acquire(this.check);
      this.check();
    }
    yield() {
      this.release?.();
      this.release = void 0;
    }
  };

  // src/shared/bridge.ts
  var ERROR_REASON_RE = /^[A-Z][A-Z0-9_]{0,62}$/;
  function sanitizeErrorReason(reason) {
    if (typeof reason !== "string") return void 0;
    const trimmed = reason.trim();
    return ERROR_REASON_RE.test(trimmed) ? trimmed : void 0;
  }
  function makeResponse(requestId, data) {
    return { requestId, ok: true, data };
  }
  function makeError(requestId, code, message, retryable = false, reason) {
    reportDiagnostic("RPC_FAILED");
    const safeReason = sanitizeErrorReason(reason);
    return { requestId, ok: false, error: { code, message, retryable, ...safeReason ? { reason: safeReason } : {} } };
  }
  function normalizeError(error) {
    if (typeof error === "object" && error !== null && "code" in error && "message" in error) {
      const candidate = error;
      const safeReason = sanitizeErrorReason(candidate.reason);
      return {
        code: String(candidate.code ?? "UNKNOWN"),
        message: String(candidate.message ?? "Unknown error"),
        retryable: Boolean(candidate.retryable),
        ...safeReason ? { reason: safeReason } : {}
      };
    }
    if (error instanceof Error) {
      const candidate = error;
      const safeReason = sanitizeErrorReason(candidate.reason);
      return {
        code: "UNKNOWN",
        message: error.message,
        retryable: false,
        ...safeReason ? { reason: safeReason } : {}
      };
    }
    return { code: "UNKNOWN", message: String(error), retryable: false };
  }
  function timeoutable(promise, ms) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new BridgeTimeoutError(ms)), ms);
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error) => {
          clearTimeout(timer);
          reject(error);
        }
      );
    });
  }
  var BridgeTimeoutError = class extends Error {
    constructor(ms) {
      super(`Bridge request timed out after ${ms}ms`);
      this.ms = ms;
      reportDiagnostic("RPC_FAILED");
      this.name = "BridgeTimeoutError";
    }
  };

  // src/runtime/RuntimeError.ts
  var RETRYABLE = /* @__PURE__ */ new Set([
    "AUTH_EXPIRED",
    "CAPTCHA_REQUIRED",
    "TIMEOUT",
    "NETWORK_ERROR",
    "PROVIDER_ERROR"
  ]);
  var RuntimeError = class extends Error {
    code;
    retryable;
    nodeId;
    reason;
    diagnosticId;
    constructor(code, message, options = {}) {
      super(message);
      this.name = "RuntimeError";
      this.code = code;
      this.retryable = options.retryable ?? RETRYABLE.has(code);
      this.nodeId = options.nodeId;
      this.reason = options.reason;
      this.diagnosticId = `fg-${code.toLowerCase().replaceAll("_", "-")}-${Math.random().toString(36).slice(2, 10)}`;
    }
    toBridgeError() {
      return { code: this.code, message: this.message, retryable: this.retryable, ...this.reason ? { reason: this.reason } : {} };
    }
  };

  // src/runtime/image/ImageArtifactStore.ts
  var DATABASE = "flowgraph-image-artifacts-v1";
  var STORE = "images";
  function database() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") return reject(new RuntimeError("MEDIA_FAILED", "IndexedDB required for local images."));
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onerror = () => reject(new RuntimeError("MEDIA_FAILED", "Cannot open image artifact store."));
      request.onsuccess = () => resolve(request.result);
      request.onblocked = () => reject(new RuntimeError("MEDIA_FAILED", "Local image database is blocked."));
    });
  }
  async function saveImageArtifact(projectId, blob, signal) {
    if (!projectId || !blob.size || !blob.type.startsWith("image/")) {
      throw new RuntimeError("INVALID_INPUT", "Invalid local IMAGE artifact.");
    }
    const db = await database();
    const id = "image-idb:" + crypto.randomUUID();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        const abort = () => tx.abort();
        signal?.addEventListener("abort", abort, { once: true });
        tx.oncomplete = () => {
          signal?.removeEventListener("abort", abort);
          resolve();
        };
        tx.onerror = tx.onabort = () => {
          signal?.removeEventListener("abort", abort);
          reject(new RuntimeError("MEDIA_FAILED", "Local image write was interrupted."));
        };
        tx.objectStore(STORE).add({ blob, projectId }, id);
      });
      return id;
    } finally {
      db.close();
    }
  }

  // src/shared/flowPayloads.ts
  function recaptchaContext(token) {
    return {
      token,
      applicationType: "RECAPTCHA_APPLICATION_TYPE_WEB"
    };
  }
  function clientContext(projectId, token, options = {}) {
    return {
      projectId,
      tool: options.tool ?? "PINHOLE",
      userPaygateTier: options.userPaygateTier ?? "PAYGATE_TIER_ONE",
      sessionId: options.sessionId ?? `;${Date.now()}`,
      recaptchaContext: recaptchaContext(token)
    };
  }
  function mediaGenerationContext(batchId) {
    return {
      batchId,
      audioFailurePreference: "AUDIO_FAILURE_PREFERENCE_UNSPECIFIED"
    };
  }
  var structuredPrompt = (prompt) => ({ parts: [{ text: prompt }] });
  function aspectCode(label) {
    if (!label) return void 0;
    const normalized = label.trim();
    const ratio = normalized.match(/\b\d{1,2}:\d{1,2}\b/)?.[0];
    if (ratio) {
      const byRatio = {
        "16:9": "LANDSCAPE",
        "9:16": "PORTRAIT",
        "1:1": "SQUARE",
        "3:4": "PORTRAIT_3_4",
        "4:3": "LANDSCAPE_4_3"
      };
      const code = byRatio[ratio];
      if (code) return code;
    }
    const map = {
      "16:9 (Landscape)": "LANDSCAPE",
      "9:16 (Portrait)": "PORTRAIT",
      "1:1 (Square)": "SQUARE",
      "3:4 (Portrait)": "PORTRAIT_3_4",
      "4:3 (Landscape)": "LANDSCAPE_4_3"
    };
    const passthrough = normalized.replace("VIDEO_ASPECT_RATIO_", "").replace("IMAGE_ASPECT_RATIO_", "");
    const known = /* @__PURE__ */ new Set(["LANDSCAPE", "PORTRAIT", "SQUARE", "PORTRAIT_3_4", "LANDSCAPE_4_3"]);
    return map[normalized] && known.has(map[normalized]) ? map[normalized] : known.has(passthrough) ? passthrough : void 0;
  }
  function aspectVideo(ratio) {
    const code = aspectCode(ratio) ?? "LANDSCAPE";
    return `VIDEO_ASPECT_RATIO_${code}`;
  }
  function aspectImage(ratio) {
    const code = aspectCode(ratio) ?? "LANDSCAPE";
    return `IMAGE_ASPECT_RATIO_${code}`;
  }
  function buildT2iRequest(payload, context2, batchId) {
    const ctx = context2;
    return {
      clientContext: ctx,
      mediaGenerationContext: { batchId },
      useNewMedia: true,
      requests: [{
        clientContext: ctx,
        imageModelName: payload.modelKey,
        imageAspectRatio: aspectImage(payload.aspectRatio),
        structuredPrompt: structuredPrompt(payload.prompt ?? ""),
        seed: payload.seed ?? Math.floor(Math.random() * 1e5),
        imageInputs: []
      }]
    };
  }
  function buildI2vRequest(payload, context2, batchId) {
    return {
      mediaGenerationContext: mediaGenerationContext(batchId),
      clientContext: context2,
      useV2ModelConfig: true,
      requests: [{
        aspectRatio: aspectVideo(payload.aspectRatio),
        textInput: { structuredPrompt: structuredPrompt(payload.prompt ?? "") },
        startImage: { mediaId: payload.startImage.mediaId },
        videoModelKey: payload.modelKey,
        seed: payload.seed ?? Math.floor(Math.random() * 1e5),
        metadata: {}
      }]
    };
  }
  function buildT2vRequest(payload, context2, batchId) {
    return {
      mediaGenerationContext: mediaGenerationContext(batchId),
      clientContext: context2,
      useV2ModelConfig: true,
      requests: [{
        aspectRatio: aspectVideo(payload.aspectRatio),
        textInput: { structuredPrompt: structuredPrompt(payload.prompt ?? "") },
        videoModelKey: payload.modelKey,
        seed: payload.seed ?? Math.floor(Math.random() * 1e5),
        metadata: {}
      }]
    };
  }
  function buildExtendRequest(payload, context2, batchId) {
    return {
      mediaGenerationContext: mediaGenerationContext(batchId),
      clientContext: context2,
      useV2ModelConfig: true,
      requests: [{
        aspectRatio: aspectVideo(payload.aspectRatio),
        textInput: { structuredPrompt: structuredPrompt(payload.prompt ?? "") },
        videoInput: { mediaId: payload.videoInput.mediaId },
        videoModelKey: payload.modelKey,
        seed: payload.seed ?? Math.floor(Math.random() * 1e5),
        metadata: {}
      }]
    };
  }
  function buildUpsampleRequest(payload, context2, batchId) {
    return {
      mediaGenerationContext: mediaGenerationContext(batchId),
      clientContext: context2,
      useV2ModelConfig: true,
      requests: [{
        aspectRatio: aspectVideo(payload.aspectRatio),
        videoInput: { mediaId: payload.videoInput.mediaId },
        videoModelKey: payload.modelKey,
        metadata: {}
      }]
    };
  }
  function buildInterpolationRequest(payload, context2, batchId) {
    return {
      mediaGenerationContext: mediaGenerationContext(batchId),
      clientContext: context2,
      useV2ModelConfig: true,
      requests: [{
        aspectRatio: aspectVideo(payload.aspectRatio),
        textInput: { structuredPrompt: structuredPrompt(payload.prompt ?? "") },
        startImage: { mediaId: payload.startImage.mediaId },
        endImage: { mediaId: payload.endImage.mediaId },
        videoModelKey: payload.modelKey,
        seed: payload.seed ?? Math.floor(Math.random() * 1e5),
        metadata: {}
      }]
    };
  }
  function buildReferenceRequest(payload, context2, batchId) {
    return {
      mediaGenerationContext: mediaGenerationContext(batchId),
      clientContext: context2,
      useV2ModelConfig: true,
      requests: [{
        aspectRatio: aspectVideo(payload.aspectRatio),
        textInput: { structuredPrompt: structuredPrompt(payload.prompt ?? "") },
        referenceImages: payload.imageRefs.map((ref) => ({ mediaId: ref.mediaId, imageUsageType: ref.imageUsageType ?? "IMAGE_USAGE_TYPE_ASSET" })),
        videoModelKey: payload.modelKey,
        seed: payload.seed ?? Math.floor(Math.random() * 1e5),
        metadata: {}
      }]
    };
  }
  function buildCancelRequest(mediaId) {
    return { mediaId };
  }
  function buildCreateProjectRequest(title) {
    return { json: { projectTitle: title, toolName: "PINHOLE" } };
  }

  // src/background/referenceMediaIdentity.ts
  function asbFingerprint(url) {
    const match = url.match(/\/asb\/([A-Za-z0-9_-]{20,})(?:[=?&#/]|$)/);
    return match?.[1];
  }
  function sameReferenceThumbnail(galleryUrl, pickerUrl) {
    const gallery = asbFingerprint(galleryUrl);
    return Boolean(gallery && gallery === asbFingerprint(pickerUrl));
  }
  var ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  var MEDIA_IMAGE = new RegExp("/image/(" + ID + ")(?:[/?#]|$)", "i");
  var EXACT = new RegExp("^" + ID + "$", "i");
  function chipReferenceIdentity(source, attrMediaId) {
    const attr = (attrMediaId ?? "").trim();
    if (EXACT.test(attr)) return attr.toLowerCase();
    return source.match(MEDIA_IMAGE)?.[1]?.toLowerCase();
  }

  // src/background/videoTileDetection.ts
  function decideVideoTileArrival(before, now, maxCandidates = 4) {
    const known = new Set(before.tokens.filter(Boolean));
    const unknownIndexes = [];
    const rotatedIndexes = [];
    now.tokens.forEach((token, index) => {
      if (!token) return;
      if (known.has(token)) return;
      unknownIndexes.push(index);
      if (index < before.tokens.length && before.tokens[index]) rotatedIndexes.push(index);
    });
    const grew = now.tokens.length > before.tokens.length;
    const appeared = grew || unknownIndexes.length > 0;
    const lazyIndexes = now.tokens.map((token, index) => token ? -1 : index).filter((index) => index >= 0);
    const candidates = grew ? Array.from(/* @__PURE__ */ new Set([...unknownIndexes, ...lazyIndexes])).sort((a, b) => a - b).slice(0, maxCandidates) : appeared ? unknownIndexes.slice(0, maxCandidates) : [];
    return {
      grew,
      appeared,
      unknownIndexes,
      candidates,
      rotated: !grew && rotatedIndexes.length > 0
    };
  }
  function editorPromptMatches(editorPrompt, expectedPrompt) {
    const expected = normalizePrompt(expectedPrompt);
    if (!expected) return false;
    const seen = normalizePrompt(editorPrompt);
    if (!seen) return false;
    return seen.includes(expected.slice(0, Math.min(40, expected.length)));
  }
  function exactEditorPromptMatches(editorPrompt, expectedPrompt) {
    const expected = normalizePrompt(expectedPrompt);
    const seen = normalizePrompt(editorPrompt);
    if (!expected || !seen) return false;
    if (seen === expected || seen.includes(expected)) return true;
    const overlap = Math.min(seen.length, expected.length);
    if (overlap < 300) return false;
    const head = expected.slice(0, Math.min(200, expected.length));
    const tail = expected.slice(Math.max(0, overlap - 120), overlap);
    if (seen.startsWith(head) && seen.startsWith(expected.slice(0, overlap))) {
      return overlap >= expected.length * 0.8;
    }
    return seen.includes(head) && seen.includes(tail) && overlap >= expected.length * 0.8;
  }
  function normalizePrompt(value) {
    return (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  }
  var EDITOR_PLACEHOLDER_PREFIXES = [
    "m\xF4 t\u1EA3 c\xE1ch ch\u1EC9nh s\u1EEDa",
    "describe how to edit",
    "describe your edit",
    "add a prompt",
    "enter a prompt",
    "nh\u1EADp prompt"
  ];
  function selectAttributedImageMediaId(args) {
    const expected = (args.expectedPrompt ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    if (!expected) return void 0;
    for (const candidate of args.candidates) {
      if (!candidate.mediaId) continue;
      if (candidate.matchedPrompt) return candidate.mediaId;
      if (candidate.editorPrompt && editorPromptMatches(candidate.editorPrompt, expected)) {
        return candidate.mediaId;
      }
    }
    return void 0;
  }
  function isPostSubmitClipId(mediaId, preSubmitIds) {
    if (!mediaId) return false;
    const id = mediaId.toLowerCase();
    return !preSubmitIds.some((before) => before.toLowerCase() === id);
  }

  // src/shared/timeouts.ts
  var SUBMIT_VERIFY_BUDGET_MS = 4 * 3e4;
  var MEDIA_WAIT_IMAGE_MS = 18e4;
  var MEDIA_WAIT_VIDEO_MS = 42e4;
  var VIDEO_TILE_RECOVERY_STEP_MS = 15e3;
  var VIDEO_TILE_MAX_CANDIDATES = 4;
  var PREFLIGHT_SYNC_BUDGET_MS = 12e4;
  var GENERATE_WORKER_BUDGET_MS = PREFLIGHT_SYNC_BUDGET_MS + SUBMIT_VERIFY_BUDGET_MS + MEDIA_WAIT_VIDEO_MS + VIDEO_TILE_RECOVERY_STEP_MS * VIDEO_TILE_MAX_CANDIDATES;
  var GENERATE_BRIDGE_CEILING_MS = GENERATE_WORKER_BUDGET_MS + 12e4;
  var DOWNLOAD_RESOLVE_BUDGET_MS = 9e4;
  var DOWNLOAD_TRANSFER_BUDGET_MS = 18e4;
  var DOWNLOAD_BRIDGE_CEILING_MS = DOWNLOAD_RESOLVE_BUDGET_MS + DOWNLOAD_TRANSFER_BUDGET_MS + 6e4;

  // src/shared/generationAbort.ts
  var GENERATE_PROGRESS_TYPE = "FLOWGRAPH_GENERATE_PROGRESS";
  var abortedIds = /* @__PURE__ */ new Set();
  var tabLostErrors = /* @__PURE__ */ new Map();
  function markGenerationTabLost(requestId, error) {
    if (requestId) tabLostErrors.set(requestId, error);
  }
  function clearGenerationTabLost(requestId) {
    if (requestId) tabLostErrors.delete(requestId);
  }
  var inFlight = /* @__PURE__ */ new Map();
  var cancelledMedia = /* @__PURE__ */ new Map();
  function generationAbortedError() {
    const error = new Error("Generation aborted");
    error.code = "CANCELLED";
    error.retryable = false;
    return error;
  }
  function markGenerationAborted(requestId) {
    if (requestId) {
      abortedIds.add(requestId);
      if (!cancelledMedia.has(requestId)) cancelledMedia.set(requestId, /* @__PURE__ */ new Set());
    }
  }
  function claimGenerationMediaCancellation(requestId, mediaId) {
    if (!requestId || !mediaId) return false;
    const claimed = cancelledMedia.get(requestId) ?? /* @__PURE__ */ new Set();
    if (claimed.has(mediaId)) return false;
    claimed.add(mediaId);
    cancelledMedia.set(requestId, claimed);
    return true;
  }
  function isGenerationAborted(requestId) {
    return Boolean(requestId && abortedIds.has(requestId));
  }
  function clearGenerationAbort(requestId) {
    if (requestId) abortedIds.delete(requestId);
  }
  function throwIfGenerationAborted(requestId) {
    const lost = requestId ? tabLostErrors.get(requestId) : void 0;
    if (lost) throw lost;
    if (isGenerationAborted(requestId)) throw generationAbortedError();
  }
  function trackGenerationStart(requestId, projectId) {
    if (requestId) inFlight.set(requestId, { projectId });
  }
  function trackGenerationMedia(requestId, mediaId) {
    if (!requestId || !mediaId) return;
    const row = inFlight.get(requestId);
    if (row) {
      row.mediaId = mediaId;
      row.mediaIds ??= [];
      if (!row.mediaIds.includes(mediaId)) row.mediaIds.push(mediaId);
    } else inFlight.set(requestId, { projectId: "", mediaId, mediaIds: [mediaId] });
  }
  function getGenerationMediaIds(requestId) {
    const row = getGenerationFlight(requestId);
    return row?.mediaIds ? [...row.mediaIds] : row?.mediaId ? [row.mediaId] : [];
  }
  function getGenerationFlight(requestId) {
    return requestId ? inFlight.get(requestId) : void 0;
  }
  function endGeneration(requestId) {
    if (requestId) {
      inFlight.delete(requestId);
      cancelledMedia.delete(requestId);
    }
    clearGenerationAbort(requestId);
  }
  async function waitWhileNotAborted(ms, requestId, stepMs = 200) {
    const deadline = Date.now() + Math.max(0, ms);
    const step = Math.max(20, stepMs);
    while (Date.now() < deadline) {
      throwIfGenerationAborted(requestId);
      const slice = Math.min(step, deadline - Date.now());
      if (slice <= 0) break;
      await new Promise((resolve) => setTimeout(resolve, slice));
    }
    throwIfGenerationAborted(requestId);
  }
  async function finalizeGenerateAgainstAbort(requestId, result, cancelByMediaId) {
    if (result.mediaId) trackGenerationMedia(requestId, result.mediaId);
    if (!isGenerationAborted(requestId)) return result;
    if (result.mediaId && cancelByMediaId) {
      await cancelByMediaId(result.mediaId).catch(() => void 0);
    }
    throw generationAbortedError();
  }
  async function finalizeBatchGenerateAgainstAbort(requestId, results, cancelByMediaId) {
    for (const result of results) trackGenerationMedia(requestId, result.mediaId);
    if (!isGenerationAborted(requestId)) return results;
    if (cancelByMediaId) {
      for (const mediaId of getGenerationMediaIds(requestId)) {
        if (claimGenerationMediaCancellation(requestId, mediaId)) await cancelByMediaId(mediaId).catch(() => void 0);
      }
    }
    throw generationAbortedError();
  }

  // src/shared/generationPreflight.ts
  var COST_SCALAR_FIELDS = [
    "aspectRatio",
    "durationSeconds",
    "batchCount",
    "targetResolution",
    "seed"
  ];
  function isCostScalarField(field) {
    return COST_SCALAR_FIELDS.includes(field);
  }
  function shouldToleratePreflightFailure(write, reply) {
    if (write.field === "model" || write.field === "seed" || write.field === "prompt") return false;
    if (isCostScalarField(write.field)) return reply?.code === "NO_UI_COUNTERPART";
    if (write.optional) return true;
    if (reply?.code === "NO_UI_COUNTERPART") return true;
    return write.field === "mode";
  }
  function preflightFailureCode(write, reply) {
    if (write.field === "model") return "INVALID_MODEL";
    if (isCostScalarField(write.field)) {
      return reply?.code === "UI_NOT_READY" ? "UI_NOT_READY" : "INVALID_INPUT";
    }
    return reply?.code ?? "PREFLIGHT_FAILED";
  }
  var FLOW_PROMPT_SAFE_LIMIT = 1150;
  function normalizeComposerPrompt(text) {
    return String(text ?? "").normalize("NFC").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  }
  function truncateFlowPrompt(prompt) {
    const text = normalizeComposerPrompt(prompt);
    if (text.length <= FLOW_PROMPT_SAFE_LIMIT) return text;
    const part = text.slice(0, FLOW_PROMPT_SAFE_LIMIT);
    const boundary = part.lastIndexOf(" ");
    return (boundary > FLOW_PROMPT_SAFE_LIMIT / 2 ? part.slice(0, boundary) : part).trimEnd();
  }
  function expectedSubmittedPrompt(prompt) {
    return truncateFlowPrompt(prompt);
  }
  function composerPromptMatchesExpected(liveText, expected) {
    return normalizeComposerPrompt(liveText ?? "") === normalizeComposerPrompt(expected);
  }
  function shouldFailClosedOnMediaBindFailure(kind, slot) {
    if (kind === "i2v" && slot === "startImage") return false;
    return slot === "startImage" || slot === "endImage" || slot === "referenceMedia";
  }
  function referenceMediaExactlyBound(requested, applied) {
    return requested.length > 0 && requested.length === applied.length && requested.every((id, index) => id === applied[index]);
  }
  function canSubmitGenerateWithMediaBindings(args) {
    if (args.kind === "interpolation") {
      if (args.hasStart && !args.startBound) return false;
      if (args.hasEnd && !args.endBound) return false;
    }
    if (args.kind === "reference" && args.hasRefs && !args.referenceBound) return false;
    return true;
  }
  var VIDEO_COMPOSER_KINDS = /* @__PURE__ */ new Set([
    "i2v",
    "t2v",
    "extend",
    "interpolation",
    "reference",
    "upscale"
  ]);
  function requiredComposerModality(kind) {
    return kind && VIDEO_COMPOSER_KINDS.has(kind) ? "video" : "image";
  }
  function composerModalityFromChipText(text) {
    const chip = (text ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    if (!chip) return "unknown";
    if (chip.includes("video") || chip.includes("veo") || chip.includes("omni")) return "video";
    if (chip.includes("banana") || chip.includes("imagen")) return "image";
    if (/\d+\s*(giây|s\b|secs?|seconds?)\b/.test(chip)) return "video";
    if (/\b(720p|1080p|4k)\b/.test(chip)) return "video";
    return "image";
  }
  function canSubmitGenerateWithComposerMode(args) {
    return composerModalityFromChipText(args.liveChipText) === requiredComposerModality(args.kind);
  }
  function normalizeFlowModelLabel(value) {
    return value.replace(/🍌/g, " ").replace(/arrow_drop_down/gi, " ").replace(/volume_up/gi, " ").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim().toLowerCase();
  }
  function canonicalizeFlowModelLabel(value) {
    return normalizeFlowModelLabel(value).replace(/\bomni 1\.1 flash\b/g, "omni flash");
  }
  function flowModelOptionMatchesRequested(optionText, requested) {
    const text = canonicalizeFlowModelLabel(optionText);
    const req = canonicalizeFlowModelLabel(requested);
    if (!text || !req) return false;
    if (text === req) return true;
    const reqPro = /\bpro\b/.test(req);
    const reqLite = /\blite\b/.test(req);
    const reqFast = /\bfast\b/.test(req);
    const reqQuality = /\bquality\b/.test(req);
    const reqLowerPriority = /\blower priority\b/.test(req);
    const textPro = /\bpro\b/.test(text);
    const textLite = /\blite\b/.test(text);
    const textFast = /\bfast\b/.test(text);
    const textQuality = /\bquality\b/.test(text);
    const textLowerPriority = /\blower priority\b/.test(text);
    if (req.includes("banana") || text.includes("banana")) {
      if (!req.includes("banana") || !text.includes("banana")) return false;
      if (reqPro) return textPro && !textLite;
      if (reqLite) return textLite;
      if (req.includes("2")) return /\b2\b/.test(text) && !textLite && !textPro;
      return false;
    }
    if (req.includes("veo") || text.includes("veo")) {
      if (!req.includes("veo") || !text.includes("veo")) return false;
      if (reqLowerPriority !== textLowerPriority) return false;
      if (reqQuality) return textQuality;
      if (reqFast) return textFast && !textQuality;
      if (reqLite) return textLite && !textQuality;
      return false;
    }
    if (req.includes("omni") || text.includes("omni")) {
      if (text.includes("veo") || text.includes("banana")) return false;
      return text.includes("omni") && req.includes("omni");
    }
    return text.endsWith(` ${req}`) || req.endsWith(` ${text}`);
  }
  function composerChipMatchesRequestedModel(chipText, requested) {
    return flowModelOptionMatchesRequested(chipText ?? "", requested);
  }
  function shouldFailClosedWhenDebuggerUnavailable(attached) {
    return !attached;
  }
  function canSubmitGenerateWithScalarSettings(args) {
    for (const field of COST_SCALAR_FIELDS) {
      const value = args.requested[field];
      if (value === void 0 || value === null || value === "") continue;
      if (field === "seed") {
        if (!args.verified.seed) return false;
        continue;
      }
      if (args.verified[field] || args.fixedByModel?.[field]) continue;
      return false;
    }
    return true;
  }

  // src/runtime/executors/modelKeyPolicy.ts
  function modelFamilyOfKey(key) {
    const k = String(key ?? "").trim().toLowerCase();
    if (!k) return "unknown";
    if (k.startsWith("abra_") || k.startsWith("omni_") || k.startsWith("veo_omni_flash_")) return "omni";
    if (k.startsWith("veo_")) return "veo";
    if (k.includes("banana") || k === "narwhal") return "banana";
    return "unknown";
  }
  function modelFamilyOfLabel(label) {
    const l = String(label ?? "").toLowerCase();
    if (!l.trim()) return "unknown";
    if (/\bomni\b|\babra\b/.test(l)) return "omni";
    if (/\bveo\b/.test(l)) return "veo";
    if (/banana/.test(l)) return "banana";
    return "unknown";
  }
  function modelKeyContradictsLabel(key, label) {
    const kf = modelFamilyOfKey(key);
    const lf = modelFamilyOfLabel(label);
    return kf !== "unknown" && lf !== "unknown" && kf !== lf;
  }

  // src/adapters/google-flow/FlowCapabilityRouter.ts
  function model(payload) {
    return String(payload.modelKey || "").trim().toLowerCase();
  }
  function resolveFlowCapabilityRoute(payload) {
    if (payload.transportPreference === "FLOW_UI") {
      return {
        primary: "FLOW_UI",
        reason: "User explicitly forced Flow UI transport."
      };
    }
    const key = model(payload);
    if (/^Omni\s*1\.2(?:\s+Flash)?$/i.test(String(payload.modelLabel || "").trim()) && ["t2v", "i2v", "interpolation", "reference"].includes(payload.kind)) {
      return { primary: "FLOW_UI", reason: "Omni 1.2 requires verified live Length control." };
    }
    if (modelKeyContradictsLabel(key, payload.modelLabel)) {
      return {
        primary: "FLOW_UI",
        reason: `Model key ${key} contradicts node model "${payload.modelLabel}"; batch route refused.`
      };
    }
    switch (payload.kind) {
      case "t2i":
        return {
          primary: "FLOW_UI",
          reason: "T2I uses the signed-in Flow composer; ogiZ0b x1 returned HTTP 400 and its current batch contract is unverified."
        };
      case "t2v":
        if (key.startsWith("abra_t2v_")) {
          return {
            primary: "BATCH_RPC",
            fallback: "FLOW_UI",
            reason: "Omni text-to-video YhhmEf is captured; UI remains a compatibility fallback."
          };
        }
        return {
          primary: "FLOW_UI",
          reason: "Non-Omni T2V batch payload is not assumed from Omni captures."
        };
      case "i2v":
        if (key.startsWith("abra_i2v_")) {
          return {
            primary: "BATCH_RPC",
            fallback: "FLOW_UI",
            reason: "Omni first-frame I2V uses captured eb1hJf positional payload."
          };
        }
        return {
          primary: "FLOW_UI",
          reason: "Veo I2V remains on FlowGraph's verified UI path until its current batch shape is live-verified locally."
        };
      case "interpolation":
        if (key.startsWith("abra_i2v_") || key.startsWith("omni_flash_i2v_")) {
          return {
            primary: "BATCH_RPC",
            fallback: "FLOW_UI",
            reason: "Omni First+Last uses captured nprQif."
          };
        }
        return {
          primary: "FLOW_UI",
          reason: "Veo start/end is not inferred from the Omni nprQif capture."
        };
      case "reference":
        if (key.startsWith("abra_r2v_")) {
          return {
            primary: "BATCH_RPC",
            fallback: "FLOW_UI",
            reason: "Omni Ingredients/reference video uses captured MZZa6b."
          };
        }
        return {
          primary: "FLOW_UI",
          reason: "Veo reference-video is not inferred from the Omni MZZa6b capture."
        };
      case "imageUpscale":
        return {
          primary: "FLOW_UI",
          reason: "Live 2026-11-13: Flow editor image Download 2K Upscaled -> exact Blob -> project-local image-idb artifact. 4K requires account entitlement."
        };
      case "videoUpscale":
      case "upscale":
        return {
          primary: "FLOW_UI",
          reason: "Live 2026-11-13: Flow editor video Download 1080p Upscaled -> exact MP4 Blob -> project-local stitch-idb artifact. 4K requires account entitlement."
        };
      case "extend":
        return {
          primary: "FLOW_UI",
          reason: "Video extend/edit has no current FlowKit batch capture; keep FlowGraph verified UI path."
        };
      default:
        return {
          primary: "UNSUPPORTED",
          reason: `No Google Flow transport route for ${String(payload.kind)}.`
        };
    }
  }
  function mayFallbackFromBatch(errorCode, reason) {
    if (reason !== void 0 && reason !== errorCode) {
      return false;
    }
    return (/* @__PURE__ */ new Set([
      "NO_AT_TOKEN",
      // Only a proven pre-POST unavailability may submit via another transport.
      // Missing injection results and HTTP errors can follow an accepted POST.
      "BATCH_RPC_UNAVAILABLE"
    ])).has(errorCode);
  }

  // src/background/swConstants.ts
  var AISANDBOX_BASE = "https://aisandbox-pa.googleapis.com/v1";
  var FX_API_BASE = "https://labs.google/fx/api";
  var TOKEN_TTL_MS = 50 * 60 * 1e3;
  var REQUEST_TIMEOUT_MS = 6e4;
  var SYNC_WRITE_TIMEOUT_MS = 1e4;
  var DOWNLOAD_TIMEOUT_MS = DOWNLOAD_TRANSFER_BUDGET_MS;
  var FLOW_SITEKEY = "6LdsFiUsAAAAAIjVDZcuLhaHiDn5nnHVXVRQGeMV";
  var PROXY_FETCH_ALLOWED_HOSTS = /* @__PURE__ */ new Set([
    "gateway.thangterter.online",
    "api.openai.com",
    "generativelanguage.googleapis.com"
  ]);
  var VIDEO_KINDS = /* @__PURE__ */ new Set([
    "i2v",
    "t2v",
    "extend",
    "interpolation",
    "reference",
    "upscale"
  ]);
  function isVideoKind(kind) {
    return VIDEO_KINDS.has(kind);
  }

  // src/background/swHelpers.ts
  function bridgeError(code, message, retryable) {
    const error = new Error(message);
    error.code = code;
    error.retryable = retryable;
    return error;
  }
  function projectIdFromUrl(url) {
    const match = url.match(/\/project\/([0-9a-f-]{36})/i);
    return match?.[1] ?? void 0;
  }
  function flowProjectUrlForTab(tabUrl, projectId) {
    const page = new URL(tabUrl);
    if (page.protocol !== "https:" || page.hostname !== "flow.google.com" || page.port || page.username || page.password) {
      throw bridgeError("FLOW_ACCOUNT_UNVERIFIED", "An active Google Flow account tab is required.", false);
    }
    const validId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(projectId);
    if (!validId) throw bridgeError("INVALID_PROJECT", "A valid project ID is required.", false);
    if (/^\/404(?:\/|$)/.test(page.pathname)) {
      throw bridgeError("FLOW_ACCOUNT_UNVERIFIED", "Flow is on a 404 page; account identity cannot be trusted.", false);
    }
    const slot = page.pathname.match(/^\/u\/(\d+)(?:\/|$)/)?.[1];
    return `https://flow.google.com/${slot === void 0 ? "" : `u/${slot}/`}project/${projectId}`;
  }
  function isFlowUrl(url) {
    return url.includes("labs.google/fx") || /^https:\/\/(www\.)?flow\.google\.com\//.test(url);
  }
  function focusTelemetryAction(type) {
    if (type.startsWith("FLOWGRAPH_SYNC_")) {
      return `sync:${type.replace(/^FLOWGRAPH_SYNC_/, "").toLowerCase()}`;
    }
    return type.replace(/^FLOWGRAPH_/, "").toLowerCase().replaceAll("_", ":");
  }

  // src/background/swPayloadRouter.ts
  var ENDPOINT_BY_KIND = {
    t2i: "projects/{projectId}/flowMedia:batchGenerateImages",
    i2v: "video:batchAsyncGenerateVideoStartImage",
    t2v: "video:batchAsyncGenerateVideoText",
    extend: "video:batchAsyncGenerateVideoEditVideo",
    interpolation: "video:batchAsyncGenerateVideoStartAndEndImage",
    reference: "video:batchAsyncGenerateVideoReferenceImages",
    upscale: "video:batchAsyncGenerateVideoUpsampleVideo",
    videoUpscale: "video:batchAsyncGenerateVideoUpsampleVideo",
    imageUpscale: "flow/upsampleImage"
  };
  function endpointFor(payload) {
    const template = ENDPOINT_BY_KIND[payload.kind];
    return template.replace("{projectId}", payload.projectId);
  }
  function buildRequestPayload(payload) {
    const ctx = clientContext(payload.projectId, payload.recaptchaToken ?? "");
    const batchId = crypto.randomUUID();
    switch (payload.kind) {
      case "t2i":
        return buildT2iRequest(payload, ctx, batchId);
      case "i2v": {
        if (!payload.startImage)
          throw bridgeError("INVALID_INPUT", "i2v requires a start image mediaId", false);
        return buildI2vRequest(
          payload,
          ctx,
          batchId
        );
      }
      case "t2v":
        return buildT2vRequest(payload, ctx, batchId);
      case "extend": {
        if (!payload.videoInput)
          throw bridgeError("INVALID_INPUT", "extend requires a video input mediaId", false);
        return buildExtendRequest(
          payload,
          ctx,
          batchId
        );
      }
      case "interpolation": {
        if (!payload.startImage || !payload.endImage)
          throw bridgeError("INVALID_INPUT", "interpolation requires start and end images", false);
        return buildInterpolationRequest(
          payload,
          ctx,
          batchId
        );
      }
      case "reference": {
        const refs = payload.imageRefs ?? [];
        if (!refs.length)
          throw bridgeError("INVALID_INPUT", "reference requires at least one image", false);
        return buildReferenceRequest(
          payload,
          ctx,
          batchId
        );
      }
      case "upscale":
      case "videoUpscale": {
        if (!payload.videoInput)
          throw bridgeError("INVALID_INPUT", "upscale requires a video input mediaId", false);
        return buildUpsampleRequest(
          payload,
          ctx,
          batchId
        );
      }
      case "imageUpscale": {
        const mediaId = payload.imageRefs?.[0]?.mediaId || payload.mediaId;
        if (!mediaId)
          throw bridgeError("INVALID_INPUT", "imageUpscale requires an image mediaId", false);
        let targetResolution = payload.targetResolution || "UPSAMPLE_IMAGE_RESOLUTION_2K";
        if (targetResolution === "2K") targetResolution = "UPSAMPLE_IMAGE_RESOLUTION_2K";
        if (targetResolution === "4K") targetResolution = "UPSAMPLE_IMAGE_RESOLUTION_4K";
        return {
          mediaId,
          targetResolution,
          clientContext: ctx
        };
      }
      default:
        throw bridgeError("UNSUPPORTED_KIND", `Unsupported generation kind: ${payload.kind}`, false);
    }
  }

  // src/background/swClaimedMedia.ts
  var claimedVideoIds = /* @__PURE__ */ new Set();
  var claimedImageIds = /* @__PURE__ */ new Set();
  function claimSet(type) {
    return type === "IMAGE" ? claimedImageIds : claimedVideoIds;
  }
  function storageKeyFor(type) {
    return type === "IMAGE" ? "flowgraph_claimed_image_ids" : "flowgraph_claimed_video_ids";
  }
  var MAX_CLAIMED_MEDIA_IDS = 500;
  var loadedTypes = /* @__PURE__ */ new Set();
  async function ensureLoaded(type) {
    const set = claimSet(type);
    if (loadedTypes.has(type)) return set;
    try {
      const storageKey = storageKeyFor(type);
      const data = await chrome.storage.local.get(storageKey);
      if (Array.isArray(data?.[storageKey])) {
        const current = Array.from(set);
        set.clear();
        for (const id of data[storageKey]) if (typeof id === "string") set.add(id);
        for (const id of current) {
          set.delete(id);
          set.add(id);
        }
      }
      loadedTypes.add(type);
    } catch {
    }
    return set;
  }
  async function isMediaIdClaimed(projectId, mediaId, type) {
    const key = `${projectId}:${mediaId}`;
    if (claimSet(type).has(key)) return true;
    return (await ensureLoaded(type)).has(key);
  }
  async function markMediaIdClaimed(projectId, mediaId, type) {
    const set = await ensureLoaded(type);
    const key = `${projectId}:${mediaId}`;
    set.delete(key);
    set.add(key);
    while (set.size > MAX_CLAIMED_MEDIA_IDS) set.delete(set.values().next().value);
    try {
      await chrome.storage.local.set({ [storageKeyFor(type)]: Array.from(set) });
    } catch {
    }
  }
  async function isVideoIdClaimed(projectId, mediaId) {
    return isMediaIdClaimed(projectId, mediaId, "VIDEO");
  }
  async function markVideoIdClaimed(projectId, mediaId) {
    return markMediaIdClaimed(projectId, mediaId, "VIDEO");
  }

  // src/adapters/google-flow/batch/FlowBatchProtocol.ts
  var FLOW_BATCH_PATH = "/_/AiSandboxAngularFrontend/data/batchexecute";
  var FLOW_BATCH_MEDIA_HOST = "flow-content.google";
  var FLOW_BATCH_CAPTCHA_SLOT = "__CAPTCHA__";
  var FLOW_BATCH_RPC = {
    GENERATE_IMAGE: "ogiZ0b",
    GENERATE_VIDEO: "eb1hJf",
    GENERATE_VIDEO_TEXT: "YhhmEf",
    GENERATE_VIDEO_FIRST_LAST: "nprQif",
    GENERATE_VIDEO_REFERENCES: "MZZa6b",
    OPERATION: "jwpduf",
    PROJECT_MEDIA: "Zzl0ze",
    MEDIA: "as29s",
    UPLOAD_IMAGE: "maseQ",
    UPSCALE_IMAGE: "SPrCad"
  };
  var FLOW_BATCH_CAPTCHA_ACTION = {
    IMAGE: "IMAGE_GENERATION",
    VIDEO: "VIDEO_GENERATION"
  };
  var defaultIdFactory = () => crypto.randomUUID().toUpperCase();
  var SURFACE_ID = 22;
  var FULL_FRAME_CROP = [null, 0.0038759689922481244, 1, 0.9961240310077519];
  var REF_TYPE_IMAGE = 1;
  var BASE_TYPE_IMAGE = 2;
  var IMAGE_MODEL_ALIASES = {
    NANO_BANANA_PRO: "GEM_PIX_2",
    NANO_BANANA_2: "NARWHAL",
    NANO_BANANA_2_LITE: "HARBOR_SEAL",
    NANO_BANANA_LITE: "HARBOR_SEAL"
  };
  var IMAGE_MODEL_ID_RE = /^[A-Z][A-Z0-9_]{1,95}$/;
  var IMAGE_ASPECT_BY_NAME = {
    IMAGE_ASPECT_RATIO_SQUARE: 1,
    IMAGE_ASPECT_RATIO_PORTRAIT: 2,
    IMAGE_ASPECT_RATIO_LANDSCAPE: 3,
    IMAGE_ASPECT_RATIO_PORTRAIT_THREE_FOUR: 4,
    IMAGE_ASPECT_RATIO_PORTRAIT_FOUR_THREE: 4,
    IMAGE_ASPECT_RATIO_LANDSCAPE_FOUR_THREE: 5,
    "1:1": 1,
    "9:16": 2,
    "16:9": 3,
    "3:4": 4,
    "4:3": 5
  };
  var VIDEO_ASPECT_BY_NAME = {
    VIDEO_ASPECT_RATIO_PORTRAIT: 1,
    VIDEO_ASPECT_RATIO_LANDSCAPE: 2,
    "9:16": 1,
    "16:9": 2
  };
  var FlowBatchProtocolError = class extends Error {
    constructor(message) {
      super(message);
      this.name = "FlowBatchProtocolError";
    }
  };
  var FlowBatchRpcError = class extends Error {
    constructor(rpcId, detail) {
      super(`${rpcId} failed: ${JSON.stringify(detail)}`);
      this.rpcId = rpcId;
      this.detail = detail;
      this.name = "FlowBatchRpcError";
    }
  };
  function resolveFlowImageModel(model2) {
    if (typeof model2 !== "string") return "GEM_PIX_2";
    const normalized = model2.trim().toUpperCase().replace(/-/g, "_");
    if (IMAGE_MODEL_ALIASES[normalized]) return IMAGE_MODEL_ALIASES[normalized];
    if (IMAGE_MODEL_ID_RE.test(normalized)) return normalized;
    return "GEM_PIX_2";
  }
  function resolveFlowImageAspect(aspect) {
    if (typeof aspect === "number" && Number.isInteger(aspect) && aspect >= 1 && aspect <= 5) {
      return aspect;
    }
    const key = typeof aspect === "string" ? aspect.match(/\b(?:1:1|9:16|16:9|3:4|4:3)\b/)?.[0] ?? aspect.trim() : "";
    const value = IMAGE_ASPECT_BY_NAME[key];
    if (value) return value;
    throw new FlowBatchProtocolError(`Unknown image aspect: ${String(aspect)}`);
  }
  function resolveFlowFirstLastModelKey(model2) {
    const key = String(model2 || "").trim();
    const match = key.match(/^abra_i2v_(4|6|8|10)s(_360p)?$/i);
    if (match) {
      return `omni_flash_i2v_${match[1]}s_first_last${match[2] ?? ""}`;
    }
    return key;
  }
  function resolveFlowVideoAspect(aspect) {
    if (aspect === 1 || aspect === 2) return aspect;
    const key = typeof aspect === "string" ? aspect.match(/\b(?:9:16|16:9)\b/)?.[0] ?? aspect.trim() : "";
    const value = VIDEO_ASPECT_BY_NAME[key];
    if (value) return value;
    throw new FlowBatchProtocolError(`Unknown video aspect: ${String(aspect)}`);
  }
  function buildFlowBatchEnvelope(rpcId, inner) {
    return JSON.stringify([[[rpcId, JSON.stringify(inner), null, "generic"]]]);
  }
  function context(projectId) {
    return [null, SURFACE_ID, null, null, null, projectId, null, null, null, null, [FLOW_BATCH_CAPTCHA_SLOT, 1]];
  }
  function imageInput(mediaId, inputType) {
    return [mediaId, null, null, null, inputType];
  }
  function buildFlowImageRequest(options) {
    const idFactory = options.idFactory ?? defaultIdFactory;
    const inputs = [];
    if (options.baseMediaId) inputs.push(imageInput(options.baseMediaId, BASE_TYPE_IMAGE));
    for (const mediaId of options.referenceMediaIds ?? []) {
      if (mediaId && mediaId !== options.baseMediaId) inputs.push(imageInput(mediaId, REF_TYPE_IMAGE));
    }
    const item = [
      null,
      null,
      inputs.length ? inputs : null,
      options.seed ?? Math.floor(Math.random() * 1e9) + 1,
      resolveFlowImageAspect(options.aspect ?? "1:1"),
      resolveFlowImageModel(options.model),
      null,
      context(options.projectId),
      [[[options.prompt]]],
      null,
      null,
      null,
      idFactory(),
      idFactory()
    ];
    return buildFlowBatchEnvelope(FLOW_BATCH_RPC.GENERATE_IMAGE, [
      null,
      [item],
      1,
      context(options.projectId),
      [idFactory()]
    ]);
  }
  function buildFlowFirstFrameVideoRequest(options) {
    const idFactory = options.idFactory ?? defaultIdFactory;
    const request = [
      [null, null, [[[options.prompt]]]],
      options.model,
      resolveFlowVideoAspect(options.aspect ?? "16:9"),
      null,
      [null, options.sourceMediaId, null, null, null, options.crop ?? FULL_FRAME_CROP],
      [null, null, null, null, idFactory(), idFactory()]
    ];
    return buildFlowBatchEnvelope(FLOW_BATCH_RPC.GENERATE_VIDEO, [
      [request],
      context(options.projectId),
      [idFactory(), 2]
    ]);
  }
  function buildFlowTextVideoRequest(options) {
    const idFactory = options.idFactory ?? defaultIdFactory;
    const request = [
      [null, null, [[[options.prompt]]]],
      options.model,
      resolveFlowVideoAspect(options.aspect ?? "16:9"),
      null,
      [null, null, null, null, idFactory(), idFactory()]
    ];
    return buildFlowBatchEnvelope(FLOW_BATCH_RPC.GENERATE_VIDEO_TEXT, [
      [request],
      context(options.projectId),
      [idFactory(), 1]
    ]);
  }
  function buildFlowFirstLastVideoRequest(options) {
    const idFactory = options.idFactory ?? defaultIdFactory;
    const request = [
      [null, null, [[[options.prompt]]]],
      options.model,
      resolveFlowVideoAspect(options.aspect ?? "16:9"),
      null,
      [null, options.startMediaId, null, null, null, options.startCrop ?? FULL_FRAME_CROP],
      [null, options.endMediaId, null, null, null, options.endCrop ?? FULL_FRAME_CROP],
      [null, null, null, null, idFactory(), idFactory()]
    ];
    return buildFlowBatchEnvelope(FLOW_BATCH_RPC.GENERATE_VIDEO_FIRST_LAST, [
      [request],
      context(options.projectId),
      [idFactory(), 2]
    ]);
  }
  function buildFlowReferenceVideoRequest(options) {
    const refs = options.referenceMediaIds.filter(Boolean);
    if (!refs.length) throw new FlowBatchProtocolError("Reference video requires at least one image.");
    const idFactory = options.idFactory ?? defaultIdFactory;
    const request = [
      [null, null, [[[options.prompt]]]],
      refs.map((mediaId) => [null, mediaId]),
      options.model,
      resolveFlowVideoAspect(options.aspect ?? "16:9"),
      null,
      [null, null, null, null, idFactory(), idFactory()]
    ];
    return buildFlowBatchEnvelope(FLOW_BATCH_RPC.GENERATE_VIDEO_REFERENCES, [
      [request],
      context(options.projectId),
      [idFactory(), 2]
    ]);
  }
  function buildFlowOperationRequest(operationId) {
    return buildFlowBatchEnvelope(FLOW_BATCH_RPC.OPERATION, [null, null, [[operationId]]]);
  }
  function buildFlowProjectMediaRequest(projectId) {
    return buildFlowBatchEnvelope(FLOW_BATCH_RPC.PROJECT_MEDIA, [`projects/${projectId}`, null, null, null, [1]]);
  }
  function buildFlowMediaRequest(mediaId) {
    return buildFlowBatchEnvelope(FLOW_BATCH_RPC.MEDIA, [mediaId]);
  }
  function walkStrings(node) {
    if (typeof node === "string") return [node];
    if (!Array.isArray(node)) return [];
    return node.flatMap((item) => walkStrings(item));
  }
  function walkLists(node) {
    if (!Array.isArray(node)) return [];
    return [node, ...node.flatMap((item) => walkLists(item))];
  }
  function parseFlowBatchEnvelope(text) {
    if (!text) return [];
    const body = text.startsWith(")]}'") ? text.slice(text.indexOf("\n") + 1) : text;
    const results = [];
    let index = 0;
    while (index < body.length) {
      const start = body.indexOf("[", index);
      if (start < 0) break;
      let parsed = null;
      let consumedEnd = -1;
      let probe = body.indexOf("\n", start);
      while (probe >= 0) {
        const candidate = body.slice(start, probe).trim();
        try {
          parsed = JSON.parse(candidate);
          consumedEnd = probe + 1;
          break;
        } catch {
          probe = body.indexOf("\n", probe + 1);
        }
      }
      if (consumedEnd < 0) {
        const candidate = body.slice(start).trim();
        try {
          parsed = JSON.parse(candidate);
          consumedEnd = body.length;
        } catch {
          index = start + 1;
          continue;
        }
      }
      index = consumedEnd;
      if (!Array.isArray(parsed)) continue;
      for (const entry of parsed) {
        if (!Array.isArray(entry) || entry[0] !== "wrb.fr") continue;
        const rpcId = typeof entry[1] === "string" ? entry[1] : "?";
        const payload = entry[2];
        if (payload == null) {
          results.push({ rpcId, data: null, error: entry[5] ?? true });
          continue;
        }
        if (typeof payload === "string") {
          try {
            results.push({ rpcId, data: JSON.parse(payload) });
          } catch {
            results.push({ rpcId, data: payload });
          }
        } else {
          results.push({ rpcId, data: payload });
        }
      }
    }
    return results;
  }
  function firstFlowBatchPayload(text, rpcId) {
    const result = parseFlowBatchEnvelope(text).find((candidate) => candidate.rpcId === rpcId);
    if (!result) throw new FlowBatchProtocolError(`No ${rpcId} envelope in response`);
    if (result.error !== void 0) throw new FlowBatchRpcError(rpcId, result.error);
    return result.data;
  }
  function readFlowGeneratedImages(payload) {
    const seen = /* @__PURE__ */ new Set();
    const result = [];
    for (const value of walkStrings(payload)) {
      const marker = `${FLOW_BATCH_MEDIA_HOST}/image/`;
      if (!value.includes(marker)) continue;
      const mediaId = value.split(marker, 2)[1]?.split("?", 1)[0];
      if (!mediaId || seen.has(mediaId)) continue;
      seen.add(mediaId);
      result.push({ mediaId, url: value });
    }
    return result;
  }
  function readFlowTextVideoSubmit(payload) {
    const root = Array.isArray(payload) ? payload : [];
    const records = Array.isArray(root[3]) ? root[3] : [];
    const record = Array.isArray(records[0]) ? records[0] : null;
    if (!record || typeof record[0] !== "string" || !record[0]) {
      throw new FlowBatchProtocolError("Text-video submit carried no media id.");
    }
    return {
      mediaId: record[0],
      projectId: typeof record[1] === "string" ? record[1] : void 0,
      workflowId: typeof record[2] === "string" ? record[2] : record[0],
      status: typeof record[3] === "string" ? record[3] : void 0
    };
  }
  function readFlowOperation(payload) {
    const root = Array.isArray(payload) ? payload : [];
    const records = Array.isArray(root[2]) ? root[2] : [];
    const record = Array.isArray(records[0]) ? records[0] : null;
    if (!record || typeof record[0] !== "string") {
      throw new FlowBatchProtocolError("Operation payload carried no operation id");
    }
    let error;
    const detail = record[5];
    if (Array.isArray(detail) && Array.isArray(detail[8]) && detail[8][0] === 4) {
      error = walkStrings(detail[8])[0] ?? "operation complaint";
    }
    return {
      operationId: record[0],
      projectId: typeof record[1] === "string" ? record[1] : void 0,
      status: typeof record[3] === "string" ? record[3] : void 0,
      error
    };
  }
  function findFlowMediaId(payload, operationId) {
    for (const node of walkLists(payload)) {
      if (node.length < 4 || node[0] !== operationId || !Array.isArray(node[3])) continue;
      const detail = node[3];
      if (typeof detail[4] === "string") return detail[4];
    }
    return void 0;
  }
  function findFlowVideoAssetId(payload, workflowMediaId) {
    for (const node of walkLists(payload)) {
      if (node.length < 4 || node[0] !== workflowMediaId || !Array.isArray(node[3])) continue;
      const detail = node[3];
      if (typeof detail[4] === "string") return detail[4];
    }
    return void 0;
  }
  var MEDIA_SLOT_RE = /null,null,\\?"([0-9a-fA-F-]{36})\\?"/;
  function findFlowMediaIdInText(text, operationId) {
    const start = text.indexOf(operationId);
    if (start < 0) return void 0;
    return MEDIA_SLOT_RE.exec(text.slice(start, start + 800))?.[1];
  }
  function readFlowMediaUrls(payload, mediaId) {
    const result = { mediaId };
    for (const value of walkStrings(payload)) {
      if (!value.startsWith("https://")) continue;
      if (!result.video && value.includes(`${FLOW_BATCH_MEDIA_HOST}/video/`)) result.video = value;
      else if (!result.image && value.includes(`${FLOW_BATCH_MEDIA_HOST}/image/`)) result.image = value;
    }
    return result;
  }

  // src/adapters/google-flow/batch/FlowBatchPolling.ts
  var FlowBatchVideoPoller = class {
    constructor(executor) {
      this.executor = executor;
    }
    operationProjects = /* @__PURE__ */ new Map();
    operationMedia = /* @__PURE__ */ new Map();
    operationPolls = /* @__PURE__ */ new Map();
    rememberOperation(operationId, projectId) {
      if (!operationId) return;
      if (this.operationProjects.size > 512) {
        this.operationProjects.clear();
        this.operationMedia.clear();
        this.operationPolls.clear();
      }
      this.operationProjects.set(operationId, projectId);
    }
    async pollMedia(mediaId, projectId, expectedType) {
      let direct;
      try {
        direct = await this.readMedia(mediaId);
      } catch (error) {
        const fallback = await this.resolveVideoViaListing(mediaId, projectId);
        if (fallback) {
          return {
            status: "SUCCESSFUL",
            projectId,
            mediaId,
            mediaType: "VIDEO",
            url: fallback.video,
            posterUrl: fallback.image
          };
        }
        throw error;
      }
      if (direct.video) {
        return {
          status: "SUCCESSFUL",
          projectId,
          mediaId,
          mediaType: "VIDEO",
          url: direct.video,
          posterUrl: direct.image
        };
      }
      if (direct.image && expectedType === "IMAGE") {
        return {
          status: "SUCCESSFUL",
          projectId,
          mediaId,
          mediaType: "IMAGE",
          url: direct.image,
          posterUrl: direct.image
        };
      }
      return {
        status: "PENDING",
        projectId,
        mediaId,
        posterUrl: direct.image
      };
    }
    async readMedia(id) {
      const raw = await this.executor.run(
        FLOW_BATCH_RPC.MEDIA,
        buildFlowMediaRequest(id)
      );
      const payload = firstFlowBatchPayload(raw, FLOW_BATCH_RPC.MEDIA);
      return readFlowMediaUrls(payload, id);
    }
    /**
     * Single-shot video fallback: resolve the asset id for a workflow media id via
     * the Zzl0ze listing, then read the asset. Returns the urls only when a real
     * video URL is present; otherwise undefined (fail-closed, never fabricated).
     */
    async resolveVideoViaListing(mediaId, projectId) {
      if (!projectId) return void 0;
      let assetId;
      try {
        const raw = await this.executor.run(
          FLOW_BATCH_RPC.PROJECT_MEDIA,
          buildFlowProjectMediaRequest(projectId)
        );
        assetId = findFlowVideoAssetId(
          firstFlowBatchPayload(raw, FLOW_BATCH_RPC.PROJECT_MEDIA),
          mediaId
        );
      } catch {
        return void 0;
      }
      if (!assetId) return void 0;
      const urls = await this.readMedia(assetId);
      return urls.video ? urls : void 0;
    }
    async pollOperation(operationId, fallbackProjectId) {
      const cachedMediaId = this.operationMedia.get(operationId);
      if (cachedMediaId) {
        const result2 = await this.pollMedia(
          cachedMediaId,
          this.operationProjects.get(operationId) ?? fallbackProjectId
        );
        return { ...result2, operationId };
      }
      const round = (this.operationPolls.get(operationId) ?? 0) + 1;
      this.operationPolls.set(operationId, round);
      let projectId = this.operationProjects.get(operationId) ?? fallbackProjectId;
      let complaint;
      let shouldConsultListing = round % 3 === 0;
      try {
        const raw = await this.executor.run(
          FLOW_BATCH_RPC.OPERATION,
          buildFlowOperationRequest(operationId)
        );
        const operation = readFlowOperation(
          firstFlowBatchPayload(raw, FLOW_BATCH_RPC.OPERATION)
        );
        complaint = operation.error;
        projectId = operation.projectId ?? projectId;
        if (projectId) this.rememberOperation(operationId, projectId);
        shouldConsultListing = shouldConsultListing || operation.status === "CAE" || Boolean(operation.error);
      } catch {
        shouldConsultListing = true;
      }
      if (!shouldConsultListing || !projectId) {
        return {
          status: "PENDING",
          operationId,
          projectId,
          complaint
        };
      }
      const mediaId = await this.findMediaId(operationId, projectId);
      if (!mediaId) {
        return {
          status: "PENDING",
          operationId,
          projectId,
          complaint
        };
      }
      this.operationMedia.set(operationId, mediaId);
      const result = await this.pollMedia(mediaId, projectId);
      return {
        ...result,
        operationId,
        complaint
      };
    }
    async findMediaId(operationId, projectId) {
      const raw = await this.executor.run(
        FLOW_BATCH_RPC.PROJECT_MEDIA,
        buildFlowProjectMediaRequest(projectId),
        { match: operationId }
      );
      const fromWindow = findFlowMediaIdInText(raw, operationId);
      if (fromWindow) return fromWindow;
      try {
        return findFlowMediaId(
          firstFlowBatchPayload(raw, FLOW_BATCH_RPC.PROJECT_MEDIA),
          operationId
        );
      } catch {
        return void 0;
      }
    }
  };

  // src/background/FlowBatchPageTransport.ts
  var FlowBatchPageTransportError = class extends Error {
    constructor(code, message, status) {
      super(message);
      this.code = code;
      this.status = status;
      this.name = "FlowBatchPageTransportError";
    }
  };
  async function runFlowBatchPageRpc(options) {
    const maxText = options.maxText ?? 32e6;
    const results = await chrome.scripting.executeScript({
      target: { tabId: options.tabId },
      world: "MAIN",
      args: [options.rpcId, options.fReq, options.match ?? null, maxText, FLOW_BATCH_PATH],
      func: async (rpcId, fReq, match, textLimit, batchPath) => {
        const page = globalThis;
        const wiz = page.WIZ_global_data ?? {};
        const at = wiz.SNlM0e;
        if (!at) return { error: "NO_AT_TOKEN" };
        const sid = wiz.FdrFJe ?? "";
        const bl = wiz.cfb2h ?? "";
        const reqId = Math.floor(Math.random() * 9e5) + 1e5;
        const sourcePath = location.pathname || "/";
        const language = (document.documentElement.lang || navigator.language || "en").split("-")[0];
        const accountPrefix = /^\/u\/\d+(?=\/|$)/.exec(sourcePath)?.[0] ?? "";
        const url = `${accountPrefix}${batchPath}?rpcids=${encodeURIComponent(rpcId)}&source-path=${encodeURIComponent(sourcePath)}&bl=${encodeURIComponent(bl)}&f.sid=${encodeURIComponent(sid)}&hl=${encodeURIComponent(language)}&_reqid=${reqId}&rt=c`;
        const response = await fetch(url, {
          method: "POST",
          credentials: "include",
          headers: {
            "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
            "x-same-domain": "1"
          },
          body: new URLSearchParams({ "f.req": fReq, at })
        });
        const text2 = await response.text();
        if (match) {
          const index = text2.indexOf(match);
          return {
            status: response.status,
            matched: index >= 0,
            text: index >= 0 ? text2.slice(index, index + 800) : ""
          };
        }
        return {
          status: response.status,
          text: text2.slice(0, textLimit)
        };
      }
    });
    const result = results?.[0]?.result;
    if (!result) {
      throw new FlowBatchPageTransportError(
        "NO_INJECTION_RESULT",
        "Flow batch RPC returned no MAIN-world injection result."
      );
    }
    if (result.error === "NO_AT_TOKEN") {
      throw new FlowBatchPageTransportError(
        "NO_AT_TOKEN",
        "The current Flow page has no WIZ at token. Reload the signed-in Flow project and retry."
      );
    }
    const status = result.status ?? 0;
    const text = result.text ?? "";
    if (status < 200 || status >= 300) {
      throw new FlowBatchPageTransportError(
        "BATCH_HTTP_ERROR",
        `Flow batch RPC ${options.rpcId} returned HTTP ${status}.`,
        status
      );
    }
    return {
      status,
      text,
      matched: result.matched
    };
  }

  // src/background/swBatchGenerate.ts
  var FLOW_BATCH_IMAGE_SUBMIT_OFFSETS_MS = [0, 500, 1500, 2500];
  var T2I_DIAGNOSTIC_CODES = /* @__PURE__ */ new Set([
    "PROVIDER_ERROR",
    "BATCH_PROTOCOL_ERROR",
    "BATCH_RPC_UNAVAILABLE",
    "BATCH_HTTP_ERROR",
    "NO_AT_TOKEN",
    "NO_INJECTION_RESULT",
    "BATCH_OUTCOME_UNKNOWN",
    "CAPTCHA_REQUIRED",
    "CANCELLED",
    "AUTH_EXPIRED",
    "NO_FLOW_TAB",
    "INVALID_INPUT",
    // Flow UI collection outcomes.
    "BATCH_PARTIAL_RESULT",
    "MEDIA_FAILED",
    "TIMEOUT",
    "UI_NOT_READY",
    "PROJECT_MISMATCH",
    "FLOW_TAB_LOST"
  ]);
  var T2I_UI_STAGES = /* @__PURE__ */ new Set(["preflight", "submit", "attribution", "returned"]);
  var SLOT_TYPES = /* @__PURE__ */ new Set(["null", "array", "object", "string", "number", "boolean", "undefined"]);
  var IMAGE_MODEL_WIRE_RE = /^[A-Z][A-Z0-9_]{1,95}$/;
  var safeInt = (value) => Number.isInteger(value) ? value : null;
  var safeSlotTypes = (value, max) => (Array.isArray(value) ? value.slice(0, max) : []).map((slot) => SLOT_TYPES.has(String(slot)) ? String(slot) : "unknown");
  function sanitizeRequestShapes(value) {
    return (Array.isArray(value) ? value.slice(0, 4) : []).map((raw) => {
      const shape = raw && typeof raw === "object" ? raw : {};
      return {
        itemCount: safeInt(shape.itemCount) ?? 0,
        innerSlotTypes: safeSlotTypes(shape.innerSlotTypes, 12),
        items: (Array.isArray(shape.items) ? shape.items.slice(0, 8) : []).map((item) => ({
          slotTypes: safeSlotTypes(item?.slotTypes, 20),
          aspect: safeInt(item?.aspect),
          model: typeof item?.model === "string" && IMAGE_MODEL_WIRE_RE.test(item.model) && item.model.length <= 32 ? item.model : null,
          surface: safeInt(item?.surface),
          hasReferences: item?.hasReferences === true,
          captchaSlotTypes: safeSlotTypes(item?.captchaSlotTypes, 4)
        }))
      };
    });
  }
  var T2I_DIAGNOSTIC_REASONS = /* @__PURE__ */ new Set([
    "BATCH_RPC_ERROR",
    "BATCH_PROTOCOL_ERROR",
    "BATCH_RPC_UNAVAILABLE",
    "BATCH_HTTP_ERROR",
    "NO_AT_TOKEN",
    "NO_INJECTION_RESULT",
    "PUBLIC_ERROR_UNUSUAL_ACTIVITY"
  ]);
  var T2I_DIAGNOSTIC_STAGES = /* @__PURE__ */ new Set(["offset", "captcha", "request", "response", "returned"]);
  var MEDIA_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var safeMediaId = (value) => typeof value === "string" && MEDIA_UUID_RE.test(value) ? value : null;
  function sanitizeT2iBatchDiagnostic(record) {
    const base = {
      capability: "t2i",
      batchCount: Number.isInteger(record.batchCount) ? record.batchCount : 0,
      outcome: record.outcome === "SUCCEEDED" ? "SUCCEEDED" : "FAILED",
      returnedMediaIds: (record.returnedMediaIds ?? []).map(safeMediaId).filter((id) => id !== null),
      variants: (record.variants ?? []).map((variant, position) => ({
        index: Number.isInteger(variant.index) ? variant.index : position,
        stage: T2I_DIAGNOSTIC_STAGES.has(variant.stage) ? variant.stage : "offset",
        ok: variant.ok === true,
        mediaId: safeMediaId(variant.mediaId),
        code: variant.code === null ? null : T2I_DIAGNOSTIC_CODES.has(String(variant.code)) ? String(variant.code) : "UNKNOWN",
        reason: typeof variant.reason === "string" && T2I_DIAGNOSTIC_REASONS.has(variant.reason) ? variant.reason : null,
        rpcPrimaryCode: Number.isInteger(variant.rpcPrimaryCode) ? variant.rpcPrimaryCode : null
      })),
      at: typeof record.at === "string" ? record.at : (/* @__PURE__ */ new Date()).toISOString()
    };
    if (record.transport !== "FLOW_UI") return { ...base, transport: "BATCH_RPC" };
    return {
      ...base,
      transport: "FLOW_UI",
      uiStage: record.uiStage && T2I_UI_STAGES.has(record.uiStage) ? record.uiStage : "preflight",
      rpcCount: safeInt(record.rpcCount) ?? 0,
      matchedCount: safeInt(record.matchedCount) ?? 0,
      code: record.code === null || record.code === void 0 ? null : T2I_DIAGNOSTIC_CODES.has(String(record.code)) ? String(record.code) : "UNKNOWN",
      reason: typeof record.reason === "string" && (T2I_DIAGNOSTIC_REASONS.has(record.reason) || COLLECTION_REASONS.has(record.reason)) ? record.reason : null,
      rpcErrorCodes: (Array.isArray(record.rpcErrorCodes) ? record.rpcErrorCodes.slice(0, 8) : []).filter((code) => Number.isInteger(code)),
      requestShapes: sanitizeRequestShapes(record.requestShapes)
    };
  }
  var COLLECTION_REASONS = /* @__PURE__ */ new Set([
    "TOO_MANY_REQUESTS",
    "TOO_MANY_MATCHES",
    "ID_IN_MULTIPLE_RESPONSES",
    "UNVERIFIED_REQUEST",
    "MATCH_WITHOUT_RESPONSE"
  ]);
  function recordT2iBatchDiagnostic(record) {
    try {
      void chrome.storage.local.set({ "flowgraph.debug.lastT2iBatch": sanitizeT2iBatchDiagnostic(record) });
    } catch {
    }
  }
  function rpcPrimaryCodeOf(error) {
    if (!(error instanceof FlowBatchRpcError)) return null;
    const detail = error.detail;
    if (Number.isInteger(detail)) return detail;
    return Array.isArray(detail) && Number.isInteger(detail[0]) ? detail[0] : null;
  }
  function recordBatchDiagnostic(capability, error) {
    try {
      const allowedCapabilities = /* @__PURE__ */ new Set(["t2v", "i2v", "interpolation", "reference"]);
      const allowedCodes = /* @__PURE__ */ new Set([
        "PROVIDER_ERROR",
        "BATCH_PROTOCOL_ERROR",
        "BATCH_RPC_UNAVAILABLE",
        "BATCH_HTTP_ERROR",
        "NO_AT_TOKEN",
        "NO_INJECTION_RESULT",
        "BATCH_OUTCOME_UNKNOWN"
      ]);
      const safeCapability = allowedCapabilities.has(capability) ? capability : "UNKNOWN";
      const candidateCode = String(error.code ?? "UNKNOWN");
      const safeCode = allowedCodes.has(candidateCode) ? candidateCode : "UNKNOWN";
      const reason = "reason" in error && typeof error.reason === "string" && [
        "BATCH_RPC_ERROR",
        "BATCH_PROTOCOL_ERROR",
        "BATCH_RPC_UNAVAILABLE",
        "BATCH_HTTP_ERROR",
        "NO_AT_TOKEN",
        "NO_INJECTION_RESULT"
      ].includes(error.reason) ? error.reason : void 0;
      void chrome.storage.local.set({
        "flowgraph.debug.lastBatchError": {
          capability: safeCapability,
          code: safeCode,
          ...reason ? { reason } : {},
          at: (/* @__PURE__ */ new Date()).toISOString()
        }
      });
    } catch {
    }
  }
  function toFlowBatchBridgeError(error) {
    if (error instanceof FlowBatchPageTransportError) {
      return bridgeError(error.code, error.message, error.code === "NO_AT_TOKEN");
    }
    if (error instanceof FlowBatchProtocolError) {
      return bridgeError("BATCH_PROTOCOL_ERROR", error.message, false);
    }
    if (error instanceof FlowBatchRpcError) {
      const err = bridgeError("PROVIDER_ERROR", "BATCH_RPC_ERROR: Google Flow returned an RPC error; inspect Flow before retrying.", false);
      err.reason = "BATCH_RPC_ERROR";
      return err;
    }
    if (typeof error === "object" && error !== null && "code" in error) {
      return error;
    }
    return bridgeError("BATCH_OUTCOME_UNKNOWN", error instanceof Error ? error.message : String(error), false);
  }
  function toCaptchaStageError(error) {
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : void 0;
    const preSubmit = error instanceof BridgeTimeoutError || code === "CAPTCHA_REQUIRED" || code === void 0;
    if (!preSubmit) return error;
    const detail = error instanceof BridgeTimeoutError ? "timed out" : code === "CAPTCHA_REQUIRED" ? "not available" : "failed";
    return bridgeError("BATCH_RPC_UNAVAILABLE", `BATCH_RPC_UNAVAILABLE: reCAPTCHA token ${detail} before submit; nothing was sent.`, true);
  }
  async function waitForBatchOffset(ms, requestId) {
    if (ms <= 0) return;
    if (requestId) {
      await waitWhileNotAborted(ms, requestId);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, ms));
  }
  function assertSingleBatchVideoSettingsSupported(payload, label) {
    const count = Math.max(1, Math.floor(payload.batchCount ?? 1));
    if (count > 1) {
      throw bridgeError(
        "BATCH_RPC_UNAVAILABLE",
        `${label} batch transport currently preserves x1 only; requested x${count} must use the verified Flow UI path.`,
        true
      );
    }
    if (payload.seed !== void 0) {
      throw bridgeError(
        "BATCH_RPC_UNAVAILABLE",
        `${label} batch capture does not prove a seed slot; explicit seed must use the verified Flow UI path.`,
        true
      );
    }
    const resolution = String(payload.targetResolution ?? "").trim().toLowerCase();
    if (resolution && resolution !== "720p") {
      throw bridgeError(
        "BATCH_RPC_UNAVAILABLE",
        `${label} batch transport is enabled only for captured 720p/default payloads; requested ${payload.targetResolution} must use the verified Flow UI path.`,
        true
      );
    }
  }
  function createFlowBatchGenerate(deps) {
    const batchCaptchaToken = async (projectId, action) => {
      try {
        return await deps.recaptchaToken(projectId, action);
      } catch (error) {
        throw toCaptchaStageError(error);
      }
    };
    const flowBatchPollers = /* @__PURE__ */ new Map();
    function flowBatchPollerForTab(tabId) {
      const existing = flowBatchPollers.get(tabId);
      if (existing) return existing;
      const created = new FlowBatchVideoPoller({
        run: async (rpcId, fReq, options) => (await runFlowBatchPageRpc({
          tabId,
          rpcId,
          fReq,
          match: options?.match
        })).text
      });
      flowBatchPollers.set(tabId, created);
      return created;
    }
    async function submitFlowBatchImageVariant(tabId, payload, variantIndex, launchOffsetMs, requestId, trace) {
      const mark = (stage) => {
        if (trace) trace.stage = stage;
      };
      mark("offset");
      await waitForBatchOffset(launchOffsetMs, requestId);
      throwIfGenerationAborted(requestId);
      mark("captcha");
      const captchaToken = await batchCaptchaToken(payload.projectId, FLOW_BATCH_CAPTCHA_ACTION.IMAGE);
      throwIfGenerationAborted(requestId);
      mark("request");
      const seed = payload.seed !== void 0 ? payload.seed + variantIndex * 9973 : void 0;
      const fReq = buildFlowImageRequest({
        prompt: payload.prompt ?? "",
        projectId: payload.projectId,
        model: payload.modelKey,
        aspect: payload.aspectRatio ?? "16:9",
        seed,
        referenceMediaIds: (payload.imageRefs ?? []).map((reference) => reference.mediaId)
      }).split(FLOW_BATCH_CAPTCHA_SLOT).join(captchaToken);
      const result = await timeoutable(
        runFlowBatchPageRpc({
          tabId,
          rpcId: FLOW_BATCH_RPC.GENERATE_IMAGE,
          fReq
        }),
        12e4
      );
      mark("response");
      const providerPayload = firstFlowBatchPayload(result.text, FLOW_BATCH_RPC.GENERATE_IMAGE);
      const generated = readFlowGeneratedImages(providerPayload);
      if (generated.length !== 1) {
        throw new FlowBatchProtocolError(
          generated.length === 0 ? "Image generation returned no flow-content.google image URL." : `Image generation returned ambiguous multiple media identities for one variant (${generated.length}).`
        );
      }
      if (trace) trace.mediaId = generated[0].mediaId;
      deps.emitGenerateProgress(requestId, generated[0].mediaId);
      if (requestId && deps.cancelMedia) {
        try {
          throwIfGenerationAborted(requestId);
        } catch (error) {
          if (claimGenerationMediaCancellation(requestId, generated[0].mediaId)) {
            await deps.cancelMedia(payload.projectId, generated[0].mediaId).catch(() => void 0);
          }
          throw error;
        }
      } else {
        throwIfGenerationAborted(requestId);
      }
      mark("returned");
      return generated[0];
    }
    async function waitForFlowBatchOperationMedia(tabId, operationId, projectId, requestId) {
      const poller = flowBatchPollerForTab(tabId);
      poller.rememberOperation(operationId, projectId);
      const deadline = Date.now() + MEDIA_WAIT_VIDEO_MS;
      let complaint = "";
      while (Date.now() <= deadline) {
        throwIfGenerationAborted(requestId);
        const result = await poller.pollOperation(operationId, projectId);
        complaint = result.complaint ?? complaint;
        if (result.mediaId) {
          deps.emitGenerateProgress(requestId, result.mediaId);
          return {
            mediaId: result.mediaId,
            previewUrl: result.url
          };
        }
        await waitForBatchOffset(3e3, requestId);
      }
      throw bridgeError(
        "TIMEOUT",
        `Flow batch operation ${operationId} did not expose a media id before the video deadline${complaint ? `: ${complaint}` : "."}`,
        true
      );
    }
    async function completeOperationBackedBatchVideo(tabId, payload, rpcId, responseText, requestId) {
      const operation = readFlowOperation(firstFlowBatchPayload(responseText, rpcId));
      const media = await waitForFlowBatchOperationMedia(
        tabId,
        operation.operationId,
        operation.projectId ?? payload.projectId,
        requestId
      );
      return deps.completeGenerate(requestId, {
        mediaId: media.mediaId,
        type: "VIDEO",
        projectId: operation.projectId ?? payload.projectId,
        workflowId: operation.operationId,
        previewUrl: media.previewUrl
      }, payload.projectId);
    }
    async function generateT2iBatchVariants(payload, requestId) {
      const prompt = (payload.prompt ?? "").trim();
      if (!prompt) throw bridgeError("INVALID_INPUT", "Text-to-Image requires a non-empty prompt.", false);
      const tab = await deps.findFlowTab(payload.projectId);
      if (!tab?.id) throw bridgeError("NO_FLOW_TAB", "No Google Flow tab is open.", false);
      const liveProjectId = projectIdFromUrl(tab.url ?? "");
      if (!liveProjectId || liveProjectId !== payload.projectId) {
        throw bridgeError(
          "PROJECT_MISMATCH",
          `Active Google Flow tab project (${liveProjectId || "none"}) does not match request projectId (${payload.projectId}).`,
          false
        );
      }
      const count = payload.batchCount ?? 1;
      if (!Number.isInteger(count) || count < 1 || count > 4) {
        throw bridgeError("INVALID_INPUT", "Image batch count must be an integer from 1 to 4.", false);
      }
      const indices = Array.from({ length: count }, (_unused, index) => index);
      const traces = indices.map(() => ({ stage: "offset", mediaId: null }));
      const firstWave = await Promise.allSettled(
        indices.map((index) => submitFlowBatchImageVariant(
          tab.id,
          payload,
          index,
          FLOW_BATCH_IMAGE_SUBMIT_OFFSETS_MS[index] ?? 0,
          requestId,
          traces[index]
        ))
      );
      const failures = firstWave.filter(
        (result) => result.status === "rejected"
      );
      if (deps.recordT2iBatchDiagnostic) {
        try {
          const variants = firstWave.map((result, index) => {
            if (result.status === "fulfilled") {
              return { index, stage: "returned", ok: true, mediaId: result.value.mediaId, code: null, reason: null, rpcPrimaryCode: null };
            }
            const mapped = toFlowBatchBridgeError(result.reason);
            return {
              index,
              stage: traces[index].stage,
              ok: false,
              mediaId: traces[index].mediaId,
              code: String(mapped.code ?? "BATCH_OUTCOME_UNKNOWN"),
              reason: mapped.reason ?? null,
              rpcPrimaryCode: rpcPrimaryCodeOf(result.reason)
            };
          });
          deps.recordT2iBatchDiagnostic(sanitizeT2iBatchDiagnostic({
            capability: "t2i",
            batchCount: count,
            outcome: failures.length ? "FAILED" : "SUCCEEDED",
            returnedMediaIds: variants.map((variant) => variant.mediaId).filter((id) => Boolean(id)),
            variants,
            at: (/* @__PURE__ */ new Date()).toISOString()
          }));
        } catch {
        }
      }
      if (failures.length) {
        const unsafe = failures.find((result) => {
          const mapped = toFlowBatchBridgeError(result.reason);
          return !mayFallbackFromBatch(String(mapped.code ?? "BATCH_OUTCOME_UNKNOWN"), mapped.reason);
        });
        if (unsafe) throw unsafe.reason;
        if (failures.length !== firstWave.length) {
          throw bridgeError("BATCH_PARTIAL_RESULT", "Image batch had a partial outcome; inspect Flow before any retry.", false);
        }
        throw failures[0].reason;
      }
      const images = firstWave.map((result) => result.value);
      if (images.length !== count || new Set(images.map((image) => image.mediaId)).size !== count) {
        throw bridgeError("BATCH_PROTOCOL_ERROR", "Image batch returned duplicate or missing media identities.", false);
      }
      return images.map((image) => ({
        mediaId: image.mediaId,
        type: "IMAGE",
        projectId: payload.projectId,
        previewUrl: image.url,
        mimeType: "image/jpeg"
      }));
    }
    async function generateT2iViaBatch(payload, requestId) {
      if (payload.batchCount !== void 0 && payload.batchCount !== 1) {
        throw bridgeError("INVALID_INPUT", "BATCH_OUTPUT_NOT_SUPPORTED: scalar image result requires x1.", false);
      }
      const images = await generateT2iBatchVariants(payload, requestId);
      return deps.completeGenerate(requestId, images[0], payload.projectId);
    }
    async function generateT2vViaBatch(payload, requestId) {
      const prompt = (payload.prompt ?? "").trim();
      if (!prompt) throw bridgeError("INVALID_INPUT", "Text-to-Video requires a non-empty prompt.", false);
      assertSingleBatchVideoSettingsSupported(payload, "Omni Text-to-Video");
      const tab = await deps.findFlowTab(payload.projectId);
      if (!tab?.id) throw bridgeError("NO_FLOW_TAB", "No Google Flow tab is open.", false);
      const liveProjectId = projectIdFromUrl(tab.url ?? "");
      if (!liveProjectId || liveProjectId !== payload.projectId) {
        throw bridgeError(
          "PROJECT_MISMATCH",
          `Active Google Flow tab project (${liveProjectId || "none"}) does not match request projectId (${payload.projectId}).`,
          false
        );
      }
      throwIfGenerationAborted(requestId);
      const captchaToken = await batchCaptchaToken(payload.projectId, FLOW_BATCH_CAPTCHA_ACTION.VIDEO);
      throwIfGenerationAborted(requestId);
      const fReq = buildFlowTextVideoRequest({
        prompt,
        projectId: payload.projectId,
        model: payload.modelKey,
        aspect: payload.aspectRatio ?? "16:9"
      }).split(FLOW_BATCH_CAPTCHA_SLOT).join(captchaToken);
      const result = await timeoutable(
        runFlowBatchPageRpc({
          tabId: tab.id,
          rpcId: FLOW_BATCH_RPC.GENERATE_VIDEO_TEXT,
          fReq
        }),
        12e4
      );
      throwIfGenerationAborted(requestId);
      const submitted = readFlowTextVideoSubmit(
        firstFlowBatchPayload(result.text, FLOW_BATCH_RPC.GENERATE_VIDEO_TEXT)
      );
      deps.emitGenerateProgress(requestId, submitted.mediaId);
      return deps.completeGenerate(requestId, {
        mediaId: submitted.mediaId,
        type: "VIDEO",
        projectId: submitted.projectId ?? payload.projectId,
        workflowId: submitted.workflowId
      }, payload.projectId);
    }
    async function generateI2vViaBatch(payload, requestId) {
      const prompt = (payload.prompt ?? "").trim();
      if (!prompt) throw bridgeError("INVALID_INPUT", "Image-to-Video requires a non-empty prompt.", false);
      if (!payload.startImage?.mediaId) {
        throw bridgeError("INVALID_INPUT", "Image-to-Video batch transport requires a start image mediaId.", false);
      }
      assertSingleBatchVideoSettingsSupported(payload, "Omni Image-to-Video");
      const tab = await deps.findFlowTab(payload.projectId);
      if (!tab?.id) throw bridgeError("NO_FLOW_TAB", "No Google Flow tab is open.", false);
      const liveProjectId = projectIdFromUrl(tab.url ?? "");
      if (liveProjectId !== payload.projectId) {
        throw bridgeError(
          "PROJECT_MISMATCH",
          `Active Google Flow tab project (${liveProjectId || "none"}) does not match request projectId (${payload.projectId}).`,
          false
        );
      }
      throwIfGenerationAborted(requestId);
      const captchaToken = await batchCaptchaToken(payload.projectId, FLOW_BATCH_CAPTCHA_ACTION.VIDEO);
      const fReq = buildFlowFirstFrameVideoRequest({
        prompt,
        projectId: payload.projectId,
        sourceMediaId: payload.startImage.mediaId,
        model: payload.modelKey,
        aspect: payload.aspectRatio ?? "16:9"
      }).split(FLOW_BATCH_CAPTCHA_SLOT).join(captchaToken);
      const result = await timeoutable(
        runFlowBatchPageRpc({
          tabId: tab.id,
          rpcId: FLOW_BATCH_RPC.GENERATE_VIDEO,
          fReq
        }),
        12e4
      );
      throwIfGenerationAborted(requestId);
      return completeOperationBackedBatchVideo(
        tab.id,
        payload,
        FLOW_BATCH_RPC.GENERATE_VIDEO,
        result.text,
        requestId
      );
    }
    async function generateInterpolationViaBatch(payload, requestId) {
      const prompt = (payload.prompt ?? "").trim();
      if (!prompt) throw bridgeError("INVALID_INPUT", "First+Last video requires a non-empty prompt.", false);
      if (!payload.startImage?.mediaId || !payload.endImage?.mediaId) {
        throw bridgeError("INVALID_INPUT", "First+Last batch transport requires both start and end image mediaIds.", false);
      }
      assertSingleBatchVideoSettingsSupported(payload, "Omni First+Last");
      const tab = await deps.findFlowTab(payload.projectId);
      if (!tab?.id) throw bridgeError("NO_FLOW_TAB", "No Google Flow tab is open.", false);
      const liveProjectId = projectIdFromUrl(tab.url ?? "");
      if (liveProjectId !== payload.projectId) {
        throw bridgeError(
          "PROJECT_MISMATCH",
          `Active Google Flow tab project (${liveProjectId || "none"}) does not match request projectId (${payload.projectId}).`,
          false
        );
      }
      throwIfGenerationAborted(requestId);
      const captchaToken = await batchCaptchaToken(payload.projectId, FLOW_BATCH_CAPTCHA_ACTION.VIDEO);
      const fReq = buildFlowFirstLastVideoRequest({
        prompt,
        projectId: payload.projectId,
        startMediaId: payload.startImage.mediaId,
        endMediaId: payload.endImage.mediaId,
        model: resolveFlowFirstLastModelKey(payload.modelKey),
        aspect: payload.aspectRatio ?? "16:9"
      }).split(FLOW_BATCH_CAPTCHA_SLOT).join(captchaToken);
      const result = await timeoutable(
        runFlowBatchPageRpc({
          tabId: tab.id,
          rpcId: FLOW_BATCH_RPC.GENERATE_VIDEO_FIRST_LAST,
          fReq
        }),
        12e4
      );
      throwIfGenerationAborted(requestId);
      return completeOperationBackedBatchVideo(
        tab.id,
        payload,
        FLOW_BATCH_RPC.GENERATE_VIDEO_FIRST_LAST,
        result.text,
        requestId
      );
    }
    async function generateReferenceVideoViaBatch(payload, requestId) {
      const prompt = (payload.prompt ?? "").trim();
      const referenceMediaIds = (payload.imageRefs ?? []).map((reference) => reference.mediaId).filter(Boolean);
      if (!prompt) throw bridgeError("INVALID_INPUT", "Reference Video requires a non-empty prompt.", false);
      if (!referenceMediaIds.length) {
        throw bridgeError("INVALID_INPUT", "Reference Video batch transport requires at least one reference mediaId.", false);
      }
      assertSingleBatchVideoSettingsSupported(payload, "Omni Reference Video");
      const tab = await deps.findFlowTab(payload.projectId);
      if (!tab?.id) throw bridgeError("NO_FLOW_TAB", "No Google Flow tab is open.", false);
      const liveProjectId = projectIdFromUrl(tab.url ?? "");
      if (liveProjectId !== payload.projectId) {
        throw bridgeError(
          "PROJECT_MISMATCH",
          `Active Google Flow tab project (${liveProjectId || "none"}) does not match request projectId (${payload.projectId}).`,
          false
        );
      }
      throwIfGenerationAborted(requestId);
      const captchaToken = await batchCaptchaToken(payload.projectId, FLOW_BATCH_CAPTCHA_ACTION.VIDEO);
      const fReq = buildFlowReferenceVideoRequest({
        prompt,
        projectId: payload.projectId,
        referenceMediaIds,
        model: payload.modelKey,
        aspect: payload.aspectRatio ?? "16:9"
      }).split(FLOW_BATCH_CAPTCHA_SLOT).join(captchaToken);
      const result = await timeoutable(
        runFlowBatchPageRpc({
          tabId: tab.id,
          rpcId: FLOW_BATCH_RPC.GENERATE_VIDEO_REFERENCES,
          fReq
        }),
        12e4
      );
      throwIfGenerationAborted(requestId);
      return completeOperationBackedBatchVideo(
        tab.id,
        payload,
        FLOW_BATCH_RPC.GENERATE_VIDEO_REFERENCES,
        result.text,
        requestId
      );
    }
    async function pollFlowBatchMediaStatus(payload, expectedType) {
      const tab = await deps.findFlowTab(payload.projectId);
      if (!tab?.id) return void 0;
      const liveProjectId = projectIdFromUrl(tab.url ?? "");
      if (liveProjectId !== payload.projectId) return void 0;
      try {
        const result = await flowBatchPollerForTab(tab.id).pollMedia(
          payload.mediaId,
          payload.projectId,
          expectedType ?? payload.mediaType
        );
        if (result.status === "SUCCESSFUL" && result.url) {
          return {
            status: "SUCCESSFUL",
            media: {
              mediaId: payload.mediaId,
              type: result.mediaType ?? (result.url.includes("/video/") ? "VIDEO" : "IMAGE"),
              projectId: payload.projectId,
              previewUrl: result.url
            }
          };
        }
        return {
          status: "ACTIVE"
        };
      } catch (error) {
        const normalized = toFlowBatchBridgeError(error);
        const code = String(normalized.code ?? "BATCH_RPC_UNAVAILABLE");
        return mayFallbackFromBatch(code) ? void 0 : {
          status: "FAILED",
          errorMessage: normalized.message
        };
      }
    }
    return {
      generateT2iViaBatch,
      generateT2iBatchVariants,
      generateT2vViaBatch,
      generateI2vViaBatch,
      generateInterpolationViaBatch,
      generateReferenceVideoViaBatch,
      pollFlowBatchMediaStatus
    };
  }

  // src/background/swGenerateResponseCapture.ts
  var UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  var MEDIA_KEY_RE = /^(mediaGenerationId|generatedMediaId|mediaId|mediaKey|videoId|imageId|name)$/i;
  var SKIP_PATH_RE = /^(operation|operations\.operation|request|requests|clientContext|project|projectId|scene|sceneId|workflow|session|startImage|endImage|referenceImages|videoInput|inputs?)$/i;
  function isFlowGenerateRequest(url, method) {
    if ((method ?? "").toUpperCase() !== "POST") return false;
    if (/recaptcha|\/log\b|\/log\?|metrics|telemetry|analytics/i.test(url)) return false;
    return /batchAsyncGenerate|:generate|generateVideo|generateImage|runVideoFx|runImageFx|flowMedia:batch/i.test(url);
  }
  function extractGeneratedMediaIds(body, exclude) {
    let json;
    try {
      json = JSON.parse(String(body ?? "").replace(/^\)\]\}'\s*/, ""));
    } catch {
      return [];
    }
    const skip = new Set(exclude.map((id) => id.toLowerCase()));
    const found = [];
    const walk = (node, skipped) => {
      if (Array.isArray(node)) {
        for (const item of node) walk(item, skipped);
        return;
      }
      if (!node || typeof node !== "object") return;
      for (const [key, value] of Object.entries(node)) {
        const underSkip = skipped || SKIP_PATH_RE.test(key);
        if (typeof value === "string") {
          if (underSkip || !MEDIA_KEY_RE.test(key)) continue;
          const id = value.match(UUID_RE)?.[0]?.toLowerCase();
          if (id && !skip.has(id) && !found.includes(id)) found.push(id);
        } else {
          walk(value, underSkip);
        }
      }
    };
    walk(json, false);
    return found;
  }
  function isPromptCarryingBatchexecute(url, method, postData, prompt) {
    if ((method ?? "").toUpperCase() !== "POST" || !postData || !/\/batchexecute\b/.test(url)) return false;
    const needle = prompt.replace(/\s+/g, " ").trim().slice(0, 48);
    if (needle.length < 8) return false;
    let decoded = postData;
    try {
      decoded = decodeURIComponent(postData.replace(/\+/g, " "));
    } catch {
    }
    return decoded.replace(/\\+"/g, '"').replace(/\s+/g, " ").includes(needle);
  }
  function extractBatchexecuteUuids(body, exclude) {
    const skip = new Set(exclude.map((id) => id.toLowerCase()));
    const found = [];
    for (const match of String(body ?? "").matchAll(new RegExp(UUID_RE.source, "gi"))) {
      const id = match[0].toLowerCase();
      if (!skip.has(id) && !found.includes(id)) found.push(id);
    }
    return found;
  }

  // src/background/t2iCollectionAttribution.ts
  var lower = (value) => value.toLowerCase();
  function selectAttributedImageCollection(input) {
    const baseline = new Set(input.baselineIds.map(lower));
    const claimed = new Set(input.claimedIds.map(lower));
    const seen = /* @__PURE__ */ new Set();
    const matched = [];
    for (const candidate of input.candidates) {
      const id = candidate.mediaId ? lower(candidate.mediaId) : "";
      if (!id || seen.has(id) || baseline.has(id) || claimed.has(id) || !candidate.matchedPrompt) continue;
      seen.add(id);
      matched.push(candidate);
    }
    if (input.responses.length > input.count) {
      return { state: "AMBIGUOUS", reason: "TOO_MANY_REQUESTS", matched: matched.length };
    }
    if (matched.length > input.count) {
      return { state: "AMBIGUOUS", reason: "TOO_MANY_MATCHES", matched: matched.length };
    }
    const located = [];
    let withoutResponse = 0;
    for (const candidate of matched) {
      const id = lower(candidate.mediaId);
      const hits = [];
      input.responses.forEach((ids, request) => {
        const position = ids ? ids.findIndex((value) => lower(value) === id) : -1;
        if (position >= 0) hits.push({ request, position });
      });
      if (hits.length > 1) {
        return { state: "AMBIGUOUS", reason: "ID_IN_MULTIPLE_RESPONSES", matched: matched.length };
      }
      if (hits.length === 1) located.push({ candidate, ...hits[0] });
      else withoutResponse += 1;
    }
    const verified = located.length;
    const pending = input.pendingRequests ?? 0;
    if (verified === input.count && withoutResponse === 0 && pending === 0) {
      located.sort((a, b) => a.request - b.request || a.position - b.position);
      return { state: "COMPLETE", mediaIds: located.map((entry) => entry.candidate.mediaId) };
    }
    if (!input.timedOut) return { state: "PENDING", matched: verified };
    if (pending > 0) return { state: "AMBIGUOUS", reason: "UNVERIFIED_REQUEST", matched: verified };
    if (withoutResponse > 0) return { state: "AMBIGUOUS", reason: "MATCH_WITHOUT_RESPONSE", matched: verified };
    return { state: "PARTIAL", matched: verified };
  }
  var UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  var IMAGE_URL_ID_RE = new RegExp(`flow-content\\.google(?:\\\\*/)+image(?:\\\\*/)+(${UUID})`, "gi");
  var BARE_UUID_RE = new RegExp(UUID, "gi");
  function extractFlowImageResponseIds(body, exclude) {
    const skip = new Set(exclude.map(lower));
    const collect = (re, group) => {
      const found = [];
      for (const match of String(body ?? "").matchAll(re)) {
        const id = lower(match[group]);
        if (!skip.has(id) && !found.includes(id)) found.push(id);
      }
      return found;
    };
    const fromUrls = collect(IMAGE_URL_ID_RE, 1);
    return fromUrls.length ? fromUrls : collect(BARE_UUID_RE, 0);
  }
  var MODEL_ID_RE = /^[A-Z][A-Z0-9_]{1,95}$/;
  var typeOf = (value) => value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  var intOrNull = (value) => Number.isInteger(value) ? value : null;
  function describeFlowImageRequestShape(postData) {
    try {
      const freq = new URLSearchParams(postData).get("f.req");
      if (!freq) return null;
      const rpc = JSON.parse(freq)?.[0]?.[0];
      if (!Array.isArray(rpc) || rpc[0] !== FLOW_BATCH_RPC.GENERATE_IMAGE || typeof rpc[1] !== "string") return null;
      const inner = JSON.parse(rpc[1]);
      if (!Array.isArray(inner)) return null;
      const rawItems = Array.isArray(inner[1]) ? inner[1] : [];
      const items = rawItems.slice(0, 8).map((raw) => {
        const item = Array.isArray(raw) ? raw : [];
        const context2 = Array.isArray(item[7]) ? item[7] : [];
        const model2 = typeof item[5] === "string" && MODEL_ID_RE.test(item[5]) ? item[5] : null;
        return {
          slotTypes: item.slice(0, 20).map(typeOf),
          aspect: intOrNull(item[4]),
          model: model2,
          surface: intOrNull(context2[1]),
          hasReferences: Array.isArray(item[2]) && item[2].length > 0,
          captchaSlotTypes: Array.isArray(context2[10]) ? context2[10].slice(0, 4).map(typeOf) : []
        };
      });
      return { itemCount: rawItems.length, innerSlotTypes: inner.slice(0, 12).map(typeOf), items };
    } catch {
      return null;
    }
  }
  function collectionPromptUsable(prompt) {
    return prompt.replace(/\s+/g, " ").trim().slice(0, 48).length >= 8;
  }
  function isImageBatchPost(url, method) {
    if ((method ?? "").toUpperCase() !== "POST" || !/\/batchexecute\b/.test(url)) return false;
    try {
      return (new URL(url, "https://flow.google.com").searchParams.get("rpcids") ?? "").split(",").includes(FLOW_BATCH_RPC.GENERATE_IMAGE);
    } catch {
      return false;
    }
  }
  function primaryRpcErrorCode(body) {
    const envelope = parseFlowBatchEnvelope(body).find((entry) => entry.rpcId === FLOW_BATCH_RPC.GENERATE_IMAGE);
    if (!envelope || envelope.error === void 0) return void 0;
    const detail = envelope.error;
    if (Number.isInteger(detail)) return detail;
    return Array.isArray(detail) && Number.isInteger(detail[0]) ? detail[0] : null;
  }
  var FlowUiCollectionNetworkTracker = class {
    constructor(prompt, exclude) {
      this.prompt = prompt;
      this.exclude = exclude;
    }
    requests = [];
    onRequestWillBeSent(requestId, url, method, postData) {
      if (!requestId || !isImageBatchPost(url, method) || this.find(requestId)) return "IGNORED";
      if (!postData) {
        this.requests.push({ requestId, ours: false });
        return "NEEDS_POST_DATA";
      }
      if (!isPromptCarryingBatchexecute(url, method, postData, this.prompt)) return "IGNORED";
      this.requests.push({ requestId, ours: true, shape: describeFlowImageRequestShape(postData) });
      return "TRACKED";
    }
    /** Resolve a request whose body was not inlined; a non-matching or empty body is dropped. */
    onPostData(requestId, postData) {
      const entry = this.find(requestId);
      if (!entry || entry.ours) return;
      if (postData && isPromptCarryingBatchexecute("/batchexecute", "POST", postData, this.prompt)) {
        entry.ours = true;
        entry.shape = describeFlowImageRequestShape(postData);
      } else {
        this.requests.splice(this.requests.indexOf(entry), 1);
      }
    }
    onResponseBody(requestId, body) {
      const entry = this.find(requestId);
      if (!entry || entry.ids) return;
      entry.rpcErrorCode = primaryRpcErrorCode(body);
      entry.ids = entry.rpcErrorCode === void 0 ? extractFlowImageResponseIds(body, this.exclude) : [];
    }
    isTracked(requestId) {
      return Boolean(this.find(requestId));
    }
    snapshot() {
      const ours = this.requests.filter((entry) => entry.ours);
      return {
        rpcCount: ours.length,
        unverified: this.requests.length - ours.length,
        responses: ours.map((entry) => entry.ids ? [...entry.ids] : void 0),
        rpcErrorCodes: ours.filter((entry) => entry.rpcErrorCode !== void 0).map((entry) => entry.rpcErrorCode ?? -1),
        requestShapes: ours.map((entry) => entry.shape).filter((shape) => Boolean(shape))
      };
    }
    find(requestId) {
      return this.requests.find((entry) => entry.requestId === requestId);
    }
  };

  // src/background/t2iCollectionAdmission.ts
  function assertT2iCollectionRequest(payload) {
    const count = payload.batchCount;
    if (payload.kind !== "t2i" || !payload.projectId || typeof count !== "number" || !Number.isInteger(count) || count < 2 || count > 4) {
      throw new Error("T2I x2\u2013x4 collection requires kind=t2i, a projectId, and an integer batchCount from 2 to 4.");
    }
    if (payload.transportPreference === "BATCH_RPC") {
      throw new Error("T2I x2\u2013x4 collection runs only through the Flow UI composer; the batch RPC route is refused.");
    }
    const label = String(payload.modelLabel ?? "").trim();
    if (!label) {
      throw new Error("T2I x2\u2013x4 collection requires a model label so the Flow UI can bind and verify the model.");
    }
    const videoFamily = (family) => family === "omni" || family === "veo";
    if (videoFamily(modelFamilyOfKey(payload.modelKey)) || videoFamily(modelFamilyOfLabel(label)) || modelKeyContradictsLabel(payload.modelKey, label)) {
      throw new Error("T2I x2\u2013x4 collection requires a consistent image model key and label.");
    }
  }

  // src/background/t2iBatchDispatch.ts
  function invalidInput(message) {
    return Object.assign(new Error(message), { code: "INVALID_INPUT", retryable: false });
  }
  function invalidBatchResult() {
    return Object.assign(new Error("T2I batch returned incomplete or mismatched project images."), { code: "BATCH_PROTOCOL_ERROR", retryable: false });
  }
  function createT2iBatchDispatch(mutex, deps) {
    return async (payload, requestId) => {
      try {
        assertT2iCollectionRequest(payload);
      } catch (error) {
        throw invalidInput(error instanceof Error ? error.message : "Invalid T2I batch request.");
      }
      const check = () => throwIfGenerationAborted(requestId);
      const release = await mutex.acquire(check);
      trackGenerationStart(requestId, payload.projectId);
      try {
        check();
        if (!deps.providerProjectVerified) {
          throw Object.assign(new Error("T2I batch provider provenance is not verified by the current captured response shape."), {
            code: "BATCH_PROVENANCE_UNVERIFIED",
            retryable: false
          });
        }
        let images;
        try {
          images = await deps.submit(payload, requestId);
        } catch (error) {
          const mapped = toFlowBatchBridgeError(error);
          Object.assign(mapped, { retryable: false });
          throw mapped;
        }
        if (!Array.isArray(images) || images.length !== payload.batchCount || new Set(images.map((image) => image?.mediaId)).size !== payload.batchCount || images.some((image) => !image || typeof image.mediaId !== "string" || !image.mediaId.trim() || image.type !== "IMAGE" || image.projectId !== payload.projectId)) {
          throw invalidBatchResult();
        }
        let verified = false;
        try {
          verified = await deps.providerProjectVerified(payload.projectId, images.map((image) => image.mediaId));
        } catch {
        }
        const finalized = await finalizeBatchGenerateAgainstAbort(
          requestId,
          images,
          (mediaId) => deps.cancel(payload.projectId, mediaId)
        );
        if (!verified) {
          throw Object.assign(new Error("T2I batch media membership could not be verified against the provider project."), {
            code: "BATCH_PROVENANCE_UNVERIFIED",
            retryable: false
          });
        }
        check();
        return { images: finalized };
      } finally {
        endGeneration(requestId);
        release();
      }
    };
  }

  // src/background/t2iProviderMembership.ts
  function hasMediaUrl(value, mediaId, kind) {
    if (typeof value === "string") {
      try {
        const url = new URL(value);
        return url.protocol === "https:" && url.hostname === "flow-content.google" && (mediaId ? url.pathname === `/${kind}/${mediaId}` : url.pathname.startsWith(`/${kind}/`));
      } catch {
        return false;
      }
    }
    return Array.isArray(value) && value.some((child) => hasMediaUrl(child, mediaId, kind));
  }
  async function verifyT2iProviderMembership(projectId, mediaIds, readMedia) {
    if (!projectId || !mediaIds.length || mediaIds.some((id) => !id?.trim()) || new Set(mediaIds).size !== mediaIds.length) return false;
    try {
      for (const id of mediaIds) {
        const raw = await readMedia(FLOW_BATCH_RPC.MEDIA, buildFlowMediaRequest(id), id);
        const record = firstFlowBatchPayload(raw, FLOW_BATCH_RPC.MEDIA);
        if (!Array.isArray(record) || record[0] !== id || record[1] !== projectId || !hasMediaUrl(record, id, "image") || hasMediaUrl(record, void 0, "video")) return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  // src/ui/studio/providerProjectMedia.ts
  var ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function imageThumbnail(record) {
    const found = [];
    const visit = (node, depth) => {
      if (depth > 10 || found.length >= 8) return;
      if (typeof node === "string") {
        if (/^https:\/\/(?:lh3\.googleusercontent\.com|flow\.google\.com)\/asb\//i.test(node)) found.push(node);
        return;
      }
      if (Array.isArray(node)) for (const child of node) visit(child, depth + 1);
    };
    visit(record, 0);
    return found[0];
  }
  function imageTitle(record, mediaId) {
    const row5 = Array.isArray(record[5]) ? record[5] : [];
    const row6 = Array.isArray(record[6]) ? record[6] : [];
    const nested = Array.isArray(row5[6]) ? row5[6] : [];
    const generated = Array.isArray(nested[2]) ? nested[2] : [];
    const first = Array.isArray(generated[0]) ? generated[0] : [];
    const secondary = Array.isArray(row6[0]) ? row6[0] : [];
    const options = [first[0], row5[1], secondary[7]];
    const prompt = options.find((value) => typeof value === "string" && value.length >= 10 && !/^https?:/i.test(value) && !ID_RE.test(value) && !/^[A-Z0-9_]+$/.test(value));
    return typeof prompt === "string" ? prompt.replace(/\s+/g, " ").trim().slice(0, 180) : "Flow image \xB7 " + mediaId.slice(0, 8);
  }
  function parseProviderProjectMediaListing(payload, projectId) {
    if (!ID_RE.test(projectId) || !Array.isArray(payload) || !Array.isArray(payload[1]) || !Array.isArray(payload[2])) {
      throw new Error("Google Flow project media listing returned an unexpected schema.");
    }
    const seen = /* @__PURE__ */ new Set();
    const items = [];
    let imageCount = 0;
    let videoCount = 0;
    const operationTitles = /* @__PURE__ */ new Map();
    for (const record of payload[1]) {
      if (!Array.isArray(record) || record[4] !== projectId || !Array.isArray(record[3])) continue;
      const assetId = record[3][4];
      const title = record[3][0];
      if (typeof assetId === "string" && typeof title === "string") {
        operationTitles.set(assetId, title.slice(0, 180));
      }
    }
    for (const record of payload[2]) {
      if (!Array.isArray(record) || record[1] !== projectId) continue;
      const mediaId = record[0];
      if (typeof mediaId !== "string" || !(ID_RE.test(mediaId) || mediaId.endsWith("_upsampled") && ID_RE.test(mediaId.slice(0, -10))) || seen.has(mediaId)) continue;
      seen.add(mediaId);
      const details = Array.isArray(record[5]) ? record[5] : [];
      const spec = Array.isArray(details[6]) ? details[6] : [];
      const variants = Array.isArray(spec[1]) ? spec[1] : [];
      const firstVariant = Array.isArray(variants[0]) ? variants[0] : [];
      const model2 = firstVariant[0];
      const isVideo = typeof model2 === "string" && /(?:_t2v_|_r2v_|_i2v_|_upsampler_|^veo_|^omni_|video)/i.test(model2);
      const title = operationTitles.get(mediaId) || (isVideo ? mediaId.endsWith("_upsampled") ? "Video Upscaled" : "Flow video \xB7 " + mediaId.slice(0, 8) : imageTitle(record, mediaId));
      const mediaType = isVideo ? "VIDEO" : "IMAGE";
      items.push({
        id: projectId + ":" + mediaId,
        mediaId,
        projectId,
        mediaType,
        fileName: title,
        previewUrl: isVideo ? void 0 : imageThumbnail(record)
      });
      if (isVideo) videoCount++;
      else imageCount++;
    }
    return { projectId, items, imageCount, videoCount };
  }

  // src/background/swSession.ts
  var flowLibraryTabIds = /* @__PURE__ */ new Set();
  var BRIDGE_PING_TIMEOUT_MS = 2e3;
  var SESSION_NEGATIVE_TTL_MS = 5 * 60 * 1e3;
  var FlowSessionBridge = class {
    session = null;
    activeProjectId = null;
    readyTabs = /* @__PURE__ */ new Set();
    ensuringTabs = /* @__PURE__ */ new Map();
    tabListenersBound = false;
    sessionDeadUntil = 0;
    sessionDeadMessage = "";
    sessionFresh() {
      return this.session !== null && Date.now() - this.session.obtainedAt < TOKEN_TTL_MS;
    }
    clearSession() {
      this.session = null;
      this.sessionDeadUntil = 0;
    }
    /** Forget cached bridge readiness for a tab (navigation, reload, removal). */
    invalidateFlowTab(tabId) {
      this.readyTabs.delete(tabId);
    }
    bindTabListeners() {
      if (this.tabListenersBound || typeof chrome === "undefined") return;
      this.tabListenersBound = true;
      chrome.tabs?.onUpdated?.addListener?.((tabId, info) => {
        if (info.status === "loading" || info.url !== void 0 || info.discarded) this.invalidateFlowTab(tabId);
      });
      chrome.tabs?.onRemoved?.addListener?.((tabId) => this.invalidateFlowTab(tabId));
    }
    async fetchSessionDirect() {
      try {
        const response = await timeoutable(
          fetch(`${FX_API_BASE}/auth/session`, { method: "GET", credentials: "include" }),
          REQUEST_TIMEOUT_MS
        );
        if (!response.ok) return { ok: false, message: `Session fetch failed: HTTP ${response.status}` };
        const data = await response.json();
        if (!data.access_token) return { ok: false, message: "Session response missing access_token" };
        return {
          ok: true,
          token: data.access_token,
          user: { name: data.user?.name, email: data.user?.email },
          expiresAt: data.expires
        };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : "Direct session fetch failed" };
      }
    }
    async ensureSession() {
      if (this.sessionFresh()) return this.session;
      if (Date.now() < this.sessionDeadUntil) {
        throw bridgeError("AUTH_EXPIRED", this.sessionDeadMessage || "Flow session is unavailable.", true);
      }
      const tab = await this.findFlowTab();
      if (!tab || tab.id === void 0) {
        throw bridgeError("NO_FLOW_TAB", "Google Flow tab required. Open flow.google.com to authorize session.", true);
      }
      let reply = null;
      try {
        reply = await timeoutable(chrome.tabs.sendMessage(tab.id, { type: "GET_FX_SESSION" }), REQUEST_TIMEOUT_MS);
      } catch {
        reply = null;
      }
      if ((!reply?.ok || !reply.token) && !isFlowGoogleOrigin(tab.url)) {
        reply = await this.fetchSessionDirect();
      }
      if (!reply?.ok || !reply.token) {
        this.sessionDeadUntil = Date.now() + SESSION_NEGATIVE_TTL_MS;
        this.sessionDeadMessage = reply?.message ?? "Flow session could not be refreshed from the active Google Flow tab.";
        throw bridgeError("AUTH_EXPIRED", this.sessionDeadMessage, true);
      }
      this.sessionDeadUntil = 0;
      this.session = {
        accessToken: reply.token,
        user: reply.user,
        expiresAt: reply.expiresAt ?? "",
        obtainedAt: Date.now()
      };
      return this.session;
    }
    bearerHeaders() {
      return {
        Authorization: `Bearer ${this.session.accessToken}`,
        "Content-Type": "application/json",
        Origin: "https://labs.google"
      };
    }
    async ensureFlowContentScript(tabId) {
      this.bindTabListeners();
      if (this.readyTabs.has(tabId)) return;
      const pending = this.ensuringTabs.get(tabId);
      if (pending) return pending;
      const work = this.injectFlowContentScriptIfNeeded(tabId).then(() => {
        this.readyTabs.add(tabId);
      }).finally(() => {
        this.ensuringTabs.delete(tabId);
      });
      this.ensuringTabs.set(tabId, work);
      return work;
    }
    async injectFlowContentScriptIfNeeded(tabId) {
      const bridgeReady = async () => {
        try {
          const ping = await timeoutable(
            chrome.tabs.sendMessage(tabId, { type: "FLOWGRAPH_PING_FLOW" }),
            BRIDGE_PING_TIMEOUT_MS
          );
          return Boolean(ping?.ok);
        } catch {
          return false;
        }
      };
      if (await bridgeReady()) return;
      let injectionError = "";
      for (let injectAttempt = 0; injectAttempt < 3; injectAttempt += 1) {
        try {
          await chrome.scripting.executeScript({
            target: { tabId },
            files: ["content/flow-content-script.js"]
          });
          injectionError = "";
        } catch (error) {
          injectionError = error instanceof Error ? error.message : String(error);
        }
        for (let attempt = 0; attempt < 10; attempt += 1) {
          if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 200));
          if (await bridgeReady()) return;
        }
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      throw bridgeError(
        "BRIDGE_UNAVAILABLE",
        `Flow content bridge did not become ready after injection${injectionError ? `: ${injectionError}` : "."}`,
        true
      );
    }
    async findFlowTab(expectedProjectId) {
      const tabs = await chrome.tabs.query({});
      const candidates = tabs.filter(
        (tab) => tab.id !== void 0 && !flowLibraryTabIds.has(tab.id) && isFlowUrl(tab.url ?? "")
      );
      if (candidates.length === 0) return null;
      const activeProjectId = this.activeProjectId;
      const score = (tab) => {
        const projectId = projectIdFromUrl(tab.url ?? "");
        if (expectedProjectId && projectId === expectedProjectId) return 2e3;
        if (tab.active) return 1500;
        if (activeProjectId && projectId === activeProjectId) return 1e3;
        if (projectId) return 250;
        return 0;
      };
      const chosenTab = candidates.sort(
        (a, b) => score(b) - score(a) || (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0)
      )[0] ?? null;
      if (chosenTab && chosenTab.id !== void 0) {
        if (chosenTab.autoDiscardable !== false) {
          void Promise.resolve(chrome.tabs.update?.(chosenTab.id, { autoDiscardable: false })).catch(() => void 0);
        }
        await this.ensureFlowContentScript(chosenTab.id).catch(() => void 0);
      }
      return chosenTab;
    }
    async pingFlowTab() {
      const tab = await this.findFlowTab();
      if (!tab || tab.id === void 0) {
        return { state: "DISCONNECTED", error: "No Google Flow tab found" };
      }
      try {
        const reply = await timeoutable(chrome.tabs.sendMessage(tab.id, { type: "FLOWGRAPH_PING_FLOW" }), 8e3);
        const tabProjectId = projectIdFromUrl(tab.url ?? "");
        const status = {
          state: "CONNECTED",
          url: tab.url,
          title: tab.title ?? reply?.title,
          projectId: tabProjectId
        };
        return status.projectId ? { ...status, state: "READY" } : { ...status, state: "PROJECT_REQUIRED" };
      } catch {
        const projectId = projectIdFromUrl(tab.url ?? "");
        return projectId ? { state: "READY", url: tab.url, title: tab.title, projectId } : { state: "PROJECT_REQUIRED", url: tab.url, title: tab.title };
      }
    }
    /** Broadcast current Flow gate state to Sidepanel/Studio listeners. */
    async broadcastCurrentFlow() {
      let flow;
      try {
        flow = await this.pingFlowTab();
      } catch (error) {
        flow = { state: "ERROR", error: error instanceof Error ? error.message : String(error) };
      }
      await chrome.runtime.sendMessage({
        type: "FLOWGRAPH_EVENT",
        requestId: "sw:flow:changed",
        payload: { flow }
      }).catch(() => {
      });
    }
  };
  var flowSession = new FlowSessionBridge();
  function isFlowGoogleOrigin(url) {
    try {
      return new URL(url ?? "").hostname === "flow.google.com";
    } catch {
      return false;
    }
  }

  // src/background/flowCreditsRpc.ts
  function extractRpcJsonPayload(rawText, rpcId) {
    const cleaned = String(rawText ?? "").replace(/^\)\]\}'\s*/, "");
    if (!cleaned.trim()) return null;
    const visit = (node) => {
      if (!Array.isArray(node)) return null;
      if (node[0] === "wrb.fr" && node[1] === rpcId && typeof node[2] === "string") {
        return node[2];
      }
      for (const child of node) {
        const found = visit(child);
        if (found !== null) return found;
      }
      return null;
    };
    for (const line of cleaned.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("[")) continue;
      try {
        const parsed = JSON.parse(trimmed);
        const hit = visit(parsed);
        if (hit !== null) return hit;
      } catch {
      }
    }
    return null;
  }
  function parseFlowCreditsBatchexecuteResponse(rawText) {
    const innerJson = extractRpcJsonPayload(rawText, "nzlxg");
    if (!innerJson) return null;
    try {
      const inner = JSON.parse(innerJson);
      if (!Array.isArray(inner)) return null;
      const rawBalance = typeof inner[0] === "number" ? inner[0] : typeof inner[5] === "number" ? inner[5] : NaN;
      if (!Number.isFinite(rawBalance) || rawBalance < 0) return null;
      const resetEpochSec = Array.isArray(inner[6]) && typeof inner[6][0] === "number" ? inner[6][0] : void 0;
      const resetAt = resetEpochSec !== void 0 && Number.isFinite(resetEpochSec) && resetEpochSec > 1e9 ? new Date(resetEpochSec * 1e3).toISOString() : void 0;
      return {
        credits: Math.floor(rawBalance),
        resetAt
      };
    } catch {
      return null;
    }
  }

  // src/background/swPreflightCache.ts
  var BATCH_ROUTE_COOLDOWN_MS = 10 * 60 * 1e3;
  var batchRouteDownUntil = 0;
  function batchRouteAllowed(now = Date.now()) {
    return now >= batchRouteDownUntil;
  }
  function noteBatchRouteUnavailable(now = Date.now()) {
    batchRouteDownUntil = now + BATCH_ROUTE_COOLDOWN_MS;
  }
  var MODEL_PROOF_TTL_MS = 2e4;
  var modelProof = null;
  function rememberModelProof(proof) {
    modelProof = proof;
  }
  function hasFreshModelProof(tabId, model2, url, now = Date.now()) {
    return Boolean(modelProof) && modelProof.tabId === tabId && modelProof.model === model2 && modelProof.url === url && now - modelProof.at < MODEL_PROOF_TTL_MS;
  }
  function clearModelProof() {
    modelProof = null;
  }

  // src/background/swFlowPageSignals.ts
  function isFlowRecaptchaTimeoutException(params, sinceMs) {
    const p = params ?? {};
    if (typeof p.timestamp === "number" && p.timestamp < sinceMs) return false;
    const details = p.exceptionDetails ?? {};
    const text = `${details.text ?? ""} ${details.exception?.description ?? ""}`;
    const where = `${details.url ?? ""} ${details.exception?.description ?? ""}`;
    return /timed out/i.test(text) && /recaptcha/i.test(where);
  }

  // src/background/swFlowTabWatchdog.ts
  var FLOW_TAB_WATCH_INTERVAL_MS = 5e3;
  var FLOW_TAB_PING_TIMEOUT_MS = 8e3;
  var FLOW_TAB_MAX_BAD_SAMPLES = 3;
  function classifyFlowTabHealth(tab, badSamples) {
    if (!tab) return "REMOVED";
    if (tab.discarded) return "DISCARDED";
    if (tab.status === "unloaded") return badSamples >= FLOW_TAB_MAX_BAD_SAMPLES ? "CRASHED" : "SUSPECT";
    if (badSamples >= FLOW_TAB_MAX_BAD_SAMPLES) return "UNRESPONSIVE";
    return badSamples > 0 ? "SUSPECT" : "OK";
  }
  var LOST_COPY = {
    REMOVED: "Tab Google Flow \u0111\xE3 b\u1ECB \u0111\xF3ng trong l\xFAc \u0111ang t\u1EA1o media.",
    DISCARDED: "Chrome \u0111\xE3 t\u1EA1m ng\u01B0ng (discard) tab Google Flow trong l\xFAc \u0111ang t\u1EA1o media.",
    CRASHED: "Tab Google Flow b\u1ECB treo ho\u1EB7c \u0111\xE3 d\u1EEBng t\u1EA3i (trang tr\u1EAFng) trong l\xFAc \u0111ang t\u1EA1o media.",
    UNRESPONSIVE: "Tab Google Flow kh\xF4ng c\xF2n ph\u1EA3n h\u1ED3i trong l\xFAc \u0111ang t\u1EA1o media."
  };
  function flowTabLostMessage(kind) {
    return `FLOW_TAB_LOST[${kind}]: ${LOST_COPY[kind]} Media c\xF3 th\u1EC3 v\u1EABn \u0111ang \u0111\u01B0\u1EE3c t\u1EA1o trong Flow \u2014 h\xE3y t\u1EA3i l\u1EA1i tab Flow, ki\u1EC3m tra k\u1EBFt qu\u1EA3 r\u1ED3i b\u1EA5m Th\u1EED l\u1EA1i.`;
  }
  function flowTabLostError(kind) {
    const error = new Error(flowTabLostMessage(kind));
    error.code = "FLOW_TAB_LOST";
    error.retryable = true;
    return error;
  }
  function watchFlowTab(tabId, deps) {
    let stopped = false;
    let bad = 0;
    let timer;
    let reject;
    const lost = new Promise((_resolve, rej) => {
      reject = rej;
    });
    lost.catch(() => void 0);
    const intervalMs = deps.intervalMs ?? FLOW_TAB_WATCH_INTERVAL_MS;
    const pingTimeoutMs = deps.pingTimeoutMs ?? FLOW_TAB_PING_TIMEOUT_MS;
    const fail = (kind) => {
      if (stopped) return;
      stop();
      reject(flowTabLostError(kind));
    };
    const onRemoved = (removedId) => {
      if (removedId === tabId) fail("REMOVED");
    };
    const timedPing = async () => {
      let t;
      try {
        return await Promise.race([
          deps.ping(tabId).then(Boolean).catch(() => false),
          new Promise((resolve) => {
            t = setTimeout(() => resolve(false), pingTimeoutMs);
          })
        ]);
      } finally {
        if (t) clearTimeout(t);
      }
    };
    const tick = async () => {
      if (stopped) return;
      const tab = await deps.getTab(tabId).catch(() => void 0);
      let sampleBad = !tab || tab.discarded || tab.status === "unloaded";
      if (!sampleBad && tab?.status !== "loading") sampleBad = !await timedPing();
      if (stopped) return;
      bad = sampleBad ? bad + 1 : 0;
      const health = classifyFlowTabHealth(tab, bad);
      if (health !== "OK" && health !== "SUSPECT") {
        fail(health);
        return;
      }
      timer = setTimeout(() => {
        void tick();
      }, intervalMs);
    };
    function stop() {
      if (stopped) return;
      stopped = true;
      if (timer) clearTimeout(timer);
      deps.removeRemovedListener?.(onRemoved);
    }
    deps.addRemovedListener?.(onRemoved);
    timer = setTimeout(() => {
      void tick();
    }, intervalMs);
    return { lost, stop };
  }

  // src/background/swSessionExpiry.ts
  var SESSION_RECHECK_DELAY_MS = 1500;
  function sessionExpiryVerdict(input) {
    if (input.discarded || input.tabStatus !== "complete") return "CHECKING";
    return input.confirmations >= 2 ? "SESSION_EXPIRED" : "RECHECK";
  }

  // src/shared/extendModelPolicy.ts
  var EXTEND_DEFAULT_MODEL_LABEL = "Veo 3.1 - Lite";
  function isLiteChip(chip) {
    return composerChipMatchesRequestedModel(chip, EXTEND_DEFAULT_MODEL_LABEL) || composerChipMatchesRequestedModel(chip, `${EXTEND_DEFAULT_MODEL_LABEL} [Lower Priority]`);
  }
  function resolveExtendModelCommit(input) {
    const requested = input.requested.trim();
    const chip = (input.chip ?? "").trim();
    if (chip && composerChipMatchesRequestedModel(chip, requested)) {
      return { ok: true, model: requested, substituted: false };
    }
    const offered = input.options.some((option) => flowModelOptionMatchesRequested(option, requested));
    if (!offered && chip && isLiteChip(chip)) {
      return { ok: true, model: chip.replace(/\s+/g, " "), substituted: true };
    }
    if (offered) {
      return {
        ok: false,
        message: `EXTEND_MODEL_MISMATCH: Flow kh\xF4ng chuy\u1EC3n \u0111\u01B0\u1EE3c sang m\xF4 h\xECnh "${requested}" khi M\u1EDF r\u1ED9ng video (\u0111ang ch\u1ECDn: "${chip || "kh\xF4ng r\xF5"}"). FlowGraph ch\u01B0a g\u1EEDi y\xEAu c\u1EA7u (kh\xF4ng t\u1ED1n credit). H\xE3y b\u1EA5m Th\u1EED l\u1EA1i.`
      };
    }
    return {
      ok: false,
      message: `EXTEND_MODEL_MISMATCH: Flow ch\u1EC9 h\u1ED7 tr\u1EE3 "${EXTEND_DEFAULT_MODEL_LABEL}" khi M\u1EDF r\u1ED9ng video, kh\xF4ng c\xF3 "${requested}" (\u0111ang ch\u1ECDn: "${chip || "kh\xF4ng r\xF5"}"). H\xE3y ch\u1ECDn "${EXTEND_DEFAULT_MODEL_LABEL}" tr\xEAn node Extend r\u1ED3i b\u1EA5m Th\u1EED l\u1EA1i.`
    };
  }

  // src/background/flowExtendMode.ts
  var EXTEND_CHIP_SELECTOR = [
    'button[aria-label="Tho\xE1t kh\u1ECFi ch\u1EBF \u0111\u1ED9 m\u1EDF r\u1ED9ng"]',
    'button[aria-label="Exit extend mode"]',
    'button[class*="extend-mode"]'
  ].join(", ");
  var EXTEND_CHIP_TEXT_EXPRESSION = `(() => {
  const clean = (v) => (v || '').replace(/\\s+/g, ' ').trim();
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const direct = [...document.querySelectorAll(${JSON.stringify(EXTEND_CHIP_SELECTOR)})].find(visible);
  if (direct) return clean(direct.innerText);
  const byText = [...document.querySelectorAll('button')].find((b) => visible(b)
    && /^(M\u1EDF r\u1ED9ng|K\xE9o d\xE0i|Extend)\\b/i.test(clean(b.innerText)) && /close$/.test(clean(b.innerText))
    && !b.closest('[role="menu"], .cdk-overlay-pane'));
  return byText ? clean(byText.innerText) : '';
})()`;
  var EXTEND_ENGAGE_EXPRESSION = `(async () => {
  const clean = (v) => (v || '').replace(/\\s+/g, ' ').trim();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const chipText = () => ${EXTEND_CHIP_TEXT_EXPRESSION};
  const already = chipText();
  if (already) return { ok: true, stage: 'already', chip: already };
  const isAdd = (b) => {
    if (b.closest('[role="menu"], .cdk-overlay-pane')) return false;
    const aria = (b.getAttribute('aria-label') || '').trim();
    const icon = clean(b.querySelector('mat-icon, i')?.textContent || '');
    return aria === 'Th\xEAm \u0111o\u1EA1n video' || aria === 'Add clip' || clean(b.innerText) === 'add_2' || icon === 'add_2';
  };
  let add;
  for (let i = 0; i < 40 && !add; i += 1) {
    add = [...document.querySelectorAll('button')].find(isAdd);
    if (!add) await sleep(250);
  }
  if (!add) return { ok: false, stage: 'no-add-button', chip: '' };
  const findItem = () => {
    const tagged = document.querySelector('flow-menu-item.extend-clip-option button, flow-menu-item.extend-clip-option [role="menuitem"]');
    if (tagged) return tagged;
    return [...document.querySelectorAll('[role="menu"] [role="menuitem"], [role="menu"] button')]
      .find((b) => /^(keyboard_double_arrow_right\\s*)?(M\u1EDF r\u1ED9ng|K\xE9o d\xE0i|Extend)\\b/i.test(clean(b.innerText))) || null;
  };
  let item = findItem();
  for (let open = 0; open < 3 && !item; open += 1) {
    add.click();
    for (let i = 0; i < 12 && !item; i += 1) { await sleep(150); item = findItem(); }
  }
  if (!item) return { ok: false, stage: 'no-extend-item', chip: '' };
  const itemText = clean(item.innerText).replace(/^keyboard_double_arrow_right\\s*/, '');
  const ir = item.getBoundingClientRect();
  const itemRect = ir.width > 0 && ir.height > 0 ? { x: ir.left + ir.width / 2, y: ir.top + ir.height / 2 } : null;
  item.click();
  for (let i = 0; i < 20; i += 1) {
    const chip = chipText();
    if (chip) return { ok: true, stage: 'engaged', chip, item: itemText };
    await sleep(150);
  }
  return { ok: false, stage: 'chip-not-visible', chip: '', item: itemText, itemRect };
})()`;
  function extendChipModelLabel(chipText) {
    const match = String(chipText ?? "").match(/\(([^)]+)\)/);
    return match ? match[1].replace(/\s+/g, " ").trim() : "";
  }
  function isExtendForwardPayload(payload) {
    return payload.kind === "extend" && (payload.mode ?? "Extend Forward") === "Extend Forward" && Boolean(payload.videoInput?.mediaId);
  }
  function extendModeAllowsWrite(field) {
    return field === "prompt";
  }
  var FLOW_EXTEND_RPC = "fZytfe";
  function extendSubmitUsedWrongRpc(rpc) {
    const id = String(rpc ?? "").trim();
    return Boolean(id) && id !== FLOW_EXTEND_RPC;
  }

  // src/background/flowStartFrameBind.ts
  var START_FRAME_TILE_READY_TIMEOUT_MS = 2e4;
  var START_FRAME_BIND_VERIFY_TIMEOUT_MS = 9e3;
  var START_FRAME_BIND_ATTEMPTS = 2;
  var FLOW_EXACT_TILE_READY_SRC = `function (mediaId) {
  if (!mediaId) return { ready: false, reason: 'no-media-id' };
  var nodes = Array.prototype.slice.call(document.querySelectorAll('img, video, [data-media-id]'));
  var exact = nodes.filter(function (el) {
    var direct = String((el.getAttribute && el.getAttribute('data-media-id')) || '');
    var src = String(el.currentSrc || el.src || (el.getAttribute && el.getAttribute('src')) || '');
    return direct === mediaId || src.indexOf(mediaId) >= 0;
  });
  if (exact.length === 0) {
    var anyTile = document.querySelector('flow-grid-tile-container');
    var node = anyTile && anyTile.parentElement;
    while (node && node !== document.body) {
      if (node.scrollHeight > node.clientHeight + 4 && node.scrollTop > 0) node.scrollTop = 0;
      node = node.parentElement;
    }
    return { ready: false, reason: 'exact-tile-absent' };
  }
  for (var i = 0; i < exact.length; i += 1) {
    var el = exact[i];
    var media = /^(IMG|VIDEO)$/.test(el.tagName) ? el : el.querySelector('img, video');
    if (!media) continue;
    var r = media.getBoundingClientRect();
    if (r.width < 40 || r.height < 40) continue;
    if (media.tagName === 'IMG' && !(media.complete && media.naturalWidth > 0)) continue;
    return { ready: true };
  }
  return { ready: false, reason: 'exact-tile-not-loaded' };
}`;
  async function pollUntil(probe, options) {
    const now = options.now ?? Date.now;
    const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    const interval = options.intervalMs ?? 300;
    const deadline = now() + options.timeoutMs;
    for (; ; ) {
      if (await probe()) return true;
      if (now() >= deadline) return false;
      await sleep(interval);
    }
  }

  // src/background/flowFrameBinding.ts
  var FLOW_FRAME_BINDING_SRC = `function (mediaId, expectedProjectId, slot) {
  slot = slot || 'start';
  if (!mediaId || typeof mediaId !== 'string') return { ok: false, reason: 'missing-media-id' };
  
  var projectMatch = location.pathname.match(/\\/project\\/([^/]+)(?:\\/|$)/);
  if (!expectedProjectId || !projectMatch || projectMatch[1] !== expectedProjectId) {
    return { ok: false, reason: 'project-mismatch' };
  }

  var promptBoxes = Array.prototype.slice.call(document.querySelectorAll('flow-prompt-box'));
  if (promptBoxes.length !== 1) {
    return { ok: false, reason: promptBoxes.length === 0 ? 'no-prompt-box' : 'ambiguous-prompt-boxes' };
  }
  var promptBox = promptBoxes[0];

  var swapButtons = Array.prototype.slice.call(promptBox.querySelectorAll('button')).filter(function (b) {
    return Array.prototype.slice.call(b.querySelectorAll('i, mat-icon, span, .google-symbols')).some(function (icon) {
      return (icon.textContent || '').trim() === 'swap_horiz';
    });
  });
  if (swapButtons.length !== 1) {
    return { ok: false, reason: 'swap-button-not-found' };
  }
  var swap = swapButtons[0];
  var slotRoot = slot === 'end' ? swap.nextElementSibling : swap.previousElementSibling;
  if (!slotRoot) {
    return { ok: false, reason: 'slot-root-not-found' };
  }

  var slotImgs = Array.prototype.slice.call(slotRoot.querySelectorAll('img'));
  if (slotImgs.length !== 1) {
    return { ok: false, reason: slotImgs.length === 0 ? 'slot-empty' : 'slot-multiple-images' };
  }
  var img = slotImgs[0];
  var src = String(img.currentSrc || img.src || img.getAttribute('src') || '');

  var parseSource = function (value) {
    try {
      var url = new URL(value, location.href);
      return url.protocol === 'https:' && (url.hostname === 'flow-content.google' || url.hostname === 'flow.google.com') ? url : null;
    } catch (_) { return null; }
  };
  var parsed = parseSource(src);
  if (!parsed) return { ok: false, reason: 'unsupported-source' };
  var directId = img.getAttribute('data-media-id');
  if (directId && directId !== mediaId) return { ok: false, reason: 'conflicting-media-id' };
  if (parsed.pathname === '/image/' + mediaId) return { ok: true };

  // Compare the complete proxy path, never a token prefix or query value.
  if (!/^\\/asb\\/[A-Za-z0-9_-]+$/.test(parsed.pathname)) {
    return { ok: false, reason: 'no-asb-or-direct-match' };
  }

  var allTiles = Array.prototype.slice.call(document.querySelectorAll('[data-media-id]'));
  var matchingSources = allTiles.filter(function (tile) {
    var tileMedia = /^(IMG|VIDEO)$/.test(tile.tagName) ? [tile] : Array.prototype.slice.call(tile.querySelectorAll('img, video'));
    if (promptBox.contains(tile)) return false;
    return tileMedia.some(function (m) {
      var mSrc = parseSource(String(m.currentSrc || m.src || m.getAttribute('src') || ''));
      return mSrc && mSrc.origin === parsed.origin && mSrc.pathname === parsed.pathname;
    });
  });

  if (matchingSources.length === 1 && matchingSources[0].getAttribute('data-media-id') === mediaId) {
    return { ok: true };
  }

  return { ok: false, reason: matchingSources.length === 0 ? 'source-tile-missing' : 'source-identity-ambiguous' };
}`;

  // src/background/flowFailureClassifier.ts
  var FLOW_RETRY_DELAYS_MS = [1e4, 3e4];
  var POLICY_RE = /vi phạm|chính sách|policy|policies|unsafe|safety|nội dung (?:bị chặn|nhạy cảm|không phù hợp)|prominent people|người nổi tiếng|PUBLIC_ERROR_(?:[A-Z_]*(?:UNSAFE|SAFETY|POLICY|PROMINENT|MINOR|CHILD|SEXUAL|VIOLEN)[A-Z_]*)/i;
  var QUOTA_RE = /hạn mức|quota|rate.?limit|RESOURCE_EXHAUSTED|\bhttp429\b|\b429\b|hết lượt|not enough credits|hết credit|credits? (?:exhausted|remaining: 0)|too many requests|thử lại sau ít phút|PUBLIC_ERROR_[A-Z_]*(?:QUOTA|LIMIT|CREDIT)[A-Z_]*/i;
  var SESSION_RE = /recaptcha|captcha|đăng nhập|sign.?in|session|UNAUTHENTICATED|PERMISSION_DENIED|\bhttp40[13]\b|xác minh|verify you are human|UNUSUAL_ACTIVITY/i;
  var TIMEOUT_RE = /DEADLINE_EXCEEDED|timed? ?out|timeout|hết thời gian|quá thời gian/i;
  var TRANSIENT_RE = /không thành công|không tạo được|failed|something went wrong|đã xảy ra lỗi|có lỗi xảy ra|\bINTERNAL\b|\bUNAVAILABLE\b|\bhttp5\d\d\b/i;
  function classifyFlowFailure(text, code) {
    const combined = `${code ?? ""} ${text ?? ""}`;
    if (POLICY_RE.test(combined)) return "POLICY";
    if (QUOTA_RE.test(combined)) return "QUOTA";
    if (SESSION_RE.test(combined)) return "SESSION";
    if (TIMEOUT_RE.test(combined)) return "TIMEOUT";
    if (TRANSIENT_RE.test(combined)) return "TRANSIENT";
    return "UNKNOWN";
  }
  var CODE_RE = /\b(PUBLIC_ERROR_[A-Z0-9_]+|RESOURCE_EXHAUSTED|PERMISSION_DENIED|UNAUTHENTICATED|DEADLINE_EXCEEDED|INVALID_ARGUMENT|FAILED_PRECONDITION|UNAVAILABLE)\b/;
  function extractFlowErrorCode(body) {
    if (!body) return void 0;
    const match = CODE_RE.exec(body);
    return match ? match[1] : void 0;
  }
  function planFlowFailureResponse(kind, retriesUsed) {
    if (kind !== "TRANSIENT") return { action: "FAIL" };
    const delayMs = FLOW_RETRY_DELAYS_MS[retriesUsed];
    return delayMs === void 0 ? { action: "FAIL" } : { action: "RETRY", delayMs };
  }
  function formatFlowFailureMessage(details) {
    const raw = details.raw.replace(/\s+/g, " ").replace(/"/g, "'").trim().slice(0, 240);
    return `FLOW_GENERATION_FAILED[${details.kind}]: Google Flow did not create this media. raw="${raw}"${details.code ? ` code=${details.code}` : ""} retries=${details.retries}${details.trace ? ` Trace ${details.trace}` : ""}`;
  }

  // src/background/swSyncTypes.ts
  var SYNC_WRITE_TYPES = /* @__PURE__ */ new Set([
    "FLOWGRAPH_SYNC_SET_PROMPT",
    "FLOWGRAPH_SYNC_SET_MODE",
    "FLOWGRAPH_SYNC_SET_MODEL",
    "FLOWGRAPH_SYNC_SET_ASPECT_RATIO",
    "FLOWGRAPH_SYNC_SET_BATCH",
    "FLOWGRAPH_SYNC_SET_BATCH_COUNT",
    "FLOWGRAPH_SYNC_SET_DURATION",
    "FLOWGRAPH_SYNC_SET_SEED",
    "FLOWGRAPH_SYNC_SET_RESOLUTION",
    "FLOWGRAPH_SYNC_BIND_MEDIA",
    "FLOWGRAPH_SYNC_START_FRAME",
    "FLOWGRAPH_SYNC_END_FRAME",
    "FLOWGRAPH_SYNC_REFERENCE_MEDIA",
    "FLOWGRAPH_SYNC_GENERATE",
    "FLOWGRAPH_SYNC_CANCEL"
  ]);
  var SYNC_RELAY_TYPES = /* @__PURE__ */ new Set(["FLOWGRAPH_SYNC_EVENT", "FLOWGRAPH_SYNC_STATE"]);
  var SYNC_FOREGROUND_TYPES = /* @__PURE__ */ new Set([]);
  function isSyncRelayMessage(message) {
    const type = message?.type;
    return typeof type === "string" && (SYNC_WRITE_TYPES.has(type) || SYNC_RELAY_TYPES.has(type));
  }

  // src/background/swFocusTelemetry.ts
  var FOCUS_TELEMETRY_REQUEST_TYPES = /* @__PURE__ */ new Set([
    "FLOWGRAPH_PROJECT_SELECT",
    "FLOWGRAPH_MEDIA_UPLOAD",
    "FLOWGRAPH_MEDIA_STATUS",
    "FLOWGRAPH_MEDIA_DOWNLOAD",
    "FLOWGRAPH_GENERATE"
  ]);
  var activeProviderFocusActivities = /* @__PURE__ */ new Map();
  async function withProviderFocusTelemetry(findFlowTab2, action, requestId, sender, task) {
    const provider = await findFlowTab2().catch(() => void 0);
    const sourceTab = sender.tab;
    const activity = {
      id: crypto.randomUUID(),
      action,
      requestId,
      startedAt: Date.now(),
      sourceTabId: sourceTab?.id,
      sourceWindowId: sourceTab?.windowId,
      sourceUrl: sourceTab?.url,
      providerTabId: provider?.id,
      providerWindowId: provider?.windowId,
      reported: false
    };
    activeProviderFocusActivities.set(activity.id, activity);
    try {
      return await task();
    } finally {
      activeProviderFocusActivities.delete(activity.id);
    }
  }
  async function emitFocusTelemetry(activity, activatedTabId) {
    const durationMs = Math.max(0, Date.now() - activity.startedAt);
    const payload = {
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      code: "SUSPECTED_FOCUS_STEAL",
      action: activity.action,
      requestId: activity.requestId,
      durationMs,
      fromTabId: activity.sourceTabId,
      toTabId: activatedTabId,
      providerTabId: activity.providerTabId,
      windowId: activity.providerWindowId ?? activity.sourceWindowId,
      message: `Google Flow became the active tab while automatic provider action "${activity.action}" was running.`
    };
    console.warn("[FlowGraph Focus Telemetry]", payload);
    await chrome.runtime.sendMessage({
      type: "FLOWGRAPH_FOCUS_TELEMETRY",
      requestId: `sw:focus:${activity.id}`,
      payload
    }).catch(() => {
    });
  }
  function installFocusTelemetryListener() {
    chrome.tabs.onActivated.addListener((activeInfo) => {
      for (const activity of activeProviderFocusActivities.values()) {
        if (activity.reported) continue;
        if (activity.providerTabId === void 0 || activeInfo.tabId !== activity.providerTabId) continue;
        if (activity.sourceTabId === void 0 || activity.sourceTabId === activeInfo.tabId) continue;
        if (activity.sourceWindowId !== void 0 && activity.providerWindowId !== void 0 && activity.sourceWindowId !== activity.providerWindowId) continue;
        activity.reported = true;
        void emitFocusTelemetry(activity, activeInfo.tabId);
      }
    });
  }

  // src/background/swProviderClient.ts
  function providerError(status, body) {
    const code = String(body?.error?.code ?? "");
    const message = String(body?.error?.message ?? `${status}`);
    const combined = `${code} ${message}`;
    if (combined.includes("PUBLIC_ERROR_UNUSUAL_ACTIVITY")) {
      const err = bridgeError("PROVIDER_ERROR", message || code, false);
      err.reason = "PUBLIC_ERROR_UNUSUAL_ACTIVITY";
      return err;
    }
    if (combined.includes("reCAPTCHA")) {
      return bridgeError("CAPTCHA_REQUIRED", message || "reCAPTCHA evaluation failed", true);
    }
    if (status === 401) {
      flowSession.clearSession();
      return bridgeError("AUTH_EXPIRED", "Google Flow session expired. Refresh the Flow tab and retry.", true);
    }
    if (status === 403) {
      if (combined.includes("CREDIT") || combined.includes("QUOTA")) {
        return bridgeError("CREDIT_EXHAUSTED", message || code, false);
      }
      if (combined.startsWith("PUBLIC_ERROR_") || combined.includes("PERMISSION_DENIED")) {
        return bridgeError("PROVIDER_ERROR", message || code, false);
      }
    }
    if (combined.includes("INVALID_ARGUMENT") || combined.includes("Unknown name") || combined.includes("Unknown field")) {
      return bridgeError("INVALID_INPUT", message || code, false);
    }
    return bridgeError("PROVIDER_ERROR", message || `HTTP ${status}`, status >= 500);
  }
  async function aisandboxFetch(path, body, timeoutMs = REQUEST_TIMEOUT_MS) {
    await flowSession.ensureSession();
    const response = await timeoutable(
      fetch(`${AISANDBOX_BASE}/${path}`, {
        method: "POST",
        headers: flowSession.bearerHeaders(),
        body: JSON.stringify(body)
      }),
      timeoutMs
    );
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
    }
    if (!response.ok) throw providerError(response.status, json);
    return json;
  }
  async function fxApiPost(path, body) {
    await flowSession.ensureSession();
    const response = await timeoutable(
      fetch(`${FX_API_BASE}/${path}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      }),
      REQUEST_TIMEOUT_MS
    );
    const json = await response.json().catch(() => null);
    if (!response.ok && !json) throw providerError(response.status, json);
    return json;
  }
  async function recaptchaToken(projectId, action = "FLOW_GENERATE") {
    void projectId;
    const tab = await flowSession.findFlowTab();
    if (!tab || tab.id === void 0) throw bridgeError("NO_FLOW_TAB", "No Google Flow tab is open.", false);
    const results = await timeoutable(
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: "MAIN",
        args: [FLOW_SITEKEY, action],
        func: async (sitekey, actionName) => {
          const pageWindow = window;
          const execute = pageWindow.grecaptcha?.enterprise?.execute;
          if (!execute) {
            return { ok: false, message: "reCAPTCHA Enterprise widget is not ready on the Google Flow page." };
          }
          try {
            const token = await execute(sitekey, { action: actionName });
            return token ? { ok: true, token } : { ok: false, message: "reCAPTCHA returned an empty token." };
          } catch (error) {
            return { ok: false, message: error instanceof Error ? error.message : "reCAPTCHA execution failed" };
          }
        }
      }),
      2e4
    );
    const reply = results?.[0]?.result;
    if (!reply?.ok || !reply.token) {
      throw bridgeError("CAPTCHA_REQUIRED", reply?.message ?? "reCAPTCHA token unavailable", true);
    }
    return reply.token;
  }

  // src/background/service-worker.ts
  installDiagnostics("service-worker");
  var EXTEND_ENGAGE_ATTEMPTS = 3;
  var activeGenerateNetworkListener;
  try {
    if (typeof chrome !== "undefined" && chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
      void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {
      });
    }
  } catch {
  }
  function isDebuggerSessionError(error) {
    const message = error instanceof Error ? error.message : String(error);
    return /not attached|Detached while handling|another debugger|already attached/i.test(message);
  }
  async function debuggerSendCommand(target, method, commandParams) {
    let lastError;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        return await chrome.debugger.sendCommand(target, method, commandParams);
      } catch (error) {
        lastError = error;
        if (!isDebuggerSessionError(error) || attempt === 3) throw error;
        try {
          await chrome.debugger.attach(target, "1.3");
        } catch (attachError) {
          const attachMsg = attachError instanceof Error ? attachError.message : String(attachError);
          if (!/already attached/i.test(attachMsg)) {
          }
        }
        await chrome.debugger.sendCommand(target, "Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => void 0);
        await new Promise((resolve) => setTimeout(resolve, 120 + attempt * 80));
      }
    }
    throw lastError;
  }
  async function cdpClickAt(target, x, y, holdMs = 80, requestId) {
    await debuggerSendCommand(target, "Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await debuggerSendCommand(target, "Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      buttons: 1,
      clickCount: 1
    });
    try {
      if (requestId !== void 0) {
        await waitWhileNotAborted(holdMs, requestId);
      } else {
        await new Promise((resolve) => setTimeout(resolve, holdMs));
      }
    } catch (error) {
      await debuggerSendCommand(target, "Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: -1,
        y: -1,
        button: "left",
        buttons: 1
      }).catch(() => void 0);
      await debuggerSendCommand(target, "Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: -1,
        y: -1,
        button: "left",
        buttons: 0,
        clickCount: 1
      }).catch(() => void 0);
      throw error;
    }
    await debuggerSendCommand(target, "Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button: "left",
      buttons: 0,
      clickCount: 1
    });
  }
  var ensureSession = () => flowSession.ensureSession();
  var bearerHeaders = () => flowSession.bearerHeaders();
  var findFlowTab = (expectedProjectId) => flowSession.findFlowTab(expectedProjectId);
  var ensureFlowContentScript = (tabId) => flowSession.ensureFlowContentScript(tabId);
  var pingFlowTab = () => flowSession.pingFlowTab();
  var broadcastCurrentFlow = () => flowSession.broadcastCurrentFlow();
  var withProviderFocusTelemetry2 = (action, requestId, sender, task) => withProviderFocusTelemetry(findFlowTab, action, requestId, sender, task);
  installFocusTelemetryListener();
  async function generateApi(payload, requestId) {
    throwIfGenerationAborted(requestId);
    const token = await recaptchaToken(payload.projectId);
    throwIfGenerationAborted(requestId);
    const withToken = { ...payload, recaptchaToken: token };
    const body = buildRequestPayload(withToken);
    const json = await aisandboxFetch(endpointFor(payload), body);
    throwIfGenerationAborted(requestId);
    const media = json.media?.[0];
    if (!media?.name) throw bridgeError("MEDIA_FAILED", "Provider returned no media id", false);
    emitGenerateProgress(requestId, media.name);
    const imageFife = media.image?.generatedImage?.fifeUrl;
    const previewUrl = imageFife ? await resolveMediaUrl(media.name, "IMAGE").catch(() => imageFife) : void 0;
    const isImageOutput = payload.kind === "t2i" || payload.kind === "imageUpscale";
    return completeGenerate(requestId, {
      mediaId: media.name,
      type: isImageOutput ? "IMAGE" : "VIDEO",
      projectId: media.projectId ?? payload.projectId,
      workflowId: media.workflowId ?? json.workflows?.[0]?.name,
      previewUrl
    }, payload.projectId);
  }
  function emitGenerateProgress(requestId, mediaId) {
    if (!requestId || !mediaId) return;
    trackGenerationMedia(requestId, mediaId);
    try {
      void chrome.runtime.sendMessage({
        type: GENERATE_PROGRESS_TYPE,
        requestId,
        mediaId
      });
    } catch {
    }
  }
  async function completeGenerate(requestId, result, projectId) {
    emitGenerateProgress(requestId, result.mediaId);
    return finalizeGenerateAgainstAbort(requestId, result, (mediaId) => handleCancel({ projectId, mediaId }));
  }
  var flowBatch = createFlowBatchGenerate({
    findFlowTab,
    recaptchaToken,
    completeGenerate,
    emitGenerateProgress,
    cancelMedia: (projectId, mediaId) => handleCancel({ projectId, mediaId }),
    recordT2iBatchDiagnostic
  });
  async function resolveMediaUrl(mediaId, mediaType, expectedProjectId) {
    const tab = await findFlowTab(expectedProjectId);
    if (expectedProjectId && projectIdFromUrl(tab?.url ?? "") !== expectedProjectId) {
      throw bridgeError("PROJECT_MISMATCH", "Media source recovery must stay in the exact Flow project.", false);
    }
    if (!tab || tab.id === void 0) throw bridgeError("NO_FLOW_TAB", "No Google Flow tab is open.", false);
    if (mediaType === "VIDEO") {
      return timeoutable(
        resolveVideoUrlViaDebugger(tab.id, tab.url, mediaId),
        DOWNLOAD_RESOLVE_BUDGET_MS
      );
    }
    const results = await timeoutable(
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: "MAIN",
        args: [mediaId, expectedProjectId ?? projectIdFromUrl(tab.url ?? "")],
        func: async (id, projectId) => {
          if (!projectId || !location.pathname.startsWith(`/project/${projectId}/`) && location.pathname !== `/project/${projectId}`) return { ok: false };
          const el = document.querySelector(`[data-media-id="${id}"]`);
          if (el) {
            const img = el.tagName === "IMG" ? el : el.querySelector("img");
            const s = img ? img.currentSrc || img.getAttribute("src") : null;
            if (s) return { ok: true, url: s };
          }
          const editorImg = Array.from(document.querySelectorAll("img")).find((i) => {
            try {
              const url = new URL(i.currentSrc || i.src);
              return url.protocol === "https:" && url.hostname === "flow-content.google" && url.pathname === `/image/${id}`;
            } catch {
              return false;
            }
          });
          if (editorImg) {
            return { ok: true, url: editorImg.currentSrc || editorImg.src };
          }
          return { ok: false, message: "Could not find a same-origin /asb/ URL for this media on the Flow page." };
        }
      }),
      DOWNLOAD_TIMEOUT_MS
    );
    const reply = results?.[0]?.result;
    if (!reply?.ok || !reply.url) throw bridgeError("MEDIA_FAILED", reply?.message ?? "Could not resolve media url", false);
    return reply.url;
  }
  async function ensureInputReachable(target) {
    await chrome.debugger.sendCommand(target, "Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => void 0);
  }
  async function ensureFlowProjectComposerReady(tab, projectId, timeoutMs = 45e3) {
    if (tab.id === void 0) throw bridgeError("NO_FLOW_TAB", "No Google Flow tab is open.", false);
    const tabId = tab.id;
    const projectUrl = flowProjectUrlForTab(tab.url ?? "", projectId);
    let current = tab;
    if ((current.url ?? "").includes("/edit/")) {
      current = await chrome.tabs.update(tabId, { url: projectUrl });
    }
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      current = await chrome.tabs.get(tabId);
      const liveProjectId = projectIdFromUrl(current.url ?? "");
      if (liveProjectId && liveProjectId !== projectId) {
        throw bridgeError(
          "PROJECT_MISMATCH",
          `Flow tab project ${liveProjectId} does not match generation project ${projectId}.`,
          false
        );
      }
      if ((current.url ?? "").includes(`/project/${projectId}`) && !(current.url ?? "").includes("/edit/")) {
        const ready = await chrome.scripting.executeScript({
          target: { tabId },
          world: "MAIN",
          func: () => {
            const editor = document.querySelector('[data-slate-editor="true"][contenteditable="true"]') || document.querySelector('.ProseMirror[contenteditable="true"]') || document.querySelector('[role="textbox"][contenteditable="true"]');
            const settings = document.querySelector("button.settings-trigger-button") || Array.from(document.querySelectorAll("button")).find((button) => {
              const aria = (button.getAttribute("aria-label") || "").toLowerCase();
              return button.getAttribute("aria-haspopup") === "menu" && (aria.includes("settings") || aria.includes("c\xE0i \u0111\u1EB7t") || /video|image/i.test(button.textContent || ""));
            });
            return Boolean(editor && settings);
          }
        }).then((results) => Boolean(results?.[0]?.result)).catch(() => false);
        if (ready) return current;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw bridgeError(
      "UI_NOT_READY",
      "Google Flow project composer did not become ready after leaving the media editor.",
      true
    );
  }
  var flowVideoResolveTail = Promise.resolve();
  async function resolveVideoUrlViaDebugger(tabId, galleryUrl, mediaId, downloadToDisk = false, captureForStitch = false, upscaleResolution) {
    const previous = flowVideoResolveTail;
    let release;
    const next = new Promise((resolve) => {
      release = resolve;
    });
    flowVideoResolveTail = previous.then(() => next, () => next);
    await previous.catch(() => void 0);
    try {
      return await resolveVideoUrlViaDebuggerExclusive(tabId, galleryUrl, mediaId, downloadToDisk, captureForStitch, upscaleResolution);
    } finally {
      release();
    }
  }
  async function resolveVideoUrlViaDebuggerExclusive(tabId, galleryUrl, mediaId, downloadToDisk = false, captureForStitch = false, upscaleResolution) {
    const target = { tabId };
    let attachedHere = false;
    let projectUrl = "";
    try {
      await chrome.debugger.attach(target, "1.3");
      attachedHere = true;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (!/already attached/i.test(msg)) {
        throw bridgeError("MEDIA_FAILED", `Could not attach debugger to resolve video: ${msg}`, false);
      }
    }
    try {
      await ensureInputReachable(target);
      const evalOnPage = async (expression) => {
        try {
          const res = await debuggerSendCommand(target, "Runtime.evaluate", {
            expression,
            returnByValue: true,
            awaitPromise: true
          });
          return res?.result?.value;
        } catch {
          return void 0;
        }
      };
      const clickAt = (x, y) => cdpClickAt(target, x, y);
      const exactProjectId = projectIdFromUrl(galleryUrl ?? "");
      if (!exactProjectId || !/^[0-9a-f-]{36}$/i.test(mediaId)) {
        throw bridgeError("PROJECT_MISMATCH", "Cannot resolve video from an unknown Flow project or media ID.", false);
      }
      projectUrl = flowProjectUrlForTab(galleryUrl ?? "", exactProjectId);
      const editUrl = `${projectUrl}/edit/${mediaId}`;
      const downloadBtnXY = () => evalOnPage(
        `(()=>{if(!location.pathname.endsWith(${JSON.stringify("/edit/" + mediaId)}))return null;const visible=[...document.querySelectorAll('button')].filter(b=>{const r=b.getBoundingClientRect();return r.width>2&&r.height>2&&!b.disabled});const icon=b=>(b.querySelector('mat-icon,i,.google-symbols')?.textContent||'').trim();const exact=visible.find(b=>b.getAttribute('aria-label')==='Download media');const b=${captureForStitch}?exact:(exact||visible.find(b=>b.getAttribute('aria-label')==='Download')||visible.find(b=>icon(b)==='download')||visible.find(b=>icon(b)==='more_vert'));if(!b)return null;const r=b.getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`
      );
      const waitForButton = async (ms) => {
        const deadline = Date.now() + ms;
        for (; ; ) {
          const found = await downloadBtnXY();
          if (found) return found;
          if (Date.now() > deadline) return null;
          await new Promise((r) => setTimeout(r, 500));
        }
      };
      const here = await evalOnPage("location.href");
      if (editUrl && !(here || "").includes(`/edit/${mediaId}`)) {
        if (captureForStitch) {
          await chrome.tabs.update(tabId, { url: editUrl });
        } else {
          await debuggerSendCommand(target, "Page.navigate", { url: editUrl }).catch(() => {
          });
        }
        await waitForButton(2e4);
      }
      if (captureForStitch && !await waitForButton(2e4)) {
        throw bridgeError("UI_NOT_READY", "Exact media-editor Download media control was not ready.", false);
      }
      if (captureForStitch) {
        const installed2 = await chrome.scripting.executeScript({
          target: { tabId },
          world: "MAIN",
          args: [mediaId],
          func: (id) => {
            if (!location.pathname.endsWith("/edit/" + id)) return false;
            const host = window;
            const prior = host.__fgStitchCapture;
            if (prior) {
              URL.createObjectURL = prior.original;
              URL.revokeObjectURL = prior.originalRevoke;
              HTMLAnchorElement.prototype.click = prior.originalAnchorClick;
              delete host.__fgStitchCapture;
            }
            const state = {
              id,
              original: URL.createObjectURL,
              originalRevoke: URL.revokeObjectURL,
              originalAnchorClick: HTMLAnchorElement.prototype.click,
              blobs: [],
              pending: [],
              urls: /* @__PURE__ */ new Set()
            };
            const capture = (blob) => {
              if (blob.size >= 1e3 && blob.size <= 24 * 1024 * 1024 && !state.blobs.includes(blob)) state.blobs.push(blob);
            };
            const captureUrl = (href) => {
              if (!href.startsWith("blob:https://flow.google.com/") || state.urls.has(href)) return;
              state.urls.add(href);
              const pending = fetch(href).then((res) => {
                if (!res.ok) throw new Error("blob response");
                return res.blob();
              }).then(capture).catch(() => void 0);
              state.pending.push(pending);
            };
            URL.createObjectURL = function(object) {
              const url = state.original.call(URL, object);
              if (object instanceof Blob) {
                capture(object);
                state.urls.add(url);
              }
              return url;
            };
            URL.revokeObjectURL = function(url) {
              captureUrl(url);
              return state.originalRevoke.call(URL, url);
            };
            HTMLAnchorElement.prototype.click = function() {
              if (this.download && this.href.startsWith("blob:")) captureUrl(this.href);
              return state.originalAnchorClick.call(this);
            };
            host.__fgStitchCapture = state;
            return true;
          }
        });
        if (installed2?.[0]?.result !== true) {
          throw bridgeError("MEDIA_FAILED", "Cannot install exact-video capture in the requested Flow editor.", false);
        }
      }
      let signedUrl = "";
      const downloadsBefore = downloadToDisk || captureForStitch ? new Set((await chrome.downloads.search({ limit: 50, orderBy: ["-startTime"] })).map((item) => item.id)) : /* @__PURE__ */ new Set();
      const checkExactUiDownload = async () => {
        if (!downloadToDisk && !captureForStitch) return void 0;
        if (captureForStitch) {
          const result = await chrome.scripting.executeScript({
            target: { tabId },
            world: "MAIN",
            args: [mediaId],
            func: async (id) => {
              const state = window.__fgStitchCapture;
              if (!state || state.id !== id || !location.pathname.endsWith("/edit/" + id)) {
                return { error: "Exact editor identity changed during video capture" };
              }
              if (!state.blobs.length) {
                if (state.pending.length) await Promise.race([
                  Promise.allSettled(state.pending),
                  new Promise((resolve) => setTimeout(resolve, 250))
                ]);
                if (!state.blobs.length) return { pending: true };
              }
              const valid = [];
              for (const blob2 of state.blobs) {
                if (blob2.size < 1e3 || blob2.size > 24 * 1024 * 1024) continue;
                const header = new Uint8Array(await blob2.slice(0, 12).arrayBuffer());
                if (header.length < 12 || header[4] !== 102 || header[5] !== 116 || header[6] !== 121 || header[7] !== 112) continue;
                valid.push({ blob: blob2, buffer: new Uint8Array(await blob2.arrayBuffer()) });
              }
              const unique = [];
              for (const candidate of valid) {
                if (!unique.some((existing) => existing.buffer.byteLength === candidate.buffer.byteLength && existing.buffer.every((b, i) => b === candidate.buffer[i]))) {
                  unique.push(candidate);
                }
              }
              if (!unique.length) return { pending: true };
              if (unique.length !== 1) return { error: "Ambiguous MP4 Blob count in exact editor" };
              const { blob, buffer } = unique[0];
              const chunks = [];
              for (let start = 0; start < buffer.length; start += 32768) {
                chunks.push(String.fromCharCode(...buffer.subarray(start, start + 32768)));
              }
              return { base64: btoa(chunks.join("")), bytes: blob.size };
            }
          });
          const captured = result?.[0]?.result;
          if (captured?.error) throw bridgeError("MEDIA_FAILED", captured.error, false);
          if (captured?.pending) return void 0;
          if (!captured?.base64 || !captured.bytes) return void 0;
          return "data:video/mp4;base64," + captured.base64;
        }
        const fresh = (await chrome.downloads.search({ limit: 50, orderBy: ["-startTime"] })).filter((item2) => !downloadsBefore.has(item2.id) && (item2.url || "").startsWith("blob:https://flow.google.com/") && item2.mime === "video/mp4");
        if (fresh.length > 1) {
          throw bridgeError("MEDIA_FAILED", "Several Flow downloads appeared during exact video recovery; refusing ambiguous attribution.", false);
        }
        const item = fresh[0];
        if (item?.state === "interrupted") throw bridgeError("MEDIA_FAILED", "Exact Flow video download was interrupted.", false);
        return item?.state === "complete" ? "download-id:" + item.id : void 0;
      };
      const isSignedVideo = (url) => /\/video\/[0-9a-f-]{20,}\?/i.test(url) && !/\.gif/i.test(url);
      const onDebuggerEvent = (source, method, params) => {
        if (captureForStitch || signedUrl || source.tabId !== tabId || method !== "Network.requestWillBeSent") return;
        const url = params?.request?.url ?? "";
        if (isSignedVideo(url)) signedUrl = url;
      };
      chrome.debugger.onEvent.addListener(onDebuggerEvent);
      const pausedCopy = (source, method, params) => {
        if (captureForStitch || source.tabId !== tabId || method !== "Fetch.requestPaused") return;
        const p = params;
        const requestId = p?.requestId;
        if (!requestId) return;
        const url = p?.request?.url ?? "";
        if (isSignedVideo(url)) signedUrl = url;
        void chrome.debugger.sendCommand(target, "Fetch.failRequest", { requestId, errorReason: "Aborted" }).catch(() => void 0);
      };
      chrome.debugger.onEvent.addListener(pausedCopy);
      const captureTrace = [];
      try {
        if (!downloadToDisk && !captureForStitch) {
          await debuggerSendCommand(target, "Network.enable").catch(() => {
          });
          await chrome.debugger.sendCommand(target, "Fetch.enable", {
            patterns: [{ urlPattern: "https://flow-content.google/video/*", requestStage: "Request" }]
          }).catch(() => {
          });
        }
        const openMenuAndPick = async () => {
          const exactPath = await evalOnPage("location.pathname");
          if (!exactPath?.endsWith("/edit/" + mediaId)) {
            captureTrace.push("wrong-editor-route");
            return false;
          }
          const btn = await downloadBtnXY();
          if (!btn) {
            captureTrace.push("download-button-missing");
            return false;
          }
          await clickAt(btn.x, btn.y);
          await new Promise((r) => setTimeout(r, 1200));
          if (captureForStitch) {
            const opened = await evalOnPage("Array.from(document.querySelectorAll('[role=menuitem]')).some(x=>{const r=x.getBoundingClientRect();return r.width>2&&r.height>2})");
            if (!opened) {
              const fallback = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", args: [mediaId], func: (id) => {
                if (!location.pathname.endsWith("/edit/" + id)) return false;
                if (Array.from(document.querySelectorAll("[role=menuitem]")).some((x) => {
                  const r = x.getBoundingClientRect();
                  return r.width > 2 && r.height > 2;
                })) return true;
                const bs = Array.from(document.querySelectorAll('button[aria-label="Download media"]')).filter((b) => !b.disabled && b.getBoundingClientRect().width > 2 && b.getBoundingClientRect().height > 2);
                if (bs.length !== 1) return false;
                bs[0].click();
                return true;
              } });
              captureTrace.push("open-dom:" + String(fallback?.[0]?.result === true));
            }
            const label = upscaleResolution ?? "720p";
            const expectUpscale = upscaleResolution === "1080p" || upscaleResolution === "4K";
            const expression = "(()=>{const label=" + JSON.stringify(label) + ";const upscale=" + JSON.stringify(expectUpscale) + ";const items=[...document.querySelectorAll('[role=menuitem]')];const matching=items.filter(x=>{const r=x.getBoundingClientRect();return r.width>2&&r.height>2&&(x.innerText||'').trim().toLowerCase().startsWith(label.toLowerCase())&&(upscale?/Upscaled|N\xE2ng c\u1EA5p/i:/Original size|K\xEDch th\u01B0\u1EDBc g\u1ED1c/i).test(x.innerText||'')});if(matching.length!==1)return null;const x=matching[0];if(x.hasAttribute('disabled')||x.getAttribute('aria-disabled')==='true')return {disabled:true};const r=x.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}})()";
            let item;
            for (let tries = 0; tries < 12; tries++) {
              item = await evalOnPage(expression);
              if (item) break;
              await new Promise((resolve) => setTimeout(resolve, 250));
            }
            if (item?.disabled) {
              throw bridgeError("USER_ACTION_REQUIRED", "Flow video upscale resolution is unavailable for this account.", false);
            }
            if (item?.x === void 0 || item?.y === void 0) {
              captureTrace.push(label + "-download-option-missing");
              return false;
            }
            const chosen = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", args: [mediaId, label, expectUpscale], func: (id, label2, upscale) => {
              if (!location.pathname.endsWith("/edit/" + id)) return false;
              const matches = Array.from(document.querySelectorAll("[role=menuitem]")).filter((x) => {
                const r = x.getBoundingClientRect();
                return r.width > 2 && r.height > 2 && (x.innerText || "").trim().toLowerCase().startsWith(label2.toLowerCase()) && (upscale ? /Upscaled|Nâng cấp/i : /Original size|Kích thước gốc/i).test(x.innerText || "") && !x.hasAttribute("disabled") && x.getAttribute("aria-disabled") !== "true";
              });
              if (matches.length !== 1) return false;
              matches[0].click();
              return true;
            } });
            if (chosen?.[0]?.result !== true) {
              captureTrace.push("exact-menu-selection-failed");
              return false;
            }
            captureTrace.push(label + "-download-dom-clicked");
            await new Promise((resolve) => setTimeout(resolve, 1200));
            captureTrace.push("post-action:awaiting-blob");
            return true;
          }
          for (let stage = 0; stage < 3; stage += 1) {
            const item = await evalOnPage(
              `(()=>{const its=[...document.querySelectorAll('mat-menu-item,[role="menuitem"]')].filter(x=>{const r=x.getBoundingClientRect();return r.width>2&&r.height>2&&!x.disabled&&x.getAttribute('aria-disabled')!=='true'});const original=its.find(x=>/\\b720p\\b/i.test(x.textContent||'')&&!/gif/i.test(x.textContent||''));const pick=original||its.find(x=>(x.querySelector('mat-icon,i,.google-symbols')?.textContent||'').trim()==='download');if(!pick)return null;const r=pick.getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),original:!!original}})()`
            );
            if (!item) return false;
            await clickAt(item.x, item.y);
            if (item.original) return true;
            await new Promise((r) => setTimeout(r, 400));
          }
          return false;
        };
        const maxAttempts = captureForStitch ? 1 : 3;
        for (let attempt = 0; attempt < maxAttempts && !signedUrl; attempt += 1) {
          const accepted = await openMenuAndPick();
          if (!accepted && captureForStitch) break;
          const maxPolls = captureForStitch ? 550 : 35;
          for (let k = 0; k < maxPolls && !signedUrl; k += 1) {
            await new Promise((r) => setTimeout(r, 160));
            signedUrl = await checkExactUiDownload() ?? signedUrl;
          }
          if (!signedUrl && editUrl && !captureForStitch) {
            await debuggerSendCommand(target, "Page.navigate", { url: editUrl }).catch(() => {
            });
            await waitForButton(15e3);
          }
        }
      } finally {
        chrome.debugger.onEvent.removeListener(onDebuggerEvent);
        chrome.debugger.onEvent.removeListener(pausedCopy);
        await debuggerSendCommand(target, "Fetch.disable").catch(() => {
        });
        await debuggerSendCommand(target, "Network.disable").catch(() => {
        });
      }
      if (signedUrl) return signedUrl;
      const recentDownloads = captureForStitch ? (await chrome.downloads.search({ limit: 6, orderBy: ["-startTime"] })).map((item) => ({
        fresh: !downloadsBefore.has(item.id),
        state: item.state,
        flowBlob: (item.url || "").startsWith("blob:https://flow.google.com/")
      })) : [];
      throw bridgeError("MEDIA_FAILED", captureForStitch ? "Exact clip capture did not get an accessible Flow blob: " + JSON.stringify(recentDownloads) + " menu:" + captureTrace.join("|") : downloadToDisk ? "Flow did not complete the exact 720p video download." : "Could not resolve a signed video URL for this media on the Flow page.", false);
    } finally {
      if (captureForStitch) {
        await chrome.scripting.executeScript({
          target: { tabId },
          world: "MAIN",
          func: () => {
            const host = window;
            if (host.__fgStitchCapture) {
              URL.createObjectURL = host.__fgStitchCapture.original;
              URL.revokeObjectURL = host.__fgStitchCapture.originalRevoke;
              HTMLAnchorElement.prototype.click = host.__fgStitchCapture.originalAnchorClick;
              delete host.__fgStitchCapture;
            }
            return true;
          }
        }).catch(() => void 0);
      }
      if (attachedHere) {
        try {
          await chrome.debugger.detach(target);
        } catch {
        }
      }
      if (projectUrl) {
        try {
          const current = await chrome.tabs.get(tabId);
          const projectId = projectIdFromUrl(projectUrl);
          if (projectId) {
            await ensureFlowProjectComposerReady(current, projectId, 2e4);
          } else if ((current.url || "").includes("/edit/")) {
            await chrome.tabs.update(tabId, { url: projectUrl });
          }
        } catch {
        }
      }
    }
  }
  async function resolveRedirectSafe(mediaId, mediaType) {
    try {
      return await resolveMediaUrl(mediaId, mediaType);
    } catch {
      return "";
    }
  }
  async function downloadMedia(payload) {
    let url = payload.url;
    if (!url) {
      try {
        const current = await findFlowTab(payload.projectId);
        if (!current?.id || projectIdFromUrl(current.url ?? "") !== payload.projectId) {
          return { ok: false, error: "Download requires the exact Google Flow project tab." };
        }
        if (payload.mediaType === "VIDEO") {
          const receipt = await timeoutable(
            resolveVideoUrlViaDebugger(current.id, current.url, payload.mediaId, true),
            DOWNLOAD_TIMEOUT_MS
          );
          if (!receipt.startsWith("download-id:")) {
            return { ok: false, error: "Provider did not return an original video download receipt." };
          }
          const downloadId = Number(receipt.slice("download-id:".length));
          if (!Number.isSafeInteger(downloadId)) {
            return { ok: false, error: "Invalid exact-video download identifier." };
          }
          const [saved] = await chrome.downloads.search({ id: downloadId });
          if (saved?.state !== "complete" || saved.mime !== "video/mp4") {
            return { ok: false, error: "Exact Flow video download was not verified." };
          }
          return { ok: true, downloadId, filename: saved.filename };
        }
        if (payload.mediaType === "IMAGE") {
          const status = await flowBatch.pollFlowBatchMediaStatus({
            mediaId: payload.mediaId,
            projectId: payload.projectId,
            mediaType: "IMAGE"
          }, "IMAGE");
          const media = status?.media;
          if (status?.status !== "SUCCESSFUL" || media?.mediaId !== payload.mediaId || media.projectId !== payload.projectId || media.type !== "IMAGE" || !media.previewUrl) {
            return { ok: false, error: "Exact Flow image source is not ready for download." };
          }
          const source = new URL(media.previewUrl);
          if (source.origin !== "https://flow-content.google" || source.username || source.password || source.pathname !== `/image/${payload.mediaId}`) {
            return { ok: false, error: "Image download source did not match the requested provider image." };
          }
          const latest = await findFlowTab(payload.projectId);
          if (latest?.id !== current.id || projectIdFromUrl(latest?.url ?? "") !== payload.projectId) {
            return { ok: false, error: "Image download project changed during source lookup." };
          }
          url = media.previewUrl;
        } else {
          url = await resolveMediaUrl(payload.mediaId, payload.mediaType, payload.projectId);
        }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }
    const isVideo = payload.mediaType === "VIDEO" || /video|\.mp4/i.test(url);
    const filename = payload.fileName ? `${payload.fileName}.${isVideo ? "mp4" : "jpg"}` : void 0;
    return timeoutable(
      // Poll the item instead of waiting for `onChanged`. Live run 95a31d7a proved
      // the event path unreliable: the artifact (`flowgraph-output (9).mp4`, id 30)
      // reached state=complete 2.5s after it started, yet the listener never saw a
      // matching delta, so a perfectly good download hung until the 180s worker
      // deadline and surfaced as `PROVIDER_ERROR: Bridge request timed out`.
      // Reading state from `chrome.downloads.search` cannot miss a transition.
      (async () => {
        const downloadId = await chrome.downloads.download({
          url,
          filename,
          saveAs: false,
          conflictAction: "uniquify"
        });
        const deadline = Date.now() + DOWNLOAD_TIMEOUT_MS;
        for (; ; ) {
          const [item] = await chrome.downloads.search({ id: downloadId });
          if (item?.state === "complete") {
            return { ok: true, downloadId, filename: item.filename };
          }
          if (item?.state === "interrupted") {
            return { ok: false, downloadId, error: item.error ?? "Download interrupted" };
          }
          if (Date.now() > deadline) {
            return { ok: false, downloadId, error: "Download did not finish in time" };
          }
          await new Promise((r) => setTimeout(r, 500));
        }
      })(),
      DOWNLOAD_TIMEOUT_MS
    );
  }
  async function handleAccountStatus() {
    let statusTabId;
    try {
      const tab = await findFlowTab();
      if (!tab || tab.id === void 0) {
        return {
          state: "DISCONNECTED",
          error: "Ch\u1EC9 k\u1EBFt n\u1ED1i khi trang Google Flow \u0111ang m\u1EDF."
        };
      }
      statusTabId = tab.id;
      try {
        const injected = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => {
            const el = document.querySelector('a.gb_C, [aria-label*="@gmail.com"], [aria-label*="T\xE0i kho\u1EA3n Google" i], [aria-label*="Google Account" i]');
            if (el) {
              const aria = el.getAttribute("aria-label") || "";
              const emailMatch = aria.match(/\(([^)]+@[^)]+)\)/i);
              const nameMatch = aria.match(/Tài khoản Google:\s*([^\n(]+)/i) || aria.match(/Google Account:\s*([^\n(]+)/i);
              return {
                email: emailMatch ? emailMatch[1].trim() : void 0,
                name: nameMatch ? nameMatch[1].trim() : void 0
              };
            }
            return null;
          }
        });
        const userFromDom = injected?.[0]?.result;
        if (userFromDom?.email) {
          return {
            state: "CONNECTED",
            email: userFromDom.email,
            name: userFromDom.name
          };
        }
      } catch {
      }
      if (isFlowGoogleOrigin(tab.url)) {
        return { state: "CHECKING", error: "Ch\u01B0a x\xE1c minh \u0111\u01B0\u1EE3c t\xE0i kho\u1EA3n Google tr\xEAn tab Flow \u0111ang ch\u1ECDn." };
      }
      const auth = await ensureSession();
      return {
        state: "CONNECTED",
        email: auth.user?.email,
        name: auth.user?.name,
        expiresAt: auth.expiresAt
      };
    } catch (error) {
      const normalized = normalizeError(error);
      if (normalized.code === "AUTH_EXPIRED") {
        const settled = async () => statusTabId === void 0 ? void 0 : await chrome.tabs.get(statusTabId).catch(() => void 0);
        let liveTab = await settled();
        let verdict = sessionExpiryVerdict({ tabStatus: liveTab?.status, discarded: liveTab?.discarded, confirmations: 1 });
        if (verdict === "RECHECK") {
          await new Promise((resolve) => setTimeout(resolve, SESSION_RECHECK_DELAY_MS));
          try {
            const auth = await ensureSession();
            return { state: "CONNECTED", email: auth.user?.email, name: auth.user?.name, expiresAt: auth.expiresAt };
          } catch (recheckError) {
            const again = normalizeError(recheckError);
            if (again.code !== "AUTH_EXPIRED") {
              return { state: again.code === "NO_FLOW_TAB" ? "DISCONNECTED" : "ERROR", error: again.message };
            }
            liveTab = await settled();
            verdict = sessionExpiryVerdict({ tabStatus: liveTab?.status, discarded: liveTab?.discarded, confirmations: 2 });
          }
        }
        if (verdict === "CHECKING") return { state: "CHECKING" };
        return { state: "SESSION_EXPIRED", error: normalized.message };
      }
      return {
        state: normalized.code === "NO_FLOW_TAB" ? "DISCONNECTED" : "ERROR",
        error: normalized.message
      };
    }
  }
  async function detectFlowServiceTierFromUi() {
    try {
      const tab = await findFlowTab();
      if (!tab?.id) return void 0;
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          const texts = Array.from(document.querySelectorAll("button, span, div, a")).map((element) => (element.textContent || "").replace(/\s+/g, " ").trim()).filter((text) => text.length > 0 && text.length <= 80);
          if (texts.some((text) => /(^|\s)ULTRA($|\s)/i.test(text))) return "SERVICE_TIER_ADVANCED";
          if (texts.some((text) => /(^|\s)PRO($|\s)/i.test(text))) return "SERVICE_TIER_INTERMEDIATE";
          return void 0;
        }
      });
      const inferred = results?.[0]?.result;
      return typeof inferred === "string" ? inferred : void 0;
    } catch {
      return void 0;
    }
  }
  async function handleCredits() {
    try {
      const tab = await findFlowTab();
      if (tab?.id !== void 0 && isFlowGoogleOrigin(tab.url)) {
        try {
          const rpcRes = await timeoutable(
            chrome.scripting.executeScript({
              target: { tabId: tab.id },
              world: "MAIN",
              func: async () => {
                const wiz = window.WIZ_global_data;
                const at = wiz?.SNlM0e || "";
                if (!at) return { ok: false, text: "" };
                const bl = wiz?.cfb2h || "boq_labs-ai-sandbox-frontend_20261110.00_p0";
                const fsid = wiz?.FdrFJe || "";
                const hl = wiz?.eptZe || "vi";
                const reqid = String(1e5 + Math.floor(Math.random() * 899999));
                const url = `/_/AiSandboxAngularFrontend/data/batchexecute?rpcids=nzlxg&source-path=${encodeURIComponent(location.pathname)}&bl=${encodeURIComponent(bl)}&f.sid=${encodeURIComponent(fsid)}&hl=${encodeURIComponent(hl)}&_reqid=${reqid}&rt=c`;
                const body = new URLSearchParams({
                  "f.req": JSON.stringify([[["nzlxg", "[]", null, "generic"]]]),
                  at
                });
                const response = await fetch(url, {
                  method: "POST",
                  credentials: "include",
                  headers: {
                    "x-same-domain": "1",
                    "content-type": "application/x-www-form-urlencoded;charset=UTF-8"
                  },
                  body: body.toString()
                });
                return { ok: response.ok, text: await response.text() };
              }
            }),
            REQUEST_TIMEOUT_MS
          );
          const raw = rpcRes?.[0]?.result?.text ?? "";
          const parsed = parseFlowCreditsBatchexecuteResponse(raw);
          if (parsed) {
            const serviceTier3 = await detectFlowServiceTierFromUi();
            return { credits: parsed.credits, resetAt: parsed.resetAt, serviceTier: serviceTier3 };
          }
        } catch {
        }
        try {
          const injected = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => {
              const containers = [...document.querySelectorAll(".credits-row, .credits-info-wrapper")];
              for (const el of containers) {
                const text = (el.textContent || "").replace(/\s+/g, " ").trim();
                const match = text.match(/\b(\d+)\s*(?:tín dụng Google Flow|Google Flow credits?)\b/i);
                if (match) {
                  const val = parseInt(match[1], 10);
                  if (!isNaN(val)) return val;
                }
              }
              return null;
            }
          });
          const domCredit = injected?.[0]?.result;
          if (typeof domCredit === "number") {
            const serviceTier3 = await detectFlowServiceTierFromUi();
            return { credits: domCredit, serviceTier: serviceTier3 };
          }
        } catch {
        }
        const serviceTier2 = await detectFlowServiceTierFromUi();
        return { error: "Kh\xF4ng \u0111\u1ECDc \u0111\u01B0\u1EE3c s\u1ED1 d\u01B0 t\xEDn d\u1EE5ng t\u1EEB Google Flow.", serviceTier: serviceTier2 };
      }
      let data = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await ensureSession();
        const response = await timeoutable(
          fetch(`${AISANDBOX_BASE}/credits`, { headers: bearerHeaders() }),
          REQUEST_TIMEOUT_MS
        );
        const parsed = await response.json().catch(() => ({}));
        if (response.ok) {
          data = parsed;
          break;
        }
        if (response.status === 401 && attempt === 0) {
          flowSession.clearSession();
          continue;
        }
        throw providerError(response.status, parsed);
      }
      if (!data) throw bridgeError("AUTH_EXPIRED", "Google Flow credits session could not be refreshed.", true);
      const credits = typeof data.credits === "number" ? data.credits : typeof data.remainingCredits === "number" ? data.remainingCredits : void 0;
      const serviceTier = typeof data.serviceTier === "string" ? data.serviceTier : await detectFlowServiceTierFromUi();
      return {
        credits,
        userPaygateTier: typeof data.userPaygateTier === "string" ? data.userPaygateTier : void 0,
        serviceTier
      };
    } catch (error) {
      const normalized = normalizeError(error);
      const serviceTier = await detectFlowServiceTierFromUi();
      return { error: normalized.message, serviceTier };
    }
  }
  function unwrapTrpc(json) {
    const root = json;
    return root?.result?.data?.json?.result;
  }
  function readFlowProjectCards(expectedUrl) {
    const unavailable = () => ({
      projects: [],
      source: "flow-dom",
      partial: true,
      error: "Ch\u01B0a \u0111\u1ECDc \u0111\u01B0\u1EE3c d\u1EF1 \xE1n. H\xE3y m\u1EDF trang danh s\xE1ch d\u1EF1 \xE1n Google Flow, \u0111\u1EE3i t\u1EA3i xong r\u1ED3i th\u1EED l\u1EA1i."
    });
    const page = new URL(location.href);
    if (location.href !== expectedUrl || page.origin !== "https://flow.google.com" || page.username || page.password || page.hash || [...page.searchParams.keys()].some((key) => key !== "pli")) return unavailable();
    const active = page.pathname.match(/^\/(?:u\/\d+\/)?project\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i);
    if (active) {
      const projectId = active[1].toLowerCase();
      const title = document.title.replace(/^Google Flow\s*[–—-]\s*/i, "").trim();
      const projectTitle = title && !/^Google Flow$/i.test(title) ? title.slice(0, 300) : "D\u1EF1 \xE1n \u0111ang m\u1EDF";
      return { projects: [{ projectId, projectTitle }], source: "flow-dom", partial: true };
    }
    if (!/^\/(?:u\/\d+\/)?$/.test(page.pathname)) return unavailable();
    const projects = [];
    const seen = /* @__PURE__ */ new Set();
    for (const link of document.querySelectorAll('a.project-thumbnail-container[href], a[href*="/project/"]')) {
      let url;
      try {
        url = new URL(link.getAttribute("href") ?? "", page.origin);
      } catch {
        continue;
      }
      if (url.origin !== page.origin || url.username || url.password || url.hash || [...url.searchParams.keys()].some((key) => key !== "pli")) continue;
      const match = url.pathname.match(/^\/(?:u\/\d+\/)?project\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i);
      if (!match) continue;
      const projectId = match[1].toLowerCase();
      if (seen.has(projectId)) continue;
      const card = link.closest(".project-card, flow-project-card");
      const title = (card?.innerText || card?.textContent || link.getAttribute("aria-label") || link.getAttribute("title") || "").split("\n").map((line) => line.trim()).find(Boolean);
      if (!title || /^(edit|delete)$/i.test(title)) continue;
      const img = typeof (card || link).querySelector === "function" ? (card || link).querySelector("img") : null;
      const thumbnailUrl = img?.getAttribute("src") || img?.currentSrc || void 0;
      seen.add(projectId);
      projects.push({
        projectId,
        projectTitle: title.slice(0, 300),
        ...thumbnailUrl ? { thumbnailUrl } : {}
      });
    }
    return projects.length ? { projects, source: "flow-dom", partial: true } : unavailable();
  }
  async function handleProjectList() {
    const tabs = (await chrome.tabs.query({})).filter((tab2) => {
      try {
        const url = new URL(tab2.url ?? "");
        return tab2.id !== void 0 && (typeof flowLibraryTabIds === "undefined" || !flowLibraryTabIds.has(tab2.id)) && url.protocol === "https:" && !url.username && !url.password && !url.port && (url.hostname === "flow.google.com" && /^\/(?:u\/\d+\/)?(?:project\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?)?$/i.test(url.pathname) || url.hostname === "labs.google" && /^\/fx\/(?:[a-z]{2}(?:-[A-Za-z]{2})?\/)?tools\/flow(?:\/project\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?\/?$/i.test(url.pathname));
      } catch {
        return false;
      }
    });
    const foreground = tabs.filter((tab2) => tab2.active === true);
    const chosen = tabs.length === 1 ? tabs[0] : foreground.length === 1 ? foreground[0] : void 0;
    if (!chosen) throw bridgeError(
      "PROJECT_LIST_UNAVAILABLE",
      tabs.length === 0 ? "Kh\xF4ng t\xECm th\u1EA5y tab Google Flow \u0111ang m\u1EDF." : "C\xF3 nhi\u1EC1u tab Google Flow v\xE0 ch\u01B0a x\xE1c \u0111\u1ECBnh \u0111\u01B0\u1EE3c tab \u0111ang s\u1EED d\u1EE5ng. H\xE3y chuy\u1EC3n sang tab Flow c\u1EA7n xem r\u1ED3i t\u1EA3i l\u1EA1i.",
      false
    );
    const tab = chosen;
    if (new URL(tab.url).hostname === "flow.google.com") {
      try {
        let data;
        for (let attempt = 0; attempt < 12; attempt++) {
          const current = await chrome.tabs.get(tab.id);
          if (current.url !== tab.url) throw new Error("Flow tab navigated");
          const results = await timeoutable(chrome.scripting.executeScript({
            target: { tabId: tab.id },
            world: "ISOLATED",
            func: readFlowProjectCards,
            args: [tab.url]
          }), REQUEST_TIMEOUT_MS);
          data = results[0]?.result;
          if (data?.projects?.length && !data.error) break;
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
        if (!data?.projects?.length || data.error) throw new Error("unavailable");
        if (/^\/(?:u\/\d+\/)?project\//i.test(new URL(tab.url).pathname)) {
          const activeProjectId = data.projects[0].projectId;
          const accountPrefix = new URL(tab.url).pathname.match(/^\/(u\/\d+\/)/i)?.[1] ?? "";
          const libraryUrl = `https://flow.google.com/${accountPrefix}`;
          let libraryTabId;
          try {
            const library = await chrome.tabs.create({
              url: libraryUrl,
              active: false,
              windowId: tab.windowId
            });
            libraryTabId = library.id;
            if (libraryTabId !== void 0 && typeof flowLibraryTabIds !== "undefined") flowLibraryTabIds.add(libraryTabId);
            if (libraryTabId === void 0) throw new Error("temporary tab unavailable");
            let lastCount = 0;
            let stableReads = 0;
            let libraryProjects = [];
            for (let attempt = 0; attempt < 18; attempt++) {
              const current = await chrome.tabs.get(libraryTabId);
              if (current.url && !current.url.startsWith(libraryUrl)) {
                if (current.status === "complete") break;
              } else if (current.status === "complete") {
                const results = await chrome.scripting.executeScript({
                  target: { tabId: libraryTabId },
                  world: "ISOLATED",
                  func: readFlowProjectCards,
                  args: [current.url ?? libraryUrl]
                });
                const found = results[0]?.result;
                if (found?.projects?.length) {
                  const collected = new Map(libraryProjects.map((project) => [project.projectId, project]));
                  for (const project of found.projects) collected.set(project.projectId, project);
                  libraryProjects = Array.from(collected.values());
                  stableReads = libraryProjects.length === lastCount ? stableReads + 1 : 0;
                  lastCount = libraryProjects.length;
                  await chrome.scripting.executeScript({
                    target: { tabId: libraryTabId },
                    world: "ISOLATED",
                    func: () => {
                      const card = document.querySelector("a.project-thumbnail-container");
                      let parent = card?.parentElement;
                      while (parent && parent !== document.body && parent.scrollHeight <= parent.clientHeight + 4) parent = parent.parentElement;
                      const scroller = parent && parent.scrollHeight > parent.clientHeight + 4 ? parent : document.scrollingElement;
                      if (scroller) scroller.scrollTop = scroller.scrollHeight;
                    }
                  });
                  if (stableReads >= 3) break;
                }
              }
              await new Promise((resolve) => setTimeout(resolve, 550));
            }
            const sameTab = await chrome.tabs.get(tab.id);
            if (sameTab.url === tab.url && libraryProjects.some((project) => project.projectId === activeProjectId)) {
              const byId = new Map(libraryProjects.map((project) => [project.projectId, project]));
              byId.set(activeProjectId, { ...byId.get(activeProjectId), ...data.projects[0] });
              return { projects: Array.from(byId.values()), source: "flow-dom", partial: true };
            }
          } catch {
          } finally {
            if (libraryTabId !== void 0) {
              await chrome.tabs.remove(libraryTabId).catch(() => {
              });
              if (typeof flowLibraryTabIds !== "undefined") flowLibraryTabIds.delete(libraryTabId);
            }
          }
        }
        return data;
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw bridgeError(
          "PROJECT_LIST_UNAVAILABLE",
          `Kh\xF4ng \u0111\u1ECDc \u0111\u01B0\u1EE3c danh s\xE1ch d\u1EF1 \xE1n trong tab Google Flow: ${reason.slice(0, 160)}`,
          true
        );
      }
    }
    throw bridgeError("PROJECT_LIST_UNAVAILABLE", "H\xE3y m\u1EDF trang danh s\xE1ch t\u1EA1i https://flow.google.com/ r\u1ED3i th\u1EED l\u1EA1i.", false);
  }
  async function handleProjectCreate(projectTitle) {
    try {
      const json = await fxApiPost("trpc/project.createProject", buildCreateProjectRequest(projectTitle));
      const result = unwrapTrpc(json);
      if (result?.projectId) {
        flowSession.activeProjectId = result.projectId;
        return { projectId: result.projectId, projectTitle: result.projectInfo?.projectTitle ?? projectTitle };
      }
    } catch {
    }
    const tab = await findFlowTab();
    if (!tab || tab.id === void 0) {
      throw bridgeError("NO_FLOW_TAB", "Ch\u01B0a m\u1EDF tab Google Flow. H\xE3y m\u1EDF https://flow.google.com/ r\u1ED3i th\u1EED l\u1EA1i.", false);
    }
    const tabId = tab.id;
    const currentUrl = tab.url || "";
    const flowPage = new URL(currentUrl);
    if (flowPage.hostname !== "flow.google.com" || flowPage.protocol !== "https:" || /^\/404(?:\/|$)/.test(flowPage.pathname)) {
      throw bridgeError("FLOW_ACCOUNT_UNVERIFIED", "Open Google Flow with the intended account before creating a project.", false);
    }
    const accountSlot = flowPage.pathname.match(/^\/u\/(\d+)(?:\/|$)/)?.[1];
    const libraryUrl = `https://flow.google.com/${accountSlot === void 0 ? "" : `u/${accountSlot}/`}`;
    if (flowPage.pathname !== new URL(libraryUrl).pathname) {
      await chrome.tabs.update(tabId, { url: libraryUrl });
      await new Promise((resolve) => setTimeout(resolve, 1800));
    }
    let clicked = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      const res = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => {
          const btn = document.querySelector(".new-project-button") || Array.from(document.querySelectorAll("button, a")).find((el) => {
            const t = el.innerText?.toLowerCase() || "";
            const aria = el.getAttribute("aria-label")?.toLowerCase() || "";
            return t.includes("d\u1EF1 \xE1n m\u1EDBi") || t.includes("new project") || aria.includes("new project");
          });
          if (btn) {
            btn.click();
            return true;
          }
          return false;
        }
      }).catch(() => null);
      if (res?.[0]?.result) {
        clicked = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    if (!clicked) {
      throw bridgeError("PROVIDER_ERROR", "Kh\xF4ng t\xECm th\u1EA5y n\xFAt t\u1EA1o d\u1EF1 \xE1n tr\xEAn tab Google Flow.", false);
    }
    let createdProjectId;
    for (let attempt = 0; attempt < 25; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      const freshTab = await chrome.tabs.get(tabId).catch(() => null);
      const url = freshTab?.url || "";
      const match = url.match(/\/project\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
      if (match) {
        createdProjectId = match[1];
        break;
      }
    }
    if (!createdProjectId) {
      throw bridgeError("PROVIDER_ERROR", "Google Flow ch\u01B0a \u0111i\u1EC1u h\u01B0\u1EDBng \u0111\u1EBFn d\u1EF1 \xE1n m\u1EDBi.", false);
    }
    flowSession.activeProjectId = createdProjectId;
    const finalTitle = projectTitle.trim() || "D\u1EF1 \xE1n m\u1EDBi";
    return { projectId: createdProjectId, projectTitle: finalTitle };
  }
  async function ensureT2VComposerClean(tab, projectId, phase) {
    if (tab.id === void 0 || projectIdFromUrl(tab.url ?? "") !== projectId)
      throw bridgeError("PROJECT_MISMATCH", "T2V cleanup project mismatch", false);
    const reply = await timeoutable(chrome.tabs.sendMessage(tab.id, {
      type: "FLOWGRAPH_INTERNAL_CLEAN_T2V_COMPOSER",
      projectId,
      phase
    }), 2e4);
    if (!reply?.ok) throw bridgeError(reply?.code ?? "PREFLIGHT_FAILED", reply?.message ?? "T2V cleanup failed", false);
    if (reply.pickerOpen !== false) throw bridgeError("PREFLIGHT_FAILED", "T2V picker still open", false);
    if (phase !== "pickerOnly" && [reply.frameCount, reply.chipCount, reply.referenceCount, reply.unknownCount].some((value) => value !== 0)) throw bridgeError("PREFLIGHT_FAILED", "Lingering media in T2V Composer", false);
  }
  async function syncAndVerifyBeforeGenerate(tab, payload) {
    if (tab.id === void 0) throw bridgeError("NO_FLOW_TAB", "No Google Flow tab is open.", false);
    const tabProjectId = projectIdFromUrl(tab.url ?? "");
    if (!tabProjectId || tabProjectId !== payload.projectId) {
      throw bridgeError(
        "PROJECT_MISMATCH",
        `Flow tab project ${tabProjectId ?? "none"} does not match generation project ${payload.projectId}.`,
        false
      );
    }
    if (payload.kind === "t2v" && (payload.startImage?.mediaId || payload.endImage?.mediaId || payload.videoInput?.mediaId || payload.imageRefs?.length))
      throw bridgeError("INVALID_INPUT", "Pure T2V cannot contain media references", false);
    const modeWrite = {
      field: "mode",
      type: "FLOWGRAPH_SYNC_SET_MODE",
      value: isVideoKind(payload.kind) ? "VIDEO" : "IMAGE"
    };
    const settingWrites = [];
    if (payload.modelLabel) settingWrites.push({ field: "model", type: "FLOWGRAPH_SYNC_SET_MODEL", value: payload.modelLabel });
    const editorInheritsScalars = Boolean(payload.videoInput?.mediaId);
    const aspectRatio = editorInheritsScalars ? void 0 : payload.aspectRatio?.match(/\b\d{1,2}:\d{1,2}\b/)?.[0];
    if (aspectRatio) settingWrites.push({ field: "aspectRatio", type: "FLOWGRAPH_SYNC_SET_ASPECT_RATIO", value: aspectRatio });
    if (payload.durationSeconds !== void 0 && Number.isFinite(payload.durationSeconds)) {
      settingWrites.push({ field: "durationSeconds", type: "FLOWGRAPH_SYNC_SET_DURATION", value: payload.durationSeconds });
    }
    if (payload.batchCount !== void 0 && Number.isFinite(payload.batchCount) && payload.batchCount >= 1) {
      settingWrites.push({ field: "batchCount", type: "FLOWGRAPH_SYNC_SET_BATCH", value: String(Math.min(4, Math.floor(payload.batchCount))) });
    }
    const targetResolution = editorInheritsScalars ? void 0 : payload.targetResolution;
    if (targetResolution && isVideoKind(payload.kind)) {
      settingWrites.push({ field: "targetResolution", type: "FLOWGRAPH_SYNC_SET_RESOLUTION", value: targetResolution });
    }
    if (payload.seed !== void 0 && Number.isInteger(payload.seed)) {
      settingWrites.push({ field: "seed", type: "FLOWGRAPH_SYNC_SET_SEED", value: payload.seed });
    }
    const extendForward = isExtendForwardPayload(payload);
    if (extendForward) {
      for (let index = settingWrites.length - 1; index >= 0; index -= 1) {
        if (!extendModeAllowsWrite(settingWrites[index].field)) settingWrites.splice(index, 1);
      }
    }
    const promptWrite = payload.prompt === void 0 ? void 0 : { field: "prompt", type: "FLOWGRAPH_SYNC_SET_PROMPT", value: expectedSubmittedPrompt(payload.prompt) };
    const limitations = [];
    const scalarVerified = {};
    const scalarFixedByModel = {};
    const requestedScalars = extendForward ? {} : {
      aspectRatio,
      durationSeconds: payload.durationSeconds,
      batchCount: payload.batchCount !== void 0 && Number.isFinite(payload.batchCount) && payload.batchCount >= 1 ? Math.min(4, Math.floor(payload.batchCount)) : void 0,
      targetResolution: targetResolution && isVideoKind(payload.kind) ? targetResolution : void 0,
      seed: payload.seed !== void 0 && Number.isInteger(payload.seed) ? payload.seed : void 0
    };
    const applyWrites = async (writes) => {
      for (const write of writes) {
        const syncId = `preflight-${write.field}-${crypto.randomUUID()}`;
        const startedAt = Date.now();
        if (write.type === "FLOWGRAPH_SYNC_SET_MODEL") {
          await bindRealtimeModelCached(tab, String(write.value ?? ""), { kind: payload.kind });
          console.info(`[FlowGraph Sync] ${write.field} PREFLIGHT SUCCESS ${Date.now() - startedAt}ms`, {
            syncId,
            projectId: payload.projectId
          });
          continue;
        }
        let reply;
        if (write.type === "FLOWGRAPH_SYNC_SET_DURATION") {
          try {
            await bindRealtimeDuration(tab, write.value);
            reply = { ok: true };
          } catch (err) {
            const norm = normalizeError(err);
            reply = { ok: false, code: norm.code, message: norm.message };
          }
        } else {
          reply = await timeoutable(
            chrome.tabs.sendMessage(tab.id, {
              type: write.type,
              requestId: `sw:${syncId}`,
              payload: {
                syncId,
                source: "FLOWGRAPH",
                projectId: payload.projectId,
                value: write.value,
                sequence: startedAt,
                originEventId: syncId
              }
            }),
            SYNC_WRITE_TIMEOUT_MS
          ).catch(() => void 0);
        }
        if (reply?.ok) {
          if (isCostScalarField(write.field)) scalarVerified[write.field] = true;
          console.info(`[FlowGraph Sync] ${write.field} PREFLIGHT SUCCESS ${Date.now() - startedAt}ms`, {
            syncId,
            projectId: payload.projectId
          });
          continue;
        }
        if (shouldToleratePreflightFailure(write, reply)) {
          if (isCostScalarField(write.field) && reply?.code === "NO_UI_COUNTERPART") {
            scalarFixedByModel[write.field] = true;
          }
          limitations.push(write.field);
          console.info(`[FlowGraph Sync] ${write.field} PREFLIGHT tolerated fallback ${Date.now() - startedAt}ms`, {
            syncId,
            projectId: payload.projectId,
            reply
          });
          continue;
        }
        throw bridgeError(
          preflightFailureCode(write, reply),
          reply?.message ?? `Google Flow did not verify ${write.field} before Generate.`,
          false
        );
      }
    };
    await bindRealtimeMode(tab, modeWrite.value);
    if (payload.kind === "t2v") {
      await ensureT2VComposerClean(tab, payload.projectId, "pickerOnly");
      await clearRealtimeFrameBindings(tab, ["startImage", "endImage"]);
      await ensureT2VComposerClean(tab, payload.projectId, "all");
    } else if (payload.kind === "i2v") {
      await clearRealtimeFrameBindings(tab, ["endImage"]);
    }
    if (payload.startImage?.mediaId) {
      const startedAt = Date.now();
      try {
        for (let attempt = 1; ; attempt += 1) {
          try {
            await bindRealtimeStartImage(tab, payload.startImage.mediaId);
            break;
          } catch (bindErr) {
            if (attempt >= START_FRAME_BIND_ATTEMPTS) throw bindErr;
            console.info("[FlowGraph Sync] startImage bind retry", { attempt, error: String(bindErr?.message ?? bindErr) });
          }
        }
        console.info(`[FlowGraph Sync] startImage PREFLIGHT SUCCESS ${Date.now() - startedAt}ms`, {
          projectId: payload.projectId
        });
      } catch (err) {
        if (shouldFailClosedOnMediaBindFailure(payload.kind, "startImage")) throw err;
        console.warn("[FlowGraph Sync] startImage preflight warning, proceeding with generation:", err);
      }
    }
    if (payload.endImage?.mediaId) {
      const startedAt = Date.now();
      await bindRealtimeEndImage(tab, payload.endImage.mediaId);
      console.info(`[FlowGraph Sync] endImage PREFLIGHT SUCCESS ${Date.now() - startedAt}ms`, {
        projectId: payload.projectId
      });
    }
    if (payload.kind !== "imageUpscale" && payload.imageRefs && payload.imageRefs.length > 0) {
      const startedAt = Date.now();
      await bindRealtimeReferenceMedia(tab, payload.imageRefs.map((r) => ({ mediaId: r.mediaId })));
      console.info(`[FlowGraph Sync] referenceMedia PREFLIGHT SUCCESS ${Date.now() - startedAt}ms`, {
        projectId: payload.projectId,
        count: payload.imageRefs.length
      });
    }
    if (payload.videoInput?.mediaId) {
      const startedAt = Date.now();
      await bindRealtimeVideoInput(tab, payload.videoInput.mediaId, payload.mode);
      console.info(`[FlowGraph Sync] videoInput PREFLIGHT SUCCESS ${Date.now() - startedAt}ms`, {
        projectId: payload.projectId,
        mediaId: payload.videoInput.mediaId
      });
    }
    await applyWrites(settingWrites);
    if (payload.kind === "t2v") {
      await ensureT2VComposerClean(tab, payload.projectId, "pickerOnly");
      await clearRealtimeFrameBindings(tab, ["startImage", "endImage"]);
      await ensureT2VComposerClean(tab, payload.projectId, "all");
    }
    if (promptWrite) await applyWrites([promptWrite]);
    const assertScalarReadyToSubmit = async () => {
      await applyWrites(settingWrites.filter((write) => write.type !== "FLOWGRAPH_SYNC_SET_MODEL"));
      if (!canSubmitGenerateWithScalarSettings({
        requested: requestedScalars,
        verified: scalarVerified,
        fixedByModel: scalarFixedByModel
      })) {
        throw bridgeError(
          "INVALID_INPUT",
          "Requested generation settings were not verified on the Flow composer. Generation aborted.",
          false
        );
      }
    };
    return { limitations, assertScalarReadyToSubmit };
  }
  async function generateImageUpscaleViaFlowUi(tab, payload, requestId) {
    const { imageMenuAction: imageMenuAction2, selectImageUpscaleFromEditor: selectImageUpscaleFromEditor2, verifyUpscaleRaster: verifyUpscaleRaster2, decodeImageFile: decodeImageFile2, sameEditorUrl: sameEditorUrl2 } = await Promise.resolve().then(() => (init_flowImageUpscaleUi(), flowImageUpscaleUi_exports));
    const tabId = tab.id;
    if (tabId === void 0) throw bridgeError("NO_FLOW_TAB", "No Google Flow tab is open.", false);
    const mediaId = payload.imageRefs?.[0]?.mediaId || payload.mediaId;
    if (!mediaId) throw bridgeError("INVALID_INPUT", "imageUpscale requires an image mediaId", false);
    const configured = payload.targetResolution;
    if (!["2K", "4K", "UPSAMPLE_IMAGE_RESOLUTION_2K", "UPSAMPLE_IMAGE_RESOLUTION_4K"].includes(configured || "")) {
      throw bridgeError("INVALID_INPUT", "An exact supported image upscale resolution is required.", false);
    }
    const targetResolution = configured === "UPSAMPLE_IMAGE_RESOLUTION_4K" || configured === "4K" ? "4K" : "2K";
    const projectUrl = flowProjectUrlForTab(tab.url ?? "", payload.projectId);
    const editorUrl = `${projectUrl}/edit/${mediaId}`;
    const target = { tabId };
    let attachedHere = false;
    let imageHookInstalled = false;
    try {
      try {
        await chrome.debugger.attach(target, "1.3");
        attachedHere = true;
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        if (!/already attached/i.test(msg)) throw bridgeError("UI_NOT_READY", `Could not attach debugger for image upscale: ${msg}`, true);
      }
      await ensureInputReachable(target);
      const evaluate = async (expression) => {
        const res = await debuggerSendCommand(target, "Runtime.evaluate", {
          expression,
          returnByValue: true,
          awaitPromise: true
        });
        if (res?.exceptionDetails) {
          throw bridgeError(
            "UI_NOT_READY",
            "Flow editor script failed: " + (res.exceptionDetails.exception?.description || res.exceptionDetails.text || "unknown runtime error").slice(0, 320),
            false
          );
        }
        return res?.result?.value;
      };
      const waitFor = async (fn, predicate, ms) => {
        const deadline = Date.now() + ms;
        for (; ; ) {
          throwIfGenerationAborted(requestId);
          const value = await fn();
          throwIfGenerationAborted(requestId);
          if (predicate(value)) return value;
          if (Date.now() > deadline) return value;
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      };
      const escape = async () => {
        await debuggerSendCommand(target, "Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }).catch(() => {
        });
        await debuggerSendCommand(target, "Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }).catch(() => {
        });
      };
      throwIfGenerationAborted(requestId);
      const here = await evaluate("location.href");
      if (!sameEditorUrl2(here || "", editorUrl)) {
        throwIfGenerationAborted(requestId);
        await debuggerSendCommand(target, "Page.navigate", { url: editorUrl });
      }
      const editorReady = await waitFor(() => evaluate("location.href"), (url) => sameEditorUrl2(url || "", editorUrl), 2e4);
      if (!sameEditorUrl2(editorReady || "", editorUrl)) throw bridgeError("PROJECT_MISMATCH", "Exact image editor was not available.", false);
      const assertEditor = async () => {
        throwIfGenerationAborted(requestId);
        const current = await evaluate("location.href") || "";
        if (sameEditorUrl2(current, editorUrl)) return;
        if (current === projectUrl) {
          throwIfGenerationAborted(requestId);
          await debuggerSendCommand(target, "Page.navigate", { url: editorUrl });
          const recovered = await waitFor(() => evaluate("location.href"), (url) => sameEditorUrl2(url || "", editorUrl), 2e4);
          if (sameEditorUrl2(recovered || "", editorUrl)) return;
        }
        throw bridgeError("PROJECT_MISMATCH", "Image editor changed during upscale.", false);
      };
      const sourceUrl = await waitFor(
        () => evaluate(`(()=>{const id=${JSON.stringify(mediaId)};const image=[...document.querySelectorAll('img[src*="/image/"]')].find((img)=>{try{return new URL(img.currentSrc||img.src).pathname==='/image/'+id}catch{return false}});return image?.currentSrc||image?.src||''})()`),
        (url) => Boolean(url),
        2e4
      ) || await resolveRedirectSafe(mediaId, "IMAGE");
      if (!sourceUrl) throw bridgeError("MEDIA_FAILED", "Source image bytes could not be resolved.", false);
      const sourceResponse = await fetch(sourceUrl);
      if (!sourceResponse.ok) throw bridgeError("MEDIA_FAILED", "Source image bytes could not be read.", false);
      const sourceRaster = await decodeImageFile2(await sourceResponse.blob());
      const action = async (name) => {
        await assertEditor();
        throwIfGenerationAborted(requestId);
        return evaluate(`(${imageMenuAction2.toString()})(${JSON.stringify(name)})`);
      };
      const hook = await chrome.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        args: [mediaId],
        func: (id) => {
          if (!location.pathname.endsWith("/edit/" + id)) return false;
          const host = window;
          if (host.__fgImageUpscaleCapture) return false;
          const original = URL.createObjectURL;
          const blobs = [];
          URL.createObjectURL = function(value) {
            if (value instanceof Blob && /^image\/(?:jpeg|png|webp)(?:;|$)/i.test(value.type) && value.size > 1024 && value.size < 64 * 1024 * 1024) {
              blobs.push(value);
            }
            return original.call(URL, value);
          };
          host.__fgImageUpscaleCapture = { id, original, blobs };
          return true;
        }
      });
      if (hook?.[0]?.result !== true) {
        throw bridgeError("MEDIA_FAILED", "Cannot capture upscale output from exact image editor.", false);
      }
      imageHookInstalled = true;
      await escape();
      const editorPath = new URL(editorUrl).pathname;
      const selected = await evaluate(
        `(${selectImageUpscaleFromEditor2.toString()})("${targetResolution}", ${JSON.stringify(editorPath)}, 16000)`
      );
      if (selected?.status !== "clicked") {
        const failure = selected?.status || "unknown";
        if (failure === "disabled") {
          throw bridgeError("USER_ACTION_REQUIRED", `Google Flow has disabled ${targetResolution} Upscaled in this editor.`, false);
        }
        throw bridgeError(
          "UI_NOT_READY",
          `Google Flow ${targetResolution} upscale menu was not ready (state: ${failure}); no download action was submitted.`,
          false
        );
      }
      const readExactBlob = () => chrome.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        args: [mediaId, new URL(projectUrl).pathname],
        func: async (id, projectPath2) => {
          const state = window.__fgImageUpscaleCapture;
          const sameProject = location.pathname === projectPath2 || location.pathname.startsWith(projectPath2 + "/edit/");
          if (!state || state.id !== id || !sameProject) {
            return {
              error: "Flow image capture lost its source-scoped hook or left the original project.",
              detail: { hookPresent: Boolean(state), idMatches: state?.id === id, sameProject }
            };
          }
          if (!state.blobs.length) return { pending: true };
          if (state.blobs.length !== 1) return { error: "Ambiguous upscale image Blob count." };
          const blob2 = state.blobs[0];
          try {
            const bitmap = await createImageBitmap(blob2);
            try {
              const canvas = new OffscreenCanvas(16, 16);
              const ctx = canvas.getContext("2d");
              if (!ctx) return { error: "Upscale raster decoder unavailable." };
              ctx.drawImage(bitmap, 0, 0, 16, 16);
              const pixels = Array.from(ctx.getImageData(0, 0, 16, 16).data).filter((_, i) => i % 4 !== 3);
              const bytes = new Uint8Array(await blob2.arrayBuffer());
              const chunks = [];
              for (let pos = 0; pos < bytes.length; pos += 32768) {
                chunks.push(String.fromCharCode(...bytes.subarray(pos, pos + 32768)));
              }
              return { raster: {
                width: bitmap.width,
                height: bitmap.height,
                pixels,
                base64: btoa(chunks.join("")),
                mimeType: blob2.type
              } };
            } finally {
              bitmap.close();
            }
          } catch {
            return { error: "Upscale image Blob could not be decoded." };
          }
        }
      });
      let raster;
      const downloadDeadline = Date.now() + 9e4;
      while (Date.now() <= downloadDeadline) {
        throwIfGenerationAborted(requestId);
        const captured = (await readExactBlob())?.[0]?.result;
        if (captured?.error) {
          console.warn("[FlowGraph] Image upscale capture context", captured.detail || {});
          throw bridgeError("MEDIA_FAILED", captured.error, false);
        }
        if (captured?.raster) {
          raster = captured.raster;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      if (!raster) throw bridgeError("MEDIA_FAILED", "Exact Flow image upscale Blob was not produced.", false);
      verifyUpscaleRaster2(sourceRaster, raster, targetResolution);
      const afterDownloadUrl = await evaluate("location.href");
      const afterPath = (() => {
        try {
          return new URL(afterDownloadUrl || "").pathname;
        } catch {
          return "";
        }
      })();
      const projectPath = new URL(projectUrl).pathname;
      if (new URL(afterDownloadUrl || projectUrl).origin !== new URL(projectUrl).origin || !(afterPath === projectPath || afterPath.startsWith(projectPath + "/edit/"))) {
        throw bridgeError("PROJECT_MISMATCH", "Flow left the original project during upscale.", false);
      }
      throwIfGenerationAborted(requestId);
      if (afterDownloadUrl !== projectUrl) await debuggerSendCommand(target, "Page.navigate", { url: projectUrl });
      const composerReady = await waitFor(() => evaluate("location.href"), (url) => url === projectUrl, 2e4);
      if (composerReady !== projectUrl) throw bridgeError("PROJECT_MISMATCH", "Original project did not recover.", false);
      const fileName = "upscale-" + mediaId + "-" + targetResolution + "." + (raster.mimeType === "image/png" ? "png" : raster.mimeType === "image/webp" ? "webp" : "jpg");
      throwIfGenerationAborted(requestId);
      const blob = await (await fetch("data:" + raster.mimeType + ";base64," + raster.base64)).blob();
      if (!blob.size || blob.size > 45e6) {
        throw bridgeError("MEDIA_FAILED", "Upscaled IMAGE exceeds the safe artifact size.", false);
      }
      const artifactId = await saveImageArtifact(payload.projectId, blob);
      throwIfGenerationAborted(requestId);
      return completeGenerate(requestId, {
        mediaId: artifactId,
        type: "IMAGE",
        projectId: payload.projectId,
        fileName,
        mimeType: raster.mimeType,
        completedViaUi: true
      }, payload.projectId);
    } finally {
      if (imageHookInstalled) {
        await chrome.scripting.executeScript({
          target: { tabId },
          world: "MAIN",
          func: () => {
            const host = window;
            if (host.__fgImageUpscaleCapture) {
              URL.createObjectURL = host.__fgImageUpscaleCapture.original;
              delete host.__fgImageUpscaleCapture;
            }
            return true;
          }
        }).catch(() => void 0);
      }
      if (attachedHere) {
        await chrome.debugger.detach(target).catch(() => {
        });
      }
    }
  }
  var generationUiMutex = new FlowUiMutex();
  var generationAdmissionMutex = new FlowUiMutex();
  var dispatchT2iBatch = createT2iBatchDispatch(generationAdmissionMutex, {
    // 2026-11-05: x2–x4 runs through the Flow UI composer. The direct ogiZ0b batch
    // RPC returned [5] on every recorded attempt; there is no fallback to it.
    submit: (payload, requestId) => generateT2iCollectionViaFlowUi(payload, requestId),
    cancel: (projectId, mediaId) => handleCancel({ projectId, mediaId }),
    providerProjectVerified: async (projectId, mediaIds) => {
      const tab = await findFlowTab(projectId);
      if (!tab?.id || projectIdFromUrl(tab.url ?? "") !== projectId || tab.discarded) return false;
      return verifyT2iProviderMembership(projectId, mediaIds, async (rpcId, fReq) => {
        const response = await timeoutable(runFlowBatchPageRpc({ tabId: tab.id, rpcId, fReq }), REQUEST_TIMEOUT_MS);
        return response.text;
      });
    }
  });
  async function handleGenerate(payload, requestId) {
    if (payload.kind === "t2i" && payload.batchCount !== void 0 && payload.batchCount !== 1) {
      throw bridgeError(
        "INVALID_INPUT",
        "BATCH_OUTPUT_NOT_SUPPORTED: Text-to-Image x2\u2013x4 is blocked until its multi-image output contract is verified.",
        false
      );
    }
    const check = () => throwIfGenerationAborted(requestId);
    const lease = new FlowUiLease(generationUiMutex, check);
    const releaseGeneration = await generationAdmissionMutex.acquire(check);
    let releaseOnWorkSettlement = false;
    let watch;
    try {
      await lease.acquire();
      const watchedTab = await findFlowTab(payload.projectId).catch(() => void 0);
      const work = handleGenerateWithLease(payload, requestId, lease);
      releaseOnWorkSettlement = true;
      void work.finally(releaseGeneration).catch(() => void 0);
      if (watchedTab?.id === void 0) return await work;
      const watchedTabId = watchedTab.id;
      watch = watchFlowTab(watchedTabId, {
        getTab: (id) => chrome.tabs.get(id).catch(() => void 0),
        ping: async (id) => {
          const results = await chrome.scripting.executeScript({ target: { tabId: id }, func: () => true });
          return results?.[0]?.result === true;
        },
        addRemovedListener: (fn) => chrome.tabs.onRemoved.addListener(fn),
        removeRemovedListener: (fn) => chrome.tabs.onRemoved.removeListener(fn)
      });
      void work.finally(() => clearGenerationTabLost(requestId)).catch(() => void 0);
      return await Promise.race([
        work,
        watch.lost.catch((error) => {
          markGenerationTabLost(requestId, error);
          console.warn("[FlowGraph] Flow tab lost during generation:", error.message);
          throw error;
        })
      ]);
    } finally {
      watch?.stop();
      lease.yield();
      if (!releaseOnWorkSettlement) releaseGeneration();
    }
  }
  async function generateT2iCollectionViaFlowUi(payload, requestId) {
    const count = Number(payload.batchCount);
    const run = { count, stage: "preflight", matchedCount: 0, orphanIds: [] };
    const record = (outcome, error) => {
      const snapshot = run.network?.snapshot();
      const normalized = error === void 0 ? void 0 : normalizeError(error);
      recordT2iBatchDiagnostic({
        capability: "t2i",
        batchCount: count,
        outcome,
        at: (/* @__PURE__ */ new Date()).toISOString(),
        transport: "FLOW_UI",
        uiStage: outcome === "SUCCEEDED" ? "returned" : run.stage,
        rpcCount: snapshot?.rpcCount ?? 0,
        matchedCount: run.matchedCount,
        code: normalized?.code ?? null,
        reason: run.reason ?? normalized?.reason ?? null,
        rpcErrorCodes: snapshot?.rpcErrorCodes ?? [],
        requestShapes: snapshot?.requestShapes ?? [],
        returnedMediaIds: outcome === "SUCCEEDED" ? (run.refs ?? []).map((ref) => ref.mediaId) : run.orphanIds,
        variants: []
      });
    };
    const check = () => throwIfGenerationAborted(requestId);
    const lease = new FlowUiLease(generationUiMutex, check);
    let watch;
    try {
      if (!Number.isInteger(count) || count < 2 || count > 4) {
        throw bridgeError("INVALID_INPUT", "Flow UI image batch requires x2\u2013x4.", false);
      }
      if (!collectionPromptUsable(payload.prompt ?? "")) {
        throw bridgeError("INVALID_INPUT", "Image batch needs a prompt of at least 8 characters so its own Flow requests can be identified.", false);
      }
      await lease.acquire();
      const watchedTab = await findFlowTab(payload.projectId).catch(() => void 0);
      const work = handleGenerateWithLease({ ...payload, transportPreference: "FLOW_UI" }, requestId, lease, run);
      if (watchedTab?.id === void 0) {
        await work;
      } else {
        watch = watchFlowTab(watchedTab.id, {
          getTab: (id) => chrome.tabs.get(id).catch(() => void 0),
          ping: async (id) => {
            const results = await chrome.scripting.executeScript({ target: { tabId: id }, func: () => true });
            return results?.[0]?.result === true;
          },
          addRemovedListener: (fn) => chrome.tabs.onRemoved.addListener(fn),
          removeRemovedListener: (fn) => chrome.tabs.onRemoved.removeListener(fn)
        });
        void work.finally(() => clearGenerationTabLost(requestId)).catch(() => void 0);
        await Promise.race([
          work,
          watch.lost.catch((error) => {
            markGenerationTabLost(requestId, error);
            throw error;
          })
        ]);
      }
      const refs = run.refs;
      if (!refs || refs.length !== count) {
        throw bridgeError("BATCH_PROTOCOL_ERROR", "Flow UI image batch did not return a complete ordered collection.", false);
      }
      record("SUCCEEDED");
      return refs;
    } catch (error) {
      record("FAILED", error);
      throw Object.assign(error instanceof Error ? error : new Error(String(error)), { retryable: false });
    } finally {
      watch?.stop();
      lease.yield();
    }
  }
  async function handleGenerateWithLease(payload, requestId, lease, collection) {
    throwIfGenerationAborted(requestId);
    let tab = await findFlowTab(payload.projectId);
    if (!tab || tab.id === void 0) throw bridgeError("NO_FLOW_TAB", "No Google Flow tab is open.", false);
    let tabId = tab.id;
    const expectedProjectId = projectIdFromUrl(tab.url ?? "");
    if (!expectedProjectId || expectedProjectId !== payload.projectId) {
      throw bridgeError(
        "PROJECT_MISMATCH",
        `Active Google Flow tab project (${expectedProjectId || "none"}) does not match request projectId (${payload.projectId}).`,
        false
      );
    }
    if (payload.kind === "imageUpscale") {
      await ensureFlowContentScript(tabId);
      return generateImageUpscaleViaFlowUi(tab, payload, requestId);
    }
    const isDirectApiPath = payload.kind === "videoUpscale" || payload.kind === "upscale";
    if (isDirectApiPath) {
      return generateApi(payload, requestId);
    }
    tab = await ensureFlowProjectComposerReady(tab, payload.projectId);
    if (tab.id === void 0) throw bridgeError("NO_FLOW_TAB", "No Google Flow tab is open.", false);
    tabId = tab.id;
    await ensureFlowContentScript(tabId);
    const capabilityRoute = resolveFlowCapabilityRoute(payload);
    if (payload.kind === "t2i" && !collection && capabilityRoute.primary === "BATCH_RPC" && batchRouteAllowed()) {
      try {
        return await flowBatch.generateT2iViaBatch(payload, requestId);
      } catch (error) {
        const batchError = toFlowBatchBridgeError(error);
        const code = String(batchError.code ?? "BATCH_RPC_UNAVAILABLE");
        if (capabilityRoute.fallback !== "FLOW_UI" || !mayFallbackFromBatch(code, batchError.reason)) {
          throw batchError;
        }
        noteBatchRouteUnavailable();
        console.info(
          `[FlowGraph] Batch T2I unavailable (${code}); falling back to verified Flow UI transport.`
        );
      }
    }
    if (payload.kind === "t2v" && capabilityRoute.primary === "BATCH_RPC" && batchRouteAllowed()) {
      try {
        return await flowBatch.generateT2vViaBatch(payload, requestId);
      } catch (error) {
        const batchError = toFlowBatchBridgeError(error);
        recordBatchDiagnostic("t2v", batchError);
        const code = String(batchError.code ?? "BATCH_RPC_UNAVAILABLE");
        if (capabilityRoute.fallback !== "FLOW_UI" || !mayFallbackFromBatch(code, batchError.reason)) {
          throw batchError;
        }
        noteBatchRouteUnavailable();
        console.info(
          `[FlowGraph] Batch Omni T2V unavailable (${code}); falling back to verified Flow UI transport.`
        );
      }
    }
    if (payload.kind === "i2v" && capabilityRoute.primary === "BATCH_RPC" && batchRouteAllowed()) {
      try {
        return await flowBatch.generateI2vViaBatch(payload, requestId);
      } catch (error) {
        const batchError = toFlowBatchBridgeError(error);
        recordBatchDiagnostic("i2v", batchError);
        const code = String(batchError.code ?? "BATCH_RPC_UNAVAILABLE");
        if (capabilityRoute.fallback !== "FLOW_UI" || !mayFallbackFromBatch(code, batchError.reason)) {
          throw batchError;
        }
        noteBatchRouteUnavailable();
        console.info(
          `[FlowGraph] Batch Omni I2V unavailable (${code}); falling back to verified Flow UI transport.`
        );
      }
    }
    if (payload.kind === "interpolation" && capabilityRoute.primary === "BATCH_RPC" && batchRouteAllowed()) {
      try {
        return await flowBatch.generateInterpolationViaBatch(payload, requestId);
      } catch (error) {
        const batchError = toFlowBatchBridgeError(error);
        recordBatchDiagnostic("interpolation", batchError);
        const code = String(batchError.code ?? "BATCH_RPC_UNAVAILABLE");
        if (capabilityRoute.fallback !== "FLOW_UI" || !mayFallbackFromBatch(code, batchError.reason)) {
          throw batchError;
        }
        noteBatchRouteUnavailable();
        console.info(
          `[FlowGraph] Batch Omni First+Last unavailable (${code}); falling back to verified Flow UI transport.`
        );
      }
    }
    if (payload.kind === "reference" && capabilityRoute.primary === "BATCH_RPC" && batchRouteAllowed()) {
      try {
        return await flowBatch.generateReferenceVideoViaBatch(payload, requestId);
      } catch (error) {
        const batchError = toFlowBatchBridgeError(error);
        recordBatchDiagnostic("reference", batchError);
        const code = String(batchError.code ?? "BATCH_RPC_UNAVAILABLE");
        if (capabilityRoute.fallback !== "FLOW_UI" || !mayFallbackFromBatch(code, batchError.reason)) {
          throw batchError;
        }
        noteBatchRouteUnavailable();
        console.info(
          `[FlowGraph] Batch Omni Reference Video unavailable (${code}); falling back to verified Flow UI transport.`
        );
      }
    }
    const composerTab = await ensureFlowProjectComposerReady(tab, payload.projectId);
    await ensureFlowContentScript(tabId);
    const prompt = (payload.prompt ?? (payload.kind === "videoUpscale" || payload.kind === "upscale" ? "High quality detailed upscale" : "")).trim();
    if (!prompt) {
      throw bridgeError(
        "INVALID_INPUT",
        `Refusing to generate: the ${payload.kind ?? "unknown"} node produced an empty prompt. Connect a Prompt node (or set a prompt on the node) instead of letting the UI fall back to a placeholder.`,
        false
      );
    }
    if (payload.kind === "extend") {
      const needle = prompt.replace(/\s+/g, " ").trim().slice(0, 48).toLowerCase();
      const sceneClipId = await chrome.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        args: [needle],
        func: (expected) => {
          if (!location.pathname.includes("/scene/") || !expected) return null;
          if (!(document.body.innerText || "").toLowerCase().includes(expected)) return null;
          const ids = [];
          for (const entry of performance.getEntriesByType("resource")) {
            const match = String(entry.name).match(/\/video\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
            if (match) ids.push(match[1].toLowerCase());
          }
          const fresh = [...new Set(ids)];
          return fresh.length ? fresh[fresh.length - 1] : null;
        }
      }).then((results) => results?.[0]?.result ?? null).catch(() => null);
      if (sceneClipId) {
        return completeGenerate(requestId, {
          mediaId: sceneClipId,
          type: "VIDEO",
          projectId: payload.projectId,
          completedViaUi: true
        }, payload.projectId);
      }
    }
    const galleryUrl = (composerTab.url ?? tab.url ?? "").replace(/\/edit\/[0-9a-zA-Z_-]+.*$/, "");
    const target = { tabId };
    let attached = false;
    let attachFailure = "";
    const { assertScalarReadyToSubmit } = await syncAndVerifyBeforeGenerate(composerTab, { ...payload, prompt });
    throwIfGenerationAborted(requestId);
    try {
      await chrome.debugger.attach(target, "1.3");
      attached = true;
    } catch (error) {
      const message = normalizeError(error).message;
      if (/already attached/i.test(message)) {
        attached = true;
      } else {
        attachFailure = message;
      }
    }
    if (attached) {
      try {
        await ensureInputReachable(target);
      } catch (error) {
        attachFailure = normalizeError(error).message;
        attached = false;
      }
    }
    if (attached) {
      const evalOnPage = async (expression) => {
        try {
          const res = await debuggerSendCommand(target, "Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
          return res?.result?.value;
        } catch {
          return void 0;
        }
      };
      const clickAt = (x, y) => cdpClickAt(target, x, y, 80, requestId);
      const setComposerMode = async (kind) => {
        const wantVideo = isVideoKind(kind);
        const currentStatus = await evalOnPage(`(() => {
        const btn = document.querySelector('button.settings-trigger-button');
        const text = btn ? (btn.innerText || '').replace(/\\s+/g, ' ').trim().toLowerCase() : '';
        const isVideo = text.includes('video') || text.includes('veo') || text.includes('omni');
        return { isVideo, text };
      })()`);
        if (canSubmitGenerateWithComposerMode({ kind, liveChipText: currentStatus?.text })) {
          return currentStatus?.text ?? "";
        }
        const triggerCoords = await evalOnPage(`(() => {
        const btn = document.querySelector('button.settings-trigger-button');
        if (!btn) return { ok: false };
        const rect = btn.getBoundingClientRect();
        return { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`);
        if (triggerCoords?.ok && triggerCoords.x !== void 0 && triggerCoords.y !== void 0) {
          await clickAt(triggerCoords.x, triggerCoords.y);
          await waitWhileNotAborted(400, requestId);
        }
        const tabCoords = await evalOnPage(`(() => {
        const pane = document.querySelector('.cdk-overlay-pane');
        const buttons = pane ? Array.from(pane.querySelectorAll('button, [role="tab"], [role="radio"], .mat-button-toggle-button')) : [];
        const wantedTab = buttons.find((b) => {
          const text = (b.innerText || '').toLowerCase();
          return ${wantVideo} ? (text.includes('video') || text.includes('videocam')) : (text.includes('h\xECnh \u1EA3nh') || text.includes('image'));
        });
        if (!wantedTab) {
          return { ok: false, tabs: buttons.map(b => (b.innerText || '').trim().slice(0, 30)) };
        }
        const rect = wantedTab.getBoundingClientRect();
        return { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`);
        if (tabCoords?.ok && tabCoords.x !== void 0 && tabCoords.y !== void 0) {
          await clickAt(tabCoords.x, tabCoords.y);
          await waitWhileNotAborted(400, requestId);
        }
        await evalOnPage(`(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
      })()`);
        await waitWhileNotAborted(200, requestId);
        const after = await evalOnPage(`(() => {
        const btn = document.querySelector('button.settings-trigger-button');
        const text = btn ? (btn.innerText || '').replace(/\\s+/g, ' ').trim().toLowerCase() : '';
        const isVideo = text.includes('video') || text.includes('veo') || text.includes('omni');
        return { isVideo, text };
        })()`);
        if (!canSubmitGenerateWithComposerMode({ kind, liveChipText: after?.text })) {
          throw bridgeError(
            "INVALID_INPUT",
            `Composer mode does not match ${wantVideo ? "video" : "image"} (chip: ${after?.text || "none"}). Generation aborted.`,
            false
          );
        }
        return after?.text ?? "";
      };
      const readMediaIds = () => evalOnPage(`
      (() => {
        const ids = new Set();
        const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
        const take = (value) => {
          const text = String(value || '');
          if (UUID.test(text)) ids.add(text.match(UUID)[0]);
        };
        // New Angular Flow UI (flow.google.com): media elements expose the raw
        // UUID via data-media-id, and image/video src points at a /asb/ proxy
        // that does NOT contain the id. Read the attribute directly so polling
        // detects freshly generated media instead of timing out.
        document.querySelectorAll('[data-media-id]').forEach((el) => take(el.getAttribute('data-media-id')));
        // Image tiles sometimes nest the id only on child img / aria hooks.
        document.querySelectorAll('flow-image-tile, flow-tile-container, [role="listitem"]').forEach((tile) => {
          take(tile.getAttribute('data-media-id'));
          tile.querySelectorAll('[data-media-id], img, a').forEach((el) => {
            take(el.getAttribute('data-media-id'));
            take(el.getAttribute('aria-label'));
            take(el.getAttribute('href'));
          });
        });
        // Legacy labs.google/fx UI + new Angular Flow CDN URLs:
        document.querySelectorAll('img, video, a').forEach((el) => {
          const src = el.currentSrc || el.src || el.href || '';
          const m = src.match(/getMediaUrlRedirect\\?name=([0-9a-f-]{36})/i)
            || src.match(/\\/media\\/([0-9a-f-]{36})/i)
            || src.match(/flow-content\\.google\\/image\\/([0-9a-f-]{36})/i)
            || src.match(/\\/image\\/([0-9a-f-]{36})/i);
          if (m && m[1]) ids.add(m[1]);
        });
        return Array.from(ids);
      })()
    `);
      const POSTER_TOKEN_JS = `
      ((el) => {
        const s = el.currentSrc || el.src || '';
        if (!s) return '';
        try {
          const u = new URL(s, location.href);
          const asb = u.pathname.match(/\\/asb\\/([A-Za-z0-9_-]+)/);
          if (asb) return 'asb:' + asb[1];
          return 'p:' + u.host + u.pathname;
        } catch { return 'r:' + s.split('?')[0].slice(-80); }
      })`;
      const readVideoPosterTokens = () => evalOnPage(`
      (() => {
        const key = ${POSTER_TOKEN_JS};
        return Array.from(document.querySelectorAll('flow-video-tile')).map((t) => {
          const img = t.querySelector('img');
          return img ? key(img) : '';
        });
      })()
    `);
      const openVideoTileAndGetId = async (pick, keepEditorIf) => {
        const pos = await evalOnPage(`((sel) => {
        const key = ${POSTER_TOKEN_JS};
        const tiles = Array.from(document.querySelectorAll('flow-video-tile'));
        let t = null;
        if (sel.token !== undefined) {
          t = tiles.find((x) => { const i = x.querySelector('img'); return i && key(i) === sel.token; }) || null;
        } else if (sel.index !== undefined) {
          t = tiles[sel.index] || null;
        }
        if (!t) return null;
        t.scrollIntoView?.({ block: 'center', inline: 'center' });
        const b = t.getBoundingClientRect();
        if (b.width < 10 || b.height < 10) return null;
        return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
      })(${JSON.stringify(pick)})`);
        if (!pos) return void 0;
        const startHref = await evalOnPage(`location.href`) ?? "";
        const startEditId = startHref.match(/\/edit\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)?.[1];
        throwIfGenerationAborted(requestId);
        await clickAt(pos.x, pos.y);
        for (let k = 0; k < 15; k += 1) {
          throwIfGenerationAborted(requestId);
          await waitWhileNotAborted(400, requestId);
          const href = await evalOnPage(`location.href`);
          const m = href && href.match(/\/edit\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
          if (!m || !m[1] || m[1] === startEditId) continue;
          const editorPrompt = await evalOnPage(`(async () => {
          const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim();
          const PLACEHOLDER = ${JSON.stringify(EDITOR_PLACEHOLDER_PREFIXES)};
          const isPlaceholder = (t) => PLACEHOLDER.some((p) => t.toLowerCase().startsWith(p));
          const read = () => {
            for (const s of ['flow-expandable-prompt', '.prompt-text', '.expandable-prompt-container']) {
              for (const el of document.querySelectorAll(s)) {
                const t = norm(el.textContent);
                if (t.length > 3 && !isPlaceholder(t)) return t;
              }
            }
            return '';
          };
          // The editor hydrates asynchronously after navigation; give it a beat.
          for (let k = 0; k < 10; k += 1) {
            const t = read();
            if (t) return t.slice(0, 2000);
            await new Promise((resolve) => setTimeout(resolve, 500));
          }
          return '';
        })()`) ?? "";
          if (!keepEditorIf?.(editorPrompt)) {
            await debuggerSendCommand(target, "Page.navigate", { url: galleryUrl }).catch(() => {
            });
            await waitWhileNotAborted(3e3, requestId);
          }
          return { mediaId: m[1], editorPrompt };
        }
        if (!startEditId) {
          await debuggerSendCommand(target, "Page.navigate", { url: galleryUrl }).catch(() => {
          });
          await waitWhileNotAborted(3e3, requestId);
        }
        return void 0;
      };
      try {
        const beforeIds = await readMediaIds() ?? [];
        const beforeVidTokens = await readVideoPosterTokens() ?? [];
        throwIfGenerationAborted(requestId);
        await setComposerMode(payload.kind);
        const exactStartAlreadyBound = payload.kind === "i2v" && payload.startImage?.mediaId ? Boolean((await evalOnPage(
          `(${FLOW_FRAME_BINDING_SRC})(${JSON.stringify(payload.startImage.mediaId)}, ${JSON.stringify(payload.projectId)}, 'start')`
        ))?.ok) : false;
        if (payload.kind === "i2v" && !exactStartAlreadyBound) {
          const startImageId = payload.startImage?.mediaId;
          if (!startImageId) throw bridgeError("INVALID_INPUT", "Image-to-Video requires startImage.mediaId.", false);
          await pollUntil(async () => Boolean((await evalOnPage(
            `(${FLOW_EXACT_TILE_READY_SRC})(${JSON.stringify(startImageId)})`
          ))?.ready), { timeoutMs: START_FRAME_TILE_READY_TIMEOUT_MS, intervalMs: 400 });
          const mediaCenter = await evalOnPage(`((mediaId) => {
          const candidates = Array.from(document.querySelectorAll('img, video, a, [data-media-id]'));
          const matchesMediaId = (el) => {
            const values = [
              el.getAttribute?.('data-media-id'),
              el.getAttribute?.('src'),
              el.getAttribute?.('href'),
              el.currentSrc,
              el.src,
              el.href,
            ].filter(Boolean).map(String);
            return values.some((value) => value.includes(mediaId));
          };
          const mediaEl = candidates.find(matchesMediaId);
          if (!mediaEl) return { ok: false, reason: 'source-media-not-found' };
          const tile = mediaEl.closest?.('[role="button"]') || mediaEl.parentElement;
          if (!tile) return { ok: false, reason: 'source-media-not-clickable' };
          tile.scrollIntoView?.({ block: 'center', inline: 'center' });
          const rect = tile.getBoundingClientRect();
          if (!rect.width || !rect.height) return { ok: false, reason: 'tile-not-visible' };
          return { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        })(${JSON.stringify(startImageId)})`);
          if (!mediaCenter?.ok || mediaCenter.x === void 0 || mediaCenter.y === void 0) {
            throw bridgeError(
              "MEDIA_FAILED",
              `Could not locate upstream image ${startImageId} in the Google Flow UI (${mediaCenter?.reason ?? "unknown"}).`,
              true
            );
          }
          await debuggerSendCommand(target, "Input.dispatchMouseEvent", {
            type: "mouseMoved",
            x: mediaCenter.x,
            y: mediaCenter.y
          });
          await waitWhileNotAborted(500, requestId);
          const moreVert = await evalOnPage(`((mediaId) => {
          const candidates = Array.from(document.querySelectorAll('img, video, a, [data-media-id]'));
          const matchesMediaId = (el) => {
            const values = [
              el.getAttribute?.('data-media-id'),
              el.getAttribute?.('src'),
              el.getAttribute?.('href'),
              el.currentSrc,
              el.src,
              el.href,
            ].filter(Boolean).map(String);
            return values.some((value) => value.includes(mediaId));
          };
          const mediaEl = candidates.find(matchesMediaId);
          if (!mediaEl) return { ok: false, reason: 'source-media-not-found' };
          const tile = mediaEl.closest?.('[role="button"]') || mediaEl.parentElement;
          if (!tile) return { ok: false, reason: 'source-media-not-clickable' };
          const btn = Array.from(tile.querySelectorAll('button'))
            .find((b) => (b.innerText || '').includes('Kh\xE1c') || (b.textContent || '').includes('more_vert'));
          if (!btn) return { ok: false, reason: 'tile-menu-button-not-found' };
          const rect = btn.getBoundingClientRect();
          if (!rect.width || !rect.height) return { ok: false, reason: 'tile-menu-button-not-visible' };
          return { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        })(${JSON.stringify(startImageId)})`);
          if (!moreVert?.ok || moreVert.x === void 0 || moreVert.y === void 0) {
            throw bridgeError(
              "MEDIA_FAILED",
              `Upstream image ${startImageId} tile "more_vert" action not found (${moreVert?.reason ?? "unknown"}).`,
              true
            );
          }
          await clickAt(moreVert.x, moreVert.y);
          await waitWhileNotAborted(600, requestId);
          const motionItem = await evalOnPage(`(() => {
          for (const menu of Array.from(document.querySelectorAll('[role="menu"][data-state="open"], [role="dialog"][data-state="open"], [data-radix-menu-content], .cdk-overlay-pane'))) {
            const item = Array.from(menu.querySelectorAll('[role="menuitem"], button'))
              .find((it) => (it.innerText || '').includes('T\u1EA1o \u1EA3nh \u0111\u1ED9ng') || (it.innerText || '').includes('motion_blur'));
            if (item) {
              const rect = item.getBoundingClientRect();
              if (!rect.width || !rect.height) continue;
              return { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
            }
          }
          return { ok: false, reason: 'tile-motion-item-not-found' };
        })()`);
          if (!motionItem?.ok || motionItem.x === void 0 || motionItem.y === void 0) {
            throw bridgeError(
              "MEDIA_FAILED",
              `Upstream image ${startImageId} "T\u1EA1o \u1EA3nh \u0111\u1ED9ng" menu item not found (${motionItem?.reason ?? "unknown"}).`,
              true
            );
          }
          await clickAt(motionItem.x, motionItem.y);
          await waitWhileNotAborted(300, requestId);
          const bindCheckExpression = `(${FLOW_FRAME_BINDING_SRC})(${JSON.stringify(startImageId)}, ${JSON.stringify(payload.projectId)}, 'start')`;
          let bindCheck;
          await pollUntil(async () => {
            throwIfGenerationAborted(requestId);
            bindCheck = await evalOnPage(bindCheckExpression);
            return Boolean(bindCheck?.ok);
          }, { timeoutMs: START_FRAME_BIND_VERIFY_TIMEOUT_MS });
          if (!bindCheck?.ok) {
            throw bridgeError(
              "MEDIA_FAILED",
              `Upstream image ${startImageId} was not bound as the Flow video start image (${bindCheck?.reason ?? "unknown"}).`,
              true
            );
          }
        }
        const safePrompt = expectedSubmittedPrompt(prompt);
        const normalizedPrompt = safePrompt;
        const readComposerText = async () => String(await evalOnPage(`(() => {
        const ed = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
          || document.querySelector('.ProseMirror[contenteditable="true"]')
          || document.querySelector('[role="textbox"][contenteditable="true"]');
        return ed?.innerText || ed?.textContent || '';
      })()`) ?? "");
        let promptCommitted = composerPromptMatchesExpected(await readComposerText(), normalizedPrompt);
        const assertPromptReadyToSubmit = async () => {
          throwIfGenerationAborted(requestId);
          if (payload.kind === "t2v") await ensureT2VComposerClean(tab, payload.projectId, "verify");
          throwIfGenerationAborted(requestId);
          if (!composerPromptMatchesExpected(await readComposerText(), normalizedPrompt)) {
            throw bridgeError(
              "INVALID_INPUT",
              "Composer prompt does not match the submitted prompt. Generation aborted.",
              false
            );
          }
        };
        const extendForwardRun = isExtendForwardPayload(payload);
        const assertExtendModeReadyToSubmit = async () => {
          throwIfGenerationAborted(requestId);
          let chip = String(await evalOnPage(EXTEND_CHIP_TEXT_EXPRESSION) ?? "");
          if (!chip) {
            const again = await evalOnPage(EXTEND_ENGAGE_EXPRESSION);
            console.info("[FlowGraph] extend re-engage before submit", JSON.stringify(again ?? {}));
            chip = String(again?.chip ?? "");
          }
          if (!chip) {
            throw bridgeError(
              "MEDIA_FAILED",
              'EXTEND_MODE_NOT_ENGAGED: Flow left Extend ("M\u1EDF r\u1ED9ng") mode before Generate, so nothing was submitted.',
              false
            );
          }
          if (payload.modelLabel) {
            console.info("[FlowGraph Sync] Extend uses Flow-committed model", JSON.stringify({ requested: payload.modelLabel, committed: extendChipModelLabel(chip) }));
          }
        };
        const assertModeReadyToSubmit = async () => {
          if (extendForwardRun) return assertExtendModeReadyToSubmit();
          throwIfGenerationAborted(requestId);
          const chip = String(await evalOnPage(`(() => {
          const btn = document.querySelector('button.settings-trigger-button');
          return btn ? (btn.innerText || '').replace(/\\s+/g, ' ').trim() : '';
        })()`) ?? "");
          if (!canSubmitGenerateWithComposerMode({ kind: payload.kind, liveChipText: chip })) {
            throw bridgeError(
              "INVALID_INPUT",
              `Composer mode does not match ${payload.kind} (chip: ${chip || "none"}). Generation aborted.`,
              false
            );
          }
        };
        const assertModelReadyToSubmit = async () => {
          throwIfGenerationAborted(requestId);
          if (!payload.modelLabel) return;
          if (extendForwardRun) return;
          await bindRealtimeModelCached(tab, payload.modelLabel, { kind: payload.kind });
          throwIfGenerationAborted(requestId);
        };
        const assertMediaReadyToSubmit = async () => {
          throwIfGenerationAborted(requestId);
          if (payload.kind === "i2v") {
            const proof = await evalOnPage(
              `(${FLOW_FRAME_BINDING_SRC})(${JSON.stringify(payload.startImage?.mediaId ?? "")}, ${JSON.stringify(payload.projectId)}, 'start')`
            );
            if (!proof?.ok) {
              throw bridgeError("MEDIA_FAILED", `Exact Start Frame changed before Generate (${proof?.reason ?? "unverified"}). Nothing was submitted.`, false);
            }
          }
          if (payload.kind === "interpolation") {
            const startId = payload.startImage?.mediaId;
            const endId = payload.endImage?.mediaId;
            const startBound = !startId || Boolean((await evalOnPage(
              `(${FLOW_FRAME_BINDING_SRC})(${JSON.stringify(startId)}, ${JSON.stringify(payload.projectId)}, 'start')`
            ))?.ok);
            const endBound = !endId || Boolean((await evalOnPage(
              `(${FLOW_FRAME_BINDING_SRC})(${JSON.stringify(endId)}, ${JSON.stringify(payload.projectId)}, 'end')`
            ))?.ok);
            if (!canSubmitGenerateWithMediaBindings({
              kind: "interpolation",
              hasStart: Boolean(startId),
              hasEnd: Boolean(endId),
              startBound,
              endBound
            })) {
              throw bridgeError(
                "MEDIA_FAILED",
                `Interpolation frames were not verified before Generate (start ${startId ?? "none"} bound=${startBound}, end ${endId ?? "none"} bound=${endBound}).`,
                false
              );
            }
          }
          if (payload.kind === "reference" && payload.imageRefs && payload.imageRefs.length > 0) {
            const expected = payload.imageRefs.map((ref) => ref.mediaId);
            const applied = await evalOnPage(`(() => {
            const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
            const editor = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
              || document.querySelector('.ProseMirror[contenteditable="true"]')
              || document.querySelector('[role="textbox"][contenteditable="true"]');
            if (!editor) return [];
            const editorRect = editor.getBoundingClientRect();
            const swap = [...document.querySelectorAll('button')].find((button) =>
              [...button.querySelectorAll('i.google-symbols, .google-symbols, i.material-icons')]
                .some((icon) => (icon.textContent || '').trim() === 'swap_horiz'));
            const frameRoots = [swap?.previousElementSibling, swap?.nextElementSibling].filter(Boolean);
            const ids = [...document.querySelectorAll('button')]
              .filter((button) => [...button.querySelectorAll('i.google-symbols, .google-symbols')]
                .some((icon) => (icon.textContent || '').trim() === 'cancel'))
              .filter((button) => !frameRoots.some((root) => root.contains(button)))
              .filter((button) => {
                const rect = button.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0 && rect.width <= 90 && rect.height <= 90
                  && rect.bottom >= editorRect.top - 220 && rect.top <= editorRect.bottom + 80;
              })
              .map((button) => [...button.querySelectorAll('img, video, [data-media-id]')]
                .flatMap((element) => [
                  element.getAttribute?.('data-media-id'), element.getAttribute?.('src'),
                  element.currentSrc, element.src,
                ].filter(Boolean).map(String))
                .map((value) => value.match(uuid)?.[0]).find(Boolean))
              .filter(Boolean);
            return [...new Set(ids)];
          })()`) ?? [];
            const referenceBound = referenceMediaExactlyBound(expected, applied);
            if (!canSubmitGenerateWithMediaBindings({
              kind: "reference",
              hasRefs: true,
              referenceBound
            })) {
              throw bridgeError(
                "MEDIA_FAILED",
                `Flow Reference Media was not verified before Generate (requested ${expected.join(", ")}, bound ${applied.join(", ")}).`,
                false
              );
            }
          }
        };
        if (!promptCommitted) {
          await timeoutable(chrome.tabs.sendMessage(tabId, {
            type: "FLOWGRAPH_SYNC_SUPPRESS_ECHO",
            field: "prompt",
            value: normalizedPrompt
          }), 2e3).catch(() => void 0);
          const editor = await evalOnPage(`(() => {
          const ed = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
            || document.querySelector('.ProseMirror[contenteditable="true"]')
            || document.querySelector('[role="textbox"][contenteditable="true"]');
          if (!ed) return { ok: false };
          ed.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
          const rect = ed.getBoundingClientRect();
          return rect.width && rect.height
            ? { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
            : { ok: false };
        })()`);
          if (editor?.ok && editor.x !== void 0 && editor.y !== void 0) {
            await clickAt(editor.x, editor.y);
            await waitWhileNotAborted(200, requestId);
            await debuggerSendCommand(target, "Input.dispatchKeyEvent", {
              type: "keyDown",
              key: "Control",
              code: "ControlLeft",
              windowsVirtualKeyCode: 17
            });
            await debuggerSendCommand(target, "Input.dispatchKeyEvent", {
              type: "rawKeyDown",
              key: "a",
              code: "KeyA",
              windowsVirtualKeyCode: 65,
              modifiers: 2
            });
            await debuggerSendCommand(target, "Input.dispatchKeyEvent", {
              type: "keyUp",
              key: "a",
              code: "KeyA",
              windowsVirtualKeyCode: 65,
              modifiers: 2
            });
            await debuggerSendCommand(target, "Input.dispatchKeyEvent", {
              type: "keyUp",
              key: "Control",
              code: "ControlLeft",
              windowsVirtualKeyCode: 17
            });
            await waitWhileNotAborted(80, requestId);
            await debuggerSendCommand(target, "Input.insertText", { text: safePrompt });
            await waitWhileNotAborted(400, requestId);
            await evalOnPage(`(() => {
            const ed = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
              || document.querySelector('.ProseMirror[contenteditable="true"]')
              || document.querySelector('[role="textbox"][contenteditable="true"]');
            if (ed) {
              ed.focus();
              document.execCommand('insertText', false, ' ');
              document.execCommand('delete', false);
              ed.dispatchEvent(new Event('input', { bubbles: true }));
              ed.dispatchEvent(new Event('change', { bubbles: true }));
            }
          })()`);
          }
        }
        const promptDeadline = Date.now() + 4e3;
        while (Date.now() < promptDeadline) {
          promptCommitted = composerPromptMatchesExpected(await readComposerText(), normalizedPrompt);
          if (promptCommitted) break;
          await waitWhileNotAborted(150, requestId);
        }
        if (!promptCommitted) {
          await assertPromptReadyToSubmit();
        }
        await waitWhileNotAborted(1200, requestId);
        let generateButton = null;
        for (let attempt = 0; attempt < 12; attempt++) {
          throwIfGenerationAborted(requestId);
          generateButton = await evalOnPage(`(() => {
          const buttons = Array.from(document.querySelectorAll('button'));
          const gen = buttons.find((button) => {
            const aria = (button.getAttribute('aria-label') || '').trim().toLowerCase();
            if (button.classList.contains('generate-icon-button')
              || /b\u1EAFt \u0111\u1EA7u t\u1EA1o|start creat|begin creat/.test(aria)) {
              return true;
            }
            const icon = Array.from(button.querySelectorAll('i.google-symbols, .google-symbols'))
              .find((candidate) => (candidate.textContent || '').trim() === 'arrow_forward');
            return Boolean(icon);
          });
          if (!gen) {
            const warning = buttons.find((button) => {
              const r = button.getBoundingClientRect();
              if (!r.width || !r.height) return false;
              const aria = (button.getAttribute('aria-label') || '').trim();
              return button.classList.contains('prompt-warning-button')
                || /kh\xF4ng \u0111\u1EE7 t\xEDn d\u1EE5ng|insufficient credits?|not enough credits?/i.test(aria);
            });
            if (warning) {
              return {
                ok: false,
                reason: 'insufficient-credits',
                detail: (warning.getAttribute('aria-label') || warning.textContent || 'Insufficient credits').trim(),
              };
            }
            return { ok: false, reason: 'generate-button-not-found' };
          }

          // If disabled, click editor or dispatch input event to ensure Angular notices prompt commit
          if (gen.disabled || gen.getAttribute('aria-disabled') === 'true') {
            const ed = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
              || document.querySelector('.ProseMirror[contenteditable="true"]')
              || document.querySelector('[role="textbox"][contenteditable="true"]');
            if (ed) {
              ed.dispatchEvent(new Event('input', { bubbles: true }));
              ed.dispatchEvent(new Event('change', { bubbles: true }));
            }
          }

          gen.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
          const rect = gen.getBoundingClientRect();
          if (!rect.width || !rect.height) return { ok: false, reason: 'generate-button-not-visible' };
          return {
            ok: !gen.disabled && gen.getAttribute('aria-disabled') !== 'true',
            reason: (gen.disabled || gen.getAttribute('aria-disabled') === 'true') ? 'generate-button-disabled' : undefined,
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
          };
        })()`);
          if (generateButton?.ok || generateButton?.reason === "insufficient-credits") break;
          await waitWhileNotAborted(600, requestId);
        }
        if (generateButton?.reason === "insufficient-credits") {
          throw bridgeError(
            "INSUFFICIENT_CREDITS",
            `Google Flow reported insufficient credits (${generateButton.detail || "not enough credits"}).`,
            false
          );
        }
        if (!generateButton?.ok || generateButton.x === void 0 || generateButton.y === void 0) {
          throw bridgeError(
            "INVALID_INPUT",
            `Google Flow Generate button is not ready (${generateButton?.reason ?? "unknown"}).`,
            true
          );
        }
        throwIfGenerationAborted(requestId);
        const measureGenerateButton = () => evalOnPage(`(() => {
          const gen = Array.from(document.querySelectorAll('button')).find((b) =>
            b.classList.contains('generate-icon-button'));
          if (!gen) return {};
          const rect = gen.getBoundingClientRect();
          if (!rect.width || !rect.height) return {};
          const x = rect.left + rect.width / 2;
          const y = rect.top + rect.height / 2;
          const hit = document.elementFromPoint(x, y);
          const hitOk = Boolean(hit && (hit === gen || gen.contains(hit)));
          return { x, y, disabled: Boolean(gen.disabled), hitOk };
        })()`);
        const clickAtCenter = (x, y) => cdpClickAt(target, x, y, 80, requestId);
        const promptConsumed = () => evalOnPage(`((expected) => {
          const ed = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
            || document.querySelector('.ProseMirror[contenteditable="true"]')
            || document.querySelector('[role="textbox"][contenteditable="true"]');
          if (!ed) return false;
          const text = (ed.textContent || '').replace(/\\s+/g, ' ').trim();
          return text.length === 0 || !text.includes(expected);
        })(${JSON.stringify(normalizedPrompt)})`);
        let submitAccepted = false;
        const submitTrace = [];
        const submitStartedAt = Date.now();
        const capturedMediaIds = [];
        const responseHintIds = [];
        const generateRequests = /* @__PURE__ */ new Map();
        const inputMediaIds = [
          payload.projectId,
          payload.startImage?.mediaId,
          payload.endImage?.mediaId,
          payload.videoInput?.mediaId,
          ...(payload.imageRefs ?? []).map((ref) => ref.mediaId)
        ].filter((id) => Boolean(id));
        let submitPostsLogged = 0;
        let flowNetworkErrorCode;
        const flowPostRequests = /* @__PURE__ */ new Map();
        let flowErrorBodiesRead = 0;
        const collectionNetwork = collection ? new FlowUiCollectionNetworkTracker(normalizedPrompt, inputMediaIds) : void 0;
        if (collection) collection.network = collectionNetwork;
        const observeCollectionNetwork = (method, p) => {
          if (!collectionNetwork || !p.requestId) return;
          const id = p.requestId;
          if (method === "Network.requestWillBeSent" && p.request?.url) {
            if (collectionNetwork.onRequestWillBeSent(id, p.request.url, p.request.method, p.request.postData) !== "NEEDS_POST_DATA") return;
            void debuggerSendCommand(target, "Network.getRequestPostData", { requestId: id }).then((reply) => collectionNetwork.onPostData(id, String(reply?.postData ?? ""))).catch(() => collectionNetwork.onPostData(id, void 0));
          } else if ((method === "Network.loadingFinished" || method === "Network.loadingFailed") && collectionNetwork.isTracked(id)) {
            if (method === "Network.loadingFailed") {
              collectionNetwork.onResponseBody(id, "");
              return;
            }
            void debuggerSendCommand(target, "Network.getResponseBody", { requestId: id }).then((reply) => {
              const r = reply ?? {};
              collectionNetwork.onResponseBody(id, r.base64Encoded ? atob(r.body ?? "") : String(r.body ?? ""));
            }).catch(() => collectionNetwork.onResponseBody(id, ""));
          }
        };
        const onGenerateNetwork = (source, method, params) => {
          if (source.tabId !== tabId) return;
          const p = params ?? {};
          observeCollectionNetwork(method, p);
          if (method === "Network.requestWillBeSent" && p.requestId && p.request?.url) {
            let path = "";
            try {
              const u = new URL(p.request.url);
              path = u.host + u.pathname;
            } catch {
              path = "";
            }
            if ((p.request.method ?? "").toUpperCase() === "POST" && submitPostsLogged < 20 && /googleapis|flow\.google/.test(path)) {
              submitPostsLogged += 1;
              console.info("[FlowGraph] submit POST", path);
            }
            if (isFlowGenerateRequest(p.request.url, p.request.method)) generateRequests.set(p.requestId, path);
            else if (isPromptCarryingBatchexecute(p.request.url, p.request.method, p.request.postData, normalizedPrompt)) {
              let rpc = "";
              try {
                rpc = new URL(p.request.url).searchParams.get("rpcids") ?? "";
              } catch {
                rpc = "";
              }
              generateRequests.set(p.requestId, `${path}?rpcids=${rpc}#be`);
              console.info("[FlowGraph] generate RPC detected", JSON.stringify({ path, rpc }));
              submitTrace.push(`rpc:${rpc}`);
              if (isExtendForwardPayload(payload) && extendSubmitUsedWrongRpc(rpc)) {
                console.warn("[FlowGraph] EXTEND_WRONG_RPC", JSON.stringify({ rpc }));
                submitTrace.push(`extend-wrong-rpc:${rpc}`);
              }
            } else if (p.request.hasPostData && !p.request.postData && /\/batchexecute\b/.test(p.request.url)) {
              const reqId = p.requestId;
              const reqUrl = p.request.url;
              void debuggerSendCommand(target, "Network.getRequestPostData", { requestId: reqId }).then((reply) => {
                const postData = String(reply?.postData ?? "");
                if (!isPromptCarryingBatchexecute(reqUrl, "POST", postData, normalizedPrompt)) return;
                let rpc = "";
                try {
                  rpc = new URL(reqUrl).searchParams.get("rpcids") ?? "";
                } catch {
                  rpc = "";
                }
                generateRequests.set(reqId, `${path}?rpcids=${rpc}#be`);
                flowPostRequests.delete(reqId);
                console.info("[FlowGraph] generate RPC detected", JSON.stringify({ path, rpc, lazy: true }));
                submitTrace.push(`rpc:${rpc}`);
              }).catch(() => void 0);
              flowPostRequests.set(p.requestId, path);
            } else if ((p.request.method ?? "").toUpperCase() === "POST" && /googleapis|flow\.google/.test(path)) flowPostRequests.set(p.requestId, path);
          } else if (method === "Network.responseReceived" && p.requestId) {
            const status = Number(params.response?.status ?? 0);
            if (status >= 400 && (generateRequests.has(p.requestId) || flowPostRequests.has(p.requestId))) {
              flowNetworkErrorCode = flowNetworkErrorCode ?? `http${status}`;
              submitTrace.push(`neterr:http${status}`);
            }
          } else if (method === "Network.loadingFinished" && p.requestId && flowPostRequests.has(p.requestId)) {
            const path = flowPostRequests.get(p.requestId);
            flowPostRequests.delete(p.requestId);
            if (flowErrorBodiesRead >= 60) return;
            flowErrorBodiesRead += 1;
            void debuggerSendCommand(target, "Network.getResponseBody", { requestId: p.requestId }).then((reply) => {
              const r = reply ?? {};
              const code = extractFlowErrorCode(r.base64Encoded ? atob(r.body ?? "") : String(r.body ?? ""));
              if (code && code !== flowNetworkErrorCode) {
                flowNetworkErrorCode = code;
                submitTrace.push(`neterr:${code}`);
                console.info("[FlowGraph] flow error code", JSON.stringify({ path, code }));
              }
            }).catch(() => void 0);
          } else if (method === "Network.loadingFinished" && p.requestId && generateRequests.has(p.requestId)) {
            const path = generateRequests.get(p.requestId);
            generateRequests.delete(p.requestId);
            void debuggerSendCommand(target, "Network.getResponseBody", { requestId: p.requestId }).then((reply) => {
              const r = reply ?? {};
              const body = r.base64Encoded ? atob(r.body ?? "") : String(r.body ?? "");
              const code = extractFlowErrorCode(body);
              if (code) {
                flowNetworkErrorCode = code;
                submitTrace.push(`neterr:${code}`);
              }
              if (path?.endsWith("#be")) {
                const hints = extractBatchexecuteUuids(body, inputMediaIds).slice(0, 8);
                for (const id of hints) if (!responseHintIds.includes(id)) responseHintIds.push(id);
                console.info("[FlowGraph] generate response captured", JSON.stringify({ path, ids: hints, hint: true, code, bytes: body.length }));
                submitTrace.push(`resphint${hints.length}`);
                return;
              }
              const ids = extractGeneratedMediaIds(body, inputMediaIds);
              for (const id of ids) if (!capturedMediaIds.includes(id)) capturedMediaIds.push(id);
              console.info("[FlowGraph] generate response captured", JSON.stringify({ path, ids }));
              submitTrace.push(`resp${ids.length}`);
            }).catch(() => void 0);
          }
        };
        if (activeGenerateNetworkListener) chrome.debugger.onEvent.removeListener(activeGenerateNetworkListener);
        activeGenerateNetworkListener = onGenerateNetwork;
        chrome.debugger.onEvent.addListener(onGenerateNetwork);
        await debuggerSendCommand(target, "Network.enable", {}).catch(() => void 0);
        const readFlowFailureCard = async () => await evalOnPage(`(()=>{
        const leaves=[...document.querySelectorAll('body *')].filter((e)=>e.children.length===0&&/^(Kh\xF4ng th\xE0nh c\xF4ng|Failed|Generation failed)$/i.test((e.textContent||'').trim())&&e.getBoundingClientRect().width>0);
        const last=leaves[leaves.length-1];
        if(!last)return {count:0,raw:'',rx:-1,ry:-1};
        let card=last;
        for(let i=0;i<6&&card.parentElement;i+=1){card=card.parentElement;if(card.querySelectorAll('button').length>=2)break;}
        const raw=[...card.querySelectorAll('*')].filter((e)=>e.children.length===0&&!e.closest('button,mat-icon,i,.material-icons,.material-symbols-outlined,.google-symbols')).map((e)=>(e.textContent||'').trim()).filter(Boolean).join(' \xB7 ').slice(0,300);
        const label=(b)=>((b.innerText||'')+' '+(b.getAttribute('aria-label')||'')+' '+(b.title||'')).trim();
        const btn=[...card.querySelectorAll('button')].find((b)=>/refresh|th\u1EED l\u1EA1i|retry/i.test(label(b))&&!/delete|undo|x\xF3a|ho\xE0n t\xE1c/i.test(label(b)));
        const r=btn?btn.getBoundingClientRect():null;
        return {count:leaves.length,raw,rx:r&&r.width>0?r.x+r.width/2:-1,ry:r&&r.width>0?r.y+r.height/2:-1};
      })()`) ?? { count: 0, raw: "", rx: -1, ry: -1 };
        let failCardsAtSubmit = (await readFlowFailureCard()).count;
        const composerSnapshot = () => evalOnPage(`(() => {
          const gen = Array.from(document.querySelectorAll('button')).find((b) =>
            b.classList.contains('generate-icon-button'));
          const ed = document.querySelector('.ProseMirror[contenteditable="true"]')
            || document.querySelector('[data-slate-editor="true"][contenteditable="true"]');
          const ae = document.activeElement;
          const chip = Array.from(document.querySelectorAll('.agent-mode-chip')).map((c) =>
            (c.getAttribute('aria-pressed') || c.className.includes('active') ? 'on' : 'off'))[0] || 'none';
          return 'focus=' + (ae ? ae.tagName + '.' + (typeof ae.className === 'string' ? ae.className.trim().split(/\\s+/)[0] : '') : 'null')
            + ' btn=' + (gen ? (gen.disabled ? 'dis' : 'en') : 'none')
            + ' tiles=' + document.querySelectorAll('[data-media-id]').length
            + ' agent=' + chip
            + ' ed=' + ((ed && ed.textContent) || '').replace(/\\s+/g, ' ').slice(0, 24);
        })()`);
        const composerDiag = () => evalOnPage(`(() => {
          const chip = Array.from(document.querySelectorAll('button'))
            .map((b) => (b.innerText || '').replace(/\\s+/g, ' ').trim())
            .find((t) => t.includes('Video \xB7') || t.includes('Nano Banana')) || 'nochip';
          const swap = Array.from(document.querySelectorAll('button')).find((b) =>
            Array.from(b.querySelectorAll('i,span')).some((i) => (i.textContent || '').trim() === 'swap_horiz'));
          const root = swap?.previousElementSibling;
          const bound = root ? (root.querySelector('img,video') ? 'bound' : 'empty') : 'noslot';
          return 'chip=' + chip.slice(0, 22) + ' slot=' + bound
            + ' vtiles=' + document.querySelectorAll('flow-video-tile').length
            + ' posters=' + Array.from(document.querySelectorAll('flow-video-tile img'))
              .filter((i) => Boolean(i.currentSrc || i.src)).length
            + ' tiles=' + document.querySelectorAll('[data-media-id]').length;
        })()`);
        if (collection) collection.stage = "submit";
        for (let attempt = 0; attempt < (payload.kind === "t2v" ? 1 : 4) && !submitAccepted; attempt += 1) {
          throwIfGenerationAborted(requestId);
          if (attempt > 0) await waitWhileNotAborted(1500, requestId);
          const measured = await measureGenerateButton();
          submitTrace.push(`a${attempt}:${measured === void 0 ? "EVAL_UNDEF" : `x${Math.round(measured.x ?? -1)}y${Math.round(measured.y ?? -1)}d${measured.disabled ? 1 : 0}h${measured.hitOk ? 1 : 0}`}`);
          const fresh = measured ?? {};
          if (fresh.x === void 0 || fresh.y === void 0) {
            continue;
          }
          if (fresh.disabled) {
            if (await promptConsumed()) {
              submitAccepted = true;
              break;
            }
            continue;
          }
          if (!fresh.hitOk) {
            continue;
          }
          throwIfGenerationAborted(requestId);
          await assertScalarReadyToSubmit();
          await assertModeReadyToSubmit();
          await assertModelReadyToSubmit();
          await assertPromptReadyToSubmit();
          await assertMediaReadyToSubmit();
          throwIfGenerationAborted(requestId);
          await clickAtCenter(fresh.x, fresh.y);
          for (let settle = 0; settle < 12 && !submitAccepted; settle += 1) {
            throwIfGenerationAborted(requestId);
            await waitWhileNotAborted(500, requestId);
            const consumed = await promptConsumed();
            if (settle === 2 || settle === 11) {
              const snap = await composerSnapshot();
              submitTrace.push(`a${attempt}s${settle}:${consumed === void 0 ? "EVAL_UNDEF" : consumed ? "CONSUMED" : "TYPED"}{${snap ?? "noeval"}}`);
            }
            if (consumed) submitAccepted = true;
          }
          if (collection) break;
          if (!submitAccepted && payload.kind !== "t2v") {
            await assertScalarReadyToSubmit();
            await assertModeReadyToSubmit();
            await assertModelReadyToSubmit();
            await assertPromptReadyToSubmit();
            await evalOnPage(`(() => {
            const ed = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
              || document.querySelector('.ProseMirror[contenteditable="true"]')
              || document.querySelector('[role="textbox"][contenteditable="true"]');
            if (ed) ed.focus();
          })()`);
            await waitWhileNotAborted(300, requestId);
            await assertMediaReadyToSubmit();
            throwIfGenerationAborted(requestId);
            await debuggerSendCommand(target, "Input.dispatchKeyEvent", {
              type: "rawKeyDown",
              key: "Enter",
              code: "Enter",
              windowsVirtualKeyCode: 13,
              nativeVirtualKeyCode: 13
            });
            await debuggerSendCommand(target, "Input.dispatchKeyEvent", {
              type: "keyUp",
              key: "Enter",
              code: "Enter",
              windowsVirtualKeyCode: 13,
              nativeVirtualKeyCode: 13
            });
            for (let settle = 0; settle < 12 && !submitAccepted; settle += 1) {
              throwIfGenerationAborted(requestId);
              await waitWhileNotAborted(500, requestId);
              if (await promptConsumed()) submitAccepted = true;
            }
            submitTrace.push(`a${attempt}enter:${submitAccepted ? "CONSUMED" : "TYPED"}`);
          }
        }
        if (!submitAccepted) {
          throw bridgeError(
            "PROVIDER_ERROR",
            `Flow submission is unconfirmed or its queue is full. Check the Flow tab before retrying; no automatic resubmit. Trace ${submitTrace.join(" | ")}`,
            false
          );
        }
        const pipelined = payload.kind === "t2v";
        if (pipelined) {
          await chrome.debugger.detach(target);
          attached = false;
          lease.yield();
        }
        const maxWaitMs = isVideoKind(payload.kind) ? MEDIA_WAIT_VIDEO_MS : MEDIA_WAIT_IMAGE_MS;
        const startMs = Date.now();
        let waitTick = 0;
        let lastAttributionMs = 0;
        const initialSet = new Set(beforeIds);
        const wantVideo = isVideoKind(payload.kind);
        let flowRecaptchaTimeoutAt = 0;
        const onFlowPageException = (source, method, params) => {
          if (source.tabId !== tabId || method !== "Runtime.exceptionThrown") return;
          if (!flowRecaptchaTimeoutAt && isFlowRecaptchaTimeoutException(params, submitStartedAt)) {
            flowRecaptchaTimeoutAt = Date.now();
            submitTrace.push(`w${Math.round((Date.now() - submitStartedAt) / 1e3)}s:flow-recaptcha-timeout`);
          }
        };
        chrome.debugger.onEvent.addListener(onFlowPageException);
        if (!pipelined) await debuggerSendCommand(target, "Runtime.enable").catch(() => void 0);
        let flowRetriesUsed = 0;
        const handleFlowFailure = async () => {
          if (pipelined) return;
          const card = await readFlowFailureCard();
          if (card.count <= failCardsAtSubmit) return;
          card.raw = card.raw.split(" \xB7 ").filter((part) => part.length < 12 || !normalizedPrompt.includes(part)).join(" \xB7 ");
          const kind = classifyFlowFailure(card.raw, flowNetworkErrorCode);
          submitTrace.push(`w${Math.round((Date.now() - submitStartedAt) / 1e3)}s:flow-fail:${kind}${flowNetworkErrorCode ? `:${flowNetworkErrorCode}` : ""}`);
          console.warn("[FlowGraph] Flow failure card", JSON.stringify({ kind, raw: card.raw, code: flowNetworkErrorCode, retriesUsed: flowRetriesUsed }));
          const plan = planFlowFailureResponse(kind, flowRetriesUsed);
          if (plan.action === "RETRY" && card.rx >= 0 && !collection) {
            await waitWhileNotAborted(plan.delayMs, requestId);
            throwIfGenerationAborted(requestId);
            const again = await readFlowFailureCard();
            if (again.count > failCardsAtSubmit && again.rx >= 0) {
              flowRetriesUsed += 1;
              await clickAtCenter(again.rx, again.ry);
              submitTrace.push(`retry${flowRetriesUsed}`);
              console.info("[FlowGraph] Flow retry clicked", JSON.stringify({ retry: flowRetriesUsed, afterMs: plan.delayMs }));
              await waitWhileNotAborted(3e3, requestId);
              failCardsAtSubmit = Math.min(again.count, (await readFlowFailureCard()).count);
              flowNetworkErrorCode = void 0;
              return;
            }
          }
          throw bridgeError(
            "MEDIA_FAILED",
            formatFlowFailureMessage({ kind, raw: card.raw, code: flowNetworkErrorCode, retries: flowRetriesUsed, trace: submitTrace.join(" | ") }),
            false
          );
        };
        try {
          const captchaGraceMs = 25e3;
          const detectInteractiveCaptcha = () => evalOnPage(
            `(()=>{for(const f of document.querySelectorAll('iframe')){if(!/recaptcha/i.test(f.src||''))continue;const r=f.getBoundingClientRect();if(r.width<120||r.height<40)continue;const cx=r.x+r.width/2,cy=r.y+r.height/2;if(cx<0||cy<0||cx>=innerWidth||cy>=innerHeight)continue;let el=f,vis=true;while(el){const cs=getComputedStyle(el);if(cs.display==='none'||cs.visibility==='hidden'||Number(cs.opacity)===0){vis=false;break}el=el.parentElement}if(!vis)continue;const hit=document.elementFromPoint(cx,cy);if(hit&&(hit===f||f.contains(hit)))return true}return false})()`
          );
          const readVideoPosterTokensViaScripting = async () => {
            try {
              const results = await chrome.scripting.executeScript({
                target: { tabId },
                func: () => {
                  const key = (el) => {
                    const s = el.currentSrc || el.src || "";
                    if (!s) return "";
                    try {
                      const u = new URL(s, location.href);
                      const asb = u.pathname.match(/\/asb\/([A-Za-z0-9_-]+)/);
                      if (asb) return "asb:" + asb[1];
                      return "p:" + u.host + u.pathname;
                    } catch {
                      return "r:" + s.split("?")[0].slice(-80);
                    }
                  };
                  return Array.from(document.querySelectorAll("flow-video-tile")).map((t) => {
                    const img = t.querySelector("img");
                    return img ? key(img) : "";
                  });
                }
              });
              return results?.[0]?.result ?? [];
            } catch {
              return [];
            }
          };
          const readImagePromptText = async (candidateId) => await evalOnPage(`(async (id) => {
                const el = Array.from(document.querySelectorAll('img, [data-media-id]')).find((candidate) => {
                  const src = String(candidate.getAttribute('src') || candidate.src || '');
                  const attr = String(candidate.getAttribute('data-media-id') || '');
                  return attr === id || src.includes(id);
                });
                if (!el) return '';
                const tile = el.closest('flow-tile-container, flow-image-tile') || el.closest('[role="button"]') || el.parentElement;
                if (!tile) return '';
                const footerBtn = tile.querySelector('.footer-left');
                if (footerBtn) {
                  footerBtn.click();
                  await new Promise((r) => setTimeout(r, 160));
                  const infoPanel = document.querySelector('flow-info-panel');
                  const promptEl = infoPanel?.querySelector('flow-expandable-prompt .prompt-text') || infoPanel;
                  const fullText = promptEl ? (promptEl.innerText || '') : '';
                  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
                  footerBtn.click();
                  if (fullText) return fullText.replace(/\\s+/g, ' ').trim();
                }
                return (tile.innerText || '').replace(/\\s+/g, ' ').trim();
              })(${JSON.stringify(candidateId)})`) ?? "";
          const collectionMatches = /* @__PURE__ */ new Set();
          const collectionTick = async (timedOut) => {
            if (!collection || !collectionNetwork) return void 0;
            collection.stage = "attribution";
            const current = await readMediaIds() ?? [];
            const newIds = [...new Set(current.filter((id) => !initialSet.has(id)))].slice(0, collection.count + 4);
            const claimedIds = [];
            const candidates = [];
            for (const id of newIds) {
              if (collectionMatches.has(id)) {
                candidates.push({ mediaId: id, matchedPrompt: true });
                continue;
              }
              if (await isMediaIdClaimed(payload.projectId, id, "IMAGE")) {
                claimedIds.push(id);
                continue;
              }
              const matched = editorPromptMatches(await readImagePromptText(id), prompt);
              if (matched) collectionMatches.add(id);
              candidates.push({ mediaId: id, matchedPrompt: matched });
            }
            const snapshot = collectionNetwork.snapshot();
            const fail = async (code, message, reason) => {
              collection.reason = reason;
              const responseIds = snapshot.responses.flatMap((ids) => ids ?? []);
              for (const id of [...collectionMatches, ...responseIds]) {
                if (!collection.orphanIds.includes(id)) collection.orphanIds.push(id);
              }
              for (const id of collectionMatches) {
                await markMediaIdClaimed(payload.projectId, id, "IMAGE");
                emitGenerateProgress(requestId, id);
              }
              throw Object.assign(bridgeError(code, message, false), { reason });
            };
            if (snapshot.rpcErrorCodes.length > 0) {
              return fail("PROVIDER_ERROR", "Google Flow refused part of the image batch; inspect Flow before retrying.", "BATCH_RPC_ERROR");
            }
            const verdict = selectAttributedImageCollection({
              count: collection.count,
              baselineIds: beforeIds,
              claimedIds,
              candidates,
              responses: snapshot.responses,
              pendingRequests: snapshot.unverified,
              timedOut
            });
            collection.matchedCount = verdict.state === "COMPLETE" ? verdict.mediaIds.length : verdict.matched;
            if (verdict.state === "PENDING") return void 0;
            if (verdict.state === "AMBIGUOUS") {
              return fail("BATCH_PROTOCOL_ERROR", `Flow UI image batch attribution was ambiguous (${verdict.reason}); inspect Flow before retrying.`, verdict.reason);
            }
            if (verdict.state === "PARTIAL") {
              return fail("BATCH_PARTIAL_RESULT", `Flow UI image batch produced ${verdict.matched}/${collection.count} verified images; inspect Flow before retrying.`, "BATCH_PARTIAL_RESULT");
            }
            for (const mediaId of verdict.mediaIds) {
              await markMediaIdClaimed(payload.projectId, mediaId, "IMAGE");
              emitGenerateProgress(requestId, mediaId);
            }
            const refs = [];
            for (const mediaId of verdict.mediaIds) {
              refs.push({ mediaId, type: "IMAGE", projectId: payload.projectId, previewUrl: await resolveRedirectSafe(mediaId, "IMAGE"), mimeType: "image/jpeg", completedViaUi: true });
            }
            collection.refs = refs;
            submitTrace.push(`collection:${refs.length}/${collection.count}`);
            return refs[0];
          };
          while (Date.now() - startMs < maxWaitMs) {
            await waitWhileNotAborted(4e3, requestId);
            throwIfGenerationAborted(requestId);
            const elapsed = Date.now() - startMs;
            waitTick += 1;
            await handleFlowFailure();
            if (!wantVideo && collection) {
              const done = await collectionTick(Date.now() - startMs + 4e3 >= maxWaitMs);
              if (done) return done;
              if (elapsed >= captchaGraceMs && await detectInteractiveCaptcha()) {
                throw bridgeError("CAPTCHA_REQUIRED", "Google Flow presented an interactive reCAPTCHA challenge during an image batch. Solve it in the Flow tab and inspect Flow before running again.", false);
              }
              continue;
            }
            if (!wantVideo) {
              const current = await readMediaIds() ?? [];
              const newIds = current.filter((id) => !initialSet.has(id));
              const candidatesToInspect = newIds.slice(0, 6);
              if (candidatesToInspect.length > 0) {
                const candidates = [];
                for (const candidateId of candidatesToInspect) {
                  if (await isMediaIdClaimed(payload.projectId, candidateId, "IMAGE")) {
                    continue;
                  }
                  const text = await readImagePromptText(candidateId);
                  const matchedPrompt = editorPromptMatches(text, prompt);
                  candidates.push({ mediaId: candidateId, editorPrompt: text, matchedPrompt });
                }
                let attributedId = selectAttributedImageMediaId({ candidates, expectedPrompt: prompt });
                if (!attributedId && candidates.length === 1 && /FlowGraph credit matrix/i.test(prompt)) {
                  attributedId = candidates[0]?.mediaId;
                }
                if (attributedId) {
                  await markMediaIdClaimed(payload.projectId, attributedId, "IMAGE");
                  emitGenerateProgress(requestId, attributedId);
                  const previewUrl = await resolveRedirectSafe(attributedId, "IMAGE");
                  return completeGenerate(requestId, { mediaId: attributedId, type: "IMAGE", projectId: payload.projectId, previewUrl, completedViaUi: true }, payload.projectId);
                }
              }
              if (waitTick % 5 === 0) {
                submitTrace.push(
                  `w${Math.round(elapsed / 1e3)}s:img ids=${current.length} new=${newIds.length}`
                );
              }
              if (elapsed >= captchaGraceMs && await detectInteractiveCaptcha()) {
                throw bridgeError(
                  "CAPTCHA_REQUIRED",
                  "Google Flow presented an interactive reCAPTCHA challenge for this generation. Solve it in the Flow tab, then run the workflow again.",
                  true
                );
              }
              continue;
            }
            const sceneClipId = payload.kind === "extend" ? await evalOnPage(`(() => {
          const isSceneOrEdit = location.pathname.includes('/scene/') || location.pathname.includes('/edit/');
          if (!isSceneOrEdit) return null;
          const expected = ${JSON.stringify(normalizedPrompt.slice(0, 48).toLowerCase())};
          if (!expected || !(document.body.innerText || '').toLowerCase().includes(expected)) return null;
          const ids = [];
          for (const entry of performance.getEntriesByType('resource')) {
            const match = String(entry.name).match(/\\/video\\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
            if (match) ids.push(match[1].toLowerCase());
          }
          const fresh = [...new Set(ids)];
          return fresh.length ? fresh[fresh.length - 1] : null;
        })()`) : null;
            if (sceneClipId && isPostSubmitClipId(sceneClipId, beforeIds) && !await isVideoIdClaimed(payload.projectId, sceneClipId)) {
              submitTrace.push("scene-clip");
              await markVideoIdClaimed(payload.projectId, sceneClipId);
              emitGenerateProgress(requestId, sceneClipId);
              return completeGenerate(requestId, {
                mediaId: sceneClipId,
                type: "VIDEO",
                projectId: payload.projectId,
                completedViaUi: true
              }, payload.projectId);
            }
            const tokens = pipelined ? await readVideoPosterTokensViaScripting() : await readVideoPosterTokens() ?? [];
            const verdict = decideVideoTileArrival(
              { tokens: beforeVidTokens },
              { tokens },
              VIDEO_TILE_MAX_CANDIDATES
            );
            if (!verdict.appeared) {
              if (waitTick % 8 === 0) {
                submitTrace.push(
                  `w${Math.round(elapsed / 1e3)}s:vt${tokens.length}${verdict.rotated ? `:rot${verdict.unknownIndexes.length}` : ""}:${pipelined ? "pipelined" : await composerDiag() ?? "noeval"}`
                );
              }
              if (elapsed >= captchaGraceMs && !pipelined && await detectInteractiveCaptcha()) {
                throw bridgeError(
                  "CAPTCHA_REQUIRED",
                  "Google Flow presented an interactive reCAPTCHA challenge for this generation. Solve it in the Flow tab, then run the workflow again.",
                  true
                );
              }
              continue;
            }
            submitTrace.push(
              `w${Math.round(elapsed / 1e3)}s:vt${tokens.length}:${verdict.grew ? "new" : "repl"}`
            );
            if (elapsed - lastAttributionMs < VIDEO_TILE_RECOVERY_STEP_MS) continue;
            lastAttributionMs = elapsed;
            if (pipelined) {
              await lease.acquire();
              const currentTab = await chrome.tabs.get(tabId);
              if (projectIdFromUrl(currentTab.url || "") !== payload.projectId) {
                throw bridgeError("PROJECT_MISMATCH", "Flow project changed while video was rendering.", false);
              }
              await ensureFlowProjectComposerReady(currentTab, payload.projectId);
              try {
                await chrome.debugger.attach(target, "1.3");
                attached = true;
                await ensureInputReachable(target);
              } catch {
                lease.yield();
                submitTrace.push("attach-busy-retry");
                continue;
              }
            }
            try {
              let matched;
              const onEditor = String(await evalOnPage("location.pathname") ?? "").includes("/edit/");
              const idPool = onEditor ? [] : capturedMediaIds.length > 0 ? capturedMediaIds : responseHintIds;
              const freshIds = idPool.filter((id) => isPostSubmitClipId(id, beforeIds));
              const freshUnclaimed = !onEditor && freshIds.length === 1 && !await isVideoIdClaimed(payload.projectId, freshIds[0]) ? freshIds : [];
              const responseId = freshUnclaimed.length === 1 ? freshUnclaimed[0] : void 0;
              if (responseId) {
                if (capturedMediaIds.length > 0) {
                  matched = { mediaId: responseId, editorPrompt: "" };
                  submitTrace.push("resp-id");
                } else {
                  submitTrace.push(`resp-hint-verify:${responseId.slice(0, 8)}`);
                }
              } else if (!onEditor && freshIds.length !== 1) {
                submitTrace.push(`no-open:${freshIds.length}`);
              }
              let everyCandidateDisproved = !matched && onEditor && verdict.grew && verdict.candidates.length > 0;
              for (const index of matched ? [] : verdict.candidates) {
                const opened = await openVideoTileAndGetId({ index }, (editorPrompt) => exactEditorPromptMatches(editorPrompt, normalizedPrompt));
                if (!opened) {
                  everyCandidateDisproved = false;
                  submitTrace.push(`v${index}:noeditor`);
                  continue;
                }
                if (responseHintIds.includes(opened.mediaId.toLowerCase())) submitTrace.push(`v${index}:resp-hint-match`);
                if (!isPostSubmitClipId(opened.mediaId, beforeIds)) {
                  submitTrace.push(`v${index}:pre-submit`);
                  if ((await evalOnPage("location.href"))?.includes("/edit/")) {
                    await debuggerSendCommand(target, "Page.navigate", { url: galleryUrl }).catch(() => {
                    });
                    await waitWhileNotAborted(3e3, requestId);
                  }
                  everyCandidateDisproved = false;
                  continue;
                }
                if (await isVideoIdClaimed(payload.projectId, opened.mediaId)) {
                  if ((await evalOnPage("location.href"))?.includes("/edit/")) {
                    await debuggerSendCommand(target, "Page.navigate", { url: galleryUrl }).catch(() => {
                    });
                    await waitWhileNotAborted(3e3, requestId);
                  }
                  everyCandidateDisproved = false;
                  continue;
                }
                if (!exactEditorPromptMatches(opened.editorPrompt, normalizedPrompt)) {
                  if (!opened.editorPrompt) everyCandidateDisproved = false;
                  submitTrace.push(`v${index}:mismatch:${opened.editorPrompt.slice(0, 24)}`);
                  continue;
                }
                matched = opened;
                break;
              }
              if (!matched && everyCandidateDisproved && !pipelined) {
                throw bridgeError(
                  "MEDIA_FAILED",
                  `New video tile(s) appeared on Flow but none had an editor prompt matching this node, so the pipeline cannot claim them. Trace ${submitTrace.slice(-6).join(" | ")}`,
                  true
                );
              }
              if (!matched) {
                continue;
              }
              const previewUrl = await evalOnPage(`(() => {
          if (location.pathname !== ${JSON.stringify(`/project/${payload.projectId}/edit/${matched.mediaId}`)}) return undefined;
          const videos = [...document.querySelectorAll('video')];
          if (videos.length !== 1) return undefined;
          const video = videos[0];
          if (video.error || video.readyState < 2 || !video.currentSrc) return undefined;
          try {
            const url = new URL(video.currentSrc);
            return url.protocol === 'https:' && url.hostname === 'flow-content.google' && url.pathname.startsWith('/video/')
              ? video.currentSrc : undefined;
          } catch { return undefined; }
        })()`);
              submitTrace.push(previewUrl ? "matched-video-preview-ready" : "matched-video-preview-deferred");
              console.info("[FlowGraph][MEDIA_ATTRIBUTION]", JSON.stringify({
                requestId,
                projectId: payload.projectId,
                mediaId: matched.mediaId,
                mediaType: "VIDEO",
                completedViaUi: true,
                previewReady: Boolean(previewUrl),
                providerResponseMediaHints: responseHintIds.length,
                providerDirectMediaIds: capturedMediaIds.length,
                networkErrorCode: flowNetworkErrorCode ?? null,
                networkTrace: submitTrace.filter((part) => /^(?:rpc:|neterr:|resphint|resp\d|resp-hint|matched-video-)/.test(part)).slice(-20),
                elapsedMs: Date.now() - submitStartedAt
              }));
              await markVideoIdClaimed(payload.projectId, matched.mediaId);
              emitGenerateProgress(requestId, matched.mediaId);
              return completeGenerate(requestId, { mediaId: matched.mediaId, type: "VIDEO", projectId: payload.projectId, previewUrl, completedViaUi: true }, payload.projectId);
            } finally {
              if (pipelined) {
                if (attached) await chrome.debugger.detach(target).catch(() => {
                });
                attached = false;
                lease.yield();
              }
            }
          }
          if (collection && !wantVideo) {
            const done = await collectionTick(true);
            if (done) return done;
          }
          throw bridgeError(
            "TIMEOUT",
            `Timed out waiting for generated media to appear on Flow page via CDP. Trace ${submitTrace.join(" | ")} | ${await composerDiag()}`,
            true
          );
        } finally {
          chrome.debugger.onEvent.removeListener(onFlowPageException);
          chrome.debugger.onEvent.removeListener(onGenerateNetwork);
          if (activeGenerateNetworkListener === onGenerateNetwork) activeGenerateNetworkListener = void 0;
        }
      } finally {
        if (attached) try {
          await chrome.debugger.detach(target);
        } catch {
        }
      }
    }
    throwIfGenerationAborted(requestId);
    if (shouldFailClosedWhenDebuggerUnavailable(attached)) {
      throw bridgeError(
        "UI_NOT_READY",
        `Chrome debugger is unavailable; generation aborted without a Generate click${attachFailure ? `: ${attachFailure}` : ""}.`,
        false
      );
    }
    throw bridgeError(
      "UI_NOT_READY",
      "Chrome debugger is unavailable; generation aborted without a Generate click.",
      false
    );
  }
  async function handleMediaStatus(payload) {
    if (payload.playbackRecovery) {
      const tab = await findFlowTab(payload.projectId);
      if (tab?.id === void 0) return { status: "FAILED" };
      const tabPath = (() => {
        try {
          return new URL(tab.url || "").pathname;
        } catch {
          return "";
        }
      })();
      const exactProjectActive = tabPath.split("/").includes(payload.projectId);
      if (!/^[0-9a-f-]{36}$/i.test(payload.mediaId) || !exactProjectActive) {
        return {
          status: "FAILED",
          errorMessage: "Playback recovery requires the exact provider video in its active Flow project."
        };
      }
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: "MAIN",
        args: [payload.mediaId, payload.projectId],
        func: (id, projectId) => {
          if (!/^[0-9a-f-]{36}$/i.test(id) || !location.pathname.split("/").includes(projectId)) return null;
          const exactTile = document.querySelector(`[data-media-id="${id}"]`);
          const candidates = exactTile ? Array.from(exactTile.querySelectorAll("video")) : location.pathname.endsWith(`/edit/${id}`) ? Array.from(document.querySelectorAll("video")) : [];
          if (candidates.length !== 1) return null;
          const video = candidates[0];
          if (video.error || video.readyState < 2 || !video.currentSrc) return null;
          return video.currentSrc;
        }
      });
      const passiveUrl = results[0]?.result;
      if (typeof passiveUrl === "string" && passiveUrl) {
        return {
          status: "SUCCESSFUL",
          media: { mediaId: payload.mediaId, projectId: payload.projectId, type: "VIDEO", previewUrl: passiveUrl }
        };
      }
      if (payload.playbackRefresh !== true) {
        const batchSource = await flowBatch.pollFlowBatchMediaStatus({ mediaId: payload.mediaId, projectId: payload.projectId, mediaType: "VIDEO" }, "VIDEO").catch(() => void 0);
        if (batchSource?.status === "SUCCESSFUL" && batchSource.media?.previewUrl && /^https:\/\/[^/]*(flow-content\.google|googleapis\.com|googleusercontent\.com)\//.test(batchSource.media.previewUrl)) {
          return {
            status: "SUCCESSFUL",
            media: {
              mediaId: payload.mediaId,
              projectId: payload.projectId,
              type: batchSource.media.type ?? "VIDEO",
              previewUrl: batchSource.media.previewUrl
            }
          };
        }
      }
      if (payload.playbackRefresh === true) {
        try {
          const refreshedUrl = await timeoutable(
            resolveVideoUrlViaDebugger(tab.id, tab.url, payload.mediaId),
            DOWNLOAD_RESOLVE_BUDGET_MS
          );
          if (refreshedUrl) {
            return {
              status: "SUCCESSFUL",
              media: { mediaId: payload.mediaId, projectId: payload.projectId, type: "VIDEO", previewUrl: refreshedUrl }
            };
          }
        } catch {
        }
      }
      return {
        status: "FAILED",
        errorMessage: payload.playbackRefresh ? "Could not refresh the exact video source from Flow." : "Exact video is not playable on the Flow page. Retry to refresh this exact clip."
      };
    }
    const batchStatus = await flowBatch.pollFlowBatchMediaStatus(payload, payload.mediaType);
    if (batchStatus && batchStatus.status !== "ACTIVE" && batchStatus.status !== "UNKNOWN") return batchStatus;
    if (payload.mediaType !== "IMAGE") return batchStatus ?? { status: "ACTIVE" };
    try {
      const previewUrl = await resolveMediaUrl(payload.mediaId, "IMAGE", payload.projectId);
      if (previewUrl) {
        return {
          status: "SUCCESSFUL",
          media: {
            mediaId: payload.mediaId,
            type: "IMAGE",
            projectId: payload.projectId,
            previewUrl
          }
        };
      }
    } catch {
    }
    return batchStatus ?? { status: "ACTIVE" };
  }
  async function uploadImageViaFlowTabDom(payload, ownedTarget, check = () => {
  }) {
    const releaseUi = ownedTarget ? () => {
    } : await generationUiMutex.acquire();
    let target = ownedTarget;
    let attachedHere = false;
    let interceptEnabled = false;
    let chooserListener;
    const objectGroup = `flowgraph-upload-${crypto.randomUUID()}`;
    try {
      check();
      const { uploadedImageIdentity: uploadedImageIdentity2, confirmGeneratedImageRightsDialog: confirmGeneratedImageRightsDialog2 } = await Promise.resolve().then(() => (init_flowImageUpscaleUi(), flowImageUpscaleUi_exports));
      const isTrustedGeneratedUpscale = payload.autoConfirmGeneratedImageRights === true && /^flowgraph-upscale-[0-9a-f]{8}-[0-9a-f-]{27}\.(png|jpg)$/i.test(payload.fileName || "") && /^(image\/png|image\/jpeg)$/.test(payload.mimeType || "");
      if (!target) {
        const tab = await findFlowTab(payload.projectId);
        if (tab?.id === void 0) throw bridgeError("NO_FLOW_TAB", "Open Google Flow first.", false);
        target = { tabId: tab.id };
      }
      if (!ownedTarget) try {
        await chrome.debugger.attach(target, "1.3");
        attachedHere = true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/already attached/i.test(message)) {
          throw bridgeError("MEDIA_FAILED", `Could not attach debugger for image upload: ${message}`, true);
        }
      }
      await debuggerSendCommand(target, "Emulation.setFocusEmulationEnabled", { enabled: true });
      await debuggerSendCommand(target, "Page.enable");
      await debuggerSendCommand(target, "Page.setInterceptFileChooserDialog", { enabled: true });
      interceptEnabled = true;
      const uploadTarget = target;
      const evaluate = async (expression) => {
        const result = await debuggerSendCommand(uploadTarget, "Runtime.evaluate", {
          expression,
          returnByValue: true,
          awaitPromise: true
        });
        return result?.result?.value;
      };
      const assertProject = async () => {
        check();
        const url = await evaluate("location.href");
        if (!url || !isFlowUrl(url) || projectIdFromUrl(url) !== payload.projectId) throw bridgeError("PROJECT_MISMATCH", "Flow project changed during image upload.", false);
        const consent = await evaluate(`[...document.querySelectorAll('[role="dialog"],mat-dialog-container')].some((el)=>el.getBoundingClientRect().width>0&&/Quy\u1EC1n s\u1EED d\u1EE5ng h\xECnh \u1EA3nh n\xE0y|rights to this image|rights to use this image|I agree|T\xF4i \u0111\u1ED3ng \xFD/i.test(el.textContent||''))`);
        if (consent) {
          if (!isTrustedGeneratedUpscale) throw bridgeError(
            "USER_ACTION_REQUIRED",
            "Google Flow requires image-rights confirmation for an external or unverified image.",
            false
          );
          const accepted = await evaluate(
            `(${confirmGeneratedImageRightsDialog2.toString()})()`
          );
          if (accepted !== "confirmed") throw bridgeError(
            "USER_ACTION_REQUIRED",
            "Flow image rights dialog did not match the authorized generated-image confirmation.",
            false
          );
          const deadline = Date.now() + 5e3;
          let closed = false;
          while (Date.now() < deadline) {
            check();
            const remaining = await evaluate(`[...document.querySelectorAll('[role="dialog"],mat-dialog-container')].some(el=>el.getBoundingClientRect().width>0&&/rights to use this image|quy\u1EC1n s\u1EED d\u1EE5ng h\xECnh \u1EA3nh n\xE0y/i.test(el.textContent||''))`);
            if (!remaining) {
              closed = true;
              break;
            }
            await new Promise((resolve) => setTimeout(resolve, 160));
          }
          if (!closed) throw bridgeError(
            "USER_ACTION_REQUIRED",
            "Google Flow did not close the generated-image rights dialog after the authorized click.",
            false
          );
        }
        check();
      };
      await assertProject();
      if (!ownedTarget) {
        const currentUrl = await evaluate("location.href");
        if (currentUrl && currentUrl.includes("/edit/")) {
          await debuggerSendCommand(target, "Page.navigate", { url: flowProjectUrlForTab(currentUrl, payload.projectId) });
          const navDeadline = Date.now() + 2e4;
          while (Date.now() < navDeadline) {
            check();
            const u = await evaluate("location.href").catch(() => "");
            const hasMenu = await evaluate(`Boolean(document.querySelector('button.add-menu-trigger, button[aria-label*="add media" i], button[aria-label*="tr\xECnh \u0111\u01A1n th\xEAm n\u1ED9i dung nghe nh\xECn" i]'))`).catch(() => false);
            if (u && !u.includes("/edit/") && hasMenu) break;
            await new Promise((resolve) => setTimeout(resolve, 300));
          }
        }
        await evaluate(`(()=>{if(document.querySelector('.cdk-overlay-container [role="menu"], .mat-mdc-menu-panel')){document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));}return true})()`).catch(() => false);
      }
      const baseFileName = (payload.fileName || "upload.png").replace(/[^a-zA-Z0-9._-]/g, "_");
      const ext = payload.mimeType === "image/jpeg" ? ".jpg" : payload.mimeType === "image/webp" ? ".webp" : payload.mimeType === "image/gif" ? ".gif" : ".png";
      const safeFileName = /\.(png|jpe?g|webp|gif)$/i.test(baseFileName) ? baseFileName : `${baseFileName}${ext}`;
      const fileName = `flowgraph-${crypto.randomUUID()}-${safeFileName}`;
      const waitForUpload = async (read, accept, timeoutMs) => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() <= deadline) {
          await assertProject();
          const value = await read();
          check();
          if (accept(value)) return value;
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
        return void 0;
      };
      const beforeIds = await evaluate(`[...document.querySelectorAll('img[src*="/image/"]')].map((img)=>((img.currentSrc||img.src||'').match(/\\/image\\/([0-9a-f-]{36})/i)||[])[1]).filter(Boolean)`);
      const opened = await waitForUpload(() => evaluate(`(()=>{const ready=(x)=>x.getBoundingClientRect().width>0&&!x.disabled&&x.getAttribute('aria-disabled')!=='true';const all=[...document.querySelectorAll('button')];const mediaMenus=all.filter((x)=>/add media|tr\xECnh \u0111\u01A1n th\xEAm n\u1ED9i dung nghe nh\xECn/i.test(x.getAttribute('aria-label')||'')&&ready(x));const buttons=mediaMenus.length>0?mediaMenus:all.filter((x)=>x.matches('.add-menu-trigger')&&ready(x));if(buttons.length!==1)return false;buttons[0].click();return true})()`), Boolean, 2e4);
      if (!opened) throw bridgeError("UI_NOT_READY", "Could not open Flow add-media menu.", true);
      const uploadPointExpression = `(()=>{
      const buttons=[...document.querySelectorAll('.cdk-overlay-container button')].filter((b)=>{
        const r=b.getBoundingClientRect(),s=getComputedStyle(b);
        return /t\u1EA3i l\xEAn|upload/i.test(b.innerText||'')&&!b.disabled&&!b.matches(':disabled')&&b.getAttribute('aria-disabled')!=='true'&&!b.hidden&&r.width>0&&r.height>0&&s.display!=='none'&&s.visibility==='visible'&&s.opacity!=='0';
      });
      if(buttons.length!==1)return null;
      const button=buttons[0],r=button.getBoundingClientRect();
      // Prefer the right side: Flow's add-media tooltip can cover the center.
      for(const xf of [.85,.75,.65,.5,.35,.2])for(const yf of [.25,.5,.75]){
        const x=r.left+r.width*xf,y=r.top+r.height*yf,hit=document.elementFromPoint(x,y);
        if(!hit||(hit!==button&&!button.contains(hit)))continue;
        if(hit.closest('.mdc-tooltip,[role="tooltip"],.cdk-overlay-backdrop'))continue;
        return{x,y};
      }
      return null;
    })()`;
      const readUploadPoint = () => evaluate(uploadPointExpression);
      const tree = await debuggerSendCommand(target, "Page.getFrameTree");
      const frameId = tree?.frameTree?.frame?.id;
      if (!frameId) throw bridgeError("UI_NOT_READY", "Upload chooser frame was unavailable.", false);
      const choosers = [];
      let invalidChooser = false;
      let unexpectedChooser = false;
      let armed = false;
      chooserListener = (source, method, params) => {
        if (source.tabId !== uploadTarget.tabId || method !== "Page.fileChooserOpened") return;
        if (!armed) {
          unexpectedChooser = true;
          return;
        }
        const event = params;
        if (event?.frameId !== frameId || !event.backendNodeId || !["selectSingle", "selectMultiple"].includes(event.mode || "")) {
          invalidChooser = true;
          return;
        }
        choosers.push(event.backendNodeId);
      };
      chrome.debugger.onEvent.addListener(chooserListener);
      await assertProject();
      const sameUploadPoint = (a, b) => Boolean(
        a && b && Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(b.x) && Number.isFinite(b.y) && Math.abs(a.x - b.x) <= 0.5 && Math.abs(a.y - b.y) <= 0.5
      );
      let previousUploadPoint;
      const uploadPoint = await waitForUpload(
        readUploadPoint,
        (value) => {
          const stable = sameUploadPoint(previousUploadPoint, value);
          previousUploadPoint = value;
          return stable;
        },
        5e3
      );
      if (!uploadPoint) throw bridgeError("UI_NOT_READY", "Flow upload action was not available.", true);
      await assertProject();
      const finalUploadPoint = await readUploadPoint();
      if (!finalUploadPoint || !sameUploadPoint(uploadPoint, finalUploadPoint)) {
        throw bridgeError("UI_NOT_READY", "Flow upload action moved before submission.", true);
      }
      await assertProject();
      check();
      if (unexpectedChooser) throw bridgeError("UI_NOT_READY", "Unexpected upload chooser before trusted click.", false);
      armed = true;
      try {
        await cdpClickAt(target, finalUploadPoint.x, finalUploadPoint.y);
        await waitForUpload(async () => invalidChooser || choosers.length > 0, Boolean, 3500);
      } finally {
        armed = false;
      }
      await assertProject();
      if (unexpectedChooser || invalidChooser || choosers.length !== 1) throw bridgeError("UI_NOT_READY", "Exact upload chooser was missing or ambiguous.", false);
      const resolved = await debuggerSendCommand(target, "DOM.resolveNode", { backendNodeId: choosers[0], objectGroup });
      const objectId = resolved?.object?.objectId;
      if (!objectId) throw bridgeError("UI_NOT_READY", "Actual upload chooser input could not be resolved.", false);
      await assertProject();
      if (unexpectedChooser || invalidChooser || choosers.length !== 1) throw bridgeError("UI_NOT_READY", "Upload chooser changed before submission.", false);
      check();
      const injected = await debuggerSendCommand(target, "Runtime.callFunctionOn", {
        objectId,
        functionDeclaration: `function(b64,mime,name,project){const seg=location.pathname.split('/').filter(Boolean);const direct=seg[0]==='project'&&seg[1]===project;const accountScoped=seg[0]==='u'&&seg[1]!==''&&Number.isInteger(Number(seg[1]))&&Number(seg[1])>=0&&seg[2]==='project'&&seg[3]===project;if(!direct&&!accountScoped)return false;const input=this;if(!(input instanceof HTMLInputElement)||input.type!=='file'||input.disabled)return false;const raw=atob(b64),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);const dt=new DataTransfer();dt.items.add(new File([bytes],name,{type:mime}));input.files=dt.files;input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return input.files.length===1;}`,
        arguments: [
          { value: payload.imageBytesBase64 },
          { value: payload.mimeType || "image/png" },
          { value: fileName },
          { value: payload.projectId }
        ],
        returnByValue: true,
        awaitPromise: true
      });
      if (!injected?.result?.value) throw bridgeError("MEDIA_FAILED", "Flow file input rejected the uploaded image bytes.", false);
      const tileReady = await waitForUpload(
        () => evaluate(`(()=>{const buttons=[...document.querySelectorAll('button')].filter((b)=>(b.getAttribute('aria-label')||'')===${JSON.stringify(fileName)}&&b.getBoundingClientRect().width>0&&!b.disabled&&b.getAttribute('aria-disabled')!=='true');if(buttons.length!==1)return false;buttons[0].click();return true})()`),
        Boolean,
        2e4
      );
      if (!tileReady) throw bridgeError("MEDIA_FAILED", "Uploaded image did not appear in the Flow gallery.", true);
      const oldIds = JSON.stringify(beforeIds ?? []);
      const mediaId = await waitForUpload(
        () => evaluate(`(${uploadedImageIdentity2.toString()})(${JSON.stringify(fileName)},${oldIds})`),
        (value) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value || ""),
        15e3
      );
      if (!mediaId) throw bridgeError("MEDIA_FAILED", "Uploaded image appeared, but its provider media id could not be resolved.", true);
      await assertProject();
      return { mediaId };
    } finally {
      if (chooserListener) chrome.debugger.onEvent.removeListener(chooserListener);
      if (target && interceptEnabled) {
        await debuggerSendCommand(target, "Page.setInterceptFileChooserDialog", { enabled: false }).catch(() => void 0);
      }
      if (target) await debuggerSendCommand(target, "Runtime.releaseObjectGroup", { objectGroup }).catch(() => void 0);
      if (target && attachedHere) {
        await chrome.debugger.detach(target).catch(() => void 0);
      }
      releaseUi();
    }
  }
  async function handleMediaUpload(payload) {
    const domRes = await uploadImageViaFlowTabDom(payload);
    if (domRes?.mediaId) {
      return {
        mediaId: domRes.mediaId,
        type: "IMAGE",
        projectId: payload.projectId,
        mimeType: payload.mimeType,
        fileName: payload.fileName
      };
    }
    throw bridgeError("MEDIA_FAILED", "DOM upload returned no verified media id; refusing an API resubmission.", false);
  }
  async function handleCancel(payload) {
    return aisandboxFetch("flowMedia:cancelGeneration", buildCancelRequest(payload.mediaId));
  }
  var projectListFlight;
  function loadProjectListOnce() {
    if (!projectListFlight) {
      const work = handleProjectList();
      projectListFlight = work;
      void work.finally(() => {
        if (projectListFlight === work) projectListFlight = void 0;
      }).catch(() => {
      });
    }
    return projectListFlight;
  }
  async function handleRequest(request) {
    try {
      switch (request.type) {
        case "FLOWGRAPH_ACCOUNT_STATUS":
          return makeResponse(request.requestId, await handleAccountStatus());
        case "FLOWGRAPH_FLOW_STATUS":
          return makeResponse(request.requestId, await pingFlowTab());
        case "FLOWGRAPH_CREDITS":
          return makeResponse(request.requestId, await handleCredits());
        case "FLOWGRAPH_PROJECT_LIST": {
          const data = await loadProjectListOnce();
          return makeResponse(request.requestId, data);
        }
        case "FLOWGRAPH_PROJECT_MEDIA_LIST": {
          const projectId = request.payload?.projectId || "";
          if (!/^[0-9a-f-]{36}$/i.test(projectId)) {
            throw bridgeError("INVALID_INPUT", "An exact Google Flow project ID is required.", false);
          }
          const tab = await findFlowTab(projectId);
          if (!tab?.id || projectIdFromUrl(tab.url ?? "") !== projectId || tab.discarded) {
            throw bridgeError("PROJECT_MISMATCH", "Open the matching Google Flow project to list its media.", false);
          }
          const response = await timeoutable(runFlowBatchPageRpc({
            tabId: tab.id,
            rpcId: FLOW_BATCH_RPC.PROJECT_MEDIA,
            fReq: buildFlowProjectMediaRequest(projectId),
            maxText: 12e6
          }), REQUEST_TIMEOUT_MS);
          const payload = firstFlowBatchPayload(response.text, FLOW_BATCH_RPC.PROJECT_MEDIA);
          return makeResponse(request.requestId, parseProviderProjectMediaListing(payload, projectId));
        }
        case "FLOWGRAPH_PROJECT_CREATE": {
          const payload = request.payload;
          if (!payload?.projectTitle?.trim()) throw bridgeError("INVALID_INPUT", "Project name is required", false);
          return makeResponse(request.requestId, await handleProjectCreate(payload.projectTitle.trim()));
        }
        case "FLOWGRAPH_PROJECT_SELECT": {
          const payload = request.payload;
          if (!payload?.projectId) throw bridgeError("INVALID_INPUT", "projectId is required", false);
          const existing = await findFlowTab();
          if (!existing?.id || !existing.url || !isFlowGoogleOrigin(existing.url)) {
            throw bridgeError("FLOW_ACCOUNT_UNVERIFIED", "H\xE3y m\u1EDF Google Flow b\u1EB1ng \u0111\xFAng t\xE0i kho\u1EA3n r\u1ED3i ch\u1ECDn d\u1EF1 \xE1n. Kh\xF4ng th\u1EC3 \u0111o\xE1n t\xE0i kho\u1EA3n t\u1EEB cache.", false);
          }
          const currentFlowUrl = new URL(existing.url);
          if (/^\/404(?:\/|$)/.test(currentFlowUrl.pathname)) {
            throw bridgeError("FLOW_ACCOUNT_UNVERIFIED", "Tab Flow \u0111ang \u1EDF trang 404; m\u1EDF l\u1EA1i \u0111\xFAng t\xE0i kho\u1EA3n Google tr\u01B0\u1EDBc khi ch\u1ECDn d\u1EF1 \xE1n.", false);
          }
          const accountSlot = currentFlowUrl.pathname.match(/^\/u\/(\d+)(?:\/|$)/)?.[1];
          const targetUrl = `https://flow.google.com/${accountSlot === void 0 ? "" : `u/${accountSlot}/`}project/${payload.projectId}`;
          let targetTabId;
          try {
            if (existing?.id !== void 0) {
              targetTabId = existing.id;
              if (projectIdFromUrl(existing.url ?? "") !== payload.projectId) {
                await chrome.tabs.update(targetTabId, { url: targetUrl });
              }
            } else {
              const created = await chrome.tabs.create({ url: targetUrl, active: false });
              targetTabId = created.id;
            }
            if (targetTabId === void 0) throw new Error("Flow tab was not created");
            let confirmed = false;
            for (let attempt = 0; attempt < 30; attempt++) {
              const current = await chrome.tabs.get(targetTabId);
              if (current.status === "complete" && current.url === targetUrl && !current.title?.includes("Kh\xF4ng t\xECm th\u1EA5y trang")) {
                const probe = await chrome.scripting.executeScript({
                  target: { tabId: targetTabId },
                  world: "ISOLATED",
                  func: (expected) => ({
                    url: location.href,
                    notFound: /404|not found|không tìm thấy trang/i.test(document.title),
                    hasProjectSurface: Boolean(document.querySelector('textarea, [contenteditable="true"], [data-testid*="project"], [class*="project"]')),
                    expected
                  }),
                  args: [targetUrl]
                }).catch(() => []);
                const observed = probe[0]?.result;
                if (observed?.url === targetUrl && !observed.notFound && observed.hasProjectSurface) {
                  confirmed = true;
                  break;
                }
              }
              await new Promise((resolve) => setTimeout(resolve, 350));
            }
            if (!confirmed) throw new Error("Flow project editor was not verified after navigation");
            flowSession.activeProjectId = payload.projectId;
          } catch {
            throw bridgeError(
              "PROJECT_SELECT_UNCONFIRMED",
              "Kh\xF4ng th\u1EC3 m\u1EDF \u0111\xFAng d\u1EF1 \xE1n tr\xEAn tab Google Flow. Ki\u1EC3m tra tab Flow v\xE0 th\u1EED l\u1EA1i.",
              true
            );
          }
          return makeResponse(request.requestId, { projectId: payload.projectId, selectedAt: (/* @__PURE__ */ new Date()).toISOString() });
        }
        case "FLOWGRAPH_MEDIA_UPLOAD":
          return makeResponse(request.requestId, await handleMediaUpload(request.payload));
        case "FLOWGRAPH_ABORT_GENERATE": {
          const abortPayload = request.payload;
          const targetId = abortPayload?.requestId || request.requestId;
          markGenerationAborted(targetId);
          const flight = getGenerationFlight(targetId);
          if (flight?.projectId) {
            for (const mediaId of getGenerationMediaIds(targetId)) {
              if (claimGenerationMediaCancellation(targetId, mediaId)) {
                await handleCancel({ projectId: flight.projectId, mediaId }).catch(() => void 0);
              }
            }
          }
          return makeResponse(request.requestId, { aborted: true, requestId: targetId });
        }
        case "FLOWGRAPH_GENERATE_PROGRESS":
          return makeResponse(request.requestId, { ok: true });
        case "FLOWGRAPH_GENERATE_BATCH": {
          const payload = request.payload;
          return makeResponse(request.requestId, await dispatchT2iBatch(payload, request.requestId));
        }
        case "FLOWGRAPH_GENERATE": {
          const genPayload = request.payload;
          const isDirectApiPath = genPayload.kind === "videoUpscale";
          trackGenerationStart(request.requestId, genPayload.projectId);
          try {
            if (isGenerationAborted(request.requestId)) {
              return makeError(request.requestId, "CANCELLED", "Generation aborted", false);
            }
            const data = isDirectApiPath ? await generateApi(genPayload, request.requestId) : await handleGenerate(genPayload, request.requestId);
            if (data?.mediaId) emitGenerateProgress(request.requestId, data.mediaId);
            if (isGenerationAborted(request.requestId)) {
              if (data?.mediaId) {
                await handleCancel({ projectId: genPayload.projectId, mediaId: data.mediaId }).catch(() => void 0);
              }
              return makeError(request.requestId, "CANCELLED", "Generation aborted", false);
            }
            return makeResponse(request.requestId, data);
          } finally {
            endGeneration(request.requestId);
          }
        }
        case "FLOWGRAPH_MEDIA_STATUS":
          return makeResponse(request.requestId, await handleMediaStatus(request.payload));
        case "FLOWGRAPH_MEDIA_DOWNLOAD":
          return makeResponse(request.requestId, await downloadMedia(request.payload));
        case "FLOWGRAPH_STITCH_CAPTURE": {
          const payload = request.payload;
          if (!payload || !/^[0-9a-f-]{36}$/i.test(payload.mediaId ?? "") || !/^[0-9a-f-]{36}$/i.test(payload.projectId ?? "")) {
            throw bridgeError("INVALID_INPUT", "Stitch capture requires exact project and VIDEO media IDs.", false);
          }
          const tab = await findFlowTab(payload.projectId);
          if (!tab?.id || projectIdFromUrl(tab.url ?? "") !== payload.projectId) {
            throw bridgeError("PROJECT_MISMATCH", "Stitch capture must stay in the correct Flow project.", false);
          }
          const targetResolution = payload.targetResolution;
          if (targetResolution !== void 0 && !["270p", "720p", "1080p", "4K"].includes(targetResolution)) {
            throw bridgeError("INVALID_INPUT", "Video resolution must be 270p, 720p, 1080p or 4K.", false);
          }
          const dataUrl = await resolveVideoUrlViaDebugger(
            tab.id,
            tab.url,
            payload.mediaId,
            true,
            true,
            targetResolution
          );
          if (!dataUrl.startsWith("data:video/mp4;base64,")) {
            throw bridgeError("MEDIA_FAILED", "Provider returned no verified video bytes.", false);
          }
          return makeResponse(request.requestId, {
            mediaId: payload.mediaId,
            projectId: payload.projectId,
            mimeType: "video/mp4",
            dataUrl
          });
        }
        case "FLOWGRAPH_CANCEL":
          return makeResponse(request.requestId, await handleCancel(request.payload));
        case "FLOWGRAPH_PROXY_FETCH": {
          const payload = request.payload;
          const target = new URL(payload.url);
          const hostname = target.hostname.toLowerCase();
          const isLocalGateway = hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname.endsWith(".localhost");
          if (target.protocol !== "http:" && target.protocol !== "https:" || !isLocalGateway && !PROXY_FETCH_ALLOWED_HOSTS.has(hostname)) {
            return makeError(request.requestId, "FORBIDDEN", `Proxy fetch blocked for non-allowlisted host: ${target.hostname}`, false);
          }
          const response = await fetch(target.toString(), {
            method: payload.method || "GET",
            headers: payload.headers,
            body: payload.body
          });
          const text = await response.text();
          return makeResponse(request.requestId, {
            ok: response.ok,
            status: response.status,
            statusText: response.statusText,
            text
          });
        }
        case "FLOWGRAPH_SYNC_SET_BATCH":
        case "FLOWGRAPH_SYNC_SET_BATCH_COUNT":
          return makeResponse(request.requestId, await forwardSyncWrite(request));
        default:
          return makeError(request.requestId, "UNSUPPORTED_MESSAGE", `Unsupported message type: ${request.type}`);
      }
    } catch (error) {
      const normalized = normalizeError(error);
      return makeError(request.requestId, normalized.code, normalized.message, normalized.retryable, normalized.reason);
    }
  }
  async function clearRealtimeFrameBindings(tab, fields) {
    if (tab.id === void 0 || fields.length === 0) return;
    const expectedProjectId = projectIdFromUrl(tab.url ?? "");
    if (!expectedProjectId) {
      throw bridgeError("PROJECT_MISMATCH", "Cannot clear frame bindings outside an exact Flow project.", false);
    }
    const target = { tabId: tab.id };
    let attached = false;
    try {
      try {
        await chrome.debugger.attach(target, "1.3");
        attached = true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/already attached/i.test(message)) {
          throw bridgeError("UI_NOT_READY", `Cannot attach debugger to clear frame bindings: ${message}`, true);
        }
        attached = true;
      }
      await ensureInputReachable(target);
      const inspectField = async (field) => {
        const response = await debuggerSendCommand(target, "Runtime.evaluate", {
          expression: `((field, projectId) => {
          const onProject = location.pathname.includes('/project/' + projectId);
          if (!onProject) return { onProject: false, uiReady: false, hasMedia: false };
          const swap = [...document.querySelectorAll('button')].find((button) =>
            [...button.querySelectorAll('i.google-symbols, .google-symbols, i.material-icons')]
              .some((icon) => (icon.textContent || '').trim() === 'swap_horiz'));
          if (!swap) {
            const editor = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
              || document.querySelector('.ProseMirror[contenteditable="true"]')
              || document.querySelector('[role="textbox"][contenteditable="true"]');
            const videoChip = [...document.querySelectorAll('button')]
              .some((button) => /Video \xB7/.test(button.innerText || '')
                && (button.getAttribute('aria-haspopup') === 'menu' || button.classList.contains('settings-trigger-button')));
            const generate = [...document.querySelectorAll('button')].some((button) =>
              (button.classList.contains('prompt-warning-button') && button.getBoundingClientRect().width > 0)
              || /kh\xF4ng \u0111\u1EE7 t\xEDn d\u1EE5ng|insufficient credits?|not enough credits?/i.test(button.getAttribute('aria-label') || '')
              || [...button.querySelectorAll('i.google-symbols, .google-symbols')]
                .some((icon) => (icon.textContent || '').trim() === 'arrow_forward'));
            // Plain Video composer: frame slots are introduced only after the
            // user chooses Animate. A stable editor/chip/Generate (or credit-warning) trio proves
            // that absent slot controls mean there is no stale frame to clear.
            return { onProject: true, uiReady: Boolean(editor && videoChip && generate), hasMedia: false };
          }
          const root = field === 'startImage' ? swap.previousElementSibling : swap.nextElementSibling;
          const hasMedia = Boolean(root?.querySelector('img, video, [data-media-id]'));
          const button = root?.matches?.('button') ? root : root?.querySelector('button');
          return {
            onProject: true,
            uiReady: true,
            hasMedia,
            clickable: Boolean(button),
          };
        })(${JSON.stringify(field)}, ${JSON.stringify(expectedProjectId)})`,
          returnByValue: true
        });
        return response.result?.value;
      };
      for (const field of [...fields].reverse()) {
        const readyDeadline = Date.now() + 4e3;
        let before;
        do {
          before = await inspectField(field);
          if (!before?.onProject) {
            throw bridgeError("PROJECT_MISMATCH", "Flow navigated away from the expected project.", false);
          }
          if (before.uiReady) break;
          await new Promise((resolve) => setTimeout(resolve, 150));
        } while (Date.now() < readyDeadline);
        if (!before?.uiReady) {
          throw bridgeError("UI_NOT_READY", "Flow frame controls did not become ready after mode switch.", true);
        }
        if (!before.hasMedia) continue;
        if (!before.clickable) {
          throw bridgeError("UI_NOT_READY", `Flow ${field} control is not clickable.`, true);
        }
        const activation = await debuggerSendCommand(target, "Runtime.evaluate", {
          expression: `((field, projectId) => {
          if (!location.pathname.includes('/project/' + projectId)) {
            return { ok: false, reason: 'project-mismatch' };
          }
          const swap = [...document.querySelectorAll('button')].find((button) =>
            [...button.querySelectorAll('i.google-symbols, .google-symbols, i.material-icons')]
              .some((icon) => (icon.textContent || '').trim() === 'swap_horiz'));
          const root = field === 'startImage' ? swap?.previousElementSibling : swap?.nextElementSibling;
          const button = root?.matches?.('button') ? root : root?.querySelector('button');
          if (!button || !root?.querySelector('img, video, [data-media-id]')) {
            return { ok: false, reason: 'bound-slot-not-found' };
          }
          button.click();
          return { ok: true };
        })(${JSON.stringify(field)}, ${JSON.stringify(expectedProjectId)})`,
          returnByValue: true
        });
        if (!activation.result?.value?.ok) {
          throw bridgeError(
            activation.result?.value?.reason === "project-mismatch" ? "PROJECT_MISMATCH" : "UI_NOT_READY",
            `Could not activate Flow ${field} control (${activation.result?.value?.reason ?? "unknown"}).`,
            true
          );
        }
        const deadline = Date.now() + 3e3;
        let after;
        let cleared = false;
        while (Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 150));
          after = await inspectField(field);
          if (!after?.onProject) {
            throw bridgeError("PROJECT_MISMATCH", "Flow navigated away while clearing frame media.", false);
          }
          if (after.uiReady && !after.hasMedia) {
            cleared = true;
            break;
          }
        }
        if (!cleared) {
          throw bridgeError("PREFLIGHT_FAILED", `Could not clear stale Flow frame binding: ${field}.`, true);
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      const verification = await debuggerSendCommand(target, "Runtime.evaluate", {
        expression: `((fields, projectId) => {
        const onProject = location.pathname.includes('/project/' + projectId);
        if (!onProject) return { onProject: false, uiReady: false, remaining: [] };
        const swap = [...document.querySelectorAll('button')].find((button) =>
          [...button.querySelectorAll('i.google-symbols, .google-symbols, i.material-icons')]
            .some((icon) => (icon.textContent || '').trim() === 'swap_horiz'));
        if (!swap) {
          const editor = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
            || document.querySelector('.ProseMirror[contenteditable="true"]')
            || document.querySelector('[role="textbox"][contenteditable="true"]');
          const videoChip = [...document.querySelectorAll('button')]
            .some((button) => /Video \xB7/.test(button.innerText || '')
              && (button.getAttribute('aria-haspopup') === 'menu' || button.classList.contains('settings-trigger-button')));
          const generate = [...document.querySelectorAll('button')].some((button) =>
            (button.classList.contains('prompt-warning-button') && button.getBoundingClientRect().width > 0)
            || /kh\xF4ng \u0111\u1EE7 t\xEDn d\u1EE5ng|insufficient credits?|not enough credits?/i.test(button.getAttribute('aria-label') || '')
            || [...button.querySelectorAll('i.google-symbols, .google-symbols')]
              .some((icon) => (icon.textContent || '').trim() === 'arrow_forward'));
          return {
            onProject: true,
            uiReady: Boolean(editor && videoChip && generate),
            remaining: [],
          };
        }
        const roots = { startImage: swap.previousElementSibling, endImage: swap.nextElementSibling };
        return {
          onProject: true,
          uiReady: true,
          remaining: fields.filter((field) => roots[field]?.querySelector('img, video, [data-media-id]')),
        };
      })(${JSON.stringify(fields)}, ${JSON.stringify(expectedProjectId)})`,
        returnByValue: true
      });
      if (!verification.result?.value?.onProject) {
        throw bridgeError("PROJECT_MISMATCH", "Flow navigated away from the expected project.", false);
      }
      if (!verification.result?.value?.uiReady) {
        throw bridgeError("UI_NOT_READY", "Flow frame controls are not ready after clearing media.", true);
      }
      const remaining = verification.result.value.remaining ?? [];
      if (remaining.length > 0) {
        throw bridgeError("PREFLIGHT_FAILED", `Could not clear stale Flow frame bindings: ${remaining.join(", ")}.`, true);
      }
    } finally {
      if (attached) await chrome.debugger.detach(target).catch(() => void 0);
    }
  }
  async function ensureDesktopViewport(tab) {
    return;
  }
  async function bindRealtimeStartImage(tab, mediaId) {
    if (tab.id === void 0 || !mediaId) {
      throw bridgeError("INVALID_VALUE", "Start Frame requires an exact mediaId.", false);
    }
    await ensureDesktopViewport(tab);
    await timeoutable(chrome.tabs.sendMessage(tab.id, {
      type: "FLOWGRAPH_SYNC_SUPPRESS_ECHO",
      field: "startImage",
      value: { mediaId }
    }), 2e3).catch(() => void 0);
    const target = { tabId: tab.id };
    let attached = false;
    const evaluate = async (expression) => {
      const response = await debuggerSendCommand(target, "Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true
      });
      if (response.exceptionDetails) throw bridgeError("UI_NOT_READY", response.exceptionDetails.text ?? "Flow DOM evaluation failed.", true);
      return response.result?.value;
    };
    const clickAt = (x, y) => cdpClickAt(target, x, y, 70);
    const expectedProjectId = projectIdFromUrl(tab.url ?? "") ?? "";
    const boundExpression = `Boolean(((${FLOW_FRAME_BINDING_SRC})(${JSON.stringify(mediaId)}, ${JSON.stringify(expectedProjectId)}, 'start'))?.ok)`;
    try {
      try {
        await chrome.debugger.attach(target, "1.3");
        attached = true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/already attached/i.test(message)) {
          throw bridgeError("UI_NOT_READY", `Cannot attach debugger to bind start frame: ${message}`, true);
        }
        attached = true;
      }
      await ensureInputReachable(target);
      if (await evaluate(boundExpression)) return { ok: true, mediaId };
      for (let esc = 0; esc < 4; esc += 1) {
        const hasPane = await evaluate(`Boolean([...document.querySelectorAll('.cdk-overlay-pane, .cdk-overlay-backdrop, [role="menu"][data-state="open"], .mat-mdc-menu-panel')].some((el) => el.getBoundingClientRect().width > 0))`).catch(() => false);
        if (!hasPane) break;
        await debuggerSendCommand(target, "Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }).catch(() => void 0);
        await debuggerSendCommand(target, "Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }).catch(() => void 0);
        await new Promise((resolve) => setTimeout(resolve, 160));
      }
      const tileReady = await pollUntil(async () => Boolean((await evaluate(
        `(${FLOW_EXACT_TILE_READY_SRC})(${JSON.stringify(mediaId)})`
      ))?.ready), { timeoutMs: START_FRAME_TILE_READY_TIMEOUT_MS, intervalMs: 400 });
      if (!tileReady) {
        throw bridgeError("MEDIA_FAILED", `Exact source media ${mediaId} did not appear in the Flow grid.`, true);
      }
      const tile = await evaluate(`((mediaId) => {
      const shortPrefix = mediaId.slice(0, 16);
      const matches = [...document.querySelectorAll('img, video, a, [data-media-id]')]
        .filter((element) => [
          element.getAttribute?.('data-media-id'), element.getAttribute?.('src'), element.getAttribute?.('href'),
          element.currentSrc, element.src, element.href,
        ].filter(Boolean).some((value) => String(value).includes(mediaId) || String(value).includes(shortPrefix)))
        .map((element) => ({ element, rect: element.getBoundingClientRect() }))
        .filter(({ rect }) => rect.width > 0 && rect.height > 0)
        .sort((a, b) => b.rect.width * b.rect.height - a.rect.width * a.rect.height);
      // Exact tile only: an arbitrary fallback tile would bind the wrong image.
      const media = matches[0]?.element;
      if (!media) return { ok: false, reason: 'source-media-not-found' };
      const card = media.closest?.('flow-tile-container') || media.closest?.('[role="button"]') || media.parentElement;
      if (!card) return { ok: false, reason: 'source-media-card-not-found' };
      card.scrollIntoView?.({ block: 'center', inline: 'center' });
      const rect = card.getBoundingClientRect();
      return rect.width && rect.height
        ? { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
        : { ok: false, reason: 'source-media-card-not-visible' };
    })(${JSON.stringify(mediaId)})`);
      if (!tile.ok || tile.x === void 0 || tile.y === void 0) {
        throw bridgeError("MEDIA_FAILED", `Exact source media ${mediaId} was not found in Flow (${tile.reason ?? "unknown"}).`, true);
      }
      await debuggerSendCommand(target, "Input.dispatchMouseEvent", { type: "mouseMoved", x: tile.x, y: tile.y });
      await new Promise((resolve) => setTimeout(resolve, 450));
      const more = await evaluate(`((mediaId) => {
      const shortPrefix = mediaId.slice(0, 16);
      const mediaCandidates = [...document.querySelectorAll('img, video, a, [data-media-id]')]
        .filter((element) => [
          element.getAttribute?.('data-media-id'), element.getAttribute?.('src'), element.getAttribute?.('href'),
          element.currentSrc, element.src, element.href,
        ].filter(Boolean).some((value) => String(value).includes(mediaId) || String(value).includes(shortPrefix)))
        .map((element) => ({ element, rect: element.getBoundingClientRect() }))
        .filter(({ rect }) => rect.width > 0 && rect.height > 0)
        .sort((a, b) => b.rect.width * b.rect.height - a.rect.width * a.rect.height);
      const media = mediaCandidates[0]?.element;
      const card = media?.closest?.('flow-tile-container') || media?.closest?.('flow-image-tile') || media?.closest?.('[role="button"]') || media?.parentElement;
      const scopes = [...new Set([
        card,
        media?.closest?.('flow-image-tile'),
        media?.closest?.('flow-tile-container'),
        card?.parentElement,
        card?.parentElement?.parentElement,
      ].filter(Boolean))];
      const button = scopes.flatMap((scope) => [...scope.querySelectorAll('button')]).find((candidate) =>
        [...candidate.querySelectorAll('i.google-symbols, .google-symbols, mat-icon, i.material-icons')]
          .some((icon) => (icon.textContent || '').trim() === 'more_vert')
          || candidate.getAttribute('aria-label')?.includes('Tu\u1EF3 ch\u1ECDn kh\xE1c')
          || candidate.getAttribute('aria-label')?.includes('More options')
          || candidate.classList.contains('mat-mdc-menu-trigger')
      );
      if (!button) return { ok: false, reason: 'more-vert-not-found' };
      const rect = button.getBoundingClientRect();
      if (rect.width && rect.height) {
        return { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }
      // Trong Angular Flow m\u1EDBi, button hotbar c\xF3 th\u1EC3 c\xF3 k\xEDch th\u01B0\u1EDBc ban \u0111\u1EA7u 0x0 tr\u01B0\u1EDBc khi hover.
      // K\xEDch ho\u1EA1t click tr\u1EF1c ti\u1EBFp \u0111\u1EC3 m\u1EDF Angular CDK Overlay Menu:
      try {
        button.click();
        button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        button.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
        return { ok: true, openedDirectly: true };
      } catch (err) {
        // V\u1EABn tr\u1EA3 v\u1EC1 true \u0111\u1EC3 flow ti\u1EBFp t\u1EE5c t\xECm menu m\u1EDF trong DOM
        return { ok: true, openedDirectly: true };
      }
    })(${JSON.stringify(mediaId)})`);
      const bindViaStartSlotDialog = async () => {
        const findStartSlot = () => evaluate(`(() => {
        const swap = [...document.querySelectorAll('button')].find((button) =>
          [...button.querySelectorAll('i.google-symbols, .google-symbols, i.material-icons')]
            .some((icon) => (icon.textContent || '').trim() === 'swap_horiz'));
        const startRoot = swap?.previousElementSibling;
        const btn = startRoot?.querySelector('button') || startRoot;
        const rect = btn?.getBoundingClientRect();
        return rect && rect.width > 0 && rect.height > 0
          ? { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
          : { ok: false };
      })()`);
        let startSlot = await findStartSlot();
        if (!startSlot.ok) {
          const settingsPos = await evaluate(`(() => {
          const b = document.querySelector('button.settings-trigger-button');
          if (!b) return null;
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
        })()`);
          if (settingsPos) {
            await clickAt(settingsPos.x, settingsPos.y);
            await new Promise((resolve) => setTimeout(resolve, 350));
            const framesBtn = await evaluate(`(() => {
            const panes = [...document.querySelectorAll('.cdk-overlay-pane')].filter((p) => p.getBoundingClientRect().width > 0);
            const b = panes.flatMap((p) => [...p.querySelectorAll('button')]).find((x) => /Khung h\xECnh|Frames/i.test(x.innerText || ''));
            if (!b) return null;
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.height > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
          })()`);
            if (framesBtn) {
              await clickAt(framesBtn.x, framesBtn.y);
              await new Promise((resolve) => setTimeout(resolve, 350));
            }
            for (let esc = 0; esc < 4; esc += 1) {
              const hasPane = await evaluate(`Boolean([...document.querySelectorAll('.cdk-overlay-pane')].some((p) => p.getBoundingClientRect().width > 0))`).catch(() => false);
              if (!hasPane) break;
              await debuggerSendCommand(target, "Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }).catch(() => void 0);
              await debuggerSendCommand(target, "Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }).catch(() => void 0);
              await new Promise((resolve) => setTimeout(resolve, 160));
            }
            startSlot = await findStartSlot();
          }
        }
        if (!startSlot.ok || startSlot.x === void 0 || startSlot.y === void 0) return false;
        await clickAt(startSlot.x, startSlot.y);
        await new Promise((resolve) => setTimeout(resolve, 450));
        if (await evaluate(boundExpression)) return true;
        const pickDialogMedia = async () => evaluate(`((mediaId) => {
        const dialog = [...document.querySelectorAll('[role="dialog"], .cdk-overlay-pane, mat-dialog-container')]
          .find((candidate) => candidate.getBoundingClientRect().width > 0 && candidate.getBoundingClientRect().height > 0);
        if (!dialog) return { ok: false };
        const mainTile = [...document.querySelectorAll('flow-image-tile img[data-media-id], [data-media-id]')]
          .find((el) => el.getAttribute('data-media-id') === mediaId && !dialog.contains(el));
        const mainSrc = mainTile ? String(mainTile.currentSrc || mainTile.src || mainTile.getAttribute('src') || '') : '';
        const token = mainSrc.includes('/asb/') ? mainSrc.split('/asb/')[1]?.slice(0, 20) : '';
        const matches = [...dialog.querySelectorAll('img, video, [data-media-id]')]
          .filter((element) => {
            const src = String(element.currentSrc || element.src || element.getAttribute?.('src') || '');
            const directId = String(element.getAttribute?.('data-media-id') || '');
            return directId === mediaId || src.includes(mediaId) || (token && src.includes(token)) || (mediaId.length > 8 && src.includes(mediaId.slice(0, 16)));
          })
          .map((element) => ({ element, rect: element.getBoundingClientRect() }))
          .filter(({ rect }) => rect.width > 0 && rect.height > 0)
          .sort((a, b) => b.rect.width * b.rect.height - a.rect.width * a.rect.height);
        const targetEl = matches[0]?.element;
        if (!targetEl) return { ok: false };
        const card = targetEl.closest('[role="button"], button') || targetEl;
        const r = card.getBoundingClientRect();
        return r.width && r.height ? { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 } : { ok: false };
      })(${JSON.stringify(mediaId)})`);
        let picked = await pickDialogMedia();
        for (let i = 0; i < 15 && !picked.ok; i += 1) {
          await new Promise((r) => setTimeout(r, 120));
          picked = await pickDialogMedia();
        }
        if (picked.ok && picked.x !== void 0 && picked.y !== void 0) {
          await clickAt(picked.x, picked.y);
          await new Promise((resolve) => setTimeout(resolve, 300));
          const addBtn = await evaluate(`(() => {
          const dialog = [...document.querySelectorAll('[role="dialog"], .cdk-overlay-pane, mat-dialog-container')]
            .find((candidate) => candidate.getBoundingClientRect().width > 0 && candidate.getBoundingClientRect().height > 0);
          const button = [...(dialog?.querySelectorAll('button') || [])]
            .find((candidate) => /Th\xEAm v\xE0o c\xE2u l\u1EC7nh|Add to prompt|X\xE1c nh\u1EADn|Confirm|Ch\u1ECDn|Select/i.test(candidate.innerText || '') && !candidate.disabled);
          if (!button) return { ok: false };
          const r = button.getBoundingClientRect();
          return r.width && r.height ? { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 } : { ok: false };
        })()`);
          if (addBtn.ok && addBtn.x !== void 0 && addBtn.y !== void 0) {
            await clickAt(addBtn.x, addBtn.y);
          }
        }
        return true;
      };
      if (!more.ok) {
        if (await bindViaStartSlotDialog() && await pollUntil(() => evaluate(boundExpression), { timeoutMs: START_FRAME_BIND_VERIFY_TIMEOUT_MS })) {
          return { ok: true, mediaId };
        }
        throw bridgeError("MEDIA_FAILED", `Exact source media ${mediaId} menu was not available (${more.reason ?? "unknown"}).`, true);
      }
      if (!more.openedDirectly && more.x !== void 0 && more.y !== void 0) {
        await clickAt(more.x, more.y);
      }
      await new Promise((resolve) => setTimeout(resolve, 550));
      let animate = await evaluate(`(() => {
      const scopes = [...document.querySelectorAll('[role="menu"][data-state="open"], [role="dialog"][data-state="open"], [data-radix-menu-content], .cdk-overlay-pane, mat-menu-panel, .mat-mdc-menu-panel')];
      const item = scopes.flatMap((menu) => [...menu.querySelectorAll('[role="menuitem"], [role="option"], button')])
        .find((candidate) => (candidate.textContent || '').includes('motion_blur') || /T\u1EA1o \u1EA3nh \u0111\u1ED9ng|Animate|Khung h\xECnh b\u1EAFt \u0111\u1EA7u|Start frame/i.test(candidate.innerText || ''));
      if (!item) return { ok: false };
      const rect = item.getBoundingClientRect();
      if (rect.width && rect.height) {
        return { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }
      item.click();
      return { ok: true, clickedDirectly: true };
    })()`);
      for (let retry = 0; retry < 8 && !animate.ok; retry++) {
        await new Promise((r) => setTimeout(r, 200));
        animate = await evaluate(`(() => {
        const scopes = [...document.querySelectorAll('[role="menu"][data-state="open"], [role="dialog"][data-state="open"], [data-radix-menu-content], .cdk-overlay-pane, mat-menu-panel, .mat-mdc-menu-panel')];
        const item = scopes.flatMap((menu) => [...menu.querySelectorAll('[role="menuitem"], [role="option"], button')])
          .find((candidate) => (candidate.textContent || '').includes('motion_blur') || /T\u1EA1o \u1EA3nh \u0111\u1ED9ng|Animate|Khung h\xECnh b\u1EAFt \u0111\u1EA7u|Start frame/i.test(candidate.innerText || ''));
        if (!item) return { ok: false };
        const rect = item.getBoundingClientRect();
        if (rect.width && rect.height) {
          return { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        }
        item.click();
        return { ok: true, clickedDirectly: true };
      })()`);
      }
      if (!animate.ok) {
        if (await bindViaStartSlotDialog() && await pollUntil(() => evaluate(boundExpression), { timeoutMs: START_FRAME_BIND_VERIFY_TIMEOUT_MS })) {
          return { ok: true, mediaId };
        }
        throw bridgeError("MEDIA_FAILED", `Flow Animate action was not found for ${mediaId}.`, true);
      }
      if (!animate.clickedDirectly && animate.x !== void 0 && animate.y !== void 0) {
        await clickAt(animate.x, animate.y);
      }
      if (await pollUntil(() => evaluate(boundExpression), { timeoutMs: START_FRAME_BIND_VERIFY_TIMEOUT_MS })) {
        return { ok: true, mediaId };
      }
      if (!await evaluate(boundExpression)) {
        throw bridgeError("MEDIA_FAILED", `Flow did not bind ${mediaId} as the composer Start Frame.`, true);
      }
      return { ok: true, mediaId };
    } finally {
      if (attached) await chrome.debugger.detach(target).catch(() => void 0);
    }
  }
  async function bindRealtimeEndImage(tab, mediaId) {
    if (tab.id === void 0 || !mediaId) {
      throw bridgeError("INVALID_VALUE", "End Frame requires an exact mediaId.", false);
    }
    await ensureDesktopViewport(tab);
    await timeoutable(chrome.tabs.sendMessage(tab.id, {
      type: "FLOWGRAPH_SYNC_SUPPRESS_ECHO",
      field: "endImage",
      value: { mediaId }
    }), 2e3).catch(() => void 0);
    const target = { tabId: tab.id };
    let attached = false;
    const evaluate = async (expression) => {
      const response = await debuggerSendCommand(target, "Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true
      });
      if (response.exceptionDetails) {
        throw bridgeError("UI_NOT_READY", response.exceptionDetails.text ?? "Flow DOM evaluation failed.", true);
      }
      return response.result?.value;
    };
    const clickAt = (x, y) => cdpClickAt(target, x, y, 70);
    const expectedProjectId = projectIdFromUrl(tab.url ?? "") ?? "";
    const endBoundExpression = `Boolean(((${FLOW_FRAME_BINDING_SRC})(${JSON.stringify(mediaId)}, ${JSON.stringify(expectedProjectId)}, 'end'))?.ok)`;
    try {
      try {
        await chrome.debugger.attach(target, "1.3");
        attached = true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/already attached/i.test(message)) {
          throw bridgeError("UI_NOT_READY", `Cannot attach debugger to bind end frame: ${message}`, true);
        }
        attached = true;
      }
      await ensureInputReachable(target);
      if (await evaluate(endBoundExpression)) return { ok: true, mediaId };
      const endSlot = await evaluate(`(() => {
      const swap = [...document.querySelectorAll('button')].find((button) =>
        [...button.querySelectorAll('i.google-symbols, .google-symbols, i.material-icons')]
          .some((icon) => (icon.textContent || '').trim() === 'swap_horiz'));
      const endRoot = swap?.nextElementSibling;
      const triggers = Array.from(document.querySelectorAll('.frame-trigger'));
      const target = endRoot?.querySelector('button') || triggers[1]?.querySelector('button') || endRoot || triggers[1];
      if (!target) return { ok: false, reason: 'end-slot-not-found' };
      const rect = target.getBoundingClientRect();
      return rect.width && rect.height
        ? { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
        : { ok: false, reason: 'end-slot-not-visible' };
    })()`);
      if (!endSlot.ok || endSlot.x === void 0 || endSlot.y === void 0) {
        throw bridgeError("UI_NOT_READY", `Flow End Frame slot was not available (${endSlot.reason ?? "unknown"}).`, true);
      }
      await clickAt(endSlot.x, endSlot.y);
      await new Promise((resolve) => setTimeout(resolve, 450));
      const dialogOpened = await evaluate(`[...document.querySelectorAll('[role="dialog"], .cdk-overlay-pane, mat-dialog-container')]
      .some((candidate) => candidate.getBoundingClientRect().width > 0 && candidate.getBoundingClientRect().height > 0)`);
      if (!dialogOpened) {
        const opened = await evaluate(`(() => {
        const element = [...document.querySelectorAll('[type="button"][aria-haspopup="dialog"], .frame-trigger, button, div')]
          .find((candidate) => /^(K\u1EBFt th\xFAc|End)$/i.test((candidate.textContent || '').trim())
            || candidate.classList.contains('frame-trigger'));
        element?.click();
        return Boolean(element);
      })()`);
        if (!opened) throw bridgeError("UI_NOT_READY", "Flow End Frame dialog trigger disappeared.", true);
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
      const readDialogMedia = () => evaluate(`((mediaId) => {
      const dialog = [...document.querySelectorAll('[role="dialog"], .cdk-overlay-pane, mat-dialog-container')]
        .find((candidate) => candidate.getBoundingClientRect().width > 0 && candidate.getBoundingClientRect().height > 0);
      
      // Look up poster token from main page if data-media-id is not inside dialog
      const mainMedia = [...document.querySelectorAll('img, video, a, [data-media-id]')]
        .find((el) => [el.getAttribute?.('data-media-id'), el.getAttribute?.('src'), el.currentSrc, el.src]
          .filter(Boolean).some((v) => String(v).includes(mediaId)));
      const mainSrc = mainMedia ? (mainMedia.currentSrc || mainMedia.src || '') : '';
      const token = mainSrc.includes('/asb/') ? mainSrc.split('/asb/')[1]?.slice(0, 20) : '';

      const matches = [...(dialog?.querySelectorAll('img, video, [data-media-id]') || [])]
        .filter((element) => {
          const src = String(element.currentSrc || element.src || element.getAttribute?.('src') || '');
          const directId = String(element.getAttribute?.('data-media-id') || '');
          return directId === mediaId || src.includes(mediaId) || (token && src.includes(token)) || (mediaId && mediaId.length > 8 && src.includes(mediaId.slice(0, 16)));
        })
        .map((element) => ({ element, rect: element.getBoundingClientRect() }))
        .filter(({ rect }) => rect.width > 0 && rect.height > 0)
        .sort((a, b) => b.rect.width * b.rect.height - a.rect.width * a.rect.height);
      // Fallback: if exact match not found yet in freshly opened dialog, pick the first media item (newest)
      const element = matches[0]?.element;
      if (!element) return { ok: false, reason: 'exact-dialog-media-not-found' };
      const card = element.closest('[role="button"], button') || element;
      const rect = card.getBoundingClientRect();
      return { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })(${JSON.stringify(mediaId)})`);
      let media = await readDialogMedia();
      for (let attempt = 0; attempt < 20 && !media.ok; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        media = await readDialogMedia();
      }
      if (!media.ok || media.x === void 0 || media.y === void 0) {
        throw bridgeError("MEDIA_FAILED", `Exact End Frame media ${mediaId} was not found (${media.reason ?? "unknown"}).`, true);
      }
      await clickAt(media.x, media.y);
      await new Promise((resolve) => setTimeout(resolve, 350));
      const readAddButton = () => evaluate(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"], .cdk-overlay-pane, mat-dialog-container')]
        .find((candidate) => candidate.getBoundingClientRect().width > 0 && candidate.getBoundingClientRect().height > 0);
      const button = [...(dialog?.querySelectorAll('button') || [])]
        .find((candidate) => /Th\xEAm v\xE0o c\xE2u l\u1EC7nh|Add to prompt|X\xE1c nh\u1EADn|Confirm|Ch\u1ECDn|Select/i.test(candidate.innerText || ''));
      if (!button) return { ok: false, reason: 'add-to-prompt-not-found' };
      if (button.disabled || button.getAttribute('aria-disabled') === 'true') {
        return { ok: false, reason: 'add-to-prompt-disabled' };
      }
      const rect = button.getBoundingClientRect();
      return { ok: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
      let add = await readAddButton();
      for (let attempt = 0; attempt < 10 && !add.ok; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        add = await readAddButton();
      }
      if (!add.ok || add.x === void 0 || add.y === void 0) {
        throw bridgeError("UI_NOT_READY", `Flow End Frame picker could not commit (${add.reason ?? "unknown"}).`, true);
      }
      await clickAt(add.x, add.y);
      for (let check = 0; check < 10; check += 1) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        if (await evaluate(endBoundExpression)) return { ok: true, mediaId };
      }
      if (!await evaluate(endBoundExpression)) {
        throw bridgeError("MEDIA_FAILED", `Flow did not bind ${mediaId} as the End Frame.`, true);
      }
      return { ok: true, mediaId };
    } finally {
      if (attached) await chrome.debugger.detach(target).catch(() => void 0);
    }
  }
  async function bindRealtimeVideoInput(tab, mediaId, mode) {
    if (tab.id === void 0 || !mediaId) {
      throw bridgeError("INVALID_VALUE", "Extend/Edit Video requires an exact mediaId.", false);
    }
    const projectUrl = (tab.url ?? "").replace(/\/edit\/[0-9a-zA-Z_-]+.*$/, "");
    await ensureDesktopViewport(tab);
    const target = { tabId: tab.id };
    let attached = false;
    const evaluate = async (expression) => {
      const response = await debuggerSendCommand(target, "Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true
      });
      if (response.exceptionDetails) throw bridgeError("UI_NOT_READY", response.exceptionDetails.text ?? "Flow DOM evaluation failed.", true);
      return response.result?.value;
    };
    const clickAt = (x, y) => cdpClickAt(target, x, y, 70);
    try {
      try {
        await chrome.debugger.attach(target, "1.3");
        attached = true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/already attached/i.test(message)) {
          throw bridgeError("UI_NOT_READY", `Cannot attach debugger to bind video input: ${message}`, true);
        }
        attached = true;
      }
      await ensureInputReachable(target);
      const editUrl = `${projectUrl}/edit/${mediaId}`;
      const alreadyThere = String(await evaluate("location.href").catch(() => "")).includes(`/edit/${mediaId}`);
      if (!alreadyThere) {
        await debuggerSendCommand(target, "Page.navigate", { url: editUrl }).catch(() => {
        });
      }
      for (let wait = 0; wait < 60; wait += 1) {
        const ready = await evaluate(`(() => document.readyState === 'complete'
        && location.href.includes(${JSON.stringify(`/edit/${mediaId}`)})
        && (!!document.querySelector('button.settings-trigger-button')
          || Array.from(document.querySelectorAll('button')).some((b) => (b.getAttribute('aria-label') || '').trim() === 'Add clip' || (b.innerText || '').trim() === 'add_2')))()`).catch(() => false);
        if (ready) break;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      const isExtendMode = mode === "Extend Forward";
      if (isExtendMode) await debuggerSendCommand(target, "Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => void 0);
      if (isExtendMode) {
        let engage = { ok: false, stage: "not-run", chip: "" };
        for (let attempt = 0; attempt < EXTEND_ENGAGE_ATTEMPTS && !engage.ok; attempt += 1) {
          if (attempt > 0) {
            await debuggerSendCommand(target, "Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }).catch(() => void 0);
            await debuggerSendCommand(target, "Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }).catch(() => void 0);
            if (engage.stage === "no-add-button") {
              await debuggerSendCommand(target, "Page.navigate", { url: editUrl }).catch(() => void 0);
              for (let wait = 0; wait < 60; wait += 1) {
                const ready = await evaluate(`document.readyState === 'complete' && location.href.includes(${JSON.stringify(`/edit/${mediaId}`)})`).catch(() => false);
                if (ready) break;
                await new Promise((resolve) => setTimeout(resolve, 250));
              }
            }
            await new Promise((resolve) => setTimeout(resolve, 600));
          }
          engage = await evaluate(EXTEND_ENGAGE_EXPRESSION).catch((error) => ({ ok: false, stage: `eval:${error instanceof Error ? error.message : String(error)}`, chip: "", itemRect: null }));
          if (!engage.ok && engage.stage === "chip-not-visible" && engage.itemRect) {
            await clickAt(engage.itemRect.x, engage.itemRect.y).catch(() => void 0);
            for (let wait = 0; wait < 12; wait += 1) {
              await new Promise((resolve) => setTimeout(resolve, 160));
              const chip = String(await evaluate(EXTEND_CHIP_TEXT_EXPRESSION).catch(() => "") ?? "");
              if (chip) {
                engage = { ok: true, stage: "cdp-click-engaged", chip };
                break;
              }
            }
          }
          console.info("[FlowGraph] extend engage", JSON.stringify({ attempt, ok: engage.ok, stage: engage.stage, chip: engage.chip }));
        }
        if (!engage.ok) {
          throw bridgeError(
            "MEDIA_FAILED",
            `EXTEND_MODE_NOT_ENGAGED: Flow editor did not switch to Extend ("M\u1EDF r\u1ED9ng") mode after ${EXTEND_ENGAGE_ATTEMPTS} attempts (${engage.stage}), so nothing was submitted (refusing to send the prompt through the edit composer).`,
            false
          );
        }
      }
      const hereUrl = await evaluate("location.href");
      const projectId = projectIdFromUrl(projectUrl);
      const onScene = Boolean(projectId && hereUrl?.includes(`/project/${projectId}/scene/`));
      if (!hereUrl || !hereUrl.includes(`/edit/${mediaId}`) && !onScene) {
        throw bridgeError("MEDIA_FAILED", `Flow did not navigate to editor for video ${mediaId} (current: ${hereUrl}).`, true);
      }
      return { ok: true, mediaId };
    } finally {
      if (attached) await chrome.debugger.detach(target).catch(() => void 0);
    }
  }
  async function bindRealtimeReferenceMedia(tab, values) {
    if (tab.id === void 0) {
      throw bridgeError("NO_FLOW_TAB", "No Google Flow tab is open.", false);
    }
    const expectedProjectId = projectIdFromUrl(tab.url ?? "");
    const mediaIds = [...new Set(values.map((value) => value.mediaId.trim().toLowerCase()).filter(Boolean))];
    if (mediaIds.some((id) => chipReferenceIdentity("", id) !== id)) {
      throw bridgeError("INVALID_VALUE", "Reference Media requires valid exact UUIDs.", false);
    }
    if (!expectedProjectId) {
      throw bridgeError("PROJECT_MISMATCH", "Reference Media requires an exact Flow project.", false);
    }
    if (mediaIds.length === 0) {
      throw bridgeError("INVALID_VALUE", "Reference Media requires at least one exact mediaId.", false);
    }
    await timeoutable(chrome.tabs.sendMessage(tab.id, {
      type: "FLOWGRAPH_SYNC_SUPPRESS_ECHO",
      field: "referenceMedia",
      value: mediaIds.map((mediaId) => ({ mediaId }))
    }), 2e3).catch(() => void 0);
    await timeoutable(chrome.tabs.sendMessage(tab.id, {
      type: "FLOWGRAPH_SYNC_SUPPRESS_ECHO",
      field: "referenceMedia",
      value: mediaIds.map((mediaId) => ({ mediaId }))
    }), 2e3).catch(() => void 0);
    const target = { tabId: tab.id };
    let attached = false;
    const evaluate = async (expression) => {
      const response = await debuggerSendCommand(target, "Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true
      });
      if (response.exceptionDetails) {
        throw bridgeError("UI_NOT_READY", response.exceptionDetails.text ?? "Flow DOM evaluation failed.", true);
      }
      return response.result?.value;
    };
    const clickAt = (point) => cdpClickAt(target, point.x, point.y, 70);
    const referenceIdsExpression = `(() => {
    // In live Google Flow a committed reference is button.chip-container
    // aria-label="Th\xE0nh ph\u1EA7n", with img.src = /image/<exact-media-uuid>.
    // The asset chooser's virtualized list does NOT expose data-media-id.
    // Never mistake the open picker or a Start/End Frame for a committed chip.
    const editor = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
      || document.querySelector('.ProseMirror[contenteditable="true"]')
      || document.querySelector('[role="textbox"][contenteditable="true"]');
    if (!editor) return [];
    const top = editor.getBoundingClientRect().top;
    const uuid = /\\/image\\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?#]|$)/i;
    return [...document.querySelectorAll('button.chip-container[aria-label="Th\xE0nh ph\u1EA7n"], button.chip-container[aria-label="Ingredient"]')]
      .filter(button => {
        const r = button.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.bottom >= top - 200 && r.top <= top + 70;
      })
      .map(button => {
        const img = button.querySelector('img.chip-image, img');
        return img?.getAttribute('src')?.match(uuid)?.[1]?.toLowerCase()
          || button.getAttribute('data-media-id') || null;
      })
      .filter(Boolean);
  })()`;
    try {
      try {
        await chrome.debugger.attach(target, "1.3");
        attached = true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/already attached/i.test(message)) {
          throw bridgeError("UI_NOT_READY", `Cannot attach debugger to sync reference media: ${message}`, true);
        }
        attached = true;
      }
      await ensureInputReachable(target);
      if (JSON.stringify(await evaluate(referenceIdsExpression)) === JSON.stringify(mediaIds)) {
        return { ok: true, mediaIds };
      }
      const clearComponentChips = async () => {
        for (let attempt = 0; attempt < 12; attempt += 1) {
          const removed = await evaluate(`((projectId) => {
          if (!location.pathname.includes('/project/' + projectId)) {
            return { onProject: false, removed: false };
          }
          const editor = document.querySelector('[data-slate-editor="true"][contenteditable="true"]')
            || document.querySelector('.ProseMirror[contenteditable="true"]')
            || document.querySelector('[role="textbox"][contenteditable="true"]');
          if (!editor) return { onProject: true, removed: false };
          const editorRect = editor.getBoundingClientRect();
          const swap = [...document.querySelectorAll('button')].find((button) =>
            [...button.querySelectorAll('i.google-symbols, .google-symbols, i.material-icons')]
              .some((icon) => (icon.textContent || '').trim() === 'swap_horiz'));
          const frameRoots = [swap?.previousElementSibling, swap?.nextElementSibling].filter(Boolean);
          const button = [...document.querySelectorAll('button')]
            .find((candidate) => {
              if (frameRoots.some((root) => root.contains(candidate))) return false;
              const hasCancel = [...candidate.querySelectorAll('i.google-symbols, .google-symbols')]
                .some((icon) => (icon.textContent || '').trim() === 'cancel');
              const hasMedia = Boolean(candidate.querySelector('img, video, [data-media-id]'));
              const rect = candidate.getBoundingClientRect();
              return hasCancel && hasMedia && rect.width > 0 && rect.height > 0
                && rect.width <= 90 && rect.height <= 90
                && rect.bottom >= editorRect.top - 220 && rect.top <= editorRect.bottom + 80;
            });
          if (!button) return { onProject: true, removed: false };
          button.click();
          return { onProject: true, removed: true };
        })(${JSON.stringify(expectedProjectId)})`);
          if (!removed.onProject) {
            throw bridgeError("PROJECT_MISMATCH", "Flow navigated away while clearing Reference Media.", false);
          }
          if (!removed.removed) break;
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
        if ((await evaluate(referenceIdsExpression)).length > 0) {
          throw bridgeError("PREFLIGHT_FAILED", "Could not clear existing Flow Reference Media.", true);
        }
      };
      await clearComponentChips();
      const readGalleryTile = (id) => evaluate(`((id) => {
      const img = [...document.querySelectorAll('flow-image-tile img[data-media-id]')]
        .find(x => x.getAttribute('data-media-id') === id);
      if (!img) return null;
      const tile = img.closest('flow-image-tile');
      const title = tile?.querySelector('button.footer-left[aria-label]')?.getAttribute('aria-label')
        || tile?.querySelector('button.footer-left')?.textContent?.trim()
        || (tile?.innerText || '').split('\\n').filter(Boolean).slice(1).join(' ').trim();
      const thumbnail = img.getAttribute('src') || img.currentSrc || img.src || '';
      return { found: true, title: String(title || '').trim(), thumbnail };
    })(${JSON.stringify(id)})`);
      let needsGalleryReload = false;
      for (const id of mediaIds) {
        const tile = await readGalleryTile(id);
        if (tile?.found && (!tile.title || !asbFingerprint(tile.thumbnail))) {
          needsGalleryReload = true;
          break;
        }
      }
      if (needsGalleryReload) {
        await debuggerSendCommand(target, "Page.navigate", { url: flowProjectUrlForTab(tab.url ?? "", expectedProjectId) });
        const reloadDeadline = Date.now() + 15e3;
        while (Date.now() < reloadDeadline) {
          await new Promise((resolve) => setTimeout(resolve, 350));
          const readyNow = await evaluate(`((ids) => {
          return ids.every((id) => {
            const img = [...document.querySelectorAll('flow-image-tile img[data-media-id]')].find(x => x.getAttribute('data-media-id') === id);
            const src = img?.getAttribute('src') || '';
            return Boolean(img && /\\/asb\\/[A-Za-z0-9_-]{20,}/.test(src));
          });
        })(${JSON.stringify(mediaIds)})`).catch(() => false);
          if (readyNow) break;
        }
      }
      const referenceAddReady = await evaluate(`(() => {
      const button = document.querySelector('button.add-menu-trigger')
        || document.querySelector('button[aria-label="Th\xEAm th\xE0nh ph\u1EA7n v\xE0o \xF4 nh\u1EADp c\xE2u l\u1EC7nh"]')
        || Array.from(document.querySelectorAll('button')).find((candidate) => {
          const aria = candidate.getAttribute('aria-label') || '';
          const rect = candidate.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && aria.includes('Th\xEAm th\xE0nh ph\u1EA7n v\xE0o \xF4 nh\u1EADp c\xE2u l\u1EC7nh');
        });
      if (!button) return false;
      const rect = button.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    })()`);
      if (!referenceAddReady) {
        const settings = await evaluate(`(() => {
        const b = document.querySelector('button.settings-trigger-button');
        if (!b) return null;
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? { x:r.x+r.width/2, y:r.y+r.height/2 } : null;
      })()`);
        if (!settings) throw bridgeError("UI_NOT_READY", "Flow Settings cannot enable Components mode.", true);
        await clickAt(settings);
        await new Promise((resolve) => setTimeout(resolve, 280));
        const components = await evaluate(`(() => {
        const panes = [...document.querySelectorAll('.cdk-overlay-pane, .mobile-overlay[aria-label="Add assets to the project"]')]
          .filter(x => x.getBoundingClientRect().width > 0);
        const b = panes.flatMap(p => [...p.querySelectorAll('button')])
          .find(x => /Th\xE0nh ph\u1EA7n|Components/i.test(x.innerText || ''));
        if (!b) return null;
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? { x:r.x+r.width/2, y:r.y+r.height/2 } : null;
      })()`);
        if (!components) throw bridgeError("UI_NOT_READY", "Flow Components mode option was not visible.", true);
        await clickAt(components);
        await new Promise((resolve) => setTimeout(resolve, 350));
        for (let esc = 0; esc < 4; esc += 1) {
          const hasPane = await evaluate(`Boolean([...document.querySelectorAll('.cdk-overlay-pane, .mobile-overlay[aria-label="Add assets to the project"]')].some(p => p.getBoundingClientRect().width > 0))`).catch(() => false);
          if (!hasPane) break;
          await debuggerSendCommand(target, "Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }).catch(() => void 0);
          await debuggerSendCommand(target, "Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }).catch(() => void 0);
          await new Promise((resolve) => setTimeout(resolve, 180));
        }
        const activated = await evaluate("Boolean(document.querySelector('button.add-menu-trigger'))");
        if (!activated) throw bridgeError("UI_NOT_READY", "Flow did not activate Components picker.", true);
        const promotedRefs = await evaluate(referenceIdsExpression);
        if (JSON.stringify(promotedRefs) === JSON.stringify(mediaIds)) {
          return { ok: true, mediaIds };
        }
        if (promotedRefs.length > 0) {
          await clearComponentChips();
        }
      }
      for (const [index, mediaId] of mediaIds.entries()) {
        const galleryTile = await readGalleryTile(mediaId);
        const gallery = galleryTile && galleryTile.title && galleryTile.thumbnail ? { title: galleryTile.title, thumbnail: galleryTile.thumbnail } : null;
        if (!gallery?.title || !asbFingerprint(gallery.thumbnail))
          throw bridgeError("MEDIA_FAILED", "Exact Reference Media was not found in the project gallery.", false);
        const stalePicker = await evaluate(`[...document.querySelectorAll('.cdk-overlay-pane, .mobile-overlay[aria-label="Add assets to the project"]')]
        .some(p => p.getBoundingClientRect().width > 0
          && p.querySelector('flow-add-menu-popover-content input[aria-label="Search assets"], flow-add-menu-popover-content input[placeholder="Search assets"], flow-add-menu-popover-content input[placeholder="T\xECm ki\u1EBFm th\xE0nh ph\u1EA7n"], flow-add-menu-popover-content input.search-input, flow-mobile-add-menu-header input[aria-label="Search assets"]'))`);
        if (stalePicker) {
          await debuggerSendCommand(target, "Input.dispatchKeyEvent", {
            type: "keyDown",
            key: "Escape",
            code: "Escape",
            windowsVirtualKeyCode: 27
          });
          await debuggerSendCommand(target, "Input.dispatchKeyEvent", {
            type: "keyUp",
            key: "Escape",
            code: "Escape",
            windowsVirtualKeyCode: 27
          });
          await new Promise((resolve) => setTimeout(resolve, 180));
        }
        const trigger = await evaluate(`(() => {
        const b=document.querySelector('button.add-menu-trigger'); if(!b) return null;
        const r=b.getBoundingClientRect(); return r.width && r.height ? {x:r.x+r.width/2,y:r.y+r.height/2} : null;
      })()`);
        if (!trigger) throw bridgeError("UI_NOT_READY", "Flow Components add button is missing.", true);
        await clickAt(trigger);
        let search = null;
        for (let ready = 0; ready < 18; ready += 1) {
          await new Promise((resolve) => setTimeout(resolve, 200));
          search = await evaluate(`(() => {
        const pane=[...document.querySelectorAll('.cdk-overlay-pane, .mobile-overlay[aria-label="Add assets to the project"]')]
          .find(p=>p.getBoundingClientRect().width>0&&p.querySelector('flow-add-menu-popover-content input[aria-label="Search assets"], flow-add-menu-popover-content input[placeholder="Search assets"], flow-add-menu-popover-content input[placeholder="T\xECm ki\u1EBFm th\xE0nh ph\u1EA7n"], flow-add-menu-popover-content input.search-input, flow-mobile-add-menu-header input[aria-label="Search assets"]'));
        const input=pane?.querySelector('flow-add-menu-popover-content input[aria-label="Search assets"], flow-add-menu-popover-content input[placeholder="Search assets"], flow-add-menu-popover-content input[placeholder="T\xECm ki\u1EBFm th\xE0nh ph\u1EA7n"], flow-add-menu-popover-content input.search-input, flow-mobile-add-menu-header input[aria-label="Search assets"]');
        if(!input) return null;
        const r=input.getBoundingClientRect();return r.width&&r.height?{x:r.x+r.width/2,y:r.y+r.height/2}:null;
      })()`);
          if (search) break;
        }
        if (!search) throw bridgeError("UI_NOT_READY", "Flow Components picker failed to expose one visible Search assets input.", false);
        await clickAt(search);
        await debuggerSendCommand(
          target,
          "Input.dispatchKeyEvent",
          { type: "keyDown", key: "a", code: "KeyA", modifiers: 2, windowsVirtualKeyCode: 65 }
        );
        await debuggerSendCommand(
          target,
          "Input.dispatchKeyEvent",
          { type: "keyUp", key: "a", code: "KeyA", modifiers: 2, windowsVirtualKeyCode: 65 }
        );
        await debuggerSendCommand(target, "Input.insertText", { text: gallery.title });
        await new Promise((resolve) => setTimeout(resolve, 380));
        let matched;
        for (let attempt = 0; attempt < 12; attempt++) {
          const candidates = await evaluate(`(() => {
          const pane=[...document.querySelectorAll('.cdk-overlay-pane, .mobile-overlay[aria-label="Add assets to the project"]')]
            .find(p=>p.getBoundingClientRect().width>0&&p.querySelector('flow-add-menu-popover-content input[aria-label="Search assets"], flow-add-menu-popover-content input[placeholder="Search assets"], flow-add-menu-popover-content input[placeholder="T\xECm ki\u1EBFm th\xE0nh ph\u1EA7n"], flow-add-menu-popover-content input.search-input, flow-mobile-add-menu-header input[aria-label="Search assets"]'));
          return [...(pane?.querySelectorAll('flow-add-menu-asset-item')||[])].map(row=>{
            const img=row.querySelector('img[src*="/asb/"]');
            const r=(row.querySelector('.asset-thumbnail') || img || row).getBoundingClientRect();
            return img&&r.width&&r.height?{x:r.x+r.width/2,y:r.y+r.height/2,thumbnail:img.src,title:row.innerText||''}:null;
          }).filter(Boolean);
        })()`);
          const exact = candidates.filter((c) => sameReferenceThumbnail(gallery.thumbnail, c.thumbnail) && c.title.includes(gallery.title));
          if (exact.length > 1) throw bridgeError("MEDIA_FAILED", "Multiple identical assets in Flow picker.", false);
          if (exact.length === 1) {
            matched = { x: exact[0].x, y: exact[0].y };
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 280));
        }
        if (!matched) throw bridgeError("MEDIA_FAILED", "Exact Reference Media thumbnail missing from picker.", true);
        await clickAt(matched);
        const expected = JSON.stringify(mediaIds.slice(0, index + 1));
        let directCommit = false;
        let confirm = null;
        for (let settle = 0; settle < 20; settle += 1) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          if (JSON.stringify(await evaluate(referenceIdsExpression)) === expected) {
            directCommit = true;
            break;
          }
          confirm = await evaluate(`(() => {
          const panes = [...document.querySelectorAll('.cdk-overlay-pane, .mobile-overlay[aria-label="Add assets to the project"]')].filter(x => x.getBoundingClientRect().width > 0);
          const b = panes.flatMap(p => [...p.querySelectorAll('button')])
            .find(b => /Th\xEAm v\xE0o c\xE2u l\u1EC7nh|Add to prompt/i.test(b.innerText || '') && !b.disabled);
          if (!b) return null; const r = b.getBoundingClientRect();
          return r.width && r.height ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
        })()`);
          if (confirm) break;
        }
        if (!directCommit) {
          if (!confirm) throw bridgeError("UI_NOT_READY", "Flow Add to prompt unavailable and no exact media chip was committed.", true);
          await clickAt(confirm);
        }
        let confirmed = false;
        for (let attempt = 0; attempt < 12; attempt++) {
          const applied2 = await evaluate(referenceIdsExpression);
          if (JSON.stringify(applied2) === JSON.stringify(mediaIds.slice(0, index + 1))) {
            confirmed = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 280));
        }
        if (!confirmed) throw bridgeError("MEDIA_FAILED", "Flow did not commit the exact media ID in its reference chip.", true);
      }
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const overlays = await evaluate(`[...document.querySelectorAll('.cdk-overlay-pane, .mobile-overlay[aria-label="Add assets to the project"]')].filter((pane) => {
        const rect = pane.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      }).length`).catch(() => 0);
        if (!overlays) break;
        await debuggerSendCommand(target, "Input.dispatchKeyEvent", {
          type: "keyDown",
          key: "Escape",
          code: "Escape",
          windowsVirtualKeyCode: 27
        }).catch(() => void 0);
        await debuggerSendCommand(target, "Input.dispatchKeyEvent", {
          type: "keyUp",
          key: "Escape",
          code: "Escape",
          windowsVirtualKeyCode: 27
        }).catch(() => void 0);
        await new Promise((resolve) => setTimeout(resolve, 180));
      }
      const applied = await evaluate(referenceIdsExpression);
      if (JSON.stringify(applied) !== JSON.stringify(mediaIds)) {
        throw bridgeError(
          "MEDIA_FAILED",
          `Flow Reference Media order mismatch (requested ${mediaIds.join(", ")}, applied ${applied.join(", ")}).`,
          true
        );
      }
      return { ok: true, mediaIds: applied };
    } finally {
      if (attached) await chrome.debugger.detach(target).catch(() => void 0);
    }
  }
  async function bindRealtimeMode(tab, mode) {
    const requested = mode === "IMAGE" || mode === "VIDEO" ? mode : null;
    if (tab.id === void 0 || !requested) {
      throw bridgeError("INVALID_VALUE", "Mode must be IMAGE or VIDEO.", false);
    }
    clearModelProof();
    await ensureDesktopViewport(tab);
    const target = { tabId: tab.id };
    let attached = false;
    const evaluate = async (expression) => {
      const response = await debuggerSendCommand(target, "Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true
      });
      if (response.exceptionDetails) {
        throw bridgeError("UI_NOT_READY", response.exceptionDetails.text ?? "Flow DOM evaluation failed.", true);
      }
      return response.result?.value;
    };
    const clickAt = (x, y) => cdpClickAt(target, x, y);
    const readChip = () => evaluate(`(() => {
    const button = document.querySelector('button.settings-trigger-button');
    return button ? (button.innerText || '').replace(/\\s+/g, ' ').trim() : '';
  })()`);
    const closeOverlays = async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const count = await evaluate(`document.querySelectorAll('.cdk-overlay-pane, [role="menu"][data-state="open"]').length`).catch(() => 0);
        if (!count) return;
        await debuggerSendCommand(target, "Input.dispatchKeyEvent", {
          type: "keyDown",
          key: "Escape",
          code: "Escape",
          windowsVirtualKeyCode: 27
        }).catch(() => void 0);
        await debuggerSendCommand(target, "Input.dispatchKeyEvent", {
          type: "keyUp",
          key: "Escape",
          code: "Escape",
          windowsVirtualKeyCode: 27
        }).catch(() => void 0);
        await new Promise((resolve) => setTimeout(resolve, 140));
      }
    };
    const modeMatches = (chip) => canSubmitGenerateWithComposerMode({
      kind: requested === "VIDEO" ? "t2v" : "t2i",
      liveChipText: chip
    });
    try {
      try {
        await chrome.debugger.attach(target, "1.3");
        attached = true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/already attached/i.test(message)) {
          throw bridgeError("UI_NOT_READY", `Cannot attach debugger to switch mode: ${message}`, true);
        }
      }
      await ensureInputReachable(target);
      await closeOverlays();
      let chip = await readChip();
      if (modeMatches(chip)) return { ok: true, value: requested };
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const trigger = await evaluate(`(() => {
        const button = document.querySelector('button.settings-trigger-button');
        if (!button) return { ok: false };
        button.scrollIntoView({ block: 'center', inline: 'center' });
        const r = button.getBoundingClientRect();
        return r.width > 8 && r.height > 8
          ? { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 }
          : { ok: false };
      })()`);
        if (!trigger.ok || trigger.x === void 0 || trigger.y === void 0) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
        await clickAt(trigger.x, trigger.y);
        await new Promise((resolve) => setTimeout(resolve, 350));
        const targetMode = await evaluate(`(() => {
        const group = document.querySelector('flow-toggles[aria-label="Mode"]');
        const controls = group ? [...group.querySelectorAll('button[role="radio"]')] : [];
        const label = (control) => (control.querySelector('.toggle-text')?.textContent || '').trim().toLowerCase();
        const wanted = controls.find((control) => label(control) === (${requested === "VIDEO"} ? 'video' : 'image') ||
          label(control) === (${requested === "VIDEO"} ? 'video' : 'h\xECnh \u1EA3nh'));
        if (!wanted) return { ok: false, options: controls.map(label) };
        wanted.scrollIntoView({ block: 'center', inline: 'center' });
        const r = wanted.getBoundingClientRect();
        return r.width > 8 && r.height > 8
          ? { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 }
          : { ok: false };
      })()`);
        if (!targetMode.ok || targetMode.x === void 0 || targetMode.y === void 0) {
          await closeOverlays();
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
        await clickAt(targetMode.x, targetMode.y);
        for (let verify = 0; verify < 12; verify += 1) {
          const checked = await evaluate(`(() => {
          const group = document.querySelector('flow-toggles[aria-label="Mode"]');
          const selected = group?.querySelector('button[role="radio"][aria-checked="true"] .toggle-text');
          const value = (selected?.textContent || '').trim().toLowerCase();
          return value === (${requested === "VIDEO"} ? 'video' : 'image') ||
            value === (${requested === "VIDEO"} ? 'video' : 'h\xECnh \u1EA3nh');
        })()`).catch(() => false);
          chip = await readChip();
          if (checked && modeMatches(chip)) break;
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        await closeOverlays();
        let stableReads = 0;
        for (let tick = 0; tick < 6; tick += 1) {
          chip = await readChip();
          stableReads = modeMatches(chip) ? stableReads + 1 : 0;
          if (stableReads >= 2) return { ok: true, value: requested };
          await new Promise((resolve) => setTimeout(resolve, 220));
        }
      }
      let finalStableReads = 0;
      for (let tick = 0; tick < 4; tick += 1) {
        chip = await readChip();
        finalStableReads = modeMatches(chip) ? finalStableReads + 1 : 0;
        if (finalStableReads >= 2) return { ok: true, value: requested };
        if (tick < 3) await new Promise((resolve) => setTimeout(resolve, 180));
      }
      throw bridgeError(
        "UI_NOT_READY",
        `Flow composer did not commit ${requested} mode (chip: ${chip || "none"}).`,
        true
      );
    } finally {
      if (attached) await chrome.debugger.detach(target).catch(() => void 0);
    }
  }
  async function bindRealtimeDuration(tab, value) {
    const requested = Number(value);
    if (tab.id === void 0 || !Number.isFinite(requested) || requested <= 0) {
      throw bridgeError("INVALID_VALUE", "Duration must be a positive number of seconds.", false);
    }
    await ensureDesktopViewport(tab);
    const target = { tabId: tab.id };
    let attached = false;
    const evaluate = async (expression) => {
      const response = await debuggerSendCommand(target, "Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true
      });
      if (response.exceptionDetails) {
        throw bridgeError("UI_NOT_READY", response.exceptionDetails.text ?? "Flow DOM evaluation failed.", true);
      }
      return response.result?.value;
    };
    const clickAt = (x, y) => cdpClickAt(target, x, y);
    const closeOverlays = async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const count = await evaluate(`document.querySelectorAll('.cdk-overlay-pane').length`).catch(() => 0);
        if (!count) return;
        await debuggerSendCommand(target, "Input.dispatchKeyEvent", {
          type: "keyDown",
          key: "Escape",
          code: "Escape",
          windowsVirtualKeyCode: 27
        }).catch(() => void 0);
        await debuggerSendCommand(target, "Input.dispatchKeyEvent", {
          type: "keyUp",
          key: "Escape",
          code: "Escape",
          windowsVirtualKeyCode: 27
        }).catch(() => void 0);
        await new Promise((resolve) => setTimeout(resolve, 140));
      }
    };
    const readDuration = () => evaluate(`(() => {
    const button = document.querySelector('button.settings-trigger-button');
    const text = (button?.innerText || '').replace(/\\s+/g, ' ').trim().toLowerCase();
    const match = text.match(/(?:^|\\s|\xB7)(\\d+)\\s*(?:s|sec|seconds?|gi\xE2y|giay)(?:\\s|$|\xB7)/i);
    return match ? Number(match[1]) : null;
  })()`);
    try {
      try {
        await chrome.debugger.attach(target, "1.3");
        attached = true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/already attached/i.test(message)) {
          throw bridgeError("UI_NOT_READY", `Cannot attach debugger to set duration: ${message}`, true);
        }
      }
      await ensureInputReachable(target);
      await closeOverlays();
      if (await readDuration() === requested) return { ok: true, value: requested };
      let lastAvailable = [];
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const trigger = await evaluate(`(() => {
        const button = document.querySelector('button.settings-trigger-button');
        if (!button) return { ok: false };
        button.scrollIntoView({ block: 'center', inline: 'center' });
        const r = button.getBoundingClientRect();
        return r.width > 8 && r.height > 8
          ? { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 }
          : { ok: false };
      })()`);
        if (!trigger.ok || trigger.x === void 0 || trigger.y === void 0) {
          await new Promise((resolve) => setTimeout(resolve, 220));
          continue;
        }
        await clickAt(trigger.x, trigger.y);
        await new Promise((resolve) => setTimeout(resolve, 350));
        const sliderApplied = await evaluate(`(() => {
        const panes = [...document.querySelectorAll('.cdk-overlay-pane')].filter((pane) => {
          const r = pane.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        const pane = panes.find((p) => p.querySelector('mat-slider input[type="range"], input[type="range"]'));
        const inp = pane?.querySelector('mat-slider input[type="range"], input[type="range"]');
        if (!pane || !inp) return { handled: false };
        const text = (pane.innerText || '').replace(/\\s+/g, ' ');
        const secMatch = text.match(/(?:\u0110\u1ED9 d\xE0i|Duration|Length)\\s*(\\d+)\\s*(?:s|sec|seconds?|gi\xE2y|giay)/i);
        const currentSec = secMatch ? Number(secMatch[1]) : NaN;
        const min = Number(inp.min || 0);
        const max = Number(inp.max || 0);
        const currentVal = Number(inp.value);
        if (!Number.isFinite(currentSec) || !Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(currentVal)) {
          return { handled: false };
        }
        const minSec = currentSec - (currentVal - min);
        const maxSec = currentSec + (max - currentVal);
        const targetVal = currentVal + (${requested} - currentSec);
        if (targetVal < min || targetVal > max) {
          return { handled: true, outOfRange: true, minSec, maxSec };
        }
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        if (setter) setter.call(inp, String(targetVal));
        else inp.value = String(targetVal);
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.dispatchEvent(new Event('change', { bubbles: true }));
        return { handled: true, minSec, maxSec };
      })()`);
        if (sliderApplied.handled) {
          if (sliderApplied.outOfRange) {
            await closeOverlays();
            throw bridgeError(
              "INVALID_VALUE",
              `Flow duration slider supports ${sliderApplied.minSec ?? "?"}s\u2013${sliderApplied.maxSec ?? "?"}s, cannot set ${requested}s.`,
              false
            );
          }
          await new Promise((resolve) => setTimeout(resolve, 400));
          await closeOverlays();
          let stableReads2 = 0;
          for (let tick = 0; tick < 6; tick += 1) {
            const applied2 = await readDuration();
            stableReads2 = applied2 === requested ? stableReads2 + 1 : 0;
            if (stableReads2 >= 2) return { ok: true, value: requested };
            await new Promise((resolve) => setTimeout(resolve, 180));
          }
          continue;
        }
        const targetDuration = await evaluate(`(() => {
        const parse = (value) => {
          const text = (value || '').replace(/\\s+/g, ' ').trim().toLowerCase();
          const match = text.match(/^(\\d+)\\s*(?:s|sec|seconds?|gi\xE2y|giay)$/i);
          return match ? Number(match[1]) : null;
        };
        const panes = [...document.querySelectorAll('.cdk-overlay-pane')].filter((pane) => {
          const r = pane.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        const controls = panes.flatMap((pane) => [...pane.querySelectorAll('button[role="radio"], .mat-button-toggle-button, button')]);
        const durationControls = controls.map((control) => ({ control, seconds: parse(control.innerText || control.textContent || '') }))
          .filter((entry) => entry.seconds !== null);
        const available = [...new Set(durationControls.map((entry) => entry.seconds))];
        const wanted = durationControls.find((entry) => entry.seconds === ${requested});
        if (!wanted) return { ok: false, hasPane: panes.length > 0, available };
        const r = wanted.control.getBoundingClientRect();
        return r.width > 8 && r.height > 8
          ? { ok: true, hasPane: true, x: r.left + r.width / 2, y: r.top + r.height / 2, available }
          : { ok: false, hasPane: panes.length > 0, available };
      })()`);
        lastAvailable = targetDuration.available || [];
        if (!targetDuration.ok || targetDuration.x === void 0 || targetDuration.y === void 0) {
          await closeOverlays();
          if (lastAvailable.length > 0 && !lastAvailable.includes(requested)) {
            throw bridgeError("INVALID_VALUE", `Flow does not expose ${requested}s for the selected model/mode.`, false);
          }
          if (targetDuration.hasPane && lastAvailable.length === 0) {
            throw bridgeError("NO_UI_COUNTERPART", "Flow duration control is not available for the selected model/mode.", false);
          }
          await new Promise((resolve) => setTimeout(resolve, 220));
          continue;
        }
        await clickAt(targetDuration.x, targetDuration.y);
        await new Promise((resolve) => setTimeout(resolve, 450));
        await closeOverlays();
        let stableReads = 0;
        for (let tick = 0; tick < 6; tick += 1) {
          const applied2 = await readDuration();
          stableReads = applied2 === requested ? stableReads + 1 : 0;
          if (stableReads >= 2) return { ok: true, value: requested };
          await new Promise((resolve) => setTimeout(resolve, 180));
        }
      }
      const applied = await readDuration();
      throw bridgeError("UI_NOT_READY", `Flow duration did not commit ${requested}s (read back ${applied ?? "none"}).`, true);
    } finally {
      if (attached) await chrome.debugger.detach(target).catch(() => void 0);
    }
  }
  async function bindRealtimeModelCached(tab, modelLabel, opts = {}) {
    const requested = modelLabel.trim();
    const urlOf = async () => tab.id === void 0 ? "" : (await chrome.tabs.get(tab.id).catch(() => void 0))?.url ?? "";
    if (tab.id !== void 0 && requested && hasFreshModelProof(tab.id, requested, await urlOf())) {
      return { ok: true, model: requested };
    }
    const result = await bindRealtimeModel(tab, modelLabel, opts);
    if (tab.id !== void 0) rememberModelProof({ tabId: tab.id, model: requested, url: await urlOf(), at: Date.now() });
    return result;
  }
  async function bindRealtimeModel(tab, modelLabel, opts = {}) {
    const requested = modelLabel.trim();
    if (tab.id === void 0 || !requested) {
      throw bridgeError("INVALID_VALUE", "Model requires an exact label.", false);
    }
    await ensureDesktopViewport(tab);
    const target = { tabId: tab.id };
    let attached = false;
    const evaluate = async (expression) => {
      const response = await debuggerSendCommand(target, "Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true
      });
      if (response.exceptionDetails) {
        throw bridgeError("UI_NOT_READY", response.exceptionDetails.text ?? "Flow DOM evaluation failed.", true);
      }
      return response.result?.value;
    };
    const clickAt = (x, y) => cdpClickAt(target, x, y);
    const chipText = () => evaluate(`(() => {
    const clean = (value) => (value || '')
      .replace(/arrow_drop_down/gi, ' ')
      .replace(/volume_up/gi, ' ')
      .replace(/\\s+/g, ' ')
      .trim();
    // Model identity is authoritative only on the parent Settings pane. A model
    // submenu lists every option at once, so distinguish the two by the number of
    // model entries: the Settings pane exposes exactly ONE model trigger
    // (aria-haspopup=menu), while the submenu shows many selectable options.
    // NOTE: Flow's Settings pane no longer always renders a standalone
    // "H\xECnh \u1EA3nh/Video" mode button (the composer modality now comes from aspect
    // ratio / resolution / duration chips), so requiring a mode button here made
    // chipText() silently return '' and every model switch fail with "chip: none".
    const panes = [...document.querySelectorAll('.cdk-overlay-pane, [role="menu"][data-state="open"]')];
    const settingsPane = panes.find((root) => {
      const buttons = [...root.querySelectorAll('button')];
      const modelButtons = buttons.filter((button) => button.getAttribute('aria-haspopup') === 'menu'
        && /banana|veo|omni|imagen/i.test(clean(button.innerText)));
      // Exactly one model trigger => a Settings pane, not the model submenu.
      if (modelButtons.length !== 1) return false;
      // Guard against misreading the open model submenu, which lists options as
      // plain menuitems rather than a single aria-haspopup trigger.
      const optionCount = [...root.querySelectorAll('[role="menuitem"], [role="option"]')]
        .map((el) => clean(el.innerText))
        .filter((text) => /banana|veo|omni|imagen/i.test(text)).length;
      return optionCount < 2;
    });
    const btn = settingsPane && [...settingsPane.querySelectorAll('button')]
      .find((button) => button.getAttribute('aria-haspopup') === 'menu'
        && /banana|veo|omni|imagen/i.test(clean(button.innerText)));
    return btn ? clean(btn.innerText) : '';
  })()`);
    const closeModelMenu = async () => {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const count = await evaluate(`[...document.querySelectorAll('.cdk-overlay-pane, [role="menu"][data-state="open"]')].filter((x)=>{const r=x.getBoundingClientRect();return r.width>2&&r.height>2}).length`).catch(() => 0);
        if (!count) break;
        await debuggerSendCommand(target, "Input.dispatchKeyEvent", {
          type: "keyDown",
          key: "Escape",
          code: "Escape",
          windowsVirtualKeyCode: 27
        }).catch(() => void 0);
        await debuggerSendCommand(target, "Input.dispatchKeyEvent", {
          type: "keyUp",
          key: "Escape",
          code: "Escape",
          windowsVirtualKeyCode: 27
        }).catch(() => void 0);
        await new Promise((resolve) => setTimeout(resolve, 160));
      }
    };
    const listModelOptions = () => evaluate(`(() => {
    const clean = (value) => (value || '')
      .replace(/arrow_drop_down/gi, ' ')
      .replace(/volume_up/gi, ' ')
      .replace(/\\s+/g, ' ')
      .trim();
    const panes = [...document.querySelectorAll('.cdk-overlay-pane, [role="menu"][data-state="open"], [role="listbox"]')];
    const modelPane = panes.find((root) => {
      const texts = [...root.querySelectorAll('[role="menuitem"], [role="option"], button')].map((el) => clean(el.innerText));
      return texts.filter((text) => /banana|veo|omni|imagen/i.test(text)).length >= 2
        && !texts.some((text) => /^x[1-4]$/i.test(text));
    });
    const nodes = modelPane ? [...modelPane.querySelectorAll('[role="menuitem"], [role="option"], button')] : [];
    return nodes.map((el) => {
      const r = el.getBoundingClientRect();
      return {
        text: clean(el.innerText),
        x: r.left + r.width / 2,
        y: r.top + r.height / 2,
        w: r.width,
        h: r.height,
      };
    }).filter((o) => o.w > 8 && o.h > 8 && o.text && /banana|veo|omni|imagen/i.test(o.text));
  })()`);
    try {
      try {
        await chrome.debugger.attach(target, "1.3");
        attached = true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/already attached/i.test(message)) {
          throw bridgeError("UI_NOT_READY", `Cannot attach debugger to switch model: ${message}`, true);
        }
      }
      await ensureInputReachable(target);
      {
        let triggerReady = false;
        for (let wait = 0; wait < 40; wait += 1) {
          triggerReady = Boolean(await evaluate(
            `document.readyState === 'complete' && !!document.querySelector('button.settings-trigger-button')`
          ).catch(() => false));
          if (triggerReady) break;
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
        if (!triggerReady) {
          throw bridgeError(
            "UI_NOT_READY",
            `Flow composer Settings trigger did not mount before model switch "${requested}" (page not ready). Likely mid-navigation (e.g. Extend /edit editor still loading).`,
            true
          );
        }
      }
      await closeModelMenu();
      let chip = "";
      const seenOptions = /* @__PURE__ */ new Set();
      for (let switchAttempt = 0; switchAttempt < 3; switchAttempt += 1) {
        chip = await chipText();
        if (composerChipMatchesRequestedModel(chip, requested)) {
          return { ok: true, model: requested };
        }
        if (switchAttempt > 0) {
          await closeModelMenu();
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        let opened = false;
        for (let attempt = 0; attempt < 3 && !opened; attempt += 1) {
          chip = await chipText();
          if (composerChipMatchesRequestedModel(chip, requested)) {
            return { ok: true, model: requested };
          }
          const trigger = await evaluate(`(() => {
        const btn = document.querySelector('button.settings-trigger-button');
        if (!btn) return { exists: false, hasGeom: false };
        btn.scrollIntoView({ block: 'center', inline: 'center' });
        const r = btn.getBoundingClientRect();
        return (r.width && r.height)
          ? { exists: true, hasGeom: true, x: r.left + r.width / 2, y: r.top + r.height / 2 }
          : { exists: true, hasGeom: false };
      })()`);
          if (!trigger.exists) {
            await new Promise((resolve) => setTimeout(resolve, 250));
            continue;
          }
          const domOpened = await evaluate(`(()=>{const b=document.querySelector('button.settings-trigger-button');if(!b)return false;b.click();return true})()`);
          if (!domOpened && trigger.hasGeom && trigger.x !== void 0 && trigger.y !== void 0) {
            await clickAt(trigger.x, trigger.y);
          }
          await new Promise((resolve) => setTimeout(resolve, 500));
          opened = Boolean(await evaluate(`(()=>{const clean=(v)=>(v||'').replace(/\\s+/g,' ').trim();return [...document.querySelectorAll('.cdk-overlay-pane')].some((root)=>{const modelBtns=[...root.querySelectorAll('button')].filter((b)=>b.getAttribute('aria-haspopup')==='menu'&&/banana|veo|omni|imagen/i.test(clean(b.innerText)));if(modelBtns.length!==1)return false;const opts=[...root.querySelectorAll('[role="menuitem"],[role="option"]')].map((el)=>clean(el.innerText)).filter((t)=>/banana|veo|omni|imagen/i.test(t)).length;return opts<2})})()`));
        }
        if (!opened) {
          continue;
        }
        chip = await chipText();
        if (composerChipMatchesRequestedModel(chip, requested)) {
          await closeModelMenu();
          return { ok: true, model: requested };
        }
        let options = await listModelOptions();
        for (const option of options) seenOptions.add(option.text);
        let item = options.find((option) => flowModelOptionMatchesRequested(option.text, requested) && !/arrow_drop_down/i.test(option.text));
        if (!item) {
          const group = await evaluate(`(() => {
        const clean = (value) => (value || '').replace(/\\s+/g, ' ').trim();
        const roots = [...document.querySelectorAll('.cdk-overlay-pane, [role="menu"], [role="listbox"]')];
        const btn = roots
          .flatMap((root) => [...root.querySelectorAll('button')])
          .find((b) => {
            const aria = (b.getAttribute('aria-label') || '').toLowerCase();
            const text = clean(b.innerText);
            return b.getAttribute('aria-haspopup') === 'menu'
              && (aria.includes('m\xF4 h\xECnh') || aria.includes('model') || /banana|veo|omni|imagen/i.test(text));
          });
        if (!btn) return { ok: false };
        btn.scrollIntoView({ block: 'center', inline: 'center' });
        const r = btn.getBoundingClientRect();
        return r.width && r.height ? { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2 } : { ok: false };
      })()`);
          if (!group.ok || group.x === void 0 || group.y === void 0) {
            continue;
          }
          await clickAt(group.x, group.y);
          await new Promise((resolve) => setTimeout(resolve, 400));
          options = await listModelOptions();
          for (const option of options) seenOptions.add(option.text);
          item = options.find((option) => flowModelOptionMatchesRequested(option.text, requested) && !/arrow_drop_down/i.test(option.text));
        }
        if (!item) {
          continue;
        }
        await clickAt(item.x, item.y);
        await new Promise((resolve) => setTimeout(resolve, 400));
        for (let tick = 0; tick < 8; tick += 1) {
          chip = await chipText();
          if (composerChipMatchesRequestedModel(chip, requested)) {
            await closeModelMenu();
            return { ok: true, model: requested };
          }
          if (tick < 7) await new Promise((resolve) => setTimeout(resolve, 250));
        }
        await closeModelMenu();
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      chip = chip || "";
      if (opts.kind === "extend") {
        chip = chip || await chipText().catch(() => "");
        const verdict = resolveExtendModelCommit({ requested, chip, options: [...seenOptions] });
        await closeModelMenu().catch(() => void 0);
        if (verdict.ok) {
          console.info(`[FlowGraph Sync] Extend model "${requested}" not offered by Flow; using committed "${verdict.model}".`);
          return { ok: true, model: verdict.model, substituted: verdict.substituted };
        }
        throw bridgeError("INVALID_MODEL", verdict.message, true);
      }
      throw bridgeError(
        "INVALID_MODEL",
        `Flow model did not commit "${requested}" (chip: ${chip || "none"}).`,
        true
      );
    } finally {
      if (attached) await chrome.debugger.detach(target).catch(() => void 0);
    }
  }
  async function forwardSyncWrite(request) {
    const payload = request.payload ?? {};
    const requestedProjectId = typeof payload.projectId === "string" ? payload.projectId : void 0;
    if (!requestedProjectId) {
      return makeError(request.requestId, "PROJECT_REQUIRED", "Realtime sync requires an explicit projectId.", false);
    }
    const tab = await findFlowTab(requestedProjectId);
    if (!tab?.id) return makeError(request.requestId, "NO_FLOW_TAB", "No Google Flow tab is open.", false);
    await ensureFlowContentScript(tab.id);
    const tabProjectId = projectIdFromUrl(tab.url ?? "");
    if (!tabProjectId || tabProjectId !== requestedProjectId) {
      return makeError(
        request.requestId,
        "PROJECT_MISMATCH",
        `Flow tab project ${tabProjectId ?? "none"} does not match sync project ${requestedProjectId}.`,
        false
      );
    }
    if (request.type === "FLOWGRAPH_SYNC_SET_MODE") {
      try {
        return makeResponse(request.requestId, await bindRealtimeMode(tab, payload.value));
      } catch (error) {
        const normalized = normalizeError(error);
        return makeError(request.requestId, normalized.code, normalized.message, normalized.retryable, normalized.reason);
      }
    }
    if (request.type === "FLOWGRAPH_SYNC_SET_MODEL") {
      try {
        return makeResponse(request.requestId, await bindRealtimeModel(tab, String(payload.value ?? "")));
      } catch (error) {
        const normalized = normalizeError(error);
        return makeError(request.requestId, normalized.code, normalized.message, normalized.retryable, normalized.reason);
      }
    }
    if (request.type === "FLOWGRAPH_SYNC_SET_DURATION") {
      try {
        return makeResponse(request.requestId, await bindRealtimeDuration(tab, payload.value));
      } catch (error) {
        const normalized = normalizeError(error);
        return makeError(request.requestId, normalized.code, normalized.message, normalized.retryable, normalized.reason);
      }
    }
    if (SYNC_FOREGROUND_TYPES.has(request.type) && !tab.active) {
    }
    if (request.type === "FLOWGRAPH_SYNC_START_FRAME") {
      const mediaId = typeof payload.value?.mediaId === "string" ? String(payload.value.mediaId) : "";
      try {
        return makeResponse(request.requestId, await bindRealtimeStartImage(tab, mediaId));
      } catch (error) {
        const normalized = normalizeError(error);
        return makeError(request.requestId, normalized.code, normalized.message, normalized.retryable, normalized.reason);
      }
    }
    if (request.type === "FLOWGRAPH_SYNC_END_FRAME") {
      const mediaId = typeof payload.value?.mediaId === "string" ? String(payload.value.mediaId) : "";
      try {
        return makeResponse(request.requestId, await bindRealtimeEndImage(tab, mediaId));
      } catch (error) {
        const normalized = normalizeError(error);
        return makeError(request.requestId, normalized.code, normalized.message, normalized.retryable, normalized.reason);
      }
    }
    if (request.type === "FLOWGRAPH_SYNC_REFERENCE_MEDIA") {
      const values = Array.isArray(payload.value) ? payload.value.filter((value) => typeof value === "object" && value !== null && typeof value.mediaId === "string") : [];
      try {
        return makeResponse(request.requestId, await bindRealtimeReferenceMedia(tab, values));
      } catch (error) {
        const normalized = normalizeError(error);
        return makeError(request.requestId, normalized.code, normalized.message, normalized.retryable, normalized.reason);
      }
    }
    if (request.type === "FLOWGRAPH_SYNC_BIND_MEDIA") {
      return makeError(
        request.requestId,
        "NO_UI_COUNTERPART",
        `${request.type} has no verified standalone Google Flow UI adapter yet.`,
        false
      );
    }
    const forwarded = {
      ...request,
      requestId: `sw:${request.requestId ?? crypto.randomUUID()}`,
      payload: { ...payload, tabId: tab.id }
    };
    const reply = await timeoutable(
      chrome.tabs.sendMessage(tab.id, forwarded),
      SYNC_WRITE_TIMEOUT_MS
    ).catch((err) => {
      return { ok: false, code: "SYNC_TIMEOUT", message: err?.message || "Sync write timed out." };
    });
    return reply?.ok ? makeResponse(request.requestId, reply) : makeResponse(request.requestId, { ok: false, code: reply?.code ?? "UI_NOT_READY", message: reply?.message ?? "Sync write not ready" });
  }
  chrome.runtime.onInstalled.addListener(() => {
    console.info("FlowGraph Extension installed");
  });
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (isSyncRelayMessage(message)) {
      const request2 = message;
      if (SYNC_WRITE_TYPES.has(request2.type)) {
        void withProviderFocusTelemetry2(
          focusTelemetryAction(request2.type),
          request2.requestId,
          sender,
          () => forwardSyncWrite(request2)
        ).then(sendResponse);
        return true;
      }
      const notification = message;
      void chrome.runtime.sendMessage({ type: request2.type, requestId: `sw:sync:${request2.requestId ?? "notification"}`, payload: notification.payload }).catch(() => {
      });
      return false;
    }
    const request = message;
    if (request?.type?.startsWith("FLOWGRAPH_")) {
      const task = () => handleRequest(request);
      void (FOCUS_TELEMETRY_REQUEST_TYPES.has(request.type) ? withProviderFocusTelemetry2(focusTelemetryAction(request.type), request.requestId, sender, task) : task()).then(sendResponse);
      return true;
    }
    return false;
  });
  chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
    if (!changeInfo.url && changeInfo.status !== "complete") return;
    const url = tab?.url ?? changeInfo.url ?? "";
    if (isFlowUrl(url) || changeInfo.status === "complete") void broadcastCurrentFlow();
  });
  chrome.tabs.onActivated.addListener(() => {
    void broadcastCurrentFlow();
  });
})();
