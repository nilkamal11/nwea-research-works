# One entry per source ID, with the fields and co-credits affected by a refresh.
# Distinguish a page that was checked again from a change in its saved content.
write_history <- function(base, delta, path) {
  index <- function(x) {
    ids <- vapply(x, function(z) as.character(z$id), character(1))
    stopifnot(!anyDuplicated(ids))
    setNames(x,ids)
  }
  old <- index(base$works)
  incoming <- index(delta$works)
  removed <- as.character(unlist(delta$removed))
  stopifnot(all(removed %in% names(old)), !length(intersect(removed,names(incoming))))
  keys <- union(names(incoming),removed)
  values <- function(x) sort(unique(trimws(as.character(unlist(x,use.names=FALSE)))))
  links <- function(work) {
    people <- values(work$authors)
    if (length(people)<2L) return(character())
    combn(people,2L,function(x) paste(x,collapse=" | "))
  }
  getv <- function(w,k) if (is.null(w[[k]])) "" else paste(unlist(w[[k]]),collapse="; ")
  log <- data.frame(ID=character(),Action=character(),Fields=character(),
                    OldByline=character(),NewByline=character(),
                    OldPairs=integer(),NewPairs=integer(),Added=integer(),Removed=integer())
  edges <- data.frame(ID=character(),Action=character(),Pair=character())
  fields <- c("title","date","url","types","themes","authors","byline","product","center","pdf")
  for (id in keys) {
    a <- old[[id]]
    b <- incoming[[id]]
    changed <- fields[vapply(fields,function(k) !identical(getv(a,k),getv(b,k)),logical(1))]
    status <- if (is.null(a)) "new" else if (is.null(b)) "removed" else
      if (length(changed)) "revised" else "rechecked"
    before <- links(a)
    after <- links(b)
    added <- setdiff(after,before)
    removed_links <- setdiff(before,after)
    log <- rbind(log,data.frame(ID=id,Action=status,Fields=paste(changed,collapse=", "),
          OldByline=getv(a,"byline"),NewByline=getv(b,"byline"),
          OldPairs=length(before),NewPairs=length(after),
          Added=length(added),Removed=length(removed_links)))
    if (length(added)) edges <- rbind(edges,data.frame(ID=id,Action="added",Pair=added))
    if (length(removed_links)) edges <- rbind(edges,data.frame(ID=id,Action="removed",Pair=removed_links))
  }
  stopifnot(length(old)+sum(log$Action=="new")-sum(log$Action=="removed")==delta$total,
            all(log$OldPairs+log$Added-log$Removed==log$NewPairs))
  write.csv(log,file.path(path,"revisions.csv"),row.names=FALSE,fileEncoding="UTF-8")
  write.csv(edges,file.path(path,"pair_changes.csv"),row.names=FALSE,fileEncoding="UTF-8")
  invisible(log)
}
