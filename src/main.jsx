import React, { createContext, useContext, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { MantineProvider, createTheme } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import App from './App';
import './index.css';

const ThemeColorContext = createContext({
  primaryColor: 'blue',
  setPrimaryColor: () => { },
});

export const useThemeColor = () => useContext(ThemeColorContext);

function Root() {
  const [primaryColor, setPrimaryColorState] = useState(() => {
    return localStorage.getItem('promon-theme-color') || 'blue';
  });

  const setPrimaryColor = (color) => {
    setPrimaryColorState(color);
    localStorage.setItem('promon-theme-color', color);
  };

  const theme = createTheme({
    primaryColor,
    fontFamily: 'Segoe UI, system-ui, sans-serif',
  });

  return (
    <ThemeColorContext.Provider value={{ primaryColor, setPrimaryColor }}>
      <MantineProvider theme={theme} defaultColorScheme="dark">
        <Notifications position="bottom-right" zIndex={1000} />
        <App />
      </MantineProvider>
    </ThemeColorContext.Provider>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);