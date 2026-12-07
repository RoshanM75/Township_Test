'use client';

import { useEffect, useRef, useState } from 'react';
import { loadGraph, loadHazards, loadPilotContext, loadReports, loadWalkingData } from '@/lib/api';
import { withMappedDetails } from '@/lib/pilot-walking-details';
import { IS_PAGES_PREVIEW } from '@/lib/site';
import type { PilotContext, PilotId } from '@/lib/pilots';
import type { HazardReport, PathEdge, PathNode } from '@/lib/routing';
import type { MaintenanceDefect } from '@/lib/types';
import type { WalkingData } from '@/lib/walking';

/** Topology is tied to a source release. Reports and observations can change
 * between releases. A refresh fetches geometry again only when its identity changes. */
export function useResidentNetwork(area: PilotId, onOriginReady: (data: WalkingData, origin: [number, number]) => void) {
    const [nodes, setNodes] = useState<PathNode[]>([]);
    const [edges, setEdges] = useState<PathEdge[]>([]);
    const [sourceWalkingData, setWalkingData] = useState<WalkingData | null>(null);
    const [pilotData, setPilotData] = useState<PilotContext | null>(null);
    const [networkSnapshot, setNetworkSnapshot] = useState<string | null>(null);
    const [hazards, setHazards] = useState<HazardReport[]>([]);
    const [reports, setReports] = useState<MaintenanceDefect[]>([]);
    const [loadingDb, setLoading] = useState(true);
    const [dataError, setDataError] = useState(false);
    const [conditionFetchedAt, setFetchedAt] = useState<string | null>(null);
    const [conditionUnavailable, setUnavailable] = useState(false);
    const refreshRef = useRef<(() => void) | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        let context: PilotContext | null = null;
        let dataset: string | undefined;
        let walkingSignature: string | null = null;
        let running = false;
        let requestedAgain = false;
        const loadBase = () => Promise.all([loadGraph(area, signal), loadPilotContext(area, signal)]);

        async function refresh(explicit = false) {
            if (signal.aborted || (!explicit && document.hidden)) return;
            if (running) {
                // A submission can finish while a poll is in flight. Discard that old
                // response and fetch once more so it cannot erase the submitted case.
                if (explicit) requestedAgain = true;
                return;
            }
            running = true;
            try {
                const [walking, live, queue, initialBase] = await Promise.all([
                    loadWalkingData(area, undefined, signal), loadHazards(area, signal),
                    loadReports('all', area, undefined, signal), context ? null : loadBase(),
                ]);
                if (signal.aborted || requestedAgain) return;
                const changedRelease = walking.dataset_id && walking.dataset_id !== dataset;
                const base = initialBase ?? (changedRelease ? await loadBase() : null);
                if (signal.aborted || requestedAgain) return;

                // as_of tracks when this feed was read. Only re-enrich its places
                // and invalidate the planner when the underlying observations change.
                const signature = JSON.stringify({ ...walking, as_of: '' });
                if (base) {
                    const [graph, nextContext] = base;
                    const releases = [walking.dataset_id, graph.source.dataset_id, nextContext.dataset_id].filter(Boolean);
                    if (new Set(releases).size > 1) {
                        throw Error('Walking observations, places and paths belong to different map releases.');
                    }
                    dataset = walking.dataset_id ?? graph.source.dataset_id;
                    const mapped = withMappedDetails(graph.edges, { ...walking, area_id: area, dataset_id: dataset }, nextContext);
                    context = nextContext;
                    setPilotData(context);
                    setNodes(graph.nodes);
                    setEdges(mapped.edges);
                    setNetworkSnapshot(graph.source.snapshot_at ?? null);
                    setWalkingData(mapped.walking);
                    onOriginReady(mapped.walking, graph.source.origin?.coordinates ?? context.origin.coordinates);
                } else if (context && signature !== walkingSignature) {
                    setWalkingData(withMappedDetails([], { ...walking, area_id: area, dataset_id: walking.dataset_id ?? dataset }, context).walking);
                }
                walkingSignature = signature;
                setHazards(previous => JSON.stringify(previous) === JSON.stringify(live.hazards) ? previous : live.hazards);
                setReports(previous => JSON.stringify(previous) === JSON.stringify(queue.reports) ? previous : queue.reports);
                setFetchedAt(walking.as_of);
                setDataError(false);
                setUnavailable(false);
            } catch {
                if (!signal.aborted && !requestedAgain) {
                    setDataError(!context);
                    setUnavailable(true);
                }
            } finally {
                running = false;
                if (!signal.aborted) {
                    if (requestedAgain) {
                        requestedAgain = false;
                        void refresh(true);
                    } else {
                        setLoading(false);
                    }
                }
            }
        }

        refreshRef.current = () => { void refresh(true); };
        void refresh(true);
        const onVisible = () => { if (!document.hidden) void refresh(); };
        const timer = IS_PAGES_PREVIEW ? undefined : window.setInterval(() => { void refresh(); }, 30_000);
        if (!IS_PAGES_PREVIEW) document.addEventListener('visibilitychange', onVisible);
        return () => {
            controller.abort();
            refreshRef.current = null;
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [area, onOriginReady]);

    function refreshNetwork() {
        if (!pilotData) setLoading(true);
        refreshRef.current?.();
    }

    function addSubmittedReport(hazard: HazardReport, report: MaintenanceDefect) {
        setHazards(previous => [...previous.filter(item => item.id !== hazard.id), hazard]);
        setReports(previous => [report, ...previous.filter(item => item.id !== report.id)]);
        refreshNetwork();
    }

    return { nodes, edges, sourceWalkingData, pilotData, networkSnapshot, hazards, reports,
        loadingDb, dataError, conditionFetchedAt, conditionUnavailable, refreshNetwork, addSubmittedReport };
}
