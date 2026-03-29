import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { darkColors, lightColors, type ColorScheme, getStepColors, type StepType } from '@/constants/colors';

export type Theme = 'dark' | 'light';
export type FontSize = 'small' | 'medium' | 'large';

export const MODELS = [
  { id: 'gpt-4.1', label: 'GPT-4.1', desc: 'الأقوى والأدق' },
  { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini', desc: 'سريع واقتصادي' },
  { id: 'gpt-4o', label: 'GPT-4o', desc: 'متوازن ومتعدد الوسائط' },
  { id: 'gpt-4o-mini', label: 'GPT-4o Mini', desc: 'خفيف وفوري' },
  { id: 'o4-mini', label: 'o4 Mini', desc: 'تفكير منطقي متقدم' },
];

export const FONT_SIZES: Record<FontSize, { base: number; sm: number; xs: number; line: number }> = {
  small:  { base: 14, sm: 12, xs: 11, line: 21 },
  medium: { base: 15, sm: 13, xs: 12, line: 24 },
  large:  { base: 17, sm: 15, xs: 13, line: 27 },
};

type AppContextType = {
  theme: Theme;
  toggleTheme: () => void;
  colors: ColorScheme;
  stepColors: Record<StepType, { color: string; dim: string }>;
  model: string;
  setModel: (m: string) => void;
  fontSize: FontSize;
  setFontSize: (s: FontSize) => void;
  messageCount: number;
  incrementMessageCount: () => void;
};

const AppContext = createContext<AppContextType | null>(null);

const STORAGE_KEYS = {
  theme: '@manus_theme',
  model: '@manus_model',
  fontSize: '@manus_font_size',
  messageCount: '@manus_message_count',
};

export function AppContextProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>('dark');
  const [model, setModelState] = useState('gpt-4.1');
  const [fontSize, setFontSizeState] = useState<FontSize>('medium');
  const [messageCount, setMessageCount] = useState(0);

  useEffect(() => {
    (async () => {
      const [t, m, fs, mc] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEYS.theme),
        AsyncStorage.getItem(STORAGE_KEYS.model),
        AsyncStorage.getItem(STORAGE_KEYS.fontSize),
        AsyncStorage.getItem(STORAGE_KEYS.messageCount),
      ]);
      if (t) setTheme(t as Theme);
      if (m) setModelState(m);
      if (fs) setFontSizeState(fs as FontSize);
      if (mc) setMessageCount(Number(mc));
    })();
  }, []);

  const toggleTheme = async () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    await AsyncStorage.setItem(STORAGE_KEYS.theme, next);
  };

  const setModel = async (m: string) => {
    setModelState(m);
    await AsyncStorage.setItem(STORAGE_KEYS.model, m);
  };

  const setFontSize = async (s: FontSize) => {
    setFontSizeState(s);
    await AsyncStorage.setItem(STORAGE_KEYS.fontSize, s);
  };

  const incrementMessageCount = async () => {
    const next = messageCount + 1;
    setMessageCount(next);
    await AsyncStorage.setItem(STORAGE_KEYS.messageCount, String(next));
  };

  const colors = theme === 'dark' ? darkColors : lightColors;
  const stepColors = getStepColors(colors);

  return (
    <AppContext.Provider value={{
      theme, toggleTheme, colors, stepColors,
      model, setModel,
      fontSize, setFontSize,
      messageCount, incrementMessageCount,
    }}>
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppContext must be used within AppContextProvider');
  return ctx;
}
