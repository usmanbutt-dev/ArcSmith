use std::net::TcpListener;
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use tauri::{AppHandle, Emitter, Manager};

// Maximum allowed HTTP body size: 20 MB (EDGE-03)
const MAX_BODY_SIZE: usize = 20 * 1024 * 1024;
// Maximum concurrent request handler threads (BUG-01)
const MAX_CONNECTIONS: usize = 32;

// Global monotonic counter for collision-safe ID generation (EDGE-01)
static ID_COUNTER: AtomicU64 = AtomicU64::new(0);

// RAII guard: decrements the active connection counter when a handler thread exits
// for any reason (normal return, panic, early return). Ensures the counter is
// always decremented regardless of which return path is taken. (BUG-01)
struct ConnectionGuard(Arc<AtomicUsize>);
impl Drop for ConnectionGuard {
  fn drop(&mut self) {
    self.0.fetch_sub(1, Ordering::SeqCst);
  }
}

// In-memory project state shared between Tauri commands and the API server thread
pub struct ApiState {
  pub project_json: Arc<Mutex<String>>,
}

// Tauri command to sync project state from React frontend to Rust backend
#[tauri::command]
fn sync_project_state(state: tauri::State<'_, ApiState>, project_json: String) {
  if let Ok(mut lock) = state.project_json.lock() {
    *lock = project_json;
  }
}

// Helper to parse project JSON from the shared cache
fn get_project_value(project_json: &Arc<Mutex<String>>) -> Option<serde_json::Value> {
  if let Ok(lock) = project_json.lock() {
    serde_json::from_str(&lock).ok()
  } else {
    None
  }
}

// Helper to save project JSON back to cache and notify frontend via Tauri event
fn save_project_value(project_json: &Arc<Mutex<String>>, handle: &AppHandle, val: &serde_json::Value) -> Result<(), String> {
  let serialized = serde_json::to_string(val).map_err(|e| e.to_string())?;
  if let Ok(mut lock) = project_json.lock() {
    *lock = serialized.clone();
  }
  let _ = handle.emit("load_project_api", serialized);
  Ok(())
}

// Generate a unique short ID using nanoseconds + monotonic counter.
// The counter suffix prevents collisions when multiple IDs are generated within
// the same nanosecond (e.g. under rapid burst API writes). (EDGE-01)
fn generate_id() -> String {
  use std::time::SystemTime;
  let nanos = SystemTime::now()
    .duration_since(SystemTime::UNIX_EPOCH)
    .unwrap_or_default()
    .as_nanos();
  let counter = ID_COUNTER.fetch_add(1, Ordering::SeqCst);
  // Lower 16 bits of counter keeps IDs compact while guaranteeing uniqueness
  format!("{:x}{:04x}", nanos, counter & 0xFFFF)
}

// Helper to construct a standard HTTP JSON response
fn json_response(cors: &str, status_code: &str, body: &str) -> String {
  format!(
    "HTTP/1.1 {}\r\n{}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
    status_code,
    cors,
    body.len(),
    body
  )
}

// Read full HTTP request payload using byte-level header boundary detection.
// This is correct regardless of UTF-8 multi-byte characters in header values,
// because header boundaries (\r\n\r\n / \n\n) are always pure ASCII bytes. (EDGE-02)
fn read_full_request(stream: &mut std::net::TcpStream) -> Result<Vec<u8>, std::io::Error> {
  let mut buffer = Vec::new();
  let mut temp_buf = [0; 4096];
  
  // Read first chunk
  let n = stream.read(&mut temp_buf)?;
  if n == 0 {
    return Ok(buffer);
  }
  buffer.extend_from_slice(&temp_buf[..n]);

  // Parse Content-Length header (headers are guaranteed ASCII, lossy is safe here)
  let mut content_length: usize = 0;
  {
    let header_str = String::from_utf8_lossy(&buffer);
    for line in header_str.lines() {
      if line.to_lowercase().starts_with("content-length:") {
        if let Some(len_str) = line.split(':').nth(1) {
          if let Ok(len) = len_str.trim().parse::<usize>() {
            content_length = len;
          }
        }
        break;
      }
    }
  }

  // Reject oversized bodies immediately (EDGE-03)
  if content_length > MAX_BODY_SIZE {
    return Err(std::io::Error::new(
      std::io::ErrorKind::InvalidData,
      format!("Request body ({} bytes) exceeds maximum allowed size of {} bytes", content_length, MAX_BODY_SIZE)
    ));
  }

  if content_length > 0 {
    // Locate body start using byte-level search — avoids char-index vs byte-index mismatch (EDGE-02)
    let body_start: Option<usize> = buffer
      .windows(4)
      .position(|w| w == b"\r\n\r\n")
      .map(|p| p + 4)
      .or_else(|| {
        buffer.windows(2).position(|w| w == b"\n\n").map(|p| p + 2)
      });
      
    if let Some(start_idx) = body_start {
      let current_body_len = buffer.len().saturating_sub(start_idx);
      if current_body_len < content_length {
        let remaining = content_length - current_body_len;
        let mut bytes_to_read = remaining;
        while bytes_to_read > 0 {
          let mut chunk = [0; 4096];
          let read_limit = std::cmp::min(chunk.len(), bytes_to_read);
          let n = stream.read(&mut chunk[..read_limit])?;
          if n == 0 {
            break;
          }
          buffer.extend_from_slice(&chunk[..n]);
          bytes_to_read -= n;
        }
      } else if current_body_len > content_length {
        // Byte-accurate truncation — no char/byte mismatch possible (EDGE-02)
        buffer.truncate(start_idx + content_length);
      }
    }
  }
  
  Ok(buffer)
}

// Background thread running TCP Listener serving REST API for external AI agents
fn start_api_server(app_handle: AppHandle, project_json_clone: Arc<Mutex<String>>) {
  std::thread::spawn(move || {
    let listener = match TcpListener::bind("127.0.0.1:14230") {
      Ok(l) => l,
      Err(e) => {
        eprintln!("[ArcSmith API] Failed to bind to port 14230: {}", e);
        return;
      }
    };
    println!("[ArcSmith API] Server listening on http://127.0.0.1:14230");

    // Shared counter for active connections — enforces MAX_CONNECTIONS limit (BUG-01)
    let active_connections = Arc::new(AtomicUsize::new(0));

    for stream in listener.incoming() {
      let mut stream = match stream {
        Ok(s) => s,
        Err(_) => continue,
      };

      let project_json = Arc::clone(&project_json_clone);
      let handle = app_handle.clone();
      let active_conn = Arc::clone(&active_connections);

      // Enforce connection limit before spawning a thread (BUG-01)
      let current = active_conn.fetch_add(1, Ordering::SeqCst);
      if current >= MAX_CONNECTIONS {
        active_conn.fetch_sub(1, Ordering::SeqCst);
        let cors = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS, DELETE\r\nAccess-Control-Allow-Headers: Content-Type\r\n";
        let body = r#"{"status":"error","message":"Server busy: too many concurrent connections. Retry shortly."}"#;
        let response = json_response(cors, "503 Service Unavailable", body);
        let _ = stream.write_all(response.as_bytes());
        let _ = stream.flush();
        continue; // stream dropped here; active_conn was already decremented
      }

      std::thread::spawn(move || {
        // ConnectionGuard ensures active_conn is decremented when this thread exits
        // for any reason — normal completion, early return, or panic. (BUG-01)
        let _guard = ConnectionGuard(active_conn);

        // Set short timeouts to prevent slowloris/hung connections from leaking resources
        let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(5)));
        let _ = stream.set_write_timeout(Some(std::time::Duration::from_secs(5)));

        let request_data = match read_full_request(&mut stream) {
          Ok(data) => data,
          Err(e) if e.kind() == std::io::ErrorKind::InvalidData => {
            // Body exceeded MAX_BODY_SIZE (EDGE-03)
            let cors = "Access-Control-Allow-Origin: *\r\n";
            let body = r#"{"status":"error","message":"Request body too large (max 20 MB)"}"#;
            let response = json_response(cors, "413 Content Too Large", body);
            let _ = stream.write_all(response.as_bytes());
            let _ = stream.flush();
            return;
          }
          Err(_) => return,
        };

        if request_data.is_empty() {
          return;
        }

        let request_str = String::from_utf8_lossy(&request_data);
        let lines: Vec<&str> = request_str.lines().collect();
        if lines.is_empty() {
          return;
        }

        let request_line = lines[0];
        let parts: Vec<&str> = request_line.split_whitespace().collect();
        if parts.len() < 2 {
          return;
        }

        let method = parts[0];
        let path = parts[1];

        // CORS headers to allow browser extensions or local scripts to query
        let cors_headers = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS, DELETE\r\nAccess-Control-Allow-Headers: Content-Type\r\n";

        if method == "OPTIONS" {
          let response = format!(
            "HTTP/1.1 204 No Content\r\n{}Connection: close\r\n\r\n",
            cors_headers
          );
          let _ = stream.write_all(response.as_bytes());
          let _ = stream.flush();
          return;
        }

        // Split the path into segments
        let path_parts: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();

        // 0. Health endpoint: GET /health (IMPROVEMENT-01)
        if path_parts.len() == 1 && path_parts[0] == "health" && method == "GET" {
          let body = r#"{"status":"ok","version":"1.0.1","service":"ArcSmith"}"#;
          let response = json_response(cors_headers, "200 OK", body);
          let _ = stream.write_all(response.as_bytes());
          let _ = stream.flush();
          return;
        }

        // 1. Unified project endpoint: /api/project
        if path_parts.len() == 2 && path_parts[0] == "api" && path_parts[1] == "project" {
          if method == "GET" {
            let current_project = {
              if let Ok(lock) = project_json.lock() {
                lock.clone()
              } else {
                "{}".to_string()
              }
            };
            let response = json_response(cors_headers, "200 OK", &current_project);
            let _ = stream.write_all(response.as_bytes());
            let _ = stream.flush();
          } else if method == "POST" {
            let req_content = String::from_utf8_lossy(&request_data);
            if let Some(body_start) = req_content.find("\r\n\r\n").map(|idx| idx + 4).or_else(|| req_content.find("\n\n").map(|idx| idx + 2)) {
              let body = &req_content[body_start..];
              if let Ok(_) = serde_json::from_str::<serde_json::Value>(body) {
                if let Ok(mut lock) = project_json.lock() {
                  *lock = body.to_string();
                }
                let _ = handle.emit("load_project_api", body.to_string());
                let success_msg = r#"{"status":"success","message":"Project updated successfully"}"#;
                let response = json_response(cors_headers, "200 OK", success_msg);
                let _ = stream.write_all(response.as_bytes());
                let _ = stream.flush();
              } else {
                let error_msg = r#"{"status":"error","message":"Invalid JSON body payload"}"#;
                let response = json_response(cors_headers, "400 Bad Request", error_msg);
                let _ = stream.write_all(response.as_bytes());
                let _ = stream.flush();
              }
            } else {
              let error_msg = r#"{"status":"error","message":"Body separator not found"}"#;
              let response = json_response(cors_headers, "400 Bad Request", error_msg);
              let _ = stream.write_all(response.as_bytes());
              let _ = stream.flush();
            }
          }
          return;
        }

        // 2. Editor actions endpoint: POST /api/actions
        if path_parts.len() == 2 && path_parts[0] == "api" && path_parts[1] == "actions" {
          if method == "POST" {
            let req_content = String::from_utf8_lossy(&request_data);
            if let Some(body_start) = req_content.find("\r\n\r\n").map(|idx| idx + 4).or_else(|| req_content.find("\n\n").map(|idx| idx + 2)) {
              let body = &req_content[body_start..];
              if let Ok(action_val) = serde_json::from_str::<serde_json::Value>(body) {
                if let Some(_action_name) = action_val.get("action").and_then(|a| a.as_str()) {
                  let _ = handle.emit("execute_editor_action", action_val);
                  let success_msg = r#"{"status":"success","message":"Action triggered successfully"}"#;
                  let response = json_response(cors_headers, "200 OK", success_msg);
                  let _ = stream.write_all(response.as_bytes());
                  let _ = stream.flush();
                  return;
                }
              }
            }
            let error_msg = r#"{"status":"error","message":"Invalid action payload"}"#;
            let response = json_response(cors_headers, "400 Bad Request", error_msg);
            let _ = stream.write_all(response.as_bytes());
            let _ = stream.flush();
          } else {
            let error_msg = r#"{"status":"error","message":"Method not allowed"}"#;
            let response = json_response(cors_headers, "405 Method Not Allowed", error_msg);
            let _ = stream.write_all(response.as_bytes());
            let _ = stream.flush();
          }
          return;
        }

        // 3. Sub-resources endpoints: /api/characters, /api/environments, /api/variables, /api/scenes, /api/nodes, /api/connections
        if path_parts.len() >= 2 && path_parts[0] == "api" {
          let resource = path_parts[1];
          let valid_resources = ["characters", "environments", "variables", "scenes", "nodes", "connections"];
          if valid_resources.contains(&resource) {
            // GET /api/<resource>
            if path_parts.len() == 2 && method == "GET" {
              if let Some(project) = get_project_value(&project_json) {
                if let Some(data) = project.get(resource) {
                  let response_body = serde_json::to_string(data).unwrap_or_else(|_| "{}".to_string());
                  let response = json_response(cors_headers, "200 OK", &response_body);
                  let _ = stream.write_all(response.as_bytes());
                  let _ = stream.flush();
                  return;
                }
              }
              let error_msg = r#"{"status":"error","message":"Failed to read project data"}"#;
              let response = json_response(cors_headers, "500 Internal Server Error", error_msg);
              let _ = stream.write_all(response.as_bytes());
              let _ = stream.flush();
              return;
            }

            // POST /api/<resource>
            if path_parts.len() == 2 && method == "POST" {
              let req_content = String::from_utf8_lossy(&request_data);
              if let Some(body_start) = req_content.find("\r\n\r\n").map(|idx| idx + 4).or_else(|| req_content.find("\n\n").map(|idx| idx + 2)) {
                let body = &req_content[body_start..];
                if let Ok(mut item) = serde_json::from_str::<serde_json::Value>(body) {
                  if let Some(mut project) = get_project_value(&project_json) {
                    if resource == "connections" {
                      if let Some(connections_arr) = project.get_mut("connections").and_then(|c| c.as_array_mut()) {
                        let id = item.get("id").and_then(|v| v.as_str()).map(|s| s.to_string())
                          .unwrap_or_else(|| {
                            format!("{}_{}_{}_{}",
                              item.get("fromNode").and_then(|v| v.as_str()).unwrap_or(""),
                              item.get("fromSlot").and_then(|v| v.as_str()).unwrap_or(""),
                              item.get("toNode").and_then(|v| v.as_str()).unwrap_or(""),
                              item.get("toSlot").and_then(|v| v.as_str()).unwrap_or("")
                            )
                          });
                        
                        if let Some(obj) = item.as_object_mut() {
                          obj.insert("id".to_string(), serde_json::Value::String(id.clone()));
                        }
                        
                        connections_arr.retain(|x| x.get("id").and_then(|v| v.as_str()) != Some(&id));
                        connections_arr.push(item.clone());
                        
                        if let Ok(_) = save_project_value(&project_json, &handle, &project) {
                          let response_body = serde_json::to_string(&item).unwrap_or_default();
                          let response = json_response(cors_headers, "200 OK", &response_body);
                          let _ = stream.write_all(response.as_bytes());
                          let _ = stream.flush();
                          return;
                        }
                      }
                    } else {
                      if let Some(map) = project.get_mut(resource).and_then(|r| r.as_object_mut()) {
                        let id = item.get("id").and_then(|v| v.as_str()).map(|s| s.to_string())
                          .unwrap_or_else(|| generate_id());
                        
                        if let Some(obj) = item.as_object_mut() {
                          obj.insert("id".to_string(), serde_json::Value::String(id.clone()));
                          if resource == "characters" || resource == "environments" {
                            if !obj.contains_key("customProperties") {
                              obj.insert("customProperties".to_string(), serde_json::json!({}));
                            }
                          }
                        }
                        
                        map.insert(id.clone(), item.clone());
                        
                        if let Ok(_) = save_project_value(&project_json, &handle, &project) {
                          let response_body = serde_json::to_string(&item).unwrap_or_default();
                          let response = json_response(cors_headers, "200 OK", &response_body);
                          let _ = stream.write_all(response.as_bytes());
                          let _ = stream.flush();
                          return;
                        }
                      }
                    }
                  }
                }
              }
              let error_msg = r#"{"status":"error","message":"Failed to create or update resource"}"#;
              let response = json_response(cors_headers, "400 Bad Request", error_msg);
              let _ = stream.write_all(response.as_bytes());
              let _ = stream.flush();
              return;
            }

            // DELETE /api/<resource>/<id>
            if path_parts.len() == 3 && method == "DELETE" {
              let id_to_delete = path_parts[2];
              if let Some(mut project) = get_project_value(&project_json) {
                if resource == "connections" {
                  if let Some(connections_arr) = project.get_mut("connections").and_then(|c| c.as_array_mut()) {
                    connections_arr.retain(|x| x.get("id").and_then(|v| v.as_str()) != Some(id_to_delete));
                  }
                } else {
                  if let Some(map) = project.get_mut(resource).and_then(|r| r.as_object_mut()) {
                    map.remove(id_to_delete);
                  }
                  
                  // Cascade reference cleanup
                  if resource == "characters" {
                    if let Some(nodes) = project.get_mut("nodes").and_then(|n| n.as_object_mut()) {
                      for (_, node) in nodes.iter_mut() {
                        if let Some(data) = node.get_mut("data").and_then(|d| d.as_object_mut()) {
                          if data.get("characterId").and_then(|c| c.as_str()) == Some(id_to_delete) {
                            data.remove("characterId");
                            data.remove("portrait");
                          }
                        }
                      }
                    }
                  } else if resource == "environments" {
                    if let Some(nodes) = project.get_mut("nodes").and_then(|n| n.as_object_mut()) {
                      for (_, node) in nodes.iter_mut() {
                        if let Some(data) = node.get_mut("data").and_then(|d| d.as_object_mut()) {
                          if data.get("environmentId").and_then(|e| e.as_str()) == Some(id_to_delete) {
                            data.remove("environmentId");
                          }
                        }
                      }
                    }
                  } else if resource == "variables" {
                    if let Some(nodes) = project.get_mut("nodes").and_then(|n| n.as_object_mut()) {
                      for (_, node) in nodes.iter_mut() {
                        if let Some(data) = node.get_mut("data").and_then(|d| d.as_object_mut()) {
                          if data.get("variableId").and_then(|v| v.as_str()) == Some(id_to_delete) {
                            data.remove("variableId");
                          }
                        }
                      }
                    }
                  } else if resource == "nodes" {
                    if let Some(connections_arr) = project.get_mut("connections").and_then(|c| c.as_array_mut()) {
                      connections_arr.retain(|conn| {
                        conn.get("fromNode").and_then(|v| v.as_str()) != Some(id_to_delete)
                          && conn.get("toNode").and_then(|v| v.as_str()) != Some(id_to_delete)
                      });
                    }
                    if project.get("entryNodeId").and_then(|e| e.as_str()) == Some(id_to_delete) {
                      project.as_object_mut().unwrap().insert("entryNodeId".to_string(), serde_json::Value::Null);
                    }
                  } else if resource == "scenes" {
                    let mut node_ids_in_scene = Vec::new();
                    if let Some(nodes) = project.get("nodes").and_then(|n| n.as_object()) {
                      node_ids_in_scene = nodes.iter()
                        .filter(|(_, node)| node.get("sceneId").and_then(|s| s.as_str()) == Some(id_to_delete))
                        .map(|(k, _)| k.clone())
                        .collect();
                    }
                    
                    if !node_ids_in_scene.is_empty() {
                      if let Some(nodes) = project.get_mut("nodes").and_then(|n| n.as_object_mut()) {
                        for nid in &node_ids_in_scene {
                          nodes.remove(nid);
                        }
                      }
                      if let Some(connections_arr) = project.get_mut("connections").and_then(|c| c.as_array_mut()) {
                        connections_arr.retain(|conn| {
                          let from_node = conn.get("fromNode").and_then(|v| v.as_str()).unwrap_or("");
                          let to_node = conn.get("toNode").and_then(|v| v.as_str()).unwrap_or("");
                          !node_ids_in_scene.contains(&from_node.to_string())
                            && !node_ids_in_scene.contains(&to_node.to_string())
                        });
                      }
                    }
                  }
                }
                
                if let Ok(_) = save_project_value(&project_json, &handle, &project) {
                  let success_msg = r#"{"status":"success","message":"Resource deleted successfully"}"#;
                  let response = json_response(cors_headers, "200 OK", success_msg);
                  let _ = stream.write_all(response.as_bytes());
                  let _ = stream.flush();
                  return;
                }
              }
              let error_msg = r#"{"status":"error","message":"Failed to delete resource"}"#;
              let response = json_response(cors_headers, "500 Internal Server Error", error_msg);
              let _ = stream.write_all(response.as_bytes());
              let _ = stream.flush();
              return;
            }
          }
        }

        let error_msg = r#"{"status":"error","message":"Endpoint not found"}"#;
        let response = json_response(cors_headers, "404 Not Found", error_msg);
        let _ = stream.write_all(response.as_bytes());
        let _ = stream.flush();
      });
    }
  });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_dialog::init())
    .manage(ApiState {
      project_json: Arc::new(Mutex::new("{}".to_string())),
    })
    .invoke_handler(tauri::generate_handler![sync_project_state])
    .setup(|app| {
      let app_handle = app.handle().clone();
      let state = app.state::<ApiState>();
      let project_json_clone = Arc::clone(&state.project_json);

      // Start the local HTTP server in a background thread
      start_api_server(app_handle, project_json_clone);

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
