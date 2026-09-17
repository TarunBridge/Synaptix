import { useNavigate } from 'react-router-dom'
import { useApp, experienceOf, logout } from '../lib/app'
import { can, professionalFeaturesUnlocked, type Permission } from '../lib/rbac'
import { Card, Icon } from './ui'

const WATCHED: Permission[] = [
  'health:read:own',
  'health:read:authorised_patients',
  'training:write:own',
  'leaderboard:read:cohort',
  'data:export:own',
  'admin:users',
]

/**
 * Desktop-only inspector. Not part of the product — it exists so reviewers can see
 * the state machine, RBAC decisions and audit trail while clicking through the app.
 */
export default function SidePanel() {
  const s = useApp()
  const nav = useNavigate()
  const exp = experienceOf(s)

  return (
    <aside className="panel stack gap-12" data-experience={exp}>
      <div>
        <div className="eyebrow">Synaptix</div>
        <h4 style={{ fontSize: 15, marginTop: 4 }}>Architecture inspector</h4>
        <p className="tiny faint mt-4">
          Reviewer aid, not a product surface. Shows the live state the app is deciding on.
        </p>
      </div>

      <Card>
        <div className="eyebrow" style={{ marginBottom: 8 }}>Identity</div>
        <div className="kv"><span>experience</span><span>{exp}</span></div>
        <div className="kv"><span>role</span><span>{s.identity?.role ?? '—'}</span></div>
        <div className="kv"><span>user_type</span><span>{s.identity?.userType ?? '—'}</span></div>
        <div className="kv"><span>verification</span><span style={{ color: professionalFeaturesUnlocked(s.identity?.verificationStatus) ? 'var(--good)' : 'var(--watch)' }}>
          {s.identity?.verificationStatus ?? '—'}
        </span></div>
        <div className="kv"><span>identity_verified</span><span>{String(!!s.identity?.identityVerified)}</span></div>
        <div className="kv"><span>mfa</span><span>{s.auth?.mfa.methods.join(', ') || 'none'}</span></div>
        <div className="kv"><span>sessions</span><span>{s.sessions.filter((x) => !x.revoked).length} active</span></div>
      </Card>

      <Card>
        <div className="eyebrow" style={{ marginBottom: 8 }}>RBAC evaluation</div>
        {WATCHED.map((p) => {
          const ok = can(s.identity?.role, s.identity?.verificationStatus, p)
          return (
            <div className="kv" key={p}>
              <span style={{ fontSize: 11 }}>{p}</span>
              <span style={{ color: ok ? 'var(--good)' : 'var(--urgent)' }}>{ok ? 'ALLOW' : 'DENY'}</span>
            </div>
          )
        })}
      </Card>

      <Card>
        <div className="eyebrow" style={{ marginBottom: 8 }}>Data domains</div>
        <div className="kv"><span>health vault</span><span>{s.health.labs.length + s.health.breathing.length + s.health.symptoms.length} records</span></div>
        <div className="kv"><span>training domain</span><span>{s.training.sessions.length} sessions</span></div>
        <div className="kv"><span>training handle</span><span>{s.training.identity?.handle ?? '—'}</span></div>
        <div className="kv"><span>join path</span><span style={{ color: 'var(--good)' }}>none</span></div>
      </Card>

      <Card>
        <div className="eyebrow" style={{ marginBottom: 8 }}>Audit tail</div>
        <div className="stack gap-4" style={{ maxHeight: 190, overflowY: 'auto' }}>
          {s.audit.slice(0, 14).map((r) => (
            <div key={r.id} className="row gap-6" style={{ alignItems: 'flex-start' }}>
              <span className="dot" style={{ marginTop: 6, color: r.result === 'SUCCESS' ? 'var(--good)' : r.result === 'DENIED' ? 'var(--watch)' : 'var(--urgent)' }} />
              <span className="mono" style={{ fontSize: 10.5, lineHeight: 1.5 }}>{r.event}</span>
            </div>
          ))}
          {s.audit.length === 0 && <span className="tiny faint">No events yet.</span>}
        </div>
      </Card>

      <Card>
        <div className="eyebrow" style={{ marginBottom: 10 }}>Jump to</div>
        <div className="row gap-6 wrap">
          {[
            ['Home', '/app/home'],
            ['Neutralizer', '/app/calm/check'],
            ['Surgeon\u2019s Edge', '/app/train/edge'],
            ['Verification', '/app/profile/verification'],
            ['Data domains', '/app/profile/domains'],
            ['Audit log', '/app/profile/audit'],
            ['Review desk', '/app/admin'],
          ].map(([t, p]) => (
            <button key={p} className="chip" style={{ padding: '7px 10px', fontSize: 11 }}
              onClick={() => nav(p)}>{t}</button>
          ))}
        </div>
        <div className="row gap-6 wrap mt-12">
          <button className="chip" style={{ padding: '7px 10px', fontSize: 11 }}
            onClick={async () => { await logout(); nav('/login') }}>Sign out</button>
          <button className="chip" style={{ padding: '7px 10px', fontSize: 11 }}
            onClick={() => nav('/reset?keep=theme')}>Reset data</button>
          <button className="chip" style={{ padding: '7px 10px', fontSize: 11 }}
            onClick={() => nav('/reset')}>Reset all</button>
        </div>
      </Card>

      <p className="tiny faint" style={{ padding: '0 4px 8px' }}>
        <Icon.info width={11} height={11} style={{ verticalAlign: -1, marginRight: 4 }} />
        Amber notes inside the app mark everything still to be supplied by the team.
      </p>
    </aside>
  )
}
