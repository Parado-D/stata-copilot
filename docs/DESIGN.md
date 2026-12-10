# 设计文档：stata-copilot

> 目标不是"让 AI 能跑 Stata 命令"，而是**让 AI 做成一份经得起复现审查的 Stata 分析**。
> 这两件事的区别，决定了整个架构。

---

## 1. 问题定义

参考仓库 [pedrohcgs/claude-code-my-workflow](https://github.com/pedrohcgs/claude-code-my-workflow)
值得学的地方不是它的技能数量（50+），而是它把"科研代理"拆成了三层可验证的东西：**执行层**
（编号 do 文件 + 日志 + 产物）、**判据层**（质量门、verification ladder、external oracle）、
**记忆层**（`quality_reports/`、`[LEARN]` 纠错记录）。它的 `stata-replication` 技能把执行交给
`stata-mcp`，自己只负责流程与产物规范——这就是正确的分工。

所以本项目的定位是：**补上"Stata 执行"这一层的上半部分**——不是再造一个 MCP 壳，而是让
执行层产出**结构化、可判据、可追溯**的东西，再把流程写成技能。

### 现有赛道的空位

| 项目 | 强项 | 没解决的 |
|---|---|---|
| SepineTam/mcp-for-stata (285★) | safety-first、Python 生态 | 结果仍是日志文本，无可复现轨迹，无技能层 |
| tmonk/mcp-stata (92★) | 轻量，`r()/e()` 与图 | 面向"看一眼"，无分析工作流、无政策护栏 |
| haoyu-haoyu/stata-ai-fusion (45★) | MCP + Skill + VS Code 扩展 | 绑定 VS Code；技能偏"会用命令"而非"会做研究" |
| Stata-AI-Skill (本机已装) | 原生会话、许可证、图捕获、HTTP 稳定接口 | 只到执行层，工具面是通用 `{code}`，无结构、无护栏、无台账 |

**结论**：MCP 执行器已经拥挤，**结构化结果 + 护栏 + 台账 + 跨客户端技能**这个组合仍是空的。

---

## 2. 设计原则（每条都对应一个真实失败模式）

1. **工具返回结构，不返回转录。**
   代理读 `regress` 表格出错的方式太多：把 `t` 当 `z`、把星号当显著性、把 `_cons` 漏掉。
   `stata_model` 直接把 `e(b)`/`e(V)` 通过 Mata 读出来，返回 `{name, b, se, t, p}` 与
   `{n, r2, F, df_r}`；转录仍在结果里（调试需要），但**契约是字段**。

2. **不让一句 `!` 逃出沙箱。**
   代理在 Stata 里能做的事，包括 `! del /q *`。策略在**发送前**拦：`guarded` 拒 shell 与删除，
   `readonly` 拒一切写盘命令；调用方只能收紧、不能放宽会话模式。策略判定结果随每次运行返回，
   代理知道"为什么被拦"，而不是收到一个神秘错误。

3. **每次运行留一行证据。**
   论文附录要的不是聊天记录。`<cwd>/.stata-copilot/runs.jsonl` 记录时间、工具、命令、cwd、
   返回码、耗时、图数量。这是**可复现轨迹的最小形式**，也是后面接 `esttab` 出表、
   生成 replication package 的锚点。

4. **零依赖、纯 stdio。**
   用户装一个 MCP 服务器最怕两件事：装不上、装上了不敢信。手写 ~200 行 JSON-RPC，`git clone` 即用
   （无 `npm install`），没有传递依赖要审计。这个决定牺牲了 SDK 的便利，换来"可审计的一屏代码"。

5. **引擎与工具面解耦。**
   工具面只依赖 `Engine` 接口（`status/execute/break/shutdown`）。今天是 HTTP 服务，
   明天可以是自己 spawn 的 Stata 进程、可以是远程节点。**换引擎不改工具契约**。

6. **技能与服务器分离。**
   服务器必须跨客户端（Claude Code / DSH / Cursor / Codex），技能才能按客户端的目录约定分发。
   参考仓库用 `scripts/sync-agent-skills.py` 从一个源生成多份适配，本项目沿用这个思路：
   `skills/stata-analysis/SKILL.md` 是唯一源。

---

## 3. 架构

```
┌──────────────────────────────────────────────────────────────┐
│ 客户端：Claude Code / DSH / Cursor / Codex / 任意 MCP 宿主     │
│   技能层  skills/stata-analysis/SKILL.md（流程与判据）          │
└───────────────────────────┬──────────────────────────────────┘
                            │ MCP over stdio (JSON-RPC 2.0)
┌───────────────────────────▼──────────────────────────────────┐
│ stata-copilot（本项目，零依赖 Node ≥18）                       │
│  server.mjs          协议帧、tools/list、tools/call            │
│  tools/*.mjs         16 个工具，一文件一工具：结构提取、护栏、台账 │
│  session.mjs         gate → execute → truncate → ledger        │
│  jobs.mjs            后台作业：独立 Stata 批处理进程，轮询/杀灭   │
│  policy.mjs          命令词级策略 + cwd 白名单                   │
│  parsers/*.mjs       转录 → 结构（r()/e()、系数行、变量画像、错误码）│
│  engines/http.mjs    引擎 A：本地服务适配器（GET 重试、POST 不重试）  │
│  engines/pystata.mjs 引擎 B：自带 Python 桥 + mp-64.dll，无外部服务   │
│  stata-paths.mjs     Stata 在哪：注册表/常见目录/显式设置，一处回答   │
└───────────────────────────┬──────────────────────────────────┘
                            │ HTTP 127.0.0.1:19522        ┌──────────────────────┐
┌───────────────────────────▼──────────────────────────────┐ │ D:\StataMP-64.exe    │
│ stata-ai-skill 服务（原生进程管理，引擎以 mp-64.dll 嵌在 │ │ /e /q do x.do        │
│ 自身进程内，单线程）                                      │ │ （后台作业，无并发上限）│
│  /status  /execute  /break  /shutdown  + 图捕获（SVG→PNG） │ └──────────┬───────────┘
└───────────────────────────┬──────────────────────────────┘            │
                            │                                          │
                     Stata 18 MP（交互会话）                    Stata 18 MP（批处理）
```

### 引擎：一份契约，自带后端与可选后端

工具只认 `src/engines/index.mjs` 里的契约（`status` / `execute` / `break` / `shutdown` /
`ensureReady`），不认具体后端。`--driver auto`（默认）先探测：找到 Stata 安装目录与能
`import pystata` 的 Python，就用自带引擎；否则退回 `http`。探测结果连同理由写进 `--doctor`
的 `config.driverResolved` 与 `config.autoDetection`。

「Stata 在哪」由 `src/stata-paths.mjs` 一处回答，两个消费者共用同一份结果：内嵌引擎要的是
含 `mp-64.dll` 的目录，后台作业要的是 `.exe`。顺序是显式设置 → 环境变量 → 另一个设置 →
Windows 注册表（`Stata18Do\shell\open\command`）→ 常见目录（含 `D:\Stata18\` 这类嵌套）。
`describeStata()` 返回 `{home, exe, edition, source, hint}`：`source` 说明答案来自哪一步，
`hint` 在什么都没找到时点名 `--stata-home`/`--stata-exe`。版本（MP/SE/BE）从实际存在的库文件
读取，因此 Stata/SE 安装会按 SE 加载。

| 维度 | `auto` → `pystata`（默认） | `http`（可选） |
|---|---|---|
| 会话宿主 | 本包的 Python 子进程 | `stata-ai-skill` 服务进程 |
| 加载方式 | `pystata.config.init()` 加载 `mp-64.dll` | 服务内部以 `mp-64.dll` 嵌入 |
| 中断 | `StataSO_SetBreak`（DLL 导出） | `POST /break` |
| 额外安装 | 只需要 Python 3 | 需要那个服务 |
| 图捕获 | 走 Stata 原生导出（`graph export x.png`） | 服务把 `graph export` 改写成 SVG→PNG |

`http` 之所以要额外一层，是因为它把「会话生命周期 + 许可证 + 图捕获」交给了一个成熟的服务；
代价是服务对并发是单线程且不排队，长命令期间新请求立刻 409。`pystata` 之所以能去掉 300 秒上限，
是因为没有 HTTP 这一跳，每次调用按自己的 timeout 走。

`http` 保留只为兼容：机器上已经跑着 `stata-ai-skill`（含它的 setup 向导、文章检索）的人可以
`--driver http`，但默认路径不需要它。测试对两份分别成立：`test/smoke.mjs` 显式 `--driver http`，
`test/pystata.mjs` 打自带引擎，两边都校验同一组系数（`b_mpg` 与 `se_mpg` 对到 1e-6）。

### 关键实现选择

- **系数怎么拿**：`e(b)` 与 `e(V)` 是矩阵，文本表格不可靠。用一段 Mata 直接读矩阵并打印
  `ROW|eq|var|b|se` 行（`st_matrixcolstripe` 给出行标签，注意它是 `k×2`，不是 `2×k`），
  再由 `parse.mjs` 解析。Mata 失败会以 `r(3301)` 整体报错，因此解析器对缺行是容错的：
  没有 `ROW|` 行就返回 `hint`，不伪造系数。
- **p 值怎么算**：`e(df_r)` 存在时用 t 分布（正则化不完全贝塔），否则退化为正态。两者都在
  `parse.mjs` 里实现，避免为了一个 p 值引入依赖。
- **重试语义**：只对 GET 重试（Windows 上本地服务刚绑定端口时首个连接偶发被拒，实测可复现）；
  POST `/execute` **绝不重试**——重放一次回归可能把结果写两遍。
- **图**：服务把 `graph export x.png` 拦下、先出 SVG 再转 PNG。工具把 PNG 读成 base64
  作为 MCP image 内容块返回，代理真的"看见"图；只有 SVG 时返回路径并说明原因（MCP image
  不支持 SVG）。
- **长任务为什么不走 HTTP**：桌面取证证实引擎以 `mp-64.dll` 嵌在 `stata-ai-skill.exe`
  进程内（pid 11628，模块 64.9 MB），因此服务是**单线程不排队**——一条命令在跑时，第二个
  `/execute` 0.1 秒内就被 `409 Stata is busy executing another command` 拒绝；单次调用还有
  上限（`timeoutMaxSeconds: 600`），超时的任务继续跑但没有返回码。三条路里：① 改服务加异步
  作业接口——接口清单里没有，且是外部依赖，不做；② 客户端排队——解决不了"跑不完"本身；
  ③ **另起进程**——`StataMP-64.exe /e /q do <file>` 是独立 OS 进程，无并发上限、无调用上限、
  日志落盘，服务会话还能同时做交互。选 ③，即 `src/jobs.mjs`。

  这条路线有四个必须踩对的细节，全部有测试守：argv 必须拆成 `['/e','/q','do',name]`（整体
  `do "x.do"` 会被 Stata 吞掉：0.6 秒退出、不写日志）；`/e` 不能省（否则开 GUI 挂住）；
  do 文件名必须是 ASCII（中文名到命令行只剩 `do` → `r(199)`），所以先复制成
  `__job-<id>.do`；批处理**即使 do 报错也 exit 0**，因此作业状态由日志里的首个 `r(NNN);`
  决定（`src/parsers/errors.mjs`），而不是退出码。

### 工具面契约（v0.2）

| 工具 | 输入 | 输出关键字段 |
|---|---|---|
| `stata_status` | `format?` | `reachable, sessionActive, busy, stata{path,version,edition}, licenseFound, policy` |
| `stata_run` | `code, cwd?, timeout?, mode?` | `success, returnCode, output, outputTruncated, error, graphs[], policy{mode,warnings}` |
| `stata_run_do` | `file, cwd?, timeout?, mode?, background?, label?` | 同上 + `file`；`background` 时为 job 记录 |
| `stata_results` | `scope, cwd?, timeout?` | `macros{r,e,s}, matrices[]` |
| `stata_profile_data` | `dataset?, cwd?, timeout?` | `dataset{source,observations,variables}, variables[{name,type,format,label,missing}]` |
| `stata_model` | `command, cwd?, timeout?, quiet?` | `estimates[{equation,name,term,omitted,b,se,ciLo,ciHi,t,z,p}], fit{n,k,df_r,crit,r2,r2_a,F,ll,aic,bic,cmdline,omitted[]}` |
| `stata_lint` | `code?, file?, cwd?` | `ok, counts{error,warning,info}, findings[{line,rule,severity,message,hint,text}]` |
| `stata_signature` | `dataset?, cwd?, timeout?` | `signature, observations, variables, dataHashA, dataHashB, sortedby` |
| `stata_graphs` | `files?, max?` | image 内容块 + `files[]` |
| `stata_break` | — | `interrupted, status{busy}` |
| `stata_history` | `limit?` | `entries[{at,tool,ok,returnCode,ms,cwd,code}]` |
| `stata_job_submit` | `file, cwd?, label?, timeout?, mode?` | `jobId, state, pid, log, timeoutSeconds` |
| `stata_job_status` | `jobId, cwd?` | `state, durationMs, returnCode, failure{code,command,message}, outputTail` |
| `stata_job_log` | `jobId, cwd?, tail?` | `text, exists, log` |
| `stata_job_kill` | `jobId, cwd?` | 同 status，`state: "killed"` |
| `stata_job_list` | `cwd?, limit?` | `jobs[]`（记录在 `<cwd>/.stata-copilot/jobs/*.json`） |
| `stata_lessons` | `query?, id?, tag?, limit?, drafts?, cwd?` | `hits[{id,title,problem,fix,code,tags,errorCode,uses,score}]`；`id` 时取全文并 `uses+1`；`drafts:true` 时给台账里"先失败后成功"的草稿 |
| `stata_lesson_add` | `title, problem, fix, code?, tags?, errorCode?, cwd?` | `{added, lesson}`；同标题归一化去重 |

**为什么是 18 个而不是 9 个**：前 9 个对应分析循环里的 9 个动作（看状态 → 摸数据 → 估计 →
取结果 → 看图 → 中断 → 查痕迹）；新增 5 个全部服务于"长任务"这一种真实场景——提交、查状态、
看日志、杀灭、列举，少一个就得让代理猜（比如只给 submit 不给 log，代理只能靠 status 的尾巴
判断进度）。v0.4 再加两个，对应"Stata 不报错却算错"这一类失败：`stata_lint` 在命令进入引擎前
挡下 `if` 命令、`_n` 无排序、重复 `gen`、未定义 local、`missing(a b c)`；`stata_signature`
把"这次运行有没有动数据"变成一个可引用的指纹（`datasignature`）。工具面向"动作"，不面向
"功能"：这是数量上限的唯一依据。

**v0.7 的两个心得工具，对应"经验不复用"这一类失败**：错误目录（`src/errors-catalog.mjs`）
回答"这个 r(code) 是什么、下一步做什么"，随每次失败 payload 返回 `diagnosis`；心得库
（`src/lessons.mjs` + `stata_lessons`/`stata_lesson_add`）回答"上次这个坑是怎么填的"。
两者分工明确：目录是**通用的**（22 个返回码，随包发布，所有人一样），心得是**项目的**
（`.stata-copilot/lessons.json`，属于这份数据、这套变量名）。目录不能写进心得库——它会
把 22 条通用知识复制进每个项目；心得也不能进目录——它不可泛化。`drafts:true` 扫台账里
"先失败后成功"的 do 文件，把"该写一条"的提醒放到恰好有素材的位置，而不是靠代理自觉。

**`stata_lint` 的判据来自真实事故**：`l ambiguous abbreviation` 让一个 17 分钟的运行在结尾
崩掉（`极速版.do` 第 263 行把 `_cons` 误写成 `l`）；`gen wvs = 1 if wvs == .` 让一个复现包在
88 秒处停下（Stata 18 不再允许 `gen ... if` 改写已有变量）。所以规则表里的每一条都能指向一个
具体失败，而不是风格偏好。

---

## 4. 技能层：把纪律写成流程

`skills/stata-analysis/SKILL.md` 规定六步，每步绑定工具与产物：

1. **plan** — 先把假设、数据、识别策略写成三行，再动 Stata；产物 `analysis/00-plan.md`。
2. **profile** — `stata_profile_data`；记录 n、缺失、标签，落 `analysis/01-profile.md`。
3. **scaffold** — 编号 do 文件 `analysis/10-import.do`、`20-clean.do`、`30-model.do`；
   由代理写文件、`stata_run_do` 执行（不是把 200 行塞进 `stata_run`）。
4. **estimate** — `stata_model`，把 `estimates` 原样存 `output/estimates.json`。
5. **table / figure** — `esttab` 出三线表、`graph export` 出图、`stata_graphs` 核图。
6. **audit** — `stata_history` 与 `.do` 文件对照：命令是否都来自文件？有没有人工改过结果？
   没有 seed 的模拟、没有 `vce(cluster)` 的面板回归，一律回退修正。

这条流程就是"判据层"的最小版本：**产物必须能由 do 文件重跑出来**。

---

## 4.5 知识层：三个层级，只有最上面一层谁都能改

失败带诊断、心得能积累，是 0.7.0 的两件事。0.8.0 补的是它们之间的落差：
**心得是项目的，诊断目录是全世界的，二者之间没有台阶**。这个台阶做成三个层级，
差别只有一个问题——「谁能改」：

| 层 | 文件 | 覆盖范围 | 改动方式 | 代价 |
|---|---|---|---|---|
| project | `<项目>/.stata-copilot/lessons.json` | 单个项目 | agent 用 `stata_lesson_add` 自由写 | 无 |
| user | `~/.stata-copilot/catalog.json` | 本机全部项目 | **只能 `approve`** | 一次审阅 |
| builtin | `src/errors-catalog.mjs` | 所有人 | 只能发版 | 一次评审 + 一次发布 |

三层的边界是刻意的：

- **项目层不设门**。心得是过程记录，写错了只影响自己，代价低、频率高，任何门槛都会
  让人放弃记录。去重只挡"一字不差的重复"，不挡内容冲突。
- **用户层只由批准写入**。它会覆盖内置诊断，等于"这台机器上对 Stata 的这个码有更强
  的解释"；`propose` 永远不直接写它，`approve` 才写，并带上时间与备注。
- **内置层运行时不可写**。它不是数据而是包内代码（`npm` 包里的一份 JS），进程改不了
  自己包里被 import 的源码——所以 `scope: "upstream"` 的批准不假装安装，而是把条目
  渲染成一段可粘贴的补丁写进 `.stata-copilot/PROMOTIONS.md`，随下一次发版进入所有人
  的机器。这是唯一诚实的做法：要么改文件，要么撒谎说改过了。

证据决定一条心得能走多远。proposal 的 `review.evidence` 由运行台账现算：同一返回码
先有一条失败、后来有一条成功，才算 `verified: true`。未验证的可以批准给本机用
（你可能在别的机器上遇到过），但不能进内置目录——否则一次失误的猜测会被发到所有人
手里。`reject` 记录拒绝理由，避免下次再提同一条。

合并时用户层赢：`mergedCatalog()` 按返回码把用户条目盖在内置条目上，因为真正见过
那次失败的是读它的那台机器。

**v0.9 把审阅做成 diff**。0.8 的审阅队列给出的是"条目长什么样"，但人真正要回答的是
"和现在不一样在哪"——单看 `{title, cause, fixes}` 判断不了。所以 `diffEntry()` 以这台
机器实际读到的目录（用户层盖内置层）为基准逐字段比对，`fixes` 按集合比（调序不算改动，
换词才算），渲染成 `-`/`+`/`=` 的纯文本；`renderDiff()` 的输出同时进 `propose`/`list`/
`decide` 的返回和 `PROMOTIONS.md`。三种状态各自说话：`new`（没有条目）、`changed`
（会覆盖现有条目）、`same`（什么都不改，批准只等于盖日期与备注）——最后一种是最有用
的提示，它阻止"为了留痕而批准一条其实没说什么的提案"。

---

## 5. 发布方案

1. **仓库** `stata-copilot`，MIT，Node ≥18，`bin/` + `src/` + `skills/` + `docs/` + `test/`。
2. **CI**（GitHub Actions）：
   - `node --check` 全量语法；
   - `test/parse.test.mjs`（对录制转录跑解析器，不需要 Stata）；
   - `test/protocol.test.mjs`（对假引擎跑 JSON-RPC 与策略，不需要 Stata）；
   - 真实 Stata 的集成测试只在有许可证的机器上手动跑（`npm run test:stata`）。
3. **版本策略**：`0.1.x` 先做工具契约稳定；工具名/字段一旦发布不轻易改，
   改字段走 minor + CHANGELOG 的 "Breaking" 段。
4. **npm**：`npm publish` 后 `npx stata-copilot` 可用；包名被占则退到 `@scope/stata-copilot`。
5. **文档**：README 面向"第一次配置"，`docs/DESIGN.md`（本文件）面向"为什么这样设计"，
   `skills/` 面向"让代理真的按流程做"。
6. **社区**：提交到 `awesome-mcp-servers`、`punkpeye/awesome-mcp-servers` 的 Stata 分类；
   在 README 放一段 30 秒 GIF（status → profile → model → graph）。

### 风险与对策

| 风险 | 对策 |
|---|---|
| 依赖外部 `stata-ai-skill` 服务，用户装不上 | README 写清"两件套"；roadmap 的 `spawn` 适配器最终消除依赖 |
| 解析器遇 Stata 版本差异失效 | 解析容错 + 测试用录制转录；失败时返回 `hint` 而不是假数据 |
| 策略误伤（如 `log` 在 readonly 被拒） | 每次拦截都返回 `rule` 与 `why`，用户可 `--mode open` 或按提示改写 |
| 与已有 MCP 同质 | 差异化写在 README 第一屏：结构化结果、护栏、台账、技能 |

---

## 6. 下一步（按价值排序）

1. `spawn` 引擎适配器：不依赖外部服务，一条命令拉起 Stata（与后台作业共用批处理通道）。
2. `stata_table`：多模型 → `esttab` → CSV/Markdown，直接进论文。
3. 诊断规则：面板未 `xtset`、聚类未 `vce(cluster)`、模拟无 `set seed`——在 `stata_run` 返回里作为 `warnings`。
4. 与 `markstat` 打通：分析产物直接进可编译的报告（叙事 + 内联数值）。
5. 作业层补两件：`stata_job_list` 的跨目录台账（现在按 cwd 存）、以及作业结束时的产物指纹
   （哪些文件在作业期间被写出），让"跑完了"能自动对上"写出了什么"。
