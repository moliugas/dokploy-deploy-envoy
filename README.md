# Dokploy Deploy Envoy (DDE)

Helper web app for interacting with the Dokploy deployment API.

## Running locally

- Install dependencies: `npm install` (or `npm ci` if you already have a `package-lock.json`)
- Start the server: `npm start`
- Open the app: `http://localhost:3000`

The server serves the static UI and exposes a tiny reverse proxy at `/proxy` to bypass browser CORS limitations. The UI automatically routes API calls through `/proxy`.

## Docker

Build and run:

- `docker build -t dokploy-deploy-envoy .`
- `docker run --rm -p 3000:3000 dokploy-deploy-envoy`

Then open `http://localhost:3000`.

## Security notes

- The proxy only forwards to `http`/`https` targets and forwards a minimal set of headers (`x-api-key`, `accept`, `content-type`).
- This proxy is intended for convenience to avoid CORS during development or simple deployments. For hardened setups, place a proper gateway in front of the Dokploy API with explicit allowlists and auth.
