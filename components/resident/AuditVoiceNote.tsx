'use client';

import { useEffect, useRef, useState } from 'react';
import type { ResidentLanguage } from '@/lib/resident-language';
import type { PilotId } from '@/lib/pilots';
import { sitePath } from '@/lib/site';

async function pcmWav(blob: Blob) {
    const reader = new AudioContext();
    try {
        const buffer = await reader.decodeAudioData(await blob.arrayBuffer());
        const samples = Math.min(240000, Math.ceil(buffer.duration * 16000));
        const offline = new OfflineAudioContext(1, samples, 16000);
        const source = offline.createBufferSource();
        source.buffer = buffer;
        source.connect(offline.destination);
        source.start();
        const mono = (await offline.startRendering()).getChannelData(0);
        const data = new ArrayBuffer(44 + mono.length * 2);
        const view = new DataView(data);
        const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i)); };
        text(0, 'RIFF'); view.setUint32(4, data.byteLength - 8, true); text(8, 'WAVEfmt ');
        view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
        view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
        text(36, 'data'); view.setUint32(40, mono.length * 2, true);
        mono.forEach((value, i) => view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, value)) * 32767), true));
        return new Blob([data], {type: 'audio/wav'});
    } finally { await reader.close(); }
}

export default function AuditVoiceNote({area, language, onNote, token}: {
    area: PilotId; language: ResidentLanguage; onNote: (text: string) => void; token: string;
}) {
    const [phase, setPhase] = useState<'idle' | 'starting' | 'recording' | 'ready' | 'sending'>('idle');
    const [clip, setClip] = useState<Blob | null>(null);
    const [message, setMessage] = useState('');
    const recorder = useRef<MediaRecorder | null>(null);
    const live = useRef(true);
    const controller = useRef<AbortController | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => {
        live.current = true;
        return () => {
            live.current = false; controller.current?.abort(); clearTimeout(timer.current);
            if (recorder.current?.state === 'recording') recorder.current.stop();
            recorder.current?.stream.getTracks().forEach(track => track.stop());
        };
    }, []);
    const say = (en: string, ms: string) => language === 'ms' ? ms : en;

    async function record() {
        setMessage(''); setPhase('starting');
        let stream: MediaStream | undefined;
        try {
            if (!navigator.mediaDevices || typeof MediaRecorder === 'undefined') throw Error();
            stream = await navigator.mediaDevices.getUserMedia({audio: true});
            if (!live.current) { stream.getTracks().forEach(track => track.stop()); return; }
            const mic = new MediaRecorder(stream);
            recorder.current = mic;
            const chunks: Blob[] = [];
            mic.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
            mic.onstop = () => {
                clearTimeout(timer.current); mic.stream.getTracks().forEach(track => track.stop());
                if (live.current) { setClip(new Blob(chunks, {type: mic.mimeType})); setPhase('ready'); }
            };
            mic.start();
            timer.current = setTimeout(() => { if (mic.state === 'recording') mic.stop(); }, 15000);
            setPhase('recording');
        } catch {
            stream?.getTracks().forEach(track => track.stop());
            if (live.current) { setPhase('idle'); setMessage(say('Microphone unavailable. Type your note below.', 'Mikrofon tidak tersedia. Taip catatan anda.')); }
        }
    }
    async function send() {
        if (!clip) return;
        const abort = new AbortController();
        controller.current = abort;
        setPhase('sending'); setMessage('');
        try {
            const wav = await pcmWav(clip);
            const locale = language === 'ms' ? 'ms-MY' : 'en-MY';
            const response = await fetch(sitePath(`/api/audit-assistance?area=${area}&mode=speech&language=${locale}`), {
                method: 'POST', signal: abort.signal, headers: {'Authorization': `Bearer ${token}`, 'Content-Type': 'audio/wav', 'X-Audit-Consent': 'send-this-file-v1'}, body: wav});
            const data = await response.json();
            if (!response.ok || typeof data.text !== 'string') throw Error(data.error);
            if (live.current) { onNote(data.text); setMessage(say('Review and edit the transcript in Notes.', 'Semak dan edit transkrip dalam Catatan.')); }
        } catch { if (live.current) setMessage(say('Transcription unavailable. Type your note below.', 'Transkripsi tidak tersedia. Taip catatan anda.')); }
        finally { if (live.current) { setClip(null); setPhase('idle'); } }
    }
    return <div className="tg-stack">
        <p className="tg-small">{say('Voice note · up to 15 seconds. Record only your own voice. Sending shares the clip with Microsoft Speech for transcription.', 'Nota suara · sehingga 15 saat. Rakam suara sendiri sahaja. Penghantaran berkongsi klip dengan Microsoft Speech untuk transkripsi.')}</p>
        {phase === 'idle' && <button type="button" className="tg-btn" onClick={record}>{say('Record a voice note', 'Rakam nota suara')}</button>}
        {phase === 'recording' && <button type="button" className="tg-btn" onClick={() => recorder.current?.stop()}>{say('Stop recording', 'Henti rakaman')}</button>}
        {phase === 'ready' && <><button type="button" className="tg-btn" onClick={send}>{say('Send this clip for transcription', 'Hantar klip ini untuk transkripsi')}</button>
            <button type="button" className="tg-text-action" onClick={() => { setClip(null); setPhase('idle'); }}>{say('Discard clip', 'Padam klip')}</button></>}
        <p role="status" className="tg-small">{phase === 'starting' ? say('Opening microphone…', 'Membuka mikrofon…') : phase === 'sending' ? say('Transcribing…', 'Mentranskripsi…') : message}</p>
    </div>;
}
