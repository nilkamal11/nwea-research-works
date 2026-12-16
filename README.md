# NWEA Research Works

[Open the collaboration network](https://nilkamal11.github.io/nwea-research-works/python-d3/) · [Browse publications](https://nilkamal11.github.io/nwea-research-works/python-d3/#works) · [Counts and trends](https://nilkamal11.github.io/nwea-research-works/python-d3/#counts) · [Topic matrix](https://nilkamal11.github.io/nwea-research-works/python-d3/#themes)

I built this explorer to show how NWEA researchers collaborate and give readers a way to find the work behind each connection. The first view puts the network alongside the most recent publications. A reader interested in reading instruction can select **Reading & language arts**, choose a researcher or a connection and open the original publication on NWEA’s website.

## R workflow and Tableau

[View the workflow](workflow/) · [Open build.R](workflow/build.R) · [View the dashboard on Tableau Public](https://public.tableau.com/app/profile/nil.shah1406/viz/Nilkamal_Shah_NWEA_Research_Works/Researchexploreronline)

I use [Python](scripts/refresh_library.py) to collect the catalog and bylines. In [R](workflow/build.R), I merge revisions, clean author lists and match publications to topics. I [check the coauthor counts](workflow/src/analysis.R) against the original records before I [prepare the Tableau tables](workflow/src/tableau.R). Each connection keeps the IDs of its publications, so readers can open the work the researchers shared.

## Reading the map

The map starts with **RPP team**, the project's original 22-person NWEA roster. It is a saved selection from September 2026, not an official staff directory. Select **All contributors** to see the wider network. The minimum shared publication setting affects connections. Team members remain on the map even if none of their connections meet the threshold. The tables below the map list contributors and shared publications.

The map setting leaves the publication list, charts and matrix at full scope. Choose **More filters** to limit them by publication class, product, year range, PDF availability, byline or team participation. In **Counts & trends**, select a bar to read the corresponding publications. In **Topic matrix**, select a topic, publication type or a single cell. Each topic total counts an entry once even if the entry has several types.

A circle represents a contributor. Its size reflects how many entries credit that contributor in the selection. A line connects contributors credited on the same entry. Thicker lines indicate more shared work. Select a line for the corresponding publications. Click the background to return to the full selection.

The topic and publication type filters use NWEA’s own labels. For the map colors, I group topics into broader subject areas in `python-d3/app.js`. A publication counts once in each subject area it covers. The most frequent area for the contributor sets the color, with ties resolved in legend order. These colors describe the selected work. They do not identify a department or a person’s position.

The library includes reports, journal articles, briefs, technical appendices and other formats. Dates are website posting dates. Appendices can have separate records. An item with no shared credit still appears in the publication list. Contributor names can vary and shared credits may include editorial work. A link documents shared credit only.

## Refreshing the collection

Run these commands from the project directory with Python 3.11 or newer.

```console
python -m scripts.refresh_library
python -m unittest discover -s tests -p "test_refresh*.py"
node serve.js
```

Open [the local explorer](http://127.0.0.1:8787/python-d3/). The browser uses the bundled D3 library. No API key is needed.

1. The refresh checks access rules and reads every page of [NWEA’s public publication index](https://www.nwea.org/wp-json/wp/v2/publications). It checks the number of unique WordPress IDs against the reported total.
2. It compares the index with the retained September 4, 2026 baseline. It retrieves new and revised publication pages, extracts the credited names from the main byline and reads NWEA’s topic and publication tags. This catches older posts with corrected credits or a new posting date.
3. Python merges changes by ID, validates the resulting collection and rebuilds contributor and link memberships. Each link retains the publication IDs needed to reproduce the reading list. A missing page, unexpected byline, unknown publication format or incomplete index stops the refresh before replacement.
4. Review the changes in `python-d3/updates.json` and publish that file to update GitHub Pages. The public page shows the last successful collection date. Opening it does not initiate a new scrape.

The refresh currently runs on demand. The [source library](https://www.nwea.org/research/publications/) may change between checks. Earlier display-name corrections are documented in [author_aliases.json](data/author_aliases.json). The original [provenance record](data/provenance.json) describes the limits of the historical extract.

## Local application and tests

For server-side filtering, install `python -m pip install -r python_d3/requirements.txt`, then run `python -m python_d3.app` and visit [the local application](http://127.0.0.1:8788/python-d3/). The hosted version intersects the same precomputed publication IDs directly in the browser.

```console
python scripts/build_data.py --check
python -m python_d3.export --check
python scripts/validate_data.py
python -m unittest discover -s tests -p "test_*.py"
npm test
```

The first three checks validate the fixed baseline. The refresh tests verify the merged collection and network memberships. [Original September dashboard](https://nilkamal11.github.io/nwea-research-works/archive.html) · [Baseline build notes](docs/BUILD_GUIDE.md) · [D3 license](python-d3/vendor/D3-LICENSE.txt)

Independent project by Nilkamal Shah. Publication titles and metadata come from NWEA. Articles and reports remain on the source site.
