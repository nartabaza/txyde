#!/usr/bin/env python3
"""Turn the draft categories and tags into src/classification.json, which the search uses.

    python scripts/import_classification.py

Reads three workbooks that are not published or committed:
  data/PhotoArchive_Master_Sheet_Categories Test.xlsx     Category (Primary) / (Secondary), Art type, Map
  describe/tags/round-1/tag-discovery-round-1-full.xlsx   the tags proposed for each photo
  describe/tags/round-1/tag-review-for-team.xlsx          the tag list the team is reviewing

A tag is kept when it is on the Launch tags or Future tags tab, unless its Decision there is Reject.
A merged tag becomes the tag it merges into. Everything else is left out, including the tribes and
peoples: they are only on the Questions tab until Beabars decides. build.js then hides tags with
fewer than three published photos. Media type only holds what the sheet records; nothing is guessed.

This is a draft for the team to try out. Once the archive sheet itself has the category columns and
the approved tags, import_sheet.py should read them from there and this script can go.
"""

import json
import sys
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
SHEET = ROOT / "data" / "PhotoArchive_Master_Sheet_Categories Test.xlsx"
TAGS = ROOT / "describe" / "tags" / "round-1" / "tag-discovery-round-1-full.xlsx"
REVIEW = ROOT / "describe" / "tags" / "round-1" / "tag-review-for-team.xlsx"
OUT = ROOT / "src" / "classification.json"

# Single photos that do not follow a merge: family portraits that include a cadet, not school photos.
NOT_MERGED = {("974", "Students"), ("1215", "Students")}

CATEGORIES = [
    "People & Portraits", "Life & Society", "Arts & Culture", "Military & Conflict",
    "Dress & Adornment", "Objects & Heritage", "Places & Settlements",
]


def rows(path, tab, header):
    """The tab's rows as {column: value}. Headings are cut at the first line break; the first of two equal ones wins."""
    values = list(openpyxl.load_workbook(path, data_only=True, read_only=True)[tab].iter_rows(values_only=True))
    names = [str(c or "").split("\n")[0].strip() for c in values[header]]
    for row in values[header + 1:]:
        item = {}
        for name, value in zip(names, row):
            item.setdefault(name, value)
        yield item


def split(text):
    return [t.strip() for t in str(text or "").split(",") if t.strip()]


def main():
    listed = [r for tab in ("Launch tags", "Future tags") for r in rows(REVIEW, tab, 0) if r["Tag"]]
    synonyms = {r["Tag"]: split(r["Search synonyms"]) for r in listed if r["Decision"] != "Reject"}
    renamed = {}
    for r in rows(REVIEW, "Merged or left out", 0):
        for start in ("Merge into ", "Rename to "):
            if str(r["What we suggest"] or "").startswith(start):
                renamed[r["Term"]] = r["What we suggest"][len(start):]

    def final_tags(photo, proposed):
        tags = {renamed.get(tag, tag) for tag in proposed if (photo, tag) not in NOT_MERGED}
        return sorted(tags & synonyms.keys())

    proposed = {str(r["File ID"]): split(r["Proposed tags"]) for r in rows(TAGS, "Records", 0) if r["File ID"]}

    photos, unknown = {}, []
    for r in rows(SHEET, "Main", 2):
        if str(r["Status"] or "").strip() != "MVP":
            continue
        photo = str(int(r["File ID"]))
        categories = []
        for column in ("Category (Primary)", "Category (Secondary)"):
            value = r[column]
            if value in CATEGORIES and value not in categories:
                categories.append(value)
            elif value and value not in CATEGORIES:
                unknown.append(f"{photo}: {column} is {value!r}, left out")
        media = r["Art type"] or ("Map" if r["Map"] is True else "")
        photos[photo] = {
            "categories": categories,
            "tags": final_tags(photo, proposed.get(photo, [])),
            **({"media": media} if media else {}),
        }

    used = sorted({t for p in photos.values() for t in p["tags"]})
    # Other words for a tag, so that typing "hats" offers Traditional Headwear.
    also = {tag: synonyms[tag] for tag in used}

    lines = ",\n".join(f"    {json.dumps(k)}: {json.dumps(photos[k], ensure_ascii=False)}" for k in sorted(photos, key=int))
    alias = ",\n".join(f"    {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in also.items() if v)
    OUT.write_text(
        '{\n  "_about": "Draft categories and tags, made by scripts/import_classification.py. Do not edit by hand.",\n'
        f'  "categories": {json.dumps(CATEGORIES, ensure_ascii=False)},\n'
        f'  "tagAliases": {{\n{alias}\n  }},\n  "photos": {{\n{lines}\n  }}\n}}\n',
        encoding="utf-8", newline="\n")
    json.loads(OUT.read_text(encoding="utf-8"))

    print(f"{len(photos)} photos, {len(used)} tags, {sum(not p['tags'] for p in photos.values())} photos without a tag")
    changes = [r["Tag"] for r in listed if r["Decision"] == "Change"]
    if changes:
        print("Marked Change in the review sheet, kept as they are until it is edited: " + ", ".join(changes))
    if unknown:
        print("\n".join(unknown))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
