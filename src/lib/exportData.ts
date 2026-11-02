// ─────────────────────────────────────────────────────────────
// Export a person's own data as a file they can keep.
//
// WHY THIS IS NOT A BLOB DOWNLOAD
//   Inside the Android app the page is served from local files by a WebView, and
//   an <a download> of a blob URL simply does nothing there - the tap looked
//   successful and no file was written anywhere. So the export now goes through
//   the real platform path:
//
//     1. @capacitor/filesystem writes the JSON and a readable .txt into the
//        app's Documents folder, which the user owns and can browse.
//     2. @capacitor/share offers it to the phone - Save to Files, email, Drive,
//        WhatsApp - so it leaves the app in one tap.
//     3. In a browser (development), it falls back to an object-URL download.
//
//   DOMAIN SEPARATION IS KEPT: health and training are exported in separate
//   sections, never joined into one record about a person. That is the same
//   boundary the database enforces.
// ─────────────────────────────────────────────────────────────
import type { AppState } from './types'
import {
  TERMS_SECTIONS, PRIVACY_SECTIONS,
  APP_TERMS_VERSION, APP_PRIVACY_VERSION, LEGAL_EFFECTIVE,
} from './legal'

export interface ExportResult {
  ok: boolean
  /** Where it went, for the confirmation line. */
  message: string
  files: string[]
}

interface CapacitorPlugins {
  Filesystem?: {
    writeFile: (opts: {
      path: string; data: string; directory: string; encoding?: string; recursive?: boolean
    }) => Promise<{ uri: string }>
    getUri: (opts: { path: string; directory: string }) => Promise<{ uri: string }>
  }
  Share?: {
    share: (opts: { title?: string; text?: string; url?: string; dialogTitle?: string }) => Promise<unknown>
    canShare?: () => Promise<{ value: boolean }>
  }
}

function plugins(): CapacitorPlugins {
  const w = window as unknown as { Capacitor?: { Plugins?: CapacitorPlugins } }
  return w.Capacitor?.Plugins ?? {}
}

/** Strip anything that would be an odd filename on Android. */
function stamp(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`
}

/**
 * Who is this? The export is role-aware, because what a person is entitled to
 * receive differs between the two experiences:
 *
 *   patient   - lab work only, plus the documents they agreed to
 *   trainee   - lab work and training history, plus the documents
 *
 * A patient has no training data to export, and a trainee's export must not
 * pretend otherwise. The screen names the patient's export "blood work" for the
 * same reason.
 */
function isMedical(s: AppState): boolean {
  return s.identity?.experience === 'MEDICAL_TRAINEE' || (s.identity?.role ?? 'PATIENT') !== 'PATIENT'
}

/** Which consents this account gave, and when. */
function consentsDocument(): string {
  const lines: string[] = []
  lines.push('SYNAPTIX - CONSENTS YOU HAVE GIVEN')
  lines.push(`Exported ${new Date().toLocaleString('en-ZA')}`)
  lines.push('')
  lines.push(`Terms of Use             version ${APP_TERMS_VERSION}, effective ${LEGAL_EFFECTIVE}`)
  lines.push(`Privacy Notice           version ${APP_PRIVACY_VERSION}, effective ${LEGAL_EFFECTIVE}`)
  lines.push('Health information       consent given at signup, withdrawable in Profile, Consents')
  lines.push('De-identified research   optional, default off')
  lines.push('Product updates          optional, default off')
  lines.push('')
  lines.push('Withdrawing the health consent stops the app showing results and trends.')
  lines.push('Withdrawing an optional consent takes effect immediately and does not affect the rest of the account.')
  return lines.join('\n')
}

/** One legal document, as its own file. */
function legalFile(
  title: string,
  version: string,
  sections: { heading?: string; body: string }[],
): string {
  const rule = '\u2500'.repeat(60)
  const out: string[] = []
  out.push(`SYNAPTIX - ${title.toUpperCase()}`)
  out.push(`Version ${version}, effective ${LEGAL_EFFECTIVE}`)
  out.push(`Exported ${new Date().toLocaleString('en-ZA')}`)
  out.push('')
  out.push(rule)
  for (const b of sections) {
    out.push('')
    if (b.heading) out.push(b.heading.toUpperCase())
    out.push(b.body)
  }
  return out.join('\n')
}

function termsDocument(): string {
  return legalFile('Terms of Use', APP_TERMS_VERSION, TERMS_SECTIONS)
}

function privacyDocument(): string {
  return legalFile('Privacy Notice', APP_PRIVACY_VERSION, PRIVACY_SECTIONS)
}

function bloodPayload(s: AppState) {
  return {
    application: 'Synaptix',
    exportedAt: new Date().toISOString(),
    format: 1,
    note: 'Health data and training data are separate domains and are not joined to each other. '
        + 'They are reproduced here as two independent sections for the same account holder.',
    identity: {
      legalName: s.identity?.legalName,
      displayName: s.identity?.displayName,
      dateOfBirth: s.identity?.dateOfBirth,
      email: s.auth?.email,
      phone: s.auth?.phone,
      role: s.identity?.role,
      verificationStatus: s.identity?.verificationStatus,
      saIdLastFour: s.identity?.saIdLastFour ?? null,
      saIdVerified: s.identity?.saIdVerified ?? null,
    },
    bloodWork: s.health,
    ...(isMedical(s) ? { training: s.training } : {}),
    documents: {
      termsOfUse: { version: APP_TERMS_VERSION, effective: LEGAL_EFFECTIVE },
      privacyNotice: { version: APP_PRIVACY_VERSION, effective: LEGAL_EFFECTIVE },
      note: 'The full text of each, plus the consents you gave, are written to the '
          + 'accompanying -terms-of-use.txt, -privacy-notice.txt and -consents.txt files.',
    },
    audit: s.audit,
  }
}

/** A plain-text version, because most people cannot read JSON. */
function bloodText(s: AppState): string {
  const lines: string[] = []
  const when = new Date().toLocaleString('en-ZA')
  lines.push('SYNAPTIX - my data')
  lines.push(`Exported ${when}`)
  lines.push('')
  lines.push('ACCOUNT')
  lines.push(`  Name: ${s.identity?.legalName ?? '-'}`)
  lines.push(`  Email: ${s.auth?.email ?? '-'}`)
  lines.push(`  Date of birth: ${s.identity?.dateOfBirth ?? '-'}`)
  lines.push(`  Role: ${(s.identity?.role ?? '-').replace(/_/g, ' ').toLowerCase()}`)
  lines.push(`  Verification: ${(s.identity?.verificationStatus ?? '-').replace(/_/g, ' ').toLowerCase()}`)
  lines.push('')
  lines.push('BLOOD WORK')
  lines.push(`  Lab panels: ${s.health.labs.length}`)
  for (const p of s.health.labs) {
    lines.push(`    - ${p.name}, collected ${new Date(p.collectedAt).toLocaleDateString('en-ZA')}, ${p.analytes.length} values`)
    for (const a of p.analytes) {
      lines.push(`        ${a.name}: ${a.value} ${a.unit} (usual range ${a.refLow}-${a.refHigh})`)
    }
  }
  lines.push(`  Breathing recordings: ${s.health.breathing.length}`)
  for (const b of s.health.breathing) {
    lines.push(`    - ${new Date(b.recordedAt).toLocaleDateString('en-ZA')}: ${b.breathsPerMin}/min, ${b.patternLabel}`)
  }
  lines.push(`  Symptom check-ins: ${s.health.symptoms.length}`)
  for (const e of s.health.symptoms) {
    lines.push(`    - ${new Date(e.createdAt).toLocaleDateString('en-ZA')}: ${e.symptoms.join(', ')} (intensity ${e.intensity}/10)`)
  }
  lines.push('')
  lines.push('This file holds blood work only. The terms you agreed to, and any training')
  lines.push('history, are separate exports, on purpose: they are separate domains.')
  return lines.join('\n')
}

/** Training history, on its own. */
function trainingText(s: AppState): string {
  const lines: string[] = []
  lines.push('SYNAPTIX - my training data')
  lines.push(`Exported ${new Date().toLocaleString('en-ZA')}`)
  lines.push('')
  const ti = s.training.identity
  lines.push('TRAINING IDENTITY')
  lines.push(`  Handle on the leaderboard: ${ti?.handle ?? '-'}`)
  lines.push(`  Edge Score: ${ti?.edgeScore ?? 0} of 1000`)
  lines.push(`  Personal best: ${ti?.personalBest ?? 0}%`)
  lines.push('')
  lines.push('SESSIONS')
  lines.push(`  Total: ${s.training.sessions.length}`)
  for (const t of s.training.sessions) {
    lines.push(`    - ${new Date(t.startedAt).toLocaleDateString('en-ZA')}: ${t.exerciseId}, ` +
               `precision ${Math.round(t.metrics.precision)}%, stability ${Math.round(t.metrics.stability)}%, ` +
               `edge +${t.edgeDelta}`)
  }
  lines.push('')
  lines.push('This file holds training data only, and it is never joined to your blood work.')
  return lines.join('\n')
}

/**
 * Which slice of the record to write.
 *
 *   blood    - laboratory panels, breathing and symptom check-ins
 *   training - exercise sessions and scores (trainee accounts only)
 *   legal    - Terms of Use, Privacy Notice and the consents given
 *
 * Three separate exports rather than one bundle, because a person asking for their
 * blood work should not have to receive a file full of legalese, and a person asking
 * for the terms they agreed to should not have to hand over health data to get them.
 */
export type ExportPart = 'blood' | 'training' | 'legal'

export async function exportMyData(s: AppState, part: ExportPart = 'blood'): Promise<ExportResult> {
  const tag = stamp()

  // The file name says what is inside it, so nobody has to open it to find out.
  const base =
    part === 'blood' ? `synaptix-blood-work-${tag}`
    : part === 'training' ? `synaptix-training-data-${tag}`
    : `synaptix-terms-and-privacy-${tag}`

  const files: { name: string; body: string; mime: string }[] =
    part === 'blood'
      ? [
          { name: `${base}.txt`, body: bloodText(s), mime: 'text/plain' },
          { name: `${base}.json`, body: JSON.stringify(bloodPayload(s), null, 2), mime: 'application/json' },
        ]
      : part === 'training'
      ? [
          { name: `${base}.txt`, body: trainingText(s), mime: 'text/plain' },
          { name: `${base}.json`, body: JSON.stringify({ exportedAt: new Date().toISOString(), training: s.training }, null, 2), mime: 'application/json' },
        ]
      : [
          { name: `${base}-terms-of-use.txt`, body: termsDocument(), mime: 'text/plain' },
          { name: `${base}-privacy-notice.txt`, body: privacyDocument(), mime: 'text/plain' },
          { name: `${base}-consents.txt`, body: consentsDocument(), mime: 'text/plain' },
        ]

  const { Filesystem, Share } = plugins()

  // 1. Native: write the files, then hand them to the phone.
  if (Filesystem) {
    try {
      const written: string[] = []
      for (const f of files) {
        await Filesystem.writeFile({
          path: `Synaptix/${f.name}`, data: f.body,
          directory: 'DOCUMENTS', encoding: 'utf8', recursive: true,
        })
        written.push(f.name)
      }

      if (Share?.share) {
        const { uri } = await Filesystem.getUri({
          path: `Synaptix/${files[0].name}`, directory: 'DOCUMENTS',
        })
        try {
          await Share.share({
            title: part === 'legal' ? 'My terms and privacy notice' : `My Synaptix ${part === 'blood' ? 'blood work' : 'training data'}`,
            text: part === 'legal'
              ? 'The Terms of Use and Privacy Notice I agreed to.'
              : `My Synaptix ${part === 'blood' ? 'blood work' : 'training data'}.`,
            url: uri,
            dialogTitle: 'Save or send',
          })
        } catch { /* dismissed; the files are already saved */ }
      }
      return {
        ok: true,
        message: `Saved ${written.length} file${written.length === 1 ? '' : 's'} to Documents/Synaptix: ${written.join(', ')}.`,
        files: written,
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return { ok: false, message: `Could not save the file: ${msg}`, files: [] }
    }
  }

  // 2. Browser (development only).
  try {
    for (const f of files) {
      const u = URL.createObjectURL(new Blob([f.body], { type: f.mime }))
      const el = document.createElement('a')
      el.href = u; el.download = f.name
      document.body.appendChild(el); el.click(); el.remove()
      setTimeout(() => URL.revokeObjectURL(u), 4000)
    }
    return { ok: true, message: `Downloaded ${files.map((f) => f.name).join(', ')}.`,
             files: files.map((f) => f.name) }
  } catch {
    return { ok: false, message: 'This device would not let the files be saved.', files: [] }
  }
}
