# ProMon — Protocol & Serial Communication Monitor

![Tauri](https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-Tokio%20Async-000000?style=flat-square&logo=rust&logoColor=white)
![React](https://img.shields.io/badge/React-18+-61DAFB?style=flat-square&logo=react&logoColor=black)
![Mantine](https://img.shields.io/badge/Mantine-v7-339AF0?style=flat-square&logo=mantine&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)

**ProMon** adalah aplikasi desktop ringan dan responsif untuk memantau, menguji, serta menjembatani komunikasi jaringan TCP/IP dan perangkat serial (COM Port) secara *real-time*. Dikembangkan oleh **naufalmajdi40** untuk kebutuhan *debugging* protokol industri, pengembangan IoT, dan integrasi perangkat keras.

---

## Fitur Utama

### 1. Konektivitas Multi-Mode
* **TCP Client:** Terhubung ke server atau perangkat berbasis TCP/IP dengan pemantauan status koneksi *real-time*.
* **TCP Socket Server:** Membuka *listener* multi-client pada port lokal, memantau daftar *client* aktif (`IP:Port`), serta mengirim balasan secara *broadcast* maupun ke *client* tertentu.
* **Serial Monitor (COM Port):** Deteksi otomatis port serial aktif (USB-to-Serial, Bluetooth, PCI) dengan pengaturan lengkap **Baud Rate**, **Data Bits**, **Parity**, dan **Stop Bits**.
* **Real-Time TCP Bridge:** Menjembatani lalu lintas paket data dua arah secara langsung dengan dukungan injeksi paket manual ke Side A maupun Side B:
  * **TCP Server → TCP Client**
  * **TCP Client ↔ TCP Client**

### 2. Terminal Console & Format Data Fleksibel
* **3 Mode Tampilan Output Log (`ASCII`, `HEX`, `MIX`):**
  * `ASCII`: Menampilkan teks mentah apa adanya.
  * `HEX`: Menampilkan seluruh byte dalam format heksadesimal (`02 48 49 0D 0A 03`).
  * `MIX`: Menggabungkan teks *printable* dengan byte kontrol/non-printable berformat **`{01}`** (contoh: `{02}OK{0D}{0A}{03}`) lengkap dengan sorotan warna.
* **3 Mode Pengiriman Payload (`ASCII`, `HEX`, `Mix`):** Mendukung penyisipan byte hex langsung di tengah string pada mode `Mix` menggunakan sintaks `{XX}` (contoh: `{02}PING{03}`).
* **5 Slot Quick-Send & Multi-line Textarea:** Simpan hingga 5 *command* siap kirim per tab (tekan `Enter` untuk kirim) atau gunakan mode `Textarea` (`Ctrl + Enter`), dilengkapi fitur **Auto-Send** dengan interval milidetik yang dapat diatur.
* **Performa Stabil untuk Frekuensi Tinggi:** Pembatasan otomatis buffer hingga **1.000 baris log terakhir**, pengaturan ukuran teks (`S` / `M` / `L`), dan tombol **Maximize Log** untuk memperluas area terminal.

### 3. Persistensi & Ekspor Data
* **Auto-Save Konfigurasi:** Pengaturan IP, Port, parameter Serial, 5 slot input TX, mode tampilan, tab terakhir yang dibuka, serta 12 pilihan warna tema (`Dark` / `Light` mode) tersimpan otomatis di `localStorage`.
* **Export Log (`.txt` & `.csv`):** Simpan riwayat komunikasi RX/TX melalui dialog *Save* bawaan sistem operasi beserta notifikasi status.

---

## Tech Stack

* **Backend:** Rust, Tauri v2, Tokio (Async TCP Networking), `serialport`
* **Frontend:** React, Mantine UI (`@mantine/core`, `@mantine/notifications`), Tailwind CSS v4, Tabler Icons
* **Plugins:** `@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-fs`

---

## Struktur Proyek

```text
promon/
├── src/                        # Frontend React
│   ├── components/
│   │   ├── TcpClientView.jsx   # Tab TCP Client
│   │   ├── TcpServerView.jsx   # Tab TCP Socket Server
│   │   ├── SerialView.jsx      # Tab Serial COM Monitor
│   │   ├── BridgeView.jsx      # Tab Real-Time TCP Bridge
│   │   ├── MonitorConsole.jsx  # Komponen terminal log & panel TX
│   │   └── AboutView.jsx       # Tab informasi aplikasi & studio
│   ├── App.jsx                 # Navigasi utama & manajemen tema
│   ├── main.jsx                # Root provider Mantine & Notifications
│   └── index.css               # Konfigurasi layer Tailwind CSS & Mantine
└── src-tauri/                  # Backend Rust & Konfigurasi Tauri
    ├── capabilities/
    │   └── default.json        # Izin ACL (dialog & filesystem)
    └── src/
        ├── lib.rs              # Registrasi state, plugin, dan IPC commands
        ├── payload.rs          # Encoder/parser ASCII, HEX, dan Mix ({01})
        ├── tcp_client.rs       # Async TCP Client (tokio::net::TcpStream)
        ├── tcp_server.rs       # Multi-client TCP Server (tokio::net::TcpListener)
        ├── serial_port.rs      # Komunikasi serial COM Port
        └── bridge.rs           # Engine jembatan dua arah TCP
