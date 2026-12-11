use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::mpsc;

type ClientMap = Arc<Mutex<HashMap<String, mpsc::Sender<Vec<u8>>>>>;

struct ActiveServer {
    task: JoinHandle<()>,
    clients: ClientMap,
}

#[derive(Default)]
pub struct TcpServerState {
    server: Mutex<Option<ActiveServer>>,
}

#[derive(Clone, Serialize)]
pub struct ServerRxPayload {
    pub client_addr: String,
    pub text: String,
    pub hex: String,
}

#[derive(Clone, Serialize)]
pub struct ServerStatusPayload {
    pub listening: bool,
    pub message: String,
    pub clients: Vec<String>,
}

fn bytes_to_hex(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|b| format!("{:02X}", b))
        .collect::<Vec<_>>()
        .join(" ")
}


fn snapshot_clients(clients: &ClientMap) -> Vec<String> {
    clients
        .lock()
        .map(|map| map.keys().cloned().collect())
        .unwrap_or_default()
}

#[tauri::command]
pub async fn tcp_server_start(
    app: AppHandle,
    state: State<'_, TcpServerState>,
    bind_ip: String,
    port: u16,
) -> Result<String, String> {
    // Hentikan server lama jika masih aktif
    {
        let mut guard = state.server.lock().map_err(|e| e.to_string())?;
        if let Some(old) = guard.take() {
            old.task.abort();
        }
    }

    let addr = format!("{}:{}", bind_ip.trim(), port);
    let listener = TcpListener::bind(&addr)
        .await
        .map_err(|e| format!("Gagal bind ke {}: {}", addr, e))?;

    let clients: ClientMap = Arc::new(Mutex::new(HashMap::new()));
    let clients_for_listener = clients.clone();
    let app_handle = app.clone();
    let addr_clone = addr.clone();

    let task = tauri::async_runtime::spawn(async move {
        loop {
            match listener.accept().await {
                Ok((stream, peer_addr)) => {
                    let _ = stream.set_nodelay(true);
                    let peer_str = peer_addr.to_string();
                    let (mut reader, mut writer) = stream.into_split();
                    let (tx, mut rx) = mpsc::channel::<Vec<u8>>(64);

                    // Daftarkan client baru ke daftar aktif
                    if let Ok(mut map) = clients_for_listener.lock() {
                        map.insert(peer_str.clone(), tx);
                    }

                    let current_list = snapshot_clients(&clients_for_listener);
                    let _ = app_handle.emit(
                        "tcp-server-status",
                        ServerStatusPayload {
                            listening: true,
                            message: format!("Client terhubung: {}", peer_str),
                            clients: current_list,
                        },
                    );

                    let app_client = app_handle.clone();
                    let clients_for_task = clients_for_listener.clone();
                    let peer_clone = peer_str.clone();

                    // Jalankan task khusus untuk menangani RX & TX client ini
                    tauri::async_runtime::spawn(async move {
                        let mut buf = [0u8; 4096];

                        loop {
                            tokio::select! {
                                read_res = reader.read(&mut buf) => {
                                    match read_res {
                                        Ok(0) | Err(_) => {
                                            break;
                                        }
                                        Ok(n) => {
                                            let chunk = &buf[..n];
                                            let payload = ServerRxPayload {
                                                client_addr: peer_clone.clone(),
                                                text: String::from_utf8_lossy(chunk).into_owned(),
                                                hex: bytes_to_hex(chunk),
                                            };
                                            let _ = app_client.emit("tcp-server-rx", payload);
                                        }
                                    }
                                }

                                Some(outgoing) = rx.recv() => {
                                    if writer.write_all(&outgoing).await.is_err() {
                                        break;
                                    }
                                    let _ = writer.flush().await;
                                }
                            }
                        }

                        // Hapus client saat terputus
                        if let Ok(mut map) = clients_for_task.lock() {
                            map.remove(&peer_clone);
                        }

                        let updated_list = snapshot_clients(&clients_for_task);
                        let _ = app_client.emit(
                            "tcp-server-status",
                            ServerStatusPayload {
                                listening: true,
                                message: format!("Client terputus: {}", peer_clone),
                                clients: updated_list,
                            },
                        );
                    });
                }
                Err(e) => {
                    let _ = app_handle.emit(
                        "tcp-server-status",
                        ServerStatusPayload {
                            listening: false,
                            message: format!("Error listener pada {}: {}", addr_clone, e),
                            clients: vec![],
                        },
                    );
                    break;
                }
            }
        }
    });

    {
        let mut guard = state.server.lock().map_err(|e| e.to_string())?;
        *guard = Some(ActiveServer { task, clients });
    }

    Ok(format!("Listening pada {}...", addr))
}

#[tauri::command]
pub async fn tcp_server_send(
    state: State<'_, TcpServerState>,
    data: String,
    line_ending: String,
    send_format: String,
    target_client: Option<String>,
) -> Result<ServerRxPayload, String> {
    let bytes = crate::payload::encode_payload(&data, &line_ending, &send_format)?;

    let targets: Vec<(String, mpsc::Sender<Vec<u8>>)> = {
        let guard = state.server.lock().map_err(|e| e.to_string())?;
        let active = guard
            .as_ref()
            .ok_or_else(|| "TCP Socket Server belum berjalan".to_string())?;

        let map = active.clients.lock().map_err(|e| e.to_string())?;
        if map.is_empty() {
            return Err("Belum ada client yang terhubung".into());
        }

        match target_client {
            Some(ref addr) if !addr.is_empty() && addr != "ALL" => {
                let sender = map
                    .get(addr)
                    .cloned()
                    .ok_or_else(|| format!("Client {} sudah terputus", addr))?;
                vec![(addr.clone(), sender)]
            }
            _ => map.iter().map(|(k, v)| (k.clone(), v.clone())).collect(),
        }
    };

    let label = if targets.len() == 1 {
        targets[0].0.clone()
    } else {
        format!("ALL ({} clients)", targets.len())
    };

    for (_, sender) in targets {
        let _ = sender.send(bytes.clone()).await;
    }

    Ok(ServerRxPayload {
        client_addr: label,
        text: String::from_utf8_lossy(&bytes).into_owned(),
        hex: crate::payload::bytes_to_hex(&bytes),
    })
}
#[tauri::command]
pub fn tcp_server_stop(state: State<'_, TcpServerState>) -> Result<String, String> {
    let mut guard = state.server.lock().map_err(|e| e.to_string())?;
    if let Some(active) = guard.take() {
        if let Ok(mut map) = active.clients.lock() {
            map.clear();
        }
        active.task.abort();
        Ok("TCP Socket Server dihentikan".into())
    } else {
        Ok("Server tidak sedang berjalan".into())
    }
}