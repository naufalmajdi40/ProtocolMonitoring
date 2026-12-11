mod bridge;
mod payload;
mod serial_port;
mod tcp_client;
mod tcp_server;

use bridge::{bridge_send, bridge_start, bridge_stop, BridgeState};
use serial_port::{
    serial_close, serial_list_ports, serial_open, serial_send, SerialPortState,
};
use tcp_client::{
    tcp_client_connect, tcp_client_disconnect, tcp_client_send, TcpClientState,
};
use tcp_server::{
    tcp_server_send, tcp_server_start, tcp_server_stop, TcpServerState,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(TcpClientState::default())
        .manage(TcpServerState::default())
        .manage(SerialPortState::default())
        .manage(BridgeState::default())
        .invoke_handler(tauri::generate_handler![
            tcp_client_connect,
            tcp_client_send,
            tcp_client_disconnect,
            tcp_server_start,
            tcp_server_send,
            tcp_server_stop,
            serial_list_ports,
            serial_open,
            serial_send,
            serial_close,
            bridge_start,
            bridge_send,
            bridge_stop,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}