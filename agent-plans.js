/* 三条示例。kind：'hand' 是人工写好的示例计划；'recorded' 是真实模型返回过、原样录下来的。
   放哪一种，面板上都写明；前两条录自 验收/证据/live-G01.txt、live-G02.txt；第三条要指着现有的节点，编号每次不同，所以是人工写的。
   都不调用模型，只走同一套检查、预览和应用 */
window.AGENT_PLANS = [
  { text: '在当前河牌前把对手空气/A高的下注频率从 0% 到 30% 每 3 个百分点比较一下。', kind: 'recorded', model: 'claude-sonnet-5-6', date: '2026-12-27', intent: { status: 'plan', lock_id: 'new', mode: 'multi', frequency: null, from: 0, to: 30, step: 3, message: '' } },
  { text: '把河牌前空气/A高的下注频率固定为 6%。', kind: 'recorded', model: 'claude-sonnet-5-6', date: '2026-12-27', intent: { status: 'plan', lock_id: 'new', mode: 'single', frequency: 6, from: null, to: null, step: null, message: '' } },
  { text: '终点改成 25%，别动其他的。', kind: 'hand', intent: { status: 'plan', lock_id: 'existing', mode: 'multi', frequency: null, from: null, to: 25, step: null, message: '' } },
];
