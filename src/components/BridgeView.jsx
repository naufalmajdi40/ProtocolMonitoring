import { useState, useEffect, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
    Group,
    Paper,
    Badge,
    Button,
    TextInput,
    NumberInput,
    SegmentedControl,
    Select,
    Text,
} from '@mantine/core';
import {
    IconPlayerPlay,
    IconPlayerStop,
    IconArrowRight,
    IconArrowsLeftRight,
} from '@tabler/icons-react';
import MonitorConsole from './MonitorConsole';

const STORAGE_KEY = 'promon-cfg-bridge';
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
            mode: parsed.mode === 'client_to_client' ? 'client_to_client' : 'server_to_client',
            hostA: typeof parsed.hostA === 'string' && parsed.hostA ? parsed.hostA : '0.0.0.0',
            portA: Number(parsed.portA) > 0 && Number(parsed.portA) <= 65535 ? Number(parsed.portA) : 8080,
            hostB: typeof parsed.hostB === 'string' && parsed.hostB ? parsed.hostB : '127.0.0.1',
            portB: Number(parsed.portB) > 0 && Number(parsed.portB) <= 65535 ? Number(parsed.portB) : 9100,
        };
    } catch {
        return null;
    }
}

export default function BridgeView({ onConnectionChange }) {
    const saved = loadSavedConfig();

    const [mode, setMode] = useState(saved?.mode ?? 'server_to_client');
    const [hostA, setHostA] = useState(saved?.hostA ?? '0.0.0.0');
    const [portA, setPortA] = useState(saved?.portA ?? 8080);
    const [hostB, setHostB] = useState(saved?.hostB ?? '127.0.0.1');
    const [portB, setPortB] = useState(saved?.portB ?? 9100);

    const [isActive, setIsActive] = useState(false);
    const [starting, setStarting] = useState(false);
    const [clientCount, setClientCount] = useState(0);
    const [injectTarget, setInjectTarget] = useState('B');

    const [logs, setLogs] = useState([
        {
            id: 1,
            time: getTimestamp(),
            dir: 'SYS',
            text: 'TCP Bridge siap. Pilih mode jembatan, atur Side A & Side B, lalu klik Start Bridge.',
        },
    ]);

    useEffect(() => {
        try {
            localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify({ mode, hostA, portA, hostB, portB })
            );
        } catch {
            // Abaikan jika storage penuh
        }
    }, [mode, hostA, portA, hostB, portB]);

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

        const unlistenTraffic = listen('bridge-traffic', (event) => {
            if (!isMounted) return;
            const { direction, source, text, hex } = event.payload;
            if (direction === 'A_TO_B') {
                appendLog('TX', `[A → B | ${source}] ${text}`, hex);
            } else {
                appendLog('RX', `[B → A | ${source}] ${text}`, hex);
            }
        });

        const unlistenStatus = listen('bridge-status', (event) => {
            if (!isMounted) return;
            const { active, message, client_count } = event.payload;
            setIsActive(active);
            setClientCount(client_count ?? 0);
            onConnectionChange?.(active);
            appendLog('SYS', message);
        });

        return () => {
            isMounted = false;
            unlistenTraffic.then((fn) => fn());
            unlistenStatus.then((fn) => fn());
        };
    }, [appendLog, onConnectionChange]);

    const handleModeChange = (nextMode) => {
        setMode(nextMode);
        if (nextMode === 'server_to_client' && hostA === '127.0.0.1') {
            setHostA('0.0.0.0');
        } else if (nextMode === 'client_to_client' && hostA === '0.0.0.0') {
            setHostA('127.0.0.1');
        }
    };

    const handleToggle = async () => {
        if (isActive) {
            try {
                const msg = await invoke('bridge_stop');
                setIsActive(false);
                setClientCount(0);
                onConnectionChange?.(false);
                appendLog('SYS', msg);
            } catch (err) {
                appendLog('SYS', `Error: ${err}`);
            }
            return;
        }

        setStarting(true);
        try {
            const msg = await invoke('bridge_start', {
                mode,
                hostA,
                portA,
                hostB,
                portB,
            });
            setIsActive(true);
            onConnectionChange?.(true);
            appendLog('SYS', msg);
        } catch (err) {
            setIsActive(false);
            onConnectionChange?.(false);
            appendLog('SYS', `${err}`);
        } finally {
            setStarting(false);
        }
    };

    const handleManualSend = useCallback(
        async ({ raw, lineEnding, sendFormat }) => {
            try {
                await invoke('bridge_send', {
                    target: injectTarget,
                    data: raw,
                    lineEnding,
                    sendFormat,
                });
            } catch (err) {
                appendLog('SYS', `Gagal injeksi data: ${err}`);
            }
        },
        [injectTarget, appendLog]
    );

    const isServerToClient = mode === 'server_to_client';

    return (
        <div className="flex flex-col gap-3 flex-1 min-h-0">
            <Paper withBorder p="sm" radius="md" className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <SegmentedControl
                        size="xs"
                        disabled={isActive || starting}
                        value={mode}
                        onChange={handleModeChange}
                        data={[
                            { label: 'TCP Server → TCP Client', value: 'server_to_client' },
                            { label: 'TCP Client ↔ TCP Client', value: 'client_to_client' },
                        ]}
                    />

                    <Group gap="sm">
                        {isActive && isServerToClient && (
                            <Badge variant="light" color={clientCount > 0 ? 'teal' : 'yellow'} size="md">
                                {clientCount} Client (Side A)
                            </Badge>
                        )}

                        <Badge size="md" variant="dot" color={isActive ? 'teal' : 'gray'}>
                            {isActive ? 'BRIDGING' : 'STOPPED'}
                        </Badge>

                        <Button
                            size="xs"
                            color={isActive ? 'red' : undefined}
                            loading={starting}
                            leftSection={isActive ? <IconPlayerStop size={15} /> : <IconPlayerPlay size={15} />}
                            onClick={handleToggle}
                        >
                            {isActive ? 'Stop Bridge' : 'Start Bridge'}
                        </Button>
                    </Group>
                </div>

                <div className="flex flex-wrap items-end gap-3">
                    <Group gap="xs" align="flex-end">
                        <TextInput
                            label={isServerToClient ? 'Side A (Server Bind IP)' : 'Side A (Client Host)'}
                            size="xs"
                            w={155}
                            disabled={isActive || starting}
                            value={hostA}
                            onChange={(e) => setHostA(e.currentTarget.value)}
                        />
                        <NumberInput
                            label={isServerToClient ? 'Listen Port' : 'Port A'}
                            size="xs"
                            w={90}
                            min={1}
                            max={65535}
                            disabled={isActive || starting}
                            value={portA}
                            onChange={(val) => setPortA(Number(val) || 8080)}
                        />
                    </Group>

                    <div className="pb-1.5 text-zinc-400">
                        {isServerToClient ? <IconArrowRight size={18} /> : <IconArrowsLeftRight size={18} />}
                    </div>

                    <Group gap="xs" align="flex-end">
                        <TextInput
                            label="Side B (Target Client Host)"
                            size="xs"
                            w={165}
                            disabled={isActive || starting}
                            value={hostB}
                            onChange={(e) => setHostB(e.currentTarget.value)}
                        />
                        <NumberInput
                            label="Port B"
                            size="xs"
                            w={90}
                            min={1}
                            max={65535}
                            disabled={isActive || starting}
                            value={portB}
                            onChange={(val) => setPortB(Number(val) || 9100)}
                        />
                    </Group>

                    {isActive && (
                        <Select
                            label="Target Manual TX"
                            size="xs"
                            w={165}
                            value={injectTarget}
                            onChange={(val) => setInjectTarget(val || 'B')}
                            data={[
                                { label: 'Kirim ke Side B (A → B)', value: 'B' },
                                { label: 'Kirim ke Side A (B → A)', value: 'A' },
                            ]}
                        />
                    )}
                </div>

                <Text size="xs" c="dimmed">
                    {isServerToClient
                        ? `Menerima koneksi pada ${hostA}:${portA} dan meneruskan semua paket dua arah ke ${hostB}:${portB}.`
                        : `Menghubungkan ${hostA}:${portA} dan ${hostB}:${portB} sebagai jembatan client dua arah.`}
                </Text>
            </Paper>

            <MonitorConsole
                storageKey="bridge"
                maxLogs={MAX_LOGS}
                logs={logs}
                isConnected={isActive}
                onSendPayload={handleManualSend}
                onClearLogs={() => setLogs([])}
            />
        </div>
    );
}