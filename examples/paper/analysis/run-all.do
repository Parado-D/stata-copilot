* =============================================================================
* run-all.do — 整篇论文，按顺序，用一个普通 Stata 会话跑完 / The whole paper
*
* 目的   交给审稿人或合作者的入口：不需要 agent、不需要 MCP，只要 Stata 与
*       两个出表/画图命令（estout、coefplot）。
* 产出   output/ 下的日志、表、图、估计集；不碰 data/ 里的原始文件。
* 运行   在 analysis/ 目录下：cd examples/paper/analysis ; do run-all.do
*       在 agent 里则优先 `examples/paper/run.mjs`——它逐章调用 stata_run_do，
*       每章一行台账，失败时能直接点名是哪一章。
* 文献依据
*   Gentzkow & Shapiro (2014) Code and Data for the Social Sciences — 一个入口、
*   固定顺序、可从头重跑，是复现包的底线。
* =============================================================================

version 18
clear
set more off
capture log close

log using "../output/logs/run-all.log", replace text name(all)
di as txt "run-all started: " c(current_date) " " c(current_time)

* # Bookmark #1 — 顺序执行五个章节 / Run the five chapters in order
* 目的：顺序即依赖（导入→构造→描述→估计→出图），任何一章单独重跑都用同一批
*       前置产物；某章失败时日志停在那一章，不必翻整份 transcript。
* 文献依据：Gentzkow & Shapiro (2014) §2。
do "10-import.do"
do "20-clean.do"
do "30-describe.do"
do "40-model.do"
do "50-figures.do"

* # Bookmark #2 — 收尾与时间戳 / Close out with a timestamp
* 目的：日志末尾有完成时间，才能判断「这份 output/ 是哪次跑出来的」。
* 文献依据：同上。
di as txt "run-all finished: " c(current_date) " " c(current_time)
log close all
