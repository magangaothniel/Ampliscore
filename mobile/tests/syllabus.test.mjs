import assert from 'node:assert/strict'
import test from 'node:test'
import {reviewRows,prepareRows} from '../lib/syllabus.ts'

const cats = [{name:'Labs',weight:'100'}]
const rows = reviewRows({categories:cats,assignments:[{title:'Lab', category:' labs ',due_date:'2027-02-09',points_possible:10}]})
test('import preserves due date and points without scores',()=>{
  const [a] = prepareRows(cats,rows)[0].assignments
  assert.equal(a.points,10)
  assert.equal(new Date(a.due).getDate(),9)
  assert.equal('grade' in a,false)
  assert.equal(prepareRows(cats,[{...rows[0],include:false}])[0].assignments.length,0)
})
test('import blocks unmatched categories, invalid dates and incomplete weights',()=>{
  assert.throws(()=>prepareRows(cats,[{...rows[0],category:-1}]))
  assert.throws(()=>prepareRows(cats,[{...rows[0],date:'2027-02-30'}]))
  assert.throws(()=>prepareRows([{name:'Lab',weight:'50'}],rows))
})

test('ambiguous grading categories cannot silently misassign a score', () => {
  assert.throws(() => prepareRows([{name:'Labs',weight:'50'},{name:' labs ',weight:'50'}],[]), /unique/)
})
