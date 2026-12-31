#!/usr/bin/env python3
"""Turn the draft categories and tags into src/classification.json, which the search uses.

    python scripts/import_classification.py

Reads three workbooks that are not published or committed:
  data/PhotoArchive_Master_Sheet_Categories Test.xlsx     Category (Primary) / (Secondary), Art type, Map
  describe/tags/round-1/tag-discovery-round-1-full.xlsx   the tags proposed for each photo
  describe/tags/round-1/tag-review-for-team.xlsx          the tag list the team is reviewing

A tag is kept when it is on the Launch tags or Future tags tab, unless its Decision there is Reject.
A merged tag becomes the tag it merges into. Everything else is left out, except the tribes and
peoples, which come from the sheet's Tribe field and from sources that name them. Beabars's answers to
the review questions (December 2026) are the rules and photo lists below. build.js then hides tags with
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

# Traditional Dress goes on every photo with a non-modern costume, to be safe; Beabars may split the group
# later. It starts from the sheet's Fashion field, checked against the images. These are ticked there but show
# only a mask, a hat or a badge, or a traditional hat with a suit or an army uniform.
NO_OUTFIT = {"19", "26", "31", "45", "66", "210", "247", "293", "526", "527", "606", "930", "944", "945"}
# Not ticked, but the image shows such a costume.
OUTFIT_SEEN = {"13", "35", "36", "393", "410", "584", "735", "821", "859", "909", "964", "981", "1072", "1125"}

# Cavalry is for people and scenes, so a unit's belongings lose it: banners, a costume, badges, tack, arms, belts.
CAVALRY_OBJECTS = {"525", "553", "606", "927", "928", "1146", *map(str, range(944, 957))}

# Any of these also gets Weapons.
ARMS = {"Swords", "Daggers", "Firearms"}

# Merges decided after the review workbook was made. Beabars: the team is not ready to define "royal" yet,
# so ruling families go under Nobility too. The words here still find the tag in the search.
LATER_MERGES = {"Royalty": ("Nobility", ["Royalty", "Royals", "Kings", "Queens"])}

# Nobility needs a stated title. The sheet names a prince in these two, and the first round missed them.
STATED_TITLE = {"395", "713"}

# Tribes and peoples, with other spellings for the search. Beabars fills in the Tribe field by hand, so it is
# enough on its own; a tribe that a caption or source names counts too.
TRIBES = {
    "Kabardians": ["Kabardian", "Kabartai", "Kabardey", "Kabardinians"],
    "Abazins": ["Abazin", "Abaza"],
    "Abkhazians": ["Abkhaz"],
    "Bzhedughs": ["Bzhedug", "Bjedugh", "Bzhedugs"],
    "Shapsughs": ["Shapsugh", "Shapsug", "Shapsugs"],
    "Abzakhs": ["Abzakh", "Abadzekh", "Abadzekhs"],
    "Ubykhs": ["Ubykh"],
    "Afro-Abkhazians": ["Abkhazians of African Descent"],
    "Ossetians": ["Ossetian"],
}
# The Tribe field's values. "All" names no tribe, so it adds no tag.
TRIBE_FIELD = {
    "Kabardian/Kabartai/Kabardey": "Kabardians", "Abazin": "Abazins", "Abkhaz": "Abkhazians",
    "Bzhedug/Bjedugh": "Bzhedughs", "Shapsugh": "Shapsughs", "Abzakh/Abadzekh": "Abzakhs",
    "Ubykh": "Ubykhs", "All": None,
}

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
    synonyms.update(TRIBES)
    renamed = {}
    for r in rows(REVIEW, "Merged or left out", 0):
        for start in ("Merge into ", "Rename to "):
            if str(r["What we suggest"] or "").startswith(start):
                renamed[r["Term"]] = r["What we suggest"][len(start):]

    for old, (new, words) in LATER_MERGES.items():
        renamed[old] = new
        synonyms.pop(old, None)
        synonyms[new] = synonyms[new] + words

    def final_tags(photo, proposed, fashion, tribes):
        tags = {renamed.get(tag, tag) for tag in proposed if (photo, tag) not in NOT_MERGED}
        if photo in OUTFIT_SEEN or (fashion and photo not in NO_OUTFIT):
            tags.add("Traditional Dress")
        if photo in CAVALRY_OBJECTS:
            tags.discard("Cavalry")
        if tags & ARMS:
            tags.add("Weapons")
        tags.update(TRIBE_FIELD[t] for t in tribes if TRIBE_FIELD.get(t))
        if photo in STATED_TITLE:
            tags.add("Nobility")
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
        tribes = split(r["Tribe"])
        unknown += [f"{photo}: Tribe is {t!r}, left out" for t in tribes if t not in TRIBE_FIELD]
        media = r["Art type"] or ("Map" if r["Map"] is True else "")
        photos[photo] = {
            "categories": categories,
            "tags": final_tags(photo, proposed.get(photo, []), r["Fashion"] is True, tribes),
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
