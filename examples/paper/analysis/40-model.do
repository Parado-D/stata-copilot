* =============================================================================
* 40-model.do — 估计与表 2 / Estimation and Table 2
*
* 目的   一个模型一个区块；每个进表的模型都 estimates store，让表由具名结果
*       生成，而不是把数字重新敲一遍。
* 产出   output/tables/tab2-models.rtf（进论文）；
*       output/estimates/all.ster（三个结果集，供 50-figures.do 画系数图）；
*       output/logs/40-model.log。
* 文献依据
*   White (1980) A Heteroskedasticity-Consistent Covariance Matrix Estimator,
*   Econometrica 48(4) — 第 2 列用 vce(robust) 的理由；
*   Brambor, Clark & Golder (2006) Understanding Interaction Models, Political
*   Analysis 14(1) — 交互项必须连边际效应一起读，不能只看主效应；
*   Wooldridge (2020) ch. 2.4 — 对数价格模型的系数解释。
* 运行   依赖 20-clean.do 产出的 output/auto-clean.dta。
* =============================================================================

version 18
clear
set more off
set varabbrev off
capture log close model

log using "../output/logs/40-model.log", replace text name(model)

use "../output/auto-clean.dta", clear

* # Bookmark #1 — 基线：尺寸能否解释价格 / Baseline
* 目的：三个连续变量同时进入，看 mpg 在控制重量与车长后是否还有独立作用；
*       这一列是后面所有比较的参照。
* 文献依据：多元回归的设定与解释见 Wooldridge (2020) ch. 3。
regress price mpg weight length
estimates store m1

* # Bookmark #2 — 稳健标准误 / Heteroskedasticity-robust SE
* 目的：车型价格方差随尺寸放大，普通 SE 会低估不确定性；同设定换 vce(robust)，
*       点估计应当完全不动，动的是区间——这正是图 3 要展示的。
* 文献依据：White (1980)。
regress price mpg weight length, vce(robust)
estimates store m2

* # Bookmark #3 — 交互：对数价格 × 产地的重量斜率 / Interaction
* 目的：检验「进口车的重量溢价是否更高」，即产地是否改变 weight 的斜率；
*       主效应单独读会误导，解释放在图 4（边际预测）里。
* 文献依据：Brambor, Clark & Golder (2006)；对数因变量的解释见 Wooldridge
*       (2020) ch. 2.4。
regress lprice i.foreign##c.w1000
estimates store m3

* # Bookmark #4 — 表 2 / Table 2
* 目的：三列同表，读者一眼看出「稳健 SE 不改系数」「对数模型换了解释口径」；
*       星号按 0.10/0.05/0.01 三档，注在表下说明第 2、3 列的口径差异。
* 文献依据：Jann (2005, 2007)；三线表规范同 30-describe.do。
esttab m1 m2 m3 using "../output/tables/tab2-models.rtf", replace ///
    b(%9.3f) se(%9.3f) star(* 0.10 ** 0.05 *** 0.01) ///
    stats(N r2 r2_a, labels("N" "R2" "Adjusted R2") fmt(%9.0f %9.3f %9.3f)) ///
    mtitles("Price" "Price, robust SE" "Log price") ///
    label title("Table 2. Price models") ///
    note("Heteroskedasticity-robust SE in column 2. Column 3: OLS on log price.")

esttab m1 m2 m3, b(%9.3f) se(%9.3f) star(* 0.10 ** 0.05 *** 0.01) stats(N r2)

* # Bookmark #5 — 保存估计 / Persist the three result sets
* 目的：`estimates save` 一次只写「当前」结果集，所以按 m1→m2→m3 顺序
*       restore + save(append)，得到一个文件三个结果集，供 50-figures.do 取用。
* 文献依据：StataCorp (2023) `estimates save`；做法同 Jann (2005) 的具名结果集。
estimates restore m1
estimates save "../output/estimates/all", replace
estimates restore m2
estimates save "../output/estimates/all", append
estimates restore m3
estimates save "../output/estimates/all", append

* # Bookmark #6 — 复原数据 / Hand the next chapter a clean copy
* 目的：i.foreign##c.w1000 会把展开的因子变量写进数据集，estimates restore 也会
*       把它们带回来；本章的产物是 .ster 与表，不是被改过的数据，所以重新载入。
* 文献依据：因子变量展开的副作用见 StataCorp (2023) `fvvarlist`。
use "../output/auto-clean.dta", clear

log close model
