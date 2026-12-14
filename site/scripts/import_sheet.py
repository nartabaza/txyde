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

Each photo also gets its credibility label, score and points from the Photo scores tab of Khaled's
credibility workbook (the newest Txyde_Credibility*.xlsx in data/, which --pull refreshes too).
Photos the workbook does not score yet take the total and label in data/credibility-totals.csv.
A photo without a score is published without them, and listed at the end.

Needs openpyxl (pip install openpyxl), and for --pull the REVIEW_KEY environment variable (see
pull_master.py). The copies in data/ are not published and not committed.
"""

import csv
import json
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from master_sheet import PUBLISHED, latest_master, read_master  # noqa: E402
from pull_master import MASTER_OUT, newest, pull_master, pull_scores, table  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CATEGORIES = ROOT / "src" / "categories"
CREDIBILITY = ROOT / "src" / "credibility.json"  # the labels, shared with build.js
TOTALS = ROOT / "data" / "credibility-totals.csv"  # from Khaled's batch 2 list (13 December 2026)

# Location column value -> category slug
LOCATIONS = {"Homeland": "homeland", "Diaspora": "diaspora"}

# Name on the site -> column in the Photo scores tab
POINTS = {
    "source": "Source /25",
    "provenance": "Provenance /20",
    "details": "Metadata /15",
    "integrity": "Integrity /10",
}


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


def is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def credibility(row, labels):
    """What the site shows of a photo's row in the Photo scores tab, or None when it is not scored.
    The points are left out when the row only has the total."""
    if not row or row.get("Credibility label") not in labels or not is_number(row.get("Final score /100")):
        return None
    result = {"label": row["Credibility label"], "score": round(row["Final score /100"], 2)}
    points = {name: row.get(column) for name, column in POINTS.items()}
    if all(is_number(v) for v in points.values()):
        if is_number(row.get("Caption bonus")) and row["Caption bonus"] > 0:  # "N/A" for maps and paintings
            points["caption"] = row["Caption bonus"]
        result["points"] = {name: round(v, 1) for name, v in points.items()}
    return result


def add_totals(scores):
    """Fill in the photos that have no score in the workbook. A score in the workbook always wins."""
    with TOTALS.open(encoding="utf-8", newline="") as file:
        for row in csv.DictReader(file):
            photo = int(row["Photo ID"])
            if not (scores.get(photo) or {}).get("Credibility label"):
                scores[photo] = {**row, "Final score /100": float(row["Final score /100"])}


def main():
    args = sys.argv[1:]
    if "--pull" in args:
        scores = pull_scores(pull_master())
        if scores is None:
            sys.exit("The credibility scores could not be read. Nothing was changed.")
        sheet = MASTER_OUT
    else:
        sheet = Path(args[0]) if args else latest_master()
        workbook = newest("Txyde_Credibility*.xlsx")
        if not workbook:
            sys.exit("No credibility scores in data/. Run with --pull first. Nothing was changed.")
        scores = table(workbook, "Photo scores", 1, "Photo ID")
    add_totals(scores)
    labels = {level["label"] for level in json.loads(CREDIBILITY.read_text(encoding="utf-8"))["levels"]}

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

        rating = credibility(scores.get(p["id"]), labels)
        if not rating:
            notes.append(f"{name}: no credibility score, so none is shown")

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
            **({"credibility": rating} if rating else {}),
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
