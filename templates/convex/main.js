// Convex template form
// createTemplate({ ui, ctx }) -> { render(root), getEnvLines(), getDockerfile() }
export function createTemplate({ ui, ctx }) {
  const { h, sectionHeader, actionsRow, textField, checkboxField } = ui;

  const state = {
    projectName: '',
    installDashboard: false,
    domains: { root: 'convex.giltine.com', api: '', actions: '', dashboard: '' },
    storage: 'db', // 'db' | 's3'
    db: { name: 'convex', user: 'postgres', password: randPass(), host: 'postgres', port: 5432, ssl: false },
    s3: { endpointUrl: 'http://minio:9000', region: 'giltine', accessKeyId: '', secretAccessKey: '', forcePathStyle: true, buckets: { exports: '', imports: '', modules: '', files: '', search: '' } },
    checks: {},
  };

  function rand(n = 6) { const c = 'abcdefghijklmnopqrstuvwxyz0123456789'; let o=''; for (let i=0;i<n;i++) o+=c[(Math.random()*c.length)|0]; return o; }
  function randPass(n = 16) { const c='abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'; let o=''; for (let i=0;i<n;i++) o+=c[(Math.random()*c.length)|0]; return o; }
  function slug(name) { const n=(name||'').toLowerCase().trim().replace(/[^a-z0-9-]+/g,'-').replace(/^-+|-+$/g,''); return n||'convex'; }
  function ensureHttps(u){ if(!u) return ''; const v=(u||'').trim(); if(!v) return ''; return /^https?:\/\//i.test(v)?v:`https://${v}`; }
  function toHostname(u){ if(!u) return ''; try { return new URL(ensureHttps(u)).hostname; } catch (e) { return String(u).replace(/^https?:\/\//i,'').split('/')[0]; } }

    function suggest() {
    const root = (state.domains.root||'').replace(/^https?:\/\//i,'').replace(/\/$/,''); if (!root) return;
    const s = slug(state.projectName);
    state.domains.api = `https://${s}-api.${root}`;
    state.domains.actions = `https://${s}-actions.${root}`;
    if (state.installDashboard) state.domains.dashboard = `https://${s}-dashboard.${root}`; else state.domains.dashboard = state.domains.dashboard || '';
    return lines.join('\n');
  }

  // Simple reachability check via proxy (HEAD -> fallback GET)
      async function validateDomain(u) {
    const target = ensureHttps(u);
    if (!target) return { available: null };
    const tryFetch = async (method, mode) => {
      try {
        return await fetch(target, { method, mode, redirect: 'follow', credentials: 'omit', cache: 'no-store' });
      } catch (e) { return null; }
    };
    // Prefer CORS-visible responses for status; fall back to opaque detection
    let resp = await tryFetch('HEAD', 'cors');
    if (!resp || !resp.ok) resp = await tryFetch('GET', 'cors');
    if (!resp) {
      // Likely CORS/network issue; attempt opaque fetch
      const opaque = await tryFetch('GET', 'no-cors');
      if (opaque && opaque.type === 'opaque') {
        return { available: false, message: 'Taken (opaque/no-cors)' };
      }
      return { available: null, message: 'No response' };
    }
    if (resp.type === 'opaque') {
      // Resource fetched but not readable due to CORS -> treat as existing
      return { available: false, message: 'Taken (opaque)' };
    }
    const s = resp.status || 0;
    if ((s >= 200 && s < 400) || s === 401 || s === 403) {
      return { available: false, message: `Taken (${s})` };
    }
    if (s === 404) {
      return { available: true, message: 'Free (404)' };
    }
    return { available: null, message: `Unknown (${s})` };
  }

  function ensureBuckets() {
    const base = `${slug(state.projectName)}-${rand(5)}`;
    const b = state.s3.buckets;
    if (!b.exports) b.exports = `${base}-snapshot-exports`;
    if (!b.imports) b.imports = `${base}-snapshot-imports`;
    if (!b.modules) b.modules = `${base}-modules`;
    if (!b.files) b.files = `${base}-user-files`;
    if (!b.search) b.search = `${base}-search-indexes`;
  }

  function render(root) {
    root.innerHTML = '';
    ensureBuckets();

    function isNameReady() { return !!(state.projectName && state.projectName.trim()); }
    function updateVisibility() {
      try { domainsSection.hidden = !isNameReady(); } catch (e) {}
      try { storageSection.hidden = !isNameReady(); } catch (e) {}
    }
    root.innerHTML = '';
    ensureBuckets();

    const header = sectionHeader('Convex', 'Project, domains, and storage');

    // Project
    const project = h('section', {}, [
      h('h2', {}, ['Project']),
      textField({ id:'cvx-pname', label:'Project name', value: state.projectName, placeholder:'my-convex-app', onInput:(v)=>{ state.projectName=(v||'').trim(); updateVisibility(); if (state.projectName) { suggest(); try { refreshDomains(); } catch (e) {} try { scheduleCheck(); } catch (e) {} } } }),
      checkboxField({ id:'cvx-dash', label:'Install Dashboard', checked: state.installDashboard, onChange:(v)=>{ state.installDashboard=!!v; if(!v) state.domains.dashboard=''; refreshDomains(); scheduleCheck(); } }),
    ]);

    // Domains
    let domainsSection = h('section', {}, [ h('h2', {}, ['Domains']) ]);
    const baseField = textField({ id:'cvx-root', label:'Convex domain root', value: state.domains.root, placeholder:'convex.giltine.com', onInput:(v)=>{ state.domains.root=v.trim(); }});
    const suggestBtn = h('button', { class:'btn', type:'button', onClick: ()=>{ suggest(); refreshDomains(); scheduleCheck(); } }, ['Suggest from root']);
    const apiField = textField({ id:'cvx-api', label:'API URL', value: state.domains.api, placeholder:'https://<project>-api.convex.giltine.com', onInput:(v)=>{ state.domains.api=v.trim(); scheduleCheck(); } });
    const actField = textField({ id:'cvx-actions', label:'Actions URL', value: state.domains.actions, placeholder:'https://<project>-actions.convex.giltine.com', onInput:(v)=>{ state.domains.actions=v.trim(); scheduleCheck(); } });
    const dashField = textField({ id:'cvx-dashboard', label:'Dashboard URL', value: state.domains.dashboard, placeholder:'https://<project>-dashboard.convex.giltine.com', onInput:(v)=>{ state.domains.dashboard=v.trim(); scheduleCheck(); } });
    const availHeader = h('h3', {}, ['Availability Check']);
    const resultBox = h('div', { class:'field' }, []);

    function refreshDomains(){
      baseField.querySelector('input').value = state.domains.root||'';
      apiField.querySelector('input').value = state.domains.api||'';
      actField.querySelector('input').value = state.domains.actions||'';
      dashField.querySelector('input').value = state.domains.dashboard||'';
      dashField.hidden = !state.installDashboard;
      renderChecks();
    }

    function renderChecks() {
      const targets = [state.domains.api, state.domains.actions]
        .concat(state.installDashboard ? [state.domains.dashboard] : [])
        .filter(Boolean)
        .map(ensureHttps);
      const hasTargets = targets.length > 0;
      availHeader.hidden = !hasTargets;
      resultBox.hidden = !hasTargets;
      resultBox.innerHTML='';
      if (!hasTargets) return;
      targets.forEach((t)=>{
        const ent = state.checks[t] || { available: null };
        const cls = ent.available===true? 'status status--success' : ent.available===false? 'status status--error' : 'status';
        const msg = ent.available===false? 'Taken – change URL' : ent.available===true? 'Free (404)' : (ent.message||'Unknown');
        resultBox.appendChild(h('p', { class: cls }, [ `${t}: ${msg}` ]));
      });
    }

    let timer=null; const scheduleCheck=()=>{ clearTimeout(timer); timer=setTimeout(async()=>{
      const targets = [state.domains.api, state.domains.actions]
        .concat(state.installDashboard ? [state.domains.dashboard] : [])
        .filter(Boolean)
        .map(ensureHttps);
      const map = {};
      if (targets.length === 0) { state.checks = {}; renderChecks(); return; }
      for (const t of targets) map[t] = await validateDomain(t);
      state.checks = map; renderChecks();
    }, 300); };

    domainsSection.appendChild(baseField);
    domainsSection.appendChild(actionsRow([suggestBtn]));
    domainsSection.appendChild(apiField);
    domainsSection.appendChild(actField);
    domainsSection.appendChild(dashField);
    domainsSection.appendChild(availHeader);
    domainsSection.appendChild(resultBox);

    // Storage
    let storageSection = h('section', {}, [ h('h2', {}, ['Storage']) ]);
    const useDb = checkboxField({ id:'cvx-use-db', label:'Use Postgres database', checked: state.storage==='db', onChange:(v)=>{ state.storage = v? 'db':'s3'; refreshStorage(); } });
    const useS3 = checkboxField({ id:'cvx-use-s3', label:'Use S3 storage', checked: state.storage==='s3', onChange:(v)=>{ state.storage = v? 's3':'db'; refreshStorage(); } });
    const dbBox = h('div', { class:'field' }, [
      textField({ id:'cvx-db-name', label:'Database name', value: state.db.name, placeholder:'convex', onInput:(v)=> state.db.name=v.trim() }),
      textField({ id:'cvx-db-user', label:'User', value: state.db.user, placeholder:'postgres', onInput:(v)=> state.db.user=v.trim() }),
      textField({ id:'cvx-db-pass', label:'Password', value: state.db.password, placeholder:'generated-password', onInput:(v)=> state.db.password=v }),
    ]);
    const s3Box = h('div', { class:'field' }, [
      textField({ id:'cvx-s3-endpoint', label:'S3_ENDPOINT_URL', value: state.s3.endpointUrl, placeholder:'http://minio:9000', onInput:(v)=> state.s3.endpointUrl=v.trim() }),
      textField({ id:'cvx-s3-region', label:'AWS_REGION', value: state.s3.region, placeholder:'giltine', onInput:(v)=> state.s3.region=v.trim() }),
      textField({ id:'cvx-s3-ak', label:'AWS_ACCESS_KEY_ID', value: state.s3.accessKeyId, onInput:(v)=> state.s3.accessKeyId=v.trim() }),
      textField({ id:'cvx-s3-sk', label:'AWS_SECRET_ACCESS_KEY', value: state.s3.secretAccessKey, onInput:(v)=> state.s3.secretAccessKey=v.trim() }),
      checkboxField({ id:'cvx-s3-force', label:'AWS_S3_FORCE_PATH_STYLE = true', checked: state.s3.forcePathStyle, onChange:(v)=> state.s3.forcePathStyle=!!v }),
      textField({ id:'cvx-b-exp', label:'S3_STORAGE_EXPORTS_BUCKET', value: state.s3.buckets.exports, onInput:(v)=> state.s3.buckets.exports=v.trim() }),
      textField({ id:'cvx-b-imp', label:'S3_STORAGE_SNAPSHOT_IMPORTS_BUCKET', value: state.s3.buckets.imports, onInput:(v)=> state.s3.buckets.imports=v.trim() }),
      textField({ id:'cvx-b-mod', label:'S3_STORAGE_MODULES_BUCKET', value: state.s3.buckets.modules, onInput:(v)=> state.s3.buckets.modules=v.trim() }),
      textField({ id:'cvx-b-files', label:'S3_STORAGE_FILES_BUCKET', value: state.s3.buckets.files, onInput:(v)=> state.s3.buckets.files=v.trim() }),
      textField({ id:'cvx-b-search', label:'S3_STORAGE_SEARCH_BUCKET', value: state.s3.buckets.search, onInput:(v)=> state.s3.buckets.search=v.trim() }),
    ]);

    function refreshStorage(){
      useDb.querySelector('input').checked = state.storage==='db';
      useS3.querySelector('input').checked = state.storage==='s3';
      dbBox.hidden = state.storage!=='db';
      s3Box.hidden = state.storage!=='s3';
    }

    refreshDomains();
    refreshStorage();

    const container = document.createDocumentFragment();
    ;[header, project, domainsSection, storageSection].forEach((el)=> container.appendChild(el));
    root.appendChild(container);
    updateVisibility();
  }

  function getEnvLines() {
    const out = []; const add=(k,v)=>{ if(v!==undefined && v!==null && String(v).length) out.push(`${k}=${String(v)}`); };
    // Endpoints
    add('NEXT_PUBLIC_DEPLOYMENT_URL', state.domains.api||'');
    add('CONVEX_CLOUD_ORIGIN', state.domains.api||'');
    add('CONVEX_SITE_ORIGIN', state.domains.actions||'');
    if (state.storage==='db') {
      const url = `postgresql://${encodeURIComponent(state.db.user)}:${encodeURIComponent(state.db.password)}@${state.db.host}:${state.db.port}/${state.db.name}`;
      add('POSTGRES_URL', url); add('DATABASE_URL', url); add('POSTGRES_DB', state.db.name); add('POSTGRES_USER', state.db.user); add('POSTGRES_PASSWORD', state.db.password);
    } else {
      ensureBuckets();
      add('S3_ENDPOINT_URL', state.s3.endpointUrl); add('AWS_SECRET_ACCESS_KEY', state.s3.secretAccessKey); add('AWS_ACCESS_KEY_ID', state.s3.accessKeyId); add('AWS_S3_FORCE_PATH_STYLE', state.s3.forcePathStyle? 'true':'false'); add('AWS_REGION', state.s3.region||'giltine');
      add('S3_STORAGE_EXPORTS_BUCKET', state.s3.buckets.exports); add('S3_STORAGE_SNAPSHOT_IMPORTS_BUCKET', state.s3.buckets.imports); add('S3_STORAGE_MODULES_BUCKET', state.s3.buckets.modules); add('S3_STORAGE_FILES_BUCKET', state.s3.buckets.files); add('S3_STORAGE_SEARCH_BUCKET', state.s3.buckets.search);
    }
    return out;
  }

  function getDockerfile() {
    const lines=[]; const push=(s='')=>lines.push(s);
    // Only include MinIO network when using S3
    if (state.storage==='s3') { push('networks:'); push('  minio-minio-jiv3cj:'); push('    external: true '); push(''); }
    push('services:');
    push('  backend:'); push('    image: ghcr.io/get-convex/convex-backend:33cef775a8a6228cbacee4a09ac2c4073d62ed13');
    push('    expose:'); push('      - "3210"'); push('      - "3211"');
    push('    volumes:'); push('      - data:/convex/data');
    if (state.storage==='s3') { push('    networks:'); push('      - minio-minio-jiv3cj'); }
    push('    environment:');
    push('      - INSTANCE_NAME=${INSTANCE_NAME:-}'); push('      - INSTANCE_SECRET=${INSTANCE_SECRET:-}'); push('      - CONVEX_RELEASE_VERSION_DEV=${CONVEX_RELEASE_VERSION_DEV:-}'); push('      - ACTIONS_USER_TIMEOUT_SECS=${ACTIONS_USER_TIMEOUT_SECS:-}');
    push('      - CONVEX_CLOUD_ORIGIN=${CONVEX_CLOUD_ORIGIN:-http://127.0.0.1:${PORT:-3220}}'); push('      - CONVEX_SITE_ORIGIN=${CONVEX_SITE_ORIGIN:-http://127.0.0.1:${SITE_PROXY_PORT:-3221}}');
    push('      - DATABASE_URL=${POSTGRES_URL:-}'); push('      - DISABLE_BEACON=${DISABLE_BEACON:-}'); push('      - REDACT_LOGS_TO_CLIENT=${REDACT_LOGS_TO_CLIENT:-}'); push('      - RUST_LOG=${RUST_LOG:-info}'); push('      - RUST_BACKTRACE=${RUST_BACKTRACE:-}');
    if (state.storage==='s3') { push('      - AWS_REGION=${AWS_REGION:-giltine}'); push('      - AWS_ACCESS_KEY_ID=${AWS_ACCESS_KEY_ID:-}'); push('      - AWS_SECRET_ACCESS_KEY=${AWS_SECRET_ACCESS_KEY:-}'); push('      - S3_STORAGE_EXPORTS_BUCKET=${S3_STORAGE_EXPORTS_BUCKET:-convex-snapshot-exports}'); push('      - S3_STORAGE_SNAPSHOT_IMPORTS_BUCKET=${S3_STORAGE_SNAPSHOT_IMPORTS_BUCKET:-convex-snapshot-imports}'); push('      - S3_STORAGE_MODULES_BUCKET=${S3_STORAGE_MODULES_BUCKET:-convex-modules}'); push('      - S3_STORAGE_FILES_BUCKET=${S3_STORAGE_FILES_BUCKET:-convex-user-files}'); push('      - S3_STORAGE_SEARCH_BUCKET=${S3_STORAGE_SEARCH_BUCKET:-convex-search-indexes}'); push('      - S3_ENDPOINT_URL=${S3_ENDPOINT_URL:-}'); push('      - AWS_S3_FORCE_PATH_STYLE=${AWS_S3_FORCE_PATH_STYLE:-}'); push('      - AWS_S3_DISABLE_SSE=${AWS_S3_DISABLE_SSE:-}'); push('      - AWS_S3_DISABLE_CHECKSUMS=${AWS_S3_DISABLE_CHECKSUMS:-}'); }
    push('      - LOG_SENSITIVE_BODIES=${LOG_SENSITIVE_BODIES:-true}');
    push('    healthcheck:'); push('      test: curl -fsS http://localhost:3210/version || exit 1'); push('      interval: 5s'); push('      start_period: 5s'); push('    restart: unless-stopped'); push('');
    if (state.installDashboard) { push('  dashboard:'); push('    image: ghcr.io/get-convex/convex-dashboard:33cef775a8a6228cbacee4a09ac2c4073d62ed13'); push('    expose:'); push('      - "6791"'); push('    environment:'); push('      - NEXT_PUBLIC_DEPLOYMENT_URL=${NEXT_PUBLIC_DEPLOYMENT_URL:-http://backend:3210}'); push('    depends_on:'); push('      backend:'); push('        condition: service_healthy'); push(''); }
    if (state.storage==='db') { push('  postgres:'); push('    image: postgres:15-alpine'); push('    environment:'); push('      - POSTGRES_DB=${POSTGRES_DB:-app}'); push('      - POSTGRES_USER=${POSTGRES_USER:-app}'); push('      - POSTGRES_PASSWORD=${POSTGRES_PASSWORD:-}'); push('    volumes:'); push('      - pgdata:/var/lib/postgresql/data'); push('    expose:'); push('      - "5432"'); push('    restart: unless-stopped'); push(''); }
    push('volumes:'); push('  data:'); if (state.storage==='db') push('  pgdata:');
    return lines.join('\\n');

  }

  return { render, getEnvLines, getDockerfile, isReady: () => !!(state.projectName && state.projectName.trim()) };
}



