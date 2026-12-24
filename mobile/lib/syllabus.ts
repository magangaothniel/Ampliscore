export type Parsed = {
  course: { name:string; code:string|null; instructor:string|null; credits:number|null; term:string|null }
  categories: {name:string; weight_percent:number}[]
  assignments: {title:string; category:string; due_date:string|null; points_possible:number|null}[]
  notes:string[]
}

const normalize = (s:string) => s.trim().toLowerCase().replace(/\s+/g,' ')

export function reviewRows(data:Parsed) {
  return data.assignments.map(a=>{
    const matches = data.categories.map((c,i)=>normalize(c.name)===normalize(a.category) ? i : -1).filter(i=>i>=0)
    return {
      title:a.title, category:matches.length===1 ? matches[0] : -1,
      date:a.due_date ?? '', points:String(a.points_possible ?? 100), include:true,
    }
  })
}

export function prepareRows(categories:{name:string;weight:string}[], rows:ReturnType<typeof reviewRows>) {
  if (new Set(categories.map(c=>normalize(c.name))).size !== categories.length) {
    throw Error('Give each grading category a unique name.')
  }
  const sum = categories.reduce((total,c)=>total+Number(c.weight),0)
  if (Math.abs(sum-100)>0.000001 || !Number.isFinite(sum) ||
      categories.some(c=>!c.name.trim() || !c.weight.trim() || +c.weight<0)) throw Error('Enter category weights totaling 100%.')
  const selected = rows.filter(a=>a.include)
  if (selected.some(a=>!categories[a.category] || !a.title.trim() || !(+a.points>0) || !Number.isFinite(+a.points))) {
    throw Error('Check each assignment’s title, category and possible points.')
  }
  return categories.map((c,i)=>({
    name:c.name.trim(),weight:+c.weight,
    assignments:selected.filter(a=>a.category===i).map(a=>{
      const date = a.date.trim()
      if (date && (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
          new Date(date).toISOString().slice(0,10)!==date)) throw Error('Check dates. Use YYYY-MM-DD or leave blank.')
      return {title:a.title.trim(),points:+a.points,due:date ? new Date(date+'T23:59:00').toISOString() : null}
    }),
  }))
}
