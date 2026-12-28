/* CM AI Agent v4.0.0 — CM-Studio77 · Creative Mind Studios */
(() => {
  'use strict';

  const TAB_META = {
    overview: ['Command Center', 'Your desktop-first workspace for connected AI models, usage, and voice tools'],
    models: ['All Models', 'Search model routes, capabilities, context windows, and output limits'],
    tokens: ['Tokens & Context', 'Detailed token usage, configured model context, and response ceilings'],
    providers: ['Providers & Accounts', 'Manage connected accounts, cloud keys, and local runtimes'],
    voice: ['Chat & Voice Studio', 'Test models, microphone, speech recognition, and voice output'],
    engine: ['Connections & Controls', 'Routing settings, sync tools, updates, backups, and IDE configuration'],
    about: ['About CM AI Agent', 'Desktop AI workspace by CM-Studio77 — Creative Mind Studios'],
  };

  let appState = null;
  let modelFilter = 'all';
  let localKeyRevealed = false;
  let cachedLocalKey = null;
  let countdownSec = 0;
  let countdownTotal = 3600;

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => [...document.querySelectorAll(sel)];

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let toastTimer = null;
  function toast(msg, isError = false) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.toggle('error', Boolean(isError));
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      ...options,
      headers: {
        'content-type': 'application/json',
        'x-hub-ui': '1',
        ...(options.headers || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || data?.error || `HTTP ${res.status}`);
    }
    return data;
  }

  async function copyText(text, label = 'Copied') {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast(`${label}: copied to clipboard`);
  }

  function formatCountdown(sec) {
    const c = Math.max(0, Math.floor(sec));
    return `${String(Math.floor(c / 60)).padStart(2, '0')}m ${String(c % 60).padStart(2, '0')}s`;
  }

  function updateCountdownUI() {
    const f = formatCountdown(countdownSec);
    $('#topbar-countdown').textContent = f;
    $('#kpi-countdown').textContent = f;
    const pct = countdownTotal > 0 ? Math.min(100, Math.max(0, Math.round(((countdownTotal - countdownSec) / countdownTotal) * 100))) : 0;
    $('#kpi-reset-bar').style.width = `${pct}%`;
  }

  function switchTab(tabId) {
    $$('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabId));
    $$('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tabId}`));
    const meta = TAB_META[tabId] || TAB_META.overview;
    $('#page-title').textContent = meta[0];
    $('#page-subtitle').textContent = meta[1];
    try { localStorage.setItem('cm-ai-agent-active-tab', tabId); } catch { /* storage may be disabled */ }
  }

  function showEngineLog(targetSel, text) {
    const el = $(targetSel);
    if (!el) return;
    el.classList.remove('hidden');
    const output = typeof text === 'string' ? text : JSON.stringify(text, null, 2);
    el.textContent = output.replace(/agy[-_ ]?byom/gi, 'connected integration');
  }

  function renderOverview(s) {
    const { server, usage, engine } = s;
    const hasAnyReady = server.activeModelsCount > 0;
    $('#status-dot').className = `pulse-dot ${hasAnyReady ? 'online' : 'warn'}`;
    $('#status-text').textContent = hasAnyReady
      ? `Workspace online · ${server.activeModelsCount} models ready`
      : 'Online · Add a provider key or local runtime';

    $('#hub-key-alert').classList.toggle('hidden', server.hubConfiguredProviders > 0);

    $('#nav-models-count').textContent = `${server.activeModelsCount}/${server.totalModelsCount}`;
    $('#nav-providers-count').textContent = `${server.configuredProviders}/${server.totalProviders}`;

    $('#kpi-providers').textContent = server.configuredProviders;
    $('#kpi-providers-total').textContent = `/${server.totalProviders}`;
    $('#kpi-providers-note').textContent = `${server.hubConfiguredProviders} API/local providers · ${server.readyOauthModelsCount > 0 ? 'subscription account ready' : 'No subscription account active'}`;

    $('#kpi-models').textContent = server.activeModelsCount;
    $('#kpi-models-total').textContent = `/${server.totalModelsCount}`;
    $('#kpi-models-note').textContent = `${server.readyOauthModelsCount} subscription + ${server.readyHubModelsCount} provider-routed`;

    $('#kpi-tokens').textContent = (usage.totals.totalTokens || 0).toLocaleString();
    $('#kpi-inflight').textContent = ` · ${engine?.inFlight || 0} live`;
    $('#kpi-requests-note').textContent = `${usage.totals.requests || 0} req · ${usage.totals.errors || 0} err · ${usage.totals.fallbacks || 0} fallback`;

    countdownSec = usage.reset.secondsUntilReset || 0;
    countdownTotal = usage.reset.totalIntervalSeconds || (server.resetIntervalMinutes * 60);
    $('#kpi-reset-note').textContent = `Every ${usage.reset.intervalMinutes} min · Resets #${usage.reset.resetCount}`;
    updateCountdownUI();

    // Embedded engine strip
    const engBadge = $('#engine-live-badge');
    const syncBadge = $('#engine-sync-badge');
    if (engine?.online) {
      engBadge.className = 'badge badge-green';
      engBadge.textContent = `Online · v${engine.version || '?'} (${Math.round((engine.uptimeSec || 0) / 60)}m up)`;
    } else if (engine?.installed) {
      engBadge.className = 'badge badge-amber';
      engBadge.textContent = 'Service Offline';
    } else {
      engBadge.className = 'badge badge-slate';
      engBadge.textContent = 'Not Installed';
    }

    if (engine?.sync?.inSync) {
      syncBadge.className = 'badge badge-green';
      syncBadge.textContent = `Desktop app synced (${engine.sync.hubCount})`;
    } else {
      syncBadge.className = 'badge badge-amber';
      syncBadge.textContent = 'Out of Sync';
    }

    const pills = (engine?.health || []).map((h) => {
      const cls = h.state === 'closed' ? 'badge-green' : (h.state === 'half-open' ? 'badge-amber' : 'badge-red');
      return `<span class="badge ${cls}" title="${esc(h.lastError || 'Healthy')}">${esc(h.providerId)}: ${esc(h.state)}</span>`;
    });
    $('#engine-health-pills').innerHTML = pills.length ? pills.join('') : '<span class="badge badge-green">All breakers closed</span>';

    const syncGrid = $('#sync-summary-grid');
    if (syncGrid && engine?.sync) {
      syncGrid.innerHTML = [
        ['Desktop model list', engine.sync.hubInSync ? `Synced (${engine.sync.hubCount})` : 'Pending', engine.sync.hubInSync],
        ['Command-line model list', engine.sync.cliInSync ? `Synced (${engine.sync.cliCount})` : 'Pending', engine.sync.cliInSync],
        ['Desktop Hook', engine.sync.desktopHookInstalled ? 'Installed' : 'Missing', engine.sync.desktopHookInstalled],
        ['Engine Port', engine.endpoint ? engine.endpoint.replace('http://', '') : 'Offline', engine.online],
      ].map(([lbl, val, ok]) => `<div class="probe-item"><strong>${esc(lbl)}</strong><span class="badge ${ok ? 'badge-green' : 'badge-amber'}">${esc(val)}</span></div>`).join('');
    }

    $('#copy-base-url').textContent = server.baseUrl;
    $('#copy-anthropic-url').textContent = server.anthropicBaseUrl;
    $('#copy-local-key').textContent = localKeyRevealed && cachedLocalKey !== null
      ? (cachedLocalKey || '(disabled — no key required)')
      : server.localApiKeyMasked;
    $('#local-key-hint').textContent = server.usingDefaultGatewayKey
      ? 'Using default local secret — update anytime inside Engine & Connect.'
      : 'Stored locally in .env — never committed to Git.';

    const cdCount = usage.activeCooldowns?.length || 0;
    $('#cooldown-badge').textContent = cdCount > 0 ? `${cdCount} key cooldown${cdCount === 1 ? '' : 's'} active` : 'No active cooldowns';

    const tbody = $('#recent-tbody');
    const recent = usage.recentRequests || [];
    if (!recent.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">No Hub requests recorded in the current 1-hour window yet.</td></tr>';
    } else {
      tbody.innerHTML = recent.slice(0, 20).map((r) => {
        const t = r.at ? new Date(r.at).toLocaleTimeString() : '-';
        const b = r.ok ? `<span class="badge badge-green">${r.fallback ? '200 Fallback' : '200 OK'}</span>` : `<span class="badge badge-red">${esc(r.status)}</span>`;
        return `<tr><td>${esc(t)}</td><td><code>${esc(r.alias)}</code></td><td><code>${esc(r.provider)}${r.model ? '/' + esc(r.model) : ''}</code></td><td>${b}</td><td>${esc(r.tokens || 0)}</td><td>${esc(r.latencyMs || 0)} ms</td></tr>`;
      }).join('');
    }
  }

  function renderModels(s) {
    const query = ($('#model-search').value || '').trim().toLowerCase();
    const list = s.models.filter((m) => {
      if (modelFilter === 'ready' && m.status !== 'active') return false;
      if (modelFilter === 'oauth' && m.source !== 'chatgpt-oauth') return false;
      if (modelFilter === 'hub' && m.source === 'chatgpt-oauth') return false;
      if (modelFilter === 'picker' && !m.inAntigravityPicker) return false;
      if (modelFilter === 'offline' && m.status === 'active') return false;
      if (!query) return true;
      return `${m.id} ${m.displayName} ${m.description} ${m.source} ${(m.capabilities || []).join(' ')} ${m.activeTarget || ''}`.toLowerCase().includes(query);
    });

    const grid = $('#models-grid');
    if (!list.length) {
      grid.innerHTML = '<div class="card muted">No models match this filter.</div>';
    } else {
      grid.innerHTML = list.map((m) => {
        const srcBadge = m.source === 'chatgpt-oauth'
          ? '<span class="badge badge-cyan">ChatGPT OAuth</span>'
          : (m.isCustom ? '<span class="badge badge-slate">Custom Hub</span>' : '<span class="badge badge-slate">Hub Routed</span>');

        const statusBadge = m.routeMode === 'oauth'
          ? '<span class="badge badge-green">Ready (OAuth)</span>'
          : (m.routeMode === 'primary'
            ? '<span class="badge badge-green">Ready (Primary)</span>'
            : (m.routeMode === 'fallback'
              ? '<span class="badge badge-cyan">Ready (Fallback)</span>'
              : '<span class="badge badge-amber">Needs Key</span>'));

        const breakerBadge = m.agyBreakerState && m.agyBreakerState !== 'closed'
          ? `<span class="badge badge-amber" title="${esc(m.agyLastError || '')}">Breaker: ${esc(m.agyBreakerState)}</span>`
          : '';

        const pickerBtnLabel = m.isHiddenInPicker ? 'Show in Picker' : 'Hide in Picker';
        const pickerNextAction = m.isHiddenInPicker ? 'unhide' : 'hide';

        return `<div class="card model-card">
          <div class="model-card-head">
            <span class="model-id">${esc(m.displayName || m.id)}</span>
            ${statusBadge}
          </div>
          <div class="model-badges">${srcBadge}${m.inAntigravityPicker ? '<span class="badge badge-green">In Picker</span>' : ''}${breakerBadge}</div>
          <div class="model-desc">${esc(m.description)}</div>
          <div class="provider-meta">${m.activeTarget ? 'Route: ' + esc(m.activeTarget) : 'Targets: ' + esc(m.targets.map((t) => `${t.provider}/${t.model}`).slice(0, 2).join(' → '))}</div>
          <div class="tags">
            <span class="tag">${formatCompactTokens(m.contextWindow)} context</span>
            <span class="tag">${formatCompactTokens(m.maxOutputTokens)} output</span>
            ${(m.capabilities || []).map((c) => `<span class="tag">${esc(c)}</span>`).join('')}
          </div>
          <div class="model-actions" style="flex-wrap:wrap;">
            <button class="btn btn-chip" data-copy-raw="${esc(m.id)}">Copy ID</button>
            <button class="btn btn-secondary btn-sm" data-test-tools-prov="${esc(m.agyProviderId)}" data-test-tools-model="${esc(m.id)}">Test Tools</button>
            ${m.canChatTest ? `<button class="btn btn-secondary btn-sm" data-test-model="${esc(m.id)}">Chat</button>` : ''}
            <button class="btn btn-secondary btn-sm" data-picker-action="${pickerNextAction}" data-picker-ref="${esc(m.agyRef)}">${pickerBtnLabel}</button>
          </div>
        </div>`;
      }).join('');
    }

    const hubOnly = s.models.filter((m) => m.canChatTest);
    const optsHtml = hubOnly.map((m) => `<option value="${esc(m.id)}">${esc(m.id)} (${m.status === 'active' ? m.routeMode : 'offline'})</option>`).join('');
    ['#chat-model', '#voice-model'].forEach((id) => {
      const sel = $(id);
      if (!sel) return;
      const prev = sel.value;
      sel.innerHTML = optsHtml;
      if (prev && hubOnly.some((m) => m.id === prev)) sel.value = prev;
    });
  }

  function formatTokenNumber(value) {
    return Math.max(0, Math.round(Number(value) || 0)).toLocaleString();
  }

  function formatCompactTokens(value) {
    const n = Math.max(0, Number(value) || 0);
    if (n >= 1000000) return `${(n / 1000000).toLocaleString(undefined, { maximumFractionDigits: 1 })}M`;
    if (n >= 1000) return `${(n / 1000).toLocaleString(undefined, { maximumFractionDigits: n >= 100000 ? 0 : 1 })}k`;
    return formatTokenNumber(n);
  }

  function formatWindowTime(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  function renderUsageList(target, record) {
    const el = $(target);
    const entries = Object.entries(record || {}).sort((a, b) => (b[1]?.totalTokens || 0) - (a[1]?.totalTokens || 0));
    if (!entries.length) {
      el.innerHTML = '<div class="empty-cell">No usage recorded yet.</div>';
      return;
    }
    const max = Math.max(1, ...entries.map(([, v]) => Number(v?.totalTokens) || 0));
    el.innerHTML = entries.map(([label, data]) => {
      const total = Number(data?.totalTokens) || 0;
      const pct = total ? Math.max(3, Math.round((total / max) * 100)) : 0;
      return `<div class="usage-row">
        <div class="usage-row-main"><span class="usage-row-label" title="${esc(label)}">${esc(label)}</span><strong>${formatTokenNumber(total)}</strong></div>
        <div class="usage-bar"><span style="width:${pct}%"></span></div>
        <div class="usage-row-meta"><span>${formatTokenNumber(data?.requests || 0)} requests</span><span>Input ${formatTokenNumber(data?.promptTokens || 0)} · Output ${formatTokenNumber(data?.completionTokens || 0)}</span></div>
      </div>`;
    }).join('');
  }

  function renderTokenExplorer(s) {
    const usage = s.usage || {};
    const totals = usage.totals || {};
    $('#token-prompt-total').textContent = formatTokenNumber(totals.promptTokens);
    $('#token-completion-total').textContent = formatTokenNumber(totals.completionTokens);
    $('#token-total').textContent = formatTokenNumber(totals.totalTokens);
    $('#token-request-count').textContent = `${formatTokenNumber(totals.requests)} requests · ${formatTokenNumber(totals.errors)} errors`;

    const softLimit = Number(usage.softTokenLimit) || 0;
    const used = Number(totals.totalTokens) || 0;
    const limitEl = $('#token-soft-limit');
    const limitNote = $('#token-soft-limit-note');
    const limitBar = $('#token-limit-bar');
    if (softLimit > 0) {
      const remaining = Math.max(0, softLimit - used);
      const pct = Math.min(100, Math.round((used / softLimit) * 100));
      limitEl.textContent = formatCompactTokens(softLimit);
      limitNote.textContent = `${formatTokenNumber(remaining)} remaining · ${pct}% used`;
      limitBar.style.width = `${pct}%`;
      limitBar.classList.toggle('limit-warning', pct >= 80);
    } else {
      limitEl.textContent = 'Unlimited';
      limitNote.textContent = 'No local soft cap · upstream limits still apply';
      limitBar.style.width = '0%';
      limitBar.classList.remove('limit-warning');
    }

    const reset = usage.reset || {};
    $('#token-window-range').textContent = `${formatWindowTime(reset.windowStart)} → ${formatWindowTime(reset.nextResetAt)}`;
    renderUsageList('#usage-by-model', usage.byModel);
    renderUsageList('#usage-by-provider', usage.byProvider);

    const query = ($('#context-search')?.value || '').trim().toLowerCase();
    const sort = $('#context-sort')?.value || 'context-desc';
    let models = [...(s.models || [])];
    if (query) models = models.filter((m) => `${m.id} ${m.displayName} ${m.description} ${m.source} ${(m.capabilities || []).join(' ')} ${(m.targets || []).map((t) => `${t.provider} ${t.model}`).join(' ')}`.toLowerCase().includes(query));
    if (sort === 'output-desc') models.sort((a, b) => (b.maxOutputTokens || 0) - (a.maxOutputTokens || 0));
    else if (sort === 'name-asc') models.sort((a, b) => (a.displayName || a.id).localeCompare(b.displayName || b.id));
    else models.sort((a, b) => (b.contextWindow || 0) - (a.contextWindow || 0));

    $('#context-model-count').textContent = `${models.length} model${models.length === 1 ? '' : 's'}`;
    const largest = Math.max(0, ...(s.models || []).map((m) => Number(m.contextWindow) || 0));
    $('#context-largest').textContent = largest ? `${formatTokenNumber(largest)} tokens` : '—';
    const tbody = $('#context-tbody');
    if (!models.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">No models match this search.</td></tr>';
      return;
    }
    tbody.innerHTML = models.map((m) => {
      const source = m.source === 'chatgpt-oauth' ? 'Subscription' : (m.isCustom ? 'Custom endpoint' : 'Provider route');
      const status = m.status === 'active' ? 'Ready' : (m.status === 'missing_key' ? 'Needs provider' : m.status || 'Unknown');
      const statusClass = m.status === 'active' ? 'badge-green' : (m.status === 'missing_key' ? 'badge-amber' : 'badge-slate');
      const targets = m.activeTarget || (m.targets || []).map((t) => `${t.provider}/${t.model}`).join(' · ') || '—';
      return `<tr>
        <td><strong>${esc(m.displayName || m.id)}</strong><small class="context-subline">${esc(m.id)} · ${source}</small></td>
        <td><strong>${formatTokenNumber(m.contextWindow)}</strong><small class="context-subline">${formatCompactTokens(m.contextWindow)} input</small></td>
        <td><strong>${formatTokenNumber(m.maxOutputTokens)}</strong><small class="context-subline">${formatCompactTokens(m.maxOutputTokens)} response</small></td>
        <td><span class="badge ${statusClass}">${esc(status)}</span></td>
        <td class="route-cell" title="${esc(targets)}">${esc(targets)}</td>
        <td><div class="tags context-tags">${(m.capabilities || []).map((c) => `<span class="tag">${esc(c)}</span>`).join('')}</div></td>
      </tr>`;
    }).join('');
  }

  function renderProviders(s) {
    const cg = s.engine?.chatgpt || { accounts: [], pool: { strategy: 'fill-first', stickyLimit: 3 }, models: [] };
    const connected = cg.accounts.filter((a) => a.status === 'connected').length;
    $('#cg-pool-badge').className = `badge ${connected ? 'badge-green' : 'badge-amber'}`;
    $('#cg-pool-badge').textContent = `${connected}/${cg.accounts.length || 0} connected · ${cg.models.length} models`;

    $('#cg-accounts-list').innerHTML = cg.accounts.length
      ? cg.accounts.map((a) => `<div class="cg-account-row">
          <div>
            <strong>${esc(a.name || a.id)}</strong> <span class="muted">(${esc(a.emailMasked)})</span>
            <div class="provider-meta">${esc(a.id)} · mode: ${esc(a.authMode)}</div>
          </div>
          <div class="model-badges">
            <span class="badge badge-cyan">${esc(String(a.planType || 'free').toUpperCase())}</span>
            <span class="badge ${a.status === 'connected' ? 'badge-green' : 'badge-amber'}">${esc(a.status)}</span>
            ${a.active ? '<span class="badge badge-green">Primary</span>' : ''}
          </div>
        </div>`).join('')
      : '<div class="muted">No ChatGPT OAuth account connected yet. Click <b>Copy Login Cmd</b> and run it in a terminal.</div>';

    $('#cg-strategy').value = cg.pool?.strategy || 'fill-first';
    $('#cg-sticky').value = cg.pool?.stickyLimit || 3;

    $('#providers-grid').innerHTML = s.providers.map((p) => {
      const statusBadge = p.configured
        ? `<span class="badge badge-green">Active${p.requiresKey ? ` (${p.keyCount} key${p.keyCount === 1 ? '' : 's'})` : ''}</span>`
        : (p.enabled ? '<span class="badge badge-amber">Offline · Needs Key</span>' : '<span class="badge badge-slate">Disabled</span>');
      const signupHtml = p.signupUrl ? ` <a href="${esc(p.signupUrl)}" target="_blank" rel="noopener noreferrer">Get key ↗</a>` : '';
      const keyHintHtml = p.maskedKeys?.length ? `<div class="key-hints">Saved locally: ${esc(p.maskedKeys.join(', '))}</div>` : '';

      let controlsHtml = '';
      if (p.isCustom) {
        controlsHtml = `<div class="provider-form-row">
          <input type="password" data-key-input="${esc(p.apiKeyEnv)}" placeholder="Paste new key to replace..." autocomplete="off" />
          <button class="btn btn-primary btn-sm" data-save-env="${esc(p.apiKeyEnv)}">Save</button>
          <button class="btn btn-danger btn-sm" data-del-custom="${esc(p.id)}">Delete</button>
        </div>`;
      } else if (p.enabledEnv) {
        const baseInput = p.baseUrlEnv ? `<input type="text" data-url-input="${esc(p.baseUrlEnv)}" value="${esc(p.baseUrl)}" />` : '';
        controlsHtml = `<div class="provider-form-row">
          ${baseInput}
          <button class="btn ${p.enabled ? 'btn-danger' : 'btn-primary'} btn-sm" data-toggle-env="${esc(p.enabledEnv)}" data-next-val="${p.enabled ? 'false' : 'true'}">${p.enabled ? 'Disable' : 'Enable'}</button>
          ${p.baseUrlEnv ? `<button class="btn btn-secondary btn-sm" data-save-url="${esc(p.baseUrlEnv)}">Save URL</button>` : ''}
        </div>`;
      } else {
        controlsHtml = `<div class="provider-form-row">
          <input type="password" data-key-input="${esc(p.apiKeyEnv)}" placeholder="Paste ${esc(p.apiKeyEnv)} (comma-separated for rotation)" autocomplete="off" />
          <button class="btn btn-primary btn-sm" data-save-env="${esc(p.apiKeyEnv)}">Save</button>
          ${p.keyCount > 0 ? `<button class="btn btn-danger btn-sm" data-clear-env="${esc(p.apiKeyEnv)}">Clear</button>` : ''}
        </div>`;
      }

      return `<div class="card provider-card">
        <div class="provider-head">
          <div>
            <div class="provider-title">${esc(p.label)}</div>
            <div class="provider-meta">${esc(p.tier)} · ${esc(p.dialect)} · ${esc(p.baseUrl)}</div>
          </div>
          ${statusBadge}
        </div>
        <div class="provider-notes">${esc(p.notes)}${signupHtml}</div>
        ${keyHintHtml}
        ${controlsHtml}
      </div>`;
    }).join('');
  }

  function renderEngineAndConnect(s) {
    $('#set-reset-mins').value = s.server.resetIntervalMinutes;
    $('#set-soft-limit').value = s.server.hourlySoftTokenLimit;
    $('#set-auto-fallback').checked = Boolean(s.server.autoFallback);

    const es = s.engine?.settings || {};
    $('#byom-proxy-url').value = es.proxyUrl || '';
    $('#byom-fallback-statuses').value = (es.fallbackOnStatuses || []).join(',');
    const hidden = es.hiddenModels || [];
    $('#byom-hidden-hint').textContent = hidden.length
      ? `Hidden in Antigravity picker (${hidden.length}): ${hidden.join(', ')}`
      : 'No models currently hidden from the Antigravity picker.';

    $('#engine-version-badge').textContent = s.engine?.version ? `v${s.engine.version}` : 'offline';
    if (s.engine?.update?.updateAvailable) {
      $('#btn-eng-apply-update').classList.remove('hidden');
      $('#btn-eng-apply-update').textContent = `Update to v${s.engine.update.latestVersion}`;
    }

    const audioBadge = $('#audio-caps-badge');
    const audioHint = $('#cloud-audio-hint');
    if (s.audio) {
      audioBadge.className = s.audio.sttCloudReady ? 'badge badge-green' : 'badge badge-cyan';
      audioBadge.textContent = s.audio.sttCloudReady ? `Browser + ${s.audio.sttProvider} Whisper` : 'Zero-Key Browser Voice Ready';
      audioHint.textContent = s.audio.sttCloudReady
        ? `Whisper STT ready via ${s.audio.sttProvider} (${s.audio.sttModel}). TTS: ${s.audio.ttsCloudReady ? s.audio.ttsProvider : 'browser SpeechSynthesis'}.`
        : 'Add GROQ_API_KEY (free tier) or OPENAI_API_KEY to activate Whisper STT (/v1/audio/transcriptions).';
    }

    $('#snip-agy-ps1').textContent = s.adapters.antigravityPs1;
    $('#snip-restart-bat').textContent = s.adapters.restartBat;
    $('#snip-codex').textContent = s.adapters.codexToml;
    $('#snip-claude-code').textContent = s.adapters.claudeCodeJson;
    $('#snip-claude-mcp').textContent = s.adapters.claudeMcpJson;
  }

  function renderAll(s) {
    appState = s;
    renderOverview(s);
    renderModels(s);
    renderTokenExplorer(s);
    renderProviders(s);
    renderEngineAndConnect(s);
  }

  async function refreshState(fresh = false) {
    try {
      const s = await api(`/api/state${fresh ? '?fresh=1' : ''}`);
      renderAll(s);
    } catch (err) {
      $('#status-dot').className = 'pulse-dot offline';
      $('#status-text').textContent = 'Gateway unreachable';
      toast(`Refresh failed: ${err.message}`, true);
    }
  }

  async function runProbe() {
    const out = $('#probe-results');
    try {
      const res = await api('/api/probe', { method: 'POST', body: '{}' });
      const items = Object.entries(res.localRuntimes || {}).map(([name, info]) => {
        const b = info.reachable ? `<span class="badge badge-green">Online (${info.latencyMs}ms)</span>` : '<span class="badge badge-slate">Offline</span>';
        return `<div class="probe-item"><strong>${esc(name)}</strong>${b}</div>`;
      });
      out.innerHTML = items.join('');
    } catch (err) {
      out.innerHTML = `<div class="muted">Probe failed: ${esc(err.message)}</div>`;
    }
  }

  async function runSyncAll() {
    toast('Syncing CM AI Agent model connections...');
    try {
      const res = await api('/api/engine/sync', { method: 'POST', body: '{}' });
      if (res.state) renderAll(res.state);
      showEngineLog('#engine-action-log', res.message || res.output);
      toast(res.message || 'Synced!');
    } catch (err) {
      toast(`Sync failed: ${err.message}`, true);
    }
  }

  async function runDoctor(logSel) {
    showEngineLog(logSel, 'Checking connected model services and local engine health...');
    try {
      const res = await api('/api/engine/doctor', { method: 'POST', body: '{}' });
      const d = res.doctor || {};
      const summary = {
        ok: d.ok,
        version: d.version,
        gatewayOnline: d.gatewayOnline,
        appCatalog: d.app?.detail,
        antigravityInSync: d.antigravity?.inSync,
        hubSynced: d.antigravity?.hub?.syncedKeys?.length,
        probes: d.probes,
        warnings: d.warnings,
      };
      showEngineLog(logSel, summary);
      toast(d.ok ? 'Doctor: all healthy!' : 'Doctor finished — see log details');
    } catch (err) {
      showEngineLog(logSel, `Doctor error: ${err.message}`);
      toast(err.message, true);
    }
  }

  async function runFix(logSel) {
    showEngineLog(logSel, 'Running automatic model-engine self-repair...');
    try {
      const res = await api('/api/engine/fix', { method: 'POST', body: '{}' });
      if (res.state) renderAll(res.state);
      showEngineLog(logSel, res.result || res.output);
      toast('Auto-repair completed!');
    } catch (err) {
      showEngineLog(logSel, `Fix error: ${err.message}`);
      toast(err.message, true);
    }
  }

  async function runDetectLocal() {
    showEngineLog('#engine-action-log', 'Scanning local runtimes (Ollama, LM Studio, vLLM, llama.cpp)...');
    try {
      const res = await api('/api/engine/detect-local', { method: 'POST', body: JSON.stringify({ add: true, sync: true }) });
      if (res.state) renderAll(res.state);
      const count = res.result?.runtimes?.length || 0;
      showEngineLog('#engine-action-log', count ? res.result : 'No running local LLM runtimes detected yet (install Ollama or start LM Studio).');
      toast(count ? `Detected & added ${count} local runtime(s)!` : 'No local runtimes running yet.');
    } catch (err) {
      toast(err.message, true);
    }
  }

  // Event bindings
  $$('.nav-btn').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
  $('#btn-refresh').addEventListener('click', () => { refreshState(true); runProbe(); toast('Refreshed unified state'); });
  $('#btn-sync-all').addEventListener('click', runSyncAll);
  $('#btn-sync-agy-2').addEventListener('click', runSyncAll);
  $('#btn-go-providers').addEventListener('click', () => switchTab('providers'));
  $('#btn-probe').addEventListener('click', runProbe);
  $('#btn-run-doctor').addEventListener('click', () => runDoctor('#engine-action-log'));
  $('#btn-eng-doctor').addEventListener('click', () => runDoctor('#engine-diag-output'));
  $('#btn-run-fix').addEventListener('click', () => runFix('#engine-action-log'));
  $('#btn-eng-fix').addEventListener('click', () => runFix('#engine-diag-output'));
  $('#btn-detect-local').addEventListener('click', runDetectLocal);
  $('#btn-detect-local-2').addEventListener('click', () => { switchTab('overview'); runDetectLocal(); });

  $('#btn-reset-quota').addEventListener('click', async () => {
    try {
      await api('/api/usage/reset', { method: 'POST', body: '{}' });
      toast('60-minute counters & cooldowns reset');
      refreshState();
    } catch (err) { toast(err.message, true); }
  });

  $('#btn-reveal-key').addEventListener('click', async () => {
    if (!localKeyRevealed) {
      try {
        const res = await api('/api/local-key');
        cachedLocalKey = res.gatewayApiKey || '';
        localKeyRevealed = true;
        $('#btn-reveal-key').textContent = 'Hide';
        renderOverview(appState);
      } catch (err) { toast(err.message, true); }
    } else {
      localKeyRevealed = false;
      $('#btn-reveal-key').textContent = 'Show';
      renderOverview(appState);
    }
  });

  $('#btn-copy-key').addEventListener('click', async () => {
    try {
      const res = await api('/api/local-key');
      cachedLocalKey = res.gatewayApiKey || '';
      await copyText(cachedLocalKey, 'Local API Key');
    } catch (err) { toast(err.message, true); }
  });

  // ChatGPT OAuth Pool buttons
  $('#btn-cg-sync').addEventListener('click', async () => {
    try {
      const res = await api('/api/engine/chatgpt', { method: 'POST', body: JSON.stringify({ action: 'sync-models' }) });
      if (res.state) renderAll(res.state);
      toast('Synced ChatGPT OAuth models into Antigravity!');
    } catch (err) { toast(err.message, true); }
  });
  $('#btn-cg-reset').addEventListener('click', async () => {
    try {
      const res = await api('/api/engine/chatgpt', { method: 'POST', body: JSON.stringify({ action: 'reset-cooldown' }) });
      if (res.state) renderAll(res.state);
      toast('ChatGPT pool cooldowns cleared');
    } catch (err) { toast(err.message, true); }
  });
  $('#btn-cg-save-pool').addEventListener('click', async () => {
    try {
      const res = await api('/api/engine/chatgpt', {
        method: 'POST',
        body: JSON.stringify({
          action: 'pool',
          strategy: $('#cg-strategy').value,
          stickyLimit: Number($('#cg-sticky').value) || 3,
        }),
      });
      if (res.state) renderAll(res.state);
      toast('Saved ChatGPT pool strategy');
    } catch (err) { toast(err.message, true); }
  });

  // Engine settings, export/import, updates
  $('#byom-settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/engine/settings', {
        method: 'POST',
        body: JSON.stringify({
          proxyUrl: $('#byom-proxy-url').value.trim(),
          fallbackOnStatuses: $('#byom-fallback-statuses').value.trim(),
          sync: true,
        }),
      });
      if (res.state) renderAll(res.state);
      toast('Updated model routing settings');
    } catch (err) { toast(err.message, true); }
  });
  $('#btn-clear-proxy').addEventListener('click', async () => {
    try {
      const res = await api('/api/engine/settings', { method: 'POST', body: JSON.stringify({ clearProxy: true, sync: true }) });
      if (res.state) renderAll(res.state);
      toast('Cleared outbound proxy');
    } catch (err) { toast(err.message, true); }
  });
  $('#btn-clear-fallback').addEventListener('click', async () => {
    try {
      const res = await api('/api/engine/settings', { method: 'POST', body: JSON.stringify({ clearFallback: true, sync: true }) });
      if (res.state) renderAll(res.state);
      toast('Cleared extra fallback statuses');
    } catch (err) { toast(err.message, true); }
  });

  $('#btn-eng-check-update').addEventListener('click', async () => {
    showEngineLog('#engine-diag-output', 'Checking for official engine updates...');
    try {
      const res = await api('/api/engine/update-check', { method: 'POST', body: '{}' });
      showEngineLog('#engine-diag-output', res.update || res);
      if (res.update?.updateAvailable) {
        $('#btn-eng-apply-update').classList.remove('hidden');
        $('#btn-eng-apply-update').textContent = `Update to v${res.update.latestVersion}`;
        toast(`New engine release available: v${res.update.latestVersion}`);
      } else {
        toast('Engine is already up to date!');
      }
    } catch (err) { toast(err.message, true); }
  });
  $('#btn-eng-apply-update').addEventListener('click', async () => {
    if (!window.confirm('Download, SHA-256 verify, and install the latest connected model-engine release?')) return;
    showEngineLog('#engine-diag-output', 'Installing verified update...');
    try {
      const res = await api('/api/engine/update-apply', { method: 'POST', body: '{}' });
      if (res.state) renderAll(res.state);
      showEngineLog('#engine-diag-output', res.result || res.output);
      toast('Connected model engine updated!');
    } catch (err) { toast(err.message, true); }
  });

  $('#btn-export-json').addEventListener('click', async () => {
    try {
      const res = await api('/api/engine/export?format=json');
      const blob = new Blob([res.content], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'cm-ai-agent-redacted-export.json';
      a.click();
      URL.revokeObjectURL(a.href);
      toast('Downloaded redacted JSON backup (zero secrets)');
    } catch (err) { toast(err.message, true); }
  });
  $('#btn-export-b64').addEventListener('click', async () => {
    try {
      const res = await api('/api/engine/export?format=base64');
      await copyText(res.content.trim(), 'Redacted Base64 config');
    } catch (err) { toast(err.message, true); }
  });
  $('#btn-import-config').addEventListener('click', async () => {
    const data = $('#import-payload').value.trim();
    if (!data) { toast('Paste a redacted JSON export first.', true); return; }
    try {
      const res = await api('/api/engine/import', {
        method: 'POST',
        body: JSON.stringify({ data, mode: $('#import-mode').value, sync: true }),
      });
      $('#import-payload').value = '';
      if (res.state) renderAll(res.state);
      toast('Imported & synced config!');
    } catch (err) { toast(err.message, true); }
  });

  // Delegated clicks
  document.body.addEventListener('click', async (e) => {
    const navJump = e.target.closest('[data-nav-jump]');
    if (navJump) { switchTab(navJump.dataset.navJump); return; }

    const copyTarget = e.target.closest('[data-copy-target]');
    if (copyTarget) {
      const el = document.getElementById(copyTarget.dataset.copyTarget);
      if (el) copyText(el.textContent.trim(), 'Value');
      return;
    }
    const copyRaw = e.target.closest('[data-copy-raw]');
    if (copyRaw) { copyText(copyRaw.dataset.copyRaw, 'Copied'); return; }

    const testBtn = e.target.closest('[data-test-model]');
    if (testBtn) {
      $('#chat-model').value = testBtn.dataset.testModel;
      switchTab('voice');
      $('#chat-prompt').focus();
      return;
    }

    const ttBtn = e.target.closest('[data-test-tools-model]');
    if (ttBtn) {
      const provider = ttBtn.dataset.testToolsProv;
      const model = ttBtn.dataset.testToolsModel;
      showEngineLog('#tool-test-banner', `Testing tool-calling compatibility for ${provider}/${model}...`);
      try {
        const res = await api('/api/engine/test-tools', { method: 'POST', body: JSON.stringify({ provider, model }) });
        showEngineLog('#tool-test-banner', res.result || res.output || `PASS: ${provider}/${model}`);
        toast(`Tool test passed for ${model}`);
      } catch (err) {
        showEngineLog('#tool-test-banner', `Tool test failed for ${provider}/${model}: ${err.message}`);
        toast(`Tool test failed: ${err.message}`, true);
      }
      return;
    }

    const pkBtn = e.target.closest('[data-picker-action]');
    if (pkBtn) {
      const action = pkBtn.dataset.pickerAction;
      const ref = pkBtn.dataset.pickerRef;
      try {
        const payload = action === 'hide' ? { hide: [ref], sync: true } : { unhide: [ref], sync: true };
        const res = await api('/api/engine/settings', { method: 'POST', body: JSON.stringify(payload) });
        if (res.state) renderAll(res.state);
        toast(action === 'hide' ? `Hidden ${ref} from Antigravity picker` : `Shown ${ref} in Antigravity picker`);
      } catch (err) { toast(err.message, true); }
      return;
    }

    const saveEnvBtn = e.target.closest('[data-save-env]');
    if (saveEnvBtn) {
      const keyName = saveEnvBtn.dataset.saveEnv;
      const input = document.querySelector(`[data-key-input="${keyName}"]`);
      const val = (input?.value || '').trim();
      if (!val) { toast('Paste an API key first.', true); return; }
      try {
        const mirrorToByom = Boolean($('#chk-mirror-byom')?.checked);
        const res = await api('/api/env', { method: 'POST', body: JSON.stringify({ updates: { [keyName]: val }, mirrorToByom }) });
        input.value = '';
        renderAll(res.state);
        toast(`Saved ${keyName} locally${mirrorToByom ? ' + registered with connected services' : ' & hot-reloaded'}`);
      } catch (err) { toast(err.message, true); }
      return;
    }

    const clearEnvBtn = e.target.closest('[data-clear-env]');
    if (clearEnvBtn) {
      const keyName = clearEnvBtn.dataset.clearEnv;
      try {
        const res = await api('/api/env', { method: 'POST', body: JSON.stringify({ updates: { [keyName]: '' } }) });
        renderAll(res.state);
        toast(`Cleared ${keyName}`);
      } catch (err) { toast(err.message, true); }
      return;
    }

    const toggleBtn = e.target.closest('[data-toggle-env]');
    if (toggleBtn) {
      try {
        const res = await api('/api/env', { method: 'POST', body: JSON.stringify({ updates: { [toggleBtn.dataset.toggleEnv]: toggleBtn.dataset.nextVal } }) });
        renderAll(res.state);
        toast(`${toggleBtn.dataset.toggleEnv} = ${toggleBtn.dataset.nextVal}`);
      } catch (err) { toast(err.message, true); }
      return;
    }

    const saveUrlBtn = e.target.closest('[data-save-url]');
    if (saveUrlBtn) {
      const envKey = saveUrlBtn.dataset.saveUrl;
      const input = document.querySelector(`[data-url-input="${envKey}"]`);
      try {
        const res = await api('/api/env', { method: 'POST', body: JSON.stringify({ updates: { [envKey]: (input?.value || '').trim() } }) });
        renderAll(res.state);
        toast(`Updated ${envKey}`);
      } catch (err) { toast(err.message, true); }
      return;
    }

    const delCustomBtn = e.target.closest('[data-del-custom]');
    if (delCustomBtn) {
      try {
        const res = await api(`/api/custom-providers/${encodeURIComponent(delCustomBtn.dataset.delCustom)}`, { method: 'DELETE' });
        renderAll(res.state);
        toast('Removed custom provider');
      } catch (err) { toast(err.message, true); }
    }
  });

  $('#model-search').addEventListener('input', () => appState && renderModels(appState));
  $('#context-search').addEventListener('input', () => appState && renderTokenExplorer(appState));
  $('#context-sort').addEventListener('change', () => appState && renderTokenExplorer(appState));
  $$('[data-model-filter]').forEach((btn) => btn.addEventListener('click', () => {
    modelFilter = btn.dataset.modelFilter;
    $$('[data-model-filter]').forEach((b) => b.classList.toggle('active', b === btn));
    if (appState) renderModels(appState);
  }));

  $('#settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const updates = {
      RESET_INTERVAL_MINUTES: $('#set-reset-mins').value,
      HOURLY_SOFT_TOKEN_LIMIT: $('#set-soft-limit').value,
      AUTO_FALLBACK: $('#set-auto-fallback').checked ? 'true' : 'false',
    };
    const newKey = $('#set-local-key').value.trim();
    if (newKey) updates.GATEWAY_API_KEY = newKey;
    try {
      const res = await api('/api/env', { method: 'POST', body: JSON.stringify({ updates }) });
      $('#set-local-key').value = '';
      if (newKey) cachedLocalKey = newKey;
      renderAll(res.state);
      toast(newKey ? 'Saved settings & re-synced new local key!' : 'Settings saved & hot-reloaded');
    } catch (err) { toast(err.message, true); }
  });

  $('#btn-toggle-custom-form').addEventListener('click', () => $('#custom-provider-card').classList.toggle('hidden'));
  $('#btn-close-custom-form').addEventListener('click', () => $('#custom-provider-card').classList.add('hidden'));
  $('#custom-provider-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      name: $('#cp-name').value.trim(),
      alias: $('#cp-alias').value.trim(),
      baseUrl: $('#cp-url').value.trim(),
      defaultModel: $('#cp-model').value.trim(),
      dialect: $('#cp-dialect').value,
      apiKey: $('#cp-key').value.trim(),
      requiresKey: $('#cp-req-key').checked,
    };
    try {
      const res = await api('/api/custom-providers', { method: 'POST', body: JSON.stringify(payload) });
      e.target.reset();
      $('#cp-req-key').checked = true;
      $('#custom-provider-card').classList.add('hidden');
      renderAll(res.state);
      toast(`Added custom provider: ${res.provider.name}`);
    } catch (err) { toast(err.message, true); }
  });

  // Quick Chat Test
  $('#chat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const prompt = $('#chat-prompt').value.trim();
    const model = $('#chat-model').value || 'auto';
    const system = $('#chat-system').value.trim();
    const maxTokens = Number($('#chat-max-tokens').value) || 256;
    if (!prompt) return;
    const box = $('#chat-messages');
    const empty = box.querySelector('.chat-empty');
    if (empty) empty.remove();
    const uDiv = document.createElement('div');
    uDiv.className = 'msg msg-user';
    uDiv.textContent = prompt;
    box.appendChild(uDiv);
    $('#chat-prompt').value = '';
    const sendBtn = $('#btn-chat-send');
    sendBtn.disabled = true;
    sendBtn.textContent = 'Sending...';
    try {
      const res = await api('/api/test-chat', { method: 'POST', body: JSON.stringify({ model, prompt, system, max_tokens: maxTokens }) });
      const aDiv = document.createElement('div');
      aDiv.className = 'msg msg-ai';
      aDiv.innerHTML = `${esc(res.reply || '(empty response)')}<div class="msg-meta">${esc(res.routedProvider)}/${esc(res.routedModel)} · ${esc(res.latencyMs)} ms · ${esc(res.usage?.total_tokens ?? 0)} tokens</div>`;
      box.appendChild(aDiv);
      refreshState();
    } catch (err) {
      const eDiv = document.createElement('div');
      eDiv.className = 'msg msg-err';
      eDiv.textContent = `Error: ${err.message}`;
      box.appendChild(eDiv);
    } finally {
      sendBtn.disabled = false;
      sendBtn.textContent = 'Send Test';
      box.scrollTop = box.scrollHeight;
    }
  });

  // Voice & Mic Studio
  let micStream = null, audioCtx = null, meterRaf = null, recognition = null, isListening = false, mediaRecorder = null, whisperChunks = [], isWhisperRecording = false;

  function populateTtsVoices() {
    const sel = $('#tts-voice');
    if (!sel || !('speechSynthesis' in window)) return;
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return;
    const sorted = [...voices].sort((a, b) => {
      const sc = (v) => (/hi-IN/i.test(v.lang) ? 0 : (/en-IN/i.test(v.lang) ? 1 : (/en-/i.test(v.lang) ? 2 : 3)));
      return sc(a) - sc(b);
    });
    sel.innerHTML = sorted.map((v) => `<option value="${esc(v.name)}">${esc(v.name)} (${esc(v.lang)})</option>`).join('');
  }
  populateTtsVoices();
  if ('speechSynthesis' in window) window.speechSynthesis.onvoiceschanged = populateTtsVoices;

  function speakText(text) {
    if (!('speechSynthesis' in window) || !text) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text).slice(0, 800));
    const chosen = window.speechSynthesis.getVoices().find((v) => v.name === $('#tts-voice')?.value);
    if (chosen) { u.voice = chosen; u.lang = chosen.lang; } else u.lang = $('#voice-lang')?.value || 'en-IN';
    u.rate = Number($('#tts-rate')?.value) || 1.0;
    window.speechSynthesis.speak(u);
  }

  function explainMicError(err) {
    const n = err?.name || err || '';
    if (/NotAllowed|not-allowed|PermissionDenied/i.test(n)) return 'Microphone blocked. Allow Microphone in browser site settings AND Windows Privacy -> Microphone.';
    if (/NotFound|audio-capture/i.test(n)) return 'No microphone detected. Check Sound Settings.';
    if (/NotReadable/i.test(n)) return 'Microphone busy in another app (Zoom/Meet/Recorder). Close it and retry.';
    if (n === 'network') return 'SpeechRecognition service unreachable — use Record (Whisper) with a free Groq key.';
    return `Voice error: ${err?.message || n}`;
  }

  function stopMicMeter() {
    if (meterRaf) cancelAnimationFrame(meterRaf);
    meterRaf = null;
    if (micStream) { micStream.getTracks().forEach((t) => t.stop()); micStream = null; }
    if (audioCtx) { audioCtx.close().catch(() => {}); audioCtx = null; }
    $('#mic-meter-fill').style.width = '0%';
    $('#btn-mic-stop').disabled = true;
    $('#btn-mic-test').disabled = false;
    $('#mic-status-badge').className = 'badge badge-slate';
    $('#mic-status-badge').textContent = 'Idle';
  }

  $('#btn-mic-test').addEventListener('click', async () => {
    try {
      stopMicMeter();
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      $('#mic-device-info').textContent = `Active mic: ${micStream.getAudioTracks()[0]?.label || 'Default mic'} — speak to see live meter.`;
      $('#mic-status-badge').className = 'badge badge-green';
      $('#mic-status-badge').textContent = 'Mic Live';
      $('#btn-mic-stop').disabled = false;
      $('#btn-mic-test').disabled = true;
      const AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      audioCtx.createMediaStreamSource(micStream).connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!micStream) return;
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        $('#mic-meter-fill').style.width = `${Math.min(100, Math.round((avg / 90) * 100))}%`;
        meterRaf = requestAnimationFrame(tick);
      };
      tick();
      toast('Microphone connected!');
    } catch (err) {
      const m = explainMicError(err);
      $('#mic-status-badge').className = 'badge badge-red';
      $('#mic-status-badge').textContent = 'Error';
      $('#mic-device-info').textContent = m;
      toast(m, true);
    }
  });
  $('#btn-mic-stop').addEventListener('click', stopMicMeter);
  $('#tts-rate').addEventListener('input', () => { $('#tts-rate-val').textContent = $('#tts-rate').value; });
  $('#btn-tts-test').addEventListener('click', () => speakText('Hello! CM AI Agent voice output is ready.'));
  $('#btn-tts-stop').addEventListener('click', () => window.speechSynthesis?.cancel());

  async function sendVoicePrompt(transcript) {
    const clean = String(transcript || '').trim();
    if (!clean) return;
    const log = $('#voice-log');
    log.querySelector('.chat-empty')?.remove();
    const uDiv = document.createElement('div');
    uDiv.className = 'msg msg-user';
    uDiv.textContent = clean;
    log.appendChild(uDiv);
    try {
      const res = await api('/api/test-chat', { method: 'POST', body: JSON.stringify({ model: $('#voice-model')?.value || 'auto', prompt: clean, max_tokens: 256 }) });
      const aDiv = document.createElement('div');
      aDiv.className = 'msg msg-ai';
      aDiv.innerHTML = `${esc(res.reply)}<div class="msg-meta">${esc(res.routedProvider)}/${esc(res.routedModel)} · ${esc(res.latencyMs)} ms</div>`;
      log.appendChild(aDiv);
      if ($('#voice-auto-speak').checked) speakText(res.reply);
      refreshState();
    } catch (err) {
      const eDiv = document.createElement('div');
      eDiv.className = 'msg msg-err';
      eDiv.textContent = `Error: ${err.message}`;
      log.appendChild(eDiv);
      if ($('#voice-auto-speak').checked) speakText('Please add a free API key in Providers and Accounts to use Hub chat models.');
    }
    log.scrollTop = log.scrollHeight;
  }

  function startSpeech(mode) {
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Rec) { toast('SpeechRecognition unavailable — use Chrome/Edge or Record (Whisper).', true); return; }
    if (isListening && recognition) { recognition.stop(); return; }
    recognition = new Rec();
    recognition.lang = $('#voice-lang').value || 'en-IN';
    recognition.interimResults = true;
    recognition.onstart = () => {
      isListening = true;
      $('#btn-voice-listen').classList.add('listening'); $('#btn-voice-listen').textContent = 'Stop Listening';
      $('#btn-chat-mic').classList.add('listening'); $('#btn-chat-mic').textContent = 'Listening...';
      if (mode === 'voice') $('#voice-transcript').textContent = 'Listening...';
    };
    recognition.onresult = (evt) => {
      let interim = '', finalTxt = '';
      for (let i = evt.resultIndex; i < evt.results.length; i += 1) {
        if (evt.results[i].isFinal) finalTxt += evt.results[i][0]?.transcript || '';
        else interim += evt.results[i][0]?.transcript || '';
      }
      if (mode === 'chat') $('#chat-prompt').value = (finalTxt || interim).trim();
      else {
        $('#voice-transcript').textContent = (finalTxt || interim).trim() || 'Listening...';
        if (finalTxt && $('#voice-auto-send').checked) sendVoicePrompt(finalTxt.trim());
      }
    };
    recognition.onerror = (evt) => { const m = explainMicError(evt.error); $('#voice-transcript').textContent = m; toast(m, true); };
    recognition.onend = () => {
      isListening = false;
      $('#btn-voice-listen').classList.remove('listening'); $('#btn-voice-listen').textContent = 'Start Listening';
      $('#btn-chat-mic').classList.remove('listening'); $('#btn-chat-mic').textContent = 'Mic';
    };
    recognition.start();
  }
  $('#btn-voice-listen').addEventListener('click', () => startSpeech('voice'));
  $('#btn-chat-mic').addEventListener('click', () => startSpeech('chat'));

  $('#btn-voice-whisper').addEventListener('click', async () => {
    const btn = $('#btn-voice-whisper');
    if (isWhisperRecording && mediaRecorder) { mediaRecorder.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      whisperChunks = [];
      mediaRecorder = new MediaRecorder(stream);
      mediaRecorder.ondataavailable = (ev) => { if (ev.data.size > 0) whisperChunks.push(ev.data); };
      mediaRecorder.onstop = async () => {
        isWhisperRecording = false;
        btn.classList.remove('listening');
        btn.textContent = 'Record (Whisper)';
        stream.getTracks().forEach((t) => t.stop());
        const form = new FormData();
        form.append('file', new Blob(whisperChunks, { type: mediaRecorder.mimeType || 'audio/webm' }), 'recording.webm');
        form.append('model', appState?.audio?.sttModel || 'whisper-large-v3-turbo');
        $('#voice-transcript').textContent = 'Transcribing via Whisper...';
        try {
          const res = await fetch('/api/audio-transcribe', { method: 'POST', headers: { 'x-hub-ui': '1' }, body: form });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
          $('#voice-transcript').textContent = data.text || '(No speech detected)';
          if (data.text && $('#voice-auto-send').checked) sendVoicePrompt(data.text);
        } catch (err) { $('#voice-transcript').textContent = err.message; toast(err.message, true); }
      };
      mediaRecorder.start();
      isWhisperRecording = true;
      btn.classList.add('listening');
      btn.textContent = 'Stop & Transcribe';
      $('#voice-transcript').textContent = 'Recording clip for Whisper STT...';
    } catch (err) { toast(explainMicError(err), true); }
  });

  // Boot
  try {
    const savedTab = localStorage.getItem('cm-ai-agent-active-tab');
    if (savedTab && TAB_META[savedTab]) switchTab(savedTab);
  } catch { /* storage may be disabled */ }
  refreshState(true).then(runProbe);
  setInterval(() => { if (countdownSec > 0) countdownSec -= 1; updateCountdownUI(); }, 1000);
  setInterval(() => { if (!document.hidden) refreshState(false); }, 15000);
})();
