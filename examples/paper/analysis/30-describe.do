* =============================================================================
* 30-describe.do — 描述统计 / Table 1
*
* 目的   在估计之前先看分布：均值背后是不是两个市场、价格右偏到什么程度。
* 产出   output/tables/tab1-descriptives.rtf（进论文）、.csv（供核对）；
*       output/logs/30-describe.log。
* 文献依据
*   Jann (2005) Making Regression Tables from Stored Estimates, Stata Journal
*   5(3) — estpost + esttab 是「数字 → 表」的标准路径；
*   Jann (2007) Making Regression Tables Simplified, Stata Journal 7(2)。
* 运行   依赖 20-clean.do 产出的 output/auto-clean.dta。
* =============================================================================

version 18
clear
set more off
set varabbrev off
capture log close describe

log using "../output/logs/30-describe.log", replace text name(describe)

use "../output/auto-clean.dta", clear

* # Bookmark #1 — 表 1：全样本描述 / Table 1, full sample
* 目的：count/mean/sd/min/p50/max 六列，够读者判断量纲与偏态，也不至于把表
*       撑成附录；p50 与 mean 的差就是偏度的直接读数。
* 文献依据：Jann (2005)；报告规范见 American Journal of Sociology 的表格要求
*       （三线表、无竖线、注在表下）。
estpost summarize price mpg w1000 lprice, detail
esttab using "../output/tables/tab1-descriptives.rtf", replace ///
    cells("count mean sd min p50 max") ///
    noobs nonumber label ///
    title("Table 1. Descriptive statistics") ///
    note("Source: Stata auto.dta, 74 cars. Price in 1978 USD.")

* # Bookmark #2 — 同一张表的机器可读版 / The same table as CSV
* 目的：.rtf 给排版，.csv 给复核——两者出自同一次 estpost，不会对不上。
* 文献依据：同上；可复现性要求见 Gentzkow & Shapiro (2014) §2。
esttab using "../output/tables/tab1-descriptives.csv", replace ///
    cells("count mean sd min p50 max") noobs nonumber plain

* # Bookmark #3 — 按产地分组 / Distribution by origin
* 目的：全样本均值会掩盖「进口车又重又贵」这一结构，分组后再决定 40-model.do
*       是否需要交互项；这一步是下一章设定的一部分，不是装饰。
* 文献依据：先分层描述再建模的做法见 Long (2009) ch. 4。
tabstat price mpg w1000, by(foreign) statistics(n mean p50 sd) format(%9.2f)

log close describe
