#!/usr/bin/env python3
"""Turn the archive sheet's MVP photos into the gallery JSON files.

    python scripts/import_sheet.py --pull        copy the live sheet first, then import (the deploys run this)
    python scripts/import_sheet.py               import the newest PhotoArchive_Master_Sheet*.xlsx in data/
    python scripts/import_sheet.py path/to.xlsx  import that copy

Only photos whose Status in the Main tab is "MVP" are published. The script rewrites the `photos`
list of src/categories/homeland.json and diaspora.json, keeping each file's other settings, and
splits the photos by the Location column. Every image URL is checked; photos that are left out or
look wrong are listed at the end. If the sheet has no MVP photo at all it stops without writing,
so a renamed status can never empty the site.

A description is published only when "Description ready" is ticked.

Needs openpyxl (pip install openpyxl), and for --pull the REVIEW_KEY environment variable (see
pull_master.py). The copies in data/ are not published and not committed.
"""

import json
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from master_sheet import PUBLISHED, latest_master, read_master  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CATEGORIES = ROOT / "src" / "categories"

# Location column value -> category slug
LOCATIONS = {"Homeland": "homeland", "Diaspora": "diaspora"}


def url_status(url, tries=3):
    """HTTP status, or an error text when the server never answered."""
    request = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "txyde-import"})
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return response.status
        except urllib.error.HTTPError as err:
            if err.code < 500:
                return err.code
            error = err.code
        except Exception as err:  # network error, timeout
            error = str(err)
        time.sleep(2 * (attempt + 1))
    return error


def tag_list(keywords):
    tags = []
    for tag in keywords.split(","):
        tag = tag.strip()
        if tag and tag.lower() not in (t.lower() for t in tags):
            tags.append(tag)
    return tags


def main():
    args = sys.argv[1:]
    if "--pull" in args:
        from pull_master import MASTER_OUT, pull_master
        pull_master()
        sheet = MASTER_OUT
    else:
        sheet = Path(args[0]) if args else latest_master()

    rows = [p for p in read_master(sheet) if p["status"] == PUBLISHED]
    if not rows:
        sys.exit(f'No photo has the status "{PUBLISHED}" in {sheet.name}. Nothing was changed.')

    # Raw spaces are not valid in a URL; the CDN expects '+'.
    urls = [p["s3"].replace(" ", "+") for p in rows]
    with ThreadPoolExecutor(max_workers=8) as pool:
        statuses = list(pool.map(lambda u: url_status(u) if u else None, urls))

    left_out, notes = [], []
    photos = {slug: [] for slug in LOCATIONS.values()}
    for p, url, status in zip(rows, urls, statuses):
        name = f"{p['id']} ({p['title'] or 'no title'})"
        if p["location"] not in LOCATIONS:
            left_out.append(f"{name}: no Location (Homeland/Diaspora)")
            continue
        if not url:
            left_out.append(f"{name}: no image link (Final file S3)")
            continue
        if isinstance(status, int) and 400 <= status < 500:
            left_out.append(f"{name}: image does not load ({status}) {url}")
            continue
        if status != 200:  # a slow or busy CDN must not take a photo off the site
            notes.append(f"{name}: image not checked ({status}), kept")
        if not p["title"]:
            notes.append(f"{name}: no title")
        if not p["description"]:
            notes.append(f"{name}: no description")
        elif not p["ready"]:
            notes.append(f'{name}: description not shown, "Description ready" is not ticked')

        photos[LOCATIONS[p["location"]]].append({
            "id": p["id"],
            "title": p["title"],
            "image": url,
            "year": p["period"],
            "country": p["country"],
            "region": p["region"],
            "locality": p["locality"],
            "sublocality": p["sublocality"],
            "tags": tag_list(p["keywords"]),
            "description": p["description"] if p["ready"] else "",
        })

    for slug, items in photos.items():
        file = CATEGORIES / f"{slug}.json"
        title = slug.capitalize()
        category = json.loads(file.read_text(encoding="utf-8")) if file.exists() else {
            "slug": slug,
            "title": title,
            "metaTitle": f"{title} - TXYDE",
            "description": "The Visual Memory of the Circassian People",
            "placesLabel": "Places",
        }
        category["photos"] = sorted(items, key=lambda p: p["id"])
        file.write_text(json.dumps(category, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
        print(f"{file.relative_to(ROOT)}: {len(items)} photos")

    print(f"\n{len(rows)} {PUBLISHED} photos in the sheet, {sum(map(len, photos.values()))} on the site.")
    for heading, lines in (("Left out", left_out), ("To check", notes)):
        if lines:
            print(f"\n{heading} ({len(lines)}):")
            print("\n".join(f"  {line}" for line in lines))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
