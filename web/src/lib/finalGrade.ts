// Return the minimum hundredth that meets the target.
export function requiredFinal(current: number, target: number, weight: number) {
  if (![current, target, weight].every(n => Number.isFinite(n) && n >= 0 && n <= 100) || !weight) return null
  const required = (100 * target - current * (100 - weight)) / weight
  return Math.max(0, Math.ceil(Number((required * 100).toFixed(8))) / 100)
}
