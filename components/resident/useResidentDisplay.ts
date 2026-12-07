'use client';

import { useEffect, useState } from 'react';
import type { MapMode } from '@/components/map/ResidentMap';
import { normaliseMapTheme, type MapTheme } from '@/lib/map-themes';
import type { ResidentLanguage } from '@/lib/resident-language';

type TextScale = 'normal' | 'large' | 'xlarge';
export interface DisplayPreferences {
    mapMode: MapMode;
    mapTheme: MapTheme;
    showLandmarkModels: boolean;
    scale: TextScale;
    highContrast: boolean;
    reduceMotion: boolean;
    vibrate: boolean;
    speak: boolean;
    language: ResidentLanguage;
    showActivity: boolean;
    showFrequentPlaces: boolean;
}

export const DEFAULT_PREFS: DisplayPreferences = {
    mapMode: '3d', mapTheme: 'classic', showLandmarkModels: true, scale: 'normal', highContrast: false,
    reduceMotion: false, vibrate: true, speak: false, language: 'en', showActivity: true, showFrequentPlaces: true,
};
const PREFS_KEY = 'townshipgo:prefs';
const SCALE_PCT: Record<TextScale, string> = { normal: '100%', large: '112.5%', xlarge: '125%' };

/** Display settings stay on the device. Read legacy keys individually so one bad
 * value cannot hide the map or override the system's reduced-motion preference. */
export function useResidentDisplay() {
    const [prefs, setPrefs] = useState<DisplayPreferences>(() => {
        let stored: Partial<DisplayPreferences> | null = null;
        try {
            const raw = localStorage.getItem(PREFS_KEY);
            if (raw) stored = JSON.parse(raw);
        } catch { /* ignore inaccessible storage */ }
        const systemReduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        return {
            mapMode: stored?.mapMode === '2d' ? '2d' : '3d',
            mapTheme: normaliseMapTheme(stored?.mapTheme),
            showLandmarkModels: stored?.showLandmarkModels !== false,
            scale: stored?.scale === 'large' || stored?.scale === 'xlarge' ? stored.scale : 'normal',
            highContrast: stored?.highContrast === true,
            reduceMotion: typeof stored?.reduceMotion === 'boolean' ? stored.reduceMotion : systemReduce,
            vibrate: stored?.vibrate !== false,
            speak: stored?.speak === true,
            language: stored?.language === 'ms' ? 'ms' : 'en',
            showActivity: stored?.showActivity !== false,
            showFrequentPlaces: stored?.showFrequentPlaces !== false,
        };
    });
    const { language } = prefs;
    useEffect(() => {
        try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
    }, [prefs]);

    // Restore the surrounding app's scale when the resident leaves the planner.
    useEffect(() => {
        const root = document.documentElement;
        const previous = root.style.fontSize;
        root.style.fontSize = SCALE_PCT[prefs.scale];
        return () => { root.style.fontSize = previous; };
    }, [prefs.scale]);

    function setPref<K extends keyof DisplayPreferences>(key: K, value: DisplayPreferences[K]) {
        setPrefs((p) => ({ ...p, [key]: value }));
    }

    function buzz(ms = 40) {
        if (prefs.vibrate && typeof navigator.vibrate === 'function') navigator.vibrate(ms);
    }

    function speak(text: string, force = false) {
        if (!force && !prefs.speak) return;
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = language === 'ms' ? 'ms-MY' : 'en-MY';
        u.rate = 0.9;
        window.speechSynthesis.speak(u);
    }

    return { prefs, setPrefs, setPref, language, labelScale: parseFloat(SCALE_PCT[prefs.scale]) / 100,
        canSpeak: 'speechSynthesis' in window, buzz, speak };
}
