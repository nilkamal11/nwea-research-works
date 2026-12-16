# Tableau draws each ordered sequence of vertices as one polygon.
# The coordinates are fixed for this snapshot. Position carries no statistical meaning.
tableau_geometry <- function(edges, people, nodes) {
  layout <- read.csv("input/positions.csv", fileEncoding = "UTF-8")
  stopifnot(!anyDuplicated(layout$Name), setequal(layout$Name, nodes))
  layout <- layout[match(nodes, layout$Name), ]
  xy <- cbind(layout$X, 460 - layout$Top)
  records <- people$Records[match(nodes, people$Name)]
  a <- match(edges$A, nodes)
  b <- match(edges$B, nodes)
  degree <- tabulate(c(a, b), nbins = length(nodes))
  stopifnot(sum(degree) == 2 * nrow(edges))

  polygon <- function(label, kind, x, y) {
    data.frame(Label = label, Kind = kind, Point = seq_along(x), X = x, Y = y)
  }
  radii <- 4.4 + 1.64 * sqrt(records)
  # Stop each link just before the two circles, keeping them separate hover targets.
  links <- lapply(seq_len(nrow(edges)), function(k) {
    start <- xy[a[k], ]
    end <- xy[b[k], ]
    vector <- end - start
    distance <- sqrt(sum(vector^2))
    stopifnot(distance > radii[a[k]] + radii[b[k]] + 2)
    direction <- vector / distance
    start <- start + (radii[a[k]] + 1) * direction
    end <- end - (radii[b[k]] + 1) * direction
    count <- edges$Shared[k]
    offset <- c(-direction[2], direction[1]) * (0.49 + 0.093 * count)
    corners <- rbind(start + offset, end + offset, end - offset, start - offset)
    polygon(paste(edges$A[k], "/", edges$B[k], "-", count, "shared records"),
            if (count >= 10) "Frequent" else "Connection", corners[, 1], corners[, 2])
  })

  colors <- ifelse(degree == max(degree), "Focus", ifelse(degree >= 5, "Core", "Partner"))
  circles <- lapply(seq_along(nodes), function(k) {
    angle <- 2 * pi * (1:48) / 48
    label <- sprintf("%s - %d records / %d recurring %s", nodes[k], records[k], degree[k],
                     if (degree[k] == 1) "partner" else "partners")
    polygon(label, colors[k], xy[k, 1] + radii[k] * cos(angle), xy[k, 2] + radii[k] * sin(angle))
  })

  marks <- do.call(rbind, c(links, circles))
  stopifnot(all(is.finite(marks$X)), all(is.finite(marks$Y)),
            !anyDuplicated(marks[c("Label", "Point")]))
  marks
}
