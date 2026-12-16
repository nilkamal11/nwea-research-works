# Optional R translation of scripts/refresh_library.py and scripts/collect_sources.py.
# This file defines functions. Rscript refresh.R --collect is the network entry point.
# Inputs are public metadata. No API key, user session or PDF download is required.
endpoint <- "https://www.nwea.org/wp-json/wp/v2/publications"
agent <- "NWEAResearchWorks/1.0 (public research metadata)"

tidy <- function(x) trimws(gsub("[[:space:]\u00a0]+", " ", x))
plain <- function(s) {
  # Decode entities and drop formatting without evaluating the page.
  doc <- xml2::read_html(paste0("<body><p>", s, "</p></body>"),
                         encoding = "UTF-8", options = c("RECOVER","NONET","NOERROR"))
  tidy(rvest::html_text(rvest::html_element(doc,"body")))
}
check_url <- function(url) {
  if (length(url) != 1L || is.na(url) || !startsWith(url,"https://www.nwea.org/"))
    stop("Unexpected source URL")
  if (!isTRUE(unname(robotstxt::paths_allowed(paths=url, bot=agent))[1L]))
    stop("Source policy unavailable or path disallowed: ", url)
}

# Save each response before parsing. A failed attempt leaves its own evidence.
fetch <- function(req, dest) {
  check_url(req$url)
  Sys.sleep(0.65)
  resp <- req |>
    httr2::req_user_agent(agent) |>
    httr2::req_options(followlocation=FALSE) |>
    httr2::req_timeout(25) |>
    httr2::req_retry(max_tries=3, retry_on_failure=TRUE,
      is_transient=function(x) httr2::resp_status(x) %in% c(429,500,502,503,504)) |>
    httr2::req_perform()
  if (httr2::resp_status(resp) != 200L) stop("Unexpected response for ", req$url)
  writeBin(httr2::resp_body_raw(resp), dest)
  jsonlite::write_json(list(url=req$url, retrieved=format(Sys.time(), tz="UTC", usetz=TRUE),
    status=httr2::resp_status(resp), file=basename(dest), md5=unname(tools::md5sum(dest)),
    total=httr2::resp_header(resp,"x-wp-total")), paste0(dest, ".receipt.json"),
    pretty=TRUE, auto_unbox=TRUE, null="null")
  resp
}

get_index <- function(raw_dir) {
  rows <- list()
  total <- NULL
  page <- 1L
  repeat {
    request <- httr2::request(endpoint) |>
      httr2::req_url_query(per_page=100, page=page, orderby="date", order="desc",
        "_embed"="wp:term", "_fields"="id,date,link,title,modified,_links,_embedded")
    dest <- file.path(raw_dir, sprintf("index-%03d.json", page))
    response <- fetch(request, dest)
    n <- as.integer(httr2::resp_header(response, "x-wp-total"))
    batch <- jsonlite::read_json(dest, simplifyVector=FALSE)
    if (length(n)!=1L || is.na(n) || n<1L || !length(batch) ||
        (!is.null(total) && total!=n)) stop("Incomplete or changing index on page ", page)
    rows <- c(rows, batch)
    total <- n
    if (length(rows) >= total) break
    page <- page + 1L
  }
  keys <- vapply(rows, function(r) as.character(r$id), character(1))
  stopifnot(length(keys)==total, !anyDuplicated(keys), all(grepl("^[0-9]+$",keys)))
  rows
}

page_metadata <- function(row, raw_dir) {
  path <- file.path(raw_dir, paste0("entry-", row$id, ".html"))
  fetch(httr2::request(row$link), path)
  doc <- xml2::read_html(path,encoding="UTF-8",options=c("RECOVER","NONET","NOERROR"))
  p <- rvest::html_element(doc, "p.authors")
  if (inherits(p,"xml_missing")) {
    if (!length(rvest::html_elements(doc, "[class*='publication-type']")))
      stop("Check source layout for publication ", row$id)
    byline <- ""
    names <- character()
  } else {
    byline <- sub("^By\\s*:\\s*", "", tidy(rvest::html_text(p)), ignore.case=TRUE)
    labels <- rvest::html_elements(p, "a[title], span[title]") |>
      rvest::html_attr("title") |> tidy()
    names <- unique(labels[nzchar(labels)])
    compact <- function(s) gsub("[[:space:]]+", "", s)
    if (compact(byline) != compact(paste(names, collapse=", ")))
      stop("Review the byline for ",row$id," before importing this record")
  }
  href <- rvest::html_attr(rvest::html_elements(doc,"a[href]"),"href")
  urls <- unique(xml2::url_absolute(href, row$link))
  files <- urls[startsWith(urls,"https://www.nwea.org/uploads/") &
                 grepl("\\.pdf([?#].*)?$",urls,ignore.case=TRUE)]
  list(byline=byline, authors=names, pdf=if (length(files)==1L) files[[1]] else "")
}

normalize_entry <- function(row, page, roster, mapping) {
  groups <- row[["_embedded"]][["wp:term"]]
  if (is.null(groups)) stop("Missing taxonomy block for ",row$id)
  terms <- do.call(c, unname(groups))
  field <- function(key) {
    matches <- Filter(function(t) identical(t$taxonomy,key), terms)
    unique(vapply(matches,function(t) plain(t$name),character(1),USE.NAMES=FALSE))
  }
  types <- field("publication_type")
  if (!length(types)) types <- "(untyped)"
  if (!all(types %in% mapping$type))
    stop("Review new type for ",row$id,": ",paste(setdiff(types,mapping$type),collapse=", "))
  classes <- unique(mapping$class[mapping$type %in% types])
  date <- substr(row$date,1L,10L)
  list(id=as.character(row$id), url=row$link, title=plain(row$title$rendered),
       date=date, year=substr(date,1L,4L), type=paste(types,collapse="; "),
       types=as.list(types), cls=as.list(classes), themes=as.list(field("research_theme")),
       product=paste(field("research_product"),collapse="; "),
       center=paste(field("research_center"),collapse="; "),
       authors=as.list(page$authors), nwea=as.list(intersect(page$authors,roster)),
       byline=page$byline, editors=FALSE, pdf=page$pdf)
}

collect_changes <- function(base, mapping, raw_dir) {
  rows <- get_index(raw_dir)
  key <- function(x) as.character(x$id)
  previous <- setNames(base$works, vapply(base$works,key,character(1)))
  ids <- vapply(rows,key,character(1))
  removed <- setdiff(names(previous),ids)
  if (length(removed) > max(3L,floor(length(previous)/20))) {
    writeLines(removed, file.path(raw_dir,"missing-ids.txt"))
    stop("Unexpected drop in coverage. Review missing IDs.")
  }
  changed <- Filter(function(row) {
    old <- previous[[key(row)]]
    is.null(old) || substr(row$modified,1,10) >= base$meta$pulled ||
      old$date != substr(row$date,1,10) || old$url != row$link
  }, rows)
  entries <- lapply(changed, function(row) {
    page <- page_metadata(row, raw_dir)
    normalize_entry(row, page, unlist(base$meta$roster), mapping)
  })
  list(base_date=base$meta$pulled, checked=format(Sys.time(),"%Y-%m-%d",tz="UTC"),
       total=length(rows), removed=as.list(removed), works=unname(entries))
}
