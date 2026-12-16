# NWEA Research Works | Nilkamal Shah
# From the project directory: Rscript build.R
# One observation is a library entry. Credits and themes can repeat across entries.
if (!requireNamespace("jsonlite", quietly = TRUE)) {
  stop("Install jsonlite first with install.packages('jsonlite').")
}
invisible(Sys.setlocale("LC_COLLATE", "C"))  # stable pair orientation across machines
dir.create("output", showWarnings = FALSE)
read_json <- function(file) jsonlite::read_json(file.path("input", file), simplifyVector = FALSE)
save_table <- function(x, name) {
  write.csv(x, file.path("output", name), fileEncoding = "UTF-8", row.names = FALSE, na = "")
}
clean_list <- function(x) {
  values <- trimws(as.character(unlist(x, use.names = FALSE)))
  unique(values[nzchar(values)])
}
field <- function(rows, key) vapply(rows, function(x) x[[key]], character(1))
collapse <- function(values) paste(unlist(values), collapse = "; ")

# 1. Load a fixed snapshot so another analyst can repeat the analysis offline.
snapshot <- read_json("snapshot_2026-09-04.json")
edits <- read_json("author_aliases.json")$corrections
mapping <- read.csv("input/classification.csv", colClasses = "character")
stopifnot(!anyDuplicated(mapping$type))
class_order <- unique(mapping$class)
roster <- clean_list(snapshot$meta$roster)
updates <- read_json("updates.json")
stopifnot(identical(snapshot$meta$pulled, updates$base_date),
          length(snapshot$works) == 317L, !anyDuplicated(field(updates$works, "id")))
replaced <- c(clean_list(updates$removed), field(updates$works, "id"))
works <- c(Filter(function(w) !(w$id %in% replaced), snapshot$works), updates$works)
# Sort first by posting date and then place a brief ahead of a same-day appendix.
ordering <- order(-as.numeric(as.Date(field(works,"date"))),
                  grepl("^technical appendix", field(works,"title"), ignore.case=TRUE),
                  -as.numeric(field(works,"id")))
works <- works[ordering]
ids <- field(works, "id")
dates <- field(works, "date")
urls <- field(works, "url")
stopifnot(length(ids) == updates$total, all(nzchar(ids)), !anyDuplicated(ids),
          all(grepl("^https?://", urls)), !anyDuplicated(urls),
          all(nzchar(trimws(field(works, "title")))), length(roster) == 22L,
          all(format(as.Date(dates, "%Y-%m-%d"), "%Y-%m-%d") == dates),
          all(substr(dates, 1, 4) == field(works, "year")))

# 2. Keep the source byline. Apply only entry-specific corrections supported by it.
changes <- list()
for (i in seq_along(works)) {
  w <- works[[i]]
  authors <- clean_list(w$authors)
  for (edit in edits) {
    if (!(w$id %in% replaced) && w$id %in% unlist(edit$entry_ids)) {
      stopifnot(edit$legacy_name %in% authors,
                grepl(edit$display_name, w$byline, fixed = TRUE))
      authors[authors == edit$legacy_name] <- edit$display_name
      changes[[length(changes) + 1L]] <- data.frame(
        id = w$id, before = edit$legacy_name, after = edit$display_name, reason = edit$reason)
    }
  }
  authors <- unique(authors)
  types <- clean_list(w$types)
  if (any(!types %in% mapping$type)) stop("Unmapped publication type in ", w$id)
  classes <- mapping$class[match(types, mapping$type)]
  w$authors <- as.list(authors)
  w$nwea <- as.list(intersect(authors, roster))
  w$types <- as.list(types)
  w$cls <- as.list(class_order[class_order %in% classes])
  w$themes <- as.list(clean_list(w$themes))
  works[[i]] <- w
}
stopifnot(length(changes) == 3L)
records <- do.call(rbind, lapply(works, function(w) {
  data.frame(ID = w$id, Posted = w$date, Title = w$title, Byline = w$byline,
             Contributors = collapse(w$authors), Classes = collapse(w$cls),
             Themes = collapse(w$themes), URL = w$url, PDF = w$pdf)
}))

# 3. A pair is unordered. A three-name byline contributes three pairs.
# Cross-products yield counts. Record memberships allow drill-down in the explorer.
credits <- lapply(works, function(w) clean_list(w$authors))
names_all <- sort(unique(unlist(credits)))
incidence <- vapply(names_all, function(name) {
  vapply(credits, function(x) name %in% x, logical(1))
}, logical(length(works)))
shared <- crossprod(incidence)
people <- data.frame(Name = names_all, Records = diag(shared), Partners = rowSums(shared > 0) - 1,
                     OnRoster = names_all %in% roster, row.names = NULL)
ij <- which(upper.tri(shared) & shared > 0, arr.ind = TRUE)
pairs <- data.frame(A = names_all[ij[,1]], B = names_all[ij[,2]], Shared = shared[ij])
pairs <- pairs[order(-pairs$Shared, pairs$A, pairs$B), ]
edges <- subset(pairs, Shared >= 3)
nodes <- sort(unique(c(edges$A, edges$B)))
node_index <- lapply(names_all, function(name) {
  list(id = name, roster = name %in% roster, record_ids = as.list(ids[incidence[,name]]))
})
pair_index <- lapply(seq_len(nrow(pairs)), function(i) {
  a <- pairs$A[i]
  b <- pairs$B[i]
  members <- ids[incidence[,a] & incidence[,b]]
  stopifnot(length(members) == pairs$Shared[i])
  list(source = a, target = b, record_ids = as.list(members))
})

# 4. Reconcile entry, contributor and pair totals before writing the outputs.
stopifnot(sum(people$Records) == sum(lengths(credits)),
          sum(pairs$Shared) == sum(choose(lengths(credits), 2)),
          nrow(people) == length(names_all), nrow(pairs) == length(pair_index))
# The native extract uses supplied coordinates for the linked subset in this edition.
source("src/geometry.R", encoding = "UTF-8")
marks <- tableau_geometry(edges, people, nodes)
payload <- list(meta = list(pulled = updates$checked, roster = as.list(roster),
                            classOrder = as.list(class_order)),
                works = works, index = list(nodes = node_index, links = pair_index))
source("src/analysis.R", encoding = "UTF-8")
save_table(records, "records.csv")
save_table(do.call(rbind, changes), "corrections.csv")
save_table(people, "contributors.csv")
save_table(pairs, "pairs.csv")
save_table(marks, "marks.csv")

jsonlite::write_json(payload, "output/explorer.json", auto_unbox = TRUE, digits = NA)
audit <- data.frame(
  Metric = c("Library entries", "Entries without named credits", "Contributor labels",
             "Entries with shared credits", "Connections", "Mapped authors", "Distinct topics",
             "Topic assignments", "Revised or new records", "Byline corrections"),
  Count = c(nrow(records), sum(n_names == 0), nrow(people), sum(multi), nrow(pairs),
            length(unique(c(pairs$A, pairs$B))), nrow(topics), nrow(theme_rows),
            length(updates$works), length(changes)))
save_table(audit, "audit.csv")
print(audit, row.names = FALSE)

source("src/tableau.R", encoding = "UTF-8")
