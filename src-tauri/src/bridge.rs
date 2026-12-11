use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{mpsc, watch};

type ClientMap = Arc<Mutex<HashMap<String, mpsc::Sender<Vec<u8>>>>>;

struct ActiveBridge {
    task: JoinHandle<()>,
    shutdown_tx: watch::Sender<bool>,
    inject_a_tx: mpsc::Sender<Vec<u8>>,
    inject_b_tx: mpsc::Sender<Vec<u8>>,
}

impl Drop for ActiveBridge {
    fn drop(&mut self) {
        let _ = self.shutdown_tx.send(true);
        self.task.abort();
    }
}

#[derive(Default)]
pub struct BridgeState {
    session: Mutex<Option<ActiveBridge>>,
}

#[derive(Clone, Serialize)]
pub struct BridgeTrafficPayload {
    pub direction: String, // "A_TO_B" | "B_TO_A"
    pub source: String,
    pub text: String,
    pub hex: String,
}

#[derive(Clone, Serialize)]
pub struct BridgeStatusPayload {
    pub active: bool,
    pub message: String,
    pub client_count: usize,
}

fn bytes_to_hex(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|b| format!("{:02X}", b))
        .collect::<Vec<_>>()
        .join(" ")
}


#[tauri::command]
pub async fn bridge_start(
    app: AppHandle,
    state: State<'_, BridgeState>,
    mode: String,
    host_a: String,
    port_a: u16,
    host_b: String,
    port_b: u16,
) -> Result<String, String> {
    // Hentikan sesi bridge sebelumnya jika masih berjalan
    {
        let mut guard = state.session.lock().map_err(|e| e.to_string())?;
        guard.take();
    }

    let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
    let (inject_a_tx, mut inject_a_rx) = mpsc::channel::<Vec<u8>>(64);
    let (inject_b_tx, mut inject_b_rx) = mpsc::channel::<Vec<u8>>(64);

    let addr_a = format!("{}:{}", host_a.trim(), port_a);
    let addr_b = format!("{}:{}", host_b.trim(), port_b);
    let app_handle = app.clone();

    if mode == "server_to_client" {
        // 1. Hubungkan ke Target TCP Server (Side B)
        let stream_b = tokio::time::timeout(Duration::from_secs(5), TcpStream::connect(&addr_b))
            .await
            .map_err(|_| format!("Timeout menghubungkan ke Side B ({})", addr_b))?
            .map_err(|e| format!("Gagal terhubung ke Side B ({}): {}", addr_b, e))?;
        let _ = stream_b.set_nodelay(true);

        // 2. Buka Listener TCP Server (Side A)
        let listener_a = TcpListener::bind(&addr_a)
            .await
            .map_err(|e| format!("Gagal bind Side A ({}): {}", addr_a, e))?;

        let (mut reader_b, mut writer_b) = stream_b.into_split();
        let clients_a: ClientMap = Arc::new(Mutex::new(HashMap::new()));
        let (from_clients_tx, mut from_clients_rx) = mpsc::channel::<(String, Vec<u8>)>(128);

        let addr_a_clone = addr_a.clone();
        let addr_b_clone = addr_b.clone();

        let task = tauri::async_runtime::spawn(async move {
            let mut buf_b = [0u8; 4096];

            loop {
                tokio::select! {
                    _ = shutdown_rx.changed() => {
                        break;
                    }

                    // Terima client baru pada Side A (Server)
                    accept_res = listener_a.accept() => {
                        if let Ok((stream_client, peer_addr)) = accept_res {
                            let _ = stream_client.set_nodelay(true);
                            let peer_str = peer_addr.to_string();
                            let (mut c_reader, mut c_writer) = stream_client.into_split();
                            let (c_tx, mut c_rx) = mpsc::channel::<Vec<u8>>(64);

                            let count = {
                                if let Ok(mut map) = clients_a.lock() {
                                    map.insert(peer_str.clone(), c_tx);
                                    map.len()
                                } else {
                                    0
                                }
                            };

                            let _ = app_handle.emit("bridge-status", BridgeStatusPayload {
                                active: true,
                                message: format!("[Side A] Client terhubung: {}", peer_str),
                                client_count: count,
                            });

                            let to_b_forwarder = from_clients_tx.clone();
                            let clients_cleanup = clients_a.clone();
                            let app_client = app_handle.clone();
                            let peer_clone = peer_str.clone();
                            let mut client_shutdown = shutdown_rx.clone();

                            tauri::async_runtime::spawn(async move {
                                let mut c_buf = [0u8; 4096];
                                loop {
                                    tokio::select! {
                                        _ = client_shutdown.changed() => break,
                                        read_res = c_reader.read(&mut c_buf) => {
                                            match read_res {
                                                Ok(0) | Err(_) => break,
                                                Ok(n) => {
                                                    let data = c_buf[..n].to_vec();
                                                    if to_b_forwarder.send((peer_clone.clone(), data)).await.is_err() {
                                                        break;
                                                    }
                                                }
                                            }
                                        }
                                        Some(reply_bytes) = c_rx.recv() => {
                                            if c_writer.write_all(&reply_bytes).await.is_err() {
                                                break;
                                            }
                                            let _ = c_writer.flush().await;
                                        }
                                    }
                                }

                                let remaining = {
                                    if let Ok(mut map) = clients_cleanup.lock() {
                                        map.remove(&peer_clone);
                                        map.len()
                                    } else {
                                        0
                                    }
                                };

                                if !*client_shutdown.borrow() {
                                    let _ = app_client.emit("bridge-status", BridgeStatusPayload {
                                        active: true,
                                        message: format!("[Side A] Client terputus: {}", peer_clone),
                                        client_count: remaining,
                                    });
                                }
                            });
                        }
                    }

                    // Teruskan data dari Client Side A -> Server Side B
                    Some((peer_src, data)) = from_clients_rx.recv() => {
                        if let Err(e) = writer_b.write_all(&data).await {
                            let _ = app_handle.emit("bridge-status", BridgeStatusPayload {
                                active: false,
                                message: format!("Koneksi Side B ({}) terputus: {}", addr_b_clone, e),
                                client_count: 0,
                            });
                            break;
                        }
                        let _ = writer_b.flush().await;

                        let _ = app_handle.emit("bridge-traffic", BridgeTrafficPayload {
                            direction: "A_TO_B".into(),
                            source: peer_src,
                            text: String::from_utf8_lossy(&data).into_owned(),
                            hex: bytes_to_hex(&data),
                        });
                    }

                    // Teruskan balasan dari Server Side B -> semua Client di Side A
                    read_b = reader_b.read(&mut buf_b) => {
                        match read_b {
                            Ok(0) | Err(_) => {
                                let _ = app_handle.emit("bridge-status", BridgeStatusPayload {
                                    active: false,
                                    message: format!("Remote Side B ({}) menutup koneksi", addr_b_clone),
                                    client_count: 0,
                                });
                                break;
                            }
                            Ok(n) => {
                                let chunk = buf_b[..n].to_vec();
                                let senders: Vec<mpsc::Sender<Vec<u8>>> = clients_a
                                    .lock()
                                    .map(|m| m.values().cloned().collect())
                                    .unwrap_or_default();

                                for s in senders {
                                    let _ = s.send(chunk.clone()).await;
                                }

                                let _ = app_handle.emit("bridge-traffic", BridgeTrafficPayload {
                                    direction: "B_TO_A".into(),
                                    source: addr_b_clone.clone(),
                                    text: String::from_utf8_lossy(&chunk).into_owned(),
                                    hex: bytes_to_hex(&chunk),
                                });
                            }
                        }
                    }

                    // Injeksi manual ke Side B
                    Some(manual_b) = inject_b_rx.recv() => {
                        if writer_b.write_all(&manual_b).await.is_ok() {
                            let _ = writer_b.flush().await;
                            let _ = app_handle.emit("bridge-traffic", BridgeTrafficPayload {
                                direction: "A_TO_B".into(),
                                source: "Manual TX".into(),
                                text: String::from_utf8_lossy(&manual_b).into_owned(),
                                hex: bytes_to_hex(&manual_b),
                            });
                        }
                    }

                    // Injeksi manual ke Side A (Client)
                    Some(manual_a) = inject_a_rx.recv() => {
                        let senders: Vec<mpsc::Sender<Vec<u8>>> = clients_a
                            .lock()
                            .map(|m| m.values().cloned().collect())
                            .unwrap_or_default();

                        for s in senders {
                            let _ = s.send(manual_a.clone()).await;
                        }

                        let _ = app_handle.emit("bridge-traffic", BridgeTrafficPayload {
                            direction: "B_TO_A".into(),
                            source: "Manual TX".into(),
                            text: String::from_utf8_lossy(&manual_a).into_owned(),
                            hex: bytes_to_hex(&manual_a),
                        });
                    }
                }
            }
        });

        let mut guard = state.session.lock().map_err(|e| e.to_string())?;
        *guard = Some(ActiveBridge {
            task,
            shutdown_tx,
            inject_a_tx,
            inject_b_tx,
        });

        Ok(format!(
            "Bridge aktif: Server {} -> Client {}",
            addr_a_clone, addr_b
        ))
    } else {
        // Mode: client_to_client (Client A <-> Client B)
        let stream_a = tokio::time::timeout(Duration::from_secs(5), TcpStream::connect(&addr_a))
            .await
            .map_err(|_| format!("Timeout menghubungkan ke Side A ({})", addr_a))?
            .map_err(|e| format!("Gagal terhubung ke Side A ({}): {}", addr_a, e))?;
        let _ = stream_a.set_nodelay(true);

        let stream_b = tokio::time::timeout(Duration::from_secs(5), TcpStream::connect(&addr_b))
            .await
            .map_err(|_| format!("Timeout menghubungkan ke Side B ({})", addr_b))?
            .map_err(|e| format!("Gagal terhubung ke Side B ({}): {}", addr_b, e))?;
        let _ = stream_b.set_nodelay(true);

        let (mut reader_a, mut writer_a) = stream_a.into_split();
        let (mut reader_b, mut writer_b) = stream_b.into_split();

        let addr_a_clone = addr_a.clone();
        let addr_b_clone = addr_b.clone();

        let task = tauri::async_runtime::spawn(async move {
            let mut buf_a = [0u8; 4096];
            let mut buf_b = [0u8; 4096];

            loop {
                tokio::select! {
                    _ = shutdown_rx.changed() => {
                        break;
                    }

                    // Data masuk dari Side A -> diteruskan ke Side B
                    res_a = reader_a.read(&mut buf_a) => {
                        match res_a {
                            Ok(0) | Err(_) => {
                                let _ = app_handle.emit("bridge-status", BridgeStatusPayload {
                                    active: false,
                                    message: format!("Koneksi Side A ({}) terputus", addr_a_clone),
                                    client_count: 0,
                                });
                                break;
                            }
                            Ok(n) => {
                                let chunk = &buf_a[..n];
                                if let Err(e) = writer_b.write_all(chunk).await {
                                    let _ = app_handle.emit("bridge-status", BridgeStatusPayload {
                                        active: false,
                                        message: format!("Gagal meneruskan ke Side B ({}): {}", addr_b_clone, e),
                                        client_count: 0,
                                    });
                                    break;
                                }
                                let _ = writer_b.flush().await;

                                let _ = app_handle.emit("bridge-traffic", BridgeTrafficPayload {
                                    direction: "A_TO_B".into(),
                                    source: addr_a_clone.clone(),
                                    text: String::from_utf8_lossy(chunk).into_owned(),
                                    hex: bytes_to_hex(chunk),
                                });
                            }
                        }
                    }

                    // Data masuk dari Side B -> diteruskan ke Side A
                    res_b = reader_b.read(&mut buf_b) => {
                        match res_b {
                            Ok(0) | Err(_) => {
                                let _ = app_handle.emit("bridge-status", BridgeStatusPayload {
                                    active: false,
                                    message: format!("Koneksi Side B ({}) terputus", addr_b_clone),
                                    client_count: 0,
                                });
                                break;
                            }
                            Ok(n) => {
                                let chunk = &buf_b[..n];
                                if let Err(e) = writer_a.write_all(chunk).await {
                                    let _ = app_handle.emit("bridge-status", BridgeStatusPayload {
                                        active: false,
                                        message: format!("Gagal meneruskan ke Side A ({}): {}", addr_a_clone, e),
                                        client_count: 0,
                                    });
                                    break;
                                }
                                let _ = writer_a.flush().await;

                                let _ = app_handle.emit("bridge-traffic", BridgeTrafficPayload {
                                    direction: "B_TO_A".into(),
                                    source: addr_b_clone.clone(),
                                    text: String::from_utf8_lossy(chunk).into_owned(),
                                    hex: bytes_to_hex(chunk),
                                });
                            }
                        }
                    }

                    // Injeksi manual ke Side B
                    Some(manual_b) = inject_b_rx.recv() => {
                        if writer_b.write_all(&manual_b).await.is_ok() {
                            let _ = writer_b.flush().await;
                            let _ = app_handle.emit("bridge-traffic", BridgeTrafficPayload {
                                direction: "A_TO_B".into(),
                                source: "Manual TX".into(),
                                text: String::from_utf8_lossy(&manual_b).into_owned(),
                                hex: bytes_to_hex(&manual_b),
                            });
                        }
                    }

                    // Injeksi manual ke Side A
                    Some(manual_a) = inject_a_rx.recv() => {
                        if writer_a.write_all(&manual_a).await.is_ok() {
                            let _ = writer_a.flush().await;
                            let _ = app_handle.emit("bridge-traffic", BridgeTrafficPayload {
                                direction: "B_TO_A".into(),
                                source: "Manual TX".into(),
                                text: String::from_utf8_lossy(&manual_a).into_owned(),
                                hex: bytes_to_hex(&manual_a),
                            });
                        }
                    }
                }
            }
        });

        let mut guard = state.session.lock().map_err(|e| e.to_string())?;
        *guard = Some(ActiveBridge {
            task,
            shutdown_tx,
            inject_a_tx,
            inject_b_tx,
        });

        Ok(format!(
            "Bridge aktif: Client {} <-> Client {}",
            addr_a, addr_b
        ))
    }
}


#[tauri::command]
pub async fn bridge_send(
    state: State<'_, BridgeState>,
    target: String,
    data: String,
    line_ending: String,
    send_format: String,
) -> Result<(), String> {
    let bytes = crate::payload::encode_payload(&data, &line_ending, &send_format)?;

    let sender = {
        let guard = state.session.lock().map_err(|e| e.to_string())?;
        let active = guard
            .as_ref()
            .ok_or_else(|| "Bridge belum aktif".to_string())?;
        if target == "A" {
            active.inject_a_tx.clone()
        } else {
            active.inject_b_tx.clone()
        }
    };

    sender
        .send(bytes)
        .await
        .map_err(|_| "Channel bridge tertutup".to_string())
}

#[tauri::command]
pub fn bridge_stop(state: State<'_, BridgeState>) -> Result<String, String> {
    let mut guard = state.session.lock().map_err(|e| e.to_string())?;
    if guard.take().is_some() {
        Ok("Bridge dihentikan".into())
    } else {
        Ok("Bridge tidak sedang berjalan".into())
    }
}