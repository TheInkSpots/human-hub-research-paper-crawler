import { useCallback, useEffect, useState } from 'react';

export type ThemePreference = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'humanhub.theme';

function readStoredTheme(): ThemePreference {
    try {
        const val = localStorage.getItem(STORAGE_KEY);
        if (val === 'light' || val === 'dark' || val === 'system') return val;
    } catch {
        // ignore storage errors
    }
    return 'system';
}

function resolveDark(pref: ThemePreference): boolean {
    if (pref === 'dark') return true;
    if (pref === 'light') return false;
    return (
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches
    );
}

export function useTheme() {
    const [theme, setThemeState] = useState<ThemePreference>(readStoredTheme);
    const [isDark, setIsDark] = useState<boolean>(() => resolveDark(readStoredTheme()));

    const apply = useCallback((pref: ThemePreference) => {
        const dark = resolveDark(pref);
        setIsDark(dark);
        document.documentElement.classList.toggle('dark', dark);
    }, []);

    const setTheme = useCallback(
        (next: ThemePreference) => {
            setThemeState(next);
            try {
                localStorage.setItem(STORAGE_KEY, next);
            } catch {
                // ignore
            }
            apply(next);
        },
        [apply],
    );

    const cycleTheme = useCallback(() => {
        setTheme(theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light');
    }, [theme, setTheme]);

    useEffect(() => {
        apply(theme);
        if (theme !== 'system') return;
        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        const onChange = () => apply('system');
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
    }, [theme, apply]);

    // Keyboard shortcut: Shift+D cycles theme
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const tag = document.activeElement?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
            if (e.shiftKey && e.key.toLowerCase() === 'd' && !e.metaKey && !e.ctrlKey) {
                e.preventDefault();
                cycleTheme();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [cycleTheme]);

    return { theme, isDark, setTheme, cycleTheme };
}
