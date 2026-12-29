const {test}=require('node:test'),a=require('node:assert/strict')
const {canvas,report}=require('./core')
test('预览不写入',()=>{const c=canvas(),x=c.read();c.preview([6]);a.deepEqual(x,c.read())})
test('提交后撤销保留手动值',()=>{const c=canvas();c.preview([9]).apply();c.preview([6,14]).apply();c.undo();a.deepEqual(c.read(),[report(9)])})
test('旧预览不可提交',()=>{const c=canvas(),p=c.preview([6]);c.preview([9]).apply();a.throws(p.apply)})
test('不外推未测点',()=>a.throws(()=>report(10)))
test('两档之间发生符号变化',()=>a.ok(report(13).callEV<0&&report(14).callEV>0))
test('批量中任一点无效时原图不变',()=>{const c=canvas();a.throws(()=>c.preview([6,8]));a.deepEqual(c.read(),[report(17)])})

test('24 条规划记录逐项匹配，范围可执行',()=>{
 const items=require('./plans');a.equal(items.length,24)
 for(const {answer:x,expect,graph:g} of items){
 a.deepEqual([x.action,x.from,x.to,x.step],expect)
 if(x.action==='sweep'){a.ok(x.from>=0&&x.to<=100&&x.from<x.to&&x.step>0);a.equal((x.to-x.from)%x.step,0);a.ok((x.to-x.from)/x.step<=20)}
 if(g.conflict||g.locks>1)a.equal(x.action,'ask')
 }
})
