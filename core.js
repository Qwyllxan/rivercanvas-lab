// Measured points from a single, fixed synthetic review. No interpolation.
const points = {6:-15.6, 9:-8.9, 13:-1.6, 14:0.1, 15:1.7, 17:4.5}
function report(f) {
  if (!Number.isInteger(f) || !Object.hasOwn(points,f)) throw Error('仅支持示例中的已测点')
  return {frequency:f,callEV:points[f]}
}
function canvas() {
  let revision=0, state=[report(17)], history=[]
  const read=()=>structuredClone(state)
  return {
    read,
    preview(values){
      if (!values.length || new Set(values).size!==values.length) throw Error('请选择不同的频率')
      const next=values.map(report), base=revision
      return {rows:structuredClone(next),apply(){
        if(base!==revision)throw Error('画布已更新，请重新预览')
        history.push(state);state=next;revision++
      }}
    },
    undo(){if(history.length){state=history.pop();revision++}}
  }
}
if(typeof module!=='undefined')module.exports={canvas,report}
