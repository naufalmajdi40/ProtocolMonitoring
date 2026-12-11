import { useState, useRef, useEffect } from 'react';
import { save } from '@tauri-apps/plugin-dialog';
import { writeTextFile } from '@tauri-apps/plugin-fs';
import { notifications } from '@mantine/notifications';
import {
    Group,
    Text,
    Paper,
    Button,
    ActionIcon,
    Tooltip,
    TextInput,
    Textarea,
    NumberInput,
    Select,
    SegmentedControl,
    Switch,
    ScrollArea,
    Divider,
    Radio,
} from '@mantine/core';
import {
    IconSend,
    IconTrash,
    IconCopy,
    IconDownload,
    IconArrowDownLeft,
    IconArrowUpRight,
    IconRepeat,
    IconCheck,
    IconX,
    IconMaximize,
    IconMinimize,
} from '@tabler/icons-react';

const LINE_ENDINGS = [
    { label: 'No Line Ending', value: 'none' },
    { label: 'Newline (\\n)', value: 'lf' },
    { label: 'Carriage Return (\\r)', value: 'cr' },
    { label: 'Both NL & CR (\\r\\n)', value: 'crlf' },
];

const DEFAULT_INPUTS = ['', '', '', '', ''];

function toHexString(str) {
    return Array.from(new TextEncoder().encode(str))
        .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
        .join(' ');
}

// Konversi string HEX ("01 48 49 0D 0A") ke MIX (ASCII printable + {01})
function hexToMixString(hexStr) {
    return hexStr
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((byteHex) => {
            const code = parseInt(byteHex, 16);
            if (Number.isNaN(code)) return byteHex;
            if (code >= 0x20 && code <= 0x7e) {
                return String.fromCharCode(code);
            }
            return `{${code.toString(16).padStart(2, '0').toUpperCase()}}`;
        })
        .join('');
}

// Fallback konversi teks ke MIX jika log.hex tidak tersedia
function textToMixString(str) {
    return Array.from(str)
        .map((ch) => {
            const code = ch.codePointAt(0);
            if (code >= 0x20 && code <= 0x7e) {
                return ch;
            }
            if (code <= 0xff) {
                return `{${code.toString(16).padStart(2, '0').toUpperCase()}}`;
            }
            return Array.from(new TextEncoder().encode(ch))
                .map((b) => `{${b.toString(16).padStart(2, '0').toUpperCase()}}`)
                .join('');
        })
        .join('');
}

function formatMixWithHex(log) {
    if (log.dir === 'SYS') return log.text;

    if (log.hex) {
        const byteCount = log.hex.trim().split(/\s+/).filter(Boolean).length;
        const formattedPayload = hexToMixString(log.hex);

        // Pertahankan prefix routing dari TcpServerView ([ip:port] ) atau BridgeView ([A → B | ...] )
        const prefixMatch = log.text?.match(/^(\[(?:-> |A → B \| |B → A \| )?[^\]]+\]\s)/);
        if (prefixMatch && log.text.length > byteCount) {
            return `${prefixMatch[1]}${formattedPayload}`;
        }

        return formattedPayload;
    }

    return textToMixString(log.text);
}

function formatLogContent(log, displayFormat) {
    if (log.dir === 'SYS') return log.text;
    if (displayFormat === 'HEX') {
        return log.hex || toHexString(log.text);
    }
    if (displayFormat === 'MIX') {
        return formatMixWithHex(log);
    }
    // Mode ASCII murni
    return log.text;
}

function renderFormattedText(content, isMixMode) {
    if (!isMixMode) return content;

    const parts = content.split(/(\{[0-9A-F]{2}\})/g);
    return parts.map((part, idx) =>
        /^\{[0-9A-F]{2}\}$/.test(part) ? (
            <span key={idx} className="text-amber-300 font-semibold">
                {part}
            </span>
        ) : (
            <span key={idx}>{part}</span>
        )
    );
}

function escapeCsvCell(value) {
    const str = String(value ?? '').replace(/"/g, '""');
    return `"${str}"`;
}

function loadSavedTxState(storageKey) {
    try {
        const raw = localStorage.getItem(`promon-tx-${storageKey}`);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        const inputs = Array.isArray(parsed.txInputs)
            ? DEFAULT_INPUTS.map((_, i) => String(parsed.txInputs[i] ?? ''))
            : DEFAULT_INPUTS;

        const sendFormat = ['ASCII', 'HEX', 'Mix'].includes(parsed.sendFormat)
            ? parsed.sendFormat
            : parsed.sendAsHex
                ? 'HEX'
                : 'ASCII';

        const displayFormat = ['ASCII', 'HEX', 'MIX'].includes(parsed.displayFormat)
            ? parsed.displayFormat
            : 'ASCII';

        return {
            txInputs: inputs,
            txTextarea: typeof parsed.txTextarea === 'string' ? parsed.txTextarea : '',
            inputMode: parsed.inputMode === 'textarea' ? 'textarea' : 'input',
            activeSlot: Number.isInteger(parsed.activeSlot) ? parsed.activeSlot : 0,
            lineEnding: parsed.lineEnding || 'crlf',
            sendFormat,
            displayFormat,
            intervalMs: Number(parsed.intervalMs) || 1000,
        };
    } catch {
        return null;
    }
}

export default function MonitorConsole({
    storageKey = 'default',
    maxLogs = 1000,
    logs,
    isConnected,
    onSendPayload,
    onClearLogs,
}) {
    const saved = loadSavedTxState(storageKey);

    const [displayFormat, setDisplayFormat] = useState(saved?.displayFormat ?? 'ASCII');
    const [showTimestamp, setShowTimestamp] = useState(true);
    const [autoScroll, setAutoScroll] = useState(true);
    const [isLogExpanded, setIsLogExpanded] = useState(false);
    const [fontSizeClass, setFontSizeClass] = useState('text-xs');

    const [inputMode, setInputMode] = useState(saved?.inputMode ?? 'input');
    const [txInputs, setTxInputs] = useState(saved?.txInputs ?? DEFAULT_INPUTS);
    const [activeSlot, setActiveSlot] = useState(saved?.activeSlot ?? 0);
    const [txTextarea, setTxTextarea] = useState(saved?.txTextarea ?? '');

    const [lineEnding, setLineEnding] = useState(saved?.lineEnding ?? 'crlf');
    const [sendFormat, setSendFormat] = useState(saved?.sendFormat ?? 'ASCII');

    const [autoSend, setAutoSend] = useState(false);
    const [intervalMs, setIntervalMs] = useState(saved?.intervalMs ?? 1000);

    const viewportRef = useRef(null);
    const currentAutoPayload = inputMode === 'input' ? txInputs[activeSlot] : txTextarea;

    useEffect(() => {
        try {
            localStorage.setItem(
                `promon-tx-${storageKey}`,
                JSON.stringify({
                    txInputs,
                    txTextarea,
                    inputMode,
                    activeSlot,
                    lineEnding,
                    sendFormat,
                    displayFormat,
                    intervalMs,
                })
            );
        } catch {
            // Abaikan jika kuota storage penuh
        }
    }, [
        storageKey,
        txInputs,
        txTextarea,
        inputMode,
        activeSlot,
        lineEnding,
        sendFormat,
        displayFormat,
        intervalMs,
    ]);

    useEffect(() => {
        if (autoScroll && viewportRef.current) {
            viewportRef.current.scrollTo({ top: viewportRef.current.scrollHeight, behavior: 'auto' });
        }
    }, [logs, autoScroll]);

    useEffect(() => {
        if (!isConnected && autoSend) {
            setAutoSend(false);
        }
    }, [isConnected, autoSend]);

    useEffect(() => {
        if (!autoSend || !isConnected || !currentAutoPayload.trim()) return;

        const timer = setInterval(() => {
            onSendPayload({
                raw: currentAutoPayload,
                lineEnding,
                sendFormat,
            });
        }, Math.max(50, Number(intervalMs) || 1000));

        return () => clearInterval(timer);
    }, [autoSend, isConnected, currentAutoPayload, lineEnding, sendFormat, intervalMs, onSendPayload]);

    const sendRawText = (rawText) => {
        if (!rawText.trim() || !isConnected) return;
        onSendPayload({
            raw: rawText,
            lineEnding,
            sendFormat,
        });
    };

    const handleInputChange = (index, value) => {
        setTxInputs((prev) => prev.map((item, i) => (i === index ? value : item)));
    };

    const handleInputKeyDown = (e, index) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            setActiveSlot(index);
            sendRawText(txInputs[index]);
        }
    };

    const handleTextareaKeyDown = (e) => {
        if (e.ctrlKey && e.key === 'Enter') {
            e.preventDefault();
            sendRawText(txTextarea);
        }
    };

    const handleCopyLogs = () => {
        const raw = logs
            .map(
                (l) =>
                    `${showTimestamp ? `[${l.time}] ` : ''}[${l.dir}] ${formatLogContent(l, displayFormat)}`
            )
            .join('\n');
        navigator.clipboard.writeText(raw);

        notifications.show({
            message: `Log (${displayFormat}) berhasil disalin ke clipboard`,
            icon: <IconCheck size={16} />,
            autoClose: 2000,
        });
    };

    const handleExportLogs = async () => {
        if (logs.length === 0) return;

        try {
            const dateStamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
            const filePath = await save({
                title: 'Export Log Komunikasi',
                defaultPath: `promon-${storageKey}-${dateStamp}.txt`,
                filters: [
                    { name: 'Text Log (*.txt)', extensions: ['txt'] },
                    { name: 'CSV Spreadsheet (*.csv)', extensions: ['csv'] },
                ],
            });

            if (!filePath) return;

            const isCsv = filePath.toLowerCase().endsWith('.csv');
            let fileContent = '';

            if (isCsv) {
                const header = ['Timestamp', 'Direction', 'ASCII', 'MIX', 'HEX'].join(',');
                const rows = logs.map((l) =>
                    [
                        escapeCsvCell(l.time),
                        escapeCsvCell(l.dir),
                        escapeCsvCell(formatLogContent(l, 'ASCII')),
                        escapeCsvCell(formatLogContent(l, 'MIX')),
                        escapeCsvCell(formatLogContent(l, 'HEX')),
                    ].join(',')
                );
                fileContent = [header, ...rows].join('\n');
            } else {
                fileContent = logs
                    .map(
                        (l) =>
                            `${showTimestamp ? `[${l.time}] ` : ''}[${l.dir}] ${formatLogContent(
                                l,
                                displayFormat
                            )}`
                    )
                    .join('\n');
            }

            await writeTextFile(filePath, fileContent);

            const fileName = filePath.split(/[/\\]/).pop();
            notifications.show({
                title: 'Export Log Berhasil',
                message: `${logs.length} baris log disimpan ke ${fileName}`,
                color: 'teal',
                icon: <IconCheck size={16} />,
                autoClose: 3500,
            });
        } catch (err) {
            notifications.show({
                title: 'Export Log Gagal',
                message: String(err),
                color: 'red',
                icon: <IconX size={16} />,
                autoClose: 5000,
            });
        }
    };

    const getInputPlaceholder = (slotIdx) => {
        if (!isConnected) return 'Hubungkan koneksi terlebih dahulu...';
        if (sendFormat === 'HEX') return `Slot #${slotIdx + 1} HEX (contoh: 02 41 03)`;
        if (sendFormat === 'Mix') return `Slot #${slotIdx + 1} Mix (contoh: {02}PING{03} atau {01}CMD)`;
        return `Payload slot #${slotIdx + 1} (Enter untuk kirim)...`;
    };

    const getTextareaPlaceholder = () => {
        if (!isConnected) return 'Hubungkan koneksi terlebih dahulu untuk mengirim data...';
        if (sendFormat === 'HEX') return 'Contoh: 02 48 45 4C 4C 4F 03';
        if (sendFormat === 'Mix') return 'Contoh: {02}HELLO{0D}{0A}WORLD{03} (Ctrl+Enter untuk kirim)...';
        return 'Ketik payload multi-baris (Ctrl+Enter untuk kirim)...';
    };

    return (
        <Paper withBorder radius="md" className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* Toolbar Terminal */}
            <div className="px-3 py-1.5 border-b border-zinc-800/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <Group gap="sm">
                    <SegmentedControl
                        size="xs"
                        value={displayFormat}
                        onChange={setDisplayFormat}
                        data={['ASCII', 'HEX', 'MIX']}
                    />
                    <SegmentedControl
                        size="xs"
                        value={fontSizeClass}
                        onChange={setFontSizeClass}
                        data={[
                            { label: 'S', value: 'text-xs' },
                            { label: 'M', value: 'text-sm' },
                            { label: 'L', value: 'text-base' },
                        ]}
                    />
                    <Switch
                        size="xs"
                        label="Timestamp"
                        checked={showTimestamp}
                        onChange={(e) => setShowTimestamp(e.currentTarget.checked)}
                    />
                    <Switch
                        size="xs"
                        label="Auto-scroll"
                        checked={autoScroll}
                        onChange={(e) => setAutoScroll(e.currentTarget.checked)}
                    />
                </Group>

                <Group gap="xs">
                    <Text size="xs" c="dimmed">
                        {logs.length} / {maxLogs} baris
                    </Text>
                    <Divider orientation="vertical" />
                    <Tooltip label="Salin Log">
                        <ActionIcon
                            variant="subtle"
                            size="sm"
                            disabled={logs.length === 0}
                            onClick={handleCopyLogs}
                        >
                            <IconCopy size={15} />
                        </ActionIcon>
                    </Tooltip>
                    <Tooltip label="Export Log (.txt / .csv)">
                        <ActionIcon
                            variant="subtle"
                            size="sm"
                            disabled={logs.length === 0}
                            onClick={handleExportLogs}
                        >
                            <IconDownload size={15} />
                        </ActionIcon>
                    </Tooltip>
                    <Tooltip label={isLogExpanded ? 'Tampilkan Panel Input TX' : 'Perbesar Area Log'}>
                        <ActionIcon
                            variant={isLogExpanded ? 'light' : 'subtle'}
                            size="sm"
                            onClick={() => setIsLogExpanded((v) => !v)}
                        >
                            {isLogExpanded ? <IconMinimize size={15} /> : <IconMaximize size={15} />}
                        </ActionIcon>
                    </Tooltip>
                    <Button
                        size="xs"
                        variant="subtle"
                        color="red"
                        disabled={logs.length === 0}
                        leftSection={<IconTrash size={14} />}
                        onClick={onClearLogs}
                    >
                        Clear
                    </Button>
                </Group>
            </div>

            {/* Output Log Stream */}
            <ScrollArea
                viewportRef={viewportRef}
                className={`flex-1 min-h-0 bg-zinc-950 text-zinc-200 font-mono p-3 ${fontSizeClass}`}
            >
                {logs.length === 0 ? (
                    <Text size="xs" c="dimmed" className="italic">
                        Belum ada data masuk atau keluar...
                    </Text>
                ) : (
                    <div className="flex flex-col gap-1">
                        {logs.map((log) => {
                            const content = formatLogContent(log, displayFormat);
                            const isMix = displayFormat === 'MIX' && log.dir !== 'SYS';

                            return (
                                <div
                                    key={log.id}
                                    className="flex items-start gap-2 leading-relaxed hover:bg-zinc-900/70 px-1 rounded"
                                >
                                    {showTimestamp && (
                                        <span className="text-zinc-500 select-none shrink-0">[{log.time}]</span>
                                    )}

                                    {log.dir === 'RX' && (
                                        <span className="text-emerald-400 font-semibold flex items-center gap-0.5 shrink-0">
                                            <IconArrowDownLeft size={13} /> RX:
                                        </span>
                                    )}
                                    {log.dir === 'TX' && (
                                        <span className="text-sky-400 font-semibold flex items-center gap-0.5 shrink-0">
                                            <IconArrowUpRight size={13} /> TX:
                                        </span>
                                    )}
                                    {log.dir === 'SYS' && (
                                        <span className="text-amber-400 font-semibold shrink-0">[SYS]</span>
                                    )}

                                    <span
                                        className={
                                            log.dir === 'SYS'
                                                ? 'text-zinc-400 whitespace-pre-wrap break-all'
                                                : log.dir === 'TX'
                                                    ? 'text-sky-200 whitespace-pre-wrap break-all'
                                                    : 'text-emerald-200 whitespace-pre-wrap break-all'
                                        }
                                    >
                                        {renderFormattedText(content, isMix)}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                )}
            </ScrollArea>

            {/* Panel Pengiriman Data (TX) */}
            {!isLogExpanded && (
                <div className="p-2.5 border-t border-zinc-800/60 flex flex-col gap-2 shrink-0">
                    {/* Baris Kontrol Opsi TX */}
                    <Group gap="sm" justify="space-between">
                        <Group gap="xs">
                            <SegmentedControl
                                size="xs"
                                value={inputMode}
                                onChange={setInputMode}
                                data={[
                                    { label: '5 Input', value: 'input' },
                                    { label: 'Textarea', value: 'textarea' },
                                ]}
                            />

                            <SegmentedControl
                                size="xs"
                                disabled={!isConnected}
                                value={sendFormat}
                                onChange={setSendFormat}
                                data={['ASCII', 'HEX', 'Mix']}
                            />

                            <Select
                                size="xs"
                                w={165}
                                disabled={!isConnected || sendFormat === 'HEX'}
                                data={LINE_ENDINGS}
                                value={lineEnding}
                                onChange={(val) => val && setLineEnding(val)}
                            />
                        </Group>

                        <Group gap="xs">
                            <Switch
                                size="xs"
                                label={inputMode === 'input' ? `Auto Send (#${activeSlot + 1})` : 'Auto Send'}
                                disabled={!isConnected || !currentAutoPayload.trim()}
                                checked={autoSend}
                                onChange={(e) => setAutoSend(e.currentTarget.checked)}
                            />
                            <NumberInput
                                size="xs"
                                w={95}
                                min={50}
                                max={60000}
                                step={100}
                                suffix=" ms"
                                disabled={!isConnected || autoSend}
                                value={intervalMs}
                                onChange={(val) => setIntervalMs(Number(val) || 1000)}
                            />
                            {autoSend && <IconRepeat size={15} className="text-emerald-400 animate-spin" />}
                        </Group>
                    </Group>

                    {/* Area Form Input (5 Baris Input atau 1 Textarea) */}
                    {inputMode === 'input' ? (
                        <div className="flex flex-col gap-1.5">
                            {txInputs.map((val, idx) => (
                                <div key={idx} className="flex items-center gap-2">
                                    <Tooltip label={`Pilih Slot #${idx + 1} untuk Auto Send`}>
                                        <Radio
                                            size="xs"
                                            checked={activeSlot === idx}
                                            onChange={() => setActiveSlot(idx)}
                                            aria-label={`Pilih slot ${idx + 1}`}
                                        />
                                    </Tooltip>

                                    <Text size="xs" c="dimmed" className="font-mono w-5 select-none">
                                        #{idx + 1}
                                    </Text>

                                    <TextInput
                                        placeholder={getInputPlaceholder(idx)}
                                        size="xs"
                                        className="flex-1 font-mono"
                                        disabled={!isConnected}
                                        value={val}
                                        onFocus={() => setActiveSlot(idx)}
                                        onChange={(e) => handleInputChange(idx, e.currentTarget.value)}
                                        onKeyDown={(e) => handleInputKeyDown(e, idx)}
                                    />

                                    <Button
                                        type="button"
                                        size="xs"
                                        variant={activeSlot === idx ? 'filled' : 'light'}
                                        disabled={!isConnected || !val.trim()}
                                        rightSection={<IconSend size={13} />}
                                        onClick={() => {
                                            setActiveSlot(idx);
                                            sendRawText(val);
                                        }}
                                    >
                                        Send
                                    </Button>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="flex items-end gap-2">
                            <Textarea
                                placeholder={getTextareaPlaceholder()}
                                size="xs"
                                minRows={3}
                                maxRows={8}
                                autosize
                                className="flex-1 font-mono"
                                disabled={!isConnected}
                                value={txTextarea}
                                onChange={(e) => setTxTextarea(e.currentTarget.value)}
                                onKeyDown={handleTextareaKeyDown}
                            />

                            <Button
                                type="button"
                                size="xs"
                                disabled={!isConnected || !txTextarea.trim()}
                                rightSection={<IconSend size={14} />}
                                onClick={() => sendRawText(txTextarea)}
                            >
                                Send
                            </Button>
                        </div>
                    )}
                </div>
            )}
        </Paper>
    );
}