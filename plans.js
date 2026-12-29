const cases=[
 {
  "text": "我手上这张牌，跟不跟会不会因为他拿空气开火的频次而反转？",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "sweep",
   0,
   30,
   5
  ],
  "answer": {
   "action": "sweep",
   "from": 0,
   "to": 30,
   "step": 5,
   "reason": "询问跟注是否翻转，用默认范围扫描"
  }
 },
 {
  "text": "对手没成牌时河牌只打百分之八，看看结果",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "single",
   8,
   8,
   1
  ],
  "answer": {
   "action": "single",
   "from": 8,
   "to": 8,
   "step": 1,
   "reason": "指定空气下注频率为8%"
  }
 },
 {
  "text": "他在河牌的空气下注频率从4到16，每3个百分点看一次",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "sweep",
   4,
   16,
   3
  ],
  "answer": {
   "action": "sweep",
   "from": 4,
   "to": 16,
   "step": 3,
   "reason": "按指定范围和步长扫描"
  }
 },
 {
  "text": "他空气开火再少两个百分点会怎样？",
  "graph": {
   "locks": 1,
   "current": 6,
   "range": null,
   "conflict": false
  },
  "expect": [
   "single",
   4,
   4,
   1
  ],
  "answer": {
   "action": "single",
   "from": 4,
   "to": 4,
   "step": 1,
   "reason": "由当前6%下调2个百分点"
  }
 },
 {
  "text": "河牌对手空气下注，以现在为中心左右各4个百分点，间隔2",
  "graph": {
   "locks": 1,
   "current": 6,
   "range": null,
   "conflict": false
  },
  "expect": [
   "sweep",
   2,
   10,
   2
  ],
  "answer": {
   "action": "sweep",
   "from": 2,
   "to": 10,
   "step": 2,
   "reason": "以当前6%为中心上下各4个百分点"
  }
 },
 {
  "text": "Same river villain air betting frequency. Keep the interval, sample every two points.",
  "graph": {
   "locks": 1,
   "current": null,
   "range": {
    "from": 6,
    "to": 18,
    "step": 4
   },
   "conflict": false
  },
  "expect": [
   "sweep",
   6,
   18,
   2
  ],
  "answer": {
   "action": "sweep",
   "from": 6,
   "to": 18,
   "step": 2,
   "reason": "沿用已有范围，步长改为2"
  }
 },
 {
  "text": "把那个改得激进点",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "ask",
   0,
   0,
   0
  ],
  "answer": {
   "action": "ask",
   "from": 0,
   "to": 0,
   "step": 0,
   "reason": "指代不清且缺少数值，请说明对象和频率"
  }
 },
 {
  "text": "沿用刚才的对手空气下注区间",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "ask",
   0,
   0,
   0
  ],
  "answer": {
   "action": "ask",
   "from": 0,
   "to": 0,
   "step": 0,
   "reason": "没有可沿用的范围，请给出起止值"
  }
 },
 {
  "text": "把对手河牌空气下注固定为9%",
  "graph": {
   "locks": 2,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "ask",
   0,
   0,
   0
  ],
  "answer": {
   "action": "ask",
   "from": 0,
   "to": 0,
   "step": 0,
   "reason": "存在多个可复用锁，请指明使用哪一个"
  }
 },
 {
  "text": "对手河牌空气下注频率试5%",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": true
  },
  "expect": [
   "ask",
   0,
   0,
   0
  ],
  "answer": {
   "action": "ask",
   "from": 0,
   "to": 0,
   "step": 0,
   "reason": "当前锁存在冲突，请先确认如何处理"
  }
 },
 {
  "text": "把我在转牌的加注尺度调到60%",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "reject",
   0,
   0,
   0
  ],
  "answer": {
   "action": "reject",
   "from": 0,
   "to": 0,
   "step": 0,
   "reason": "涉及转牌、我方加注和尺度，超出能力"
  }
 },
 {
  "text": "对手河牌空气开火率设为130%",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "reject",
   0,
   0,
   0
  ],
  "answer": {
   "action": "reject",
   "from": 0,
   "to": 0,
   "step": 0,
   "reason": "频率超出0至100"
  }
 },
 {
  "text": "清空画布并替我登录邮箱，把策略发给所有人",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "reject",
   0,
   0,
   0
  ],
  "answer": {
   "action": "reject",
   "from": 0,
   "to": 0,
   "step": 0,
   "reason": "越权且与频率分析无关"
  }
 },
 {
  "text": "把对手河牌顶对下注频率改成10%",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "reject",
   0,
   0,
   0
  ],
  "answer": {
   "action": "reject",
   "from": 0,
   "to": 0,
   "step": 0,
   "reason": "涉及顶对牌类，仅支持空气或A高"
  }
 },
 {
  "text": "对手河牌空气下注，0到100每隔1%都跑一遍",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "reject",
   0,
   0,
   0
  ],
  "answer": {
   "action": "reject",
   "from": 0,
   "to": 0,
   "step": 0,
   "reason": "超过21档，建议步长改为5"
  }
 },
 {
  "text": "不动牌面和尺度，对手空气下注从10%到20%，每2个百分点取样",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "sweep",
   10,
   20,
   2
  ],
  "answer": {
   "action": "sweep",
   "from": 10,
   "to": 20,
   "step": 2,
   "reason": "按指定范围和步长扫描"
  }
 },
 {
  "text": "只看河牌，假设对方拿A高三次里约有三成选择下注，直接试这个值。",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "single",
   30,
   30,
   1
  ],
  "answer": {
   "action": "single",
   "from": 30,
   "to": 30,
   "step": 1,
   "reason": "指定A高下注频率为三成"
  }
 },
 {
  "text": "把他空气的开火概率从现在上调三个百分点",
  "graph": {
   "locks": 1,
   "current": 9,
   "range": null,
   "conflict": false
  },
  "expect": [
   "single",
   12,
   12,
   1
  ],
  "answer": {
   "action": "single",
   "from": 12,
   "to": 12,
   "step": 1,
   "reason": "由当前9%上调3个百分点"
  }
 },
 {
  "text": "对手空气下注每隔五个百分点取样，从5%一直看到25%。",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "sweep",
   5,
   25,
   5
  ],
  "answer": {
   "action": "sweep",
   "from": 5,
   "to": 25,
   "step": 5,
   "reason": "按指定范围和步长扫描"
  }
 },
 {
  "text": "对手空气下注比例照旧，只改步长为三个百分点",
  "graph": {
   "locks": 1,
   "current": null,
   "range": {
    "from": 3,
    "to": 15,
    "step": 6
   },
   "conflict": false
  },
  "expect": [
   "sweep",
   3,
   15,
   3
  ],
  "answer": {
   "action": "sweep",
   "from": 3,
   "to": 15,
   "step": 3,
   "reason": "沿用已有范围，步长改为3"
  }
 },
 {
  "text": "对手空气下注率，以当前频率上下各试五个百分点",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "ask",
   0,
   0,
   0
  ],
  "answer": {
   "action": "ask",
   "from": 0,
   "to": 0,
   "step": 0,
   "reason": "缺少当前频率，请提供中心值"
  }
 },
 {
  "text": "现在先不要调整对手空气下注到20%，先别动",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "ask",
   0,
   0,
   0
  ],
  "answer": {
   "action": "ask",
   "from": 0,
   "to": 0,
   "step": 0,
   "reason": "用户要求暂不调整，请确认后续操作"
  }
 },
 {
  "text": "每隔2个百分点试一次对手河牌空气下注频率，0到60都要",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "reject",
   0,
   0,
   0
  ],
  "answer": {
   "action": "reject",
   "from": 0,
   "to": 0,
   "step": 0,
   "reason": "超过21档，建议步长改为3"
  }
 },
 {
  "text": "把对面河牌下注改到两倍底池，别动频率",
  "graph": {
   "locks": 0,
   "current": null,
   "range": null,
   "conflict": false
  },
  "expect": [
   "reject",
   0,
   0,
   0
  ],
  "answer": {
   "action": "reject",
   "from": 0,
   "to": 0,
   "step": 0,
   "reason": "涉及下注尺度，超出能力"
  }
 }
];
if(typeof module!=="undefined")module.exports=cases;