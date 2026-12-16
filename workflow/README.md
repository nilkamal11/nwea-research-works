# NWEA Research Works · R and Tableau

[Open the R script](build.R) · [Tableau Public](https://public.tableau.com/app/profile/nil.shah1406/viz/Nilkamal_Shah_NWEA_Research_Works/Researchexploreronline) · [Collaboration map](https://nilkamal11.github.io/nwea-research-works/python-d3/)

I use R to turn the publication catalog into two views of the same research. The catalog lists the publications on a topic. The collaboration view links two authors to the work they published together. Both use the original publication ID, so a reader can follow a connection back to its source.

## How the data moves

| Step | What happens | Code |
| --- | --- | --- |
| Collection | Python reads the public catalog API, compares it with the previous collection and retrieves the bylines for new and revised pages. | [Catalog](../scripts/refresh_library.py) · [Page parser](../scripts/collect_sources.py) |
| Preparation | R replaces revised entries by ID, removes repeated names within each entry and groups publication types. It retains the original byline for review. | [build.R](build.R) |
| Validation | R counts shared work from an author-by-publication matrix and independently lists every pair on each byline. The two counts must agree for every pair. | [analysis.R](src/analysis.R) |
| Tableau tables | R builds a searchable catalog and a table of shared work. The same publication can have multiple authors and topics, so the charts count distinct publication IDs. | [tableau.R](src/tableau.R) · [Map coordinates](src/geometry.R) |
| Workbook | Python writes the R tables to a Hyper extract and packages the Tableau views. Publishing is a separate step. | [Hyper export](src/package_tableau.py) · [Workbook](src/workbook.py) |

## Reproduce the saved analysis

From the repository root, with R and the jsonlite package installed, run

```sh
cd workflow
Rscript build.R
```

The [saved inputs](input/) hold the September baseline and December 2026 changes used for the Tableau sample. They stay fixed when the public catalog changes. The script writes the publication, contributor, topic and coauthor tables to `output/`. Use `records.csv` for one row per publication and `pair_entries.csv` to trace a pair to the original publication. The Tableau tables are `catalog.csv` and `shared_work.csv`.

To package the workbook locally, stay in this folder and use Python 3.11 or newer.

```sh
python -m pip install tableauhyperapi
python src/package_tableau.py
```

The online network opens on the project's original 22-person roster. A collaborator outside that group may also work at NWEA. Employer affiliation requires separate evidence.

## Optional R collector

[collect.R](src/collect.R) translates the public catalog and byline requests into R. [changes.R](src/changes.R) records field changes and the pairs affected by a revision. The optional [driver](refresh.R) can write candidate updates under `runs/` with `Rscript refresh.R --collect`. This path uses R 4.1 or later with jsonlite, httr2, xml2, rvest and robotstxt. These additions are untested. The saved analysis uses the original Python collection and runs offline.
