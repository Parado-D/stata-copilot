* =============================================================================
* NN-<step>.do — 一句话说明这一步做什么 / What this step does
*
* 目的   这一步要生成什么、回答什么，以及它为什么必须在此时做。
* 产出   写进 output/ 的文件（日志、表、图、派生数据），写明文件名。
* 文献依据
*   变量构造或统计口径的依据：作者 (年份) 书名/篇名，卷(期): 起止页，
*   以及「为什么这个做法适用于本研究」的半句话。
* 运行   前置是哪一章；单独运行的条件（`do NN-<step>.do`）。
* =============================================================================

version 18
clear all
set more off
set varabbrev off
capture log close <name>

log using "../output/logs/NN-<step>.log", replace text name(<name>)

use "../data/<source>.dta", clear

* # Bookmark #1 — 这一节要做什么 / What this block does
* 目的：为什么需要这一步，它改变了数据的哪个属性。
* 文献依据：作者 (年份) 出处，以及为什么这样测量合适。
<command>

* # Bookmark #2 — 生成 <variable> / Build <variable>
* 目的：<variable> 是什么（单位、取值、参照组），由哪个原始变量、按什么规则
*       得到；它后面会出现在哪张表或哪张图里。
* 文献依据：<作者 (年份)> 对该测量的用法；若为自定义处理，写明依据。
gen <variable> = <expression>
label variable <variable> "<label a reader can read>"

* # Bookmark #3 — 核对 / Verify before moving on
* 目的：先确认这一步的结果（N、缺失、均值、唯一键）再做下一步；
*       不做事后「怎么对不上」的追查。
<check command, e.g. count / isid / tabstat>

log close <name>
