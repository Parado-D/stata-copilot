* =============================================================================
* 20-clean.do — 变量构造 / Derived variables
*
* 目的   只在这里生成新变量：每个变量一行注释，写清它是什么、为什么这样构造。
* 产出   output/auto-clean.dta；output/logs/20-clean.log。
* 文献依据
*   Wooldridge (2020) Introductory Econometrics, ch. 2 — 右偏的价格取对数是
*   为了把「百分比变化」读成系数，而不是为了显著性；
*   Allison (2001) Missing Data — 先诊断缺失机制，再决定删除或插补。
* 运行   依赖 10-import.do 之外无其它前置；可单独 `do 20-clean.do`。
*
* 原则：原始 .dta 只读；派生变量全部有 label，表里就能印文字而不是变量名。
* =============================================================================

version 18
clear
set more off
set varabbrev off
capture log close clean

log using "../output/logs/20-clean.log", replace text name(clean)

use "../data/auto.dta", clear

* # Bookmark #1 — 对数价格 / Log price
* 目的：price 右偏且跨两个数量级，取自然对数后系数读作「近似百分比变化」，
*       也让 40-model.do 的第三列与第一、二列可比。
* 文献依据：Wooldridge (2020) ch. 2.4（log-level 模型的系数解释）。
gen lprice = ln(price)
label variable lprice "Log price"

* # Bookmark #2 — 千磅 / Weight in 1000 lbs
* 目的：weight 以磅计，系数小到小数点后三位才看得见；换成千磅后系数是
*       「每多一千磅贵多少美元」，表 2 与图 4 的刻度都更好读。
* 文献依据：单位变换不改变拟合，只改变系数的量纲（Wooldridge 2020, ch. 2）。
gen w1000 = weight / 1000
label variable w1000 "Weight (1000 lbs)"

* # Bookmark #3 — 国产虚拟变量 / Domestic dummy
* 目的：foreign 的 1 是进口车，讨论「国产 vs 进口」时 1 应该表示国产，
*       所以取反并挂上 yes/no 标签，避免正文与图例方向相反。
* 文献依据：虚拟变量的参照组要在正文里说清（Wooldridge 2020, ch. 7）。
gen byte us = 1 - foreign
label variable us "Built in the US"
label define yesno 0 "No" 1 "Yes"
label values us yesno

* # Bookmark #4 — 缺失诊断 / Missingness before it bites
* 目的：先看每个分析变量缺多少、缺失是否集中在某一类车上，再决定样本；
*       不做事后「怎么 N 少了」的追问。
* 文献依据：Allison (2001) ch. 2（缺失机制诊断先于处理）。
misstable summarize price mpg weight length lprice w1000
count if missing(price) | missing(mpg) | missing(weight) | missing(length)

* # Bookmark #5 — 落盘 / Save the derived dataset
* 目的：把派生数据写进 output/，让 30/40/50 三个文件读同一个版本；
*       compress 只是省空间，不改数值。
compress
save "../output/auto-clean.dta", replace

log close clean
