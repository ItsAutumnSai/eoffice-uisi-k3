# eoffice-uisi-k3

E-Office web app: a Vue 3 + Vite frontend (`web/`) on a Node.js + TypeScript + Express API with MySQL 8.
The backend runs its `.ts` files directly on Node 24+ (type stripping), so there is no compile step; `npm run typecheck` runs `tsc`.
Target architecture: [docs/architecture.html](docs/architecture.html).
Implemented so far: **FR-10** division workspaces and **FR-05** archive numbering (including the FR-02 transaction lock).

![ERD](docs/erd.png)

## Setup

```bash
cp .env.example .env      # fill in DB_PASSWORD and JWT_SECRET
npm install
npm run db:migrate        # apply db/migrations
npm run db:seed           # dummy divisions, users, archive-code catalog
# to approve letters, also set a signing certificate: see "Official PDFs"
npm run build             # build the web app into web/dist
npm run dev               # http://localhost:3000  (gateway + services, restarts on change)
```

While working on the frontend, run `npm run web:dev` next to `npm run dev` and open http://localhost:5173: Vite reloads on every change and forwards `/api` to port 3000.

`npm run db:fresh` drops every table, then migrates and seeds again.
`npm run erd` regenerates `docs/erd.svg` and `docs/erd.png` from the live schema (needs `google-chrome`).

Dummy users (password `password123`): `ki.kepala@uisi.test` (HEAD), `ki.staf@uisi.test`, `ki.staf2@uisi.test`, and the same pattern for `keu.` and `sdm.`. `admin@uisi.test` is an admin (KI division).

To make an existing account an admin (e.g. the first real admin): `npm run admin:grant -- nama@uisi.ac.id` (add `--revoke` to remove).

## Frontend

`web/` is a Vue 3 app (Vue Router with hash URLs, Pinia for the session) built by Vite into `web/dist`, which Express serves. The letter editor is TipTap. The pages follow the Figma file *E-Office* (Instrument Sans, `#27272a` / `#cb3737`):

- **Login** (`#/login`): email + password against `POST /api/auth/login`. "Ingat saya" keeps the token in `localStorage`, otherwise `sessionStorage`. The Google button signs in with Google when it is configured (see below).
- **Beranda** (`#/`): HEAD sees the approval queue (submitted documents of their division), STAFF sees their own letters and drafts.
- **Dokumen Divisi** (`#/dokumen`): the whole division workspace (FR-10), filterable by status.
- **Approval rights** (FR-06): approve, reject and request-revision go through the `requireApprover` middleware (`packages/shared/src/rbac.ts`). Only a Kepala Divisi (`HEAD`) of the letter's own division may use them, and nobody can approve a letter they wrote themselves; anyone else gets 403 `Wewenang ditolak: Hanya Kepala Divisi yang dapat menyetujui surat`, and the buttons are only shown to that head. The role is read from the database on every request, so changes apply immediately.
- **Detail / review** (`#/dokumen/:id`): letter preview, a vertical status timeline (FR-07, `GET /api/documents/:id/history`: status, date and time, actor with role, notes; the latest step is green when approved, yellow while waiting, red when rejected, and a rejection shows the reason and the released number), and approve / request revision / reject (HEAD) or submit / cancel (author).
- **Admin** (`#/admin`, `#/admin/divisi`, admins only): list users (filter by division and role, search by name or email), add and edit them (division, role, active), reset passwords, and add or edit divisions and their archive code. Leaving the password empty generates a temporary one that is shown once. Users without documents or history can be deleted permanently; users with history can only be deactivated, so the audit trail stays intact. Admins cannot deactivate or delete themselves, delete other admins, or deactivate their own division. Admin rights cannot be granted or revoked from the page or API; only `npm run admin:grant` on the server can. Roles: `STAFF` (Staf), `HEAD` (Kepala Divisi), `STUDENT_AFFAIRS_HEAD` (Kepala Kemahasiswaan, see below). API: `/api/admin/users` (GET, POST, PATCH and DELETE `/:id`), `/api/admin/users/:id/reset-password`, `/api/admin/divisions` (GET, POST, PATCH `/:id`).
- **Kepala Kemahasiswaan** (role `STUDENT_AFFAIRS_HEAD`): stands above the divisions, so the account has no division (migration 008; the admin page leaves the division empty for this role) and no division workspace. Every letter a Kepala Divisi approves is forwarded automatically to their **Surat Masuk** (`#/disahkan`, `GET /api/documents/approved`, optional `division_id`), with who approved it and when; the approval in the letter's history says so. Once a letter is handled they mark it as processed (`POST /api/documents/:id/processed`, optional `note`): it moves to **Riwayat Diproses** (`#/disahkan/riwayat`, `?processed=1`) and stays readable there; `DELETE /api/documents/:id/processed` puts it back. The owning division sees the mark in the letter's details and history. Read-only otherwise: they cannot approve, edit, cancel or send letters, and letters not yet approved stay hidden. Dummy account: `kemahasiswaan@uisi.test`.
- **KORIN** (FR-11): approving a letter that has a destination division sends it there automatically, in the approval's transaction, and the history records it. Letters without a destination, or addressed to their own division, are only approved. If the destination has been deactivated since, the approval is refused and the head can return the letter for revision. Staff of the owning division can also send an approved letter to further divisions from its detail page (`POST /api/documents/:id/korin` with `division_id` and an optional `note`); a division receives a letter only once. It appears in that division's **Kotak Masuk KORIN** (`#/korin`, `GET /api/korin/inbox`) with an unread badge, and the receiving division can open the letter and its history. Drafts, letters waiting for approval and rejected letters cannot be sent. The Kepala Divisi does not send KORIN by hand; they only see where it was sent.
- **Arsip** (`#/arsip`, FR-08, `GET /api/documents/archive`): approved letters the division may open, its own and those received as KORIN. Searches the letter number and subject, and filters by category and approval date (both days included, in `APP_TZ`). The filters stay in the URL, and each letter opens with its full review and approval history. Kepala Kemahasiswaan uses Riwayat Diproses instead.
- **Notifikasi** (FR-04, the bell in the top bar, `/api/notifications`): document-service checks at start and every `REMINDER_CHECK_MINUTES` (default 15) for letters waiting for approval longer than `REMINDER_AFTER_HOURS` (default 24) and reminds the Kepala Divisi of that division. Each reminder names the letter and opens the approval queue. A head gets one reminder per submission, also with several copies of the service running, and it disappears once the letter is decided or cancelled. Authors are told when their letter is approved or rejected, with a link to it. The bell shows the unread count, refreshed every minute, and notifications can be marked as read one by one or all at once. In-app only: no email is sent.
- **PDF resmi** (FR-12, FR-08): approving a letter makes its signed PDF. "Unduh PDF resmi" on the letter page downloads it and is only active when the letter is approved and the file exists. See [Official PDFs](#official-pdfs-fr-12).
- **Templates** (`#/buat`, `/api/templates`): "Buat Dokumen Baru" first asks for a template. Every division starts with the shared templates: *Korespondensi Intern (KORIN)* (migrations 006 and 007), *Surat Tugas*, *Surat Keterangan*, *Surat Undangan*, *Surat Edaran*, *Surat Pengantar* and *Berita Acara* (migration 012). Text in `[square brackets]` is for the author to fill in. A shared template suggests the archive-code category of the same name if that exists when the migration runs. Staff can make their own templates for their division (`#/template/baru`): name, printed title, an optional form code (printed in a box in the top corner), a suggested category and the starter body. The creator, the division head or an admin may change or remove a division template; shared templates are admin-only. A letter keeps the title and form code it was written with, so later template edits do not change it. "Surat kosong" starts without a template.
- **Editor** (`#/buat/:templateId`, `#/buat/kosong`, `#/dokumen/:id/edit`): the letter on the UISI paper layout (form code, kop, underlined title and number, Yang terhormat / Dari / Lampiran / Perihal, body, "Gresik, date" and the signer: the approving head, otherwise the current Kepala Divisi), written with TipTap. Its schema only allows paragraphs, bold, italic, underline, an H3 heading, lists and quotes, so pasted content cannot bring in anything else. The body is saved as the editor's JSON document in a MySQL `JSON` column (migration 009 converted the HTML bodies saved before), and the API refuses any node, mark or attribute outside that schema; the letter view renders it to HTML from the same schema. Fields: Perihal, Kategori Kode Arsip, an optional divisi tujuan (printed as "Yang terhormat") and Lampiran. Saving or submitting with an empty Perihal, Kategori or letter body is blocked and the empty fields are highlighted; the API also refuses to submit an empty letter.

## Official PDFs (FR-12)

Approving a letter draws it as a PDF on the UISI layout, signs it with the server's certificate and stores it, in the same transaction as the approval. If any of that fails, the letter keeps its status, the head sees `Pengesahan sertifikat digital gagal, sehingga status surat tidak berubah…`, the cause is written to the server log, and approving can be tried again. **Without a certificate no letter can be approved.**

| Setting | What |
|---|---|
| `PDF_SIGN_P12_PATH` | the certificate with its private key (`.p12`/`.pfx`, RSA) |
| `PDF_SIGN_P12_PASSPHRASE` | its passphrase |
| `PDF_STORAGE_DIR` | where the PDFs are kept (default `storage/letters`). Back it up together with the database |

Relative paths start at the repository root. Keep the certificate outside git (`secrets/`, `storage/`, `*.p12` and `*.pfx` are ignored) and outside `web/`. With Docker, put it in `./secrets/sign.p12`, readable by uid 1000; the PDFs go to the `letters` volume.

A self-signed certificate is enough for the MVP:

```bash
mkdir -p secrets && chmod 700 secrets
openssl req -x509 -newkey rsa:3072 -days 365 -subj "/O=Universitas Internasional Semen Indonesia/CN=E-Office UISI" \
  -keyout secrets/sign.key -out secrets/sign.crt
openssl pkcs12 -export -inkey secrets/sign.key -in secrets/sign.crt -out secrets/sign.p12
```

- **Trust:** with a self-signed certificate Adobe Acrobat shows that the document is unchanged but that the signer is unknown. "Signed and all signatures are valid" needs a certificate from an authority Acrobat trusts, or the certificate added by hand as trusted on each computer.
- One certificate signs for the whole server. The approver's name is printed on the letter and stored in the signature.
- The PDF is locked: the signature permits no changes, so a reader reports any later edit.
- `GET /api/documents/:id/pdf` gives the file to whoever may open the letter. The server compares it with the hash taken at signing, so it is always the file that was approved. Each download is recorded in `document_downloads` (who and when).
- A missing file gives 404 `File arsip tidak ditemukan, hubungi Administrator`. Letters approved before this feature have no PDF and give the same message.
- Characters the PDF font lacks, such as emoji, block the approval with a message naming the character.
- The fonts in `services/document-service/assets/fonts` are Liberation Serif (SIL Open Font License).

## Google sign-in

1. In Google Cloud Console, create an OAuth client of type **Web application**. Add the redirect URI `https://<your-domain>/api/auth/google/callback`, and `http://localhost:3000/api/auth/google/callback` for local testing. Google requires HTTPS for any other host.
2. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` and `GOOGLE_ALLOWED_DOMAINS` in `.env`, then restart the app. `GOOGLE_ALLOWED_DOMAINS=uisi.ac.id` admits `@uisi.ac.id` and every subdomain, such as `@student.uisi.ac.id`; list more domains separated by commas.
3. A Google account signs in only if its email already exists in `users` and is active. Accounts are not created automatically, because each user needs a division and a role.

Flow: `GET /api/auth/google` redirects to Google with a one-time `state` cookie. Google returns to `/api/auth/google/callback`, where the server checks the `state`, verifies the ID token (signature, audience, verified email, allowed domain), and issues the same JWT as password login. The browser receives it at `/#/sso`. Password login keeps working alongside.

## Architecture

Target design: [docs/architecture.html](docs/architecture.html). What runs today:

```
browser ─▶ Traefik ─┬─ /api/auth, /api/admin, /api/divisions ──────▶ auth-service ──────┐
                    ├─ /api/documents, /api/korin, /api/categories ─▶ document-service ──┴─▶ MySQL 8
                    └─ everything else ─────────────────────────────▶ web (nginx + Vue)
```

| Path | What |
|---|---|
| `web/` | Vue 3 + Vite web app (Vue Router, Pinia, TipTap) |
| `services/auth-service/` | password and Google sign-in, JWT, users, divisions (admin) |
| `services/document-service/` | drafts, numbering (FR-02/05), approval (FR-06), history (FR-07), archive search (FR-08), KORIN (FR-11), notifications (FR-04), signed PDFs (FR-12) |
| `packages/shared/` | config, MySQL pool and transactions, errors, Zod validation, JWT check, roles, the route table |
| `scripts/start.ts` | runs every service plus a small gateway on one machine, without Docker |
| `db/migrations/` | the schema, applied by `npm run db:migrate` |

Every service verifies the same JWT and reloads the user from the database on each request, so division isolation (FR-10) and role checks (FR-06) hold in all of them. Only auth-service issues tokens. `packages/shared/src/routes.ts` lists which service owns which `/api` prefix; Traefik's rules in `docker-compose.yml` must match it (a test checks this).

The services still share one MySQL database. The separate archive-service, signing-service and notification-service of the target design, with Redis/BullMQ and MinIO, do not exist yet: archive search, reminders and PDF signing run inside document-service, and the PDFs are on its disk.

## Deploy on a server (Docker)

```bash
git pull
cp .env.example .env      # first time: set DB_PASSWORD, MYSQL_ROOT_PASSWORD, JWT_SECRET
docker compose up -d --build
docker compose run --rm migrate node scripts/seed.ts   # optional dummy data
```

Traefik publishes the app on `APP_PORT` (default 80). Compose starts MySQL, applies migrations once, then starts the services; Traefik only sends traffic to a container once its `/healthz` (app and database) answers.

HTTPS with Let's Encrypt (needed for Google sign-in on a real domain): set `DOMAIN` and `ACME_EMAIL` in `.env`, point the DNS at the server, open ports 80 and 443, then
`docker compose -f docker-compose.yml -f docker-compose.tls.yml up -d --build`.

Without Docker: `npm ci && npm run build && npm run db:migrate && npm start`. `scripts/start.ts` starts each service as its own process (ports `PORT+1`, `PORT+2`) behind a small gateway on `PORT` that does Traefik's job. The Docker target `standalone` packs the same thing into one container.

### Scaling

- Requests carry a JWT and no server session, so any copy of a service can serve any request. Add copies with `docker compose up -d --scale document-service=3`; Traefik balances between them. They must share one `PDF_STORAGE_DIR` (in Compose the `letters` volume).
- Each copy opens up to `DB_POOL_SIZE` MySQL connections. Keep the total across all copies under MySQL `max_connections` (compose sets 500).
- Archive numbering stays correct with many copies because the lock is in MySQL (`SELECT ... FOR UPDATE`), not in process memory.

## Tests

`npm test` starts auth-service and document-service in the test process and routes each request to its service, like the gateway. The integration tests wipe the database they run against, so they only run when `DB_NAME` ends in `_test` or `ALLOW_DB_RESET=1` is set:

```bash
DB_NAME=eofficeuisi_test npm test   # preferred: a separate database
ALLOW_DB_RESET=1 npm test           # uses DB_NAME from .env; reseed afterwards with npm run db:fresh
```

## Archive number rules (FR-05)

Format: `{seq}/{DIVISION_CODE}/{ARCHIVE_CODE}/{MM}.{YY}`, where `seq` has 3 digits and `ARCHIVE_CODE` is the Yayasan archive code of the letter's category. For example, the 5th letter of division KI in December 2026, a Surat Undangan (`UND`), is `005/KI/UND/12.26`.

- The number is generated **on submit only**: when a staff member submits to their head of division, or when a head of division submits their own document (another head of the division must approve it). Drafts never have a number.
- The sequence is per division and resets to `001` every calendar month. All categories share it: after `005/KI/UND/12.26` the next letter could be `006/KI/SK/12.26`. The month is decided in `APP_TZ` (default `Asia/Jakarta`).
- **Revision**: the head requests a revision, the author fixes and resubmits, and the document keeps its number with a suffix: `005/KI/UND/12.26/REV.1`, then `REV.2`, and so on. If the category changed during the revision, the archive code follows the new category.
- **Reject / cancel** before approval: the number goes back to the pool. The next submission in the same division and month reuses the lowest released number first (with its own category's archive code).
- **Approve**: the number becomes `USED` and is never recycled.
- A category whose archive code is not configured blocks submission with `Kode arsip kategori belum terdaftar`.
- Duplicates (FR-02): `letter_numbers` (division, month, seq) and `documents.archive_number` are unique in the database. If the counter in `number_sequences` ever falls behind the issued numbers (manual edit, restore), the next number continues after the highest issued one. If a duplicate still slips through, the submission rolls back and returns 409 `Nomor surat sudah terdaftar di sistem…`.
- Concurrency: the division-month row in `number_sequences` is locked (`SELECT ... FOR UPDATE`) while a number is issued, so concurrent submissions queue up. Any failure rolls the transaction back, so no number is lost.

## Workspace rules (FR-10)

- `users`, `documents`, `number_sequences` and `letter_numbers` all reference `divisions`.
- A document's `division_id` always comes from the logged-in user, never from the request.
- `GET /api/documents` only returns the user's own division. Drafts are visible only to their author.
- Opening another division's document returns **404** unless a `document_recipients` row grants that user or division access (the KORIN access that FR-11 will create).

## API

All endpoints except login need `Authorization: Bearer <token>`.

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/api/auth/login` | anyone | `{ email, password }` → `{ token, user }` |
| GET | `/api/auth/providers` | anyone | `{ google: true/false }` |
| GET | `/api/auth/google` | anyone | redirects to Google; returns via `/api/auth/google/callback` |
| GET | `/api/auth/me` | any user | |
| GET | `/api/categories` | any user | active letter categories with archive codes |
| GET | `/api/documents?status=&limit=&offset=` | any user | own division only |
| GET | `/api/documents/archive?q=&category_id=&date_from=&date_to=&limit=&offset=` | division members | approved letters → `{ data, total }`; dates are `YYYY-MM-DD` |
| POST | `/api/documents` | any user | `{ title, content?, category_id }` → DRAFT |
| GET | `/api/documents/:id` | own division / KORIN recipient | 404 otherwise |
| GET | `/api/documents/:id/logs` | same as GET `/:id` | status history with notes |
| PATCH | `/api/documents/:id` | author | DRAFT, REVISION_REQUESTED, REJECTED |
| POST | `/api/documents/:id/submit` | author | generates the number, or the `/REV.n` suffix |
| POST | `/api/documents/:id/request-revision` | HEAD of division | `{ note }`, keeps the number |
| POST | `/api/documents/:id/reject` | HEAD of division | `{ note }`, releases the number |
| POST | `/api/documents/:id/cancel` | author | releases the number |
| GET | `/api/notifications?limit=&offset=` | any user | own notifications → `{ data, unread }` |
| POST | `/api/notifications/:id/read`, `/api/notifications/read-all` | any user | marks own notifications as read |
| POST | `/api/documents/:id/approve` | HEAD of division | not the author; finalizes the number and makes the signed PDF; 503 and no change if signing fails |
| GET | `/api/documents/:id/pdf` | same as GET `/:id` | the signed PDF of an approved letter; records the download |
