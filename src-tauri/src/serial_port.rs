use serde::Serialize;
use serialport::{DataBits, Parity, SerialPort, SerialPortType, StopBits};
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

struct ActiveSerial {
    writer: Box<dyn SerialPort>,
    stop_flag: Arc<AtomicBool>,
}

#[derive(Default)]
pub struct SerialPortState {
    conn: Mutex<Option<ActiveSerial>>,
}

#[derive(Clone, Serialize)]
pub struct SerialPortItem {
    pub name: String,
    pub description: String,
}

#[derive(Clone, Serialize)]
pub struct SerialRxPayload {
    pub text: String,
    pub hex: String,
}

#[derive(Clone, Serialize)]
pub struct SerialStatusPayload {
    pub open: bool,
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
pub fn serial_list_ports() -> Result<Vec<SerialPortItem>, String> {
    let ports = serialport::available_ports()
        .map_err(|e| format!("Gagal membaca daftar COM port: {}", e))?;

    let mut list: Vec<SerialPortItem> = ports
        .into_iter()
        .map(|p| {
            let desc = match p.port_type {
                SerialPortType::UsbPort(info) => {
                    let product = info.product.unwrap_or_else(|| "USB Serial".into());
                    format!("{} ({})", p.port_name, product)
                }
                SerialPortType::BluetoothPort => format!("{} (Bluetooth)", p.port_name),
                SerialPortType::PciPort => format!("{} (PCI)", p.port_name),
                SerialPortType::Unknown => p.port_name.clone(),
            };
            SerialPortItem {
                name: p.port_name,
                description: desc,
            }
        })
        .collect();

    list.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(list)
}

#[tauri::command]
pub fn serial_open(
    app: AppHandle,
    state: State<'_, SerialPortState>,
    port_name: String,
    baud_rate: u32,
    data_bits: String,
    parity: String,
    stop_bits: String,
) -> Result<String, String> {
    // Tutup koneksi lama jika masih aktif
    {
        let mut guard = state.conn.lock().map_err(|e| e.to_string())?;
        if let Some(old) = guard.take() {
            old.stop_flag.store(true, Ordering::Relaxed);
        }
    }

    let db = match data_bits.as_str() {
        "5" => DataBits::Five,
        "6" => DataBits::Six,
        "7" => DataBits::Seven,
        _ => DataBits::Eight,
    };

    let par = match parity.as_str() {
        "Even" => Parity::Even,
        "Odd" => Parity::Odd,
        _ => Parity::None,
    };

    let sb = match stop_bits.as_str() {
        "2" => StopBits::Two,
        _ => StopBits::One,
    };

    let port = serialport::new(port_name.trim(), baud_rate)
        .data_bits(db)
        .parity(par)
        .stop_bits(sb)
        .timeout(Duration::from_millis(50))
        .open()
        .map_err(|e| format!("Gagal membuka {}: {}", port_name, e))?;

    let mut reader = port
        .try_clone()
        .map_err(|e| format!("Gagal duplikasi handle serial: {}", e))?;

    let stop_flag = Arc::new(AtomicBool::new(false));
    let reader_stop = stop_flag.clone();
    let app_handle = app.clone();
    let port_clone = port_name.clone();

    // Thread pembaca serial agar tidak memblokir runtime async Tokio
    std::thread::spawn(move || {
        let mut buf = [0u8; 2048];

        while !reader_stop.load(Ordering::Relaxed) {
            match reader.read(&mut buf) {
                Ok(n) if n > 0 => {
                    let chunk = &buf[..n];
                    let payload = SerialRxPayload {
                        text: String::from_utf8_lossy(chunk).into_owned(),
                        hex: bytes_to_hex(chunk),
                    };
                    let _ = app_handle.emit("serial-rx", payload);
                }
                Ok(_) => {}
                Err(ref e) if e.kind() == std::io::ErrorKind::TimedOut => {}
                Err(e) => {
                    if !reader_stop.load(Ordering::Relaxed) {
                        let _ = app_handle.emit(
                            "serial-status",
                            SerialStatusPayload {
                                open: false,
                                message: format!("Koneksi {} terputus: {}", port_clone, e),
                            },
                        );
                    }
                    break;
                }
            }
        }
    });

    {
        let mut guard = state.conn.lock().map_err(|e| e.to_string())?;
        *guard = Some(ActiveSerial {
            writer: port,
            stop_flag,
        });
    }

    Ok(format!(
        "Port {} dibuka ({} bps, {}{}{})",
        port_name,
        baud_rate,
        data_bits,
        parity.chars().next().unwrap_or('N'),
        stop_bits
    ))
}

#[tauri::command]
pub fn serial_send(
    state: State<'_, SerialPortState>,
    data: String,
    line_ending: String,
    send_format: String,
) -> Result<SerialRxPayload, String> {
    let bytes = crate::payload::encode_payload(&data, &line_ending, &send_format)?;

    let mut guard = state.conn.lock().map_err(|e| e.to_string())?;
    let active = guard
        .as_mut()
        .ok_or_else(|| "COM Port belum dibuka".to_string())?;

    active
        .writer
        .write_all(&bytes)
        .map_err(|e| format!("Gagal menulis ke serial port: {}", e))?;
    let _ = active.writer.flush();

    Ok(SerialRxPayload {
        text: String::from_utf8_lossy(&bytes).into_owned(),
        hex: crate::payload::bytes_to_hex(&bytes),
    })
}

#[tauri::command]
pub fn serial_close(state: State<'_, SerialPortState>) -> Result<String, String> {
    let mut guard = state.conn.lock().map_err(|e| e.to_string())?;
    if let Some(active) = guard.take() {
        active.stop_flag.store(true, Ordering::Relaxed);
        Ok("COM Port ditutup".into())
    } else {
        Ok("Tidak ada port yang terbuka".into())
    }
}