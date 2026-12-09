/**
 * The Stata panel — the browser half.
 *
 * Loaded by the DSH web client as a module bundle (`exports["./client"]`), so it
 * follows the same contract as every other client plugin: a factory that asks
 * for React, returns an `apply`, and registers into slots. Nothing here imports
 * from other plugins; everything it needs comes from the host half over
 * `/stata-copilot/api` on the same origin.
 *
 * This file is a hand-written bundle: no build step, no externals beyond
 * `react`. Keep it that way — the value of the plugin is that it installs from
 * git with zero toolchain.
 */

window.__ModuleLoader__.load({
  id: 'stata-copilot/panel',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useCallback, useMemo } = React

    const NS = 'stata-copilot'
    const API = '/stata-copilot/api'

    const DICT = {
      zh: {
        'panel.label': 'Stata',
        'panel.title': 'Stata 分析面板',
        'panel.subtitle': '在本机 Stata 上运行、回看与复核',
        'tab.overview': '概览',
        'tab.run': '运行',
        'tab.history': '历史',
        'tab.about': '关于',
        'overview.installation': 'Stata 安装',
        'overview.engine': '执行引擎',
        'overview.guard': '安全设置',
        'overview.found': '已发现',
        'overview.missing': '未发现',
        'overview.edition': '版本',
        'overview.path': '路径',
        'overview.source': '来源',
        'overview.python': 'Python',
        'overview.driver': '驱动器',
        'overview.mode': '策略模式',
        'overview.cwd': '工作目录',
        'overview.refresh': '刷新',
        'overview.hint': '怎么修',
        'run.code': 'Stata 代码',
        'run.placeholder': 'sysuse auto, clear\nsummarize price mpg weight\nregress price mpg weight',
        'run.execute': '运行',
        'run.running': '运行中…',
        'run.stop': '中断',
        'run.timeout': '超时（秒）',
        'run.clear': '清空输出',
        'run.output': '输出',
        'run.graphs': '图',
        'run.hint': 'Ctrl+Enter 运行；结果同时写入 .stata-copilot/runs.jsonl',
        'run.empty': '还没有输出。',
        'history.title': '最近运行记录',
        'history.empty': '这个目录里还没有运行记录。',
        'history.refresh': '刷新',
        'history.time': '时间',
        'history.tool': '来源',
        'history.result': '结果',
        'history.ms': '耗时',
        'history.code': '代码',
        'history.ok': '成功',
        'history.failed': '失败',
        'about.title': '这是什么',
        'about.body':
          '这是 stata-copilot 的图形面板。它和 16 个 MCP 工具共用同一个 Stata 会话、同一套策略检查和同一本运行账本：面板里能跑的东西，工具调用里也能跑；工具拒绝的东西，面板同样拒绝。',
        'about.tools': '同一插件提供的工具',
        'about.repo': '仓库',
        'state.loading': '正在读取…',
        'state.error': '读取失败',
      },
      en: {
        'panel.label': 'Stata',
        'panel.title': 'Stata panel',
        'panel.subtitle': 'Run, inspect and audit on the local Stata',
        'tab.overview': 'Overview',
        'tab.run': 'Run',
        'tab.history': 'History',
        'tab.about': 'About',
        'overview.installation': 'Stata installation',
        'overview.engine': 'Engine',
        'overview.guard': 'Guard rails',
        'overview.found': 'found',
        'overview.missing': 'not found',
        'overview.edition': 'Edition',
        'overview.path': 'Path',
        'overview.source': 'Source',
        'overview.python': 'Python',
        'overview.driver': 'Driver',
        'overview.mode': 'Policy mode',
        'overview.cwd': 'Working directory',
        'overview.refresh': 'Refresh',
        'overview.hint': 'How to fix',
        'run.code': 'Stata code',
        'run.placeholder': 'sysuse auto, clear\nsummarize price mpg weight\nregress price mpg weight',
        'run.execute': 'Run',
        'run.running': 'Running…',
        'run.stop': 'Break',
        'run.timeout': 'Timeout (s)',
        'run.clear': 'Clear output',
        'run.output': 'Output',
        'run.graphs': 'Graphs',
        'run.hint': 'Ctrl+Enter runs; every run is appended to .stata-copilot/runs.jsonl',
        'run.empty': 'No output yet.',
        'history.title': 'Recent runs',
        'history.empty': 'No runs recorded in this directory yet.',
        'history.refresh': 'Refresh',
        'history.time': 'Time',
        'history.tool': 'Source',
        'history.result': 'Result',
        'history.ms': 'Elapsed',
        'history.code': 'Code',
        'history.ok': 'ok',
        'history.failed': 'failed',
        'about.title': 'What this is',
        'about.body':
          'The graphical side of stata-copilot. It shares the session, the policy check and the run ledger with the 16 MCP tools: what runs here runs from a tool call, and what a tool call refuses is refused here too.',
        'about.tools': 'Tools from the same plugin',
        'about.repo': 'Repository',
        'state.loading': 'Reading…',
        'state.error': 'Failed to read',
      },
    }

    const TOOL_NAMES = [
      'stata_status',
      'stata_run',
      'stata_run_do',
      'stata_results',
      'stata_profile_data',
      'stata_model',
      'stata_graphs',
      'stata_break',
      'stata_history',
      'stata_lint',
      'stata_verify_replication',
      'stata_doctor',
      'stata_job_submit',
      'stata_job_list',
      'stata_job_status',
      'stata_job_log',
    ]

    const CSS = `
.scp-root { display: flex; flex-direction: column; height: 100%; min-height: 0; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); font-size: 13px; }
.scp-head { display: flex; align-items: baseline; gap: 10px; padding: 14px 16px 10px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.scp-title { font-size: 15px; font-weight: 600; }
.scp-sub { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.scp-tabs { display: flex; gap: 2px; padding: 8px 12px 0; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.scp-tab { appearance: none; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); padding: 7px 12px; border-radius: 6px 6px 0 0; cursor: pointer; font: inherit; }
.scp-tab:hover { background: var(--dsw-alias-bg-layer-2); }
.scp-tab[data-active="true"] { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); font-weight: 600; }
.scp-body { flex: 1; min-height: 0; overflow: auto; padding: 14px 16px 20px; }
.scp-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 12px 14px; margin-bottom: 12px; background: var(--dsw-alias-bg-layer-2); }
.scp-card h3 { margin: 0 0 8px; font-size: 12.5px; text-transform: none; letter-spacing: 0; color: var(--dsw-alias-label-secondary); font-weight: 600; }
.scp-row { display: flex; gap: 10px; padding: 3px 0; align-items: baseline; }
.scp-k { color: var(--dsw-alias-label-secondary); min-width: 76px; flex: none; }
.scp-v { word-break: break-all; font-family: var(--dsw-font-mono, ui-monospace, monospace); font-size: 12px; }
.scp-badge { display: inline-block; padding: 1px 7px; border-radius: 10px; font-size: 11px; font-weight: 600; }
.scp-badge[data-kind="ok"] { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 16%, transparent); color: var(--dsw-alias-state-success-primary); }
.scp-badge[data-kind="bad"] { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 16%, transparent); color: var(--dsw-alias-state-error-primary); }
.scp-badge[data-kind="muted"] { background: var(--dsw-alias-bg-layer-3); color: var(--dsw-alias-label-secondary); }
.scp-hint { margin-top: 8px; padding: 8px 10px; border-left: 3px solid var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-1); border-radius: 4px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; }
.scp-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
.scp-btn { appearance: none; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); border-radius: 6px; padding: 5px 12px; cursor: pointer; font: inherit; }
.scp-btn:hover { border-color: var(--dsw-alias-brand-primary); }
.scp-btn[data-primary="true"] { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color: #fff; font-weight: 600; }
.scp-btn:disabled { opacity: .5; cursor: default; }
.scp-field { display: flex; gap: 8px; align-items: center; color: var(--dsw-alias-label-secondary); }
.scp-input { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; padding: 5px 8px; font: inherit; }
.scp-code { width: 100%; box-sizing: border-box; min-height: 190px; resize: vertical; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 10px 12px; font-family: var(--dsw-font-mono, ui-monospace, monospace); font-size: 12.5px; line-height: 1.6; }
.scp-out { background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 10px 12px; font-family: var(--dsw-font-mono, ui-monospace, monospace); font-size: 12px; line-height: 1.55; white-space: pre-wrap; word-break: break-word; max-height: 46vh; overflow: auto; }
.scp-err { color: var(--dsw-alias-state-error-primary); }
.scp-ok { color: var(--dsw-alias-state-success-primary); }
.scp-graphs { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 10px; }
.scp-graphs img { max-width: 100%; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: #fff; }
.scp-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.scp-table th, .scp-table td { text-align: left; padding: 5px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); vertical-align: top; }
.scp-table th { color: var(--dsw-alias-label-secondary); font-weight: 600; }
.scp-mono { font-family: var(--dsw-font-mono, ui-monospace, monospace); }
.scp-dim { color: var(--dsw-alias-label-secondary); }
.scp-tags { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
.scp-tag { font-family: var(--dsw-font-mono, ui-monospace, monospace); font-size: 11px; padding: 2px 7px; border-radius: 5px; background: var(--dsw-alias-bg-layer-3); }
.scp-link { color: var(--dsw-alias-brand-primary); text-decoration: none; }
.scp-link:hover { text-decoration: underline; }
`

    const API_LABEL = {
      zh: { ...DICT.zh },
      en: { ...DICT.en },
    }
    function tr(locale, key) {
      const table = API_LABEL[locale === 'en' ? 'en' : 'zh'] ?? API_LABEL.zh
      return table[key] ?? key
    }
    function currentLocale() {
      const lang = (typeof navigator !== 'undefined' && navigator.language) || 'zh'
      return String(lang).toLowerCase().startsWith('en') ? 'en' : 'zh'
    }

    async function api(path, init) {
      const response = await fetch(API + path, {
        headers: { 'content-type': 'application/json' },
        ...init,
      })
      const payload = await response.json().catch(() => ({ ok: false, error: `HTTP ${response.status}` }))
      if (!response.ok && payload.ok !== false) throw new Error(payload.error ?? `HTTP ${response.status}`)
      return payload
    }

    function Icon({ size = 18, active }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: active ? 2.1 : 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        h('path', { d: 'M4 19V7' }),
        h('path', { d: 'M4 19h16' }),
        h('path', { d: 'M8 16v-4' }),
        h('path', { d: 'M12.5 16V8' }),
        h('path', { d: 'M17 16v-6' }),
      )
    }

    function Badge({ kind, children }) {
      return h('span', { className: 'scp-badge', 'data-kind': kind }, children)
    }

    function Row({ label, children }) {
      return h('div', { className: 'scp-row' }, h('span', { className: 'scp-k' }, label), h('span', { className: 'scp-v' }, children))
    }

    function Overview({ state, onRefresh, locale }) {
      const t = (key) => tr(locale, key)
      const stata = state?.stata ?? {}
      const detection = state?.detection ?? {}
      if (!state) return h('div', { className: 'scp-dim' }, t('state.loading'))
      return h(
        'div',
        null,
        h(
          'div',
          { className: 'scp-actions' },
          stata.found ? h(Badge, { kind: 'ok' }, t('overview.found')) : h(Badge, { kind: 'bad' }, t('overview.missing')),
          h('span', { className: 'scp-dim' }, `v${state.version ?? ''}`),
          h('span', { style: { flex: '1' } }),
          h('button', { className: 'scp-btn', onClick: onRefresh }, t('overview.refresh')),
        ),
        h(
          'div',
          { className: 'scp-card' },
          h('h3', null, t('overview.installation')),
          h(Row, { label: t('overview.edition') }, stata.edition ?? '—'),
          h(Row, { label: t('overview.path') }, stata.home ?? '—'),
          h(Row, { label: t('overview.source') }, stata.source ?? '—'),
          stata.exe ? h(Row, { label: 'exe' }, stata.exe) : null,
          stata.hint ? h('div', { className: 'scp-hint' }, h('b', null, `${t('overview.hint')}: `), stata.hint) : null,
        ),
        h(
          'div',
          { className: 'scp-card' },
          h('h3', null, t('overview.engine')),
          h(Row, { label: t('overview.driver') }, state.running ? `${state.driver} · running` : `${state.driver} · idle`),
          h(Row, { label: t('overview.python') }, detection.python ? detection.python.replace(/^.*[\\/]/, '') : '—'),
          detection.available
            ? h(Badge, { kind: 'ok' }, 'pystata ready')
            : h(Badge, { kind: 'muted' }, detection.reason ?? 'not detected'),
          h(Row, { label: 'engines' }, (state.engines ?? []).join(', ')),
        ),
        h(
          'div',
          { className: 'scp-card' },
          h('h3', null, t('overview.guard')),
          h(Row, { label: t('overview.mode') }, state.panel?.mode ?? '—'),
          h(Row, { label: t('overview.cwd') }, state.panel?.cwd ?? '—'),
          h(Row, { label: 'timeout' }, `${state.panel?.timeoutSeconds ?? '—'}s`),
          state.panel?.roots?.length ? h(Row, { label: 'roots' }, state.panel.roots.join(', ')) : null,
        ),
      )
    }

    function Run({ locale, state }) {
      const t = (key) => tr(locale, key)
      const [code, setCode] = useState('sysuse auto, clear\nsummarize price mpg weight\nregress price mpg weight')
      const [timeout, setTimeoutSeconds] = useState(120)
      const [cwd, setCwd] = useState('')
      const [busy, setBusy] = useState(false)
      const [result, setResult] = useState(null)
      const [failure, setFailure] = useState(null)
      const areaRef = useRef(null)

      const execute = useCallback(async () => {
        if (busy) return
        setBusy(true)
        setFailure(null)
        try {
          const payload = await api('/run', {
            method: 'POST',
            body: JSON.stringify({ code, timeout: Number(timeout) || 120, cwd: cwd.trim() || undefined }),
          })
          setResult(payload)
        } catch (error) {
          setFailure(String(error?.message ?? error))
        } finally {
          setBusy(false)
        }
      }, [busy, code, timeout, cwd])

      const stop = useCallback(async () => {
        try {
          await api('/break', { method: 'POST' })
        } catch {
          // Nothing to report: the user asked to stop; failing to ask twice is noise.
        }
      }, [])

      const onKeyDown = (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
          event.preventDefault()
          execute()
        }
      }

      const output = result?.output ?? (result?.error ? '' : '')
      const graphs = (result?.graphs ?? []).filter((g) => g.png)
      return h(
        'div',
        null,
        h(
          'div',
          { className: 'scp-actions' },
          h('button', { className: 'scp-btn', 'data-primary': 'true', onClick: execute, disabled: busy }, busy ? t('run.running') : t('run.execute')),
          h('button', { className: 'scp-btn', onClick: stop, disabled: !busy }, t('run.stop')),
          h('label', { className: 'scp-field' }, t('run.timeout'), h('input', { className: 'scp-input', type: 'number', min: 1, max: 600, value: timeout, onChange: (e) => setTimeoutSeconds(e.target.value), style: { width: '64px' } })),
          h('label', { className: 'scp-field', style: { flex: '1' } }, h('input', { className: 'scp-input', placeholder: state?.panel?.cwd ?? '', value: cwd, onChange: (e) => setCwd(e.target.value), style: { width: '100%' } })),
        ),
        h('textarea', { className: 'scp-code', value: code, onChange: (e) => setCode(e.target.value), onKeyDown, spellCheck: false }),
        h('div', { className: 'scp-dim', style: { margin: '6px 0 10px', fontSize: '11.5px' } }, t('run.hint')),
        busy ? h('div', { className: 'scp-dim' }, t('run.running')) : null,
        failure ? h('div', { className: 'scp-out scp-err' }, failure) : null,
        result
          ? h(
              'div',
              null,
              h('div', { className: 'scp-actions', style: { marginTop: '12px' } },
                result.success ? h(Badge, { kind: 'ok' }, `${t('history.ok')} · r(${result.returnCode})`) : h(Badge, { kind: 'bad' }, `${t('history.failed')} · ${result.code ?? `r(${result.returnCode})`}`),
                h('span', { className: 'scp-dim' }, `${result.elapsedMs ?? 0} ms`),
                h('span', { style: { flex: '1' } }),
                h('button', { className: 'scp-btn', onClick: () => { setResult(null); setFailure(null) } }, t('run.clear')),
              ),
              result.error ? h('div', { className: 'scp-out scp-err', style: { marginBottom: '10px' } }, String(result.error)) : null,
              h('div', { className: 'scp-out', ref: areaRef }, output || t('run.empty')),
              graphs.length
                ? h(
                    'div',
                    { className: 'scp-graphs' },
                    graphs.map((g, i) => h('img', { key: `${g.name ?? 'graph'}-${i}`, src: `${API}/graph?path=${encodeURIComponent(g.png)}`, alt: g.name ?? 'graph' })),
                  )
                : null,
            )
          : null,
      )
    }

    function History({ locale, state }) {
      const t = (key) => tr(locale, key)
      const [rows, setRows] = useState(null)
      const [error, setError] = useState(null)
      const load = useCallback(async () => {
        try {
          const payload = await api(`/history?limit=60${state?.panel?.cwd ? `&cwd=${encodeURIComponent(state.panel.cwd)}` : ''}`)
          setRows((payload.entries ?? []).slice().reverse())
          setError(null)
        } catch (e) {
          setError(String(e?.message ?? e))
        }
      }, [state?.panel?.cwd])
      useEffect(() => {
        load()
      }, [load])
      if (error) return h('div', { className: 'scp-err' }, error)
      if (!rows) return h('div', { className: 'scp-dim' }, t('state.loading'))
      return h(
        'div',
        null,
        h(
          'div',
          { className: 'scp-actions' },
          h('span', { className: 'scp-dim' }, t('history.title')),
          h('span', { style: { flex: '1' } }),
          h('button', { className: 'scp-btn', onClick: load }, t('history.refresh')),
        ),
        rows.length === 0
          ? h('div', { className: 'scp-dim' }, t('history.empty'))
          : h(
              'table',
              { className: 'scp-table' },
              h('thead', null, h('tr', null, ['time', 'tool', 'result', 'ms', 'code'].map((k) => h('th', { key: k }, t(`history.${k}`))))),
              h(
                'tbody',
                null,
                rows.map((row, i) =>
                  h(
                    'tr',
                    { key: `${row.at ?? i}-${i}` },
                    h('td', { className: 'scp-dim scp-mono' }, String(row.at ?? '').replace('T', ' ').slice(0, 19)),
                    h('td', null, row.tool ?? '—'),
                    h('td', null, row.ok ? h(Badge, { kind: 'ok' }, t('history.ok')) : h(Badge, { kind: 'bad' }, t('history.failed'))),
                    h('td', { className: 'scp-dim' }, row.ms == null ? '—' : `${row.ms}`),
                    h('td', { className: 'scp-mono scp-dim' }, String(row.code ?? '').slice(0, 90)),
                  ),
                ),
              ),
            ),
      )
    }

    function About({ locale }) {
      const t = (key) => tr(locale, key)
      return h(
        'div',
        null,
        h(
          'div',
          { className: 'scp-card' },
          h('h3', null, t('about.title')),
          h('div', { style: { lineHeight: 1.7 } }, t('about.body')),
        ),
        h(
          'div',
          { className: 'scp-card' },
          h('h3', null, t('about.tools')),
          h('div', { className: 'scp-tags' }, TOOL_NAMES.map((name) => h('span', { className: 'scp-tag', key: name }, name))),
        ),
        h(
          'div',
          { className: 'scp-card' },
          h('h3', null, t('about.repo')),
          h('a', { className: 'scp-link', href: 'https://github.com/Parado-D/stata-copilot', target: '_blank', rel: 'noreferrer' }, 'github.com/Parado-D/stata-copilot'),
        ),
      )
    }

    function Panel() {
      const locale = currentLocale()
      const t = (key) => tr(locale, key)
      const [tab, setTab] = useState('overview')
      const [state, setState] = useState(null)
      const [error, setError] = useState(null)

      const refresh = useCallback(async () => {
        try {
          setState(await api('/state'))
          setError(null)
        } catch (e) {
          setError(String(e?.message ?? e))
        }
      }, [])

      useEffect(() => {
        refresh()
      }, [refresh])

      const tabs = [
        ['overview', 'tab.overview'],
        ['run', 'tab.run'],
        ['history', 'tab.history'],
        ['about', 'tab.about'],
      ]

      return h(
        'div',
        { className: 'scp-root' },
        h('style', null, CSS),
        h(
          'div',
          { className: 'scp-head' },
          h('span', { className: 'scp-title' }, t('panel.title')),
          h('span', { className: 'scp-sub' }, t('panel.subtitle')),
        ),
        h(
          'div',
          { className: 'scp-tabs' },
          tabs.map(([id, key]) => h('button', { key: id, className: 'scp-tab', 'data-active': String(tab === id), onClick: () => setTab(id) }, t(key))),
        ),
        h(
          'div',
          { className: 'scp-body' },
          error ? h('div', { className: 'scp-out scp-err' }, `${t('state.error')}: ${error}`) : null,
          tab === 'overview' ? h(Overview, { state, onRefresh: refresh, locale }) : null,
          tab === 'run' ? h(Run, { locale, state }) : null,
          tab === 'history' ? h(History, { locale, state }) : null,
          tab === 'about' ? h(About, { locale }) : null,
        ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        try {
          const localeService = ctx.get('locale')
          localeService?.register?.(NS, 'zh', DICT.zh)
          localeService?.register?.(NS, 'en', DICT.en)
        } catch {
          // Re-applying after a hot reload registers the same namespace twice;
          // the panel works without the locale table, so never fail the mount.
        }

        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: NS,
              order: 26,
              label: () => tr(currentLocale(), 'panel.label'),
            },
            Icon,
          ),
        )
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: NS }, Panel))
      },
    }
  },
})
