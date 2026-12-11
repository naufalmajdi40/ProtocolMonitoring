import { useState, useEffect } from 'react';
import {
  AppShell,
  Burger,
  Group,
  Title,
  Text,
  SimpleGrid,
  Button,
  ThemeIcon,
  ActionIcon,
  ColorSwatch,
  Tooltip,
  Menu,
  Popover,
  useMantineColorScheme,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import {
  IconDashboard,
  IconServer,
  IconSettings,
  IconArrowsExchange,
  IconInfoCircle,
  IconActivity,
  IconSun,
  IconMoon,
  IconCheck,
  IconPalette,
} from '@tabler/icons-react';
import { useThemeColor } from './main';
import TcpClientView from './components/TcpClientView';
import TcpServerView from './components/TcpServerView';
import SerialView from './components/SerialView';
import BridgeView from './components/BridgeView';
import AboutView from './components/AboutView';
const NAV_STORAGE_KEY = 'promon-active-nav';

const NAV_ITEMS = [
  { id: 'tcpClient', label: 'TCP Client', icon: IconDashboard },
  { id: 'tcpServer', label: 'TCP Socket', icon: IconServer },
  { id: 'serial', label: 'Serial', icon: IconSettings },
  { id: 'bridge', label: 'Bridge', icon: IconArrowsExchange },
  { id: 'about', label: 'About', icon: IconInfoCircle },
];

const THEME_OPTIONS = [
  { label: 'Biru', value: 'blue', swatch: 'var(--mantine-color-blue-6)' },
  { label: 'Indigo', value: 'indigo', swatch: 'var(--mantine-color-indigo-6)' },
  { label: 'Ungu', value: 'violet', swatch: 'var(--mantine-color-violet-6)' },
  { label: 'Grape', value: 'grape', swatch: 'var(--mantine-color-grape-6)' },
  { label: 'Pink', value: 'pink', swatch: 'var(--mantine-color-pink-6)' },
  { label: 'Merah', value: 'red', swatch: 'var(--mantine-color-red-6)' },
  { label: 'Oranye', value: 'orange', swatch: 'var(--mantine-color-orange-6)' },
  { label: 'Kuning', value: 'yellow', swatch: 'var(--mantine-color-yellow-6)' },
  { label: 'Lime', value: 'lime', swatch: 'var(--mantine-color-lime-6)' },
  { label: 'Hijau', value: 'green', swatch: 'var(--mantine-color-green-6)' },
  { label: 'Teal', value: 'teal', swatch: 'var(--mantine-color-teal-6)' },
  { label: 'Cyan', value: 'cyan', swatch: 'var(--mantine-color-cyan-6)' },
];

function loadSavedNav() {
  try {
    const saved = localStorage.getItem(NAV_STORAGE_KEY);
    const isValid = NAV_ITEMS.some((item) => item.id === saved);
    return isValid ? saved : 'tcpClient';
  } catch {
    return 'tcpClient';
  }
}

export default function App() {
  const [opened, { toggle, close }] = useDisclosure();
  const [paletteOpened, setPaletteOpened] = useState(false);
  const [activeNav, setActiveNav] = useState(loadSavedNav);
  const [connectedMap, setConnectedMap] = useState({
    tcpClient: false,
    tcpServer: false,
    serial: false,
    bridge: false,
  });

  const { colorScheme, toggleColorScheme } = useMantineColorScheme();
  const { primaryColor, setPrimaryColor } = useThemeColor();
  const currentTheme = THEME_OPTIONS.find((t) => t.value === primaryColor) || THEME_OPTIONS[0];

  // Simpan otomatis tab navigasi terakhir ke localStorage
  useEffect(() => {
    try {
      localStorage.setItem(NAV_STORAGE_KEY, activeNav);
    } catch {
      // Abaikan jika storage penuh
    }
  }, [activeNav]);

  return (
    <AppShell header={{ height: 58 }} padding="xs">
      {/* Top Header + Top Navigation */}
      <AppShell.Header className="px-4 flex items-center justify-between">
        <Group gap="lg">
          <Group gap="xs">
            <ThemeIcon variant="light" size="md" radius="md">
              <IconActivity size={18} />
            </ThemeIcon>
            <Title order={4}>ProMon</Title>
          </Group>

          {/* Menu Navigasi Desktop */}
          <Group gap={6} visibleFrom="sm">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              return (
                <Button
                  key={item.id}
                  size="xs"
                  variant={isActive ? 'light' : 'subtle'}
                  color={isActive ? undefined : 'gray'}
                  leftSection={<Icon size={15} />}
                  rightSection={
                    connectedMap[item.id] ? (
                      <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                    ) : null
                  }
                  onClick={() => setActiveNav(item.id)}
                >
                  {item.label}
                </Button>
              );
            })}
          </Group>
        </Group>

        {/* Kontrol Kanan */}
        <Group gap="xs">
          <Popover
            opened={paletteOpened}
            onChange={setPaletteOpened}
            position="bottom-end"
            withArrow
            shadow="md"
          >
            <Popover.Target>
              <Button
                size="xs"
                variant="default"
                onClick={() => setPaletteOpened((o) => !o)}
                leftSection={<ColorSwatch color={currentTheme.swatch} size={14} />}
                rightSection={<IconPalette size={14} className="opacity-70" />}
              >
                <span className="hidden sm:inline">{currentTheme.label}</span>
              </Button>
            </Popover.Target>

            <Popover.Dropdown p="sm">
              <Text size="xs" fw={600} c="dimmed" mb={8}>
                Pilih Warna Tema
              </Text>
              <SimpleGrid cols={4} spacing={8}>
                {THEME_OPTIONS.map((item) => (
                  <Tooltip key={item.value} label={item.label} withArrow position="top">
                    <ColorSwatch
                      component="button"
                      type="button"
                      color={item.swatch}
                      size={26}
                      onClick={() => {
                        setPrimaryColor(item.value);
                        setPaletteOpened(false);
                      }}
                      className="cursor-pointer transition-transform hover:scale-110"
                      aria-label={`Tema ${item.label}`}
                    >
                      {primaryColor === item.value && <IconCheck size={14} color="white" />}
                    </ColorSwatch>
                  </Tooltip>
                ))}
              </SimpleGrid>
            </Popover.Dropdown>
          </Popover>

          <ActionIcon
            variant="default"
            size="md"
            onClick={() => toggleColorScheme()}
            aria-label="Toggle theme"
          >
            {colorScheme === 'dark' ? <IconSun size={16} /> : <IconMoon size={16} />}
          </ActionIcon>

          {/* Menu Navigasi Mobile */}
          <Menu opened={opened} onChange={toggle} position="bottom-end" width={180}>
            <Menu.Target>
              <Burger opened={opened} hiddenFrom="sm" size="sm" aria-label="Buka navigasi" />
            </Menu.Target>
            <Menu.Dropdown>
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <Menu.Item
                    key={item.id}
                    leftSection={<Icon size={15} />}
                    fw={activeNav === item.id ? 600 : 400}
                    onClick={() => {
                      setActiveNav(item.id);
                      close();
                    }}
                  >
                    {item.label}
                  </Menu.Item>
                );
              })}
            </Menu.Dropdown>
          </Menu>
        </Group>
      </AppShell.Header>

      {/* Konten Utama Per Komponen Navigasi */}
      <AppShell.Main className="flex flex-col h-screen overflow-hidden">
        <div className="max-w-full w-full mx-auto flex flex-col flex-1 min-h-0">
          <div className={activeNav === 'tcpClient' ? 'flex flex-col flex-1 min-h-0' : 'hidden'}>
            <TcpClientView
              onConnectionChange={(status) =>
                setConnectedMap((prev) => ({ ...prev, tcpClient: status }))
              }
            />
          </div>

          <div className={activeNav === 'tcpServer' ? 'flex flex-col flex-1 min-h-0' : 'hidden'}>
            <TcpServerView
              onConnectionChange={(status) =>
                setConnectedMap((prev) => ({ ...prev, tcpServer: status }))
              }
            />
          </div>

          <div className={activeNav === 'serial' ? 'flex flex-col flex-1 min-h-0' : 'hidden'}>
            <SerialView
              onConnectionChange={(status) =>
                setConnectedMap((prev) => ({ ...prev, serial: status }))
              }
            />
          </div>

          <div className={activeNav === 'bridge' ? 'flex flex-col flex-1 min-h-0' : 'hidden'}>
            <BridgeView
              onConnectionChange={(status) =>
                setConnectedMap((prev) => ({ ...prev, bridge: status }))
              }
            />

          </div>
          <div className={activeNav === 'about' ? 'flex flex-col flex-1 min-h-0' : 'hidden'}>
            <AboutView />
          </div>
        </div>
      </AppShell.Main>
    </AppShell>
  );
}