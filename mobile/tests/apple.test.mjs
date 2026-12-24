import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {compileFunction} from 'node:vm'
import ts from 'typescript'

// Load the same client logic without initializing any Expo or payment SDK.
function load(name, mocks) {
  const source = readFileSync(new URL('../lib/' + name + '.ts', import.meta.url), 'utf8')
    .replace(/^const REVENUECAT_IOS_KEY = .*$/m, "const REVENUECAT_IOS_KEY = 'fixture'")
  const {outputText} = ts.transpileModule(source, {
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}
  })
  const modules = {'react-native':{Platform:{OS:'ios'}}, ...mocks}
  const exports = {}
  compileFunction(outputText,['require','exports','__DEV__','setTimeout'])(key => {
    assert.ok(Object.hasOwn(modules,key), key)
    return modules[key]
  },exports,false,callback=>callback())
  return exports
}

test('purchase and restore require the same account and Apple confirmation',async()=>{
  let account = 'student', source = 'stripe', cancelled = false, purchases = 0
  const info = {entitlements:{active:{pro:{}}}}
  const sdk = {
    configure() {},
    getAppUserID:async()=>account,
    async purchasePackage() {
      purchases++
      if (cancelled) throw {userCancelled:true}
      return {customerInfo:info}
    },
    restorePurchases:async()=>info,
  }
  const supabase = {
    auth:{
      getUser:async()=>({data:{user:{id:'student'}}}),
      getSession:async()=>({data:{session:{user:{id:account}}}}),
    },
    from:()=>({
      select(){return this},
      eq(){return this},
      maybeSingle:async()=>({data:{is_pro:true,pro_source:source}}),
    }),
  }
  const api = load('purchases',{'react-native-purchases':sdk,'./supabase':{supabase}})
  await api.initPurchases('student')
  account = 'different'
  assert.equal((await api.purchasePro({})).status,'error')
  assert.equal(purchases,0)
  account = 'student'
  cancelled = true
  assert.equal((await api.purchasePro({})).status,'cancelled')
  cancelled = false
  assert.equal((await api.purchasePro({})).status,'pending')
  source = 'apple'
  assert.equal((await api.restorePro()).status,'purchased')
  sdk.restorePurchases = async()=>{account='different';return info}
  assert.equal((await api.restorePro()).status,'pending')
})

test('Apple sign-in handles missing native support, cancellation and first name capture',async()=>{
  let supported = false, cancel = true, existing = '', failed = true
  const writes = []
  const auth = {
    AppleAuthenticationScope:{FULL_NAME:1,EMAIL:2},
    isAvailableAsync:async()=>true,
    async signInAsync(){
      if (cancel) throw {code:'ERR_REQUEST_CANCELED'}
      return {identityToken:'fixture',fullName:{givenName:'Demo',familyName:'Student'}}
    },
  }
  const supabase = {
    auth:{signInWithIdToken:async()=>({data:{user:{id:'student'}}})},
    from:()=>({
      select(){return this},eq(){return this},
      single:async()=>({data:{full_name:existing},error:failed}),
      update(data){writes.push(data);return this},
    }),
  }
  const api = load('appleAuth',{
    './nativeFeatures':{NATIVE_BUILD_READY:true},'./supabase':{supabase},
    'expo-modules-core':{requireOptionalNativeModule:()=>supported},
    'expo-apple-authentication':auth,
  })
  assert.equal(await api.isAppleSignInAvailable(),false)
  supported=true
  assert.equal(await api.isAppleSignInAvailable(),true)
  assert.equal((await api.signInWithApple()).cancelled,true)
  cancel=false
  await api.signInWithApple()
  failed=false
  existing='Chosen name'
  await api.signInWithApple()
  assert.equal(writes.length,0)
  existing=''
  assert.equal((await api.signInWithApple()).ok,true)
  assert.deepEqual(writes,[{full_name:'Demo Student'}])
})

test('iOS manifest declares Apple sign-in, biometric permission and native dependencies',()=>{
  const read = file=>JSON.parse(readFileSync(new URL('../'+file,import.meta.url),'utf8'))
  const {expo}=read('app.json')
  const deps=read('package.json').dependencies
  assert.equal(expo.ios.usesAppleSignIn,true)
  assert.ok(expo.plugins.includes('expo-apple-authentication'))
  const biometric=expo.plugins.find(plugin=>plugin[0]==='expo-local-authentication')
  assert.match(biometric[1].faceIDPermission,/Face ID/)
  for(const name of ['expo-local-authentication','expo-secure-store','expo-apple-authentication',
      'expo-crypto','expo-document-picker','react-native-purchases']) assert.ok(deps[name],name)
})
