const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const express = require('express');
const { request: undiciRequest } = require('undici');

const app = express();
const PORT = process.env.PORT || 3000;

// Serve static files (index.html, assets)
app.use(express.static(path.join(__dirname)));

// List available templates by scanning the templates/ directory
app.get('/api/templates', async (req, res) => {
  try {
    const templatesDir = path.join(__dirname, 'templates');
    let templates = [];
    try {
      const entries = await fsp.readdir(templatesDir, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const id = ent.name;
        const dir = path.join(templatesDir, id);
        const files = await fsp.readdir(dir);
        if (!files || files.length === 0) continue;
        const mainFile = files.includes('main.mjs') ? 'main.mjs' : files.includes('main.js') ? 'main.js' : null;
        if (!mainFile) continue;
        let meta = {};
        try {
          const metaPath = path.join(dir, 'meta.json');
          if (fs.existsSync(metaPath)) {
            const raw = await fsp.readFile(metaPath, 'utf8');
            meta = JSON.parse(raw);
          }
        } catch (_) {}
        const title = meta.title || id.charAt(0).toUpperCase() + id.slice(1);
        const description = meta.description || '';
        const iconRel = meta.icon && typeof meta.icon === 'string' ? meta.icon : null;
        const icon = iconRel && fs.existsSync(path.join(dir, iconRel)) ? `/templates/${id}/${iconRel}` : null;
        templates.push({
          id,
          title,
          description,
          module: `/templates/${id}/${mainFile}`,
          icon,
        });
      }
    } catch (_) {
      templates = [];
    }
    res.setHeader('cache-control', 'no-store');
    res.json({ templates });
  } catch (err) {
    res.status(500).json({ error: 'Failed to list templates', details: err?.message || String(err) });
  }
});

// Very small reverse proxy to avoid browser CORS issues.
// Usage: GET /proxy?url=https%3A%2F%2Fexample.com%2Fapi%2Fendpoint
// - Forwards method, query, and selected headers (x-api-key, accept, content-type)
// - Restricts to http/https URLs only
app.all('/proxy', async (req, res) => {
  try {
    const rawUrl = req.query.url;
    if (!rawUrl || typeof rawUrl !== 'string') {
      res.status(400).json({ error: 'Missing required query param: url' });
      return;
    }

    let target;
    try {
      target = new URL(rawUrl);
    } catch (e) {
      res.status(400).json({ error: 'Invalid target URL' });
      return;
    }

    if (!/^https?:$/.test(target.protocol)) {
      res.status(400).json({ error: 'Only http/https URLs are allowed' });
      return;
    }

    // Build upstream request options
    const headers = {};
    // Forward a minimal, controlled set of headers
    const incoming = req.headers;
    if (incoming['x-api-key']) headers['x-api-key'] = incoming['x-api-key'];
    if (incoming['accept']) headers['accept'] = incoming['accept'];
    if (incoming['content-type']) headers['content-type'] = incoming['content-type'];

    // Compose upstream URL. If extra query params are provided beyond `url`, append them.
    // E.g., /proxy?url=https://a/b&x=1 -> https://a/b?x=1 (preserving existing query on target)
    const upstream = new URL(target.toString());
    for (const [key, value] of Object.entries(req.query)) {
      if (key === 'url') continue;
      if (Array.isArray(value)) {
        value.forEach((v) => upstream.searchParams.append(key, v));
      } else if (value !== undefined) {
        upstream.searchParams.append(key, String(value));
      }
    }

    // Body handling for non-GET/HEAD
    let body = undefined;
    if (!['GET', 'HEAD'].includes(req.method)) {
      // Buffer the request body
      body = await new Promise((resolve, reject) => {
        const chunks = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
      });
    }

    const upstreamResponse = await undiciRequest(upstream.toString(), {
      method: req.method,
      headers,
      body,
      // Reasonable timeout to avoid hanging connections
      bodyTimeout: 15_000,
      headersTimeout: 15_000,
      maxRedirections: 3,
    });

    // Mirror status and selected headers back to the client
    res.status(upstreamResponse.statusCode);
    // Pass through content-type; avoid exposing hop-by-hop headers
    const ct = upstreamResponse.headers['content-type'];
    if (ct) res.setHeader('content-type', Array.isArray(ct) ? ct[0] : ct);
    // Explicitly disable caching for proxy responses
    res.setHeader('cache-control', 'no-store');

    // Stream response body
    upstreamResponse.body.on('error', (err) => {
      // If streaming fails mid-way, terminate the response
      if (!res.headersSent) {
        res.status(502);
      }
      res.end();
    });
    upstreamResponse.body.pipe(res);
  } catch (err) {
    res.status(502).json({ error: 'Proxy error', details: err?.message || String(err) });
  }
});

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`DDE server listening on http://0.0.0.0:${PORT}`);
});
