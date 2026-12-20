<div align="center">
  <img src="assets/branding/mizanassess.svg" alt="MizanAssess logo" width="88">
  <h1>MizanAssess</h1>
  <p><strong>Assess intelligently. Mark transparently.</strong></p>
  <p>Open-source educational assessment, examination and feedback platform</p>
  <p><a href="LICENSE">AGPL-3.0-only</a> · <a href="#getting-started">Installation</a> · <a href="#using-mizanassess">User guide</a> · <a href="#system-architecture">Architecture</a> · <a href="#development-and-testing">Testing</a></p>
</div>

> **Development preview — v0.1.0-dev.** Intended for synthetic data and local evaluation only. The source checks and browser smoke test passed on the initial published commit; database integration testing is not yet passing. See [release status](#release-status-and-limitations) before attempting installation. There is no bundled hosted demo, hosted database or production release.

## What is MizanAssess?

MizanAssess is a self-hostable, assessment-focused application for educators, examination administrators and students. It covers the journey from a structured question bank to timed examinations, submission, marking, publication of results and performance review. It is not a full learning management system: course delivery, standalone reading/practice libraries, fees and attendance are outside its scope.

**No AI API connection is required or planned for this project.** Multiple-choice questions are scored deterministically against their stored answer keys; written and handwritten responses are reviewed and marked by an examiner. Assessment feedback is based on actual submissions, recorded marks and examiner comments. Legacy AI/OCR code and test-only mock review remain in the development source for compatibility; they do not provide real AI marking in the supported workflow. Do not supply model-provider credentials, enable mock review for real students or interpret an AI-labelled placeholder as a generated academic judgement.

### Features

| Area | Capabilities |
| --- | --- |
| Academic catalogue | Academic levels, subjects, modules, units and concepts; active and archived records |
| Question bank | Reusable MCQs, short answers and case studies; difficulty, marks, options, requirements, solutions and marking criteria; Excel import |
| Student administration | Staff-created accounts, candidate IDs, onboarding, student profiles, enrolment requests and approvals |
| Assessment builder | Select active questions, set instructions, announcement/release/deadline, duration, solution release and eligible candidates; preview and publish |
| Examination | Timed attempts, question navigation, answer autosave, save and exit, final submission and expiry handling |
| Answer formats | MCQ selection, typed answers and handwritten-page uploads (PDF/JPEG/PNG/WebP) |
| Marking | Automatic MCQ scoring; examiner-entered written marks and feedback; authorized result publication |
| Results | Attempt history, marks breakdown, examiner comments, permitted solutions and PDF download |
| Security | Supabase Auth, role- and ownership-aware database authorization, row-level security, private file storage and time-limited file URLs |

These features describe the implementation, not a claim that every complete workflow has passed integration testing.

## System architecture

The application uses a static, framework-free browser frontend backed by a dedicated Supabase project. There is no custom Node.js application server and no AI model server in the supported workflow. Node.js is used for development scripts and tests.

```mermaid
flowchart TD
    S[Student portal] --> UI[Static HTML, CSS and JavaScript]
    T[Teacher and administrator portal] --> UI
    UI --> SDK[Supabase JavaScript client / data service]
    SDK --> AUTH[Supabase Auth]
    SDK --> REST[PostgREST and RPC]
    SDK --> STORAGE[Private attempt-files bucket]
    SDK --> EDGE[Edge Functions]
    AUTH --> DB[(PostgreSQL)]
    REST --> DB
    STORAGE --> DB
    EDGE --> DB
    EDGE --> STORAGE
    DB --> RULES[Role checks, RLS and assessment rules]
```

| Layer | Technology and responsibility |
| --- | --- |
| Presentation | [`index.html`](index.html), vanilla JavaScript and responsive CSS; login, role-specific screens, assessment navigation and report rendering |
| Application | [`assets/js/app.js`](assets/js/app.js), UI modules and [`navigation-router.js`](assets/js/navigation-router.js); state, screen transitions, validation, assessment interaction |
| Data access | [`supabase-service.js`](assets/js/supabase-service.js) wraps Supabase Auth, queries, RPCs, Edge Functions and file operations |
| Configuration | [`runtime-config.js`](assets/js/runtime-config.js), [`supabase-config.js`](assets/js/supabase-config.js) and [`configure.mjs`](scripts/setup/configure.mjs) initialize the client with a public project URL/key |
| Authentication | Supabase Auth password login, session renewal and trusted role provisioning; students log in using a candidate ID |
| Database | PostgreSQL migrations in [`supabase/migrations/`](supabase/migrations/); relational schema, constraints, RLS, stored procedures and assessment state changes |
| Storage | Supabase Storage private `attempt-files` bucket for submitted pages; database metadata identifies the corresponding attempt and question |
| Server functions | TypeScript/Deno Supabase Edge Functions; privileged account creation, account deletion/anonymisation and file cleanup; disabled or test-only legacy AI routes |
| Delivery | Local static HTTP server for development; [`vercel.json`](vercel.json) provides an optional static-host configuration and security headers |
| Utilities | SheetJS and ExcelJS for Excel parsing/template generation, jsPDF for PDF generation, and Supabase JS SDK for the backend; loaded from versioned CDN URLs in the HTML |

The browser is not the authorization authority. URL routes, UI buttons and client-side validation improve usability; database permissions, RLS, authenticated RPCs and server-side checks enforce access. The browser only receives a **publishable/anon key**, never a service-role key, database password or other server secret.

### Data model

```mermaid
erDiagram
    ACADEMIC_LEVELS ||--o{ SUBJECTS : contains
    SUBJECTS ||--o{ SUBJECT_MODULES : contains
    SUBJECT_MODULES ||--o{ CHAPTERS : contains
    CHAPTERS ||--o{ CONCEPTS : contains
    CONCEPTS ||--o{ QUESTIONS : classifies
    QUESTIONS ||--o{ QUESTION_VERSIONS : snapshots
    PROFILES ||--o{ SUBJECT_ENROLMENTS : enrols
    SUBJECTS ||--o{ SUBJECT_ENROLMENTS : receives
    SUBJECTS ||--o{ ASSESSMENTS : delivers
    ASSESSMENTS ||--o{ ASSESSMENT_QUESTIONS : includes
    QUESTION_VERSIONS ||--o{ ASSESSMENT_QUESTIONS : used_in
    ASSESSMENTS ||--o{ ASSESSMENT_ASSIGNMENTS : assigns
    PROFILES ||--o{ ASSESSMENT_ASSIGNMENTS : receives
    ASSESSMENTS ||--o{ ATTEMPTS : generates
    PROFILES ||--o{ ATTEMPTS : submits
    ATTEMPTS ||--o{ ATTEMPT_ANSWERS : contains
    ATTEMPT_ANSWERS ||--o{ TEACHER_REVIEWS : reviewed
    ATTEMPTS ||--o{ ATTEMPT_FILES : stores
```

This is a conceptual subset, showing the main relationships rather than every column, optional foreign key or helper table. UI **Units** correspond to the historical database table `chapters`.

| Domain | Main database objects |
| --- | --- |
| Identity and administration | `auth.users`, `profiles`, `student_profile_details`, `subject_enrolments`, `subject_enrolment_requests` |
| Catalogue | `academic_levels`, `subjects`, `subject_modules`, `chapters`, `concepts` |
| Question bank | `questions`, `question_options`, `question_requirements`, `question_solutions`, `question_import_batches` |
| Versioned question content | `question_versions`, `question_version_options`, `question_version_requirements`, `question_version_solutions` |
| Exams | `assessments`, `assessment_questions`, `assessment_assignments` |
| Responses and results | `attempts`, `attempt_answers`, `attempt_files`, `teacher_reviews`, `performance_snapshots`, `audit_events` |

The versioned question model preserves the question content, options, requirements and solution used by an assessment rather than letting later question-bank edits silently change its historical record. Some legacy schema names and AI-related tables are retained for compatibility; they are not a promise of enabled AI services.

### Assessment lifecycle

```mermaid
flowchart TD
    A[Create catalogue and active questions] --> B[Build assessment and assign enrolled candidates]
    B --> C[Publish with release and deadline]
    C --> D[Candidate starts timed attempt]
    D --> E[Autosave answers and private uploads]
    E --> F[Submit or expire]
    F --> G[Server scores MCQs]
    G --> H{Written questions?}
    H -->|No| I[Marked result]
    H -->|Yes| J[Submitted; awaits examiner]
    J --> K[Examiner marks written answers]
    K --> I
    I --> L[Student views permitted result and solutions]
```

Important server-side RPCs (remote procedure calls) include:

| Function | Purpose |
| --- | --- |
| `import_question_batch` | Validate and import question-bank data |
| `request_subject_enrolment`, `decide_subject_enrolment_request` | Candidate enrolment workflow |
| `save_assessment` | Validate the selection, question versions, schedule and assignments |
| `start_assessment_attempt` | Check eligibility and start or resume a timed attempt |
| `save_attempt_answer` | Persist responses within the permitted attempt |
| `register_attempt_file` | Associate a private uploaded file with a response |
| `submit_attempt` | Finalize submission and score MCQs against stored answers |
| `finalize_attempt_marking` | Validate examiner marks, publish the final result and feedback |
| `get_assessment_attempt` | Retrieve the attempt and only the information permitted to the current actor |

The ordinary lifecycle is `in_progress` → `submitted` → `marked` for mixed/written examinations; MCQ-only submissions can be marked automatically. Additional historical `marking` and `review` states are retained for compatibility. An examiner must supply a mark within the allowed maximum for every written question. Solutions are subject to release settings and server-side visibility rules.

### Source tree

```text
MizanAssess/
├── index.html                          Main browser application
├── assets/
│   ├── branding/                       Logo and identity
│   ├── css/                            Responsive styles and screen-specific CSS
│   └── js/                             Application, routed UI and data-access logic
├── templates/                          Question-bank Excel import template
├── supabase/
│   ├── config.toml                     Isolated local stack configuration
│   ├── migrations/                     Ordered PostgreSQL schema and security changes
│   ├── functions/                      Edge Functions and shared server utilities
│   └── tests/                          Synthetic database tests
├── scripts/
│   ├── setup/configure.mjs              Generate local browser configuration and CSP
│   ├── checks.mjs                       Source and contract test runner
│   └── checks/                         Database and browser smoke runners
├── tests/                              JavaScript and Edge Function contract tests
├── docs/                               Quickstart and roadmap
├── .github/workflows/ci.yml             Automated checks
├── .env.example                        Public configuration variable names
├── package.json                        Node test commands and metadata
├── vercel.json                         Static hosting security headers
├── SECURITY.md                         Vulnerability reporting
├── CONTRIBUTING.md                     Contribution guidance
└── LICENSE                             GNU AGPL v3
```

## Getting started

### 1. Prerequisites

- Git and Node.js 22 or newer.
- Python 3 for a local static server (or another equivalent static HTTP server).
- Supabase CLI and a Docker-compatible runtime, such as Docker Desktop.
- Current Chromium, Firefox or another supported modern browser; internet access to retrieve Docker images and the versioned browser CDN dependencies.
- Optional: PostgreSQL client (`psql`) to run the database test script.

Install the CLI using the [official Supabase setup guide](https://supabase.com/docs/guides/local-development/cli/getting-started). The repository already contains `supabase/config.toml`; do **not** run `supabase init` over it. None of the following steps requires an AI account or API key.

### 2. Clone and check the source

```bash
git clone https://github.com/MTalal-3401/MizanAssess.git
cd MizanAssess
node --version
supabase --version
npm test
```

The frontend does not require a bundler, a development Node server or an `npm install` to render. The source test runner is based on Node's standard library.

### 3. Start the isolated database

Start Docker, then from the repository root:

```bash
supabase start
supabase status
```

For a fresh, **disposable** local installation, apply the migration chain cleanly:

```bash
supabase db reset --local --no-seed
```

**Warning:** resetting discards the local database's existing data. Never link this checkout to an existing school, college or production project. Do not use a remote reset or an existing project's credentials. The preview has no real student data or default accounts.

The configured local API origin is `http://127.0.0.1:54321`, and PostgreSQL is on port `54322`. Use the Studio URL shown by `supabase status`. The CLI starts Auth, database, Storage and the Edge Function runtime. If you need to develop or serve the account creation function separately, run `supabase functions serve create-student-account` in another local terminal. Do not set any AI provider variables or secrets.

At the time of this preview, CI can apply the migration chain, but the synthetic security/assessment test fails at an active-concept eligibility check. If your setup fails, stop and inspect the error; do not disable constraints or RLS to proceed.

### 4. Configure the frontend

Copy the **publishable key** (or legacy `anon` key) for your local stack from `supabase status`. Set only the following two public values. The setup script reads exported environment variables, not an automatically loaded `.env` file.

**Bash / macOS / Linux / Git Bash**

```bash
export MIZAN_SUPABASE_URL="http://127.0.0.1:54321"
export MIZAN_SUPABASE_PUBLISHABLE_KEY="<local-publishable-or-anon-key>"
node scripts/setup/configure.mjs
```

**Windows PowerShell**

```powershell
$env:MIZAN_SUPABASE_URL = "http://127.0.0.1:54321"
$env:MIZAN_SUPABASE_PUBLISHABLE_KEY = "<local-publishable-or-anon-key>"
node scripts/setup/configure.mjs
```

This generates `assets/js/runtime-config.js` and adjusts the Content Security Policy in `vercel.json` to allow connections to the independent project. Both files are tracked templates; do not commit generated configuration back to upstream. The blank checked-in configuration intentionally does not connect to any backend. Never put a Supabase service-role key, secret key, database password or model-provider key into browser files.

### 5. Provision the first administrator

Public signup is disabled in the local configuration. Bootstrap one administrator using a trusted local server-side Auth admin client, not self-signup or user-editable metadata. The database trigger `private.handle_new_user()` takes the initial role from trusted `app_metadata.role` and creates the corresponding `public.profiles` row. A normal user must never be able to grant themselves staff access.

Use the [Supabase Auth admin createUser reference](https://supabase.com/docs/reference/javascript/auth-admin-createuser). For example, with the local service-role key available **only to a trusted terminal**, create a user through the Admin API using the following Node script. This is an illustrative bootstrap procedure; successful end-to-end bootstrap is still a release gate.

In a temporary working directory outside the application and its public web root, install the SDK and create `bootstrap-admin.mjs`:

```bash
npm init -y
npm install --save-exact @supabase/supabase-js@2.112.4
```

```js
import { createClient } from '@supabase/supabase-js';

const url = 'http://127.0.0.1:54321';
const key = process.env.LOCAL_SUPABASE_ADMIN_KEY;
const password = process.env.LOCAL_MIZAN_ADMIN_PASSWORD;
if (!key || !password || password.length < 12) {
  throw new Error('Provide a local admin key and a strong password.');
}

const supabase = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const { data, error } = await supabase.auth.admin.createUser({
  email: 'examiner@example.invalid',
  password,
  email_confirm: true,
  app_metadata: { role: 'admin' },
  user_metadata: {
    username: 'examiner',
    display_name: 'Local Examiner',
  },
});
if (error) throw error;
console.log('Created local examiner:', data.user.id);
```

Set the two variables from your local CLI's admin key and an independently chosen strong password. Use a secure terminal prompt or local secret manager; do not paste secrets into the script, browser, shell history or public repository. For Bash, for example:

```bash
read -rsp "Local Supabase admin key: " LOCAL_SUPABASE_ADMIN_KEY; echo
read -rsp "New examiner password: " LOCAL_MIZAN_ADMIN_PASSWORD; echo
export LOCAL_SUPABASE_ADMIN_KEY LOCAL_MIZAN_ADMIN_PASSWORD
node bootstrap-admin.mjs
unset LOCAL_SUPABASE_ADMIN_KEY LOCAL_MIZAN_ADMIN_PASSWORD
```

PowerShell users can set the corresponding process environment variables securely, run the same script and remove them afterward. Verify in the local Studio that the resulting profile is active and has role `admin`. Sign in under **Teacher** using the full examiner email and the chosen password. For independent testers, the supported initial arrangement is one trusted administrator/examiner; staff roles also exist for assessment ownership.

### 6. Create an initial academic level

The installation does not seed an institutional curriculum. The **Create Subject** form requires an active academic level. If the catalogue is empty, use the SQL Editor in your **local** Studio as the database administrator to create one synthetic level:

```sql
insert into public.academic_levels (code, name)
values ('DEMO', 'Demo level')
on conflict (code) do nothing;
```

Create subsequent subjects, modules, units and concepts in the Teacher Portal rather than loading a real institutional database.

### 7. Serve and open the application

Serve only the public frontend files, not the repository root, to avoid exposing local Git metadata, server configuration or secret files. From the repository root:

**Bash**

```bash
PUBLIC_DIR="$(mktemp -d)"
cp -R index.html assets templates "$PUBLIC_DIR/"
python3 -m http.server 8080 --bind 127.0.0.1 --directory "$PUBLIC_DIR"
```

**Windows PowerShell**

```powershell
$publicDir = Join-Path ([System.IO.Path]::GetTempPath()) ("mizan-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $publicDir | Out-Null
Copy-Item -Path index.html,assets,templates -Destination $publicDir -Recurse
py -m http.server 8080 --bind 127.0.0.1 --directory $publicDir
```

Open [http://127.0.0.1:8080](http://127.0.0.1:8080) in your browser. Re-copy the files after changing frontend configuration or source. Keep the Supabase stack and static server running during testing. Use Ctrl+C to stop the frontend server; use `supabase stop` from the repository root when finished.

## Using MizanAssess

### Teacher / administrator portal

| Navigation | What to do |
| --- | --- |
| Students → Student Management | Create a candidate with a unique Candidate ID, name and optional contact details; securely communicate the temporary password once; inspect profiles, activity and assessment attempts. |
| Students → Enrolment Requests | Review requests and approve or reject subject enrolment. |
| Question Bank → Subjects | Create a subject under an active academic level, then a module, unit and concept. Active concepts are required for assessment questions. |
| Question Bank → Question Bank | Add or import questions. Record the type, question text, marks, difficulty, options/requirements and solution/marking scheme. Check that the question and its concept are active. |
| Assessments → Assessments | Create an assessment, select subject and questions, set the duration and release/deadline, assign eligible enrolled candidates, preview and publish. |
| Assessments → Reports | Review recorded attempts and marks. Open an individual submitted attempt to assess written responses. |

A practical first exercise is to create a synthetic subject called Mathematics, module Arithmetic, unit Addition and concept Adding two integers. Create one MCQ worth one mark and one short-answer question worth four marks. Assign a test candidate and submit both responses. Check that only the MCQ component is scored automatically and confirm that examiner-entered marks produce the final result out of five.

### Question-bank import

Download the [MizanAssess Excel question-bank template](templates/MizanAssess-Question-Bank-Import.xlsx), or generate it from the question-bank interface. Use the existing subject/unit catalogue codes and valid active concept assignments; do not invent mappings that are not in the target catalogue.

The workbook parser expects these worksheets:

| Sheet | Content |
| --- | --- |
| Questions | Question identifier, catalogue mapping, type, difficulty, marks, question content and other question-level fields |
| Requirements | Sub-questions or case-study requirements, including their marks |
| MCQ Options | Answer choices, including the correct choice |
| Marking Criteria | Criteria and marks used to describe the expected response |

Supported types are `MCQ`, `Short` and `Case Study` (normalized internally to `mcq`, `short` and `case_study`). Use the actual workbook headers and validation lists. Keep external question IDs consistent across sheets; ensure every MCQ has the required options/correct answer and marks reconcile to the question. Preview and correct validation errors before importing. Question-bank content must be original, licensed or otherwise authorized for use.

### Student portal

1. Choose **Student** on the login screen, enter the Candidate ID and temporary password supplied by the examiner, and complete the requested onboarding and password change.
2. Use **Home** and **Subjects** to see available study subjects and assessment assignments. Request enrolment in an eligible subject if necessary.
3. Open a published assessment during its permitted window and review the instructions before starting. The timer and deadline apply; saving and exiting does not grant extra time.
4. Select MCQ answers, type written responses or attach scanned/photographed handwritten pages. The current UI allows PDF, JPEG, PNG and WebP files, up to 10 MB per file and 100 MB across an assessment. Check the save indicator and upload status before submission.
5. Use the question navigator and **Review & Submit** to check the responses. Submit the final attempt before time expires; expired attempts are handled by the assessment rules.
6. Open **My Attempts** to review the submission and, when available, the published result, examiner feedback and permitted solutions. Download the PDF report if required.

### Manual marking and result publication (no AI)

1. Sign into the Teacher Portal and open the candidate's submitted assessment attempt from the assessment/history view.
2. Review each written response and any permitted private answer attachments against the stored solution or marking scheme.
3. Enter a mark from zero to the question's maximum for **every** written question, add question feedback and optionally an overall examiner comment.
4. Select **Publish final result**. The database validates the examiner's authority and the marks, then combines the automatically scored MCQ component with the examiner's written marks.
5. The student can subsequently review the published result. Solution visibility remains subject to the configured release rules.

There is no need to request AI marking, OCR, generated recommendations or a test-only mock draft. Some inherited UI text still refers to AI or OCR; those are not part of the supported manual workflow and are a cleanup item. An AI mock draft is a software-test placeholder, not a substitute for examiner marks. Uploaded responses must be handled according to an institution's separate approved retention policy; automatic deletion claims from legacy AI workflows do not apply to ordinary manual marking.

## Security and data protection

| Role | Intended authority |
| --- | --- |
| Student | Own profile, enrolment requests, eligible assigned assessments, own responses and entitled results |
| Teacher | Active staff account; assessment and administrative functions permitted by policy, including marking assessments they own |
| Admin | Trusted institution administrator; broader staff oversight and examiner publication authority according to database checks |
| Server/service role | Privileged, server-only account lifecycle and internal operations; never exposed to the browser |

Security measures in the source include trusted profile roles, RLS and SQL grants, secure RPC validation, attempt ownership and scheduling checks, versioned assessment questions, private Storage access, signed file URLs and separation of provisional report data from student-visible results. These controls are implemented, but the complete security suite has not yet passed. They must be verified before real usage.

- Keep every installation isolated, including its database, user pool and storage.
- Never publish real student identities, credentials, uploaded answers, confidential question banks or answer keys in the public repository.
- Do not expose local Docker/CLI services to the public internet.
- Keep signup restrictions, RLS, least-privilege grants and server-side role checks enabled.
- Provide a secure password reset, data retention and deletion process before adopting the platform.
- Report suspected vulnerabilities privately according to [SECURITY.md](SECURITY.md).

## Development and testing

Run all source checks from the repository root:

```bash
npm test
```

To run the database/security suite, install `psql`, Docker and the Supabase CLI, and use a clean disposable, unlinked checkout:

```bash
bash scripts/checks/local-database.sh
```

**This command resets the local database twice.** It is prohibited against a linked or non-disposable project. The SQL test uses synthetic actors and tests schema/security grants, assessment eligibility, attempt submission, candidate isolation and examiner publication. The current test fixture needs correction and successful replay before these checks can be considered verified.

To run the isolated Chromium smoke test, use the following commands in a disposable checkout (the test uses a loopback static server and stubs external services):

```bash
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install --with-deps chromium
```

In two separate terminals, from a clean checkout:

```bash
python3 -m http.server 8080 --bind 127.0.0.1
```

```bash
node scripts/checks/browser-smoke.mjs
```

Only use a clean checkout with no secret files for this loopback smoke test. It verifies the default login/configuration UI, not an end-to-end live authenticated examination.

The GitHub [Actions workflow](https://github.com/MTalal-3401/MizanAssess/actions) runs source checks, independent local database resets and the browser smoke test in separate jobs. The [CI definition](.github/workflows/ci.yml) is the authoritative list of commands.

### Troubleshooting

| Symptom | Check |
| --- | --- |
| Backend not configured | Run the config generator with an independent project's public URL/key, then refresh the served files. |
| Authentication unavailable | Check `supabase status`, the API origin, key type and browser CDN availability. |
| Teacher login rejected | Verify that the trusted profile role is `teacher` or `admin`, the profile is active and the identifier/password are correct. |
| No academic level or subject | Create the synthetic academic level first and ensure catalogue records are active. |
| Cannot publish an assessment | Verify the candidate's enrolment, schedule, selected subject, active questions/concepts and complete solutions. |
| Written marks not yet visible | Examiner review and publication are required for written responses. |
| AI/OCR unavailable | Expected. No AI API is needed; use manual examiner marking. |
| Local migration or security test fails | Read the failed migration or test assertion. Do not bypass RLS or weaken validation. Report a reproducible synthetic issue. |

## Optional hosting architecture

Vercel is an optional static frontend host, not a backend or a requirement. The intended deployment is a separately configured static frontend served over HTTPS and a **new, independent** Supabase backend with its own Auth, PostgreSQL schema, private storage and account-management functions. Do not reuse existing institutional credentials or databases.

Once the release gates pass, the deployer should:

1. Provision a dedicated backend, apply the reviewed migrations, configure Auth and private Storage, and deploy only the required reviewed Edge Functions.
2. Bootstrap a trusted administrator and verify authorization, registration, upload, timed submission and manual marking with two synthetic candidates.
3. Configure the frontend build environment with the independent Supabase URL and public publishable key. Run `node scripts/setup/configure.mjs` and stage only `index.html`, `assets/` and `templates/` as static output, preserving the generated `vercel.json` security headers in the project configuration.
4. Configure the static Vercel project to publish that output, then verify HTTPS, CSP, allowed Auth redirect/site URLs, role scoping and successful synthetic workflow tests.
5. Review backup, retention, accessibility, rate limiting, dependency security and operational costs before admitting real candidates.

There is no requirement to purchase an AI subscription, enable AI secrets or deploy an AI provider integration. No hosted installation has been provisioned by this repository; the deployment outline is not a tested production recipe.

## Release status and limitations

| Gate | Status at initial source preview |
| --- | --- |
| Local source and mocked workflow checks | 103 of 103 passed |
| GitHub Actions source checks | Passed |
| GitHub Actions browser smoke | Passed (stubbed services, not authenticated end-to-end) |
| Migration replay and database security tests | Overall job failed: synthetic question lacked an active concept; further verification required |
| Real authenticated browser assessment and upload/marking flow | Not yet verified |
| AI API integration | Out of scope; no provider connection |
| Hosted deployment / actual student data | Not provided; not approved for production |

See [the initial workflow run](https://github.com/MTalal-3401/MizanAssess/actions/runs/50600721624) and [current Actions runs](https://github.com/MTalal-3401/MizanAssess/actions) for updated results. Read the [roadmap](docs/ROADMAP.md) for remaining release gates. This is a development preview; no institutional or production system should rely on it until the necessary fixes and complete testing are finished.

## Contributing and licence

Contributions to core assessment functionality, manual marking, accessibility, usability, documentation and tests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). Use a separate branch, synthetic fixtures and a focused pull request. Do not include confidential educational materials, personal data or secrets.

MizanAssess is licensed under the **GNU Affero General Public License, version 3 (AGPL-3.0-only)**. See the full [LICENCE text](LICENSE) for the conditions of use, modification, distribution and network interaction. Third-party dependencies and assets are subject to their respective licences.

MizanAssess is an independently maintained open-source assessment project. Its public repository is https://github.com/MTalal-3401/MizanAssess.
