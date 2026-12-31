# TXYDE: static site

The visual memory of the Circassian people: [txyde.com](https://txyde.com).

This is the clean static version of the WordPress site. It looks the same as the original (checked pixel by pixel at seven screen widths) but is plain HTML, CSS and a little JavaScript. The original WordPress export is kept in the parent folder for reference.

## Quick start

You need [Node.js](https://nodejs.org) 18 or newer. There is nothing to install.

```bash
npm run dev     # build, serve on http://localhost:8080, rebuild when files change
npm run build   # build into dist/
```

To deploy, push to `main` (see [Deploying to GoDaddy](#deploying-to-godaddy)), or upload the contents of `dist/` to the web root of txyde.com by hand.

## Deploying to GoDaddy

**Where the site lives.** txyde.com is on Khaled's GoDaddy **Web Hosting Deluxe** (cPanel) account. The same account hosts a couple of other websites, so be careful in File Manager: only ever touch txyde's own folder.

**Deploying is manual.** Every push to `main` goes to the team preview only (`pages.yml`). Once the changes are reviewed and approved, publish them to txyde.com: GitHub → Actions → **Deploy to GoDaddy** → Run workflow (branch `main`), or `gh workflow run "Deploy to GoDaddy"`. `.github/workflows/deploy-godaddy.yml` builds the live version of `main` (no `BASE_PATH`, no `PREVIEW`, analytics on) and uploads `dist/` with SFTP (`lftp`). It uses the photo copies the preview deploy already published, so run it after the preview for that commit has finished.

**`gate.json` is never uploaded.** The live password file is changed by hand only (see "Change the password"), so a deploy cannot overwrite it. On a brand-new server, upload one `gate.json` manually first.

**One-time setup** (done; kept here in case it has to be redone)

FTP is blocked from outside on this host, and the account has no shell (so no rsync), so the deploy uses SFTP with an SSH key.

1. Generate a key with no passphrase: `ssh-keygen -t ed25519 -N "" -f txyde_deploy`.
2. cPanel (user `slvmm3ncthix`) → Security → SSH Access → Manage SSH Keys → **Import Key**: paste the public key (`.pub`), then **Manage → Authorize**.
3. GitHub secret `SSH_PRIVATE_KEY`: the private key (`gh secret set SSH_PRIVATE_KEY < txyde_deploy`). Then delete both key files from the computer.
4. GitHub variables: `SSH_HOST` (`txyde.com`), `SSH_USER` (`slvmm3ncthix`), `SSH_REMOTE_DIR` (`/home/slvmm3ncthix/public_html/txyde.com`) and `SSH_KNOWN_HOSTS` (the output of `ssh-keyscan -t ed25519,rsa txyde.com`, which pins the server so the key is only offered to the real one).

**Notes**

- The team's review and data-check pages (`/review/`, `/quality/` and the pages under it) are left out of the live build; they exist only on the preview and with `npm run dev`. A page marked `audience: team` in its front matter is treated this way, and so is any file or folder in `assets/` whose name starts with `review` or `quality`.
- Nothing is deleted on the server: a file removed from the site stays there until it is deleted by hand in File Manager (the old WordPress files are still in `_wp_old/`).
- Every file newer than the server's copy is sent again; the whole site is only a few hundred KB.
- The key can log in as the whole cPanel account, so it can reach the other sites too. Keep the `SSH_PRIVATE_KEY` secret private. It is not limited to txyde's folder, because the account has no shell to apply restrictions with.
- To undo a bad deploy, revert the commit on `main` and run the deploy again. That covers code and design only: photos and their texts come from the sheet, so undo those in the sheet (File → Version history), then deploy again.

**What we found when setting this up (2026-10-31)**

- **FTP does not work.** Port 21 on `ftp.greenhermes.com` (and ports 22/990 on that name) are closed from outside, so the first FTP-based workflow timed out with "Timeout (control socket)". `txyde.com` itself answers on port 22.
- **SSH has no shell.** The key is accepted, but the server says "Shell access is not enabled on your account", and there is no switch for it in cPanel (it would need GoDaddy support). So `rsync` and any remote command fail with "protocol version mismatch -- is your shell clean?". **SFTP works**, so the workflow uses `lftp` over SFTP.
- **The account:** cPanel user `slvmm3ncthix`, primary domain `greenhermes.com`, txyde's web root `/home/slvmm3ncthix/public_html/txyde.com`.

**Settings in GitHub (Settings → Secrets and variables → Actions)**

| Name | Kind | What it is |
|---|---|---|
| `SSH_PRIVATE_KEY` | secret | private half of the deploy key (the public half is authorized in cPanel as `github-deploy`) |
| `SSH_HOST` | variable | `txyde.com` |
| `SSH_USER` | variable | `slvmm3ncthix` |
| `SSH_REMOTE_DIR` | variable | `/home/slvmm3ncthix/public_html/txyde.com` |
| `SSH_KNOWN_HOSTS` | variable | the pinned server fingerprint |
| `GATE_PASSWORD_HASH` | variable | password hash for the preview build (the live one is the `gate.json` on the server) |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | secrets | uploads of the smaller photo copies |
| `REVIEW_KEY` | secret | reads the archive sheet through the Apps Script web app (the same key as the review page) |

**Troubleshooting**

- *"Host key verification failed":* the server's key changed (GoDaddy moved the site or rebuilt the server). Check it is really the server, then update `SSH_KNOWN_HOSTS` with `ssh-keyscan -t ed25519,rsa txyde.com`.
- *"Permission denied (publickey)":* the key was removed or de-authorized in cPanel → Manage SSH Keys. Make a new key (steps above) and replace the secret.
- *The run succeeds but the site looks old:* hard-refresh (Ctrl+F5); browsers cache CSS and JS.
- *FTP:* the first attempt used an FTP account; it was deleted along with its secrets, since FTP is blocked from outside.

## Coming-soon page and password

While the site is not public yet, every page sends visitors to `/welcome/`: a slideshow of archive photos with "Coming soon". Clicking anywhere (or pressing Enter) shows a password field. The right password is remembered on that device, and the visitor goes on to the page they first asked for. Search engines are told not to index any page while the gate is on.

The password is not built into the pages. Its hash sits in one small file, `gate.json`, in the web root next to the pages, so changing the password never needs a full redeploy.

**Change the password**

1. Run `node scripts/set_password.js "new password"`. It saves the hash to `.env` (for later builds) and to `site/dist/gate.json`, and prints it.
2. Live site (GoDaddy): upload that `gate.json` to the web root, replacing the old one. Or open the old one in the File Manager and paste the new hash in place of the old.
3. GitHub preview: `gh variable set GATE_PASSWORD_HASH --body <hash>`, then re-run the "Deploy preview" workflow from the Actions tab.

Everyone signed in with the old password is sent back to the sign-in page on their next visit.

**Other settings** (in `src/site.json`, then build and deploy)

- **Photos:** `gate.slides`: an image URL, a caption, and a `focus` point: where the main subject of the photo sits, as "across down" (`"50% 25%"` = centred, a quarter of the way down). That point stays in view when the photo is cropped to fit the screen, and the slow zoom moves toward it.
- **Open the site to everyone:** set `gate.enabled` to `false`.

This keeps casual visitors and search engines out. It is not real security: the pages and photos can still be reached by someone who knows how, and the repo is public. For a server-side lock on GoDaddy, use the hosting panel's "password protect directory" feature (Apache basic auth) instead.

## Folder structure

```
site/
├── build.js                 the build script (no dependencies)
├── src/
│   ├── site.json            site name, URL, menu, Google Analytics id
│   ├── layouts/base.html    the HTML shell around every page
│   ├── partials/            header, footer, mobile drawer, photo viewer
│   ├── pages/               one .html file per page → /<name>/
│   ├── categories/          one .json file per photo category → /<slug>/
│   ├── credibility.json     the five credibility labels: where each starts and what it means
│   └── templates/           the category page template
├── assets/                  copied as-is into dist/assets/
│   ├── css/                 tokens → base → layout → page CSS
│   ├── js/                  site.js (every page), gallery.js (categories)
│   └── img/                 brand/ (logo, favicons, diamonds) and home/
├── scripts/import_sheet.py  spreadsheet → src/categories/*.json
├── data/                    the spreadsheet (not committed) and REVIEW-NOTES.md
├── DESIGN-SYSTEM.md         colours, type, spacing and components
└── dist/                    generated output (not committed)
```

## Adding photos to a category

Photos live in `src/categories/<category>.json`. Add an entry to the `photos` list:

```json
{
  "title": "Quneitra city",
  "image": "https://cdn.txyde.com/03_Root_Final/F_SYR/20th/15_SYR_20th_Circassian+city+in+Jolan+hights.jpg",
  "year": "20th",
  "country": "Syria",
  "region": "Quneitra Governorate",
  "locality": "Quneitra",
  "sublocality": "",
  "tags": ["Circassian Architecture", "Rural planning", "Golan"],
  "description": "Quneitra city which was the main city in Golan heights…"
}
```

The filters are built from the data, so you never edit buttons by hand:

- **Places** buttons come from the `country` values (sorted A–Z).
- **Tags** buttons come from every `tags` entry (sorted A–Z). If no photo has tags, the Tags row is hidden. When a place is selected, tags with no photos in that place are hidden.

Each photo's `id` is used in shareable links: `/homeland/#photo-13` opens that photo in the viewer. Opening a photo adds a browser history entry, so the Back button closes the viewer.

### Importing from the photo archive spreadsheet

**The sheet decides what is on the site:** a photo is published when its **Status** in the archive sheet's Main tab is **MVP**. Every other status, including Accepted, stays off the site.

**This is automatic.** Both deploys (the preview and Deploy to GoDaddy) read the sheet again before building, so a change in the sheet reaches a site the next time that site is deployed, not before. If the sheet cannot be read, the deploy stops and the published site stays as it was.

`homeland.json` and `diaspora.json` are generated, so edit the sheet rather than these files. The committed versions are only a snapshot for building on your own computer. To refresh them:

```bash
pip install openpyxl                    # once
python scripts/import_sheet.py --pull   # reads the live sheet, rewrites both files
npm run build
```

`--pull` needs the `REVIEW_KEY` environment variable (the deploys use the GitHub secret of the same name). Without `--pull`, the script uses the newest copy of the sheet in `data/`.

The script splits the photos by the Location column, checks that every image loads, and lists what it left out. In a deploy, that list is in the log of the step "Read the MVP photos from the archive sheet". An MVP photo is left out when it has no Location, no image link, or an image that doesn't load. Its description is shown only when "Description ready" is ticked.

**Credibility scores** come from the Photo scores tab of Khaled's credibility workbook, read at the same time (`--pull` refreshes `data/Txyde_Credibility_live.xlsx`; if it cannot be read, the deploy stops too). Each published photo gets its label, its score and the points for source, provenance, metadata (called "Details" on the site) and integrity. The viewer shows them above the title, with a link to `/credibility/`, the page that explains the scoring. A photo without a score shows nothing there, and the import lists it under "To check".

Photos the workbook does not score yet take their total and label from `data/credibility-totals.csv` (Khaled's batch 2 list of 13 December 2026), and their panel leaves out the points. Once a photo has a score in the workbook, that one is used instead.

The labels, the scores they start at and their one-line explanations are in `src/credibility.json`. The labels must match the workbook's. Scores that no longer fit a decision by the researcher are listed in `describe/issues/credibility-conflicts.csv`.

## Search (on trial, preview only)

The home page's search bar and the results page (`/search/`) are built for the preview and the local dev server, not for the live site. The switch and the steps for going live are at `SEARCH` in `build.js`.

- **Categories and tags** come from `src/classification.json`, a draft made from the team's workbooks by `python scripts/import_classification.py`. It keeps the tags on the team's review sheet; the build shows a tag once three published photos have it (`MIN_TAG_PHOTOS` in `build.js`). Tribe tags come from the sheet's Tribe field and from sources that name the tribe. They are not in the live archive sheet yet, so they change only when that script is run again. The Homeland and Diaspora pages still show the sheet's own keywords.
- **Spellings and place names** that count as the same (Ajeghafe and Azheghafe, Turkey and Türkiye) are in `src/search.json`.
- A photo added to the sheet later is found by its title, place and description, but has no category or tags until the script is run with it.
- **Search log:** on the preview, each search is saved as a row in the "Searches" tab of the operations sheet: the words, filters, number of results, photos opened, and images that failed or took over 5 seconds. A search counts once typing stops for two seconds, on Enter, or when a photo is opened. The page part is `assets/js/search-log.js`, the sheet part `describe/apps-script/Searches.gs`. The dev server sends nothing and prints the rows in the browser's console. Before the search goes public, remove the log or tell visitors about it.

The welcome slideshow (`gate.slides` in `src/site.json`) and the photos on the home page are chosen by hand, so they do not follow the Status column.

The copies of the sheet in `data/` are neither published nor committed. Open questions about the data are tracked in `data/REVIEW-NOTES.md`.

### Smaller copies for the grid and the viewer

The originals on `cdn.txyde.com` are the archive masters and are never changed. Visitors get two smaller WebP copies of each photo instead, made without metadata (such as GPS location or camera details):

| Bucket folder | Size | Used by |
|---|---|---|
| `thumbs/` | 800px wide | the gallery grid |
| `large/` | at most 2000px on the long side | the viewer |

**This is automatic.** Every deploy (`.github/workflows/pages.yml`) makes the copies of any new photo, uploads the ones the bucket lacks to `s3://txyde` (eu-north-1), and records the live ones in `src/images.json` for the build. `build.js` only uses the copies listed there; any other photo keeps loading its original, so an upload problem never breaks the site or blocks a deploy.

The upload needs AWS access that may write to `thumbs/` and `large/` only; the original folders stay read-only. Set up one of these in the GitHub repo settings (**Settings → Secrets and variables → Actions**). The key never goes in the repo:

- **Preferred, no stored key:** a repository *variable* `AWS_ROLE_ARN`, the IAM role GitHub may assume (OpenID Connect).
- **Or an access key:** repository *secrets* `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`.

Without either, deploys still work and simply skip the upload.

To run it by hand instead:

```bash
pip install Pillow boto3                # once
python scripts/make_images.py           # makes the missing copies in images/out/ (not committed)
python scripts/make_images.py --upload  # also uploads the missing ones, then records what is live
npm run build
```

`--upload` reads the key from the environment variables `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. Set them in your own terminal session; never save them in a file in this repo. Copies are cached for a year, so if an original is replaced under the same name, run `make_images.py --upload --force` and ask for the CDN cache to be cleared.

## Adding a category (for example Homeland)

1. Copy `src/categories/diaspora.json` to `src/categories/homeland.json`.
2. Change `slug`, `title`, `metaTitle` and the `photos`.
3. Rebuild. The page appears at `/homeland/`. Add it to the menu in `src/site.json` if needed.

Every category uses the same template, so adding ten more is the same amount of work as adding one.

## Adding a regular page

Create `src/pages/<name>.html`. It's published at `/<name>/`. Start it with front matter:

```html
---
title: About us - TXYDE
description: One-line summary for search engines
styles: home
---
<section class="section section--contained">…</section>
```

`styles` is optional: a comma-separated list of extra CSS files from `assets/css/`.

## CSS in one minute

- `tokens.css` holds every colour, font, size and radius as CSS variables. Change the design here.
- `base.css` covers typography, buttons, tags and the diamond heading.
- `layout.css` covers the page box, header, mobile menu, footer and section grid.
- `home.css` and `gallery.css` hold page-specific styles.

See [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) for the full reference.

## What changed from the WordPress version

- About 1.1 MB of theme and plugin CSS/JS per page (WooCommerce, Elementor, sliders, emoji, jQuery and more) was replaced by about 35 KB of readable CSS and JS. Each page's HTML went from 140–190 KB to 4–11 KB.
- The theme's 72 KB icon font was replaced by three inline SVG icons.
- Images were renamed to plain Latin file names. A 640 KB `.bmp` became a lossless `.webp`, and the 590 KB portrait PNG became a 47 KB `.webp`.
- Removed: GoDaddy hosting tracker, WordPress feeds/oEmbed/REST links, LightGallery (loaded but unused). Kept: Google Analytics (`analyticsId` in `src/site.json`; clear it to disable).
- Fixed: on the Diaspora page, broken markup let the footer draw on top of the open photo viewer and stretched the footer wider than the page. Both now behave as on the other pages.

## Open items for the owners

See [SCALING-AND-UX-PLAN.md](SCALING-AND-UX-PLAN.md) for the plan to grow to 1,000+ photos and the speed and usability review.


- **Placeholder links**: the category-card tags, "More categories", the "Learn more" buttons and "See all notable figures" link to `#`. They also went nowhere on the WordPress site.
- **Pages not migrated yet**: `/about-us/`, `/support/` and `/circassion/`, `/new-adds/`. The menu links to About us and Support, which return 404 until those pages are added.
- **Archive images**: `cdn.txyde.com` currently returns 403 for every photo, on the live site too.
- **Fonts**: Cantata One and Open Sans were uploaded to WordPress but never applied. The site uses Georgia and Arial. See the typography section of DESIGN-SYSTEM.md to switch.
