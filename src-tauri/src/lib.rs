use std::collections::HashMap;
use std::net::TcpListener;
use std::io::{Read, Write};
use std::sync::{Arc, Mutex, Condvar};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::time::Instant;
use tauri::{AppHandle, Emitter, Manager};

// ── Constants ────────────────────────────────────────────────────────────────

/// Maximum allowed HTTP body size: 20 MB (EDGE-03)
const MAX_BODY_SIZE: usize = 20 * 1024 * 1024;
/// Maximum header section size: prevents header-flood attacks
const MAX_HEADER_SIZE: usize = 16 * 1024;
/// Maximum concurrent handler threads (BUG-01)
const MAX_CONNECTIONS: usize = 32;

/// Validated editor actions (BUG-A8, SEC-A3)
const VALID_ACTIONS: &[&str] = &[
    "undo", "redo", "new_project", "select_node", "set_active_scene",
];

/// Global monotonic counter for collision-safe ID generation (EDGE-A1)
static ID_COUNTER: AtomicU64 = AtomicU64::new(0);

// ── RAII connection guard ────────────────────────────────────────────────────

/// Decrements the active-connection counter when the handler thread exits for
/// any reason (normal return, early return, or panic). (BUG-01)
struct ConnectionGuard(Arc<AtomicUsize>);
impl Drop for ConnectionGuard {
    fn drop(&mut self) {
        // Release ordering: signal to other threads that the slot is free
        self.0.fetch_sub(1, Ordering::Release);
    }
}

// ── Parsed HTTP request ──────────────────────────────────────────────────────

/// A fully parsed HTTP/1.1 request. Body is raw bytes so handlers never need
/// to re-parse from lossy UTF-8. (BUG-A3, EDGE-A5)
struct HttpRequest {
    method:  String,
    path:    String,
    headers: HashMap<String, String>,
    body:    Vec<u8>,
}

// ── Shared application state ─────────────────────────────────────────────────

/// In-memory project JSON + startup readiness signal for the API server.
pub struct ApiState {
    pub project_json: Arc<Mutex<String>>,
    /// Signals when the frontend has pushed the first sync (BUG-A1, RACE-A3)
    pub ready: Arc<(Mutex<bool>, Condvar)>,
}

// ── Tauri command ────────────────────────────────────────────────────────────

/// Called by the React frontend to push the current project JSON into the Rust
/// state. Also signals the startup Condvar so that GET /api/project stops
/// blocking. (BUG-A1, RACE-A3)
#[tauri::command]
fn sync_project_state(state: tauri::State<'_, ApiState>, project_json: String) {
    if let Ok(mut lock) = state.project_json.lock() {
        *lock = project_json;
    }
    let (lock, cvar) = &*state.ready;
    if let Ok(mut ready) = lock.lock() {
        *ready = true;
        cvar.notify_all();
    }
}

// ── Utility functions ────────────────────────────────────────────────────────

/// Percent-decode a URL path segment. (EDGE-A4)
fn percent_decode(s: &str) -> String {
    let mut result = String::with_capacity(s.len());
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(h), Some(l)) = (hi, lo) {
                result.push(char::from((h * 16 + l) as u8));
                i += 3;
                continue;
            }
        }
        result.push(bytes[i] as char);
        i += 1;
    }
    result
}

/// Validate that an ID is non-empty and contains only safe characters. (SEC-A4)
fn is_valid_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 128
        && s.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '_')
}

/// Check if two path-part slices match the expected pattern.
fn parts_eq(parts: &[String], expected: &[&str]) -> bool {
    parts.len() == expected.len()
        && parts.iter().zip(expected.iter()).all(|(a, b)| a == b)
}

/// Generate a unique short ID using nanoseconds + full monotonic counter.
/// No 16-bit mask — the full counter ensures global uniqueness. (EDGE-A1)
fn generate_id() -> String {
    use std::time::SystemTime;
    let nanos = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    // Relaxed: we only need monotonicity, not cross-thread synchronisation (IMP-A5)
    let counter = ID_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("{:x}{:x}", nanos, counter)
}

/// Build a standard HTTP JSON response. Uses `body.as_bytes().len()` to
/// guarantee correct byte-level Content-Length even if body contains
/// multi-byte UTF-8. (EDGE-A2)
fn json_response(cors: &str, status: &str, body: &str) -> String {
    format!(
        "HTTP/1.1 {}\r\n{}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        status,
        cors,
        body.as_bytes().len(),
        body
    )
}

/// Parse a complete HTTP/1.1 request from a TCP stream.
///
/// Key correctness properties:
/// - Loops until the full `\r\n\r\n` header boundary is accumulated,
///   so large headers spread over multiple TCP segments are handled. (BUG-A10)
/// - Uses `splitn(2, ':')` to parse header values, handling colons in
///   values correctly. (EDGE-A12)
/// - No `\n\n` fallback — CRLF only, preventing double-newlines in
///   JSON dialogue text from being misidentified as the boundary. (EDGE-A9)
/// - Returns body as `Vec<u8>` — handlers never need to re-parse from
///   lossy UTF-8. (BUG-A3, EDGE-A5)
fn parse_http_request(stream: &mut std::net::TcpStream) -> Result<HttpRequest, std::io::Error> {
    let mut buf: Vec<u8> = Vec::new();
    let mut tmp = [0u8; 4096];
    let header_end: usize;

    // Loop until full header section received (BUG-A10)
    loop {
        let n = stream.read(&mut tmp)?;
        if n == 0 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::UnexpectedEof,
                "Connection closed before headers complete",
            ));
        }
        buf.extend_from_slice(&tmp[..n]);
        if buf.len() > MAX_HEADER_SIZE + MAX_BODY_SIZE {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "Request too large",
            ));
        }
        // Search for CRLF header boundary — no \n\n fallback (EDGE-A9)
        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            header_end = pos + 4;
            break;
        }
        if buf.len() > MAX_HEADER_SIZE {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "Headers too large",
            ));
        }
    }

    // Parse request line + headers from the ASCII header section
    let header_str = String::from_utf8_lossy(&buf[..header_end]);
    let mut lines = header_str.lines();

    let request_line = lines.next().unwrap_or("");
    let mut rl_parts = request_line.split_whitespace();
    let method = rl_parts.next().unwrap_or("").to_string();
    let path   = rl_parts.next().unwrap_or("/").to_string();

    // Build header map with lowercase keys.
    // splitn(2) ensures colons in values are preserved. (EDGE-A12)
    let mut headers = HashMap::new();
    for line in lines {
        if line.is_empty() { break; }
        let mut parts = line.splitn(2, ':');
        if let (Some(k), Some(v)) = (parts.next(), parts.next()) {
            headers.insert(k.trim().to_lowercase(), v.trim().to_string());
        }
    }

    // Parse Content-Length
    let content_length: usize = headers
        .get("content-length")
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);

    // Reject oversized bodies immediately (EDGE-03)
    if content_length > MAX_BODY_SIZE {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            format!(
                "Request body ({} bytes) exceeds maximum of {} bytes",
                content_length, MAX_BODY_SIZE
            ),
        ));
    }

    // Extract bytes already accumulated after the header boundary
    let mut body: Vec<u8> = buf[header_end..].to_vec();

    if content_length > 0 {
        // Read remaining body bytes
        while body.len() < content_length {
            let want = std::cmp::min(content_length - body.len(), 4096);
            let mut chunk = vec![0u8; want];
            let n = stream.read(&mut chunk)?;
            if n == 0 { break; }
            body.extend_from_slice(&chunk[..n]);
        }
        if body.len() > content_length {
            body.truncate(content_length);
        }
    } else {
        body.clear(); // No Content-Length → no body
    }

    Ok(HttpRequest { method, path, headers, body })
}

/// Decode the body bytes as UTF-8 and parse as JSON.
/// No `from_utf8_lossy` — returns None on invalid UTF-8 or invalid JSON.
fn parse_body_json(body: &[u8]) -> Option<serde_json::Value> {
    std::str::from_utf8(body)
        .ok()
        .and_then(|s| serde_json::from_str(s).ok())
}

// ── Atomic read-modify-write ─────────────────────────────────────────────────

/// Acquires the project mutex **once**, calls `f` to mutate the parsed JSON in
/// place, re-serializes, writes back, drops the lock, then emits the update
/// event.  Holding the lock across the full RMW eliminates the TOCTOU window
/// between separate `get_project_value` and `save_project_value` calls. (RACE-A1)
///
/// Returns the final project value on success, or an error string on failure.
/// The event is NOT emitted if the lock acquisition or serialisation fails,
/// ensuring the frontend and backend stay in sync. (BUG-A7)
fn with_project_mut<F>(
    project_json: &Arc<Mutex<String>>,
    handle: &AppHandle,
    f: F,
) -> Result<serde_json::Value, String>
where
    F: FnOnce(&mut serde_json::Value) -> Result<(), String>,
{
    let mut lock = project_json
        .lock()
        .map_err(|e| format!("Mutex poisoned: {}", e))?;

    let mut project: serde_json::Value = serde_json::from_str(&lock)
        .map_err(|e| format!("Invalid project JSON in store: {}", e))?;

    f(&mut project)?;

    let serialized = serde_json::to_string(&project)
        .map_err(|e| format!("Failed to serialise project: {}", e))?;

    *lock = serialized.clone();
    // Explicit drop before emit — release the lock before any I/O (BUG-A7)
    drop(lock);

    let _ = handle.emit("load_project_api", serialized);
    Ok(project)
}

/// Read the current project without mutation (acquires and releases the lock).
fn read_project(project_json: &Arc<Mutex<String>>) -> Option<serde_json::Value> {
    project_json
        .lock()
        .ok()
        .and_then(|l| serde_json::from_str(&l).ok())
}

// ── Resource helpers ─────────────────────────────────────────────────────────

/// Inject missing mandatory fields for each resource type so the frontend
/// never receives an incomplete object. (EDGE-A10, EDGE-A11)
fn inject_defaults(resource: &str, item: &mut serde_json::Value) {
    let obj = match item.as_object_mut() {
        Some(o) => o,
        None => return,
    };
    match resource {
        "characters" => {
            obj.entry("name").or_insert_with(|| serde_json::json!("New Character"));
            obj.entry("portraits").or_insert_with(|| serde_json::json!([]));
            obj.entry("customProperties").or_insert_with(|| serde_json::json!({}));
        }
        "environments" => {
            obj.entry("name").or_insert_with(|| serde_json::json!("New Environment"));
            obj.entry("description").or_insert_with(|| serde_json::json!(""));
            obj.entry("customProperties").or_insert_with(|| serde_json::json!({}));
        }
        "scenes" => {
            obj.entry("name").or_insert_with(|| serde_json::json!("New Scene"));
            obj.entry("color").or_insert_with(|| serde_json::json!("#6366f1"));
        }
        "variables" => {
            obj.entry("name").or_insert_with(|| serde_json::json!("var"));
            obj.entry("type").or_insert_with(|| serde_json::json!("bool"));
            obj.entry("value").or_insert_with(|| serde_json::json!(false));
        }
        _ => {}
    }
}

/// Validate that a node object has all required fields. (BUG-A9)
fn validate_node(item: &serde_json::Value) -> Result<(), String> {
    let obj = item.as_object().ok_or("Node must be a JSON object")?;
    if !obj.get("type").map(|v| v.is_string()).unwrap_or(false) {
        return Err("Node requires a 'type' string field (dialogue|monologue|condition|set|hub|jump)".into());
    }
    if !obj.get("sceneId").map(|v| v.is_string()).unwrap_or(false) {
        return Err("Node requires a 'sceneId' string field".into());
    }
    if !obj.get("x").map(|v| v.is_number()).unwrap_or(false) {
        return Err("Node requires an 'x' number field".into());
    }
    if !obj.get("y").map(|v| v.is_number()).unwrap_or(false) {
        return Err("Node requires a 'y' number field".into());
    }
    Ok(())
}

/// Return the appropriate empty-collection literal for a resource. (EDGE-A3)
fn empty_resource(resource: &str) -> &'static str {
    if resource == "connections" { "[]" } else { "{}" }
}

/// Log a completed request with its status and elapsed time. (IMP-A4)
fn log_req(method: &str, path: &str, status: u16, start: Instant) {
    eprintln!(
        "[ArcSmith API] {} {} -> {} ({}ms)",
        method, path, status,
        start.elapsed().as_millis()
    );
}

// ── API server ───────────────────────────────────────────────────────────────

fn start_api_server(
    app_handle:   AppHandle,
    project_json: Arc<Mutex<String>>,
    ready:        Arc<(Mutex<bool>, Condvar)>,
) {
    std::thread::spawn(move || {
        let listener = match TcpListener::bind("127.0.0.1:14230") {
            Ok(l) => l,
            Err(e) => {
                eprintln!("[ArcSmith API] Failed to bind port 14230: {}", e);
                // Notify frontend so the user sees a warning toast (IMP-A3)
                let _ = app_handle.emit(
                    "api_server_error",
                    format!("ArcSmith API failed to start: {}", e),
                );
                return;
            }
        };
        println!("[ArcSmith API] Listening on http://127.0.0.1:14230");

        // Atomic counter for active handler threads
        let active_connections = Arc::new(AtomicUsize::new(0));

        for stream in listener.incoming() {
            let mut stream = match stream {
                Ok(s) => s,
                Err(_) => continue,
            };

            let project_json = Arc::clone(&project_json);
            let handle       = app_handle.clone();
            let active_conn  = Arc::clone(&active_connections);
            let ready        = Arc::clone(&ready);

            // Atomic check-and-increment — counter never exceeds MAX (RACE-A4)
            // Acquire ordering: pairs with Release in ConnectionGuard::drop
            let accepted = active_conn.fetch_update(
                Ordering::Acquire,
                Ordering::Acquire,
                |n| if n < MAX_CONNECTIONS { Some(n + 1) } else { None },
            );

            if accepted.is_err() {
                let cors = "Access-Control-Allow-Origin: *\r\n";
                let body = r#"{"status":"error","message":"Server busy — too many concurrent connections. Retry shortly."}"#;
                let _ = stream.write_all(json_response(cors, "503 Service Unavailable", body).as_bytes());
                let _ = stream.flush();
                continue;
            }

            std::thread::spawn(move || {
                // Decrement counter on any exit path (BUG-01)
                let _guard = ConnectionGuard(active_conn);
                let start  = Instant::now();

                let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(5)));
                let _ = stream.set_write_timeout(Some(std::time::Duration::from_secs(5)));

                // ── Parse request ─────────────────────────────────────────
                let req = match parse_http_request(&mut stream) {
                    Ok(r) => r,
                    Err(e) if e.kind() == std::io::ErrorKind::InvalidData => {
                        let cors = "Access-Control-Allow-Origin: *\r\n";
                        let msg = if e.to_string().contains("Headers") || e.to_string().contains("large") {
                            r#"{"status":"error","message":"Request headers or body too large"}"#
                        } else {
                            r#"{"status":"error","message":"Request body too large (max 20 MB)"}"#
                        };
                        let _ = stream.write_all(json_response(cors, "413 Content Too Large", msg).as_bytes());
                        let _ = stream.flush();
                        return;
                    }
                    Err(_) => return,
                };

                let method = req.method.as_str();
                let raw_path = req.path.as_str();

                // Decode path segments (EDGE-A4)
                let path_parts: Vec<String> = raw_path
                    .split('/')
                    .filter(|s| !s.is_empty())
                    .map(percent_decode)
                    .collect();

                // CORS strategy (SEC-A2):
                //   GET/OPTIONS → Access-Control-Allow-Origin: *
                //   POST/PATCH/DELETE → Access-Control-Allow-Origin: null
                //   (null blocks cross-origin browser requests; curl/Python/Node are unaffected)
                let get_cors = "Access-Control-Allow-Origin: *\r\n\
                                Access-Control-Allow-Methods: GET, POST, PATCH, DELETE, OPTIONS\r\n\
                                Access-Control-Allow-Headers: Content-Type\r\n";
                let mut_cors = "Access-Control-Allow-Origin: null\r\n\
                                Access-Control-Allow-Methods: GET, POST, PATCH, DELETE, OPTIONS\r\n\
                                Access-Control-Allow-Headers: Content-Type\r\n";

                // ── respond! macro — send response and return from thread ──
                macro_rules! respond {
                    ($cors:expr, $status:literal, $body:expr) => {{
                        let status_num: u16 = $status
                            .split_once(' ')
                            .and_then(|(n, _)| n.parse().ok())
                            .unwrap_or(0);
                        let _ = stream.write_all(
                            json_response($cors, $status, $body).as_bytes()
                        );
                        let _ = stream.flush();
                        log_req(method, raw_path, status_num, start);
                        return;
                    }};
                }

                // ── OPTIONS preflight ─────────────────────────────────────
                if method == "OPTIONS" {
                    let r = format!(
                        "HTTP/1.1 204 No Content\r\n{}Connection: close\r\n\r\n",
                        get_cors
                    );
                    let _ = stream.write_all(r.as_bytes());
                    let _ = stream.flush();
                    log_req(method, raw_path, 204, start);
                    return;
                }

                // Content-Type check helper (EDGE-A6)
                let has_json_ct = req.headers
                    .get("content-type")
                    .map(|v| v.to_lowercase().contains("application/json"))
                    .unwrap_or(false);

                // ── GET /health ───────────────────────────────────────────
                if parts_eq(&path_parts, &["health"]) {
                    if method == "GET" {
                        respond!(get_cors, "200 OK",
                            r#"{"status":"ok","version":"1.0.1","service":"ArcSmith","api":"http://127.0.0.1:14230"}"#
                        );
                    }
                    respond!(get_cors, "405 Method Not Allowed", r#"{"status":"error","message":"Method not allowed"}"#);
                }

                // ── GET /api/schema ───────────────────────────────────────
                if parts_eq(&path_parts, &["api", "schema"]) {
                    if method == "GET" {
                        let schema = serde_json::json!({
                            "version": "1.0.1",
                            "security": "loopback-only (127.0.0.1:14230)",
                            "resources": ["characters","environments","variables","scenes","nodes","connections"],
                            "endpoints": [
                                {"method":"GET",    "path":"/health",               "auth":"none",   "description":"Health check"},
                                {"method":"GET",    "path":"/api/schema",            "auth":"none",   "description":"This document"},
                                {"method":"GET",    "path":"/api/project",           "auth":"none",   "description":"Full project JSON (waits up to 2s for startup sync)"},
                                {"method":"POST",   "path":"/api/project",           "auth":"none",   "description":"Replace entire project. Body: application/json"},
                                {"method":"GET",    "path":"/api/actions",           "auth":"none",   "description":"List valid editor actions"},
                                {"method":"POST",   "path":"/api/actions",           "auth":"none",   "description":"Trigger editor action. Body: {\"action\":\"undo\"}"},
                                {"method":"GET",    "path":"/api/{resource}",        "auth":"none",   "description":"List all items of a resource type"},
                                {"method":"POST",   "path":"/api/{resource}",        "auth":"none",   "description":"Create/upsert item. Body: application/json"},
                                {"method":"GET",    "path":"/api/{resource}/{id}",   "auth":"none",   "description":"Fetch single item by ID"},
                                {"method":"PATCH",  "path":"/api/{resource}/{id}",   "auth":"none",   "description":"Partial-update item (merges fields). Body: application/json"},
                                {"method":"DELETE", "path":"/api/{resource}/{id}",   "auth":"none",   "description":"Delete item by ID (with cascade cleanup)"}
                            ]
                        });
                        let body = serde_json::to_string(&schema).unwrap_or_default();
                        respond!(get_cors, "200 OK", &body);
                    }
                    respond!(get_cors, "405 Method Not Allowed", r#"{"status":"error","message":"Method not allowed"}"#);
                }

                // ── /api/project ──────────────────────────────────────────
                if parts_eq(&path_parts, &["api", "project"]) {
                    match method {
                        "GET" => {
                            // Wait for first frontend sync (BUG-A1, RACE-A3)
                            let (lock, cvar) = &*ready;
                            if let Ok(guard) = lock.lock() {
                                // Timeout after 2s — don't block forever
                                let _ = cvar.wait_timeout_while(
                                    guard,
                                    std::time::Duration::from_secs(2),
                                    |r| !*r,
                                );
                            }
                            let json = project_json
                                .lock()
                                .map(|l| l.clone())
                                .unwrap_or_else(|_| "{}".to_string());
                            respond!(get_cors, "200 OK", &json);
                        }
                        "POST" => {
                            if !has_json_ct {
                                respond!(mut_cors, "415 Unsupported Media Type",
                                    r#"{"status":"error","message":"Content-Type must be application/json"}"#
                                );
                            }
                            match parse_body_json(&req.body) {
                                Some(parsed) => {
                                    // Re-serialize for canonical form (BUG-A2)
                                    let canonical = serde_json::to_string(&parsed)
                                        .unwrap_or_default();
                                    match project_json.lock() {
                                        Ok(mut lock) => {
                                            *lock = canonical.clone();
                                            drop(lock); // release before emit (BUG-A7)
                                            let _ = handle.emit("load_project_api", canonical);
                                            respond!(mut_cors, "200 OK",
                                                r#"{"status":"success","message":"Project updated successfully"}"#
                                            );
                                        }
                                        Err(_) => {
                                            respond!(mut_cors, "500 Internal Server Error",
                                                r#"{"status":"error","message":"Internal state error — mutex poisoned"}"#
                                            );
                                        }
                                    }
                                }
                                None => {
                                    respond!(mut_cors, "400 Bad Request",
                                        r#"{"status":"error","message":"Invalid JSON body"}"#
                                    );
                                }
                            }
                        }
                        _ => {
                            let r = format!(
                                "HTTP/1.1 405 Method Not Allowed\r\n{}Allow: GET, POST, OPTIONS\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                                mut_cors
                            );
                            let _ = stream.write_all(r.as_bytes());
                            let _ = stream.flush();
                            log_req(method, raw_path, 405, start);
                            return;
                        }
                    }
                }

                // ── /api/actions ──────────────────────────────────────────
                if parts_eq(&path_parts, &["api", "actions"]) {
                    match method {
                        "GET" => {
                            let body = serde_json::json!({ "allowed_actions": VALID_ACTIONS });
                            respond!(get_cors, "200 OK", &body.to_string());
                        }
                        "POST" => {
                            if !has_json_ct {
                                respond!(mut_cors, "415 Unsupported Media Type",
                                    r#"{"status":"error","message":"Content-Type must be application/json"}"#
                                );
                            }
                            match parse_body_json(&req.body) {
                                Some(val) => {
                                    match val.get("action").and_then(|a| a.as_str()) {
                                        Some(action_name) => {
                                            // Validate against whitelist (BUG-A8, SEC-A3)
                                            if VALID_ACTIONS.contains(&action_name) {
                                                let _ = handle.emit("execute_editor_action", &val);
                                                respond!(mut_cors, "200 OK",
                                                    r#"{"status":"success","message":"Action triggered"}"#
                                                );
                                            } else {
                                                let err = serde_json::json!({
                                                    "status": "error",
                                                    "message": format!("Unknown action '{}'. See allowed_actions.", action_name),
                                                    "allowed_actions": VALID_ACTIONS
                                                });
                                                respond!(mut_cors, "400 Bad Request", &err.to_string());
                                            }
                                        }
                                        None => {
                                            let err = serde_json::json!({
                                                "status": "error",
                                                "message": "Missing or non-string 'action' field",
                                                "allowed_actions": VALID_ACTIONS
                                            });
                                            respond!(mut_cors, "400 Bad Request", &err.to_string());
                                        }
                                    }
                                }
                                None => {
                                    respond!(mut_cors, "400 Bad Request",
                                        r#"{"status":"error","message":"Invalid JSON body"}"#
                                    );
                                }
                            }
                        }
                        _ => {
                            let r = format!(
                                "HTTP/1.1 405 Method Not Allowed\r\n{}Allow: GET, POST, OPTIONS\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                                mut_cors
                            );
                            let _ = stream.write_all(r.as_bytes());
                            let _ = stream.flush();
                            log_req(method, raw_path, 405, start);
                            return;
                        }
                    }
                }

                // ── /api/{resource}[/{id}] ────────────────────────────────
                const VALID_RESOURCES: &[&str] = &[
                    "characters", "environments", "variables",
                    "scenes", "nodes", "connections",
                ];

                if path_parts.len() >= 2 && path_parts[0] == "api" {
                    let resource = path_parts[1].as_str();

                    if VALID_RESOURCES.contains(&resource) {

                        // ── GET /api/{resource} ───────────────────────────
                        if path_parts.len() == 2 && method == "GET" {
                            match read_project(&project_json) {
                                Some(p) => {
                                    // Return empty default if key absent (EDGE-A3)
                                    let data = p.get(resource)
                                        .map(|v| serde_json::to_string(v).unwrap_or_default())
                                        .unwrap_or_else(|| empty_resource(resource).to_string());
                                    respond!(get_cors, "200 OK", &data);
                                }
                                None => respond!(get_cors, "500 Internal Server Error",
                                    r#"{"status":"error","message":"Failed to read project state"}"#
                                ),
                            }
                        }

                        // ── POST /api/{resource} ──────────────────────────
                        if path_parts.len() == 2 && method == "POST" {
                            if !has_json_ct {
                                respond!(mut_cors, "415 Unsupported Media Type",
                                    r#"{"status":"error","message":"Content-Type must be application/json"}"#
                                );
                            }
                            match parse_body_json(&req.body) {
                                Some(mut item) => {
                                    // Validate node structure (BUG-A9)
                                    if resource == "nodes" {
                                        if let Err(e) = validate_node(&item) {
                                            let err = serde_json::json!({"status":"error","message": e});
                                            respond!(mut_cors, "422 Unprocessable Entity", &err.to_string());
                                        }
                                    }

                                    inject_defaults(resource, &mut item);

                                    // Assign/preserve ID
                                    let id = item.get("id")
                                        .and_then(|v| v.as_str())
                                        .map(|s| s.to_string())
                                        .unwrap_or_else(generate_id);

                                    if let Some(obj) = item.as_object_mut() {
                                        obj.insert("id".into(), serde_json::json!(id));
                                    }

                                    let item_for_insert = item.clone();
                                    let id_for_insert   = id.clone();

                                    let res = with_project_mut(&project_json, &handle, |project| {
                                        if resource == "connections" {
                                            // Build deterministic ID; fall back to generate_id
                                            // if required fields are empty/missing (EDGE-A8)
                                            let from      = item_for_insert.get("fromNode").and_then(|v| v.as_str()).unwrap_or("");
                                            let from_slot = item_for_insert.get("fromSlot").and_then(|v| v.as_str()).unwrap_or("");
                                            let to        = item_for_insert.get("toNode").and_then(|v| v.as_str()).unwrap_or("");
                                            let to_slot   = item_for_insert.get("toSlot").and_then(|v| v.as_str()).unwrap_or("");

                                            let conn_id = if from.is_empty() || to.is_empty() {
                                                generate_id()
                                            } else {
                                                format!("{}_{}_{}_{}",from,from_slot,to,to_slot)
                                            };

                                            let mut conn = item_for_insert.clone();
                                            if let Some(obj) = conn.as_object_mut() {
                                                obj.insert("id".into(), serde_json::json!(conn_id.clone()));
                                            }

                                            let arr = project
                                                .get_mut("connections")
                                                .and_then(|c| c.as_array_mut())
                                                .ok_or_else(|| "connections field missing in project".to_string())?;
                                            arr.retain(|x| {
                                                x.get("id").and_then(|v| v.as_str()) != Some(&conn_id)
                                            });
                                            arr.push(conn);
                                        } else {
                                            let map = project
                                                .get_mut(resource)
                                                .and_then(|r| r.as_object_mut())
                                                .ok_or_else(|| format!("{} field missing in project", resource))?;
                                            map.insert(id_for_insert.clone(), item_for_insert.clone());
                                        }
                                        Ok(())
                                    });

                                    match res {
                                        Ok(_) => {
                                            let body = serde_json::to_string(&item).unwrap_or_default();
                                            respond!(mut_cors, "200 OK", &body);
                                        }
                                        Err(e) => {
                                            let err = serde_json::json!({"status":"error","message": e});
                                            respond!(mut_cors, "500 Internal Server Error", &err.to_string());
                                        }
                                    }
                                }
                                None => {
                                    respond!(mut_cors, "400 Bad Request",
                                        r#"{"status":"error","message":"Invalid JSON body"}"#
                                    );
                                }
                            }
                        }

                        // ── GET /api/{resource}/{id} ──────────────────────
                        if path_parts.len() == 3 && method == "GET" {
                            let id = path_parts[2].as_str();
                            if !is_valid_id(id) {
                                respond!(get_cors, "400 Bad Request",
                                    r#"{"status":"error","message":"Invalid ID format"}"#
                                );
                            }
                            match read_project(&project_json) {
                                Some(p) => {
                                    if resource == "connections" {
                                        if let Some(arr) = p.get("connections").and_then(|c| c.as_array()) {
                                            if let Some(item) = arr.iter().find(|x| {
                                                x.get("id").and_then(|v| v.as_str()) == Some(id)
                                            }) {
                                                respond!(get_cors, "200 OK",
                                                    &serde_json::to_string(item).unwrap_or_default()
                                                );
                                            }
                                        }
                                        respond!(get_cors, "404 Not Found",
                                            r#"{"status":"error","message":"Connection not found"}"#
                                        );
                                    } else {
                                        if let Some(item) = p.get(resource)
                                            .and_then(|r| r.as_object())
                                            .and_then(|m| m.get(id))
                                        {
                                            respond!(get_cors, "200 OK",
                                                &serde_json::to_string(item).unwrap_or_default()
                                            );
                                        }
                                        let err = serde_json::json!({
                                            "status": "error",
                                            "message": format!("{} '{}' not found", resource, id)
                                        });
                                        respond!(get_cors, "404 Not Found", &err.to_string());
                                    }
                                }
                                None => respond!(get_cors, "500 Internal Server Error",
                                    r#"{"status":"error","message":"Failed to read project state"}"#
                                ),
                            }
                        }

                        // ── PATCH /api/{resource}/{id} ────────────────────
                        if path_parts.len() == 3 && method == "PATCH" {
                            if !has_json_ct {
                                respond!(mut_cors, "415 Unsupported Media Type",
                                    r#"{"status":"error","message":"Content-Type must be application/json"}"#
                                );
                            }
                            let id = path_parts[2].clone();
                            if !is_valid_id(&id) {
                                respond!(mut_cors, "400 Bad Request",
                                    r#"{"status":"error","message":"Invalid ID format"}"#
                                );
                            }
                            match parse_body_json(&req.body) {
                                Some(patch) => {
                                    let id_c = id.clone();
                                    let res = with_project_mut(&project_json, &handle, |project| {
                                        if resource == "connections" {
                                            let arr = project
                                                .get_mut("connections")
                                                .and_then(|c| c.as_array_mut())
                                                .ok_or_else(|| "connections field missing".to_string())?;
                                            let item = arr.iter_mut()
                                                .find(|x| x.get("id").and_then(|v| v.as_str()) == Some(&id_c))
                                                .ok_or_else(|| "Connection not found".to_string())?;
                                            if let (Some(obj), Some(patch_obj)) =
                                                (item.as_object_mut(), patch.as_object())
                                            {
                                                for (k, v) in patch_obj {
                                                    obj.insert(k.clone(), v.clone());
                                                }
                                            }
                                        } else {
                                            let map = project
                                                .get_mut(resource)
                                                .and_then(|r| r.as_object_mut())
                                                .ok_or_else(|| format!("{} field missing", resource))?;
                                            let item = map
                                                .get_mut(&id_c)
                                                .ok_or_else(|| format!("{} '{}' not found", resource, id_c))?;
                                            if let (Some(obj), Some(patch_obj)) =
                                                (item.as_object_mut(), patch.as_object())
                                            {
                                                for (k, v) in patch_obj {
                                                    obj.insert(k.clone(), v.clone());
                                                }
                                            }
                                        }
                                        Ok(())
                                    });

                                    match res {
                                        Ok(project) => {
                                            // Return the updated item
                                            let updated = if resource == "connections" {
                                                project.get("connections")
                                                    .and_then(|c| c.as_array())
                                                    .and_then(|arr| arr.iter().find(|x| {
                                                        x.get("id").and_then(|v| v.as_str()) == Some(&id)
                                                    }))
                                                    .map(|v| serde_json::to_string(v).unwrap_or_default())
                                                    .unwrap_or_default()
                                            } else {
                                                project.get(resource)
                                                    .and_then(|r| r.as_object())
                                                    .and_then(|m| m.get(&id))
                                                    .map(|v| serde_json::to_string(v).unwrap_or_default())
                                                    .unwrap_or_default()
                                            };
                                            respond!(mut_cors, "200 OK", &updated);
                                        }
                                        Err(e) if e.contains("not found") => {
                                            let err = serde_json::json!({"status":"error","message": e});
                                            respond!(mut_cors, "404 Not Found", &err.to_string());
                                        }
                                        Err(e) => {
                                            let err = serde_json::json!({"status":"error","message": e});
                                            respond!(mut_cors, "500 Internal Server Error", &err.to_string());
                                        }
                                    }
                                }
                                None => {
                                    respond!(mut_cors, "400 Bad Request",
                                        r#"{"status":"error","message":"Invalid JSON body"}"#
                                    );
                                }
                            }
                        }

                        // ── DELETE /api/{resource}/{id} ───────────────────
                        if path_parts.len() == 3 && method == "DELETE" {
                            let id = path_parts[2].clone();
                            if !is_valid_id(&id) {
                                respond!(mut_cors, "400 Bad Request",
                                    r#"{"status":"error","message":"Invalid ID format"}"#
                                );
                            }

                            let res = with_project_mut(&project_json, &handle, |project| {
                                // Guard: cannot delete the last scene (BUG-A5)
                                if resource == "scenes" {
                                    let count = project.get("scenes")
                                        .and_then(|s| s.as_object())
                                        .map(|o| o.len())
                                        .unwrap_or(0);
                                    if count <= 1 {
                                        return Err("Cannot delete the last scene — at least one scene must remain".into());
                                    }
                                }

                                if resource == "connections" {
                                    let arr = project
                                        .get_mut("connections")
                                        .and_then(|c| c.as_array_mut())
                                        .ok_or_else(|| "connections field missing".to_string())?;
                                    arr.retain(|x| {
                                        x.get("id").and_then(|v| v.as_str()) != Some(&id)
                                    });
                                } else {
                                    let map = project
                                        .get_mut(resource)
                                        .and_then(|r| r.as_object_mut())
                                        .ok_or_else(|| format!("{} field missing in project", resource))?;
                                    map.remove(&id);

                                    // Cascade reference cleanup
                                    match resource {
                                        "characters" => {
                                            if let Some(nodes) = project.get_mut("nodes")
                                                .and_then(|n| n.as_object_mut())
                                            {
                                                for (_, node) in nodes.iter_mut() {
                                                    if let Some(data) = node.get_mut("data")
                                                        .and_then(|d| d.as_object_mut())
                                                    {
                                                        if data.get("characterId")
                                                            .and_then(|c| c.as_str()) == Some(&id)
                                                        {
                                                            data.remove("characterId");
                                                            data.remove("portrait");
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                        "environments" => {
                                            if let Some(nodes) = project.get_mut("nodes")
                                                .and_then(|n| n.as_object_mut())
                                            {
                                                for (_, node) in nodes.iter_mut() {
                                                    if let Some(data) = node.get_mut("data")
                                                        .and_then(|d| d.as_object_mut())
                                                    {
                                                        if data.get("environmentId")
                                                            .and_then(|e| e.as_str()) == Some(&id)
                                                        {
                                                            data.remove("environmentId");
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                        "variables" => {
                                            if let Some(nodes) = project.get_mut("nodes")
                                                .and_then(|n| n.as_object_mut())
                                            {
                                                for (_, node) in nodes.iter_mut() {
                                                    if let Some(data) = node.get_mut("data")
                                                        .and_then(|d| d.as_object_mut())
                                                    {
                                                        if data.get("variableId")
                                                            .and_then(|v| v.as_str()) == Some(&id)
                                                        {
                                                            data.remove("variableId");
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                        "nodes" => {
                                            if let Some(arr) = project.get_mut("connections")
                                                .and_then(|c| c.as_array_mut())
                                            {
                                                arr.retain(|conn| {
                                                    conn.get("fromNode").and_then(|v| v.as_str()) != Some(&id)
                                                        && conn.get("toNode").and_then(|v| v.as_str()) != Some(&id)
                                                });
                                            }
                                            if project.get("entryNodeId")
                                                .and_then(|e| e.as_str()) == Some(&id)
                                            {
                                                if let Some(obj) = project.as_object_mut() {
                                                    obj.insert("entryNodeId".into(), serde_json::Value::Null);
                                                }
                                            }
                                        }
                                        "scenes" => {
                                            // Collect all node IDs belonging to this scene
                                            let node_ids: Vec<String> = project
                                                .get("nodes")
                                                .and_then(|n| n.as_object())
                                                .map(|nodes| {
                                                    nodes.iter()
                                                        .filter(|(_, node)| {
                                                            node.get("sceneId")
                                                                .and_then(|s| s.as_str()) == Some(&id)
                                                        })
                                                        .map(|(k, _)| k.clone())
                                                        .collect()
                                                })
                                                .unwrap_or_default();

                                            // Remove nodes
                                            if let Some(nodes) = project.get_mut("nodes")
                                                .and_then(|n| n.as_object_mut())
                                            {
                                                for nid in &node_ids { nodes.remove(nid); }
                                            }

                                            // Remove connections touching deleted nodes
                                            if let Some(arr) = project.get_mut("connections")
                                                .and_then(|c| c.as_array_mut())
                                            {
                                                arr.retain(|conn| {
                                                    let from = conn.get("fromNode").and_then(|v| v.as_str()).unwrap_or("");
                                                    let to   = conn.get("toNode").and_then(|v| v.as_str()).unwrap_or("");
                                                    !node_ids.contains(&from.to_string())
                                                        && !node_ids.contains(&to.to_string())
                                                });
                                            }

                                            // Clear entryNodeId if it pointed into this scene (BUG-A6)
                                            if let Some(entry) = project.get("entryNodeId")
                                                .and_then(|e| e.as_str())
                                                .map(|s| s.to_string())
                                            {
                                                if node_ids.contains(&entry) {
                                                    if let Some(obj) = project.as_object_mut() {
                                                        obj.insert("entryNodeId".into(), serde_json::Value::Null);
                                                    }
                                                }
                                            }

                                            // Reset activeSceneId to first remaining scene (BUG-A6)
                                            if project.get("activeSceneId")
                                                .and_then(|a| a.as_str()) == Some(&id)
                                            {
                                                let first = project.get("scenes")
                                                    .and_then(|s| s.as_object())
                                                    .and_then(|m| m.keys().next())
                                                    .map(|k| k.clone());
                                                if let (Some(k), Some(obj)) = (first, project.as_object_mut()) {
                                                    obj.insert("activeSceneId".into(), serde_json::json!(k));
                                                }
                                            }
                                        }
                                        _ => {}
                                    }
                                }
                                Ok(())
                            });

                            match res {
                                Ok(_) => {
                                    respond!(mut_cors, "200 OK",
                                        r#"{"status":"success","message":"Resource deleted successfully"}"#
                                    );
                                }
                                Err(e) if e.contains("last scene") => {
                                    let err = serde_json::json!({"status":"error","message": e});
                                    respond!(mut_cors, "409 Conflict", &err.to_string());
                                }
                                Err(e) => {
                                    let err = serde_json::json!({"status":"error","message": e});
                                    respond!(mut_cors, "500 Internal Server Error", &err.to_string());
                                }
                            }
                        }

                        // Method not allowed for a recognised resource path
                        let r = format!(
                            "HTTP/1.1 405 Method Not Allowed\r\n{}Allow: GET, POST, PATCH, DELETE, OPTIONS\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                            mut_cors
                        );
                        let _ = stream.write_all(r.as_bytes());
                        let _ = stream.flush();
                        log_req(method, raw_path, 405, start);
                        return;
                    }
                }

                // ── 404 catch-all ─────────────────────────────────────────
                respond!(get_cors, "404 Not Found",
                    r#"{"status":"error","message":"Endpoint not found. GET /api/schema for available endpoints."}"#
                );
            });
        }
    });
}

// ── Tauri entry point ────────────────────────────────────────────────────────

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let ready: Arc<(Mutex<bool>, Condvar)> = Arc::new((Mutex::new(false), Condvar::new()));

    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(ApiState {
            project_json: Arc::new(Mutex::new("{}".to_string())),
            ready: Arc::clone(&ready),
        })
        .invoke_handler(tauri::generate_handler![sync_project_state])
        .setup(|app| {
            let app_handle        = app.handle().clone();
            let state             = app.state::<ApiState>();
            let project_json_clone = Arc::clone(&state.project_json);
            let ready_clone        = Arc::clone(&state.ready);

            start_api_server(app_handle, project_json_clone, ready_clone);

            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
