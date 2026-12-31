# Drafting and reviewing photo descriptions

Claude drafts the descriptions, the researcher reviews them on `/review/`, and each round of
reviews improves the style guide for the next round. No paid API is used: the drafting runs in a
Claude Code session on the subscription.

| File | What it is |
|---|---|
| `style-guide.md` | The house style, drawn from the approved descriptions. Versioned. |
| `prompt.md` | The drafting instructions Claude follows for each batch. Versioned with the guide. |
| `examples.json` | Approved descriptions used as style examples. Grows as reviews come in. |
| `apps-script/Code.gs` | Links the review page to a "Review" tab in the archive Google Sheet. |
| `batches/NAME/` | One folder per batch: `batch.json` (metadata), `images/` (local copies, not committed), `drafts.json` |
| `reviews/` | Reviews fetched back from the sheet |
| `tests/` | Blind tests of the prompt against approved descriptions |

## One round

1. **Prepare the batch:** put the latest master sheet export (`PhotoArchive_Master_Sheet*.xlsx`) in
   `data/`, then `python scripts/prep_batch.py round-2 --next 50`. That takes the next 50 Accepted
   photos whose "Description ready" (column CV) is not TRUE, skipping photos already in a batch.
   Images come from S3 once the uploader has run (see setup, step 3). Until then, download them
   in a browser that is signed in to Drive and add `--images-from ~/Downloads` (files named
   `<id>_…` as Drive names them).
   **MVP photos first:** `python scripts/prep_batch.py mvp-4 --next 25 --mvp --changes` takes the
   next 25 photos on the credibility workbook's MVP list (stories first) and reads the sheet with the
   researcher's decided data checks (`describe/quality/changes.csv`) as if they were applied, so
   drafts use the corrected spellings and years. Answers that write several spellings as one
   ("Shapsug/Shapsugh") are not used. Keep MVP batches to about 25, named `mvp-1`, `mvp-2` …
   The review page shows only batches whose names start with `review.batches` in `src/site.json`
   (now `mvp-`), oldest unfinished first; add `?all` to the address to see the older batches.
2. **Draft:** in Claude Code, say *"Draft the descriptions for batch round-1, following
   describe/prompt.md."* This writes `batches/round-1/drafts.json`.
3. **Send to the sheet:** `python scripts/push_drafts.py push round-1`. Only ready drafts go:
   ones whose only questions are missing-info. Their cards show just the notes.
   `python scripts/push_drafts.py issues round-1` writes every question to `issues/`, for the
   researcher to answer in bulk (column `waiting`: the photo is held back until answered).
   `ready NAME ROUND...` gathers the ready drafts of several rounds into one review batch.
   **Questions on the cards:** to ask on the review page instead, give a check `"ask": true` in
   `drafts.json`, and a `"suggestion"` when the evidence points to an answer. The card shows the
   question with an answer box, and cannot be approved until it is filled. Write the draft as if the
   suggestion is right, so accepting it needs no edit. `pull` brings the answers back in the `comment`
   column, numbered like the questions. Batch `mvp-questions` works this way. Try a batch on
   `/review/?demo` first (`push_drafts.py sample NAME`).
   To show another copy of the photo beside the question, add a check with the text
   `Copy ID: image address` (see batch `mvp-copies`).
4. **Review:** the researcher opens `/review/` on the preview site and works through the batch.
5. **Learn:** `python scripts/push_drafts.py pull round-1`, then ask Claude to compare the drafts
   with the researcher's versions and update `style-guide.md`, `prompt.md` and `examples.json`
   (bump the version).
6. **Fix the facts:** the researcher answers the checks in the "Corrections for the archive sheet"
   field, in plain words (the `corrections` column of the Review tab). Ask Claude to turn the
   pulled corrections into a list of exact changes (ID, column, old value, new value). Check the
   list, then apply it to the Main tab. Claude never writes to the master sheet itself.
7. **Publish:** copy approved descriptions into the Description column of the Main tab, tick
   "Description ready". Photos with Status MVP then reach the site at the next deploy.

## Data checks (separate from the descriptions)

The `/quality/` pages help the researcher fix the data in the master sheet itself. Each kind of
problem has its own page, because each needs a different kind of work:

| Page | What it shows | How it is settled |
|---|---|---|
| `/quality-rules/` | Fields that break a rule: Diaspora with a homeland country (or Homeland abroad), a period that does not match the date, a date range written backwards, an impossible lifespan, Anonymous with names | Once per rule: set the value for all rows, untick the exceptions |
| `/quality-spelling/` | Capital letters first, as rules: short description fields start with a capital, photo titles in sentence case, names keep their capitals (Black Sea, Kfar Kama). Then one name or term written several ways, in a column (museum names) or inside longer text (`quality/terms.json` and the sheet's Glossary tab) | A capitals rule is approved once, unticking the exceptions. For a spelling, pick the form to keep (the glossary's is marked); "Compare the records" shows the records behind each form side by side, and rows that are different people can be left out |
| `/quality-text/` | Captions, stamps and signatures read off the photos while drafting, and not in the sheet yet: a reading already in a description (word for word or translated), and the inscription type and language the researcher filled in, count as done. In sections: partly legible, disagrees with the sheet, marked as having no text, clear | Full cards for the first three (for a disagreement: "The photo is right" or "The sheet is right", recorded in the change list's why column); the clear readings as a grid, confirmed together, marking any that are wrong. Any reading can be answered "Can't tell": nothing changes, and the "Can't tell" filter lists them to pass on to someone who reads that language or hand (decision `keep`, note "Can't tell") |

1. Put the latest master sheet export in `data/`, then `python scripts/quality_checks.py build`.
   It writes `quality/checks.json`: one row per possible change to one cell.
2. `python scripts/quality_checks.py push` sends the checks to the "Data checks" tab. Run it after
   every new export: new problems are added, decided rows are kept, and undecided rows that no
   longer apply (the sheet was fixed) are removed.
3. The researcher works through `/quality/`. Add `?demo` to any of the pages to try them on the
   sample data (`quality_checks.py sample`), without the sheet.
4. `python scripts/quality_checks.py pull` writes `quality/changes.csv`: ID, column letter, column,
   old value, new value, and why. Check it, then apply it to the Main tab by hand. A cell that
   changed in the sheet after its check was made is flagged in the warning column.

**The glossary.** The researcher's Glossary tab (column A) is the standard for spelling. `build`
reads it from the export: a glossary word written another way in the sheet (Shapsugh for Shapsug)
becomes a card with the glossary form chosen, and its names of two words or more written in capitals
("Circassian Cavalry") join the names that keep their capitals. A term ending in "?" is one the
researcher is unsure of; its card says so.

`quality/terms.json` holds what the glossary does not: pairs found while drafting (add a new one
when drafting finds a name spelled two ways), plain typos, and `capitals`, names the title rule must
not lower (a group, a painting). Once a spelling is settled it is worth adding to the Glossary tab
too, so the next export checks against it.

`push` also sends a snapshot of each spelling photo's record (date, place, source, description) to
a "Data check records" tab, for "Compare the records". It is replaced on every push.

## One-time setup

One Apps Script project does four jobs: `Uploader.gs` copies the photos from Drive to S3 and fills
the "Final file S3" column, `Code.gs` links the review page to the sheet, and `Checks.gs` keeps the
"Data checks" and "Data check records" tabs for the `/quality/` pages (routed through `Code.gs`).
`Searches.gs` keeps the "Searches" tab, the log of what testers searched for on the preview.

**Make the project in your own Google account**, not inside the sheet. A script attached to the
sheet would show its keys to everyone who can edit the sheet. Your account only needs edit access
to the sheet and view access to the Drive folders; the script runs as you.

### 1. AWS key (the bucket owner does this once)

The key the site's deploys use may only write `thumbs/` and `large/`. The uploader needs its own
IAM user (for example `txyde-sheet-uploader`) with this policy, and an access key for it. It can
add new originals to `03_Root_Final/` but never replace one, read anything, or delete:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Sid": "AddOriginals", "Effect": "Allow", "Action": "s3:PutObject",
      "Resource": "arn:aws:s3:::txyde/03_Root_Final/*" },
    { "Sid": "NeverReplaceOriginals", "Effect": "Deny", "Action": "s3:PutObject",
      "Resource": "arn:aws:s3:::txyde/03_Root_Final/*",
      "Condition": { "Null": { "s3:if-none-match": "true" } } }
  ]
}
```

### 2. The script project

1. Go to script.google.com → New project. Name it "TXYDE sheet". Add four script files and paste
   `apps-script/Code.gs`, `apps-script/Uploader.gs`, `apps-script/Checks.gs` and `apps-script/Searches.gs`
   into them. Save. (Adding `Checks.gs` or `Searches.gs` to an existing project: paste it, update `Code.gs`, run `setup`, then
   Deploy → Manage deployments → edit the web app → Version: New version. The address stays the same.)
2. Project Settings → Script properties. Add:
   - `SHEET_ID`: the archive sheet, the long ID in its address (`docs.google.com/spreadsheets/d/<SHEET_ID>/edit`).
     The scripts only read it, apart from filling empty "Final file S3" cells.
   - `OPS_SHEET_ID`: a separate sheet in the same Drive folder ("TXYDE operations") for the scripts'
     own tabs: Review, Data checks, Data check records and S3 uploads. Keeping them apart keeps the
     archive's tabs and version history to the researchers' own work.
   - `SCORES_SHEET_ID`: Khaled's credibility workbook (a Google Sheet, not an uploaded .xlsx).
     Only read: its Photo scores and MVP IDs tabs.
   - `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`: the uploader key from step 1.
   - `REVIEW_KEY`: a long random value. Give it to the researcher.

   Keep copies in the DevSecrets vault (`Save-DevSecret NAME`), never in this repo.

### 3. Upload the photos to S3

Run these from the editor (choose the function at the top, then Run). Google asks for permission
the first time.

1. `previewUploads`: lists how many photos would be uploaded and the names they would get. It
   writes nothing. The names should look like the existing ones (`215_SYR_20th_Title.jpg`).
2. `uploadFirst`: uploads one photo. Open the link it wrote in the "Final file S3" column and
   check the photo loads.
3. `startUploads`: uploads the rest. A run lasts about 5 minutes and repeats every 10 minutes
   until every photo is done, then stops itself. `stopUploads` stops it early. Keep the editor
   tab open until the first run finishes: reloading or closing it cancels that run (the log says
   "Execution cancelled"). Nothing is lost, and the later runs come from the trigger, so they go
   on with the tab closed.

Every result goes to the "S3 uploads" tab. A photo that failed (most often a file over 50 MB, or
a Drive link the account cannot open) is skipped from then on: fix it, delete its row in that
tab, and it is tried again. Google allows a personal account about 90 minutes of timed runs a
day, so about 750 photos may take more than a day.

After a new photo is added to the sheet, run `uploadFirst` or `startUploads` again.

### 4. The review page

1. In the editor, run `setup` once. It creates the Review tab.
2. Deploy → New deployment → Web app. Execute as: **Me**. Who has access: **Anyone**. Copy the URL.
3. Put the URL in `src/site.json` → `"review": { "endpoint": "…" }` and push. The review page now
   uses the sheet instead of the demo data, and asks the researcher for the key once.

Run `python scripts/pull_master.py` before preparing a batch. It copies the sheet's Main, Options
and Glossary tabs into `data/PhotoArchive_Master_Sheet_live.xlsx` through the web app (read-only,
never Contacts) and prints what changed since the last copy, so `prep_batch.py` sees the new S3
links and the researcher's latest corrections. It also copies the credibility workbook's Photo
scores and MVP IDs tabs into `data/Txyde_Credibility_live.xlsx`, and reports photos added to or
dropped from the MVP list, changed labels, and Accepted photos with no score yet. After changing `Code.gs`, deploy a new version
(Deploy → Manage deployments → edit → Version: New version) or the pull gets "Unknown action".

### 5. Moving the scripts to another copy of the sheet

Until 2026-11 the scripts ran on a working copy; they now read the team's own sheet and keep
their tabs in the operations sheet. To move again (the tabs and links carry over, nothing in Main
is overwritten):

1. In the old copy, right-click each of the tabs Review, S3 uploads, Data checks and Data check
   records → Copy to → Existing spreadsheet → the operations sheet. There, rename each
   "Copy of …" back to its name.
2. Script properties: set `SOURCE_SHEET_ID` to the old copy, `OPS_SHEET_ID` to the operations
   sheet and `SHEET_ID` to the new archive sheet. The review and quality pages use them from this
   moment.
3. Run `previewRestore` (writes nothing), then `restoreS3Links`. It copies a "Final file S3" link
   only into an empty cell of an Accepted row whose Drive file is the same in both copies, and logs
   each one in the S3 uploads tab.
4. Run `previewUploads`, then the usual upload steps, for the photos that are new or whose Drive
   file changed.
5. Delete `SOURCE_SHEET_ID`.

Until the endpoint is set, `/review/` runs in **demo mode** on `assets/review/sample.json`
(made with `python scripts/push_drafts.py sample NAME`), and decisions stay in that browser.

The key stops strangers from writing to the sheet. The endpoint URL is public in the page, but it
does nothing without the key, except add rows to the Searches tab, up to a daily limit. If the key leaks, change the script property and tell the researcher.
