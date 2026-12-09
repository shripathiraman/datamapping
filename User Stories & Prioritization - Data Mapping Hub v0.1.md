# User Stories & Prioritization — Data Mapping Hub

Dec 8, 2026 · @Shripathi Raman R

Version 0.1. 28 user stories cover every functional requirement in [PRD v0.2](<PRD Data Mapping Hub (Confluence) v0.2.md>), grouped in eight epics that follow the screens. Each epic links to its artboard on the [design canvas](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme). Acceptance criteria are Given/When/Then. Sample names (MAP-009 "Unfunded commitment", `CAPITAL_CALL`, `JOB_EXT_COMMIT`, R25.1) come from the canvas and are made up. The scoring at the end is a first pass to be replaced by your team's and the developer's numbers.

## Story index

21 stories are Must for the pilot, 4 Should, 3 Could. Sizes are T-shirt guesses, to be sized at refinement.

| ID | Story | Persona | PRD requirement | PRD priority | MoSCoW | Size |
| --- | --- | --- | --- | --- | --- | --- |
| US-01 | Register tables and columns of the three layers | Hub admin, BA | FR-1, FR-4 | P0 | Must | M |
| US-02 | Register a screen with its menu path and screenshot | BA | FR-2, FR-4 | P0 | Must | M |
| US-03 | Keep the field list of each screen, with markers | BA | FR-3 | P0 | Must | M |
| US-04 | Maintain jobs, schedules, domains and reviewers | Hub admin | FR-5, FR-41 | P0 | Must | S |
| US-05 | Search mappings across every layer | Everyone | FR-6 to FR-9 | P0 | Must | M |
| US-06 | Export search and browse results to Excel | BA, Manager | FR-10, FR-32 | P1 | Should | M |
| US-07 | See the end-to-end lineage of one field | BA, Dev, Ops | FR-11 to FR-13, FR-18 | P0 | Must | M |
| US-08 | Record a business field (wizard step 1) | BA | FR-19, FR-20 | P0 | Must | S |
| US-09 | Record sources, join keys, filters and DWH target (step 2) | BA, Dev | FR-19 | P0 | Must | L |
| US-10 | Record extraction targets (step 3) | BA, Dev | FR-19 | P0 | Must | S |
| US-11 | Link the field to screens and mark it (step 4) | BA | FR-19 | P0 | Must | M |
| US-12 | Check and submit, or save a draft (step 5) | BA | FR-19, FR-20 | P0 | Must | M |
| US-13 | Import mappings from Excel with row checks | BA | FR-28 to FR-31 | P0 | Must | L |
| US-14 | Import tables and screen fields from Excel | BA, Hub admin | FR-28 to FR-31 | P0 | Must | M |
| US-15 | Approve or return a submission | Domain owner | FR-26, FR-27 | P0 | Must | M |
| US-16 | Find my drafts and returned items in My work | BA | FR-14, FR-37 | P1 | Must | M |
| US-17 | Run impact analysis from a table or column | BA, Dev | FR-21 to FR-24 | P0 | Must | L |
| US-18 | Run impact analysis from a screen, field or job | Ops | FR-21, FR-22, FR-24 | P0 | Should | M |
| US-19 | Run impact analysis for a whole CR | BA | FR-21, FR-24 | P0 | Should | M |
| US-20 | See data type mismatches and jobs to retest | Dev | FR-24 | P0 | Must | M |
| US-21 | Save an impact analysis and link it to a CR | BA, Change manager | FR-25 | P0 | Should | S |
| US-22 | Register releases and CRs, and go live | Change manager | FR-35, FR-36 | P1 | Must | M |
| US-23 | Re-check mappings after a release | BA | FR-15, FR-34 | P1 | Must | S |
| US-24 | See when a change will show on the portal | Ops | FR-16 | P1 | Could | M |
| US-25 | Browse every field and find what is not mapped | BA | FR-32 | P0 | Must | M |
| US-26 | See coverage on a dashboard | Manager | FR-33 | P2 | Could | M |
| US-27 | Compare versions of a mapping | BA, Reviewer | FR-17, FR-40 | P2 | Could | S |
| US-28 | Save safely with many editors, and read-only without rights | Everyone | FR-38, FR-39 | P0 | Must | L |

Personas follow the PRD: Business Analyst (BA, primary), Developer (Dev), Operations user (Ops), Domain owner / Data governance (reviewer), Change / Delivery manager, Hub admin. FR-36 (CR lookup in Jira) is P2 inside US-22.

## Epic A — Master data: tables, screens, fields, jobs

Tables, screens and fields are recorded once; mappings point at them by ID. Without this epic, no dropdown in the wizard has anything to show.

Screen design: [Screen registry](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Screens). Table register and Admin settings are not on the canvas yet.

### US-01 · Register tables and columns of the three layers

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-01 | Hub admin, BA | P0 · Must | Master data | M |

**As a** hub admin, **I want** every table and column of the Application DB, DWH and extraction layer recorded once with its data type, **so that** mappings pick real columns from a list and a rename is fixed in one place.

**Context.** FR-1, FR-4. Most tables arrive by import (US-14); this story covers the register itself and single edits.

**Acceptance criteria**

- **AC-1 Add** — **Given** I am a hub admin, **when** I add table `APP_A.COMMITMENT` in layer Application DB with column `AMOUNT DECIMAL(18,2)`, **then** it is listed under Application DB and can be picked in the wizard.
- **AC-2 Unique** — **Given** `APP_A.COMMITMENT` exists in Application DB, **when** I add it again in the same layer, **then** save is blocked with "already registered".
- **AC-3 Rename follows** — **Given** MAP-009 uses `CAPITAL_CALL.CALLED_AMT`, **when** I rename the column to `CALLED_AMOUNT`, **then** search, detail and impact show `CALLED_AMOUNT` for MAP-009 with no edit to the mapping.
- **AC-4 No delete in use** — **Given** a column is used by any mapping, **when** I try to delete it, **then** delete is refused and I am offered **Mark retired**.
- **AC-5 Retire** — **Given** I mark a used column Retired, **when** the change is saved, **then** each mapping using it shows status Gap with "points at a retired column".

**Design notes.** Same left list / right detail layout as Browse fields (US-25), DB source selected.

**Technical notes.** `tables[]` in `dmh-master.json`; IDs like `T-APP-COMMITMENT` never change after creation.

**Dependencies.** US-28 (saving).

**Out of scope.** Reading the database catalogue automatically.

### US-02 · Register a screen with its menu path and screenshot

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-02 | BA | P0 · Must | Master data | M |

**As a** BA, **I want** to register each screen of Application A and the portal once with its menu path and screenshot, **so that** nobody types the same navigation path into twenty mappings.

**Context.** FR-2, FR-4. Agreed on 23 Nov 2026: screens are master data, mappings point to them.

**Acceptance criteria**

- **AC-1 Register** — **Given** I am on the screen registry, **when** I choose Application A, add menu levels "Investors › Investor profile › Commitments", name "Commitments tab", ID `APPA-INV-03` and a PNG, and click **Save and add fields**, **then** the screen is listed with its path and I am taken to its field list.
- **AC-2 Required** — **Given** application, path or name is empty, **when** I save, **then** save is blocked and the empty fields are marked.
- **AC-3 Unique ID** — **Given** `APPA-INV-03` exists, **when** I register another screen with that ID, **then** save is blocked.
- **AC-4 Image limit** — **Given** I drop a 3 MB file or a PDF, **when** it uploads, **then** it is rejected with "PNG or JPG up to 2 MB".
- **AC-5 Rename once** — **Given** 12 mappings show on "Commitments tab", **when** I rename the menu level "Investor profile" to "Investor", **then** all 12 show the new path.

**Design notes.** Canvas "Register a screen" panel: path built with **Add level**, chips with ›. Upload control shows "No client data in screenshots".

**Technical notes.** Screenshot saved as attachment `dmh-scr-APPA-INV-03.png`, loaded with its version.

**Dependencies.** US-28.

**Out of scope.** Capturing screenshots automatically.

### US-03 · Keep the field list of each screen, with markers

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-03 | BA | P0 · Must | Master data | M |

**As a** BA, **I want** every field on a screen listed with its kind and a marker on the screenshot, **so that** unmapped fields show up as gaps and users see exactly which field is meant.

**Context.** FR-3. This list is the inventory that coverage is measured against (decided 1 Dec 2026).

**Acceptance criteria**

- **AC-1 Add field** — **Given** screen `DWA-COM-01` is open, **when** I add label "Unfunded amount", kind Column, **then** it appears numbered in the field list with "Not mapped · map it".
- **AC-2 Mark** — **Given** a field is listed, **when** I click **Mark** and then a point on the screenshot, **then** a numbered marker appears there and is kept after reload.
- **AC-3 Technical** — **Given** a field of kind Technical, **when** coverage is worked out, **then** it is listed as "Technical · not traced" and not counted.
- **AC-4 Field in use** — **Given** a field is used by a mapping, **when** I try to delete it, **then** delete is refused and the mapping is named.

**Design notes.** Canvas: field list on the right with numbers matching the markers.

**Technical notes.** `screenFields[]` with `pin {x, y}` as a share of the image (0 to 1), so markers survive a resized screenshot.

**Dependencies.** US-02.

**Out of scope.** Drawing boxes; one point per field only.

### US-04 · Maintain jobs, schedules, domains and reviewers

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-04 | Hub admin | P0 · Must | Master data | S |

**As a** hub admin, **I want** to keep domains with their owners and reviewers, and extraction jobs with their schedules, **so that** reviews reach the right person and timing can be worked out.

**Context.** FR-5, FR-41. Admin settings is not on the canvas yet.

**Acceptance criteria**

- **AC-1 Domain** — **Given** I add domain Investor with owner and two reviewers, **when** a mapping in Investor is submitted, **then** it appears in those reviewers' queues.
- **AC-2 Governance fallback** — **Given** a domain's only reviewer submits, **when** it is submitted, **then** it goes to the data governance team.
- **AC-3 Job** — **Given** I add `JOB_EXT_COMMIT` daily at 06:00, reading `DWH_COMMITMENT` and loading `EXT_COMMITMENT_FACT`, **when** I open step 3 of the wizard, **then** the job is offered for that target table.
- **AC-4 Sync** — **Given** the sync interval is 5 minutes, **when** I change it to 10, **then** "When will it show?" uses 10.
- **AC-5 Admins only** — **Given** I am not a hub admin, **when** I open the app, **then** I do not see the gear icon.

**Design notes.** Gear icon at the right of the top bar.

**Technical notes.** `dmh-config.json`.

**Dependencies.** None.

**Out of scope.** Importing schedules from the scheduler.

## Epic B — Search and mapping detail

Screen design: [Search](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Main), [Mapping detail](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Lineage).

### US-05 · Search mappings across every layer

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-05 | Everyone | P0 · Must | Search and detail | M |

**As a** BA, **I want** one search box that finds any business field, table, column or screen, **so that** I find a mapping without knowing which layer it sits in.

**Context.** FR-6 to FR-9.

**Acceptance criteria**

- **AC-1 Any layer** — **Given** MAP-009 uses `CAPITAL_CALL.COMMITMENT_ID` as a join key, **when** I search "commitment_id", **then** MAP-009 is in the results.
- **AC-2 Filters** — **Given** results include Investor and Fund mappings, **when** I pick domain Investor and status Needs re-check, **then** only Investor mappings needing re-check remain and the chip counts update.
- **AC-3 Row** — **Given** a result, **then** it shows field, status, domain, ID, verified release and lineage chips coloured by layer, with "+n" beyond two items per layer.
- **AC-4 Expand** — **Given** a result, **when** I expand it, **then** I see its screens and rules and an "Open full lineage" link.
- **AC-5 Nothing found** — **Given** no match for "xyz", **then** I see "No mapping matches xyz" with **Add one mapping** and **Import from Excel**.
- **AC-6 Speed** — **Given** 2,000 mappings, **when** I type, **then** results show within 1 second.

**Design notes.** Compact list, no sideways scroll at 1366 px (canvas fix of 26 Nov).

**Technical notes.** Index built in memory at load from `dmh-mappings.json` and `dmh-master.json`.

**Dependencies.** US-01, US-02.

**Out of scope.** Search inside rules' free text beyond plain matching.

### US-06 · Export search and browse results to Excel

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-06 | BA, Manager | P1 · Should | Search and detail | M |

**As a** BA, **I want** to export what I see to Excel, **so that** I can share it with people who do not use the hub.

**Context.** FR-10, FR-32.

**Acceptance criteria**

- **AC-1 Search export** — **Given** 14 results after filtering, **when** I click **Export to Excel**, **then** a file with 14 rows and one column per layer downloads.
- **AC-2 Browse export** — **Given** Browse fields filtered to Not mapped on a screen, **when** I export, **then** only those fields are in the file.
- **AC-3 Opens in Excel** — **Given** the file, **when** opened in Excel, **then** it opens without a repair warning and special characters (é, ü, €) are correct.

**Technical notes.** `.xlsx` written by `dmh-xlsx.js`; if .xlsx writing is delayed (PRD Stop and Escalate), UTF-8 .csv with BOM is accepted for v1.

**Dependencies.** US-05, US-25.

**Out of scope.** Formatting beyond a header row.

### US-07 · See the end-to-end lineage of one field

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-07 | BA, Dev, Ops | P0 · Must | Search and detail | M |

**As an** operations user, **I want** to see one field traced from Application A to the portal on one page, **so that** I can tell where a wrong number comes from.

**Context.** FR-11 to FR-13, FR-18.

**Acceptance criteria**

- **AC-1 Five columns** — **Given** MAP-009, **when** I open it, **then** I see App A screens, App DB, DWH, Extraction and Portal screens, with 2 sources, 1 join key, 1 filter, 1 DWH column, 2 extraction columns and 2 portal screens, and the matching summary line.
- **AC-2 Select** — **Given** I click `EXT_INVESTOR_SNAP.UNFUNDED`, **then** the panel shows its data type, rule and job.
- **AC-3 Screenshot** — **Given** I click a portal screen, **then** its screenshot shows with this field's marker; for a database item it says screenshots belong to screens.
- **AC-4 Actions** — **Given** the header, **when** I click **See impact**, **then** impact analysis opens with this mapping's objects; **Copy link** copies an address that opens MAP-009 directly.
- **AC-5 Ownership** — **Given** the page, **then** business owner, approver of the current version and last verified release are shown.

**Design notes.** Canvas Lineage artboard; "Derived field" tag when there is more than one source.

**Technical notes.** Address `#mapping/MAP-009`.

**Dependencies.** US-09 to US-11 for data.

**Out of scope.** Graph layouts other than the five columns.

## Epic C — Recording a mapping (wizard)

Five steps; Save draft at any step. Screen design: [Add mapping](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Entry).

### US-08 · Record a business field (step 1)

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-08 | BA | P0 · Must | Recording | S |

**As a** BA, **I want** to start a mapping with its business name, domain, owner and CR, **so that** everyone knows what the field means and why it was recorded.

**Context.** FR-19 step 1, FR-20.

**Acceptance criteria**

- **AC-1 Required** — **Given** the name is empty, **when** I click Next, **then** "Fix 1 field before you continue" appears and the name is marked.
- **AC-2 Duplicate** — **Given** "Unfunded commitment" exists, **when** I type it, **then** I see "A mapping called Unfunded commitment already exists" with a link to MAP-009.
- **AC-3 Requested** — **Given** I tick **Requested only**, **when** I go on, **then** steps 2 and 3 become optional and the mapping saves with status Requested.
- **AC-4 CR** — **Given** I pick CR-2481 and release R25.2, **then** the mapping is listed under CR-2481 on Releases & CRs once saved.

**Dependencies.** US-04 (domains), US-22 (CR list; free text until then).

**Out of scope.** Business glossary integration.

### US-09 · Record sources, join keys, filters and DWH target (step 2)

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-09 | BA, Dev | P0 · Must | Recording | L |

**As a** developer, **I want** to record every source column with how it is used, including join keys and filters, **so that** impact analysis finds columns that users never see.

**Context.** FR-19 step 2. The biggest blind spot found on 26 Nov 2026: join keys and filters.

**Acceptance criteria**

- **AC-1 Pick, don't type** — **Given** I pick table `APP_A.CAPITAL_CALL`, **when** I open the column list, **then** it shows only that table's columns with their data types.
- **AC-2 Several sources** — **Given** I click **+ Add another source column** twice, **then** I can record three sources, each with **Used as** (Value shown or Calculation input).
- **AC-3 Rule required** — **Given** two or more sources, **when** the calculation is empty and I click Next, **then** Next is blocked with "Calculation required when there is more than one source".
- **AC-4 Join key** — **Given** I add a join key `CAPITAL_CALL.COMMITMENT_ID` joining to `COMMITMENT.COMMITMENT_ID`, **then** it is saved with Used as Join key and is found by impact analysis on either column.
- **AC-5 Filter** — **Given** I add a filter `CAPITAL_CALL.STATUS <> 'CANCELLED'`, **then** it is saved with Used as Filter.
- **AC-6 Missing column** — **Given** the column is not listed, **when** I click "Column missing from the list?", **then** the table import opens in a new tab and the wizard keeps my entries.

**Design notes.** Canvas step 2 with the "Join keys & filters" section.

**Technical notes.** `app[]` items with `usedAs`, `joinsTo`, `condition`.

**Dependencies.** US-01.

**Out of scope.** Parsing SQL to fill this in.

**Open questions.** Who fills join keys: developers directly or as a follow-up task (PRD Open Questions).

### US-10 · Record extraction targets (step 3)

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-10 | BA, Dev | P0 · Must | Recording | S |

**As a** BA, **I want** to record one or more extraction columns with their rule and job, **so that** the path to the portal is complete and jobs can be traced.

**Context.** FR-19 step 3.

**Acceptance criteria**

- **AC-1 Several** — **Given** DWH `UNFUNDED_AMT`, **when** I add `EXT_COMMITMENT_FACT.UNFUNDED_AMT` and `EXT_INVESTOR_SNAP.UNFUNDED`, **then** both are saved with their own rule and job.
- **AC-2 Jobs offered** — **Given** I pick target table `EXT_COMMITMENT_FACT`, **then** the job list shows jobs that load that table first.
- **AC-3 Gap** — **Given** I choose "Not extracted yet - record as a gap", **then** I can go on, and after approval the status is Gap.

**Dependencies.** US-01, US-04.

**Out of scope.** Extraction-to-extraction chains.

### US-11 · Link the field to screens and mark it (step 4)

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-11 | BA | P0 · Must | Recording | M |

**As a** BA, **I want** to pick each screen and the exact field on it where users see this value, **so that** coverage and the operations view know which screens are affected.

**Context.** FR-19 step 4.

**Acceptance criteria**

- **AC-1 Pick** — **Given** I add portal screen `DWA-COM-01`, **when** I open "Field on screen", **then** it lists that screen's fields.
- **AC-2 Add missing field** — **Given** the field is not listed, **when** I add "Unfunded amount" from the wizard, **then** it is added to the screen's field list and selected.
- **AC-3 Marker** — **Given** the screenshot is shown, **when** I click a point, **then** the marker is saved on the field and shows on the detail page.
- **AC-4 Several screens** — **Given** I add two portal screens and one App A screen, **then** all three are saved with their fields.

**Dependencies.** US-02, US-03.

**Out of scope.** Screens of other applications.

### US-12 · Check and submit, or save a draft (step 5)

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-12 | BA | P0 · Must | Recording | M |

**As a** BA, **I want** a summary with automatic checks before I submit, and to save a draft at any time, **so that** I catch mistakes before a reviewer does and never lose work.

**Context.** FR-19 step 5, FR-20.

**Acceptance criteria**

- **AC-1 Summary** — **Given** step 5, **then** I see counts and items per layer and the checks: duplicate name, missing layers, data type mismatch between layers, columns without "Used as".
- **AC-2 Submit** — **Given** checks pass or only warn, **when** I choose the reviewer and click **Submit for review**, **then** status is In review and the item is in the reviewer's queue.
- **AC-3 Draft** — **Given** any step, **when** I click **Save draft**, **then** "Draft saved at hh:mm" shows and the draft is in My work.
- **AC-4 Leave** — **Given** unsaved changes, **when** I click Cancel or another top-bar link, **then** an in-page dialog offers Save draft & leave, Discard changes, Keep editing.
- **AC-5 Resubmit** — **Given** a returned mapping, **when** I reach step 5, **then** the reviewer's comment is shown at the top.

**Dependencies.** US-15, US-16.

**Out of scope.** Choosing a named reviewer outside the domain list.

## Epic D — Bulk import

Screen design: [Bulk import](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Import).

### US-13 · Import mappings from Excel with row checks

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-13 | BA | P0 · Must | Import | L |

**As a** BA, **I want** to load our existing mapping sheets through a template, see every row checked and fix errors in place, **so that** the first load takes days, not months.

**Context.** FR-28 to FR-31. Raised on 25 Nov 2026 as the top adoption risk: nobody enters 300 mappings through a wizard.

**Acceptance criteria**

- **AC-1 Template** — **Given** I pick Mappings, **when** I click Download, **then** an .xlsx with drop-down lists for domains, layers, registered tables and Used as, and one example row, downloads.
- **AC-2 Check** — **Given** a 48-row file with 2 unknown tables and 1 table name in lower case, **when** I upload it, **then** I see 45 Valid, 1 Warning with **Use NAV_PS**, 2 Errors with reasons, and filter tabs with those counts.
- **AC-3 Fix** — **Given** the warning, **when** I click the fix, **then** the row turns Valid.
- **AC-4 Submit** — **Given** 46 importable rows, **when** I click **Submit 46 rows for review**, **then** batch IMP-nnn is created, the rows are drafts, the 2 errors are in a downloadable error report, and the batch is one item in the review queue.
- **AC-5 Update existing** — **Given** a row's business field already exists and "Update existing" is off, **then** the row is an Error saying so; with it on, the row becomes an update shown as before/after in review.
- **AC-6 CSV** — **Given** the same rows as .csv, **then** the result is the same.
- **AC-7 Limit** — **Given** a file over 5,000 rows, **then** it is rejected with the limit.

**Technical notes.** `dmh-xlsx.js`; batches in `dmh-work.json`. Build CSV first, then .xlsx (PRD Risks).

**Dependencies.** US-01, US-03, US-15.

**Out of scope.** Rejecting single rows inside a batch at review.

### US-14 · Import tables and screen fields from Excel

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-14 | BA, Hub admin | P0 · Must | Import | M |

**As a** hub admin, **I want** to import table definitions and screen field lists, **so that** the registers are filled before anyone records mappings.

**Context.** FR-28 to FR-31 with templates Tables & columns and Screens & fields.

**Acceptance criteria**

- **AC-1 Tables** — **Given** a file of 3 tables and 40 columns with data types, **when** the batch is approved, **then** all appear in the register and in wizard dropdowns.
- **AC-2 Fields** — **Given** a file of 14 fields for `DWA-COM-01`, **when** approved, **then** the screen shows 14 fields, all Not mapped.
- **AC-3 Unknown screen** — **Given** a row for screen ID `DWA-XXX`, **then** the row is an Error "screen not registered".
- **AC-4 Bad type** — **Given** data type `DECIMEL(18,2)`, **then** the row is an Error naming the value.

**Dependencies.** US-01, US-02, US-15.

**Out of scope.** Screenshots in the import.

## Epic E — Review and My work

Screen design: [Review queue](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Review). My work is not on the canvas yet.

### US-15 · Approve or return a submission

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-15 | Domain owner | P0 · Must | Review | M |

**As a** domain owner, **I want** to see proposed changes against current values and approve or return them, **so that** only checked mappings count as Complete.

**Context.** FR-26, FR-27, FR-34.

**Acceptance criteria**

- **AC-1 Queue** — **Given** I review the Investor domain, **then** I see Investor items oldest first with submitter, time and note, and the top-bar count matches.
- **AC-2 Diff** — **Given** an update to MAP-009, **then** each changed field shows Current and Proposed, and the automatic checks.
- **AC-3 Approve** — **Given** I click **Approve & publish**, **then** a new version is saved with me as approver and status becomes Complete or Gap by the rules.
- **AC-4 Return** — **Given** the comment is empty, **when** I click **Return with comment**, **then** it is blocked; with a comment, the item goes to the submitter's Returned to me.
- **AC-5 Four eyes** — **Given** I submitted the item, **then** I cannot approve it; I see "another reviewer has to approve it" and **Withdraw**.
- **AC-6 Batch** — **Given** an import batch, **then** I see rows in file, new, updates, left out, and approve or return the batch as a whole.

**Dependencies.** US-04.

**Out of scope.** Multi-level approval chains.

### US-16 · Find my drafts and returned items in My work

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-16 | BA | P1 · Must | Review | M |

**As a** BA, **I want** one place with my drafts, items returned to me and items waiting for review, **so that** nothing I started gets lost.

**Context.** FR-14, FR-37. Agreed in principle on 1 Dec 2026; not on the canvas yet. Must, because without it returned items have no inbox.

**Acceptance criteria**

- **AC-1 Tabs** — **Given** I have 2 drafts, 1 returned and 1 waiting, **then** the tabs show those counts and the top-bar badge shows 3.
- **AC-2 Returned** — **Given** a returned mapping, **then** the reviewer's comment is shown first with **Fix & resubmit**, which opens the wizard.
- **AC-3 Waiting** — **Given** a waiting item, **then** I see who it is with and since when, and **Withdraw** turns it back into a draft.
- **AC-4 Detail bar** — **Given** I open a draft's detail page, **then** a status bar offers **Submit for review** and **Edit**.
- **AC-5 Delete draft** — **Given** a draft I created, **when** I delete it, **then** an in-page dialog confirms and it is removed; I cannot delete others' drafts.

**Dependencies.** US-12, US-15.

**Out of scope.** Email notifications.

## Epic F — Impact analysis

Screen design: [Impact analysis](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Impact).

### US-17 · Run impact analysis from a table or column

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-17 | BA, Dev | P0 · Must | Impact | L |

**As a** BA, **I want** to pick a table or column and see every mapping, extraction table and screen that depends on it, **so that** I size a change request before it is built.

**Context.** FR-21 to FR-24.

**Acceptance criteria**

- **AC-1 Downstream** — **Given** I start from `DWH_COMMITMENT.UNFUNDED_AMT`, **then** the results say "Downstream" and list every mapping, extraction column and portal screen it reaches.
- **AC-2 Join key counts** — **Given** I start from `CAPITAL_CALL.COMMITMENT_ID`, used only as a join key, **then** the mappings using it are listed, marked "via join key".
- **AC-3 BA view** — **Given** results, **then** the BA view lists affected mappings with domain and the domain owners to inform.
- **AC-4 Type of change** — **Given** I pick Rename instead of Change data type, **then** the same mappings are found and the wording changes.
- **AC-5 Nothing** — **Given** a column no mapping uses, **then** the result says nothing recorded depends on it, and notes that only recorded mappings are checked.

**Technical notes.** Lineage walk in `dmh-model.js`, tested alone.

**Dependencies.** US-09 to US-11.

**Out of scope.** Chains inside a layer.

### US-18 · Run impact analysis from a screen, field or job

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-18 | Ops | P0 · Should | Impact | M |

**As an** operations user, **I want** to start from a failed job or a portal screen, **so that** I know which screens are wrong this morning or where a number comes from.

**Context.** FR-21, FR-22, FR-24 Operations view.

**Acceptance criteria**

- **AC-1 Job** — **Given** I start from `JOB_EXT_COMMIT` with type Incident / failure, **then** the Operations view lists the portal screens it feeds with the number of affected values.
- **AC-2 Upstream** — **Given** I start from portal screen `DWA-COM-01`, **then** the results say "Upstream" and list the sources.
- **AC-3 Draft message** — **Given** affected screens, **then** a draft message to portal users is shown and can be copied.
- **AC-4 No portal impact** — **Given** no portal screen is reached, **then** it says portal users are not affected.

**Dependencies.** US-04, US-17.

### US-19 · Run impact analysis for a whole CR

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-19 | BA | P0 · Should | Impact | M |

**As a** BA, **I want** to analyse several objects at once, pasted as a list or taken from a CR, **so that** I see the combined impact of a change request.

**Context.** FR-21.

**Acceptance criteria**

- **AC-1 Paste** — **Given** I paste six lines of `TABLE.COLUMN`, **then** each is matched to the register and unmatched lines are listed for me to fix.
- **AC-2 Combined** — **Given** six objects, **then** each affected mapping is listed once, with which objects reach it.
- **AC-3 From CR** — **Given** CR-2481 with three linked mappings, **when** I pick it, **then** their objects are loaded as the start list.

**Dependencies.** US-17, US-22.

### US-20 · See data type mismatches and jobs to retest

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-20 | Dev | P0 · Must | Impact | M |

**As a** developer changing `CALLED_AMT` from `DECIMAL(18,2)` to `DECIMAL(20,4)`, **I want** to see the data type at each layer with mismatches flagged and the jobs to retest, **so that** nothing downstream is cut off silently.

**Context.** FR-24 Developer view.

**Acceptance criteria**

- **AC-1 Types per layer** — **Given** results, **then** the Developer view shows layer, column, data type and Used as for each affected mapping, with the changing column marked.
- **AC-2 Mismatch** — **Given** a path from `DECIMAL(18,2)` to `DECIMAL(15,2)`, **then** the row is marked with "values can be cut off", and the count of mismatches shows at the top.
- **AC-3 Checklist** — **Given** results, **then** the jobs and objects to change or retest are listed, and **Export as test checklist** downloads them.

**Technical notes.** Type comparison in `dmh-model.js` for DECIMAL/NUMBER precision and scale, VARCHAR length, DATE vs TIMESTAMP.

**Dependencies.** US-01, US-17.

### US-21 · Save an impact analysis and link it to a CR

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-21 | BA, Change manager | P0 · Should | Impact | S |

**As a** change manager, **I want** to save an analysis linked to a CR, release or incident, **so that** the impact reviewed once is on record and drives re-checks at go-live.

**Context.** FR-25.

**Acceptance criteria**

- **AC-1 Save** — **Given** results, **when** I name it and link CR-2481, **then** it is listed under Saved analyses and on CR-2481.
- **AC-2 Frozen** — **Given** a saved analysis, **when** a mapping in it changes later, **then** the saved result is unchanged and **Re-run** shows the current one.

**Dependencies.** US-17, US-22.

## Epic G — Releases, re-check and timing

Releases & CRs is not on the canvas yet. Timing sits on [Mapping detail](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Lineage).

### US-22 · Register releases and CRs, and go live

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-22 | Change manager | P1 · Must | Releases | M |

**As a** change manager, **I want** to keep releases and their CRs in the hub and mark a release live, **so that** affected mappings are flagged for re-check automatically.

**Context.** FR-35, FR-36. Without this, "Needs re-check" has nothing to trigger it (1 Dec 2026).

**Acceptance criteria**

- **AC-1 Register** — **Given** I add release R25.2 (Planned, go-live 12 Jan) and CR-2481 under it, **then** CR-2481 can be picked in the wizard and in impact analysis.
- **AC-2 CR page** — **Given** CR-2481, **then** I see its mappings, saved analyses and their review status.
- **AC-3 Go live** — **Given** R25.2's CRs touch `CAPITAL_CALL`, **when** I click **Go live**, **then** a dialog shows "17 mappings will be flagged Needs re-check"; on confirm, R25.2 is Live and current and those mappings are flagged.
- **AC-4 Empty** — **Given** a release with no objects, **when** I go live, **then** I am warned that nothing will be flagged.
- **AC-5 Jira lookup (P2)** — **Given** the Jira link works, **when** I type CR-2481, **then** its title fills in; if not, it is saved as typed with a note.

**Dependencies.** US-04.

**Out of scope.** Writing to Jira.

### US-23 · Re-check mappings after a release

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-23 | BA | P1 · Must | Releases | S |

**As a** BA, **I want** to confirm a flagged mapping is still right with one click, **so that** Complete keeps meaning complete.

**Context.** FR-15, FR-34.

**Acceptance criteria**

- **AC-1 Banner** — **Given** MAP-009 last verified for R24.3 and R25.1 changed `CAPITAL_CALL`, **then** a banner says so with **Mark verified for R25.1**.
- **AC-2 Verify** — **Given** I click it, **then** "Verified for R25.1 by you. Version 5 saved." shows, and the status is Complete.
- **AC-3 Change instead** — **Given** the mapping is wrong, **when** I click Edit, **then** the change goes through review as usual.

**Dependencies.** US-22.

### US-24 · See when a change will show on the portal

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-24 | Ops | P1 · Could | Releases | M |

**As an** operations user, **I want** the hub to work out when a change made in Application A shows on the portal, **so that** I can give users a time instead of a guess.

**Context.** FR-16.

**Acceptance criteria**

- **AC-1 Steps** — **Given** a 5-minute sync and `JOB_EXT_COMMIT` daily at 06:00, **when** I pick Mon 02:10, **then** I see DWH by 02:15, extraction at 06:00 Mon, portal after the job, and a one-line answer for users.
- **AC-2 After the run** — **Given** I pick Mon 14:10, **then** the answer is the next day's 06:00 run.
- **AC-3 Several jobs** — **Given** two extraction targets with different jobs, **then** each portal screen gets its own time.
- **AC-4 No schedule** — **Given** a job with no schedule, **then** the panel names it and says the time cannot be worked out.

**Dependencies.** US-04.

## Epic H — Coverage, history and platform

Screen design: [Browse fields](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Browser), [Dashboard](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Dashboard).

### US-25 · Browse every field and find what is not mapped

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-25 | BA | P0 · Must | Coverage | M |

**As a** BA, **I want** to go through a screen or table and see every field with its status, **so that** I find what is not mapped yet.

**Context.** FR-32. Added 1 Dec 2026: "all fields" and "all mapped fields" are different lists.

**Acceptance criteria**

- **AC-1 Switch** — **Given** I pick Portal screens, **then** the left shows the menu tree with "n fields · m not mapped" per screen.
- **AC-2 Fields** — **Given** I pick `DWA-COM-01`, **then** every field shows with Used as, status and its mapping or a **Map it** button, and "% of fields traced end to end".
- **AC-3 Not mapped** — **Given** I click the Not mapped chip, **then** only unmapped fields remain.
- **AC-4 Map it** — **Given** I click **Map it** on "Unfunded amount", **then** the wizard opens with that screen and field filled in step 4.
- **AC-5 Tables** — **Given** I pick DWH and a table, **then** every column shows as mapped, not mapped or Technical.

**Dependencies.** US-01, US-03.

### US-26 · See coverage on a dashboard

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-26 | Manager | P2 · Could | Coverage | M |

**As a** change manager, **I want** coverage figures measured against the inventory, **so that** I report real coverage, not the share of what someone chose to map.

**Context.** FR-33.

**Acceptance criteria**

- **AC-1 Figures** — **Given** 246 portal fields in the inventory and 128 traced, **then** "Portal fields traced 52%, 128 of 246" shows, with not mapped, has gaps, needs re-check, draft or in review.
- **AC-2 Domain** — **Given** I click domain Valuation, **then** its open gaps are listed with what is missing.
- **AC-3 Technical** — **Given** Technical fields, **then** they are not counted.
- **AC-4 Activity** — **Given** recent changes, **then** the last 10 are listed with who and when.

**Dependencies.** US-25, US-22.

### US-27 · Compare versions of a mapping

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-27 | BA, Reviewer | P2 · Could | Coverage | S |

**As a** BA, **I want** to compare any two versions of a mapping, **so that** I see what changed and who changed it.

**Context.** FR-17, FR-40.

**Acceptance criteria**

- **AC-1 Compare** — **Given** MAP-009 v2 and v4, **then** only the fields that differ are listed, before and after.
- **AC-2 History** — **Given** the history list, **then** each version shows date, author and a one-line summary.
- **AC-3 Kept** — **Given** any version, **then** no one can delete it.

**Dependencies.** US-15.

### US-28 · Save safely with many editors, and read-only without rights

| ID | Persona | Priority | Epic | Size |
| --- | --- | --- | --- | --- |
| US-28 | Everyone | P0 · Must | Platform | L |

**As a** BA working while colleagues also record mappings, **I want** my save never to overwrite theirs, **so that** no work is lost.

**Context.** FR-38, FR-39, and the Sprint Capacity Planner safeguards (PRD Constraints). Unlike the planner's two editors, the hub has many.

**Acceptance criteria**

- **AC-1 Different records** — **Given** A and B both have the hub open, **when** A saves MAP-009 and then B saves MAP-012, **then** both changes are kept and B sees no conflict.
- **AC-2 Same record** — **Given** both changed MAP-009, **when** B saves second, **then** an in-page dialog shows both versions and B chooses; nothing is lost without B seeing it.
- **AC-3 Read-only** — **Given** I may view the page but not add attachments, **then** every save, import and approve button is disabled and the top bar says why.
- **AC-4 Load errors** — **Given** `dmh-hub.js` is missing on the page, **then** the page names the file, its address, the HTTP status and what to do.
- **AC-5 XSRF** — **Given** Confluence wants "nocheck", **then** the save succeeds after one retry.
- **AC-6 Page styles** — **Given** the hub inside `#main-content.wiki-content`, **then** page rules by element, class or ID do not change the hub.

**Technical notes.** `dmh-store.js`; copy `scp-store.js` and the macro loader from the Sprint Capacity Planner and add record-level merge (`rev` per record).

**Dependencies.** None; build first.

## Prioritization

### Which frameworks ran

MoSCoW and ICE. Weighted Scoring and RICE were not run: there is no reach or effort data yet. Kano needs customer research that does not exist. Every score below is a first guess by the author.

### ICE (Impact x Confidence x Ease, each 1-10)

| ID | Impact | Confidence | Ease | ICE |
| --- | --- | --- | --- | --- |
| US-28 Save safely | 10 | 8 | 4 | 320 |
| US-05 Search | 9 | 9 | 7 | 567 |
| US-07 Lineage | 9 | 9 | 6 | 486 |
| US-01 Tables | 9 | 9 | 7 | 567 |
| US-02 Screens | 8 | 9 | 7 | 504 |
| US-03 Fields | 8 | 7 | 6 | 336 |
| US-04 Admin | 7 | 9 | 8 | 504 |
| US-08 to US-12 Wizard | 9 | 8 | 5 | 360 |
| US-13 Import mappings | 10 | 6 | 3 | 180 |
| US-14 Import registers | 9 | 7 | 4 | 252 |
| US-15 Review | 8 | 8 | 6 | 384 |
| US-16 My work | 7 | 8 | 7 | 392 |
| US-17 Impact table/column | 10 | 8 | 5 | 400 |
| US-20 Dev view | 8 | 7 | 6 | 336 |
| US-25 Browse | 8 | 8 | 6 | 384 |
| US-22 Releases | 7 | 7 | 6 | 294 |
| US-23 Re-check | 7 | 8 | 8 | 448 |
| US-18 Impact from job/screen | 7 | 7 | 6 | 294 |
| US-19 Impact for CR | 6 | 7 | 6 | 252 |
| US-21 Save analysis | 5 | 8 | 8 | 320 |
| US-06 Export | 6 | 7 | 5 | 210 |
| US-24 When will it show | 5 | 5 | 5 | 125 |
| US-26 Dashboard | 5 | 6 | 6 | 180 |
| US-27 Compare | 4 | 8 | 7 | 224 |

### Where the frameworks agree and diverge

- **Agree:** registers, search, lineage, the wizard, review and table/column impact are top on both. Without them nothing else has data or meaning.
- **Diverge: US-13 Import mappings** scores low on ICE (hard to build without a library) but is Must on MoSCoW. MoSCoW wins: the hub stays empty without it. Build CSV first to raise Ease.
- **Diverge: US-28 Save safely** scores mid on ICE but is the first thing to build: every other story depends on it.
- **US-24 When will it show** is the lowest: it depends on job schedules nobody has supplied yet.

### Recommended release cut

- **Pilot (phases 1 to 3):** all 21 Must stories. Import as CSV first, .xlsx in phase 2.
- **Pilot+ (during pilot):** the 4 Should stories, starting with US-18 for operations.
- **Later:** US-24, US-26, US-27, US-22 AC-5 (Jira lookup).

### Limitations

Scores are one person's estimate before any developer sizing. Re-score after refinement with the developer and the pilot BA.
