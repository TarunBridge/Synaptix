/**
 * Image handling for profile photos.
 *
 * Shared by onboarding and the account screen so the storage format is
 * identical in both places — a 256px centre-cropped JPEG. Camera-roll photos
 * are routinely 3–5 MB, which would exhaust the localStorage quota within a
 * couple of saves and, in production, waste bandwidth on every sync.
 */

export const AVATAR_DIM = 256
const JPEG_QUALITY = 0.82
const MAX_INPUT_BYTES = 12 * 1024 * 1024

export async function processAvatar(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file.')
  if (file.size > MAX_INPUT_BYTES) throw new Error('That image is larger than 12 MB.')

  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Could not read that image.'))
      el.src = url
    })

    const side = Math.min(img.width, img.height)
    const canvas = document.createElement('canvas')
    canvas.width = AVATAR_DIM
    canvas.height = AVATAR_DIM
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Image processing is unavailable on this device.')

    ctx.drawImage(
      img,
      (img.width - side) / 2, (img.height - side) / 2, side, side,
      0, 0, AVATAR_DIM, AVATAR_DIM,
    )
    return canvas.toDataURL('image/jpeg', JPEG_QUALITY)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'U'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

// ── Name validation ──────────────────────────────────────────
/**
 * Names carry letters, spaces, hyphens, apostrophes and full stops. Digits are
 * stripped rather than rejected, so the field simply refuses them as you type.
 * \p{L} keeps every alphabet valid — this must not be an A–Z filter.
 */
export function stripDigits(value: string): string {
  return value.replace(/\d/g, '')
}

export function sanitiseName(value: string): string {
  return value.replace(/[^\p{L}\s'.\-]/gu, '')
}

export function validateName(value: string): string | null {
  const v = value.trim()
  if (v.length < 2) return 'Please enter your full name.'
  if (!/\p{L}/u.test(v)) return 'That does not look like a name.'
  if (/\d/.test(v)) return 'Numbers are not allowed in a name.'
  if (v.length > 80) return 'That name is too long.'
  return null
}

// ── Date of birth ────────────────────────────────────────────
/**
 * Adults only. Health data, symptom triage and professional verification all
 * assume an adult account holder; supporting minors would need guardian
 * consent and a separate clinical review of the Neutralizer.
 */
export const MIN_AGE = 18
export const MAX_AGE = 105

export function ageFrom(iso: string): number | null {
  if (!iso) return null
  const dob = new Date(iso)
  if (Number.isNaN(dob.getTime())) return null
  const now = new Date()
  let age = now.getFullYear() - dob.getFullYear()
  const m = now.getMonth() - dob.getMonth()
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age--
  return age
}

export function validateDob(iso: string): string | null {
  if (!iso) return 'Please enter your date of birth.'
  const dob = new Date(iso)
  if (Number.isNaN(dob.getTime())) return 'That is not a valid date.'
  if (dob.getTime() > Date.now()) return 'That date is in the future.'
  const age = ageFrom(iso)
  if (age === null) return 'That is not a valid date.'
  if (age > MAX_AGE) return `Our oldest accounts are ${MAX_AGE}. Please check that date.`
  if (age < MIN_AGE) return `You must be ${MIN_AGE} or older to create an account.`
  return null
}

/** Latest date that satisfies the minimum age, for the picker's max attribute. */
export function maxDobIso(): string {
  const d = new Date()
  d.setFullYear(d.getFullYear() - MIN_AGE)
  return d.toISOString().slice(0, 10)
}

/**
 * Earliest date that satisfies the maximum age.
 *
 * Android's date picker opens on "today" and scrolls from the selected year,
 * so without a floor the year list started at whatever it liked and let a user
 * pick a birth year that made them 120. The picker now stops at 105.
 */
export function minDobIso(): string {
  const d = new Date()
  d.setFullYear(d.getFullYear() - MAX_AGE)
  return d.toISOString().slice(0, 10)
}
