import { useRef, useState } from 'react'
import { Alert, Button, Modal, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native'
import { requireOptionalNativeModule } from 'expo-modules-core'
import { supabase } from '../lib/supabase'
import { TERMS, currentTerm, defaultYearFor, yearsForTerm, type Term } from '../lib/terms'
import { type Parsed, reviewRows, prepareRows } from '../lib/syllabus'

const endpoint='https://ca-ampliscore-api.delightfulmoss-f563e496.centralus.azurecontainerapps.io/v1/syllabus/parse'
const types=['application/pdf','image/png','image/jpeg','image/webp']
const enabled=process.env.EXPO_PUBLIC_SYLLABUS_IMPORT==='true' && !!requireOptionalNativeModule('ExpoDocumentPicker') && !!requireOptionalNativeModule('ExpoCrypto')

export default function SyllabusImport({full,upgrade,refresh}:{full:boolean;upgrade:()=>void;refresh:()=>void}) {
  const [busy,setBusy]=useState(false)
  const [draft,setDraft]=useState<{id:string;owner:string;data:Parsed}|null>(null)
  const processing=useRef(false)
  if (!enabled) return null

  async function scan() {
    if (processing.current) return
    processing.current=true
    setBusy(true)
    try {
      const picker=await import('expo-document-picker')
      const result=await picker.getDocumentAsync({type:types,copyToCacheDirectory:true})
      if (result.canceled) return
      const file=result.assets[0]
      if (!file.mimeType || !types.includes(file.mimeType) || file.size===0 || (file.size??0)>15*1024*1024) {
        Alert.alert('Choose a PDF, PNG, JPEG or WebP up to 15 MB.')
        return
      }
      const {data:{session}}=await supabase.auth.getSession()
      if (!session) return Alert.alert('Please sign in again.')
      const {randomUUID}=await import('expo-crypto')
      const id=randomUUID()
      const body=new FormData()
      body.append('file',{uri:file.uri,name:file.name,type:file.mimeType} as unknown as Blob)
      const controller=new AbortController()
      const timer=setTimeout(()=>controller.abort(),120000)
      try {
        const response=await fetch(endpoint,{method:'POST',body,signal:controller.signal,
          headers:{Authorization:'Bearer '+session.access_token}})
        if (response.status===401) return Alert.alert('Your session expired. Sign in again.')
        if (response.status===422) return Alert.alert('No readable text found. Choose a clearer copy.')
        if (response.status===402) return upgrade()
        if (response.status===409) return Alert.alert('A scan is in progress. Try again shortly.')
        if (!response.ok) throw Error()
        const {syllabus}=await response.json()
        if (!syllabus?.course || !Array.isArray(syllabus.categories) || !Array.isArray(syllabus.assignments)) throw Error()
        const {data:current}=await supabase.auth.getSession()
        if (current.session?.user.id!==session.user.id) return Alert.alert('Sign in with the account that started this scan.')
        setDraft({owner:session.user.id,id,data:syllabus})
      } finally {clearTimeout(timer)}
    } catch {Alert.alert('Could not import syllabus','Check your connection and try a clear PDF or image.')}
    finally {processing.current=false;setBusy(false)}
  }

  return <View style={{marginHorizontal:20}}>
    <Button disabled={busy} title={busy?'Reading syllabus…':'Import Syllabus'} onPress={()=>full?upgrade():
      Alert.alert('Choose a syllabus','Azure stores and processes your file. A successful scan uses your free allowance even if you discard the draft.',[
        {text:'Cancel',style:'cancel'},{text:'Choose file',onPress:scan},
      ])} />
    {draft && <Review {...draft} close={()=>setDraft(null)} refresh={refresh} />}
  </View>
}

function Review({id,owner,data,close,refresh}:{id:string;owner:string;data:Parsed;close:()=>void;refresh:()=>void}) {
  const [name,setName]=useState(data.course.name)
  const [code,setCode]=useState(data.course.code??'')
  const [professor,setProfessor]=useState(data.course.instructor??'')
  const [credits,setCredits]=useState(String(data.course.credits??3))
  const initial=TERMS.find(t=>data.course.term?.toLowerCase().includes(t.toLowerCase()))??currentTerm()
  const [term,setTerm]=useState<Term>(initial)
  const [year,setYear]=useState(yearsForTerm(initial).find(y=>data.course.term?.includes(String(y)))??defaultYearFor(initial))
  const [cats,setCats]=useState(data.categories.map(c=>({name:c.name,weight:String(c.weight_percent)})))
  const [rows,setRows]=useState(()=>reviewRows(data))
  const [busy,setBusy]=useState(false)
  const total=cats.reduce((sum,c)=>sum+Number(c.weight),0)
  function discard() {
    if (!busy) Alert.alert('Discard your edits?', 'This scan won’t be saved.',[
      {text:'Keep editing',style:'cancel'},{text:'Discard',style:'destructive',onPress:close},
    ])
  }

  async function save() {
    if (busy) return
    if (!name.trim() || !Number.isInteger(+credits) || +credits<1 || +credits>30) return Alert.alert('Check the course name and credits.')
    let categories
    try {categories=prepareRows(cats,rows)}
    catch (error) {return Alert.alert(error instanceof Error ? error.message : 'Check the draft.')}
    setBusy(true)
    try {
      const {data:{user}}=await supabase.auth.getUser()
      if (user?.id!==owner) return Alert.alert('Please sign in again.')
      const {data:savedId,error}=await supabase.rpc('save_mobile_syllabus',{course_key:id,
        draft:{name:name.trim(),code,professor,semester:term,year,credits:+credits,categories}})
      if (error?.message==='Course limit') return Alert.alert('Your free course slots are full.')
      if (error || savedId!==id) throw Error()
      close()
      refresh()
      Alert.alert('Course imported','Your assignments are ready for scores.')
    } catch {Alert.alert('Could not confirm save','Check your connection and retry this draft.')}
    finally {setBusy(false)}
  }

  function field(label:string,value:string,onChangeText:(text:string)=>void) {
    return <View><Text>{label}</Text><TextInput accessibilityLabel={label} editable={!busy} style={styles.field}
      value={value} onChangeText={onChangeText} /></View>
  }
  return <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={discard}>
    <ScrollView contentContainerStyle={{padding:22,gap:10,paddingBottom:70}} keyboardShouldPersistTaps="handled">
      <Text style={styles.heading}>Review syllabus</Text>
      {field('Course',name,setName)}{field('Code',code,setCode)}{field('Instructor',professor,setProfessor)}
      {field('Credits',credits,setCredits)}
      <Text>{term} {year}</Text>
      <View style={styles.row}>{TERMS.map(t=><Button key={t} title={t} disabled={busy || t===term}
        onPress={()=>{setTerm(t);setYear(defaultYearFor(t))}} />)}</View>
      <View style={styles.row}>{yearsForTerm(term).map(y=><Button key={y} title={String(y)} disabled={busy || year===y} onPress={()=>setYear(y)} />)}</View>
      <Text style={styles.heading}>Grading weights · {Number(total.toFixed(6))}%</Text>
      {cats.map((c,i)=>{
        const change=(patch:Partial<typeof c>)=>setCats(cats.map((v,j)=>i===j?{...v,...patch}:v))
        return <View key={i}>
          {field('Category',c.name,name=>change({name}))}
          {field('Weight (%)',c.weight,weight=>change({weight}))}
          <Button title="Remove category" disabled={busy} onPress={()=>{
            setCats(cats.filter((_,j)=>j!==i))
            setRows(rows.map(r=>({...r,category:r.category===i?-1:r.category>i?r.category-1:r.category})))
          }} />
        </View>
      })}
      <Button disabled={busy} title="Add category" onPress={()=>setCats([...cats,{name:'',weight:''}])} />
      <Text style={styles.heading}>Assignments</Text>
      {rows.map((r,i)=>{
        const change=(patch:Partial<typeof r>)=>setRows(rows.map((v,j)=>i===j?{...v,...patch}:v))
        return <View key={i} style={{gap:6}}>
          <Text>{r.title}</Text><Switch accessibilityLabel={'Include '+r.title} value={r.include} disabled={busy} onValueChange={include=>change({include})}/>
          {r.include && <>
            {field('Title',r.title,title=>change({title}))}
            {field('Due date (YYYY-MM-DD)',r.date,date=>change({date}))}
            {field('Possible points',r.points,points=>change({points}))}
            <Text>Category · {cats[r.category]?.name || 'Choose one'}</Text>
            <View style={styles.row}>{cats.map((c,j)=><Button key={j} title={c.name||'Unnamed'} disabled={busy||j===r.category}
              onPress={()=>change({category:j})} />)}</View>
          </>}
        </View>
      })}
      {data.notes?.map((note,i)=><Text key={i}>{note}</Text>)}
      <Button disabled={busy} title={busy?'Saving…':'Import course'} onPress={save}/>
      <Button disabled={busy} title="Cancel" onPress={discard}/>
    </ScrollView>
  </Modal>
}

const styles=StyleSheet.create({
  field:{borderWidth:1,borderColor:'#DDD6FE',borderRadius:12,padding:12,marginVertical:6,fontSize:16},
  heading:{fontSize:20,fontWeight:'700',color:'#24193E'},
  row:{flexDirection:'row',flexWrap:'wrap',gap:4},
})
