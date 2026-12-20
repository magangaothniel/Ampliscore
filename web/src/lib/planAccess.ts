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

export function referralProgress(count = 0, passes = passesEnabled) {
  const remaining = Math.max(0, 3 - count)
  const reward = passes ? "one free month of Pro" : "Pro for free"
  const message = remaining === 0
    ? "You reached the referral goal. You can still invite classmates."
    : `Invite ${remaining}${count > 0 ? " more" : ""} ${remaining === 1 ? "friend" : "friends"} to sign up and get ${reward}.`
  return { remaining, message }
}
