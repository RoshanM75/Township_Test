'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import type { PilotId } from '@/lib/pilots';

const HomeWalkPreview = dynamic(() => import('./HomeWalkPreview'), {
    loading: () => <p role="status">Loading the walking map…</p>,
});

export default function NeighbourhoodWalkPreview({ area }: { area: PilotId }) {
    const [open, setOpen] = useState(false);
    return <details className="tg-home-optional-map" onToggle={event => setOpen(event.currentTarget.open)}>
        <summary>Try the interactive walking map</summary>
        {open && <HomeWalkPreview area={area}/>}
    </details>;
}
