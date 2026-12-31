#!/usr/bin/env python3
"""Turn the draft categories and tags into src/classification.json, which the search uses.

    python scripts/import_classification.py

Reads two workbooks that are not published:
  data/PhotoArchive_Master_Sheet_Categories Test.xlsx     Category (Primary) / (Secondary), Art type, Map
  describe/tags/round-1/tag-discovery-round-1-full.xlsx   proposed tags and what to do with each one

Tags follow the "Suggested action" column of the Dictionary review tab: Launch tags are kept, a
dropped tag becomes the tag it merges into, and the rest (Later, or dropped in favour of a filter)
are left out. Media type only holds what the sheet records; nothing is guessed.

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
OUT = ROOT / "src" / "classification.json"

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
    dictionary = {r["Tag"]: r for r in rows(TAGS, "Dictionary review", 0) if r["Tag"]}
    launch = {tag for tag, r in dictionary.items() if r["Suggested action"] == "Launch"}

    def final_tags(proposed):
        tags = []
        for tag in proposed:
            entry = dictionary.get(tag, {})
            tag = tag if tag in launch else entry.get("Merge into")
            if tag in launch and tag not in tags:
                tags.append(tag)
        return sorted(tags)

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
            "tags": final_tags(proposed.get(photo, [])),
            **({"media": media} if media else {}),
        }

    used = sorted({t for p in photos.values() for t in p["tags"]})
    # Other words for a tag, so that typing "hats" offers Traditional Headwear.
    also = {tag: split(dictionary[tag]["Variants"]) for tag in used}
    for tag, entry in dictionary.items():
        if tag not in launch and entry["Merge into"] in also:
            also[entry["Merge into"]] += [tag]

    lines = ",\n".join(f"    {json.dumps(k)}: {json.dumps(photos[k], ensure_ascii=False)}" for k in sorted(photos, key=int))
    alias = ",\n".join(f"    {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in also.items() if v)
    OUT.write_text(
        '{\n  "_about": "Draft categories and tags, made by scripts/import_classification.py. Do not edit by hand.",\n'
        f'  "categories": {json.dumps(CATEGORIES, ensure_ascii=False)},\n'
        f'  "tagAliases": {{\n{alias}\n  }},\n  "photos": {{\n{lines}\n  }}\n}}\n',
        encoding="utf-8", newline="\n")
    json.loads(OUT.read_text(encoding="utf-8"))

    print(f"{len(photos)} photos, {len(used)} tags, {sum(not p['tags'] for p in photos.values())} photos without a tag")
    if unknown:
        print("\n".join(unknown))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
