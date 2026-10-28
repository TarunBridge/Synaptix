/**
 * South African ID number helpers.
 *
 * SA ID is 13 digits: YYMMDD SSS C A Z
 *  - YYMMDD : date of birth
 *  - SSS    : sequence (even = female historically, but do not enforce)
 *  - C      : citizenship (0 = SA citizen, 1 = permanent resident)
 *  - A      : usually 8 or 9
 *  - Z      : Luhn checksum over first 12
 *
 * We enforce only what we can prove locally:
 *  - length 13, all digits
 *  - Luhn checksum valid
 *  - YYMMDD is a real calendar date and matches the entered DOB if provided
 *  - not in the future, not impossibly old (120y)
 *
 * Full identity check happens server-side against the ID document the user
 * uploads and the lab linkage. This file just stops typos and cheap fakes
 * before they reach the review desk.
 */

/** Strip spaces/dashes, keep only digits. */
export function normaliseId(raw: string): string {
  return (raw || '').replace(/\D/g, '').slice(0, 13)
}

/** Format for display: 800101 5009 087 */
export function formatId(digits: string): string {
  const d = normaliseId(digits)
  if (d.length <= 6) return d
  if (d.length <= 10) return d.slice(0, 6) + ' ' + d.slice(6)
  return d.slice(0, 6) + ' ' + d.slice(6, 10) + ' ' + d.slice(10)
}

/** Masked for UI: •••• •• 1234 */
export function maskId(digits: string): string {
  const d = normaliseId(digits)
  if (d.length < 4) return 'Not provided'
  return '•••• •• ' + d.slice(-4)
}

/** Masked from last-four stored in DB. */
export function maskLastFour(lastFour: string | null | undefined): string {
  if (!lastFour || lastFour.length !== 4) return 'Not provided'
  return '•••• •• ' + lastFour
}

/**
 * Luhn check for SA ID.
 * Double every second digit from the right (excluding checksum), sum digits.
 */
export function luhnValid(id: string): boolean {
  if (!/^\d{13}$/.test(id)) return false
  const digits = id.split('').map(Number)
  let oddSum = 0
  let evenSum = 0
  for (let i = 0; i < 12; i++) {
    if (i % 2 === 0) oddSum += digits[i]
    else {
      const doubled = digits[i] * 2
      evenSum += Math.floor(doubled / 10) + (doubled % 10)
    }
  }
  const calc = (10 - ((oddSum + evenSum) % 10)) % 10
  return calc === digits[12]
}

/** Extract DOB as YYYY-MM-DD from YYMMDD, or null if invalid date. */
export function dobFromId(id: string): string | null {
  if (!/^\d{13}$/.test(id)) return null
  const yy = Number(id.slice(0, 2))
  const mm = Number(id.slice(2, 4))
  const dd = Number(id.slice(4, 6))
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null
  // Heuristic: if YY > current YY+1, assume 1900s, else 2000s. Works until 2100.
  const now = new Date()
  const curYY = now.getFullYear() % 100
  const century = yy > curYY + 1 ? 1900 : 2000
  const yyyy = century + yy
  const d = new Date(yyyy, mm - 1, dd)
  if (d.getFullYear() !== yyyy || d.getMonth() !== mm - 1 || d.getDate() !== dd) return null
  // Not future, not >120y ago
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  if (d > today) return null
  const min = new Date()
  min.setFullYear(min.getFullYear() - 120)
  if (d < min) return null
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${yyyy}-${pad(mm)}-${pad(dd)}`
}

/**
 * Full validation, returns error string or null if ok.
 * If dobIso is provided (YYYY-MM-DD from the DOB field), checks they match.
 */
export function validateSaId(raw: string, dobIso?: string): string | null {
  const id = normaliseId(raw)
  if (!id) return 'Enter your 13-digit SA ID number.'
  if (id.length !== 13) return 'An SA ID number is 13 digits.'
  if (!/^\d{13}$/.test(id)) return 'Use digits only.'
  if (!luhnValid(id)) return 'That ID number does not pass the checksum. Check for a typo.'
  const extracted = dobFromId(id)
  if (!extracted) return 'The first 6 digits are not a valid date of birth.'
  if (dobIso) {
    const a = dobIso.slice(0, 10)
    const b = extracted.slice(0, 10)
    if (a && b && a !== b) {
      return `The ID number encodes ${b}, which does not match the date of birth you entered (${a}).`
    }
  }
  return null
}

/** SHA-256 hex of the 13-digit ID, for server storage verification. */
export async function hashSaId(id: string): Promise<string> {
  const clean = normaliseId(id)
  const enc = new TextEncoder().encode(clean)
  const buf = await crypto.subtle.digest('SHA-256', enc)
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}
