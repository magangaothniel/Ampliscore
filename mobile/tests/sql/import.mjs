// From the repository root with PGlite on NODE_PATH, as in web/tests/browser/README.md.
import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {createSharingDatabase} from '../../../web/tests/sql/sharing-db.cjs'
import {reviewRows, prepareRows} from '../../lib/syllabus.ts'

test('the mobile draft saves once, rolls back incomplete work and respects the free limit', async t=>{
  const db = await createSharingDatabase()
  t.after(()=>db.close())
  await db.exec(readFileSync('web/src/lib/migrations/2026-12-20-mobile-import.sql','utf8'))
  await db.exec(`
    grant usage on schema auth to authenticated;
    grant select,update on profiles to authenticated;
    grant select,insert on courses,grade_categories,assignments to authenticated;
  `)
  const owner = randomUUID(), peer = randomUUID(), key = randomUUID()
  await db.query("insert into profiles(id,email) values ($1,'a@example.invalid'),($2,'b@example.invalid')",[owner,peer])
  const rows = reviewRows({categories:[{name:'Labs'}], assignments:[
    {title:'Lab 1',category:'Labs',points_possible:20,due_date:'2027-02-01'}
  ]})
  const categories = prepareRows([{name:'Labs',weight:'100'}],rows)
  const draft = {name:'Biology',year:2027,semester:'Spring',credits:3,categories}
  const save = (user,course,data=draft)=>db.transaction(async tx=>{
    await tx.exec('set local role authenticated')
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[user])
    const result=await tx.query("select save_mobile_syllabus($1,$2) as id",[course,JSON.stringify(data)])
    return result.rows[0].id
  })
  const bad=structuredClone(draft)
  bad.categories[0].assignments[0].due='not a date'
  await assert.rejects(save(owner,key,bad), /timestamp/)
  assert.deepEqual((await db.query('select id from courses')).rows,[])
  assert.equal(await save(owner,key),key)
  await db.query("insert into courses(user_id,name) select $1,'Extra '||n from generate_series(1,3)n",[owner])
  assert.equal(await save(owner,key),key)
  await assert.rejects(save(owner,randomUUID()), /Course limit/)
  assert.notEqual(await save(peer,randomUUID()),key)
  const result=await db.query('select name,grade,max_grade::int,completed from assignments where user_id=$1',[owner])
  assert.deepEqual(result.rows,[{name:'Lab 1',grade:null,max_grade:20,completed:false}])
})
