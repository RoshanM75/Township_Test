'use client';

import { useEffect, useState } from 'react';
import { pollWhileVisible } from '@/lib/visible-poll';
import { loadWeather, loadWeatherWarnings } from '@/lib/api';
import { cityWeatherCell, type WalkingWeather } from '@/lib/comfort';
import type { PilotId } from '@/lib/pilots';
import type { WeatherWarnings } from '@/lib/weather-warnings';

/** Poll a rounded weather cell, never the resident's exact GPS location. Reports
 * and graph refreshes have their own clocks and cannot restart these requests. */
export function useResidentWeather(area: PilotId, origin: [number, number]) {
    const cell = area === 'kuala-lumpur' ? cityWeatherCell(origin).join(',') : '';
    const [reading, setReading] = useState<{ area: PilotId; cell: string; forecast: WalkingWeather }>();
    const [warnings, setWarnings] = useState<{ area: PilotId; feed: WeatherWarnings }>();
    useEffect(() => {
        const position = cell ? cell.split(',').map(Number) as [number, number] : undefined;
        return pollWhileVisible(15 * 60_000, async signal => {
            const forecast = await loadWeather(area, position, signal);
            if (!signal.aborted) setReading({ area, cell, forecast });
        });
    }, [area, cell]);

    useEffect(() => pollWhileVisible(5 * 60_000, async signal => {
        const feed = await loadWeatherWarnings(area, signal);
        if (!signal.aborted) setWarnings({ area, feed });
    }), [area]);

    return {
        weather: reading?.area === area && reading.cell === cell ? reading.forecast : null,
        warningFeed: warnings?.area === area ? warnings.feed : null,
    };
}
