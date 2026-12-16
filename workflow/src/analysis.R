# Additional Tableau tables for this fixed release. Run from build.R.
# Keep record, pair, and topic grains separate. A large byline should not
# accidentally multiply a count of publications, or a count of topics.
years <- sort(unique(substr(records$Posted, 1, 4)))
n_names <- lengths(credits)
records$Names <- n_names
records$PairCredits <- choose(n_names, 2L)
records$CreditStatus <- ifelse(n_names == 0, "No named credit",
                               ifelse(n_names == 1, "One name", "Multiple names"))
no_names <- subset(records, Names == 0, select = c(ID, Posted, Title, Byline, URL))
credit_rows <- do.call(rbind, lapply(which(n_names > 0), function(i) {
  data.frame(ID = ids[i], Name = credits[[i]], Year = substr(dates[i], 1, 4),
             InRoster = credits[[i]] %in% roster)
}))
# Enumerate pairs independently of the incidence matrix in build.R.
# Each multi-name record contributes exactly one unit of fractional weight.
members <- do.call(rbind, lapply(which(n_names > 1), function(i) {
  comb <- combn(sort(credits[[i]]), 2L)
  data.frame(ID = ids[i], Year = substr(dates[i], 1, 4),
             A = comb[1, ], B = comb[2, ], Team = n_names[i],
             Weight = 1 / ncol(comb))
}))
key <- function(a, b) paste(a, b, sep = " | ")
members$Pair <- key(members$A, members$B)
pair_key <- key(pairs$A, pairs$B)
ix <- match(members$Pair, pair_key)
multi <- n_names > 1
stopifnot(!anyNA(ix), !anyDuplicated(members[c("ID", "A", "B")]),
          !anyDuplicated(credit_rows[c("ID", "Name")]),
          nrow(credit_rows) == sum(n_names),
          all(tabulate(ix, nbins = nrow(pairs)) == pairs$Shared),
          all(tabulate(match(members$ID, ids), nbins = length(ids)) == records$PairCredits),
          all(abs(tapply(members$Weight, members$ID, sum) - 1) < 1e-10))
# One row per distinct record and source-assigned theme. Never apportion
# a record across its tags. The question is which subjects occur on its page.
theme_rows <- do.call(rbind, lapply(seq_along(works), function(i) {
  topics <- clean_list(works[[i]]$themes)
  if (length(topics)) data.frame(ID = ids[i], Theme = topics)
}))
stopifnot(!anyDuplicated(theme_rows), nrow(theme_rows) == sum(vapply(works, function(w) length(w$themes), integer(1))))
topics <- as.data.frame(table(theme_rows$Theme), stringsAsFactors = FALSE)
names(topics) <- c("Topic","Publications")
topics <- topics[order(-topics$Publications, topics$Topic), ]
records$Type <- vapply(works, function(w) collapse(w$types), character(1))
save_table(topics, "topics.csv")
save_table(theme_rows, "record_themes.csv")
save_table(credit_rows, "record_contributors.csv")
save_table(members, "pair_entries.csv")
save_table(no_names, "missing_credits.csv")
save_table(head(records[c("Posted","Type","Title","Byline","Themes","URL")], 20), "latest.csv")
