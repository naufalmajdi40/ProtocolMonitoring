import {
    Paper,
    Title,
    Text,
    Badge,
    Group,
    Stack,
    ThemeIcon,
    SimpleGrid,
    Divider,
    ScrollArea,
} from '@mantine/core';
import {
    IconActivity,
    IconPlugConnected,
    IconServer,
    IconCpu,
    IconArrowsExchange,
    IconCode,
    IconSparkles,
} from '@tabler/icons-react';

const FEATURES = [
    {
        icon: IconPlugConnected,
        title: 'TCP Client',
        desc: 'Uji koneksi dan kirim perintah langsung ke perangkat atau server berbasis TCP/IP secara real-time.',
    },
    {
        icon: IconServer,
        title: 'TCP Socket Server',
        desc: 'Buka port lokal multi-client untuk menerima koneksi masuk, memantau paket, dan menyiarkan balasan.',
    },
    {
        icon: IconCpu,
        title: 'Serial COM Monitor',
        desc: 'Komunikasi langsung dengan mikrokontroler, PLC, timbangan, scanner, dan modul industri melalui port serial.',
    },
    {
        icon: IconArrowsExchange,
        title: 'Real-Time Bridge',
        desc: 'Jembatani lalu lintas data dua arah antara TCP Server ke TCP Client maupun antar-TCP Client tanpa hambatan.',
    },
];

export default function AboutView() {
    return (
        <ScrollArea className="flex-1 min-h-0">
            <div className="max-w-3xl mx-auto py-4 px-2 flex flex-col gap-4">
                {/* Hero Card */}
                <Paper withBorder p="xl" radius="md">
                    <Stack gap="md">
                        <Group justify="space-between" align="flex-start">
                            <Group gap="sm">
                                <ThemeIcon size={44} radius="md" variant="light">
                                    <IconActivity size={26} />
                                </ThemeIcon>
                                <div>
                                    <Group gap="xs" align="center">
                                        <Title order={3}>ProMon</Title>
                                        <Badge variant="light" size="sm">
                                            v0.1.0
                                        </Badge>
                                    </Group>
                                    <Text size="xs" c="dimmed">
                                        Protocol &amp; Serial Communication Monitor
                                    </Text>
                                </div>
                            </Group>


                        </Group>

                        <Divider />

                        <Text size="sm" className="leading-relaxed">
                            <strong>ProMon</strong> adalah utilitas desktop ringan dan responsif untuk memantau,
                            menguji, serta menjembatani komunikasi data jaringan maupun perangkat keras industri.
                            Dirancang khusus untuk engineer, programmer , dan teknisi otomasi yang membutuhkan
                            inspeksi paket <strong>ASCII</strong>, <strong>HEX</strong>, dan <strong>MIX</strong>{' '}
                            secara presisi dalam satu antarmuka yang bersih.
                        </Text>


                    </Stack>
                </Paper>

                {/* Kapabilitas Utama */}
                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
                    {FEATURES.map((item) => {
                        const Icon = item.icon;
                        return (
                            <Paper key={item.title} withBorder p="md" radius="md">
                                <Group gap="sm" align="flex-start" wrap="nowrap">
                                    <ThemeIcon variant="light" size="md" radius="md" className="mt-0.5 shrink-0">
                                        <Icon size={16} />
                                    </ThemeIcon>
                                    <div>
                                        <Text size="sm" fw={600}>
                                            {item.title}
                                        </Text>
                                        <Text size="xs" c="dimmed" mt={2} className="leading-relaxed">
                                            {item.desc}
                                        </Text>
                                    </div>
                                </Group>
                            </Paper>
                        );
                    })}
                </SimpleGrid>

                {/* Footer Studio */}
                <Paper withBorder p="md" radius="md">
                    <Group justify="space-between" align="center" wrap="wrap" gap="xs">
                        <Group gap="xs">
                            <IconCode size={16} className="opacity-70" />
                            <Text size="xs" c="dimmed">
                                Dikembangkan dengan penuh ketelitian oleh{' '}
                                <Text span fw={600} c="inherit">
                                    Naufal40
                                </Text>
                            </Text>
                        </Group>
                        <Text size="xs" c="dimmed">
                            &copy; {new Date().getFullYear()} Naufal40. All rights reserved.
                        </Text>
                    </Group>
                </Paper>
            </div>
        </ScrollArea>
    );
}