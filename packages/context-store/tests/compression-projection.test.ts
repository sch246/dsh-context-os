import test from 'node:test'
import assert from 'node:assert/strict'
import { materializeGraph, planCompressionInGraph } from '../src/index.ts'

test('frozen occurrences are not read or billed, even in a nested group', () => {
  const nodes = Object.fromEntries([...'SABCDE'].map(id => [id, {id, kind:'context', title:id, pinned:id === 'C'}]))
  const group = {id:'g', kind:'container', title:'g', children:[...'SABCDE'], childSlotIds:[...'sabcde'],
    compression:{summarySlotId:'s', frozenSlotIds:[...'abde']}}
  const outer = {id:'outer',kind:'container',title:'outer',children:['g','A'],childSlotIds:['inner','outside']}
  const graph = {nodes:{...nodes,g:group,outer},placements:{p:{id:'p',nodeId:'outer',parentId:null}},
    activeCursor:{kind:'placement',placementId:'p'},slices:{}}
  const read = (id:string) => {
    assert.ok(['S','C','A'].includes(id), 'unexpected body read: '+id)
    return {text:id}
  }
  const result = materializeGraph(graph,{readNodeBody:read})
  assert.deepEqual(result.messages.map(m=>m.nodeId),['S','C','A'])
  const plain = {...outer,children:['S','C','A'],childSlotIds:['one','two','three']}
  const expected = materializeGraph({...graph,nodes:{...nodes,outer:plain}},{readNodeBody:read})
  assert.equal(result.totalEstimatedTokens,expected.totalEstimatedTokens)
  assert.deepEqual(result.prefixHashes,expected.prefixHashes)
})

test('hidden continuation from a retained pin changes force eligibility', () => {
  const nodes = Object.fromEntries([...'BCDE'].map(id => [id, {id,kind:'context',title:id,pinned:id === 'C'}]))
  const graph = {nodes,activeCursor:{kind:'placement',placementId:'d'},slices:{},placements:{
    b:{id:'b',nodeId:'B',parentId:null},c:{id:'c',nodeId:'C',parentId:'b'},
    d:{id:'d',nodeId:'D',parentId:'c'},x:{id:'x',nodeId:'E',parentId:'c',omitted:true},
  }}
  const full = planCompressionInGraph(graph,['b','c','d'])
  assert.deepEqual(full.frozenPlacementIds,['b','d'])
  assert.deepEqual(full.branchImpact,{kind:'middle',affectedBranchCount:1})
  assert.equal(planCompressionInGraph(graph,['b','c']).branchImpact.kind,'end')
  assert.equal(planCompressionInGraph(graph,['b']).branchImpact.kind,'none')
})
