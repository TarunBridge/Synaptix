# Synaptix - AI Integration Plan

*Context:* v2.0.1 UI stable; Supabase auth/schema in flight. This doc describes how AI
fits into the existing personas and schema, and the safe implementation order.

## 0. Why this app is well-positioned for AI

The hard part of any AI health feature is *clean, structured, pseudonymous data*.
Synaptix already produces it:

- `health.lab_panels` - structured lab results
- `health.symptom_checkins` - longitudinal symptom data
- `health.breathing_recordings` - audio waveform data
- `training.sessions` / `training.identities` - trainee practice records
- health rows are keyed on `subject_id` (not the user), so ML can run pseudonymized

AI's job is to turn this raw signal into something a human can act on.

---

## 1. Opportunity map

### 1a. PATIENT persona

| Feature | Inputs | Output | Risk | Notes |
|---|---|---|---|---|
| **Lab panel explainer** | `health.lab_panels` | Plain-language "what these mean + good questions for your doctor" | Low | Highest value, lowest risk. Never diagnoses, always frames for a consultation. |
| **Symptom trend insights** | `health.symptom_checkins` | Pattern summary ("flare-ups cluster on weekends / with low sleep") | Low | Uses longitudinal data. |
| **Breathing audio analysis** | `health.breathing_recordings` | Inhale/exhale timing, anomaly flag | Med | Heavier; audio model. Heresy: keep for later. |
| **Appointment prep** | recent user history | Short list of questions for the clinician | Low | Nice demo. |

### 1b. MEDICAL TRAINEE persona

| Feature | Inputs | Output | Risk | Notes |
|---|---|---|---|---|
| **Session debrief** | `training.sessions` | OSCE-style structured feedback, differentials, "read this next" | Low | Best first AI feature for trainees. |
| **Virtual patient generator** | - | Fresh clinical case to practise on | Med | Uses same schema; generate on demand. |
| **Socratic tutor / spaced repetition** | `training.identities` | Quizzes + retrieval practice | Low | Strong retention value. |

### 1c. Platform-wide (reusable by both)

- **Natural-language search over records** - pgvector RAG over safe-to-index content.
- **Onboarding assistant** - answer setup questions in plain language.
- **Content moderation** - already exercised via `scripts/test-moderation.mjs`; this *is* AI.

---

## 2. Architecture (fits existing Supabase + RLS)

```
Client (Capacitor app)
   │  anon key only: sends a request, never a model key
   ▼
Supabase Edge Function  (Deno, e.g. supabase/functions/ai/*)
   │  ├─ verifies JWT / auth.uid()
   │  ├─ loads ONLY the rows the caller may read (RLS enforced by Postgres)
   │  ├─ calls model API (GPT/Claude/open-weights) with a server-side key
   │  ├─ optionally computes embeddings and stores via pgvector
   │  └─ returns a streamed / short response
   ▼
Postgres (pgvector) ── semantic search respects RLS automatically
```

Key points:
- **Model key never leaves the server.** The client only ever carries the anon key.
- **RAG respects RLS for free.** pgvector lives in Postgres, so vector search only returns
  rows the caller is allowed to see - this is the direct payoff of the RLS work already done.
- Edge Functions are already used in this repo (`supabase/functions/send-sms`), so the
  pattern for deploying new AI functions is established.

### Supabase AI options
- **Embeddings + open models: `gte-small`** via Edge Runtime / Supabase.ai API - cheap, fast.
- **LLM (GPT / Claude / open-weights)** via Edge Function SDK or the SQL/`ai` schema RPCs for
  simpler pipelines.
- **Hybrid retrieval**: pgvector cosine + Postgres full-text search, optional re-ranker.

---

## 3. Guardrails (health data - must be explicit)

- **POPIA**: health data is special category. No data to a hosted model without explicit,
  documented user consent. Ship pseudonymized (`subject_id`), not named.
- **Never prescriptive**: AI output carries a persistent footer -
  *"Not medical advice - discuss with your clinician. Do not use to diagnose or change treatment."*
- AI is *explanatory and framing*, never diagnostic or dosing.
- **Rate-limit & log** every AI call through the audit trail (`app.audit_record()`).
- **Offline fallback**: AI features degrade to a clear "AI unavailable" state; core app never
  depends on a model being reachable.

---

## 4. Recommended implementation order

Phase A - **Foundation (before new schema)**
1. `pgvector` extension + an `ai.*` schema.
2. One generic Edge Function scaffold (`ai/generate`) that: authenticates, loads permitted
   rows, calls a model, streams response, and writes an `audit` entry.
3. AI usage/consent field in `identity.assurance` (server-side enforcement).

Phase B - **First two features (use data we already have, zero new schema)**
4. Lab panel explainer (patient).
5. Session debrief (trainee).

Phase C - **Search / RAG**
6. Embed `safe-content` chunks; natural-language search scoped by RLS.

Phase D - **Heavier**
7. Breathing audio analysis.
8. Virtual patient generator + spaced-repetition tutor.

---

## 5. Meaningful demo for academic/portfolio

Stick with Phase A + B for the headline. The **lab panel explainer** (patient) and
**session debrief** (trainee) demonstrate: real structured data -> human-usable insight,
secure-by-construction (RLS-gated retrieval), and a privacy-respecting consent flow.
That is a genuinely impressive, defensible portfolio story - more than a generic chatbot.

---

## 6. Open decisions (leave as amber to match existing convention)

- Which model provider & tier (Supabase-managed vs external API) - cost & POPIA exposure.
- Consent copy for transmitting health data to a model.
- Whether audio is processed locally (on-device) vs server-side - affects privacy posture.
