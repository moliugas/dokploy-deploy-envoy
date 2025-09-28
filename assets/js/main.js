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
    return `${normalizedBase}/${TEST_ENDPOINT}?appName=${encodeURIComponent(TEST_APP_NAME)}`;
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
              return "<td>—</td>";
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

    console.info("Dokploy Deploy Envoy: proceeding to next step with", {
      apiUrl: sessionStorage.getItem(API_URL_KEY),
    });
  });

  apiUrlInput.addEventListener("input", handleFieldMutation);
  apiKeyInput.addEventListener("input", handleFieldMutation);
  testButton.addEventListener("click", testConnection);

  loadInitialState();
})();
