'use client';

import { useState } from 'react';
import { MapPin } from 'lucide-react';
import demo from '@/data/demonstration/bangsar.json';

// Nearby shop pins share a few pixels at this scale. Leader lines keep labels
// readable while preserving the mapped points at the ends of those lines.
const placeMarkers = demo.places.map((place, i) => {
    const nearby = demo.places.filter(other => Math.hypot(other.point[0]-place.point[0], other.point[1]-place.point[1]) < 24);
    const angle = 2 * Math.PI * nearby.indexOf(place) / nearby.length;
    const radius = nearby.length > 1 ? 19 : 0;
    return { ...place, number: i+1, dx: Math.round(radius*Math.cos(angle)), dy: Math.round(radius*Math.sin(angle)) };
});

export default function BangsarMap() {
    const [proposed, setProposed] = useState(false);
    return (
        <section className="study-map-card" aria-labelledby="study-map-title">
            <header><MapPin aria-hidden size={18}/><h2 id="study-map-title">Bangsar walking network</h2></header>
            <div className="study-switch" role="group" aria-label="Choose network to display">
                <button type="button" aria-pressed={!proposed} onClick={() => setProposed(false)}>Mapped network</button>
                <button type="button" aria-pressed={proposed} onClick={() => setProposed(true)}>With proposed link</button>
            </div>
            <svg viewBox="0 0 540 340" role="img" aria-labelledby="network-description">
                <title id="network-description">{proposed ? 'Hypothetical network with an assumed step-free connection. Added connections are dashed.' : 'Archived reachable network. A cross marks the mapped steps.'}</title>
                <path d={demo.backdrop} className="study-backdrop"/>
                <path d={demo.reachable} className="study-reachable"/>
                {proposed && <path d={demo.gainedLines} className="study-added"/>}
                <path d={demo.barrier} className="study-barrier"/>
                <circle cx={demo.origin[0]} cy={demo.origin[1]} r={7} className="study-start"/>
                <text x={demo.origin[0] + 10} y={demo.origin[1] + 4} className="study-map-label">Start</text>
                <g transform={`translate(${demo.barrierPoint.join(' ')})`}><circle r="9" className="study-step"/><path d="M-4 -4L4 4M-4 4L4 -4" stroke="white" strokeWidth="2.5"/></g>
                {proposed && placeMarkers.map(place => <g key={place.id} transform={`translate(${place.point.join(' ')})`}>
                    <title>{place.number}. {place.name}</title>
                    {(place.dx !== 0 || place.dy !== 0) && <><line x2={place.dx} y2={place.dy} stroke="#772334" strokeWidth="1.5"/><circle r="2" fill="#772334"/></>}
                    <circle cx={place.dx} cy={place.dy} r="8" className="study-step"/>
                    <text className="study-index" x={place.dx} y={place.dy+4} textAnchor="middle">{place.number}</text>
                </g>)}
            </svg>
            <div className="study-legend"><span>━ Reachable path</span><span>× Mapped steps</span>{proposed && <span>┄ Proposed reach</span>}</div>
            <div className="study-result" aria-live="polite" aria-atomic="true">
                <p>{proposed ? 'Hypothetical step-free alternative' : 'Archived network with steps'}</p>
                <strong>{proposed ? demo.after : demo.before} mapped places</strong>
                <p>{proposed ? `${demo.after - demo.before} additional destinations within the same time budget.` : 'Reachable within 10 minutes at the modelled wheelchair pace.'}</p>
            </div>
            {proposed && <ol className="study-places">{demo.places.map(p => <li key={p.id}><strong>{p.name}</strong> <span>about {p.minutes} min</span></li>)}</ol>}
            <small>Source geometry © OpenStreetMap contributors · ODbL. <a href={`https://www.openstreetmap.org/way/${demo.osmWay}`}>View the mapped stairway</a></small>
        </section>
    );
}
