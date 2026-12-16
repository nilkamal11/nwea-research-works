# Native Tableau uses distinct entry IDs across the topic, name and type dimensions.
# Retain every record, even if a source field is missing.
compact <- function(text, n = 108L) {
  if (nchar(text) <= n) text else paste0(substr(text, 1L, n - 1L), "…")
}
label_or <- function(x, other) if (length(x) > 0 && nzchar(x[1L])) x else other
short_type <- c("Journal article"="Journal", "Presentation paper"="Conf.",
               "Working paper"="Working", "Research brief"="Brief", "Research report"="Report",
               "White paper"="White", "Policy brief"="Policy", "Technical brief"="T. brief",
               "Technical report"="Tech.", "Presentation"="Talk", "Data visualization"="Visual",
               "Trends snapshot"="Trends", "Blog article"="Blog", "Book"="Book", "Guide"="Guide",
               "(untyped)"="Other")
catalog <- do.call(rbind, lapply(seq_along(works), function(i) {
  w <- works[[i]]
  types <- clean_list(w$types)
  grid <- expand.grid(
    Topic=label_or(clean_list(w$themes), "Untagged"),
    Author=label_or(clean_list(w$authors),"Uncredited"),
    Type=types, stringsAsFactors=FALSE)
  grid$Format <- unname(short_type[grid$Type])
  grid$Class <- mapping$class[match(grid$Type, mapping$type)]
  grid$ID <- w$id
  grid$Year <- w$year
  grid$Posted <- w$date
  grid$Title <- w$title
  grid$Publication <- compact(w$title)
  grid$Byline <- label_or(w$byline, "No named credit")
  grid$Subjects <- label_or(collapse(w$themes), "No topic supplied")
  grid$Source <- paste(collapse(w$types), "↗")
  grid$URL <- w$url
  grid$Product <- label_or(w$product,"Unspecified")
  grid$PDF <- if (nzchar(w$pdf)) "Available" else "No PDF"
  grid$Credit <- if (length(w$authors)) "Named" else "Uncredited"
  grid$Team <- if (length(w$nwea)) "Includes team" else "Other work"
  grid$Roster <- ifelse(grid$Author %in% roster, "RPP team", "Other")
  grid$Named <- if (length(w$authors)) "Yes" else "No"
  grid
}))
# Preserve separate versions when the library assigns the same title and date.
names_by_id <- unique(catalog[c("ID","Posted","Publication","Source")])
key <- paste(names_by_id$Posted, names_by_id$Publication)
repeat_title <- duplicated(key) | duplicated(key,fromLast=TRUE)
for (i in which(repeat_title)) {
  same <- which(key==key[i])
  suffix <- if (anyDuplicated(names_by_id$Source[same])) paste("record",names_by_id$ID[i]) else
    sub(" ↗$","",names_by_id$Source[i])
  catalog$Publication[catalog$ID==names_by_id$ID[i]] <-
    paste(compact(names_by_id$Publication[i],70L),"·",suffix)
}
stopifnot(nrow(unique(catalog[c("Posted","Publication")]))==length(ids))
stopifnot(!anyNA(catalog),setequal(catalog$ID,ids),
          !anyDuplicated(catalog[c("ID","Topic","Author","Type")]),
          nrow(unique(catalog[c("ID","Author")])) == nrow(credit_rows) + sum(n_names==0),
          nrow(unique(catalog[c("ID","Topic")])) == nrow(theme_rows) + sum(!ids %in% theme_rows$ID))
save_table(catalog, "catalog.csv")

# Keep the search by either author independent of the publication catalog.
# A pair can be found from either end, so the Tableau measure counts distinct IDs.
pair_info <- unique(catalog[c("ID","Topic","Type","Publication","Posted","Title",
                              "Source","URL","Subjects","Byline","Year")])
bridge <- data.frame(ID=members$ID,
                     Pair=paste(members$A, members$B, sep="  +  "),
                     Group=ifelse(members$A %in% roster & members$B %in% roster,
                                  "Both on original team", "Other pairs"))
lookup <- rbind(data.frame(bridge,Researcher=members$A),
                data.frame(bridge,Researcher=members$B))
shared_work <- merge(lookup, pair_info, by="ID", sort=FALSE)
stopifnot(length(unique(shared_work$Pair)) == nrow(pairs),
          nrow(unique(shared_work[c("Pair","ID")])) == nrow(members),
          length(unique(shared_work$ID))==sum(n_names>1),
          !anyDuplicated(shared_work[c("Pair","ID","Researcher","Topic","Type")]))
save_table(shared_work, "shared_work.csv")
