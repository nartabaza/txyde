"""Copy the team's archive sheet and the credibility scores into data/, so the other scripts read
the current versions.

    python scripts/pull_master.py

Reads, through the Apps Script web app (describe/apps-script/Code.gs), nothing else and writing
nothing back:
  - "master": the Main, Options and Glossary tabs of the archive sheet (never Contacts), written
    to data/PhotoArchive_Master_Sheet_live.xlsx with every cell in the same place as in the sheet.
    latest_master() picks the newest master in data/, so prep_batch.py, quality_checks.py and
    import_sheet.py then use this one.
  - "scores": the Photo scores and MVP IDs tabs of Khaled's credibility workbook, as values (the
    results of its formulas), written to data/Txyde_Credibility_live.xlsx.

Before replacing each file it compares the new copy with the newest one already in data/ and
prints what changed: for Main, photos added or removed and the columns whose cells changed; for
the scores, photos added to or dropped from the MVP list and changed labels. It also lists
Accepted photos that have no score yet.

Needs "review.endpoint" in src/site.json and the REVIEW_KEY environment variable, like push_drafts.py.
data/*.xlsx is git-ignored: neither sheet is ever committed.
"""

import collections
import json
import os
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parent))
from master_sheet import ACCEPTED, DATA, FIRST_DATA_ROW, HEADER_ROW, latest_master  # noqa: E402
from push_drafts import endpoint, key  # noqa: E402

MASTER_OUT = DATA / "PhotoArchive_Master_Sheet_live.xlsx"
MASTER_TABS = ["Main", "Options", "Glossary"]
SCORES_OUT = DATA / "Txyde_Credibility_live.xlsx"
SCORES_TABS = ["Photo scores", "MVP IDs"]


def fetch(action, tabs):
    """The tabs, or (None, error) when the web app refuses."""
    url = endpoint() + "?" + urllib.parse.urlencode({"action": action, "key": key()})
    with urllib.request.urlopen(url, timeout=300) as response:  # follows Apps Script's redirect
        result = json.loads(response.read().decode("utf-8"))
    if not result.get("ok"):
        return None, result.get("error")
    missing = [t for t in tabs if t not in result["tabs"]]
    if missing:
        return None, f"no {', '.join(missing)} tab. Is Code.gs up to date?"
    return result["tabs"], None


def build(tabs, names):
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for name in names:
        ws = wb.create_sheet(name)
        for row in tabs[name]:
            ws.append([None if v == "" else v for v in row])
    return wb


def save(wb, out):
    tmp = out.with_name(out.stem + ".tmp.xlsx")
    wb.save(tmp)
    try:
        os.replace(tmp, out)
    except PermissionError:
        sys.exit(f"Could not replace {out.name}: is it open in another program? Close it and run again.")
    print(f"Wrote {out}")


def newest(pattern):
    files = sorted(DATA.glob(pattern), key=lambda p: p.stat().st_mtime)
    return files[-1] if files else None


def tab_rows(source, tab):
    if isinstance(source, openpyxl.Workbook):
        return list(source[tab].iter_rows(values_only=True))
    wb = openpyxl.load_workbook(source, read_only=True, data_only=True)
    try:
        return list(wb[tab].iter_rows(values_only=True))
    finally:
        wb.close()  # a read-only workbook keeps the file open, and Windows then refuses to replace it


def table(source, tab, header_row, id_column):
    """{id: {column name: value}} from a tab, the column names taken from header_row."""
    rows = tab_rows(source, tab)
    header = [" ".join(str(c or "").split("\n")[0].split()) for c in rows[header_row - 1]]
    i = header.index(id_column)
    out = {}
    for row in rows[header_row:]:
        if i < len(row) and isinstance(row[i], (int, float)) and not isinstance(row[i], bool):
            out[int(row[i])] = {h: row[j] if j < len(row) else None for j, h in enumerate(header) if h}
    return out


def main_rows(source):
    rows = table(source, "Main", HEADER_ROW, "File ID")
    # Rows above the first photo (help notes) never hold a number in File ID, but be sure.
    return {pid: r for pid, r in rows.items() if pid > 0}


def same(a, b):
    a, b = (None if v == "" else v for v in (a, b))
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool) and not isinstance(b, bool):
        return abs(a - b) < 1e-9
    return str(a).strip() == str(b).strip() if a is not None and b is not None else a is b


def short(ids, n=12):
    ids = sorted(ids)
    return ", ".join(map(str, ids[:n])) + (f" … (+{len(ids) - n})" if len(ids) > n else "")


def compare_main(old, new):
    added, removed = set(new) - set(old), set(old) - set(new)
    changed = collections.defaultdict(list)
    for pid in set(old) & set(new):
        for col, value in new[pid].items():
            if not same(old[pid].get(col), value):
                changed[col].append(pid)
    print(f"  Main: {len(new)} photos ({len(added)} added, {len(removed)} removed).")
    if added:
        print(f"    Added: {short(added)}")
    if removed:
        print(f"    Removed: {short(removed)}")
    for col, ids in sorted(changed.items(), key=lambda kv: -len(kv[1])):
        print(f"    {len(ids):>4} changed  {col}: {short(ids)}")
    if not (added or removed or changed):
        print("    No changes.")


def compare_scores(old_scores, old_mvp, scores, mvp):
    joined, left = set(mvp) - set(old_mvp), set(old_mvp) - set(mvp)
    relabelled = [pid for pid in set(old_scores) & set(scores)
                  if old_scores[pid].get("Credibility label") != scores[pid].get("Credibility label")]
    print(f"  Scores: {len(scores)} photos; MVP list {len(mvp)} ({len(joined)} added, {len(left)} dropped).")
    if joined:
        print(f"    Added to the MVP list: {short(joined)}")
    if left:
        print(f"    Dropped from the MVP list: {short(left)}")
    if relabelled:
        print(f"    {len(relabelled)} labels changed: " + ", ".join(
            f"{pid} {old_scores[pid].get('Credibility label')} → {scores[pid].get('Credibility label')}"
            for pid in sorted(relabelled)[:12]) + (" …" if len(relabelled) > 12 else ""))
    if not (joined or left or relabelled):
        print("    No changes to the MVP list or the labels.")


def pull_master():
    tabs, error = fetch("master", MASTER_TABS)
    if error:
        sys.exit(f"Archive sheet: {error}")
    previous = latest_master() if newest("PhotoArchive_Master_Sheet*.xlsx") else None
    wb = build(tabs, MASTER_TABS)
    new = main_rows(wb)
    statuses = collections.Counter(str(r.get("Status") or "(blank)") for r in new.values())
    print("Archive sheet. Statuses: " + ", ".join(f"{s} {n}" for s, n in statuses.most_common()))
    print(f"  Final file S3 filled: {sum(1 for r in new.values() if r.get('Final file S3'))}")
    if previous:
        print(f"  Compared with {previous.name}:")
        compare_main(main_rows(previous), new)
    save(wb, MASTER_OUT)
    return new


def pull_scores(master):
    """The Photo scores rows by photo ID, or None when they could not be read."""
    tabs, error = fetch("scores", SCORES_TABS)
    if error:
        print(f"Scores not pulled: {error}")
        return None
    previous = newest("Txyde_Credibility*.xlsx")
    wb = build(tabs, SCORES_TABS)
    scores, mvp = table(wb, "Photo scores", 1, "Photo ID"), table(wb, "MVP IDs", 1, "ID")
    labels = collections.Counter(str(r.get("Credibility label") or "(no score)") for r in scores.values())
    print("Scores. Labels: " + ", ".join(f"{s} {n}" for s, n in labels.most_common()))
    if previous:
        print(f"  Compared with {previous.name}:")
        compare_scores(table(previous, "Photo scores", 1, "Photo ID"), table(previous, "MVP IDs", 1, "ID"), scores, mvp)
    unscored = [pid for pid, r in master.items() if r.get("Status") in ACCEPTED
                and not (scores.get(pid) or {}).get("Credibility label")]
    if unscored:
        print(f"  Accepted in the archive but not scored yet: {short(unscored)}")
    not_accepted = [pid for pid in mvp if (master.get(pid) or {}).get("Status") not in ACCEPTED]
    if not_accepted:
        print(f"  On the MVP list but not Accepted in the archive: {short(not_accepted)}")
    save(wb, SCORES_OUT)
    return scores


def main():
    master = pull_master()
    pull_scores(master)


if __name__ == "__main__":
    main()
