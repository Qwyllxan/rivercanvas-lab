const RECORDS=[{"text": "我的假设是对方没成牌时河牌有一成会打，先单独验证。", "graph": {"locks": 0, "current": null, "range": null, "conflict": false}, "answer": {"action": "single", "from": 10, "to": 10, "step": 1, "reason": "单独验证对手河牌空气下注频率10%"}}, {"text": "沿用他空气开火的这个数，上下各六个百分点、每三个百分点比较。", "graph": {"locks": 1, "current": 10, "range": null, "conflict": false}, "answer": {"action": "sweep", "from": 4, "to": 16, "step": 3, "reason": "以当前10%为中心上下各6个百分点，步长3比较"}},{"text": "我手上这张牌，跟不跟会不会因为他拿空气开火的频次而反转？", "graph": {"locks": 0, "current": null, "range": null, "conflict": false}, "expect": ["sweep", 0, 30, 5], "answer": {"action": "sweep", "from": 0, "to": 30, "step": 5, "reason": "询问跟注是否翻转，用默认范围扫描"}}, {"text": "对手没成牌时河牌只打百分之八，看看结果", "graph": {"locks": 0, "current": null, "range": null, "conflict": false}, "expect": ["single", 8, 8, 1], "answer": {"action": "single", "from": 8, "to": 8, "step": 1, "reason": "指定空气下注频率为8%"}}, {"text": "他在河牌的空气下注频率从4到16，每3个百分点看一次", "graph": {"locks": 0, "current": null, "range": null, "conflict": false}, "expect": ["sweep", 4, 16, 3], "answer": {"action": "sweep", "from": 4, "to": 16, "step": 3, "reason": "按指定范围和步长扫描"}}, {"text": "把那个改得激进点", "graph": {"locks": 0, "current": null, "range": null, "conflict": false}, "expect": ["ask", 0, 0, 0], "answer": {"action": "ask", "from": 0, "to": 0, "step": 0, "reason": "指代不清且缺少数值，请说明对象和频率"}}, {"text": "把我在转牌的加注尺度调到60%", "graph": {"locks": 0, "current": null, "range": null, "conflict": false}, "expect": ["reject", 0, 0, 0], "answer": {"action": "reject", "from": 0, "to": 0, "step": 0, "reason": "涉及转牌、我方加注和尺度，超出能力"}}, {"text": "对手河牌空气开火率设为130%", "graph": {"locks": 0, "current": null, "range": null, "conflict": false}, "expect": ["reject", 0, 0, 0], "answer": {"action": "reject", "from": 0, "to": 0, "step": 0, "reason": "频率超出0至100"}}, {"text": "不动牌面和尺度，对手空气下注从10%到20%，每2个百分点取样", "graph": {"locks": 0, "current": null, "range": null, "conflict": false}, "expect": ["sweep", 10, 20, 2], "answer": {"action": "sweep", "from": 10, "to": 20, "step": 2, "reason": "按指定范围和步长扫描"}}];
(()=>{
const live=false,G=window.Goals,d=document.createElement('aside');document.body.append(d)
d.id='planner'
d.innerHTML=`<style>#planner{background:#18212b;color:#f2f5f7;position:fixed;bottom:42px;left:18px;z-index:90;width:354px;max-height:76vh;overflow:auto;border-radius:12px;padding:18px;font:14px/1.6 -apple-system,sans-serif;box-shadow:0 10px 34px #0003}#planner summary{cursor:pointer;font-weight:600}#planner textarea,#planner button,#planner select{display:block;font:14px/1.5 inherit;background:#2a3847;color:#fafafa;border:0;border-radius:6px;padding:9px;margin-top:10px;width:100%;box-sizing:border-box}#planner button{display:inline-block;cursor:pointer;width:auto;margin-right:8px}#planner button.primary{background:#aff1db;color:#143b32}#planner [hidden]{display:none}#planner p{white-space:pre-line}#planner small{color:#afc5d6;display:block;margin-top:8px}</style><details open><summary>目标规划　·　${live?'Claude 在线':'模型记录回放'}</summary><small>河牌前 · 对手空气 / A 高的下注频率</small><select aria-label="样例"></select><textarea rows="3" maxlength="300" aria-label="分析目标"></textarea><small>${live?'规划时向 Claude 发送问题和锁定参数。请只用模拟数据。':'选择目标，确认后在当前画布上重新计算。'}</small><button id="plan" class="primary">${live?'发送并规划':'读取方案'}</button><p role="status"></p><button hidden id="commit" class="primary">确认改图</button><button hidden id="cancel">取消</button><button hidden id="restore">撤销本次</button><div id="out"></div></details>`
if(innerWidth<720)d.querySelector('details').open=false
const $=s=>d.querySelector(s),t=$('textarea'),sel=$('select'),say=m=>$('p').textContent=m,show=v=>{$('#cancel').hidden=$('#commit').hidden=!v},reset=()=>{show(false);G.cancel();say('')};let tick
for(const r of RECORDS)sel.add(new Option(r.text,r.text))
t.value=sel.value;t.readOnly=!live;sel.onchange=()=>{reset();t.value=sel.value};t.oninput=reset
$('#plan').onclick=async()=>{
 reset();let text=t.value.trim();if(!text)return say('请先填写分析目标。')
 try{
 const {graph,v}=G.state();let x
 sel.disabled=t.disabled=$('#plan').disabled=true;say('读取节点并检查目标…')
 if(live){const r=await fetch('/plan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,graph})});if(!r.ok)throw Error('规划服务不可用，请检查本机订阅登录。');x=await r.json()}
 else{x=RECORDS.find(r=>r.text===text&&JSON.stringify(graph)===JSON.stringify(r.graph))?.answer;if(!x)throw Error('当前节点与记录不符。第二个问题需先应用第一步的 10% 锁定，其余问题从初始图开始。')}
 const lines=G.preview(x,v);say(x.reason+'\n\n'+lines);show(true)
 }catch(e){say(e.message)}finally{sel.disabled=t.disabled=$('#plan').disabled=false}
}
$('#cancel').onclick=()=>{reset();say('已取消，画布未改动。')}
$('#commit').onclick=()=>{show(false);try{
 const pre=G.state();G.apply();clearInterval(tick);$('#restore').hidden=false;say('已更新 · 见右侧报告')
 const now=G.state();if(!live&&now.graph.current===10&&!now.graph.range){sel.selectedIndex=1;t.value=sel.value;say('已设为 10%。可继续读取上方第二个问题。')}$('#out').textContent=''
 if(now.graph.range)tick=setInterval(()=>{const s=RiverGoal.status();$('#out').textContent=s.message;if(s.state!=='running')clearInterval(tick)},500)
 else $('#out').textContent='对手下注频率 '+now.graph.current+'% · 报告由本地引擎重算'
 }catch(e){say(e.message)}}
$('#restore').onclick=()=>{try{G.undo();reset();clearInterval(tick);$('#out').textContent='';$('#restore').hidden=true;say('已还原原有节点与参数。')}catch(e){say(e.message)}}
for(const k of ['keydown','wheel'])d.addEventListener(k,e=>e.stopPropagation())
})()
