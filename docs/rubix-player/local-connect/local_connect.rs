//! Additive Tauri local IPC adapter. No playback engine lives here.
use serde_json::{json, Value};
use std::{fs, io::{BufRead, BufReader, Write}, net::{TcpListener, TcpStream, Shutdown}, path::PathBuf, sync::{Arc, Mutex, atomic::{AtomicU64, Ordering}}, time::Duration};
use tauri::Emitter;

pub struct LocalConnect { clients: Arc<Mutex<Vec<TcpStream>>>, file: Mutex<Option<PathBuf>>, generation: Arc<AtomicU64>, }
impl Default for LocalConnect { fn default() -> Self { Self { clients: Arc::new(Mutex::new(vec![])), file: Mutex::new(None), generation: Arc::new(AtomicU64::new(0)) } } }
fn send(stream: &mut TcpStream, value: &Value) -> std::io::Result<()> {
    stream.write_all(format!("{}\n", value).as_bytes())
}
#[tauri::command]
pub fn local_connect_start(app: tauri::AppHandle, user_id: String, device_id: String, state: tauri::State<'_, LocalConnect>) -> Result<(), String> {
    uuid::Uuid::parse_str(&user_id).map_err(|_| "Invalid account")?;
    uuid::Uuid::parse_str(&device_id).map_err(|_| "Invalid device")?;
    if state.file.lock().unwrap().is_some() { return Ok(()); }
    let root = if cfg!(windows) { PathBuf::from(std::env::var("LOCALAPPDATA").map_err(|_| "Local app data unavailable")?) }
      else { PathBuf::from(std::env::var("HOME").map_err(|_| "Home unavailable")?).join(".local/share") };
    let dir = root.join("Rubix/Connect");
    fs::create_dir_all(&dir).map_err(|_| "Cannot create IPC directory")?;
    #[cfg(unix)] { use std::os::unix::fs::PermissionsExt; fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).map_err(|_| "Cannot protect directory")?; }
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|_| "Cannot listen locally")?;
    listener.set_nonblocking(true).map_err(|_| "Cannot configure listener")?;
    let generation = state.generation.clone();
    let stamp = generation.fetch_add(1, Ordering::SeqCst) + 1;
    let port = listener.local_addr().map_err(|_| "Cannot get local address")?.port();
    let token = format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
    let file = dir.join("player.json");
    fs::write(&file, json!({"port":port,"userId":user_id,"token":token}).to_string()).map_err(|_| "Cannot save IPC descriptor")?;
    #[cfg(unix)] { use std::os::unix::fs::PermissionsExt; fs::set_permissions(&file, fs::Permissions::from_mode(0o600)).map_err(|_| "Cannot protect descriptor")?; }
    *state.file.lock().unwrap() = Some(file);
    let clients = state.clients.clone();
    std::thread::spawn(move || {
      while generation.load(Ordering::SeqCst) == stamp {
        let mut socket = match listener.accept() {
          Ok((socket, _)) => socket,
          Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => { std::thread::sleep(Duration::from_millis(50)); continue; },
          Err(_) => break,
        };
        // Only one local controller is retained; unauthenticated connections expire quickly.
        let _ = socket.set_read_timeout(Some(Duration::from_secs(3)));
        let _ = socket.set_write_timeout(Some(Duration::from_secs(2)));
        let Ok(reader_socket) = socket.try_clone() else { continue };
        let mut reader = BufReader::new(reader_socket);
        let mut line = String::new();
        use std::io::Read;
        if reader.by_ref().take(4097).read_line(&mut line).is_err() || line.len() > 4096 { continue }
        let Ok(auth) = serde_json::from_str::<Value>(&line) else { continue };
        let supplied = auth["token"].as_str().unwrap_or("");
        let same = supplied.len() == token.len() && supplied.bytes().zip(token.bytes()).fold(0u8, |acc,(a,b)| acc | (a^b)) == 0;
        if auth["type"] != "auth" || auth["userId"] != user_id || !same { continue }
        if send(&mut socket, &json!({"type":"ready","deviceId":device_id})).is_err() { continue }
        let Ok(writer) = socket.try_clone() else { continue };
        { let mut peers = clients.lock().unwrap(); for old in peers.drain(..) { let _ = old.shutdown(Shutdown::Both); } peers.push(writer); }
        let generation = generation.clone();
        let app = app.clone();
        std::thread::spawn(move || {
          let _ = reader.get_ref().set_read_timeout(None);
          while generation.load(Ordering::SeqCst) == stamp {
            let mut line = String::new();
            if reader.by_ref().take(240002).read_line(&mut line).unwrap_or(0) == 0 || line.len() > 240001 { break }
            let Ok(message) = serde_json::from_str::<Value>(&line) else { break };
            if message["type"] == "player_command" { let _ = app.emit("rubix:local-command", message["payload"].clone()); }
          }
          // EOF or invalid data must close every clone so Launcher sees offline,
          // not a writable socket whose command reader has silently stopped.
          let _ = reader.get_ref().shutdown(Shutdown::Both);
        });
      }
    });
    Ok(())
}
#[tauri::command]
pub fn local_connect_publish(event: String, payload: Value, state: tauri::State<'_, LocalConnect>) -> Result<(), String> {
    if !["player_state","player_ack","player_progress","player_library"].contains(&event.as_str()) || payload.to_string().len() > 240000 { return Err("Invalid IPC event".into()) }
    let message = json!({"type":event,"payload":payload});
    state.clients.lock().unwrap().retain_mut(|s| send(s, &message).is_ok());
    Ok(())
}
#[tauri::command]
pub fn local_connect_stop(state: tauri::State<'_, LocalConnect>) {
    state.generation.fetch_add(1, Ordering::SeqCst);
    for client in state.clients.lock().unwrap().drain(..) { let _ = client.shutdown(Shutdown::Both); }
    if let Some(file) = state.file.lock().unwrap().take() { let _ = fs::remove_file(file); }
}
