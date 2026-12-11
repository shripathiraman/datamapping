# PRD: Data Mapping Hub (Confluence)

Dec 9, 2026 · @Shripathi Raman R · Status: Draft v0.2

## Overview

### Problem Statement

Nobody can answer "where does this portal number come from?" or "what breaks if we change this column?" without asking several people. Data in Application A moves through four layers: the Application DB, the DWH DB (synced every 5 minutes), an extraction process that builds the extraction tables, and the Data Web Analytics portal that shows them. The mapping between those layers, and the screens and menu paths where each field appears in Application A and in the portal, lives in personal Excel sheets, in developers' heads, or nowhere. The result:

- Business Analysts size a change request by asking around, and miss affected screens.
- Developers change a column that is used only as a join key or filter, and an extraction breaks because nothing recorded that dependency.
- Operations users cannot tell portal users which screens are wrong after a failed job, or when a correction will show.
- Nobody can say how much of the portal is traced back to its source, so audit and governance questions get a guess.

### Solution Summary

A Data Mapping Hub embedded in a Confluence page, built the same way as the Sprint Capacity Planner: an HTML macro app in plain HTML, CSS and JavaScript, with its data in JSON attachments on the page. It records, once each, every table and column of the three database layers and every screen and field of Application A and the portal, then records mappings that point at them, end to end. On top of that record it answers four questions:

1. **Where does this field come from, and where does it go?** Search and the mapping detail (lineage) screen.
2. **What is affected if this changes?** Impact analysis, starting from a table, column, screen, field, job or a whole change request, with a BA, Developer and Operations view.
3. **What is not mapped yet?** Browse all fields and the coverage dashboard, measured against the full field inventory, not only against what someone chose to map.
4. **Can I trust it?** Review and approval with four-eyes control, "Needs re-check" after each release goes live, and version history.

Data gets in through a five-step wizard for single mappings and an Excel import for bulk loads.

The screen designs are on the [design canvas](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme) (10 artboards, agreed 23 Nov to 1 Dec 2026). Two screens agreed in principle on 1 Dec 2026, **My work** and **Releases & CRs**, are specified here but are not on the canvas yet.

### Target Users

| User | What they do in the hub |
| --- | --- |
| Business Analyst (primary) | Records mappings and screens, imports from Excel, sizes change requests with impact analysis, finds gaps |
| Developer | Fills join keys and filters, checks data type mismatches and jobs to retest before a change |
| Operations user | Starts from a failed job or a wrong portal number, finds affected screens and when a fix will show |
| Domain owner / Data governance (reviewer) | Approves or returns new and changed mappings and import batches |
| Change / Delivery manager | Links mappings and analyses to CRs and releases; reads coverage for status reporting |
| Hub admin | Maintains domains, reviewers, jobs and schedules, releases; registers tables and screens |

## Goals & Success Metrics

### Goals

1. Any BA, developer or operations user can answer a lineage or impact question from the hub, without asking a colleague.
2. Every portal field is either traced back to the Application DB or visibly marked as a gap.
3. Nothing reaches "Complete" without a second person approving it, and nothing stays "Complete" after a release changed its sources without being re-checked.

### Success Metrics

Baselines do not exist yet. Measure them by hand on 10 sample questions in the 2 weeks before the pilot (see Timeline).

| Metric | Current Baseline | Target | Timeline |
| --- | --- | --- | --- |
| Portal fields traced end to end, against the field inventory | Unknown (no inventory) | 80% of pilot-domain portal fields | 3 months after go-live |
| Time to answer "what is affected if table/column X changes" | To measure (10 sample questions) | Under 10 minutes, without asking anyone | From pilot month 2 |
| Change requests with a saved impact analysis before build | 0% | 100% of CRs in the pilot domains | From pilot month 2 |
| Mappings in "Needs re-check" more than one release after flagging | n/a | Under 10% | Each release after the first |
| Incidents where a join key or filter change broke an extraction unnoticed | To measure (last 12 months) | 0 for columns recorded in the hub | 6 months after go-live |
| Personal mapping spreadsheets still in use in the pilot team | To survey | 0 by agreement | Pilot end |

### Non-Goals

- Not an automated lineage scanner: the hub does not read database catalogues, SQL or job code. Everything is recorded or imported by people.
- Not a data dictionary for every column in the enterprise: only the tables and screens on the Application A to portal path.
- Not a data quality tool: it does not check values.
- Not a change management tool: CRs and releases stay owned by Jira; the hub only links to them.

## User Stories

| ID | User Story | Priority |
| --- | --- | --- |
| US-1 | As a BA, I want to search any field, table, column or screen and see its lineage in one row, so that I find the mapping without opening spreadsheets | P0 |
| US-2 | As a BA, I want to record a mapping in short steps with columns picked from lists, so that a typo can't create a mapping that points at nothing | P0 |
| US-3 | As a BA, I want to import mappings, tables and screens from Excel, so that the first load is days, not months | P0 |
| US-4 | As a developer, I want join keys and filters recorded on each mapping, so that impact analysis catches columns that are not displayed | P0 |
| US-5 | As a BA, I want impact analysis from a table, column, screen, field, job or CR, so that I size a change before it is built | P0 |
| US-6 | As a domain owner, I want to approve or return new and changed mappings, so that only checked mappings count as Complete | P0 |
| US-7 | As a BA, I want every field of every screen listed with its mapping status, so that I see what is not mapped | P0 |
| US-8 | As a submitter, I want my drafts, returned items and pending reviews in one place, so that nothing I started gets lost | P1 |
| US-9 | As a change manager, I want mappings and analyses linked to CRs and releases, and flagged for re-check when a release goes live, so that the record stays true | P1 |
| US-10 | As an operations user, I want to see when a change in Application A will show on the portal, so that I can answer users | P1 |
| US-11 | As a manager, I want a coverage dashboard against the field inventory, so that I can report real coverage | P2 |
| US-12 | As a BA, I want to compare versions of a mapping, so that I see what changed and who changed it | P2 |

The detailed stories with Given/When/Then acceptance criteria are in [User Stories & Prioritization - Data Mapping Hub v0.1](<User Stories & Prioritization - Data Mapping Hub v0.1.md>). Acceptance per requirement sits in the Requirement Verification Map below.

## Scope

### In Scope

- Master data: tables and columns of the Application DB, DWH DB and extraction layer; screens of Application A and the portal with menu path, screenshot and field list; extraction jobs with schedule; domains with owners
- Mappings with one-to-many and many-to-one at every layer, "Used as" on every source column (Value, Calculation input, Join key, Filter), rules per hop, and a Requested status for fields whose source is not known yet
- Search, mapping detail with lineage, "When will it show?", version comparison and history
- Five-step add/edit wizard with validation, duplicate check, draft save and unsaved-changes warning
- Impact analysis from six starting points with BA, Developer and Operations views, saved and linked to a CR, release or incident
- Review queue with approve / return-with-comment and four-eyes control, per mapping and per import batch
- My work: drafts, returned to me, waiting for review, recently approved
- Releases & CRs: register releases and CRs, go-live flags affected mappings "Needs re-check"
- Browse all fields and screen registry with screenshot markers; coverage dashboard against the inventory
- Excel import (.xlsx and .csv) with templates, row checks and one-click fixes; export of any list to Excel
- One Confluence page per hub; data in JSON attachments on that page

### Out of Scope

- Reading database schemas, SQL, ETL code or scheduler definitions automatically
- Writing to Jira (CRs are linked by key only)
- Field-level permissions inside the hub: anyone who can view the page can read every mapping
- Approval of single rows inside an import batch (a batch is approved or returned as a whole)
- Lineage inside a layer (a DWH column derived from another DWH column) beyond a free-text rule
- More applications than Application A and the Data Web Analytics portal

### Future Considerations

- Import tables and columns from a DWH catalogue export - removes the biggest manual job; needs a stable export format from IT
- Pull job schedules from the scheduler export - stops "When will it show?" drifting; needs a scheduler export
- Lineage within a layer (DWH to DWH) - needed once derived DWH tables are in scope
- More applications feeding the DWH - the data model already allows a new `app` value
- Validate CR keys and read CR titles from Jira through the application link, as the Sprint Capacity Planner does - P2 in v1 (FR-36), stays optional

## Solution Design

### Screens and navigation

Every screen has the same top bar: Search, Browse fields, Impact analysis, Dashboard, Review queue (with a count), My work (with a count), Screen registry, Releases & CRs, and at the right Import and New mapping. Admin settings sit behind a gear icon for hub admins.

| # | Screen | Design | Main users |
| --- | --- | --- | --- |
| 1 | Search | [Main](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Main) | Everyone |
| 2 | Mapping detail | [Lineage](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Lineage) | BA, Dev, Ops |
| 3 | Add / edit mapping (wizard) | [Entry](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Entry) | BA, Dev |
| 4 | Impact analysis | [Impact](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Impact) | BA, Dev, Ops |
| 5 | Review queue | [Review](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Review) | Domain owners |
| 6 | Browse all fields | [Browser](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Browser) | BA, audit |
| 7 | Bulk import | [Import](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Import) | BA |
| 8 | Coverage dashboard | [Dashboard](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Dashboard) | Managers |
| 9 | Screen registry & field lists | [Screens](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-Screens) | BA, admin |
| 10 | My work | Not on canvas yet | Everyone who submits |
| 11 | Releases & CRs | Not on canvas yet | Change manager, admin |
| 12 | Admin settings | Not on canvas yet | Hub admin |

The [Data model](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme#artboard-DataModel) artboard is a reference for the build team, not a user screen. Where a screen and this PRD disagree, the PRD wins.

### Functional Requirements

#### Master data: tables, screens, fields, jobs

- FR-1: The hub keeps a **table register**: per layer (Application DB, DWH DB, Extraction), each table with schema, name and its columns (name, data type with length/precision, key flag, nullable). Tables are added by import (FR-28) or one at a time by an admin. A table or column in use by a mapping cannot be deleted; it can be marked **Retired**, which flags its mappings Gap.
- FR-2: The **screen registry** records each screen of every configured application (FR-41; by default Application A and the portal) once: application, screen ID (unique), screen name, navigation path built one menu level at a time, optional URL, and a screenshot (PNG or JPG, up to 2 MB).
- FR-3: Each screen holds its **field list**: label, position number, kind (Input, Read-only, Column, Filter, Total, Technical) and an optional marker on the screenshot (x and y as a share of the image, 0 to 1). Fields are added one at a time or imported from Excel. A Technical field is listed but not counted in coverage.
- FR-4: Renaming a screen, a menu level, a field label, a table or a column is done once in the register, and every mapping that points at it shows the new name. Mappings store IDs, never names.
- FR-5: The **jobs register** (Admin settings) lists each extraction job: name, schedule (time of day and days, or interval), the tables it reads and the tables it loads. The Application DB to DWH sync is a fixed 5-minute interval, set once in Admin settings.

#### Search (screen 1)

- FR-6: One search box matches business field name, description, table, column, screen name, screen ID, navigation path text and field label, case-insensitive and partial. Results show within 1 second for 2,000 mappings.
- FR-7: Filters: domain, "Search in" layer (every layer, Application DB, DWH, Extraction, Screens & navigation) and status chips with counts (Complete, Has gaps, Needs re-check, In review, Draft, Requested).
- FR-8: Each result is one row: business field, status, domain, mapping ID, last verified release, and a strip of lineage chips coloured by layer (App A screen, App DB, DWH, Extraction, Portal screen), with "+n" when a layer holds more than two items. Expanding a row shows its screens and rules and an "Open full lineage" link.
- FR-9: When nothing matches, the screen says so and offers "Add one mapping" and "Import from Excel".
- FR-10: **Export to Excel** exports the current result list with one row per mapping and one column per layer. Built (11 Dec 2026): every result of the current search, domain, layer and status filters (not only the rows shown), as a one-sheet .xlsx written by `dmh-xlsx.js`, all cells as text, formatting only on the header row. Browse fields exports the rows of the chosen chip the same way.

#### Mapping detail (screen 2)

- FR-11: The header shows business field, mapping ID, status, domain, description, a "Derived field" tag when there is more than one source, and buttons Edit mapping, See impact (opens FR-21 with this mapping's objects), Copy link (a link that opens this mapping directly).
- FR-12: **End-to-end lineage** shows five columns (App A screens, App DB, DWH, Extraction, Portal screens). Each column lists every item, with "Used as" on source columns; join keys and filters are shown with their own tag. A summary line counts them ("2 sources + 1 join key + 1 filter → 1 DWH column → 2 extraction columns → 2 portal screens").
- FR-13: Selecting an item shows its layer, table, column, data type, rule, job and, for a screen item, the screenshot with this field's marker.
- FR-14: For a draft or returned mapping, a status bar shows **Submit for review** and **Edit** (not on canvas yet).
- FR-15: When the mapping is **Needs re-check** (FR-34), a banner names the last verified release and the releases since, and which of its tables they changed, with a **Mark verified for \<current release>** button. Marking verified saves a new version, records who and when, and clears the flag without a review.
- FR-16: **When will a change show on the portal?** For a change time picked by the user, the panel adds up the steps: next 5-minute sync to the DWH, then the next run of each extraction job on the mapping's path, then the portal, and gives a one-line answer for users ("Changes made before 06:00 show at 06:30 the same day"). Schedules come from the jobs register (FR-5). If a job on the path has no schedule, the panel says so instead of guessing. Built (11 Dec 2026) on the mapping page: the change time is picked by the user; the DWH step is the change time plus the sync interval; each extraction job's next run comes from its schedule (daily times on chosen days, or every n minutes from midnight); job run times are not known, so the answer says "after" the job. A portal screen can name the extraction tables it reads (Screen registry, optional, `extTables`); then it waits only for the jobs loading those tables, otherwise for every job of the mapping and says so.
- FR-17: **Compare versions** picks any two versions and lists every field that differs, before and after. **History** lists each version with date, author and a one-line summary. Built (11 Dec 2026): the History card on the mapping page. Each history entry keeps its version's content: the whole content once, then only the parts that changed (`changes`), to keep `dmh-mappings.json` small. A mapping approved before this build has no stored content; its live version is written down at its next approve or Mark verified, so it can be compared from then on. Older versions than that stay listed but cannot be compared.
- FR-18: **Ownership** shows business owner, approver of the current version, and last verified release.

#### Add / edit mapping wizard (screen 3)

- FR-19: Five steps with a progress list: 1 Business field, 2 Application DB → DWH DB, 3 DWH DB → Extraction, 4 Screens & navigation, 5 Review & submit. Next is blocked with a list of what to fix ("Fix 1 field before you continue") and each field in error is marked.
  - **Step 1:** business field name (required, unique; a duplicate shows "A mapping called X already exists" with a link to it), domain (required), description, business owner, tags, linked CR and target release (from FR-35; required when the mapping is created or changed for a CR, optional when documenting an existing field), and **Requested only**: saved with status Requested, steps 2 and 3 become optional.
  - **Step 2:** one or more source columns, each with table and column picked from the table register (the column list follows the chosen table and shows the data type) and "Used as" (Value shown or Calculation input). A **Join keys & filters** section adds join keys (column and the column it joins to) and filters (column and condition). A DWH target table and column, a transformation type (Direct copy, Renamed only, Lookup / code translation, Derived / calculated) and a calculation rule, required when there is more than one source. A "Column missing from the list?" link opens the table import.
  - **Step 3:** one or more extraction targets, each table, column, rule and job (from the jobs register). "Not extracted yet - record as a gap" is allowed and makes the mapping status Gap.
  - **Step 4:** one or more screens of Application A and of the portal, picked from the registry, each with the field on that screen picked from its field list. If the field is not in the list, the user can add it there without leaving the wizard. The user can place or move the field's marker on the screenshot.
  - **Step 5:** a summary per layer with counts, automatic checks (duplicate name, missing layers, data type mismatches between layers, columns with no "Used as"), and the reviewer (the domain owner by default, or the data governance team). Buttons: Save draft, Submit for review.
- FR-20: **Save draft** saves at any step and shows "Draft saved at hh:mm". Leaving the wizard with unsaved changes asks "Leave without saving?" with Save draft & leave, Discard changes, Keep editing, in a dialog inside the page, never a browser pop-up. When resubmitting a returned mapping, step 5 shows the reviewer's comment at the top.

#### Impact analysis (screen 4)

- FR-21: **Start from** one of: table, column, screen, field on a screen, extraction job, or several objects (picked one by one or pasted as a list of `TABLE.COLUMN` or screen IDs, or every object linked to a CR). The object picker searches the registers.
- FR-22: **Direction** is chosen from the start point and stated in the results: a table, column or job shows downstream (what depends on it); a portal screen or portal field shows upstream (where it comes from); an Application A screen shows both.
- FR-23: **Type of change** (Change data type or length, Rename, Change logic, Remove, Incident / failure) changes the wording of the results and which checks run; it does not change which mappings are found.
- FR-24: Results count and list every affected mapping, including those where the object is only a join key or a filter, each marked with how it is reached ("via join key"). Three result views:
  - **BA view:** affected mappings with domain, the layers they reach, and the domain owners to inform.
  - **Developer view:** for each affected mapping, the data type at each layer, with mismatches flagged (e.g. `DECIMAL(18,2)` → `DECIMAL(15,2)` "values can be cut off"); and the jobs and objects to change or retest, exportable as a test checklist.
  - **Operations view:** affected portal screens with the number of affected values and which ones, when the change or fix shows (FR-16), and a draft message to portal users that can be copied. If no portal screen is affected, it says so.
- FR-25: **Save this analysis** with a name and a link to a CR, release or incident (or none). Saved analyses are listed on the screen and on the linked CR (FR-35). A saved analysis keeps its result as it was when saved and can be re-run.

#### Review queue (screen 5)

- FR-25a: Saved analyses are kept in `dmh-config.json` (collection `analyses`) beside the releases and CRs they link to. Each keeps its name, link (CR, release, incident reference, or none), start objects, type of change and new data type, who saved it and when, and a copy of its result (affected mappings by ID and name, status, domain, reached through, layers, developer rows, owners, portal screens, jobs). The copy never changes; Re-run opens Impact analysis with the same start and shows the current result. The person who saved it or a hub admin can delete it. (11 Dec 2026)
- FR-26: The queue lists new and changed mappings and import batches waiting for the current user's domains, oldest first, with type, submitter, time and note. A reviewer sees the proposed values against the current ones, field by field, and the automatic checks. For a batch: rows in file, new mappings, updates to existing, rows left out.
- FR-27: **Approve & publish** makes the change live (status Complete or Gap, worked out per FR-34) as a new version. **Return with comment** needs a comment and sends the item back to the submitter's My work. A user cannot approve their own submission or their own batch; for them the buttons are replaced by "another reviewer has to approve it" and **Withdraw**. A batch is approved or returned as a whole.
- FR-27a: A change to an approved mapping is kept as a pending copy on the same record. Search, lineage and every other screen keep showing the approved version until the change is approved; the review shows Current against Proposed. One open change per mapping: while it is in review the mapping cannot be edited; its author can withdraw it or discard it from My work. (Decided 9 Dec 2026.)

#### Bulk import (screen 7)

- FR-28: Four steps: 1 pick a template (Mappings, Tables & columns, Screens & fields) and download it; 2 upload a filled file (.xlsx or .csv, up to 5,000 rows), with an option "Update existing mappings when the business field already exists"; 3 check and fix; 4 submit.
- FR-29: The templates are generated by the hub from the current registers, with drop-down lists for domains, layers, registered tables and "Used as", and one example row.
- FR-30: The check marks each row Valid, Warning or Error with a reason, with filter tabs by result. Where the hub can guess the fix (a table name that differs only by case or a known alias), it offers a one-click fix ("Use NAV_PS"). Error rows are left out and listed in a downloadable error report with the reason per row.
- FR-31: Submitting creates an import batch (ID, file name, row counts, submitter) and sends it to the review queue as one item. Rows are saved as drafts until the batch is approved. Tables & columns and Screens & fields imports go live on approval in the same way.
- FR-29a: The hub reads and writes .xlsx itself, with no third-party library. The template has the data sheet (header, example row, drop-down lists down to row 5,001), an "Allowed values" sheet the drop-downs point at, and a "How to fill" sheet. Drop-downs warn but allow another value, because pasted values are not checked by Excel; the hub checks every row on upload. On upload the hub reads the sheet named like the template, else the first sheet whose header fits; row numbers are Excel's. Old .xls, .xlsm, .xlsb and .ods are refused with a message. Reading needs a browser whose DecompressionStream supports raw DEFLATE (Chrome or Edge 103+, Firefox 113+, Safari 16.4+); older browsers get a message to update or use CSV. (10 Dec 2026)
- FR-31a: A batch is stored in the file it changes (mapping batches in `dmh-mappings.json`, register batches in `dmh-master.json`, collection `imports`), not in `dmh-work.json`, so approving a batch is one save of one file and can never be half applied. Rows of a batch stay inside the batch until approval. An update changes only the layers the file has rows for. (10 Dec 2026)

#### Browse all fields (screen 6) and coverage

- FR-32: A source switch (Portal screens, Application A screens, Application DB, DWH, Extraction) shows the menu tree or table list on the left with "n fields · m not mapped" per item, and on the right every field or column of the chosen screen or table with "Used as", status, and its mapping, or a **Map it** button that opens the wizard with that field filled in. Status filter chips include **Not mapped** and **Technical**. Each screen or table shows "% of fields traced end to end". The list exports to Excel.
- FR-32a: A column in the table register can be marked **Technical** (like a Technical screen field): Browse fields lists it but it is not counted in "n columns · m not mapped" or in "% traced end to end". A field or column counts as mapped when any mapping uses it, whatever its status; it counts as traced end to end only when a mapping that uses it is Complete. Map it on a column opens the wizard with that column filled in (step 2 for Application DB and DWH, step 3 for Extraction). The Excel export of the list is built with US-06 (FR-10). (11 Dec 2026)
- FR-33: The **coverage dashboard** shows, for the current release: mappings recorded (with change this month), portal fields traced as a share of the portal field inventory, fields not mapped at all, mappings with gaps, needs re-check, draft or in review (and how many wait for the current user). Coverage by domain is a stacked bar (Complete, Has gaps, Needs re-check, Draft / review); clicking a domain lists its open gaps. A table lists portal screens with "columns traced back n of m". Recent activity lists the last 10 changes. Technical fields are not counted. Built (11 Dec 2026): figures are worked out now from the data, so there is no picker for past releases (the hub keeps no copy of past figures). "Not mapped at all" counts portal fields. A domain bar counts the domain's mappings (a field nobody mapped has no domain yet). Traced means a Complete or Needs re-check mapping uses the field, as in Browse fields. Many mappings added or approved together (an import) are one activity line.

#### Status, releases and my work

- FR-34: Status is worked out by the hub, never typed:

| Status | Rule |
| --- | --- |
| Requested | Saved with "Requested only"; no approved sources yet |
| Draft | Saved, not submitted; or part of a batch not yet approved |
| In review | Submitted, waiting for a reviewer |
| Returned | Returned by a reviewer, waiting for the submitter (shown as Draft with a "Returned" tag in search) |
| Gap | Approved, but at least one layer is empty, marked "not extracted yet", or points at a retired table or column |
| Needs re-check | Approved and complete, but a release that went live after its last verified release changed one of its tables, columns, jobs or screens (FR-35) |
| Complete | Approved, every layer filled, and verified for the current release or not touched by any later release |

- FR-35: **Releases & CRs** (screen 11, not on canvas yet). An admin or change manager registers releases (name, go-live date, status Planned / Live) and, under each, CRs (CR key, title, link to Jira). Each CR lists the mappings created or changed for it, its saved impact analyses and their review status. **Go live** marks a release Live, makes it the current release, and flags as Needs re-check every Complete mapping that touches an object listed in that release's CRs or saved analyses. It shows the count before confirming, in a dialog inside the page.
- FR-35a: How Go live and re-check work (11 Dec 2026). Releases and CRs are kept in `dmh-config.json` (collections `releases` and `crs`), so Go live is one save: the release turns Live and becomes the current release together. Hub admins and the **change managers** named in Admin settings manage them. A CR's objects are the ones listed on it (one per line, matched like the impact analysis paste) plus the columns and screen fields of the mappings made for it. Go live freezes on the release its CR keys and that object list, and writes nothing to the mappings: Needs re-check is worked out (FR-34) as "approved and complete, and a release that went live after the mapping was last approved or marked verified touches one of its frozen objects". Mappings made for one of the release's own CRs are not flagged by it. Approving a mapping records the current release as its last verified release. The start objects of analyses saved for one of the release's CRs, or for the release itself, count too (FR-25a). A CR of a live release cannot be moved to another release.
- FR-36: (P2) When the Confluence page is linked to Jira through the application link, typing a CR key looks it up and fills its title; if the link is missing or the key is not found, the CR is saved as typed with a note. The hub never writes to Jira. Built (11 Dec 2026) in the Add a CR dialog, the same way as the Sprint Capacity Planner on this Confluence: Confluence's list of linked Jira servers (`/rest/jiraanywhere/1.0/servers`, `jiraServer` in the macro picks one), then a GET of `/rest/api/2/issue/<key>?fields=summary,status` through Confluence's link proxy, signed in as the user. The lookup runs when the key is entered, or with Look up in Jira. It fills the title and Jira link unless they were typed by hand. The CR keeps `jira.status` (found, notFound or unavailable); a CR not found shows a note on its page. When Jira asks the user to allow access, the dialog offers the Allow access link.
- FR-37: **My work** (screen 10, not on canvas yet) has four tabs: Drafts (Continue editing, Delete), Returned to me (reviewer's comment shown first, Fix & resubmit), Waiting for review (with whom and since when, Withdraw), Recently approved (last 30 days). The top-bar count is drafts plus returned items.

#### Saving, access and admin

- FR-38: Saving writes only the records the user changed. Before writing, the hub re-reads the attachment version. If someone else saved since it was loaded, the hub reloads, re-applies the user's changed records, and saves, unless the same record was changed by both; then it shows both versions and asks which to keep, in a dialog inside the page. Two people working on different mappings never see a conflict.
- FR-39: Roles are kept in Admin settings: hub admins, and per domain its owner and reviewers. Anyone who can view the page can read everything and use Search, Browse, Impact and Dashboard. Recording and importing need Add Attachment permission on the page. Approving needs to be a reviewer of that domain. When Confluence reports that the user may not add attachments, every save, import and approve button is disabled and the top bar says why ("Read-only - you do not have Add Attachment permission on this page").
- FR-40: Every save records who and when on each changed record, and every approved change is a new version of the mapping. Versions are never deleted.
- FR-41: **Admin settings** (screen 12): applications whose screens are registered (any number, each named by the admin and given a role: source application, whose screen fields are a mapping's `appFields`, or reporting portal, `portalFields`; an application with screens cannot be deleted or change role), domains with owner and reviewers, hub admins, jobs register (FR-5), the DWH sync interval, aliases for one-click import fixes, and the current release (read-only, set by Go live).

### User Experience

- The top bar is the same on every screen, with counts on Review queue and My work. Import and New mapping are always top right.
- Layers have fixed colours used everywhere (chips, lineage columns, dashboard): App A screen, App DB, DWH, Extraction, Portal screen, as on the canvas.
- Lists are compact on a 1366 px laptop screen with no sideways scrolling; detail panels stack on narrow screens.
- Every list with more than 50 rows pages or filters; every list exports to Excel.
- Every question the hub asks (leave without saving, conflict, go live, delete) is a dialog inside the page, never a browser pop-up.
- Each screen has its own address (`#search`, `#mapping/MAP-009`, `#impact`, ...) so links can be shared and the browser Back button works.

### Edge Cases

| Scenario | Expected Behavior |
| --- | --- |
| Two people save different mappings at the same time | Both saves succeed (FR-38) |
| Two people change the same mapping | Second saver sees both versions and chooses; nothing is lost silently |
| A column is used only as a join key or filter | It is found by impact analysis and search, marked "via join key / filter" |
| One DWH column feeds two extraction columns, and one field shows on two portal screens | Both kept as lists; lineage, impact and coverage count each |
| Mapping submitted with no extraction target | Allowed with "Not extracted yet"; status Gap after approval |
| Table or column renamed in the DB | Renamed once in the register; mappings follow (FR-4) |
| Table or column dropped | Marked Retired; its mappings become Gap and appear in impact as "points at a retired column" |
| Import file has a table name in different case or a known alias | Warning with a one-click fix |
| Import file updates an existing mapping but the option is off | Row is an Error: "already exists, tick Update existing" |
| Import row references a screen field that is not in the inventory | Error naming the screen and label; the user imports the field list first |
| Submitter tries to approve their own batch | Approve is replaced by "another reviewer has to approve it"; Withdraw stays |
| Domain has only one reviewer, who is also the submitter | Item goes to the data governance team (configured in Admin settings) |
| Release goes live with no CR objects | Go live warns that no mapping will be flagged and asks to confirm |
| Job in "When will it show?" has no schedule | Panel names the job and says the time cannot be worked out |
| Screenshot over 2 MB or not an image | Rejected with the limit shown |
| User has view but not Add Attachment permission | Read-only mode with the note (FR-39) |
| A hub file is missing on the page, or Confluence will not serve attachments as code | The page names the file, its address, HTTP status, Content-Type and X-Content-Type-Options, and says whether to attach it or ask the Confluence admin (as in the Sprint Capacity Planner) |
| The settings block in the macro has a typo | The hub does not start; the message says the block is not valid JSON and what to check |
| This Confluence expects the XSRF header spelled "nocheck" rather than "no-check" | The write is retried once with the other spelling; the one that works is kept for the visit |
| Data file grows past 10 MB | Admin settings shows the file sizes; above 10 MB a warning suggests archiving old versions (see Risks) |

## Technical Considerations

The platform is settled (9 Dec 2026): **Confluence Data Center**, the same instance type as the Sprint Capacity Planner (the same 10.2.14 instance, confirmed 9 Dec 2026), HTML macro app, data in page attachments. SharePoint was discussed on 23 Nov 2026 and not chosen.

### Constraints

- **Delivery pattern:** an HTML macro that runs the hub's JavaScript, with its CSS, JS and data JSON held as attachments on the hub page. Plain HTML, CSS, JavaScript and JSON only: no outside libraries, no ES modules, no plugin, no Forge, no server.
- **Storage = page attachments.** Saving needs Add Attachment permission on the hub page. Unlike the Sprint Capacity Planner (two editors), the hub has many editors at once, so record-level merge on save (FR-38) is required, not optional.
- **Excel without a library.** Reading .xlsx means unzipping and parsing XML in plain JavaScript; the browser's built-in `DecompressionStream('deflate-raw')` does the unzip. Writing .xlsx (templates with drop-down lists, exports) means writing the zip and SpreadsheetML by hand. .csv is accepted as a fallback for any import. This is the largest technical risk in v1 (see Risks).
- **Screenshots** are image attachments on the hub page, named `dmh-scr-<screenId>.<ext>`, and loaded by their attachment version.
- **Access control is Confluence page permission.** The roles in FR-39 are enforced by the hub's own code. Anyone with Add Attachment permission could edit the JSON attachment directly, so four-eyes control is a working rule, backed by Confluence's attachment version history as the audit trail, not a security control.
- **Sprint Capacity Planner safeguards** apply unchanged: settings block in the macro; XSRF header `X-Atlassian-Token` with one retry on the other spelling; `&v=<version>` on every file address; styles scoped under the root ID `#dmh-root` with a reset and the font forced with `!important`; Add Attachment permission read with `?expand=operations`; questions in in-page dialogs.

### File Structure

The hub **ships as three files**, as the Sprint Capacity Planner does: `dmh-macro.html` (pasted into the HTML macro), `dmh-hub.css` and `dmh-hub.js`. The JavaScript is written and tested as separate source files sharing one global namespace (`window.DMH`), and `build.py` joins them in load order into `dmh-hub.js`; a test fails when the shipped file does not match the sources.

**On the Confluence hub page**

| File | Holds |
| --- | --- |
| `dmh-macro.html` | Pasted into the HTML macro: settings block (`dmh-settings`: `page` holding the hub files, `jiraServer` for FR-36), one container, the loader |
| `dmh-hub.css` | All styles |
| `dmh-hub.js` | All hub code, built by `build.py`; never edited by hand |
| `dmh-config.json` | Admin settings: domains, owners, reviewers, admins, jobs, sync interval, aliases, current release |
| `dmh-master.json` | `tables[]` (with columns), `screens[]`, `screenFields[]` |
| `dmh-mappings.json` | `mappings[]` with every version |
| `dmh-work.json` | Not used: reviews sit on the records, imports in the file they change (FR-31a), releases, CRs and saved analyses in `dmh-config.json` (FR-35a, FR-25a) |
| `dmh-scr-*.png/jpg` | Screenshots |

**Source files** (not shipped; joined into `dmh-hub.js`, in this order)

| File | Holds |
| --- | --- |
| `dmh-model.js` | Data model, status rules (FR-34), lineage walk and impact (FR-22 to FR-24), type mismatch, "When will it show?" (FR-16). No DOM or network code, so it is tested alone |
| `dmh-xlsx.js` | Reading and writing .xlsx and .csv |
| `dmh-store.js` | JSON attachments, version check and record-level merge (FR-38), screenshots |
| `dmh-ui.js` | Top bar, routing by address, dialogs, shared list and export components |
| `dmh-screen-tables.js`, `dmh-screen-search.js`, `dmh-screen-detail.js`, `dmh-screen-wizard.js`, `dmh-screen-impact.js`, `dmh-screen-review.js`, `dmh-screen-browse.js`, `dmh-screen-import.js`, `dmh-screen-dashboard.js`, `dmh-screen-registry.js`, `dmh-screen-mywork.js`, `dmh-screen-releases.js`, `dmh-screen-admin.js` | One file per screen |
| `dmh-app.js` | Start-up and permissions; last, so it starts everything |

**Repository folders.** `app/` holds the sources, `build.py`, the three shipped files and `app/tests/`. `screens/` holds the screen images. `dummy/` (local preview with sample data) and `ship/` (files prepared for a Confluence upload) stay on the developer's machine and are never committed; both are in `.gitignore`.

### Data model

As on the Data model artboard, with these changes: every column has its own ID (`C-...`) and mappings refer to tables, columns and screen fields by ID, never by name (FR-4); every record has a `rev` used by FR-38; mappings get `cr`, `targetRelease` and `rev` (record revision for FR-38); `screenFields[]` items get `kind` and `pin`; `jobs[]` get `schedule`, `reads[]` and `loads[]`; status is never stored as typed input, it is worked out (FR-34) and cached for search.

```json
{
  "id": "MAP-009", "rev": 12, "field": "Unfunded commitment", "domain": "Investor",
  "app": [
    { "table": "T-APP-APP_A.COMMITMENT", "column": "C-AMOUNT", "usedAs": "Calc input" },
    { "table": "T-APP-APP_A.CAPITAL_CALL", "column": "C-CALLCID", "usedAs": "Join key", "joinsTo": { "table": "T-APP-APP_A.COMMITMENT", "column": "C-COMMITID" } }
  ],
  "dwh": [ { "table": "T-DWH-COMMITMENT", "column": "UNFUNDED_AMT", "transform": "Derived", "rule": "AMOUNT - SUM(CALLED_AMT)" } ],
  "ext": [ { "table": "T-EXT-COMMITMENT_FACT", "column": "UNFUNDED_AMT", "rule": "Direct copy", "job": "JOB_EXT_COMMIT" } ],
  "appFields": [ "APPA-INV-03-F03" ], "portalFields": [ "DWA-COM-01-F06" ],
  "cr": "CR-2481", "targetRelease": "R25.2", "verifiedRelease": "R25.1",
  "owner": "", "approvedBy": "", "version": 4, "updatedBy": "", "updatedAt": ""
}
```

### Data Requirements

- All data is business metadata (table, column, screen names, rules). No personal data is stored except user names on records.
- Screenshots must not contain client data: they are taken from test environments or masked. This is a recording rule shown on the upload control.
- Nothing is deleted except drafts by their author; versions are kept.

## Agent Execution Contract

This section applies when a coding agent or a vendor team builds from this PRD without the author present.

### Authoritative Sources

| Source | Path or link | Definitive for |
| --- | --- | --- |
| This PRD | This document | Behaviour (FR-n), status rules, data model; wins over every other source |
| User stories | [User Stories & Prioritization - Data Mapping Hub v0.1](<User Stories & Prioritization - Data Mapping Hub v0.1.md>) | Acceptance criteria per story; the PRD wins where they differ |
| Design canvas | [Data Mapping Hub - Confluence App Design](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme) | Look and layout of screens 1 to 9; sample data on it is made up |
| Sprint Capacity Planner repository | `shripathiraman/SprintPlanning`, `app/` | Loader, store, XSRF, scoping, build and test patterns to copy; never its formulas or screens |

### Do Not Touch

| Path or system | Reason it is off limits |
| --- | --- |
| Jira | Read-only, and only for FR-36 |
| Confluence page content outside the macro | The page may hold the team's own notes |
| Sprint Capacity Planner and Release Impact pages and attachments | The hub reuses their pattern, not their files |
| Application A, the DWH and the portal | The hub never connects to them |

### Requirement Verification Map

| Requirement | How it is verified | Who verifies |
| --- | --- | --- |
| FR-1 | A column used by a mapping cannot be deleted; marking it Retired turns that mapping to Gap | Automated |
| FR-2, FR-3 | A screen with a 3-level path, screenshot and 5 fields saves and reloads; a 3 MB image is rejected | QA |
| FR-4 | Renaming a column in the register changes its name in search, detail and impact for every mapping using it | Automated |
| FR-5, FR-16 | With a 5-minute sync and a daily 06:00 job, a change at Mon 02:10 shows Mon 06:00 plus the job's run time; a job with no schedule gives the "cannot be worked out" message | Automated |
| FR-6 to FR-10 | Fixture of 2,000 mappings: searching a column name finds every mapping using it as value, join key or filter in under 1 second; filters and counts match the fixture; export has one row per result | Automated |
| FR-11 to FR-13 | MAP-009 fixture shows 2 sources, 1 join key, 1 filter, 1 DWH, 2 extraction, 2 portal screens, and the summary line | Automated |
| FR-14, FR-37 | A draft shows Submit for review; after a return it appears in Returned to me with the comment, and resubmitting shows the comment in step 5 | QA |
| FR-15, FR-35 | Go live of a release whose CR lists `CAPITAL_CALL` flags MAP-009 Needs re-check; Mark verified clears it and adds a version | Automated |
| FR-17 | Comparing v2 and v4 lists exactly the fields that differ | Automated |
| FR-19, FR-20 | Next with an empty name shows the error; a duplicate name links to the existing mapping; leaving with changes shows the dialog; no browser pop-up appears | QA |
| FR-21 to FR-24 | Starting from `CAPITAL_CALL.COMMITMENT_ID` finds every mapping that uses it as a join key; from a portal screen the direction is upstream; a `DECIMAL(18,2)` to `DECIMAL(15,2)` path is flagged; a job start lists the portal screens it feeds | Automated |
| FR-25 | A saved analysis linked to a CR appears on that CR and keeps its saved result after the mapping changes | QA |
| FR-26, FR-27 | Approve without a comment works; Return without a comment is blocked; the submitter cannot approve their own batch | Automated |
| FR-28 to FR-31 | A 48-row fixture file with 2 errors and 1 alias gives 46 importable rows after the one-click fix and an error report of 2 rows; nothing is live before approval; the same file as .csv gives the same result | Automated |
| FR-32, FR-33 | With an inventory of 246 portal fields and 128 traced, coverage shows 52%; Technical fields are not counted; Map it opens the wizard with the field filled | Automated |
| FR-34 | Each status rule has a fixture mapping that produces it | Automated |
| FR-38 | Two browsers save different mappings at once: both kept; the same mapping: the second gets the choice dialog | QA |
| FR-39 | A viewer without Add Attachment sees read-only mode; a non-reviewer sees no Approve | QA |
| FR-40 | Every approved change adds a version with author and time; no version can be deleted | Automated |
| Sprint Capacity Planner safeguards | The safeguards checks from the Sprint Capacity Planner test suite pass against `#dmh-root` | Automated |

### Stop and Escalate

| Condition | Escalate to |
| --- | --- |
| .xlsx reading or writing cannot be done reliably without a library | Shripathi (PM): decide CSV-only for v1 |
| A data file passes 10 MB in the pilot, or saves take over 3 seconds | Shripathi + Confluence admin |
| Any need for a plugin, server, API token or outside library | Shripathi + IT security |
| A screen and this PRD disagree in a way that changes behaviour | Shripathi (PM) |
| Screenshots with client data are found on the page | Shripathi + data protection officer |

## Dependencies & Risks

### Dependencies

| Dependency | Owner | Status | Impact if Delayed |
| --- | --- | --- | --- |
| HTML macro with script execution on the target space | Confluence admin | In place (Sprint Capacity Planner uses it) | No delivery path |
| Hub page and space; editors with Add Attachment permission | Confluence admin | Open | Nobody can record |
| Real table and column lists of the three layers (export or DDL) | DWH / IT team | Open | First load is typed by hand |
| Job names and schedules | IT operations | Open | "When will it show?" cannot work |
| Domain owners named as reviewers | Shripathi, business | Open | Nothing can be approved |
| Portal screen field inventory for the pilot domain | Pilot BA | Open | Coverage figures are meaningless |
| Jira application link (FR-36 only) | Confluence admin | In place | CR titles typed by hand |

### Risks

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| The field inventory and join keys never get filled, so impact and coverage look complete but are wrong | H | H | Pilot one domain; inventory portal screens in full and Application A only for screens that feed the portal; developers own join keys and filters, sent to them as a follow-up task |
| Writing and reading .xlsx without a library takes much longer than planned | M | M | Build CSV import first; .xlsx in a later sprint; escalate rule above |
| Many editors on one JSON attachment produce conflicts or lost work | M | H | Record-level merge (FR-38); split data across four files; test with 5 parallel editors before pilot |
| Data files grow large (versions, thousands of fields) and slow the page | M | M | Measure at pilot; archive versions older than N releases into a yearly attachment |
| Four-eyes control is bypassed by editing the attachment directly | L | M | Confluence attachment history is the audit trail; restrict Add Attachment to named editors |
| Job schedules typed by hand drift from the scheduler | H | M | Review the jobs register at each release; future: import from scheduler export |
| Users keep their own Excel sheets in parallel | M | M | Import their sheets in the first load; agree a cut-over date |

## Timeline & Milestones

Durations are estimates for one developer plus a BA; they become dates at kick-off.

| Phase | Content | Duration | Gate |
| --- | --- | --- | --- |
| 0 · Prepare | Hub page, permissions, real table lists for the pilot domain, job schedules, reviewers; measure baselines | 2 weeks | Gate 1: data sources and reviewers confirmed |
| 1 · Core record | Store with merge, registers (FR-1 to FR-5), wizard, search, detail, review queue, My work | 4 weeks | |
| 2 · Load | Import (CSV then .xlsx), browse fields, screen registry with markers | 3 weeks | Gate 2: pilot domain first load done |
| 3 · Answer | Impact analysis, releases & CRs, "When will it show?", dashboard, version compare | 3 weeks | |
| 4 · Pilot | One domain, one release cycle; fix and measure | 1 release | Gate 3: metrics reviewed, go / no-go for other domains |

## Open Questions

| Question | Owner | Why it matters |
| --- | --- | --- |
| How far does the field inventory go: every portal screen in full and only the Application A screens that feed the portal? | Shripathi, pilot BA | Size of the first load |
| Who fills join keys and filters: developers directly, or a follow-up task sent to them from the wizard? | Shripathi, dev lead | Without an owner the section stays empty and impact misses dependencies |
| Where do job schedules come from: a scheduler export or typed by hand? | IT operations | Accuracy of "When will it show?" |
| Which domain pilots first? | Shripathi | Scope of phase 0 |
| Is approval per batch enough, or must reviewers reject single rows of an import? | Data governance | Review screen design |
| Do My work and Releases & CRs need to go on the design canvas before build? | Shripathi | They are specified here but not drawn |

### Resolved on 9 Dec 2026

| Question | Decision |
| --- | --- |
| Platform: Confluence or SharePoint | Confluence Data Center, built like the Sprint Capacity Planner: HTML macro, JSON page attachments, plain HTML, CSS and JavaScript |
| Which Confluence instance | The same Data Center 10.2.14 instance as the Sprint Capacity Planner, so its loader, XSRF and attachment behaviour carry over |

## Appendix

### Related Documents

- [Design canvas: Data Mapping Hub - Confluence App Design](https://claude.ai/artifact/NayNNDGvv87BfRPewcUgme)
- [User Stories & Prioritization - Data Mapping Hub v0.1](<User Stories & Prioritization - Data Mapping Hub v0.1.md>)
- Sprint Capacity Planner PRD v0.10 (build pattern), repository `shripathiraman/SprintPlanning`
- Design discussion: "Data mapping app in SharePoint" chat, 23 Nov to 1 Dec 2026

### Glossary

| Term | Meaning |
| --- | --- |
| Application DB | Application A's own database, where data is entered |
| DWH DB | Data warehouse, synced from the Application DB every 5 minutes |
| Extraction | The process and tables that read the DWH and feed the portal |
| Portal | The Data Web Analytics portal that shows extraction data |
| Mapping | One business field traced from its source columns to the screens where it shows |
| Used as | How a source column is used: Value shown, Calculation input, Join key, Filter |
| Field inventory | Every field on every registered screen, mapped or not |
| Needs re-check | A complete mapping touched by a release that went live after it was last verified |
| CR | Change request, kept in Jira |

### Revision History

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 0.2 | 2026-12-09 | Shripathi Raman R | Build increment 1: `dmh-screen-tables.js` added to the source files; columns have IDs and mappings refer to them by ID (Data model). Platform settled: Confluence Data Center, same 10.2.14 instance as the Sprint Capacity Planner (Technical Considerations, Open Questions, Resolved) |
| 0.3 | 2026-12-09 | Shripathi Raman R | Applications are configurable (FR-2, FR-41): admins name any number of applications, each a source application or a reporting portal, instead of the fixed Application A and portal |
| 0.4 | 2026-12-09 | Shripathi Raman R | FR-27a: a change to an approved mapping waits as a pending copy beside the live version, one open change per mapping |
| 0.5 | 2026-12-10 | Shripathi Raman R | FR-31a: import batches live in the file they change; CSV import first, .xlsx templates and upload next |
| 0.6 | 2026-12-10 | Shripathi Raman R | FR-29a: .xlsx templates and upload, read and written by the hub's own code (no library); only .xlsx and .csv, not .xls |
| 0.7 | 2026-12-11 | Shripathi Raman R | FR-32a: a column can be marked Technical in the table register; Browse fields built, its Excel export comes with US-06 |
| 0.8 | 2026-12-11 | Shripathi Raman R | FR-35a: releases and CRs in the config file; Go live freezes the CRs' objects and flags by calculation, not by writing to mappings; change managers named in Admin settings |
| 0.9 | 2026-12-11 | Shripathi Raman R | FR-25a: saved impact analyses in the config file with a copy of their result; their objects count at Go live; CRs of a live release stay in it |
| 0.10 | 2026-12-11 | Shripathi Raman R | FR-10: Export to Excel built for Search and Browse fields (.xlsx, all filtered rows, header row only) |
| 0.11 | 2026-12-11 | Shripathi Raman R | FR-16: "When will it show?" built on the mapping page; portal screens can name the extraction tables they read, for an exact time per screen |
| 0.12 | 2026-12-11 | Shripathi Raman R | FR-33: coverage dashboard built; figures are for now only (no past-release picker); domain bars count mappings |
| 0.13 | 2026-12-11 | Shripathi Raman R | FR-17, FR-40: history and compare versions built; versions keep their content as changes; versions approved before 11 Dec cannot be compared |
| 0.14 | 2026-12-11 | Shripathi Raman R | FR-36: CR title lookup in Jira built (read-only, through Confluence's Jira link) |
| 0.1 | 2026-12-08 | Shripathi Raman R | Initial draft from the design canvas and the design discussion of 23 Nov to 1 Dec 2026; adds My work and Releases & CRs (agreed in principle 1 Dec), Admin settings, record-level merge on save |
