import { useState, useEffect, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Group, Paper, Badge, Button, Select, ActionIcon, Tooltip } from '@mantine/core';
import { IconPlayerPlay, IconPlayerStop, IconRefresh } from '@tabler/icons-react';
import MonitorConsole from './MonitorConsole';

const STORAGE_KEY = 'promon-cfg-serial';
const MAX_LOGS = 100000;
const BAUD_RATES = ['9600', '19200', '38400', '57600', '115200', '230400', '460800', '921600'];
const DEFAULT_SERIAL_CFG = {
    port: 'COM3',
    baudRate: '115200',
    dataBits: '8',
    parity: 'None',
    stopBits: '1',
};

function getTimestamp() {
    const now = new Date();
    return now.toTimeString().split(' ')[0] + '.' + String(now.getMilliseconds()).padStart(3, '0');
}

function loadSavedConfig() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return {
            port: typeof parsed.port === 'string' && parsed.port ? parsed.port : DEFAULT_SERIAL_CFG.port,
            baudRate: String(parsed.baudRate || DEFAULT_SERIAL_CFG.baudRate),
            dataBits: String(parsed.dataBits || DEFAULT_SERIAL_CFG.dataBits),
            parity: String(parsed.parity || DEFAULT_SERIAL_CFG.parity),
            stopBits: String(parsed.stopBits || DEFAULT_SERIAL_CFG.stopBits),
        };
    } catch {
        return null;
    }
}

export default function SerialView({ onConnectionChange }) {
    const saved = loadSavedConfig();

    const [portList, setPortList] = useState([]);
    const [config, setConfig] = useState(saved ?? DEFAULT_SERIAL_CFG);
    const [isOpen, setIsOpen] = useState(false);
    const [opening, setOpening] = useState(false);
    const [scanning, setScanning] = useState(false);

    const [logs, setLogs] = useState([
        { id: 1, time: getTimestamp(), dir: 'SYS', text: 'Serial Monitor siap. Pilih COM Port dan Baud Rate.' },
    ]);

    const appendLog = useCallback((dir, text, hex = null) => {
        setLogs((prev) => {
            const trimmed = prev.length >= MAX_LOGS ? prev.slice(prev.length - MAX_LOGS + 1) : prev;
            return [
                ...trimmed,
                { id: Date.now() + Math.random(), time: getTimestamp(), dir, text, hex },
            ];
        });
    }, []);

    useEffect(() => {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
        } catch {
            // Abaikan jika storage penuh
        }
    }, [config]);

    const refreshPorts = useCallback(
        async (silent = false) => {
            setScanning(true);
            try {
                const items = await invoke('serial_list_ports');
                setPortList(items);
                if (!silent) {
                    appendLog('SYS', `Ditemukan ${items.length} port serial aktif.`);
                }
                if (items.length > 0 && !saved?.port) {
                    setConfig((prev) =>
                        items.some((p) => p.name === prev.port) ? prev : { ...prev, port: items[0].name }
                    );
                }
            } catch (err) {
                appendLog('SYS', `${err}`);
            } finally {
                setScanning(false);
            }
        },
        [appendLog, saved?.port]
    );

    useEffect(() => {
        refreshPorts(true);
    }, [refreshPorts]);

    useEffect(() => {
        let isMounted = true;

        const unlistenRx = listen('serial-rx', (event) => {
            if (!isMounted) return;
            const { text, hex } = event.payload;
            appendLog('RX', text, hex);
        });

        const unlistenStatus = listen('serial-status', (event) => {
            if (!isMounted) return;
            const { open, message } = event.payload;
            setIsOpen(open);
            onConnectionChange?.(open);
            appendLog('SYS', message);
        });

        return () => {
            isMounted = false;
            unlistenRx.then((fn) => fn());
            unlistenStatus.then((fn) => fn());
        };
    }, [appendLog, onConnectionChange]);

    const handleToggle = async () => {
        if (isOpen) {
            try {
                const msg = await invoke('serial_close');
                setIsOpen(false);
                onConnectionChange?.(false);
                appendLog('SYS', msg);
            } catch (err) {
                appendLog('SYS', `Error: ${err}`);
            }
            return;
        }

        setOpening(true);
        try {
            const msg = await invoke('serial_open', {
                portName: config.port,
                baudRate: Number(config.baudRate),
                dataBits: config.dataBits,
                parity: config.parity,
                stopBits: config.stopBits,
            });
            setIsOpen(true);
            onConnectionChange?.(true);
            appendLog('SYS', msg);
        } catch (err) {
            setIsOpen(false);
            onConnectionChange?.(false);
            appendLog('SYS', `${err}`);
        } finally {
            setOpening(false);
        }
    };

    const handleSend = useCallback(
        async ({ raw, lineEnding, sendFormat }) => {
            try {
                const sent = await invoke('serial_send', {
                    data: raw,
                    lineEnding,
                    sendFormat,
                });
                appendLog('TX', sent.text, sent.hex);
            } catch (err) {
                appendLog('SYS', `Gagal kirim: ${err}`);
            }
        },
        [appendLog]
    );

    const selectData = (() => {
        const map = new Map();
        portList.forEach((p) => map.set(p.name, { value: p.name, label: p.description }));
        if (config.port && !map.has(config.port)) {
            map.set(config.port, { value: config.port, label: `${config.port} (Tersimpan)` });
        }
        return Array.from(map.values());
    })();

    return (
        <div className="flex flex-col gap-3 flex-1 min-h-0">
            <Paper withBorder p="sm" radius="md">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <Group gap="xs" align="flex-end">
                        <Group gap={4} align="flex-end">
                            <Select
                                label="COM Port"
                                size="xs"
                                w={175}
                                searchable
                                disabled={isOpen || opening}
                                data={selectData}
                                value={config.port}
                                onChange={(val) => val && setConfig({ ...config, port: val })}
                            />
                            <Tooltip label="Refresh daftar COM Port">
                                <ActionIcon
                                    variant="default"
                                    size={30}
                                    loading={scanning}
                                    disabled={isOpen || opening}
                                    onClick={() => refreshPorts(false)}
                                >
                                    <IconRefresh size={14} />
                                </ActionIcon>
                            </Tooltip>
                        </Group>

                        <Select
                            label="Baud Rate"
                            size="xs"
                            w={105}
                            disabled={isOpen || opening}
                            data={BAUD_RATES}
                            value={config.baudRate}
                            onChange={(val) => val && setConfig({ ...config, baudRate: val })}
                        />
                        <Select
                            label="Data Bits"
                            size="xs"
                            w={75}
                            disabled={isOpen || opening}
                            data={['5', '6', '7', '8']}
                            value={config.dataBits}
                            onChange={(val) => val && setConfig({ ...config, dataBits: val })}
                        />
                        <Select
                            label="Parity"
                            size="xs"
                            w={90}
                            disabled={isOpen || opening}
                            data={['None', 'Even', 'Odd']}
                            value={config.parity}
                            onChange={(val) => val && setConfig({ ...config, parity: val })}
                        />
                        <Select
                            label="Stop Bits"
                            size="xs"
                            w={75}
                            disabled={isOpen || opening}
                            data={['1', '2']}
                            value={config.stopBits}
                            onChange={(val) => val && setConfig({ ...config, stopBits: val })}
                        />
                    </Group>

                    <Group gap="sm">
                        <Badge size="md" variant="dot" color={isOpen ? 'teal' : 'gray'}>
                            {isOpen ? 'OPEN' : 'CLOSED'}
                        </Badge>
                        <Button
                            size="xs"
                            color={isOpen ? 'red' : undefined}
                            loading={opening}
                            leftSection={isOpen ? <IconPlayerStop size={15} /> : <IconPlayerPlay size={15} />}
                            onClick={handleToggle}
                        >
                            {isOpen ? 'Close Port' : 'Open Port'}
                        </Button>
                    </Group>
                </div>
            </Paper>

            <MonitorConsole
                storageKey="serial"
                maxLogs={MAX_LOGS}
                logs={logs}
                isConnected={isOpen}
                onSendPayload={handleSend}
                onClearLogs={() => setLogs([])}
            />
        </div>
    );
}