use std::net::TcpListener;
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager};

// In-memory project state manager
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

// Read full HTTP request payload, parsing Content-Length for large project JSON payloads
fn read_full_request(stream: &mut std::net::TcpStream) -> Result<Vec<u8>, std::io::Error> {
  let mut buffer = Vec::new();
  let mut temp_buf = [0; 4096];
  
  // Read first chunk
  let n = stream.read(&mut temp_buf)?;
  if n == 0 {
    return Ok(buffer);
  }
  buffer.extend_from_slice(&temp_buf[..n]);

  let req_str = String::from_utf8_lossy(&buffer);
  let mut content_length = 0;
  
  // Search for Content-Length header
  for line in req_str.lines() {
    if line.to_lowercase().starts_with("content-length:") {
      if let Some(len_str) = line.split(':').nth(1) {
        if let Ok(len) = len_str.trim().parse::<usize>() {
          content_length = len;
        }
      }
    }
  }

  if content_length > 0 {
    // Locate body start boundary (\r\n\r\n or \n\n)
    let body_start = req_str.find("\r\n\r\n").map(|idx| idx + 4)
      .or_else(|| req_str.find("\n\n").map(|idx| idx + 2));
      
    if let Some(start_idx) = body_start {
      let current_body_len = buffer.len() - start_idx;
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

    for stream in listener.incoming() {
      let mut stream = match stream {
        Ok(s) => s,
        Err(_) => continue,
      };

      let project_json = Arc::clone(&project_json_clone);
      let handle = app_handle.clone();

      std::thread::spawn(move || {
        // Set short timeouts to prevent slowloris/hung connections from leaking resources
        let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(5)));
        let _ = stream.set_write_timeout(Some(std::time::Duration::from_secs(5)));

        let request_data = match read_full_request(&mut stream) {
          Ok(data) => data,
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
        let cors_headers = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\n";

        if method == "OPTIONS" {
          let response = format!(
            "HTTP/1.1 204 No Content\r\n{}Connection: close\r\n\r\n",
            cors_headers
          );
          let _ = stream.write_all(response.as_bytes());
          let _ = stream.flush();
          return;
        }

        if path == "/api/project" {
          if method == "GET" {
            let current_project = {
              if let Ok(lock) = project_json.lock() {
                lock.clone()
              } else {
                "{}".to_string()
              }
            };
            let response = format!(
              "HTTP/1.1 200 OK\r\n{}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
              cors_headers,
              current_project.len(),
              current_project
            );
            let _ = stream.write_all(response.as_bytes());
            let _ = stream.flush();
          } else if method == "POST" {
            // Find body start index
            let req_content = String::from_utf8_lossy(&request_data);
            if let Some(body_start) = req_content.find("\r\n\r\n").map(|idx| idx + 4).or_else(|| req_content.find("\n\n").map(|idx| idx + 2)) {
              let body = &req_content[body_start..];
              
              // Validate JSON structure
              if let Ok(_) = serde_json::from_str::<serde_json::Value>(body) {
                // Update Rust cache
                if let Ok(mut lock) = project_json.lock() {
                  *lock = body.to_string();
                }
                
                // Dispatch event to React frontend
                let _ = handle.emit("load_project_api", body.to_string());
                
                let success_msg = r#"{"status":"success","message":"Project updated successfully"}"#;
                let response = format!(
                  "HTTP/1.1 200 OK\r\n{}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                  cors_headers,
                  success_msg.len(),
                  success_msg
                );
                let _ = stream.write_all(response.as_bytes());
                let _ = stream.flush();
              } else {
                let error_msg = r#"{"status":"error","message":"Invalid JSON body payload"}"#;
                let response = format!(
                  "HTTP/1.1 400 Bad Request\r\n{}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                  cors_headers,
                  error_msg.len(),
                  error_msg
                );
                let _ = stream.write_all(response.as_bytes());
                let _ = stream.flush();
              }
            } else {
              let error_msg = r#"{"status":"error","message":"Body separator not found"}"#;
              let response = format!(
                "HTTP/1.1 400 Bad Request\r\n{}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                cors_headers,
                error_msg.len(),
                error_msg
              );
              let _ = stream.write_all(response.as_bytes());
              let _ = stream.flush();
            }
          }
        } else {
          let error_msg = r#"{"status":"error","message":"Endpoint not found"}"#;
          let response = format!(
            "HTTP/1.1 404 Not Found\r\n{}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            cors_headers,
            error_msg.len(),
            error_msg
          );
          let _ = stream.write_all(response.as_bytes());
          let _ = stream.flush();
        }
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
