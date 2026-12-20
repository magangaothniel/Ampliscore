type Profile = { is_pro?: boolean | null; is_beta?: boolean | null } | null | undefined

export const passesEnabled = process.env.NEXT_PUBLIC_PASSES === "true"

export function planAccess(profile: Profile, passes = passesEnabled) {
  const pro = Boolean(profile?.is_pro)
  const beta = Boolean(profile?.is_beta)
  return {
    pro,
    canPredict: pro || beta,
    canPlan: !passes || pro || beta,
    predictionCap: beta ? 10 : 50,
  }
}
