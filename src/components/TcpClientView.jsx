import { useState, useEffect, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Group, Paper, Badge, Button, TextInput, NumberInput } from '@mantine/core';
import { IconPlayerPlay, IconPlayerStop } from '@tabler/icons-react';
import MonitorConsole from './MonitorConsole';

const STORAGE_KEY = 'promon-cfg-tcpClient';
const MAX_LOGS = 100000;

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
            host: typeof parsed.host === 'string' && parsed.host ? parsed.host : '127.0.0.1',
            port: Number(parsed.port) > 0 && Number(parsed.port) <= 65535 ? Number(parsed.port) : 9100,
        };
    } catch {
        return null;
    }
}

export default function TcpClientView({ onConnectionChange }) {
    const saved = loadSavedConfig();

    const [host, setHost] = useState(saved?.host ?? '127.0.0.1');
    const [port, setPort] = useState(saved?.port ?? 9100);
    const [isConnected, setIsConnected] = useState(false);
    const [connecting, setConnecting] = useState(false);
    const [logs, setLogs] = useState([
        { id: 1, time: getTimestamp(), dir: 'SYS', text: 'TCP Client siap. Masukkan IP & Port lalu klik Connect.' },
    ]);

    useEffect(() => {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ host, port }));
        } catch {
            // Abaikan jika storage penuh
        }
    }, [host, port]);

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
        let isMounted = true;

        const unlistenRx = listen('tcp-client-rx', (event) => {
            if (!isMounted) return;
            const { text, hex } = event.payload;
            appendLog('RX', text, hex);
        });

        const unlistenStatus = listen('tcp-client-status', (event) => {
            if (!isMounted) return;
            const { connected, message } = event.payload;
            setIsConnected(connected);
            onConnectionChange?.(connected);
            appendLog('SYS', message);
        });

        return () => {
            isMounted = false;
            unlistenRx.then((fn) => fn());
            unlistenStatus.then((fn) => fn());
        };
    }, [appendLog, onConnectionChange]);

    const handleToggle = async () => {
        if (isConnected) {
            try {
                const msg = await invoke('tcp_client_disconnect');
                setIsConnected(false);
                onConnectionChange?.(false);
                appendLog('SYS', msg);
            } catch (err) {
                appendLog('SYS', `Error: ${err}`);
            }
            return;
        }

        setConnecting(true);
        try {
            const msg = await invoke('tcp_client_connect', { host, port });
            setIsConnected(true);
            onConnectionChange?.(true);
            appendLog('SYS', msg);
        } catch (err) {
            setIsConnected(false);
            onConnectionChange?.(false);
            appendLog('SYS', `${err}`);
        } finally {
            setConnecting(false);
        }
    };

    const handleSend = useCallback(
        async ({ raw, lineEnding, sendFormat }) => {
            try {
                const sent = await invoke('tcp_client_send', {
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

    return (
        <div className="flex flex-col gap-3 flex-1 min-h-0">
            <Paper withBorder p="sm" radius="md">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <Group gap="sm" align="flex-end">
                        <TextInput
                            label="Target IP / Host"
                            size="xs"
                            w={180}
                            disabled={isConnected || connecting}
                            value={host}
                            onChange={(e) => setHost(e.currentTarget.value)}
                        />
                        <NumberInput
                            label="Port"
                            size="xs"
                            w={100}
                            min={1}
                            max={65535}
                            disabled={isConnected || connecting}
                            value={port}
                            onChange={(val) => setPort(Number(val) || 80)}
                        />
                    </Group>

                    <Group gap="sm">
                        <Badge size="md" variant="dot" color={isConnected ? 'teal' : 'gray'}>
                            {isConnected ? 'CONNECTED' : 'DISCONNECTED'}
                        </Badge>
                        <Button
                            size="xs"
                            color={isConnected ? 'red' : undefined}
                            loading={connecting}
                            leftSection={isConnected ? <IconPlayerStop size={15} /> : <IconPlayerPlay size={15} />}
                            onClick={handleToggle}
                        >
                            {isConnected ? 'Disconnect' : 'Connect'}
                        </Button>
                    </Group>
                </div>
            </Paper>

            <MonitorConsole
                storageKey="tcpClient"
                maxLogs={MAX_LOGS}
                logs={logs}
                isConnected={isConnected}
                onSendPayload={handleSend}
                onClearLogs={() => setLogs([])}
            />
        </div>
    );
}