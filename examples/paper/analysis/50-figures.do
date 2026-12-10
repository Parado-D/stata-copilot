* =============================================================================
* 50-figures.do — 图 / Figures
*
* 目的   把 40-model.do 的结论画成图，并且在画之前就问「我要让读者看见什么」。
* 产出   output/figures/fig1.png … fig4.png；output/logs/50-figures.log。
* 文献依据
*   Bischof (2017) New Graphic Schemes for Stata: Plotplain and Plottig,
*   Stata Journal 17(3) — 系数图（coefplot）的排版惯例；
*   Williams (2012) Using the Margins Command to Estimate and Interpret
*   Adjusted Predictions and Marginal Effects, Stata Journal 12(2) — 边际预测图。
* 运行   依赖 20-clean.do 的数据与 40-model.do 的 output/estimates/all.ster。
*
* 四条规则（本文件就是教这四条）：
*   1. 每张图导出 width(1200)，双栏排版也够清晰；
*   2. 画完立刻导出，此时它还是当前图；隔几步再指名旧图就会「could not find Graph window」；
*   3. 图例显式给 order() 与文字，默认图例没人看得懂；
*   4. 「图上真的看得出我说的模式吗」靠看图回答，不靠相信 do 文件。
* =============================================================================

version 18
clear
set more off
set varabbrev off
capture log close figures

log using "../output/logs/50-figures.log", replace text name(figures)

use "../output/auto-clean.dta", clear

* # Bookmark #1 — 取回具名估计 / Load the stored result sets
* 目的：`estimates use` 一次只移动一个结果集，按序号取出后重新 store 成 m1/m2，
*       coefplot 才能按名字引用；顺序必须与 40-model.do 保存时一致。
* 文献依据：StataCorp (2023) `estimates use`；Jann (2005) 的具名结果集做法。
estimates use "../output/estimates/all", number(1)
estimates store m1
estimates use "../output/estimates/all", number(2)
estimates store m2

* # Bookmark #2 — 图 1：价格分布 / Figure 1, distribution
* 目的：先让读者看到价格右偏、集中在 10,000 美元以下，后面的均值比较才有意义；
*       叠加正态曲线是为了显示「正态假设在这里不成立」。
* 文献依据：分布先行是描述统计的常规（Long 2009, ch. 4）。
histogram price, percent normal ///
    fcolor(navy%25) lcolor(navy) ///
    xtitle("Price (1978 USD)") ytitle("Percent") ///
    title("Prices cluster below 10,000 USD") ///
    name(fig1, replace)
graph export "../output/figures/fig1.png", width(1200) replace

* # Bookmark #3 — 图 2：两个市场、两条拟合 / Figure 2, two markets
* 目的：合并样本的一条回归线会把「进口车整体更高、且斜率更陡」抹平；
*       分开画散点与拟合线，图 2 与 40-model.do 第 3 列的交互项互相印证。
* 文献依据：分组拟合与交互项等价性的讨论见 Brambor, Clark & Golder (2006)。
twoway (scatter price weight if foreign == 0, msymbol(Oh) mcolor(gs8)) ///
       (scatter price weight if foreign == 1, msymbol(+) mcolor(navy)) ///
       (lfit price weight if foreign == 0, lcolor(gs6)) ///
       (lfit price weight if foreign == 1, lcolor(navy)), ///
    legend(order(1 "Domestic" 2 "Foreign" 3 "Domestic fit" 4 "Foreign fit") rows(2)) ///
    xtitle("Weight (lbs.)") ytitle("Price (1978 USD)") ///
    title("Heavier cars cost more; imports sit higher") ///
    name(fig2, replace)
graph export "../output/figures/fig2.png", width(1200) replace

* # Bookmark #4 — 图 3：系数与区间 / Figure 3, coefficient plot
* 目的：把「点估计不动、区间变宽」直接画出来，这是第 2 列存在的全部理由；
*       weight 的区间（约 0.5–3.0 美元/磅）在这个轴上不足一个像素，
*       那是估计本身很窄，不是缺了置信区间。
* 文献依据：Bischof (2017)（coefplot 的用法与排版）。
coefplot (m1, label("OLS")) (m2, label("Robust SE")), ///
    drop(_cons) xline(0, lpattern(dash)) ///
    xlabel(-300(100)100) ///
    xtitle("Coefficient on price (1978 USD)") ///
    title("Robust SEs move the interval, not the estimate") ///
    name(fig3, replace)
graph export "../output/figures/fig3.png", width(1200) replace

* # Bookmark #5 — 图 4：边际预测 / Figure 4, marginal predictions
* 目的：交互项不能只看主效应；margins + marginsplot 把「进口溢价随重量扩大」
*       画成两条线，读者不必自己算斜率差。
* 文献依据：Williams (2012)（margins/marginsplot 的规范用法）；
*       Brambor, Clark & Golder (2006)（交互项要报边际效应）。
quietly regress price i.foreign##c.weight
margins foreign, at(weight = (1800(400)4800))
marginsplot, ///
    ytitle("Predicted price (1978 USD)") xtitle("Weight (lbs.)") ///
    title("The foreign premium grows with weight") ///
    name(fig4, replace)
graph export "../output/figures/fig4.png", width(1200) replace

* # Bookmark #6 — 复原数据 / Only the PNGs leave this chapter
* 目的：同 40-model.do：交互项把展开的因子变量留在了内存里，重载一次，
*       让本章的产物只有图片。
* 文献依据：StataCorp (2023) `fvvarlist` 的展开行为。
use "../output/auto-clean.dta", clear

log close figures
