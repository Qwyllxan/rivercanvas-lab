# RiverCanvas · 节点复盘画布

**[打开产品 →](https://qwyllxan.github.io/rivercanvas-lab/?m=graph)**　·　[下载离线版](https://github.com/Qwyllxan/rivercanvas-lab/archive/refs/heads/main.zip)

把一手牌拆成可编辑节点。修改对手的下注假设，比较跟注收益在哪个区间发生变化。建议用电脑打开。

[产品决策复盘](docs/product-decision.md)：节点画布的取舍、Agent 的适用条件和验收记录。

## 试一手牌

1. 在左下角的目标规划面板读取第一条方案，确认插入 10% 的锁定节点。
2. 再读取第二条方案，检查是否复用原节点。确认后比较 4% 至 16%，观察引擎怎样在临界区间补算。
3. 撤销本次改动，原来设定的 10% 应该保留。也可以直接在画布上修改、添加和连接节点。

网页版使用保存的模型计划，节点编辑、计算与撤销在浏览器中执行。使用预设牌面及策略数据，适合复盘假设分析。无需账号。下载后解压并打开 index.html。

## 项目结构

- [节点和连线](graph.js) · [画布交互](app.js) · [计算调度](calc.js) · [报告](report.js)
- [规划与执行检查](agent.js) · [目标面板](open.js) · [规划提示词](planner.txt)
- [规划验收台](plans.html) · [最小撤销样例](minimal.html)

## 验收

Node.js 20+ 执行 `node --test test.js`。覆盖预览隔离、过期修改、撤销及 24 道规划记录。浏览器主流程按上面的步骤复现。策略数据来自 GTOpen，转换为浏览器脚本，见 [Apache 2.0 许可](LICENSE-GTOpen.txt)。
