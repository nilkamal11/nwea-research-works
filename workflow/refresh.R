# NWEA Research Works | Nilkamal Shah
# Rebuild saved data with build.R. This optional R driver adds acquisition and audit files.
# Rscript refresh.R                 replay the saved edition, without network access
# Rscript refresh.R --workbook      also call the existing Python Hyper packager
# Rscript refresh.R --collect       request current metadata into a separate run directory
args <- commandArgs(trailingOnly=TRUE)
if (length(args)>1L || !all(args %in% c("--collect","--workbook")))
  stop("Use no option, --collect or --workbook.")
live <- "--collect" %in% args
deps <- c("jsonlite",if (live) c("httr2","robotstxt","rvest","xml2"))
missing <- deps[!vapply(deps,requireNamespace,quietly=TRUE,FUN.VALUE=logical(1))]
if (length(missing)) stop("Install packages: ",paste(missing,collapse=", "))
root <- normalizePath(".",mustWork=TRUE)
source("src/changes.R",encoding="UTF-8")

# The saved input remains immutable. Capture field and relationship changes before
# checking whether the fixed network layout still fits the new set of contributors.
collect_release <- function() {
  source("src/collect.R",local=TRUE,encoding="UTF-8")
  dir.create("runs",showWarnings=FALSE)
  stage <- tempfile(paste0(format(Sys.time(),"%Y%m%dT%H%M%S",tz="UTC"),"-"),"runs")
  stopifnot(dir.create(stage))
  stage <- normalizePath(stage)
  message("New collection: ", stage)
  for (folder in c("input","raw","src","output")) stopifnot(dir.create(file.path(stage,folder)))
  writeLines("Collecting", file.path(stage,"STATUS.txt"))
  on.exit(setwd(root), add=TRUE)
  tryCatch({
    source_files <- c("input/snapshot_2026-09-04.json","input/classification.csv",
                      "input/positions.csv","input/author_aliases.json","build.R",
                      "src/analysis.R","src/tableau.R","src/geometry.R")
    for (f in source_files) stopifnot(file.copy(f,file.path(stage,f)))
    base <- jsonlite::read_json("input/snapshot_2026-09-04.json",simplifyVector=FALSE)
    map <- read.csv("input/classification.csv",colClasses="character")
    stopifnot(!anyDuplicated(map$type))
    delta <- collect_changes(base,map,file.path(stage,"raw"))
    jsonlite::write_json(delta,file.path(stage,"input","updates.json"),
                         auto_unbox=TRUE,pretty=TRUE,na="null")
    write_history(base,delta,file.path(stage,"output"))
    # Run the existing analysis against only the candidate inputs. Its fixed-layout
    # and correction checks stop a changed edition that requires editorial review.
    setwd(stage)
    source("build.R", encoding="UTF-8", local=globalenv())
    writeLines("Candidate tables built. Review changes, map positions and workbook labels before publishing.",
               file.path(stage,"STATUS.txt"))
  },error=function(e) {
    writeLines(c("Review required. Do not publish partial outputs.",conditionMessage(e)),
               file.path(stage,"STATUS.txt"))
    stop(conditionMessage(e),call.=FALSE)
  })
}

if (live) {
  collect_release()
} else {
  source("build.R",encoding="UTF-8")
  write_history(snapshot,updates,"output")
  if ("--workbook" %in% args) {
    python <- Sys.getenv("PYTHON",unset="python")
    code <- system2(python,c("-B","src/package_tableau.py"))
    if (code != 0L) stop("Hyper packaging failed. Check Python and tableauhyperapi.")
  }
}
