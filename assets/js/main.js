(function () {
  const API_URL_KEY = "dde:apiUrl";
  const API_KEY_KEY = "dde:apiKey";
  const TEST_STATE_KEY = "dde:lastTest";
  const DEFAULT_API_URL = "https://dokploy.giltine.com/api";
  const TEST_ENDPOINT = "docker.getContainersByAppNameMatch";
  const TEST_APP_NAME = "convex";

  const form = document.getElementById("connection-form");
  const apiUrlInput = document.getElementById("api-url");
  const apiKeyInput = document.getElementById("api-key");
  const testButton = document.getElementById("test-button");
  const nextButton = document.getElementById("next-button");
  const statusEl = document.getElementById("status");
  const resultsSection = document.getElementById("results");
  const resultsHeaderRow = document.getElementById("results-header-row");
  const resultsBody = document.getElementById("results-body");

  if (!form || !apiUrlInput || !apiKeyInput || !testButton || !nextButton || !statusEl || !resultsSection || !resultsHeaderRow || !resultsBody) {
    console.error("Dokploy Deploy Envoy: failed to initialize UI");
    return;
  }

  const persistInSession = (key, value) => {
    if (value) {
      sessionStorage.setItem(key, value);
    } else {
      sessionStorage.removeItem(key);
    }
  };

  const normalizeUrl = (value) => {
    if (!value) {
      return "";
    }

    const trimmed = value.trim();
    if (!trimmed) {
      return "";
    }

    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return withScheme.replace(/\/+$/, "");
  };

  const buildTestUrl = (baseUrl) => {
    const normalizedBase = normalizeUrl(baseUrl);
    if (!normalizedBase) {
      return "";
    }
    const target = `${normalizedBase}/${TEST_ENDPOINT}?appName=${encodeURIComponent(TEST_APP_NAME)}`;
    // Always go through our tiny reverse proxy to avoid CORS issues.
    // The server will validate and forward only http/https URLs.
    return `/proxy?url=${encodeURIComponent(target)}`;
  };

  const setStatus = (message, tone) => {
    statusEl.textContent = message;
    statusEl.className = "status";
    if (tone) {
      statusEl.classList.add(`status--${tone}`);
    }
  };

  const updateNextButton = (isReady) => {
    nextButton.dataset.ready = isReady ? "true" : "false";
    nextButton.disabled = !isReady;
  };

  const toggleTestingState = (isTesting) => {
    testButton.disabled = isTesting;
    testButton.textContent = isTesting ? "Testing..." : "Test Connection";
    if (isTesting) {
      testButton.classList.add("btn--pending");
      nextButton.disabled = true;
    } else {
      testButton.classList.remove("btn--pending");
      nextButton.disabled = nextButton.dataset.ready !== "true";
    }
  };

  const clearResults = () => {
    resultsSection.hidden = true;
    resultsHeaderRow.innerHTML = "";
    resultsBody.innerHTML = "";
  };

  const escapeHtml = (value) => String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  const humanizeKey = (key) => key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^./, (char) => char.toUpperCase());

  const shapeRecords = (payload) => {
    if (!payload) {
      return [];
    }

    if (Array.isArray(payload)) {
      return payload;
    }

    if (typeof payload === "object") {
      const candidateKeys = ["containers", "items", "data", "results", "payload", "records"];
      for (const key of candidateKeys) {
        if (Array.isArray(payload[key])) {
          return payload[key];
        }
      }

      return [payload];
    }

    return [];
  };

  const renderResults = (payload) => {
    const rawRecords = shapeRecords(payload);
    if (!rawRecords.length) {
      clearResults();
      return 0;
    }

    const columnsSet = new Set();
    const normalizedRecords = rawRecords.map((entry) => {
      if (entry && typeof entry === "object" && !Array.isArray(entry)) {
        Object.keys(entry).forEach((key) => columnsSet.add(key));
        return entry;
      }
      columnsSet.add("value");
      return { value: entry };
    });

    const columns = Array.from(columnsSet);
    resultsHeaderRow.innerHTML = columns
      .map((column) => `<th scope="col">${escapeHtml(humanizeKey(column))}</th>`)
      .join("");

    resultsBody.innerHTML = normalizedRecords
      .map((record) => {
        const row = columns
          .map((column) => {
            const cellValue = record[column];
            if (cellValue === null || cellValue === undefined || cellValue === "") {
              return "<td>�</td>";
            }
            if (typeof cellValue === "object") {
              return `<td>${escapeHtml(JSON.stringify(cellValue))}</td>`;
            }
            return `<td>${escapeHtml(cellValue)}</td>`;
          })
          .join("");
        return `<tr>${row}</tr>`;
      })
      .join("");

    resultsSection.hidden = false;
    return normalizedRecords.length;
  };

  const handleFieldMutation = () => {
    const rawUrl = apiUrlInput.value;
    const apiKey = apiKeyInput.value;

    persistInSession(API_URL_KEY, normalizeUrl(rawUrl));
    persistInSession(API_KEY_KEY, apiKey.trim());

    updateNextButton(false);
    setStatus("", null);
    clearResults();
  };

  const loadInitialState = () => {
    const storedUrl = sessionStorage.getItem(API_URL_KEY);
    const storedKey = sessionStorage.getItem(API_KEY_KEY);
    const lastTest = sessionStorage.getItem(TEST_STATE_KEY);

    apiUrlInput.value = storedUrl || DEFAULT_API_URL;
    if (storedKey) {
      apiKeyInput.value = storedKey;
    }

    if (lastTest === "success" && storedUrl && storedKey) {
      updateNextButton(true);
      setStatus("Reusing your last valid connection details.", "success");
    } else {
      updateNextButton(false);
    }
  };

  const testConnection = async () => {
    const baseApiUrl = normalizeUrl(apiUrlInput.value);
    const apiKey = apiKeyInput.value.trim();
    const testUrl = buildTestUrl(baseApiUrl);

    if (!baseApiUrl || !apiKey) {
      setStatus("Enter both the API URL and API key before testing.", "error");
      clearResults();
      return;
    }

    persistInSession(API_URL_KEY, baseApiUrl);
    persistInSession(API_KEY_KEY, apiKey);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    setStatus("Testing connection...", "pending");
    toggleTestingState(true);
    clearResults();

    try {
      const response = await fetch(testUrl, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "x-api-key": apiKey,
        },
        signal: controller.signal,
        credentials: "omit",
      });

      if (!response.ok) {
        throw new Error(`Request failed with status ${response.status}`);
      }

      let payload = null;
      const contentType = response.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        payload = await response.json();
      } else {
        const text = await response.text();
        try {
          payload = JSON.parse(text);
        } catch (error) {
          payload = text;
        }
      }

      const rowCount = renderResults(payload);
      if (rowCount > 0) {
        setStatus(`Connection successful. Retrieved ${rowCount} container${rowCount === 1 ? "" : "s"}.`, "success");
      } else {
        setStatus("Connection successful, but no containers matched the query.", "success");
      }

      updateNextButton(true);
      sessionStorage.setItem(TEST_STATE_KEY, "success");
    } catch (error) {
      if (error.name === "AbortError") {
        setStatus("Connection attempt timed out. Double-check the URL and try again.", "error");
      } else if (error instanceof TypeError) {
        setStatus("Connection failed. The Dokploy API may be blocking browser requests.", "error");
      } else {
        setStatus(error.message || "Connection test failed.", "error");
      }
      updateNextButton(false);
      sessionStorage.setItem(TEST_STATE_KEY, "failed");
      clearResults();
    } finally {
      clearTimeout(timeoutId);
      toggleTestingState(false);
    }
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (nextButton.disabled) {
      return;
    }

    // Proceed to the template selection wizard (rendered dynamically).
    enterWizard();
  });

  apiUrlInput.addEventListener("input", handleFieldMutation);
  apiKeyInput.addEventListener("input", handleFieldMutation);
  testButton.addEventListener("click", testConnection);

  loadInitialState();
})();

// ---- Wizard: dynamic views after successful connection test ----
(function () {
  const API_URL_KEY = "dde:apiUrl";
  const API_KEY_KEY = "dde:apiKey";

  const mainEl = document.querySelector("main.app");
  if (!mainEl) return;

  const connectionCard = mainEl.querySelector("section.card");
  const wizardRoot = document.createElement("section");
  wizardRoot.id = "dde-wizard";
  wizardRoot.className = "card";
  wizardRoot.hidden = true;
  mainEl.appendChild(wizardRoot);

  const appState = {
    selectedTemplate: null, // legacy
    selectedTemplateId: null, // dynamic templates id
    templates: [],
    currentInfo: null,
    currentInstance: null,
    config: {
      projectName: "",
      domains: [],
      dockerNetwork: "",
      requireDB: false,
      db: {
        host: "postgres",
        port: 5432,
        name: "app",
        user: "app",
        password: "",
        ssl: false,
        connString: "",
      },
      requireS3: false,
      s3: {
        endpoint: "",
        region: "",
        accessKeyId: "",
        secretAccessKey: "",
        bucket: "",
        forcePathStyle: true,
      },
      urls: {
        base: "",
        api: "",
        actions: "",
        dashboard: "",
        enableActions: false,
        installDashboard: false,
        check: {
          path: "domains.check", // editable path for Dokploy domain check endpoint
          method: "POST",
          last: {}, // map url -> { available: boolean|null, message?: string }
        },
      },
      requiredVars: {
        NODE_ENV: "production",
        CONVEX_DEPLOY_KEY: "",
      },
    },
  };

  // Expose entry so the existing flow can call it
  window.enterWizard = function enterWizard() {
    if (connectionCard) connectionCard.hidden = true;
    wizardRoot.hidden = false;
    renderTemplatesView();
  };

  function h(tag, props = {}, children = []) {
    const el = document.createElement(tag);
    Object.entries(props).forEach(([k, v]) => {
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v !== undefined && v !== null) el.setAttribute(k, String(v));
    });
    if (!Array.isArray(children)) children = [children];
    children.forEach((c) => {
      if (c === null || c === undefined) return;
      if (typeof c === "string") el.appendChild(document.createTextNode(c));
      else el.appendChild(c);
    });
    return el;
  }

  function sectionHeader(title, subtitle) {
    return h("header", {}, [
      h("h1", { id: "wizard-title" }, [title]),
      subtitle ? h("p", { class: "lead" }, [subtitle]) : null,
    ]);
  }

  function actionsRow(children) {
    return h("div", { class: "actions" }, children);
  }

  function textField({ id, label, type = "text", value = "", placeholder = "", onInput }) {
    const input = h("input", { id, type, value, placeholder });
    if (onInput) input.addEventListener("input", (e) => onInput(e.target.value));
    return h("label", { class: "field", for: id }, [
      h("span", { class: "field__label" }, [label]),
      input,
    ]);
  }

  function checkboxField({ id, label, checked = false, onChange }) {
    const input = h("input", { id, type: "checkbox" });
    input.checked = !!checked;
    if (onChange) input.addEventListener("change", (e) => onChange(!!e.target.checked));
    return h("label", { class: "field", for: id }, [
      h("span", { class: "field__label" }, [label]),
      input,
    ]);
  }

  async function renderTemplatesView() {
    wizardRoot.innerHTML = "";
    wizardRoot.appendChild(sectionHeader("Choose a Template", "Select a deployment template to continue."));

    const list = h("div", {});
    const loading = h("p", { class: "status" }, ["Loading templates..."]);
    list.appendChild(loading);
    wizardRoot.appendChild(list);

    try {
      const res = await fetch('/api/templates', { headers: { Accept: 'application/json' } });
      const data = await res.json();
      appState.templates = Array.isArray(data?.templates) ? data.templates : [];
    } catch (_) {
      appState.templates = [];
    }
    // Client-side fallback: if server doesn't enumerate templates, but Convex exists, add it.
    if (!appState.templates.length) {
      try {
        const head = await fetch('/templates/convex/main.js', { method: 'HEAD' });
        if (head.ok) {
          appState.templates.push({ id: 'convex', title: 'Convex', description: 'Opinionated Node/Convex service deployment', module: '/templates/convex/main.js' });
        }
      } catch (_) {}
    }

    list.innerHTML = "";
    if (!appState.templates.length) {
      list.appendChild(h("p", { class: "status status--error" }, [
        "No templates found. Add a folder under templates/<name> with a main.js file.",
      ]));
    } else {
      appState.templates.forEach((t, idx) => {
        const id = `tpl-${t.id}`;
        const radio = h("input", { id, type: "radio", name: "template", value: t.id });
        radio.checked = appState.selectedTemplateId ? appState.selectedTemplateId === t.id : idx === 0;
        radio.addEventListener("change", () => (appState.selectedTemplateId = t.id));
        const label = h("label", { for: id }, [
          h("strong", {}, [t.title || t.id]),
          t.description ? ` — ${t.description}` : "",
        ]);
        list.appendChild(h("div", { class: "field" }, [radio, label]));
      });
    }

    const backBtn = h("button", { class: "btn", type: "button", onClick: backToConnection }, ["Back"]);
    const nextBtn = h("button", { class: "btn btn--primary", type: "button", onClick: selectTemplateAndConfigure }, ["Next"]);
    wizardRoot.appendChild(actionsRow([backBtn, nextBtn]));
  }

  function backToConnection() {
    wizardRoot.hidden = true;
    if (connectionCard) connectionCard.hidden = false;
  }

  async function selectTemplateAndConfigure() {
    const id = appState.selectedTemplateId || (appState.templates[0] && appState.templates[0].id);
    if (!id) return;
    const info = appState.templates.find((t) => t.id === id);
    wizardRoot.innerHTML = "";
    wizardRoot.appendChild(sectionHeader("Loading Template", info?.title || id));
    try {
      const mod = await import(info.module);
      const factory = mod.createTemplate || mod.create || (mod.default && (mod.default.createTemplate || mod.default.create));
      if (typeof factory !== 'function') throw new Error('Template module missing createTemplate export');
      const instance = factory({ ui: { h, sectionHeader, actionsRow, textField, checkboxField }, ctx: {
        getApiBase: () => sessionStorage.getItem("dde:apiUrl") || "",
        getApiKey: () => sessionStorage.getItem("dde:apiKey") || "",
        proxyFetch: (absoluteUrl, options = {}) => {
          const headers = Object.assign({}, options.headers || {}, { 'x-api-key': sessionStorage.getItem("dde:apiKey") || '' });
          return fetch(`/proxy?url=${encodeURIComponent(absoluteUrl)}`, { ...options, headers });
        },
      } });
      appState.currentInfo = info;
      appState.currentInstance = instance;
      renderConfigView();
    } catch (e) {
      wizardRoot.innerHTML = "";
      wizardRoot.appendChild(sectionHeader("Template Load Failed"));
      wizardRoot.appendChild(h("p", { class: "status status--error" }, [String(e?.message || e)]));
      wizardRoot.appendChild(actionsRow([h("button", { class: "btn", type: "button", onClick: renderTemplatesView }, ["Back"]) ]));
    }
  }

  function renderConfigView() {
    wizardRoot.innerHTML = "";
    const title = appState.currentInfo?.title || appState.currentInfo?.id || "Template";
    wizardRoot.appendChild(sectionHeader(`Configure: ${title}`, appState.currentInfo?.description || ""));
    const container = h("div", { id: "template-config-root" });
    wizardRoot.appendChild(container);
    try {
      appState.currentInstance.render(container);
    } catch (e) {
      container.appendChild(h("p", { class: "status status--error" }, [String(e?.message || e)]));
    }
    const backBtn = h("button", { class: "btn", type: "button", onClick: renderTemplatesView }, ["Back"]);
    const reviewBtn = h("button", { class: "btn btn--primary", type: "button", onClick: () => {
      try {
        if (appState.currentInstance?.isReady && !appState.currentInstance.isReady()) {
          return; // block proceed if template not ready
        }
      } catch (_) {}
      renderReviewView();
    } }, ["Review"]);
    const updateReviewDisabled = () => {
      try {
        reviewBtn.disabled = !!(appState.currentInstance?.isReady && !appState.currentInstance.isReady());
      } catch (_) { reviewBtn.disabled = false; }
    };
    updateReviewDisabled();
    container.addEventListener('input', updateReviewDisabled, true);
    wizardRoot.appendChild(actionsRow([backBtn, reviewBtn]));
  }

  function randomPassword(len = 16) {
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let out = "";
    for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  function renderConvexConfigView() {
    wizardRoot.innerHTML = "";
    wizardRoot.appendChild(sectionHeader("Convex Configuration", "Provide environment values and optional services."));

    const cfg = appState.config;
    if (!cfg.db.password) cfg.db.password = randomPassword();

    const requiredVarsSection = h("section", {}, [
      h("h2", {}, ["Required Variables (.env)"]),
      textField({
        id: "var-CONVEX_DEPLOY_KEY",
        label: "CONVEX_DEPLOY_KEY",
        value: cfg.requiredVars.CONVEX_DEPLOY_KEY,
        placeholder: "your-convex-deploy-key",
        onInput: (v) => (cfg.requiredVars.CONVEX_DEPLOY_KEY = v.trim()),
      }),
      textField({
        id: "var-NODE_ENV",
        label: "NODE_ENV",
        value: cfg.requiredVars.NODE_ENV,
        placeholder: "production",
        onInput: (v) => (cfg.requiredVars.NODE_ENV = v.trim() || "production"),
      }),
    ]);

    const domainsSection = (() => {
      const wrap = h("section", {}, [h("h2", {}, ["Domains"])]);
      const list = h("div", { id: "domains-list" });
      const addRow = (value = "") => {
        const idx = (cfg.domains.push(value), cfg.domains.length - 1);
        const input = h("input", { type: "text", placeholder: "example.com", value });
        input.addEventListener("input", (e) => (cfg.domains[idx] = e.target.value.trim()));
        const removeBtn = h("button", { type: "button", class: "btn", onClick: () => {
          cfg.domains.splice(idx, 1);
          list.removeChild(row);
        } }, ["Remove"]);
        const row = h("div", { class: "actions" }, [input, removeBtn]);
        list.appendChild(row);
      };
      const addBtn = h("button", { type: "button", class: "btn", onClick: () => addRow("") }, ["Add Domain"]);
      if (cfg.domains.length === 0) addRow("");
      wrap.appendChild(list);
      wrap.appendChild(addBtn);
      return wrap;
    })();

    const networkSection = h("section", {}, [
      h("h2", {}, ["Docker Network"]),
      textField({
        id: "docker-network",
        label: "Internal network name",
        value: cfg.dockerNetwork,
        placeholder: "internal_net",
        onInput: (v) => (cfg.dockerNetwork = v.trim()),
      }),
    ]);

    const endpointsSection = (() => {
      const urls = cfg.urls;
      const wrap = h("section", {}, [h("h2", {}, ["Endpoints"]), h("p", { class: "status" }, [
        "Set your Convex endpoints. Provide a base like convex.giltine.com, then use Suggest to prefill api/actions/dashboard (editable).",
      ])]);

      function ensureHttps(u) {
        if (!u) return "";
        const v = u.trim();
        if (!v) return "";
        if (/^https?:\/\//i.test(v)) return v;
        return `https://${v}`;
      }

      function toHostname(u) {
        if (!u) return "";
        try {
          const v = ensureHttps(u);
          const parsed = new URL(v);
          return parsed.hostname;
        } catch (_) {
          return u.replace(/^https?:\/\//i, "").split("/")[0];
        }
      }

      function suggestFromBase() {
        const base = urls.base.trim();
        if (!base) return;
        const cleaned = base.replace(/^https?:\/\//i, "").replace(/\/$/, "");
        const slug = (cfg.projectName || "convex").toLowerCase().trim().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "convex";
        if (!urls.api) urls.api = `https://${slug}-api.${cleaned}`;
        if (urls.enableActions && !urls.actions) urls.actions = `https://${slug}-actions.${cleaned}`;
        if (urls.installDashboard && !urls.dashboard) urls.dashboard = `https://${slug}-dashboard.${cleaned}`;
        apiField.querySelector("input").value = urls.api;
        if (actionsUrlField) actionsUrlField.querySelector("input").value = urls.actions || "";
        if (dashboardUrlField) dashboardUrlField.querySelector("input").value = urls.dashboard || "";
      }

      const baseField = textField({ id: "cvx-base-url", label: "Convex domain root", value: urls.base, placeholder: "convex.giltine.com", onInput: (v) => (urls.base = v.trim()) });
      const suggestBtn = h("button", { class: "btn", type: "button", onClick: suggestFromBase }, ["Suggest from base"]);
      const apiField = textField({ id: "cvx-api-url", label: "API URL", value: urls.api, placeholder: "https://api.convex.giltine.com", onInput: (v) => (urls.api = v.trim()) });
      const enableActions = checkboxField({ id: "cvx-actions-enable", label: "Enable Actions endpoint", checked: urls.enableActions, onChange: (val) => { urls.enableActions = val; toggleActions(val); } });
      let actionsUrlField = null;
      function toggleActions(on) {
        if (on) {
          if (!actionsUrlField) {
            actionsUrlField = textField({ id: "cvx-actions-url", label: "Actions URL", value: urls.actions, placeholder: "https://actions.convex.giltine.com", onInput: (v) => (urls.actions = v.trim()) });
            wrap.appendChild(actionsUrlField);
          }
          actionsUrlField.hidden = false;
        } else if (actionsUrlField) {
          actionsUrlField.hidden = true;
        }
      }

      const installDashboard = checkboxField({ id: "cvx-dash-install", label: "Install Dashboard", checked: urls.installDashboard, onChange: (val) => { urls.installDashboard = val; toggleDashboard(val); } });
      let dashboardUrlField = null;
      function toggleDashboard(on) {
        if (on) {
          if (!dashboardUrlField) {
            dashboardUrlField = textField({ id: "cvx-dash-url", label: "Dashboard URL", value: urls.dashboard, placeholder: "https://dashboard.convex.giltine.com", onInput: (v) => (urls.dashboard = v.trim()) });
            wrap.appendChild(dashboardUrlField);
          }
          dashboardUrlField.hidden = false;
        } else if (dashboardUrlField) {
          dashboardUrlField.hidden = true;
        }
      }

      // Domain availability check via Dokploy API (configurable path & method)
            const resultBox = h("div", { class: "field" }, []);

      async function checkAvailability() {
  const VALIDATE_URL = "https://dokploy.giltine.com/api/domain.validateDomain";
  const SERVER_IP = "88.119.165.37";
  const targets = [urls.api, urls.enableActions ? urls.actions : null, urls.installDashboard ? urls.dashboard : null]
    .filter(Boolean)
    .map((u) => ensureHttps(u));
  resultBox.innerHTML = "";
  if (targets.length === 0) return;
  const last = {};
  for (const t of targets) {
    const domain = toHostname(t);
    try {
      const resp = await fetch(`/proxy?url=${encodeURIComponent(VALIDATE_URL)}`, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ domain, serverIp: SERVER_IP }),
      });
      const json = await resp.json().catch(() => ({}));
      const ok = json && json.isValid === true && json.resolvedIp === SERVER_IP;
      last[t] = { available: ok, message: ok ? "Valid" : "Invalid" };
    } catch (e) {
      last[t] = { available: null, message: String(e) };
    }
  }
  urls.check.last = last;
  targets.forEach((t) => {
    const ent = last[t] || { available: null };
    const cls = ent.available === true ? "status status--success" : ent.available === false ? "status status--error" : "status";
    const msg = ent.available === false ? "Invalid or points to wrong IP" : ent.available === true ? "Valid" : "Unknown";
    resultBox.appendChild(h("p", { class: cls }, [`${t}: ${msg}`]));
  });
}function interpretAvailability(resp, targets) {
        const out = { ok: false, map: {} };
        if (!resp) return out;
        const set = (u, avail, message) => { out.map[u] = { available: avail, message }; };

        try {
          if (typeof resp === "string") {
            // String response; treat as unknown
            targets.forEach((t) => set(t, null, resp.slice(0, 200)));
            return out;
          }
          // Try common shapes
          const candidates = [];
          if (Array.isArray(resp)) candidates.push(resp);
          if (Array.isArray(resp?.results)) candidates.push(resp.results);
          if (Array.isArray(resp?.data)) candidates.push(resp.data);
          if (Array.isArray(resp?.domains)) candidates.push(resp.domains);
          if (Array.isArray(resp?.urls)) candidates.push(resp.urls);

          for (const arr of candidates) {
            const tmp = {};
            for (const item of arr) {
              if (!item || typeof item !== "object") continue;
              const d = item.url || item.domain || item.hostname || item.host;
              const a = item.available ?? (item.taken === true ? false : undefined) ?? item.free;
              if (d) tmp[ensureHttps(d)] = a;
            }
            if (Object.keys(tmp).length) {
              targets.forEach((t) => set(t, tmp[t] ?? null));
              out.ok = true;
              return out;
            }
          }

          // Try object map shapes
          const maps = [resp?.data, resp?.domains, resp?.urls, resp];
          for (const m of maps) {
            if (!m || typeof m !== "object" || Array.isArray(m)) continue;
            const tmp = {};
            for (const [k, v] of Object.entries(m)) {
              const a = v?.available ?? (v?.taken === true ? false : undefined) ?? v?.free ?? (typeof v === "boolean" ? v : undefined);
              if (a !== undefined) tmp[ensureHttps(k)] = a;
            }
            if (Object.keys(tmp).length) {
              targets.forEach((t) => set(t, tmp[t] ?? null));
              out.ok = true;
              return out;
            }
          }
        } catch (_) {}
        return out;
      }

      wrap.appendChild(baseField);
      wrap.appendChild(actionsRow([suggestBtn]));
      wrap.appendChild(apiField);
      wrap.appendChild(enableActions);
      toggleActions(urls.enableActions);
      wrap.appendChild(installDashboard);
      toggleDashboard(urls.installDashboard);
            wrap.appendChild(h("h3", {}, ["Availability Check"]));
      wrap.appendChild(resultBox);
      let checkTimer = null;
      const scheduleCheck = () => { clearTimeout(checkTimer); checkTimer = setTimeout(checkAvailability, 350); };
      try { const i = apiField.querySelector("input"); if (i) i.addEventListener("input", scheduleCheck); } catch (e) {}
      try { if (actionsUrlField) { const i2 = actionsUrlField.querySelector("input"); if (i2) i2.addEventListener("input", scheduleCheck); } } catch (e) {}
      try { if (dashboardUrlField) { const i3 = dashboardUrlField.querySelector("input"); if (i3) i3.addEventListener("input", scheduleCheck); } } catch (e) {}
      suggestBtn.addEventListener("click", () => { setTimeout(scheduleCheck, 0); });
      setTimeout(scheduleCheck, 0);
      return wrap;
    })();

    const dbSection = (() => {
      const wrap = h("section", {}, [h("h2", {}, ["Database (optional)"])]);
      const enable = checkboxField({ id: "enable-db", label: "Provision a database", checked: cfg.requireDB, onChange: (val) => { cfg.requireDB = val; details.hidden = !val; } });
      const details = h("div", { id: "db-details", class: "field" });
      const hostField = textField({ id: "db-host", label: "Host", value: cfg.db.host, placeholder: "postgres", onInput: (v) => (cfg.db.host = v.trim()) });
      const portField = textField({ id: "db-port", label: "Port", type: "number", value: String(cfg.db.port), placeholder: "5432", onInput: (v) => (cfg.db.port = parseInt(v || "5432", 10)) });
      const nameField = textField({ id: "db-name", label: "Database name", value: cfg.db.name, placeholder: "app", onInput: (v) => (cfg.db.name = v.trim()) });
      const userField = textField({ id: "db-user", label: "User", value: cfg.db.user, placeholder: "app", onInput: (v) => (cfg.db.user = v.trim()) });
      const passField = textField({ id: "db-pass", label: "Password", value: cfg.db.password, placeholder: "generated-strong-password", onInput: (v) => (cfg.db.password = v) });

      const sslEnable = checkboxField({ id: "db-ssl", label: "Require SSL (adds sslmode=require)", checked: !!cfg.db.ssl, onChange: (val) => (cfg.db.ssl = val) });

      const connPreview = textField({ id: "db-conn", label: "DATABASE_URL (computed)", value: cfg.db.connString || "", placeholder: "postgresql://user:pass@host:5432/db", onInput: (v) => (cfg.db.connString = v.trim()) });

      const computeBtn = h("button", { class: "btn", type: "button", onClick: () => {
        const base = `postgresql://${encodeURIComponent(cfg.db.user)}:${encodeURIComponent(cfg.db.password)}@${cfg.db.host}:${cfg.db.port}/${cfg.db.name}`;
        cfg.db.connString = base + (cfg.db.ssl ? "?sslmode=require" : "");
        const input = connPreview.querySelector("input");
        if (input) input.value = cfg.db.connString;
      } }, ["Generate connection string"]);

      // Generic API caller (user provides path/body) to avoid guessing Dokploy endpoints
      const apiBox = (() => {
        const apiWrap = h("div", { class: "field" }, []);
        const note = h("p", { class: "status" }, [
          "Optional: call your Dokploy DB create endpoint via proxy. Set endpoint path and body below.",
        ]);
        const epField = textField({ id: "db-api-path", label: "Endpoint path (relative to API base)", value: "", placeholder: "database.create or v1/databases" });
        const methodField = textField({ id: "db-api-method", label: "HTTP method", value: "POST", placeholder: "POST" });
        const bodyField = (() => {
          const id = "db-api-body";
          const ta = h("textarea", { id, rows: "6", placeholder: '{"name":"app","user":"app","password":"..."}' });
          ta.value = JSON.stringify({ name: cfg.db.name, user: cfg.db.user, password: cfg.db.password }, null, 2);
          return h("label", { class: "field", for: id }, [
            h("span", { class: "field__label" }, ["Request body (JSON)"]),
            ta,
          ]);
        })();
        const runBtn = h("button", { class: "btn", type: "button", onClick: async () => {
          const apiBase = sessionStorage.getItem(API_URL_KEY) || "";
          const apiKey = sessionStorage.getItem(API_KEY_KEY) || "";
          const ep = epField.querySelector("input").value.trim();
          const method = (methodField.querySelector("input").value || "POST").trim().toUpperCase();
          const rawBody = bodyField.querySelector("textarea").value;
          if (!apiBase || !apiKey || !ep) {
            result.textContent = "Missing API URL, API key, or endpoint path.";
            result.className = "status status--error";
            return;
          }
          let url = apiBase.replace(/\/+$/, "") + "/" + ep.replace(/^\/+/, "");
          try {
            const response = await fetch(`/proxy?url=${encodeURIComponent(url)}`, {
              method,
              headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
                "x-api-key": apiKey,
              },
              body: ["GET", "HEAD"].includes(method) ? undefined : rawBody,
            });
            const text = await response.text();
            result.textContent = text;
            result.className = response.ok ? "status status--success" : "status status--error";
            // Best-effort parse for a connection string
            try {
              const json = JSON.parse(text);
              const maybeUrl = json?.connectionString || json?.url || json?.databaseUrl || json?.DATABASE_URL;
              if (maybeUrl && typeof maybeUrl === "string") {
                cfg.db.connString = maybeUrl;
                const input = connPreview.querySelector("input");
                if (input) input.value = cfg.db.connString;
              }
            } catch (_) {}
          } catch (err) {
            result.textContent = String(err);
            result.className = "status status--error";
          }
        } }, ["Create database via API"]);
        const result = h("pre", { class: "status", style: "white-space:pre-wrap;overflow:auto;" }, []);
        apiWrap.appendChild(note);
        apiWrap.appendChild(epField);
        apiWrap.appendChild(methodField);
        apiWrap.appendChild(bodyField);
        apiWrap.appendChild(runBtn);
        apiWrap.appendChild(result);
        return apiWrap;
      })();

      [enable, hostField, portField, nameField, userField, passField, sslEnable, connPreview, actionsRow([computeBtn]), apiBox].forEach((el) => details.appendChild(el));
      details.hidden = !cfg.requireDB;
      wrap.appendChild(enable);
      wrap.appendChild(details);
      return wrap;
    })();

    const s3Section = (() => {
      const wrap = h("section", {}, [h("h2", {}, ["S3 (optional)"])]);
      const enable = checkboxField({ id: "enable-s3", label: "Use S3-compatible storage", checked: cfg.requireS3, onChange: (val) => { cfg.requireS3 = val; details.hidden = !val; } });
      const details = h("div", { id: "s3-details", class: "field" });
      const endpoint = textField({ id: "s3-endpoint", label: "S3 Endpoint", value: cfg.s3.endpoint, placeholder: "https://s3.example.com", onInput: (v) => (cfg.s3.endpoint = v.trim()) });
      const region = textField({ id: "s3-region", label: "Region", value: cfg.s3.region, placeholder: "us-east-1", onInput: (v) => (cfg.s3.region = v.trim()) });
      const ak = textField({ id: "s3-ak", label: "Access Key ID", value: cfg.s3.accessKeyId, placeholder: "AKIA...", onInput: (v) => (cfg.s3.accessKeyId = v.trim()) });
      const sk = textField({ id: "s3-sk", label: "Secret Access Key", value: cfg.s3.secretAccessKey, placeholder: "", onInput: (v) => (cfg.s3.secretAccessKey = v) });
      const bucket = textField({ id: "s3-bucket", label: "Bucket", value: cfg.s3.bucket, placeholder: "my-bucket", onInput: (v) => (cfg.s3.bucket = v.trim()) });
      const forcePath = checkboxField({ id: "s3-path", label: "Force path-style URLs", checked: cfg.s3.forcePathStyle, onChange: (val) => (cfg.s3.forcePathStyle = val) });
      ;[endpoint, region, ak, sk, bucket, forcePath].forEach((el) => details.appendChild(el));
      details.hidden = !cfg.requireS3;
      wrap.appendChild(enable);
      wrap.appendChild(details);
      return wrap;
    })();

    const toReview = h("button", { class: "btn btn--primary", type: "button", onClick: () => renderReviewView() }, ["Review"]);
    const backBtn = h("button", { class: "btn", type: "button", onClick: renderTemplatesView }, ["Back"]);

    [requiredVarsSection, domainsSection, networkSection, endpointsSection, dbSection, s3Section, actionsRow([backBtn, toReview])].forEach((el) => wizardRoot.appendChild(el));
  }

  function generateEnvLines() {
    const cfg = appState.config;
    const lines = [];
    const add = (k, v) => { if (v !== undefined && v !== null && String(v).length) lines.push(`${k}=${String(v)}`); };

    add("NODE_ENV", cfg.requiredVars.NODE_ENV || "production");
    add("CONVEX_DEPLOY_KEY", cfg.requiredVars.CONVEX_DEPLOY_KEY);
    if (cfg.domains && cfg.domains.length) {
      const val = cfg.domains.map((d) => d.trim()).filter(Boolean).join(",");
      add("APP_DOMAINS", val);
    }
    if (cfg.dockerNetwork) add("DOCKER_NETWORK", cfg.dockerNetwork);

    // Convex endpoints
    if (cfg.urls.api) add("CONVEX_API_URL", cfg.urls.api);
    if (cfg.urls.enableActions && cfg.urls.actions) add("CONVEX_ACTIONS_URL", cfg.urls.actions);
    if (cfg.urls.installDashboard && cfg.urls.dashboard) add("CONVEX_DASHBOARD_URL", cfg.urls.dashboard);

    // Merge endpoints' hostnames into APP_DOMAINS for convenience
    const extraHosts = [];
    const pushHost = (u) => { try { const h = new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).hostname; if (h) extraHosts.push(h); } catch (_) {} };
    if (cfg.urls.api) pushHost(cfg.urls.api);
    if (cfg.urls.enableActions && cfg.urls.actions) pushHost(cfg.urls.actions);
    if (cfg.urls.installDashboard && cfg.urls.dashboard) pushHost(cfg.urls.dashboard);
    if (extraHosts.length) {
      const prior = (cfg.domains || []).map((d) => d.trim()).filter(Boolean);
      const merged = Array.from(new Set([...prior, ...extraHosts]));
      if (merged.length) add("APP_DOMAINS", merged.join(","));
    }

    if (cfg.requireDB) {
      add("POSTGRES_DB", cfg.db.name);
      add("POSTGRES_USER", cfg.db.user);
      add("POSTGRES_PASSWORD", cfg.db.password);
      if (cfg.db.connString) add("DATABASE_URL", cfg.db.connString);
    }

    if (cfg.requireS3) {
      add("S3_ENDPOINT", cfg.s3.endpoint);
      add("S3_REGION", cfg.s3.region);
      add("S3_ACCESS_KEY_ID", cfg.s3.accessKeyId);
      add("S3_SECRET_ACCESS_KEY", cfg.s3.secretAccessKey);
      add("S3_BUCKET", cfg.s3.bucket);
      add("S3_FORCE_PATH_STYLE", cfg.s3.forcePathStyle ? "true" : "false");
    }
    return lines;
  }

  function generateConvexDockerfile() {
    return [
      "# syntax=docker/dockerfile:1",
      "FROM node:20-alpine AS runtime",
      "WORKDIR /app",
      "COPY package*.json ./",
      "RUN npm ci --omit=dev || npm install --omit=dev",
      "COPY . .",
      "ENV NODE_ENV=production",
      "EXPOSE 3000",
      "CMD [\"npm\", \"start\"]",
      "",
      "# Run with: docker run --env-file .env --network ${DOCKER_NETWORK} -p 3000:3000 <image>",
    ].join("\n");
  }

  function renderReviewView() {
    wizardRoot.innerHTML = "";
    wizardRoot.appendChild(sectionHeader("Review", "Copy or download your .env and Dockerfile."));

    let envLines = [];
    let dockerfileText = "";
    try { envLines = appState.currentInstance?.getEnvLines?.() || []; } catch (_) {}
    try { dockerfileText = appState.currentInstance?.getDockerfile?.() || ""; } catch (_) {}

    const envPre = h("pre", { style: "white-space:pre-wrap;overflow:auto;" }, [envLines.join("\n")]);
    const dockerPre = h("pre", { style: "white-space:pre-wrap;overflow:auto;" }, [dockerfileText]);

    const copy = (text) => navigator.clipboard?.writeText(text).catch(() => {});
    const download = (filename, text) => {
      const blob = new Blob([text], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const envActions = actionsRow([
      h("button", { class: "btn", type: "button", onClick: () => copy(envLines.join("\n")) }, ["Copy .env"]),
      h("button", { class: "btn btn--primary", type: "button", onClick: () => download(".env", envLines.join("\n")) }, ["Download .env"]),
    ]);
    const dockerActions = actionsRow([
      h("button", { class: "btn", type: "button", onClick: () => copy(dockerfileText) }, ["Copy Dockerfile"]),
      h("button", { class: "btn btn--primary", type: "button", onClick: () => download("Dockerfile", dockerfileText) }, ["Download Dockerfile"]),
    ]);
    const backBtn = h("button", { class: "btn", type: "button", onClick: renderConfigView }, ["Back"]);

    wizardRoot.appendChild(h("h2", {}, [".env Preview"]));
    wizardRoot.appendChild(envPre);
    wizardRoot.appendChild(envActions);
    wizardRoot.appendChild(h("h2", {}, ["Dockerfile Preview"]));
    wizardRoot.appendChild(dockerPre);
    wizardRoot.appendChild(dockerActions);
    wizardRoot.appendChild(actionsRow([backBtn]));
  }
})();

