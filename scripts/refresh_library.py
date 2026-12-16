"""Refresh the public explorer. Runs from the repository root with python -m scripts.refresh_library."""
from __future__ import annotations
import html
import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode, urlparse

from python_d3.analytics import ResearchAnalytics, ROOT
from scripts.collect_sources import API, USER_AGENT, PageMetadata, read_robots, request_bytes
from scripts.validate_data import TYPE_CLASSES, CLASS_ORDER, load_data_js, validate_dataset

DEST = ROOT / "python-d3" / "updates.json"


def catalogue(policy):
    rows, total = [], None
    page = 1
    while total is None or len(rows) < total:
        url = API + "?" + urlencode(dict(per_page=100, page=page, orderby="date", order="desc",
            _embed="wp:term", _fields="id,date,link,title,modified,_links,_embedded"))
        if not policy.can_fetch(USER_AGENT, url):
            raise ValueError("Index access is restricted")
        content, headers = request_bytes(url)
        count = int({key.lower(): v for key, v in headers.items()}["x-wp-total"])
        batch = json.loads(content)
        if (total is not None and count != total) or not batch:
            raise ValueError("Index changed during collection. Retry later.")
        total = count
        rows.extend(batch)
        page += 1
        time.sleep(.6)
    if len(rows) != total or len({r["id"] for r in rows}) != total:
        raise ValueError("Incomplete or duplicate index")
    return rows


def publication(row, policy):
    url = row["link"]
    parts = urlparse(url)
    if parts.scheme != "https" or parts.netloc != "www.nwea.org" or not policy.can_fetch(USER_AGENT, url):
        raise ValueError(f"Cannot collect entry {row['id']}")
    time.sleep(.6)
    content, _ = request_bytes(url)
    parser = PageMetadata(url)
    page = content.decode("utf-8")
    parser.feed(page)
    if "publication-type" not in page and not parser.found_byline:
        raise ValueError(f"Check the publication page layout for {row['id']}")
    return parser.result()


def clean(text):
    return " ".join(html.unescape(re.sub("<[^>]+>", "", text)).split())


def normalize(r, by, roster):
    terms = {}
    for group in r["_embedded"]["wp:term"]:
        for t in group:
            terms.setdefault(t["taxonomy"], []).append(clean(t["name"]))
    def field(key):
        return list(dict.fromkeys(terms.get(key, [])))
    types = field("publication_type") or ["(untyped)"]
    classes = {TYPE_CLASSES[t] for t in types}
    date = r["date"][:10]
    names = by["contributor_labels"]
    raw = re.sub(r"^By:\s*", "", by["source_byline"], flags=re.I)
    # Do not silently invent names from tags, or keep an incomplete set of credited people.
    if raw and (not names or re.sub(r"\s+", "", raw) != re.sub(r"\s+", "", ", ".join(names))):
        raise ValueError(f"Review byline on entry {r['id']}: {raw!r} vs {names!r}")
    candidates = [u for u in by["pdf_candidates"] if u.startswith("https://www.nwea.org/uploads/")
                  and urlparse(u).path.lower().endswith(".pdf")]
    return dict(id=str(r["id"]), url=r["link"], title=clean(r["title"]["rendered"]),
                date=date, year=date[:4], type="; ".join(types), types=types,
                cls=[c for c in CLASS_ORDER if c in classes], themes=field("research_theme"),
                product="; ".join(field("research_product")), center="; ".join(field("research_center")),
                authors=names, nwea=[n for n in names if n in roster], byline=raw, editors=False,
                pdf=candidates[0] if len(candidates) == 1 else "")


def merged(base, update):
    if base["meta"]["pulled"] != update["base_date"]:
        raise ValueError("Incompatible base")
    records = {r["id"]: r for r in base["works"]}
    for k in update["removed"]:
        del records[k]
    for w in update["works"]:
        records[w["id"]] = w
    works = sorted(records.values(), key=lambda w: (w["date"], int(w["id"])), reverse=True)
    result = dict(meta=dict(base["meta"], pulled=update["checked"], n=update["total"],
                  scope="NWEA research library, by website posting date"), works=works)
    validate_dataset(result)
    return result


def build(rows, lookup, checked):
    base = load_data_js(ROOT / "data.js")
    saved = {r["id"]: r for r in base["works"]}
    current = {str(r["id"]) for r in rows}
    removed = sorted(set(saved) - current)
    if len(current) != len(rows) or len(removed) > max(3, len(saved) // 20):
        raise ValueError("Unexpected duplicates or many missing entries. Review the source.")
    changed = []
    for r in rows:
        key = str(r["id"])
        w = saved.get(key)
        if (not w or r["modified"][:10] >= base["meta"]["pulled"] or w["date"] != r["date"][:10]
                or w["url"] != r["link"]):
            changed.append(normalize(r, lookup(r), base["meta"]["roster"]))
    update = dict(base_date=base["meta"]["pulled"], checked=checked, total=len(rows),
                  removed=removed, works=changed)
    current_data = merged(base, update)
    refreshed = ResearchAnalytics(current_data)
    # All memberships come from the same validated edition, including any changed bylines.
    update["index"] = refreshed.index
    return update


def main():
    policy = read_robots()
    rows = catalogue(policy)
    update = build(rows, lambda r: publication(r, policy), datetime.now(timezone.utc).date().isoformat())
    temporary = DEST.with_suffix(".tmp")
    temporary.write_text(json.dumps(update, ensure_ascii=False, separators=(",", ":")) + "\n",
                         encoding="utf-8", newline="\n")
    temporary.replace(DEST)
    print(f"{update['total']} works, {len(update['works'])} new or revised since {update['base_date']}")


if __name__ == "__main__":
    main()
