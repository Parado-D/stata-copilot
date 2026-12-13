# stata-copilot

[![ci](https://github.com/Parado-D/stata-copilot/actions/workflows/ci.yml/badge.svg)](https://github.com/Parado-D/stata-copilot/actions/workflows/ci.yml)

**English** · [中文说明](README.zh-CN.md)

**An MCP server and skill pack that turn a coding agent into a disciplined Stata analyst.**
**让 AI 像研究助理那样跑 Stata：结果读成数字，危险命令碰不到，每一步都留得下。**

Agents can already type `regress y x` into a terminal. What they cannot do is read Stata's
transcript reliably, tell a coefficient from a footnote, keep their hands off `erase`, or leave
behind a run record you could put in a replication package. `stata-copilot` closes that gap:

| | |
|---|---|
| **Structured results** | `stata_model` returns `{name, b, se, t, p}` per term and `{n, r2, F, df_r}` — not a table to squint at. `stata_results` turns `r()` / `e()` macros into JSON. |
| **Safety rails** | Shell escapes, `erase`, and (in `readonly`) every disk write are refused before they reach Stata. A working directory allow-list keeps runs inside the project. |
| **Reproducibility trail** | Every run is appended to `<cwd>/.stata-copilot/runs.jsonl` with command, cwd, return code, duration and graph count. `stata_history` reads it back. |
| **Zero dependencies** | The server is ~600 lines of plain Node (≥18) speaking JSON-RPC over stdio. No `npm install`, no supply chain. |

## Requirements

- **Stata** 17 or 18 (MP/SE/BE), licensed. Stata ships its own embedded engine — `pystata` and
  `mp-64.dll` — and that is what this server loads by default.
- **Python 3** that can import `pystata` (the interpreter bundled with Stata or with DeepSeek
  Harness works; `python` on `PATH` is used when nothing else is configured).
- **Node.js ≥ 18.17** (only to run the server; Stata work happens in Stata).

Nothing else. There is no second service to start: `--driver auto` (the default) finds Stata and
`pystata`, then runs Stata inside a child process of this server, with `break` wired to the
shared library's `StataSO_SetBreak`. The installation is found automatically (registry, then the
usual folders); if yours is somewhere unusual, one flag or one environment variable fixes it —
see [When Stata lives somewhere else](#when-stata-lives-somewhere-else).

If your machine already runs a `stata-ai-skill` HTTP service, `--driver http` still drives it
(`--endpoint http://127.0.0.1:19522`); that path is optional and never required.

## Install

### DeepSeek Harness: install the bundle, no config file

The package doubles as a DSH carrier bundle (`dsh.bundle.patch` in `package.json`), so it mounts
its own MCP row instead of asking you to edit a JSON file:

1. **Settings → Plugins → install from source**, paste `https://github.com/Parado-D/stata-copilot`.
2. Start a new session. The server's tools appear as `mcp__stata__stata_status`,
   `mcp__stata__stata_run`, …, `mcp__stata__stata_job_submit`. No Host restart is involved —
   MCP entries are read when a session is created.

Or from a shell, with a local checkout:

```bash
dsh plugin --profile <profile> add file:/path/to/stata-copilot   # copy
dsh plugin --profile <profile> add link:/path/to/stata-copilot   # junction, live edits
```

The mount lives in [`cordis.patch.yml`](cordis.patch.yml). Two details worth knowing:

- The row starts the server with **the DSH executable itself plus `ELECTRON_RUN_AS_NODE=1`**, so a
  standalone `node` is not required on `PATH`; on a source checkout `process.execPath` is `node`
  and the variable is inert.
- `failOnStartupError: false` and a `reconnect` block mean a missing Stata (or a stopped HTTP
  service, if you chose that driver) degrades to "tool unavailable", never to a profile that will
  not boot.

**The repository is public**, so the Git URL above installs anonymously — verified: `pnpm add
https://github.com/Parado-D/stata-copilot` resolves and installs `stata-copilot@0.3.0` in about
3 s, and the installed copy boots the MCP server from the bundled patch. If you are installing a
fork you keep private, pnpm's clone has no credentials and returns 404; install that one from a
local path (`file:` / `link:`) instead.

To tune the mount, override the row from your profile's own patch layer instead of editing the
package:

```yaml
- id: stata-copilot-mcp
  config:
    cwd: 'D:\papers\my-study'          # default: your home directory
    env:
      STATA_COPILOT_MODE: readonly     # open | guarded | readonly
      STATA_COPILOT_ROOTS: 'D:\papers'
```

### 1. Get the code

```bash
git clone https://github.com/Parado-D/stata-copilot.git
cd stata-copilot
npm link        # optional: puts `stata-copilot` on PATH; there is nothing to install
```

There are no dependencies, so there is no `npm install` step and nothing to audit. Node ≥ 18.17 is
enough. (Publishing to npm is on the roadmap; until then the git URL is the install source.)

### 2. Register it with your MCP client

**Claude Code** (`.mcp.json` in the project root):

```json
{
  "mcpServers": {
    "stata": {
      "command": "node",
      "args": ["C:/tools/stata-copilot/bin/stata-copilot.mjs", "--mode", "guarded", "--root", "."]
    }
  }
}
```

**Cursor / Windsurf / Claude Desktop** (`mcpServers` block of the client config) — same entry.

**DeepSeek Harness** — use the bundle at the top of this section; nothing is hand-wired. If you
prefer the file-overlay route, [`examples/dsh.cordis.yml`](examples/dsh.cordis.yml) is the same
row as a standalone `--patch` file. Any Cordis client can also run the server directly:

```bash
node bin/stata-copilot.mjs --endpoint http://127.0.0.1:19522 --mode guarded --root ~/projects/paper
```

**Codex / other agents** — MCP over stdio is the whole contract:

```bash
stata-copilot --mode guarded    # after npm link; speaks JSON-RPC on stdin/stdout
```

Copy-paste versions of both configs are in [`examples/`](examples/): `mcp-config.json` for the
`mcpServers` clients and `dsh.cordis.yml` for DeepSeek Harness (`dsh web --patch ...`).

### 3. Prove it works, with or without an agent

`examples/real-analysis/run.mjs` is a minimal MCP client — the same protocol an agent host
speaks. It runs a complete analysis on Stata's `auto` data (profile → summarize → regress →
robust regress → graph → ledger) and writes `report.md`, `estimates.json` and a PNG:

```bash
node examples/real-analysis/run.mjs          # loads Stata itself (auto driver)
```

If that command prints coefficients and writes the report, the server half is fine and any
remaining problem is in the client wiring.

[`examples/paper/`](examples/paper/) is the longer version: a study split into numbered do-files
(`10-import` → `20-clean` → `30-describe` → `40-model` → `50-figures`), each one logged and
rerunnable on its own, producing tables, figures and `output/REPORT.md`:

```bash
node examples/paper/run.mjs        # chapters through the MCP server
```

The same five files also run in a plain Stata session (`do analysis/run-all.do`), which is the
point: the agent layer must not be the only way to reproduce the paper.

## One way to run Stata, and a fallback

The server loads Stata itself. There is no second product to install and no service to keep
running: `--driver auto` (the default) finds the Stata installation and a Python that can import
`pystata`, then keeps a Stata session alive in a child process of this server.

| | `auto` (default) / `pystata` | `--driver http` (optional) |
|---|---|---|
| Stata runs in | a Python child that this package starts | an existing `stata-ai-skill` service on `127.0.0.1:19522` |
| Extra software | Python 3 + the `pystata` that ships with Stata | that service |
| `stata_break` | `StataSO_SetBreak` on `mp-64.dll` | HTTP `POST /break` |
| Install | this package only | two packages |

### Standalone mode: Stata inside the server

Stata 17+ ships an official embedded engine: `<Stata home>/utilities/pystata` plus `mp-64.dll`.
The engine loads it in a long-lived child process, so the session (loaded data, `estimates`,
macros) survives between tool calls:

```bash
node bin/stata-copilot.mjs --driver pystata --stata-home "D:/" --python "C:/Python312/python.exe"
```

`--stata-home` and `--python` are optional — `auto` discovers them — but naming them removes the
guesswork:

```bash
set STATA_COPILOT_STATA_HOME=D:\
set STATA_COPILOT_PYTHON=C:\Python312\python.exe
```

- `--stata-home` is the folder holding `mp-64.dll` (`D:/` in the example). The bridge adds
  `<home>/utilities` to `PYTHONPATH` itself, so `import pystata` resolves without setup.
- `--stata-exe` is `StataMP-64.exe` (or `StataSE-64.exe`). Only background jobs need it — they
  start a real batch process — but it is discovered from the same answer as the home, so normally
  you set neither.
- `stata_break` is real in this mode: the bridge calls the DLL's `StataSO_SetBreak` from its stdin
  thread while Stata is still inside the previous command. A `while 1 { }` loop stops in about
  three seconds and the session stays usable.
- No HTTP hop means no 300-second artificial ceiling; each call carries its own timeout, and
  background jobs (`stata_job_*`) keep working — they spawn a separate batch process either way.
- Graphs are files in this mode. Write `graph export "output/fig1.png", replace width(1200)` and
  pass the path to `stata_graphs`; the engine does not capture the picture for you. The first
  export in a fresh process spends about a minute building Stata's graphics subsystem, and the
  ones after it take under a second.

### When Stata lives somewhere else

Discovery looks at `--stata-home`/`--stata-exe`, then the environment, then the Windows registry
(Stata registers `Stata18Do\shell\open\command` when it installs), then the usual folders
(`C:/Program Files/Stata*`, `C:/Stata*`, and the root of each drive). A custom install such as
`E:\Apps\Stata18` is the case that needs one line:

```bash
node bin/stata-copilot.mjs --doctor            # says what was found, and what to set if nothing was
node bin/stata-copilot.mjs --stata-home "E:/Apps/Stata18"
```

`--doctor` reports `stata.home`, `stata.exe`, `stata.edition` and where each answer came from
(`source`), plus a `hint` naming both settings when discovery came up empty. The edition is read
from the library that exists (`mp-64.dll`, `se-64.dll`, `be-64.dll`), so a Stata/SE install loads
as SE instead of failing on a missing MP library.

Verified on Windows with Stata 18 MP: `node test/pystata.mjs` runs 13 live assertions (licence,
`sysuse`, coefficients identical to the HTTP engine, `r(111)` preserved, busy state, break, session
survives the break).

## Tools

| Tool | What it is for |
|---|---|
| `stata_status` | Is Stata reachable, which installation, is a command running, what policy is active. |
| `stata_run` | Run a block of commands; returns `success`, `returnCode`, transcript, graphs, policy warnings. |
| `stata_run_do` | Run an existing `.do` file as a file (`do "..."`); `cwd` defaults to its folder. Add `background:true` to get a job id instead of waiting. |
| `stata_results` | `r()`, `e()`, `s()` macros as JSON. |
| `stata_profile_data` | Dataset header plus per-variable type, format, label and missing count. |
| `stata_model` | One estimation command in, a coefficient table and fit statistics out: b, se, t/z, p, 95% interval, omitted terms. |
| `stata_lint` | Static review of Stata code for constructs that run without an error and do the wrong thing. Never executes anything. |
| `stata_signature` | `datasignature` fingerprint of the loaded data, to prove whether a command changed it. |
| `stata_graphs` | The PNG a run exported, attached as an image the model can actually see. |
| `stata_break` | Interrupt a runaway command, then confirm `busy: false`. |
| `stata_history` | The run ledger. |
| `stata_job_submit` | Run a `.do` file in its own Stata process; returns immediately. |
| `stata_job_status` | Job state, elapsed time, return code, first Stata error, log tail. |
| `stata_job_log` | The log the job is writing right now. |
| `stata_job_kill` | Stop a job and keep the log so far. |
| `stata_job_list` | Jobs recorded under a working directory, newest first. |
| `stata_lessons` | Search this project's lesson library (problem → cause → working snippet) before writing tricky Stata; `drafts:true` turns a ledger failure→success pair into a lesson draft; `promotions:true` lists catalogue proposals awaiting a decision. |
| `stata_lesson_add` | Record one lesson right after fixing something non-obvious, so the next run finds it. |
| `stata_lesson_promote` | Propose a lesson for the shared catalogue, or approve/reject a proposal. Proposing returns a readable diff against what the catalogue says now; approval writes `~/.stata-copilot/catalog.json` (live everywhere) or renders the patch block that ships with the next release. |

## Lessons and diagnosis

Every failed run comes back with a `diagnosis`: the return code named, the usual
mechanism, and two or three moves that actually fix it — plus `errorCode` for
programs to branch on. An unmapped code says so instead of guessing.

```text
> stata_run { code: "merge 1:1 id using wave2.dta" }
  success false · r(109)
  diagnosis: type mismatch — id is str on one side, numeric on the other
    1. describe the variables involved; destring, replace converts numeric-looking strings
    2. make both merge keys the same type before merging
```

Lessons are the part that accumulates. `stata_lessons` searches
`<project>/.stata-copilot/lessons.json` (with a readable `LESSONS.md` mirror),
ranked by field-weighted keyword overlap — Chinese bigrams included — and
`stata_lesson_add` writes one in a single call. The search counts a hit as a
reuse, so a lesson that keeps helping is visible as such, and a lesson nobody
reads stops outranking better ones.

The loop the two tools close: run → fail → the diagnosis says what kind of
failure it is → fix → write down *why*, which the diagnosis cannot know →
the next session searches first and does not repeat it. `drafts: true` mines the
run ledger for do-files that failed and later succeeded, so the reminder to write
something down appears exactly where a lesson exists.

### Promoting a lesson into the catalogue

The catalogue is shared by everyone and ships inside the package; a lesson is one
project's note. Moving one to the other is a decision, so it is a review rather
than a sync:

```text
> stata_lesson_promote { lesson: "l-m4x1-ab2c", scope: "user" }
  pending p-mwz1ti0g-c8a1 · evidence: ledger-verified
  r(111) — changed
    would replace the current entry
    title
      - variable not found (or no variables defined)
      + price2 does not exist on auto after sysuse
    cause: unchanged — the variable you named does not exist
    fixes
      = summarize, tab, codebook
      + stata_profile_data

> stata_lesson_promote { proposal: "p-mwz1ti0g-c8a1", decision: "approve", note: "reproduced twice" }
  written: user tier · ~/.stata-copilot/catalog.json · code 111
```

The review is that diff, not the entry. A reader cannot judge `{title, cause,
fixes}` in the abstract — the question is always "different from what?" — so the
diff is taken against the catalogue as this machine reads it (user tier over
builtin), field by field, with `fixes` compared as a set: reordering a fix is not
a change, rewording one is. A code with no entry diffs as `new`; a proposal that
changes nothing says so (`no change` — approving only re-stamps it with a date
and a note). The same block is written next to the proposal in
`.stata-copilot/PROMOTIONS.md`, so a maintainer reading files rather than talking
to the server sees the diff too.

Three tiers, and the difference is who can change each one:

| tier | file | covers | how it changes |
|---|---|---|---|
| project | `<project>/.stata-copilot/lessons.json` | this project | the agent, with `stata_lesson_add` |
| user | `~/.stata-copilot/catalog.json` | every project on this machine | only by `approve` |
| builtin | `src/errors-catalog.mjs` | everyone | a release |

An approval in the user tier is live immediately: the next failed run in any
project reads it, and it overrides the builtin entry for the same code, because
you are the one who saw that Stata version fail. The builtin tier cannot be
written at runtime (it is code inside the package), so an approved
`scope: "upstream"` proposal renders a pasteable block in
`.stata-copilot/PROMOTIONS.md` and needs a release to reach other people.

`propose` never writes a catalogue — only `approve` does, with a time and a note.
Evidence decides how far a proposal can travel: it is ledger-verified when the
run ledger holds a failure with that code and a later success. An unverified one
can still be approved for your own machine, but not for the packaged catalogue.
`reject` records the refusal so a future run does not propose it again.

## A session

```text
> stata_status
  running · Stata 18 MP · D:\StataMP-64.exe · busy false · mode guarded

> stata_profile_data { dataset: "auto" }
  74 obs · 12 vars · make (str18) "Make and model" · price (int) 0 missing …

> stata_model { command: "regress price mpg weight" }
  mpg    b=-49.512   se=86.156   t=-0.575   p=0.567   [ -221.30,  122.28 ]
  weight b=  1.747   se= 0.641   t= 2.723   p=0.008   [    0.47,    3.03 ]
  _cons  b=1946.069  se=3597.05  t= 0.541   p=0.590   [ -5226.1,  9118.2 ]
  fit: n=74  r2=0.293  F=14.74  crit=1.99394  omitted=[]

> stata_run { code: "scatter price mpg\ngraph export \"output/fit.png\", replace width(1200)" }
  success · 1 graph → output/fit.png

> stata_graphs
  [image]
```

## Long analyses

The local service embeds the Stata engine inside its own process, so **one command runs at a time**:
while a command is executing, every other call is answered with
`409 Stata is busy executing another command`, and a call that outlives the service's own limit
comes back without a return code at all. A twenty-minute imputation therefore cannot be driven
through `stata_run`, however the timeout is set.

`stata_job_submit` sidesteps that by not using the HTTP session: it starts
`StataMP-64.exe /e /q do <file>` as a separate OS process, copies the do-file to an ASCII name
first, and returns a job id. The interactive session stays free, there is no per-call ceiling
(default 30 minutes, `--job-timeout`), and the transcript lands in a log file you can read while
the job runs.

```text
> stata_job_submit { file: "analysis/40-impute.do", label: "ice imputation" }
  j-m3x9k1-4f2a · running · pid 9184 · log analysis/__job-j-m3x9k1-4f2a.log

> stata_job_status { jobId: "j-m3x9k1-4f2a" }
  running · 420s elapsed

> stata_job_log { jobId: "j-m3x9k1-4f2a", tail: 4000 }
  Imputing [Perfect prediction detected: using augmlogit to impute moccu; ...
```

A job's state comes from its log, not from the exit code: batch Stata exits `0` even when the
do-file aborts, so `stata_job_status` reports `failed` plus the first `r(NNN);`, the offending
command, and its message. Records live in `<cwd>/.stata-copilot/jobs/`, so `stata_job_list` still
finds a job after the server restarts.

One Windows detail is handled for you: launching a second Stata makes the embedded engine reset the
next connection it accepts (one `ECONNRESET`, then normal). `stata_job_submit` waits for the service
to answer again before returning, so the calls you make right after a submit do not race that
hiccup. `node examples/jobs.mjs` shows the whole flow — submit, an interactive call that still gets
through in ~60 ms, live progress, the verdict, a kill, and the listing.

## Catching the mistakes Stata does not report

Stata is quiet about the worst errors. These are all *valid* programs that run to
completion and produce a different result from the one intended — the kind an
agent will happily summarise into a report:

| Construct | What actually happens |
|---|---|
| `if foreign { ... }` | the `if` **command** tests observation 1 only; it is not a loop over rows |
| `gen gap = price - price[_n-1]` with no `sort` first | `_n` follows whatever order the data happen to be in |
| `gen w = exp(educ)` twice | `r(110) variable w already defined` — this is how a published replication package stops at line 4735 |
| ``display "`cutoff'"`` in a file that never defines it | the macro expands to an empty string, the command still runs |
| `missing(a b c)` | `missing()` wants a comma-separated expression list, not a varlist: it silently tests only `a` |
| `l` meaning `length` | with variable abbreviation on, an unknown name can resolve to another loaded variable |

Two layers answer this. The session starts with `set varabbrev off`, so a name
Stata cannot resolve is an error instead of a different variable. And
`stata_lint` reads the code before Stata sees it:

```text
> stata_lint { file: "analysis/40-model.do" }
  1 error(s), 2 warning(s), 1 note(s)
  line 118  error    gen-redefine    `gen wvs` is already defined by line 96; Stata stops with r(110)
  line  44  warning  if-command      `if foreign` tests observation 1 only, not every observation
  line  12  warning  sort-order      `_n`-dependent code runs on whatever order the data are in
  line   1  info     no-varabbrev-guard  this do-file estimates models but never turns abbreviation off
```

`stata_lint` never executes anything, so it is safe in `readonly` mode and cheap
enough to run on every draft. Errors mean "Stata will abort"; warnings mean "this
runs and is probably wrong"; the caller decides whether that is acceptable.

For the data itself there is `stata_signature` — and `verify: true` on
`stata_run`/`stata_run_do` does the same thing around one call:

```text
> stata_run { code: "replace mpg = mpg + 1", verify: true }
  data.before  { observations: 74, dataHashA: 2537987732, sortedby: null }
  data.after   { observations: 74, dataHashA: 3092844121, sortedby: null }
  data.changed true
```

That turns "the cleaning step only recoded labels" from a claim into a
fingerprint you can quote. Two fingerprints that match mean the data really did
not change; `sortOrderChanged` covers the case where the values are identical but
`_n` now means something else.

## Safety model

Three modes, selected with `--mode` / `STATA_COPILOT_MODE`:

- **`guarded`** (default) — refuses `!`, `shell`, `winexec`, `erase`, `rmdir`; warns on `clear all`.
- **`readonly`** — additionally refuses `save`, `export`, `outreg2`, `esttab`, `log`, `putexcel`,
  `file`, `mkdir`, `copy`, `do` — anything that can write to disk. Use it when an agent is only
  supposed to read and report.
- **`open`** — no checks. The active mode is printed in every result, and a call can only
  *tighten* the session mode, never loosen it.

Working-directory allow-list: `--root` (repeatable) or `STATA_COPILOT_ROOTS` (path-separator
separated). With roots configured, a run whose `cwd` falls outside them is refused. Without roots
the server trusts the caller and says so in `stata_status`.

## How the do-files are commented

A do-file is read twice: by Stata, and by the coauthor deciding whether to believe it. The second
reader is who the comments are for, so the convention is enforced, not suggested —
`test/contracts.mjs` fails when a file breaks it, and `skills/stata-analysis/SKILL.md` states it as a
rule. `examples/paper/analysis/*.do` is the reference; the skeleton is
`skills/stata-analysis/templates/do-file-template.do`.

```stata
* =============================================================================
* 20-clean.do — 变量构造 / Derived variables
*
* 目的   只在这里生成新变量：每个变量一行注释，写清它是什么、为什么这样构造。
* 产出   output/auto-clean.dta；output/logs/20-clean.log。
* 文献依据
*   Wooldridge (2020) Introductory Econometrics, ch. 2 — 右偏的价格取对数是
*   为了把「百分比变化」读成系数，而不是为了显著性。
* 运行   依赖 10-import.do；可单独 `do 20-clean.do`。
* =============================================================================

**# 2.0 千磅 / Weight in 1000 lbs
* 目的：weight 以磅计，系数小到小数点后三位才看得见；换成千磅后系数是
*       「每多一千磅贵多少美元」，表 2 与图 4 的刻度都更好读。
* 文献依据：单位变换不改变拟合，只改变系数的量纲（Wooldridge 2020, ch. 2）。
gen w1000 = weight / 1000
label variable w1000 "Weight (1000 lbs)"
```

The six rules:

1. **Header, four fields** — 目的 (what and why here), 产出 (exact files), 文献依据 (source *and* why
   it applies), 运行 (prerequisites).
2. **Chapter headings** `**# N.N 标题`, starting at `1.0` in each file and running in order
   (`1.0`, `1.1`, `1.2`, `2.0` …); one chapter = one decision, and the chapter's 目的 is the first
   line under the heading.
3. **Every generated variable** gets a purpose line and a `label variable` — the label is what a
   published table prints.
4. **Comments describe intent, never syntax.** If a line needs a comment to explain *what* it does,
   rewrite the line.
5. **No commented-out code** — it rots, and it hides which branch actually ran.
6. **The literature basis is checked, not remembered.** If a step rests on a measurement convention,
   name the source; if there is none, say `* 文献依据：无先例，按 <reason> 自行设定` instead of
   inventing a citation.

## Repro trail

Each `stata_run` / `stata_run_do` / `stata_model` appends one JSON line:

```json
{"at":"2026-11-27T00:41:12.480Z","tool":"stata_model","ok":true,"returnCode":0,"ms":412,
 "cwd":"D:/paper","code":"regress price mpg weight"}
```

Disable with `--no-ledger`. The ledger is a convenience for building a replication appendix, not a
substitute for the `.do` files themselves — keep those under version control.

## Skills

`skills/stata-analysis/SKILL.md` is the workflow that sits on top: plan → profile → estimate →
table → figure → audit. Drop the folder into your client's skills directory (`.claude/skills/`,
`.agents/skills/`, or the DSH skill path) and the agent follows it when the user asks for an
analysis rather than a one-off command.

## Web panel (DeepSeek Harness)

The bundle mounts a second surface besides the MCP tools: a **Stata panel** in the Harness web
UI — a sidebar entry and a main pane where a person runs code against the same session the agent
uses, sees the coefficients as b/se/t/p, and reads the same ledger.

```
sidebar「Stata」→ 概览 / 运行 / 历史 / 关于
GET  /stata-copilot/api/state     session, Stata build, driver, policy, cwd
POST /stata-copilot/api/run       {"code", "cwd", "timeout"}  → output, estimates, ms
POST /stata-copilot/api/break     interrupt the running command
GET  /stata-copilot/api/graph     a PNG produced by the last run
GET  /stata-copilot/api/history   the ledger rows of one project
```

Install it with the bundle (`dsh plugin add …`); `cordis.patch.yml` mounts two rows:

| row | specifier | what it does |
|---|---|---|
| `stata-copilot` | the bare package name | host routes + the browser bundle |
| `stata-copilot-mcp` | `@deepseek-ai/dsh-mcp-client` | the 18 MCP tools for the agent |

The first row must keep the **bare** specifier: the client-module scanner attaches a package's
browser half only to the loader row whose specifier is exactly the package name, never to a
subpath export such as `stata-copilot/panel`. That is why `main` points at the plugin
(`panel/index.js`) and the MCP server is reached through `bin/`.

The panel and the agent share one engine and one policy mode, so a `guarded` session refuses
`erase` / `!` / `shell` in both places. A machine without Stata still gets the panel; it reports
where Stata was looked for instead of failing to boot.

## Configuration

| Flag | Env | Default |
|---|---|---|
| `--endpoint` | `STATA_COPILOT_ENDPOINT` | `http://127.0.0.1:19522` |
| `--driver` | `STATA_COPILOT_DRIVER` | `auto`; picks `pystata` when Stata and Python are found, else `http` |
| `--stata-home` | `STATA_COPILOT_STATA_HOME` | auto-detected; the folder holding `mp-64.dll` (`D:/`) |
| `--stata-exe` | `STATA_COPILOT_STATA_EXE` | auto-detected; `StataMP-64.exe` (background jobs only) |
| `--python` | `STATA_COPILOT_PYTHON` | `python` on PATH (must import `pystata`) |
| `--edition` | `STATA_COPILOT_EDITION` | auto-detected from the library present (`mp`/`se`/`be`) |
| `--mode` | `STATA_COPILOT_MODE` | `guarded` |
| `--root` | `STATA_COPILOT_ROOTS` | none (no cwd restriction) |
| `--timeout` | `STATA_COPILOT_TIMEOUT` | `120` s per call |
| `--max-output` | `STATA_COPILOT_MAX_OUTPUT` | `20000` chars of transcript |
| `--no-ledger` | `STATA_COPILOT_NO_LEDGER` | ledger on |
| `--log-level` | `STATA_COPILOT_LOG` | `info` (stderr only) |
| `--job-timeout` | `STATA_COPILOT_JOB_TIMEOUT` | `1800` s per background job |

Flags also accept `--flag=value`. Unknown flags are refused rather than ignored, and every option
in this table is generated into `--help` from the same declaration (`src/config.mjs`).

When the driver never becomes ready, the cause is usually the interpreter, not Stata. A conda
install whose `numpy` was upgraded past the ABI its compiled dependencies (numba, bottleneck) were
built against fails inside `import pandas`, which `pystata` touches on the first command. Point
`--python` at a clean Python 3 and the bridge starts in about two seconds:

```bash
STATA_COPILOT_PYTHON=/path/to/python node bin/stata-copilot.mjs --doctor
```

### Is my installation working?

```bash
node bin/stata-copilot.mjs --doctor
```

prints one JSON object — config, engine reachability, the Stata build the service found, licence
state, and the tool inventory — and exits non-zero if the service is unreachable. Paste that output
into a bug report; it answers most "it does not work" questions without a round trip.

## Code map

```
bin/stata-copilot.mjs   entry: config → engine → registry → serve (and --doctor)
src/server.mjs          JSON-RPC over stdio; the protocol only, no Stata knowledge
src/tools/*.mjs         one file per tool; {name, title, description, inputSchema, handler}
src/tools/index.mjs     registry: definition checks, argument validation, dispatch
src/session.mjs         gate → execute → truncate → ledger; the run contract lives here once
src/errors-catalog.mjs  r(code) → mechanism + the moves that fix it; attached to every failed run
src/lessons.mjs         the project lesson store: lessons.json + LESSONS.md, weighted bilingual search
src/promote.mjs         the promotion channel: user catalogue, merged catalogue, proposals + review
src/jobs.mjs            background jobs: spawn Stata in batch mode, poll, kill, finalise from the log
src/policy.mjs          safety rules as data (RULES/WARNINGS), modes, cwd allow-list
src/engines/http.mjs    HTTP adapter for the local service; src/engines/index.mjs registers drivers
src/engines/pystata.mjs standalone engine: spawns the Python bridge, maps JSON lines to the contract
bridge/stata_bridge.py  loads mp-64.dll via pystata; reader thread answers break, worker thread runs
src/parsers/*.mjs       transcripts → numbers (macros, model, profile, distributions, errors)
src/lib/*.mjs           text/image content helpers, schema validation
src/config.mjs          flags + env + --help, all from one table
src/errors.mjs          frozen error codes and the MCP error result shape
cordis.patch.yml        DSH carrier bundle: the panel row (bare specifier) + the MCP client row
panel/index.js          web panel host half: /stata-copilot/api/{state,run,break,graph,history}
client.js               web panel browser half: a hand-written lazy-CJS bundle, no build step
examples/paper/         numbered chapters (import → clean → describe → model → figures) + driver
examples/jobs.mjs       the client view of a background job: submit, poll, log, kill, list
```

Each layer has one job and one reason to change. Adding a tool touches two files; adding an engine
touches three; neither requires editing the protocol. See `docs/EXTENDING.md` for the recipes.

## Development

```bash
npm test                  # contracts (58) + offline (50) + panel (22) — no Stata needed
npm run test:contracts    # structural checks only: module graph, tool definitions, config
npm run test:stata        # live Stata session over HTTP, 48 assertions
npm run test:pystata      # live standalone engine, 13 assertions (needs --stata-home + python)
npm run demo:paper        # the chaptered study, end to end, on the live session
npm run demo:jobs         # background jobs: submit, watch, kill, list
npm run check             # syntax + contracts, what pre-commit runs
```

`npm test` is the CI gate: every module must import, every tool definition must validate, every
config flag must appear in `--help`, the registry must still reject bad arguments, and the parsers,
policy rules and JSON-RPC framing must all pass against recorded transcripts and a stub engine.
`npm run test:stata` is the contract that matters: protocol handshake, tool inventory, real
regression coefficients matched against Stata's own output, policy refusal, image attachment,
ledger, and a background job that is submitted, polled, classified as failed from its log, and
killed.


## Roadmap

- [x] `pystata` engine adapter — the session runs inside this server, no external service.
- [ ] `stata_table` — build an `esttab` table from a list of named estimates, returned as CSV + Markdown.
- [ ] Panel / IV diagnostics: warn when an `xtset` variable is missing, or when a model is fitted
      without `vce(cluster ...)` on clustered data.
- [ ] Mac / Linux verification in CI (Stata is licensed per machine, so CI runs the parser and
      protocol tests against recorded transcripts).

## Acknowledgements

The engine contract (`/status`, `/execute`, `/break`, graph capture) comes from
[stata-ai-skill](https://github.com/ZihaoVistonWang/Stata-AI-Skill), which manages the native Stata
session. This project is the agent-facing layer: structure, safety, ledger, and skills.

The standalone engine uses Stata's own embedded interface: `pystata` and `mp-64.dll` ship with
Stata and are the property of StataCorp; this project only calls them, through the documented
`pystata` API and — for `break` alone — the `StataSO_SetBreak` export of the shared library. It is
an alternative to the `http` engine, not a replacement for a Stata licence: running it still
requires an installed, licensed Stata. See `NOTICE` for the full attribution list.

## 中文速用

```json
{
  "mcpServers": {
    "stata": { "command": "node", "args": ["C:/tools/stata-copilot/bin/stata-copilot.mjs"] }
  }
}
```

- 先 `stata_status` 看会话是否就绪；`stata_profile_data` 摸清变量与缺失。
- 回归用 `stata_model`，直接拿 b/se/t/p 与 n/r2，不必从日志里抠表。
- 出图后 `stata_graphs` 取回 PNG；代理模型真的「看」得到图。
- 每次运行都写进 `<cwd>/.stata-copilot/runs.jsonl`，`stata_history` 可回读。
- 默认 `guarded` 模式会拒绝 `!`、`shell`、`erase`；只读审查用 `--mode readonly`。
- **跑得久（插补、bootstrap、上千次循环）不要硬塞进 `stata_run`**：服务是单线程，忙时会回 409，单次还有上限。用 `stata_job_submit` 起独立进程，`stata_job_status` 轮询、`stata_job_log` 看进度、`stata_job_kill` 随时停。

## License

MIT
