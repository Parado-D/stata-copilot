* =============================================================================
* 10-import.do — 数据导入 / Import
*
* 目的   把原始数据原样读进来，确认「一行是什么」，并把变量标签变成人能读的话。
* 产出   output/logs/10-import.log；不改动任何数据文件（原始 .dta 只读）。
* 文献依据
*   StataCorp (2023) Stata 18 Base Reference Manual, `use` / `describe` / `isid`；
*   Long (2009) The Workflow of Data Analysis Using Stata, ch. 2 —
*   先确认单位与唯一键，再谈任何统计量。
* 运行   由 50-figures.do 之前的 run-all.do 按序调用；也可单独 `do 10-import.do`。
*
* 约定：每个文件都带同一段四行前奏（版本、清屏、不分页、日志进 output/logs/），
* 让「日志」永远不是唯一记录。正文用 `* # Bookmark #N` 分节，每节先写「为什么」。
* =============================================================================

version 18
clear
set more off
set varabbrev off
capture log close import

log using "../output/logs/10-import.log", replace text name(import)

* # Bookmark #1 — 读入原始数据 / Load the source file
* 目的：从 data/ 读入，而非从上一步的输出接着用；每个文件都从同一个起点开始，
*       顺序就变成「可交换的」，任何一章都能单独重跑。
* 文献依据：Gentzkow & Shapiro (2014) Code and Data for the Social Sciences, §2
*       ——原始数据不可变，所有派生数据都能由代码重建。
use "../data/auto.dta", clear

describe, short
label data "1978 automobile data (Stata auto.dta)"

* # Bookmark #2 — 计量单位与唯一键 / Unit of observation, stated aloud
* 目的：把「一行 = 一辆车型」写成可执行的断言（isid make），而不是口头假设；
*       单位弄错是这份工作流里最贵、也最不可见的错误。
* 文献依据：Long (2009) ch. 2；Gentzkow & Shapiro (2014) §2「先定义单位」。
di as txt "one row = one car model; N = " _N
isid make

* # Bookmark #3 — 分类变量的取值核对 / Check the categories before trusting them
* 目的：foreign 是后面所有分组图的依据，先看它有几个取值、各有多少观测，
*       避免把 0/1 当成连续变量或用错参照组。
* 文献依据：StataCorp (2023) `codebook`；做法同 Long (2009) ch. 3 的「先看再算」。
codebook foreign, compact

log close import
