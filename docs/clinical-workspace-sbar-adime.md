# Clinical Workspace — CPPT, SBAR, ADIME

Status: implementation specification, phase 1  
Target: Next.js App Router in `Pudi/rme-app`  
Branch: `feature/clinical-workspace-sbar-adime`

## 1. Current-state assessment

The existing EHR is already a Next.js App Router application:
- `app/(app)/rme/ehr/[id]/page.js` renders `components/cws/Ehr.js`.
- `components/cws/Ehr.js` owns the patient header and current clinical navigation.
- `components/cws/EhrClinical.js` contains the existing SOAP/CPPT form and timeline.
- `lib/cws.js` owns workspace queries and clinical-note persistence.
- `scripts/cws-schema.mjs` defines the PostgreSQL CWS schema.
- The current `cws.clinical_note` model supports CPPT, assessment, resume, and handover; it does not yet model SBAR and ADIME as independent clinical documents.

## 2. Target user experience

One encounter-scoped Clinical Workspace with:
1. Patient/episode identity strip (MRN, encounter number, care setting, ward/bed or clinic, ESI when applicable, primary diagnosis, allergy summary).
2. Unified chronological clinical timeline.
3. Documentation composer with separate CPPT/SOAP, SBAR, and ADIME workflows.
4. Existing clinical navigation (vitals/EWS, diagnoses, medication, orders/results, pathway, discharge) retained as accessible workspace sections.

Do not replace the existing EHR route or create a separate React application. Continue using Next.js App Router and existing component conventions.

## 3. Document boundaries

### CPPT / SOAP
Keep the existing `cws.clinical_note` persistence and legacy API behavior. Signed notes remain immutable; corrections use addenda/version links. Do not rename or reinterpret existing note types in a way that breaks historical rows.

### SBAR
Create a dedicated SBAR document aggregate with:
- situation, background, assessment, recommendation;
- communication type (consultation, escalation, handover, critical condition);
- urgency (routine, urgent, high);
- sender and intended recipient;
- sent/acknowledged/in-progress/completed timestamps and actors;
- recipient response and follow-up instruction;
- immutable sent/finalized content with append-only event history.

Suggested lifecycle: draft → sent → acknowledged → in_progress → completed. A message is not completed merely because it has been read. Completion requires a documented follow-up outcome.

### ADIME
Create a dedicated nutrition-care document aggregate with:
- assessment: anthropometry, intake history, relevant clinical/laboratory findings;
- diagnosis: coded nutrition diagnosis, with terminology/version metadata;
- intervention: diet prescription, energy/protein/fluid targets, education;
- monitoring: measurable parameters, target, frequency;
- evaluation: result against target and next decision.

The system may calculate or suggest values, but the responsible dietitian confirms the clinical decision. Do not hard-code example patient values from the visual mockup.

## 4. Suggested PostgreSQL model

Use new tables rather than overloading SOAP columns:
- `cws.sbar_document`: encounter_id, patient_id, communication_type, urgency, situation, background, assessment, recommendation, sender_id, recipient_id, status, sent_at, acknowledged_at, completed_at, recipient_response, follow_up_instruction, created_at, updated_at.
- `cws.sbar_event`: sbar_id, event_type, actor_id, event_at, detail JSONB; append-only.
- `cws.adime_document`: encounter_id, patient_id, assessment JSONB, diagnosis_code/system/display, intervention JSONB, monitoring JSONB, evaluation JSONB, status, author_id, signed_at, version, supersedes_id, created_at, updated_at.

Use UUID primary keys and foreign keys to the existing encounter, patient, and user tables. Add encounter/time indexes. Validate status transitions and required fields in server-side service functions, not only in the browser. Consider normalized child tables for diet orders or repeated monitoring observations if the operational requirements demand independent querying/reporting; JSONB is appropriate only for structured snapshots whose subfields are not independently transactional.

## 5. API contract proposal

Keep Next.js Route Handlers under `app/api/cws/encounters/[id]/`:
- `GET /sbar` — list SBAR documents for an encounter.
- `POST /sbar` — create/update own draft.
- `POST /sbar/[documentId]/send` — validate and send.
- `POST /sbar/[documentId]/acknowledge` — recipient acknowledgement.
- `POST /sbar/[documentId]/complete` — record follow-up outcome and complete.
- `GET /adime` — list ADIME documents.
- `POST /adime` — create/update own draft.
- `POST /adime/[documentId]/sign` — validate and sign.

Every handler must authorize the encounter and enforce profession/role capability on the server. UI visibility is not authorization. Use transaction boundaries for state transitions and audit-event insertion. Use idempotency keys for retried create/send actions where appropriate.

## 6. Timeline contract

Normalize timeline items for display without flattening the source documents:
`{ id, resourceType, occurredAt, author, profession, status, title, preview, route }`.

Sort by clinical occurrence time, then stable identifier. Preserve source IDs and resource types so a timeline card opens the authoritative document. Distinguish authored time, sent time, acknowledged time, and signed time; do not substitute one for another.

## 7. Delivery sequence

1. UI shell and unified timeline using current workspace data.
2. CPPT/SOAP layout alignment without changing existing persistence.
3. SBAR schema, service functions, route handlers, and workflow UI.
4. ADIME schema, service functions, route handlers, and workflow UI.
5. Timeline integration, role-based acceptance tests, and regression tests for existing CPPT.

## 8. Acceptance criteria

- Existing encounter URL and current CPPT data continue to work.
- CPPT signed notes cannot be edited in place; addendum remains available.
- SBAR cannot be sent until all four sections, recipient, communication type, and urgency are valid.
- Only the intended recipient or an authorized covering role can acknowledge an SBAR.
- SBAR cannot be completed without a follow-up outcome.
- ADIME cannot be signed without assessment, diagnosis, intervention, monitoring, and evaluation.
- Author, profession, encounter, timestamps, status transitions, and audit events are retained.
- Timeline cards link to their original document and show the correct lifecycle status.
- No mockup/example patient values are seeded into production data.
