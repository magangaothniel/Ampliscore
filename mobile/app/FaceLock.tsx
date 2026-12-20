import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, AppState, Button, Platform, Switch, Text, View } from 'react-native'
import { requireOptionalNativeModule } from 'expo-modules-core'
import * as SecureStore from 'expo-secure-store'
import { supabase } from '../lib/supabase'

const LockContext = createContext<{ enabled:boolean; toggle:()=>void; busy:boolean } | null>(null)
const supported = Platform.OS === 'ios' && !!requireOptionalNativeModule('ExpoLocalAuthentication')

export function FaceLockSetting() {
  const lock = useContext(LockContext)
  if (!lock) return null
  return <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingVertical:16}}>
    <Text style={{flex:1}}>Require Face ID or device passcode when reopening Ampliscore</Text>
    <Switch accessibilityLabel="Require Face ID" value={lock.enabled} disabled={lock.busy} onValueChange={lock.toggle} />
  </View>
}

export default function FaceLock({ userId, children }: {userId?:string;children:ReactNode}) {
  const [enabled,setEnabled] = useState<boolean | null>(null)
  const [locked,setLocked] = useState(true)
  const [busy,setBusy] = useState(false)
  const background = useRef(0)
  const key = 'ampliscore.lock.' + userId

  useEffect(() => {
    if (!userId || !supported) return
    let active = true
    SecureStore.getItemAsync(key).then(value => {
      if (active) setEnabled(value === 'on')
    }).catch(() => { if (active) setEnabled(true) })
    const sub = AppState.addEventListener('change', state => {
      if (state === 'background') {
        background.current++
        setLocked(true)
      }
    })
    return () => { active = false; sub.remove() }
  },[userId,key])

  async function verify(toggle:boolean) {
    if (busy) return
    setBusy(true)
    const sequence = background.current
    try {
      const auth = await import('expo-local-authentication')
      if (toggle && !enabled && (!(await auth.supportedAuthenticationTypesAsync()).includes(auth.AuthenticationType.FACIAL_RECOGNITION)
        || !await auth.isEnrolledAsync())) {
        Alert.alert('Set up Face ID in Settings first.')
        return
      }
      const result = await auth.authenticateAsync({promptMessage:'Unlock Ampliscore',fallbackLabel:'Use passcode'})
      if (!result.success || sequence !== background.current) return
      if (toggle) {
        await SecureStore.setItemAsync(key,enabled ? 'off' : 'on')
        setEnabled(!enabled)
      }
      if (sequence === background.current) setLocked(false)
    } catch { Alert.alert('Could not verify your identity. Try again.') }
    finally { setBusy(false) }
  }

  if (!userId || !supported) return <>{children}</>
  if (enabled === null || (enabled && locked)) return (
    <View style={{flex:1,backgroundColor:'#F5F3FF',alignItems:'center',justifyContent:'center',gap:18}}>
      <Text style={{fontSize:24,fontWeight:'700'}}>Ampliscore</Text>
      {enabled && <>
        <Button title="Unlock with Face ID" disabled={busy} onPress={()=>verify(false)} />
        <Button title="Sign out" disabled={busy} onPress={()=>supabase.auth.signOut({scope:'local'})} />
      </>}
    </View>
  )
  return <LockContext.Provider value={{enabled,busy,toggle:()=>verify(true)}}>{children}</LockContext.Provider>
}
