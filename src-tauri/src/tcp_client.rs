use serde::Serialize;
use std::sync::Mutex;
use std::time::Duration;
use tauri::async_runtime::JoinHandle; // <-- Ganti dari tokio::task::JoinHandle
use tauri::{AppHandle, Emitter, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::mpsc;

struct ActiveConnection {
    tx: mpsc::Sender<Vec<u8>>,
    task: JoinHandle<()>,
}

#[derive(Default)]
pub struct TcpClientState {
    conn: Mutex<Option<ActiveConnection>>,
}

#[derive(Clone, Serialize)]
pub struct TcpRxPayload {
    pub text: String,
    pub hex: String,
}

#[derive(Clone, Serialize)]
pub struct TcpStatusPayload {
    pub connected: bool,
    pub message: String,
}

fn bytes_to_hex(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|b| format!("{:02X}", b))
        .collect::<Vec<_>>()
        .join(" ")
}


#[tauri::command]
pub async fn tcp_client_connect(
    app: AppHandle,
    state: State<'_, TcpClientState>,
    host: String,
    port: u16,
) -> Result<String, String> {
    // Tutup koneksi lama jika masih ada
    {
        let mut guard = state.conn.lock().map_err(|e| e.to_string())?;
        if let Some(old) = guard.take() {
            old.task.abort();
        }
    }

    let addr = format!("{}:{}", host.trim(), port);
    let stream = tokio::time::timeout(Duration::from_secs(5), TcpStream::connect(&addr))
        .await
        .map_err(|_| format!("Timeout menghubungkan ke {}", addr))?
        .map_err(|e| format!("Gagal terhubung ke {}: {}", addr, e))?;

    let _ = stream.set_nodelay(true);
    let (mut reader, mut writer) = stream.into_split();
    let (tx, mut rx) = mpsc::channel::<Vec<u8>>(64);

    let app_handle = app.clone();
    let addr_clone = addr.clone();

    let task = tauri::async_runtime::spawn(async move {
        let mut buf = [0u8; 4096];

        loop {
            tokio::select! {
                // Jalur Baca (RX dari perangkat/server)
                read_res = reader.read(&mut buf) => {
                    match read_res {
                        Ok(0) => {
                            let _ = app_handle.emit("tcp-client-status", TcpStatusPayload {
                                connected: false,
                                message: format!("Koneksi ditutup oleh remote host ({})", addr_clone),
                            });
                            break;
                        }
                        Ok(n) => {
                            let chunk = &buf[..n];
                            let payload = TcpRxPayload {
                                text: String::from_utf8_lossy(chunk).into_owned(),
                                hex: bytes_to_hex(chunk),
                            };
                            let _ = app_handle.emit("tcp-client-rx", payload);
                        }
                        Err(e) => {
                            let _ = app_handle.emit("tcp-client-status", TcpStatusPayload {
                                connected: false,
                                message: format!("Error baca socket: {}", e),
                            });
                            break;
                        }
                    }
                }

                // Jalur Tulis (TX dari React ke perangkat/server)
                Some(outgoing) = rx.recv() => {
                    if let Err(e) = writer.write_all(&outgoing).await {
                        let _ = app_handle.emit("tcp-client-status", TcpStatusPayload {
                            connected: false,
                            message: format!("Gagal mengirim data: {}", e),
                        });
                        break;
                    }
                    let _ = writer.flush().await;
                }
            }
        }
    });

    {
        let mut guard = state.conn.lock().map_err(|e| e.to_string())?;
        *guard = Some(ActiveConnection { tx, task });
    }

    Ok(format!("Terhubung ke {}", addr))
}

#[tauri::command]
pub async fn tcp_client_send(
    state: State<'_, TcpClientState>,
    data: String,
    line_ending: String,
    send_format: String,
) -> Result<TcpRxPayload, String> {
    let bytes = crate::payload::encode_payload(&data, &line_ending, &send_format)?;

    let sender = {
        let guard = state.conn.lock().map_err(|e| e.to_string())?;
        guard
            .as_ref()
            .map(|c| c.tx.clone())
            .ok_or_else(|| "TCP Client belum terhubung".to_string())?
    };

    sender
        .send(bytes.clone())
        .await
        .map_err(|_| "Channel pengiriman tertutup".to_string())?;

    Ok(TcpRxPayload {
        text: String::from_utf8_lossy(&bytes).into_owned(),
        hex: crate::payload::bytes_to_hex(&bytes),
    })
}
#[tauri::command]
pub fn tcp_client_disconnect(state: State<'_, TcpClientState>) -> Result<String, String> {
    let mut guard = state.conn.lock().map_err(|e| e.to_string())?;
    if let Some(active) = guard.take() {
        active.task.abort();
        Ok("Koneksi TCP Client diputus".into())
    } else {
        Ok("Tidak ada koneksi aktif".into())
    }
}