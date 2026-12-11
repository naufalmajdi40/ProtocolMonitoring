import { useState, useEffect, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Group, Paper, Badge, Button, TextInput, NumberInput, Select } from '@mantine/core';
import { IconPlayerPlay, IconPlayerStop } from '@tabler/icons-react';
import MonitorConsole from './MonitorConsole';

const STORAGE_KEY = 'promon-cfg-tcpServer';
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
            bindIp: typeof parsed.bindIp === 'string' && parsed.bindIp ? parsed.bindIp : '0.0.0.0',
            port: Number(parsed.port) > 0 && Number(parsed.port) <= 65535 ? Number(parsed.port) : 8080,
        };
    } catch {
        return null;
    }
}

export default function TcpServerView({ onConnectionChange }) {
    const saved = loadSavedConfig();

    const [bindIp, setBindIp] = useState(saved?.bindIp ?? '0.0.0.0');
    const [port, setPort] = useState(saved?.port ?? 8080);
    const [isListening, setIsListening] = useState(false);
    const [starting, setStarting] = useState(false);

    const [connectedClients, setConnectedClients] = useState([]);
    const [targetClient, setTargetClient] = useState('ALL');

    const [logs, setLogs] = useState([
        { id: 1, time: getTimestamp(), dir: 'SYS', text: 'TCP Socket Server siap. Klik Start Listen untuk membuka port.' },
    ]);

    useEffect(() => {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ bindIp, port }));
        } catch {
            // Abaikan jika storage penuh
        }
    }, [bindIp, port]);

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

        const unlistenRx = listen('tcp-server-rx', (event) => {
            if (!isMounted) return;
            const { client_addr, text, hex } = event.payload;
            appendLog('RX', `[${client_addr}] ${text}`, hex);
        });

        const unlistenStatus = listen('tcp-server-status', (event) => {
            if (!isMounted) return;
            const { listening, message, clients } = event.payload;
            setIsListening(listening);
            setConnectedClients(clients || []);
            onConnectionChange?.(listening);
            appendLog('SYS', message);
        });

        return () => {
            isMounted = false;
            unlistenRx.then((fn) => fn());
            unlistenStatus.then((fn) => fn());
        };
    }, [appendLog, onConnectionChange]);

    useEffect(() => {
        if (targetClient !== 'ALL' && !connectedClients.includes(targetClient)) {
            setTargetClient('ALL');
        }
    }, [connectedClients, targetClient]);

    const handleToggle = async () => {
        if (isListening) {
            try {
                const msg = await invoke('tcp_server_stop');
                setIsListening(false);
                setConnectedClients([]);
                onConnectionChange?.(false);
                appendLog('SYS', msg);
            } catch (err) {
                appendLog('SYS', `Error: ${err}`);
            }
            return;
        }

        setStarting(true);
        try {
            const msg = await invoke('tcp_server_start', { bindIp, port });
            setIsListening(true);
            onConnectionChange?.(true);
            appendLog('SYS', msg);
        } catch (err) {
            setIsListening(false);
            onConnectionChange?.(false);
            appendLog('SYS', `${err}`);
        } finally {
            setStarting(false);
        }
    };

    const handleSend = useCallback(
        async ({ raw, lineEnding, sendFormat }) => {
            try {
                const sent = await invoke('tcp_server_send', {
                    data: raw,
                    lineEnding,
                    sendFormat,
                    targetClient,
                });
                appendLog('TX', `[-> ${sent.client_addr}] ${sent.text}`, sent.hex);
            } catch (err) {
                appendLog('SYS', `Gagal kirim: ${err}`);
            }
        },
        [targetClient, appendLog]
    );
    const targetOptions = [
        { label: `Semua Client (${connectedClients.length})`, value: 'ALL' },
        ...connectedClients.map((addr) => ({ label: addr, value: addr })),
    ];

    return (
        <div className="flex flex-col gap-3 flex-1 min-h-0">
            <Paper withBorder p="sm" radius="md">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <Group gap="sm" align="flex-end">
                        <TextInput
                            label="Bind Address"
                            size="xs"
                            w={150}
                            disabled={isListening || starting}
                            value={bindIp}
                            onChange={(e) => setBindIp(e.currentTarget.value)}
                        />
                        <NumberInput
                            label="Listen Port"
                            size="xs"
                            w={95}
                            min={1}
                            max={65535}
                            disabled={isListening || starting}
                            value={port}
                            onChange={(val) => setPort(Number(val) || 8080)}
                        />

                        {isListening && (
                            <Select
                                label="Target Kirim (TX)"
                                size="xs"
                                w={185}
                                data={targetOptions}
                                value={targetClient}
                                onChange={(val) => setTargetClient(val || 'ALL')}
                            />
                        )}
                    </Group>

                    <Group gap="sm">
                        {isListening && (
                            <Badge variant="light" color={connectedClients.length > 0 ? 'teal' : 'yellow'} size="md">
                                {connectedClients.length} Client
                            </Badge>
                        )}

                        <Badge size="md" variant="dot" color={isListening ? 'teal' : 'gray'}>
                            {isListening ? 'LISTENING' : 'STOPPED'}
                        </Badge>

                        <Button
                            size="xs"
                            color={isListening ? 'red' : undefined}
                            loading={starting}
                            leftSection={isListening ? <IconPlayerStop size={15} /> : <IconPlayerPlay size={15} />}
                            onClick={handleToggle}
                        >
                            {isListening ? 'Stop Server' : 'Start Listen'}
                        </Button>
                    </Group>
                </div>
            </Paper>

            <MonitorConsole
                storageKey="tcpServer"
                maxLogs={MAX_LOGS}
                logs={logs}
                isConnected={isListening && connectedClients.length > 0}
                onSendPayload={handleSend}
                onClearLogs={() => setLogs([])}
            />
        </div>
    );
}