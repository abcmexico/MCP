mcp_bridge_dir <- Sys.getenv("MCP_R_LOCAL_BRIDGE_DIR")
mcp_bridge_request_dir <- file.path(mcp_bridge_dir, "requests")
mcp_bridge_state_file <- file.path(mcp_bridge_dir, "bridge-state.json")
mcp_bridge_token <- Sys.getenv("MCP_R_LOCAL_BRIDGE_TOKEN")
mcp_bridge_id <- Sys.getenv("MCP_R_LOCAL_BRIDGE_ID")
dir.create(mcp_bridge_request_dir, recursive = TRUE, showWarnings = FALSE)

mcp_bridge_state <- function(status = "starting", details = list()) {
  if (!requireNamespace("jsonlite", quietly = TRUE)) return(invisible(FALSE))
  mcp_path_value <- function(value) {
    if (!nzchar(value)) return("")
    normalizePath(value, winslash = "\\", mustWork = FALSE)
  }
  payload <- c(list(
    status = status,
    bridge_id = mcp_bridge_id,
    pid = Sys.getpid(),
    r_version = as.character(getRversion()),
    r_home = mcp_path_value(R.home()),
    rscript_executable = mcp_path_value(Sys.which("Rscript")),
    quarto_executable = mcp_path_value(Sys.which("quarto")),
    quarto_r = mcp_path_value(Sys.getenv("QUARTO_R")),
    quarto_julia = mcp_path_value(Sys.getenv("QUARTO_JULIA")),
    julia_on_path = mcp_path_value(Sys.which("julia")),
    updated_at = format(Sys.time(), tz = "UTC", usetz = TRUE)
  ), details)
  try(jsonlite::write_json(payload, mcp_bridge_state_file, auto_unbox = TRUE, pretty = TRUE), silent = TRUE)
  invisible(TRUE)
}

mcp_bridge_poll <- function() {
  tryCatch({
    mcp_bridge_state("ready")
    request_files <- list.files(mcp_bridge_request_dir, pattern = "\\.json$", full.names = TRUE)
    if (length(request_files) > 0) {
      request_file <- request_files[[1]]
      request <- jsonlite::read_json(request_file, simplifyVector = FALSE)
      unlink(request_file)
      last_id <- if (is.null(request$id)) NA_character_ else request$id
      request_token <- if (is.null(request$token)) "" else as.character(request$token)[[1]]
      request_bridge_id <- if (is.null(request$bridge_id)) "" else as.character(request$bridge_id)[[1]]
      authorized <- nzchar(mcp_bridge_token) && nzchar(mcp_bridge_id) && identical(request_token, mcp_bridge_token) && identical(request_bridge_id, mcp_bridge_id)
      if (!authorized) {
        mcp_bridge_state("rejected", list(last_request_id = last_id, reason = "invalid_bridge_token"))
      } else {
        mcp_bridge_state("command_received", list(last_request_id = last_id, last_marker = request$marker))
        if (!is.null(request$code) && nzchar(request$code)) {
          rstudioapi::sendToConsole(request$code, execute = TRUE, echo = TRUE, focus = TRUE)
        }
      }
    }
  }, error = function(e) {
    mcp_bridge_state("error", list(error = conditionMessage(e)))
  })
  later::later(mcp_bridge_poll, delay = 0.5)
}

mcp_bridge_start <- function() {
  required <- c("later", "rstudioapi", "jsonlite")
  if (!all(vapply(required, requireNamespace, logical(1), quietly = TRUE))) {
    mcp_bridge_state("missing_dependency")
    return(invisible(FALSE))
  }
  if (!rstudioapi::isAvailable()) {
    mcp_bridge_state("waiting_for_rstudio")
    later::later(mcp_bridge_start, delay = 1)
    return(invisible(FALSE))
  }
  if (isTRUE(getOption("mcp_r_local.bridge_started", FALSE))) return(invisible(TRUE))
  options(mcp_r_local.bridge_started = TRUE)
  mcp_bridge_state("ready")
  later::later(mcp_bridge_poll, delay = 0.1)
  invisible(TRUE)
}

if (requireNamespace("later", quietly = TRUE)) {
  try(setHook("rstudio.sessionInit", function(newSession) {
    if (isTRUE(newSession)) later::later(mcp_bridge_start, delay = 1)
  }, action = "append"), silent = TRUE)
  later::later(mcp_bridge_start, delay = 1)
} else {
  mcp_bridge_state("missing_dependency")
}
