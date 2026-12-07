'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Camera, Loader2, X } from 'lucide-react';
import { HYPOTHESIS_TEMPLATE, PHOTO_PROMPTS, readCompletePhotoScores, type PhotoScore } from '@/lib/photo-hazard';
import { auditCues, cueDescription, checkLabel, auditDeviceReading, parseAuditDecision, suggestedChecks, type AuditCue, type AuditDecision, type DraftSource } from '@/lib/accessibility-audit';
import type { VerificationTarget } from '@/lib/walking';
import type { PilotId } from '@/lib/pilots';
import type { HazardKind } from '@/lib/routing';
import { IS_PAGES_PREVIEW, sitePath } from '@/lib/site';
import { useReviewerKey } from '@/components/review/ReviewerAccess';
import AuditVoiceNote from './AuditVoiceNote';
import { residentText, type ResidentLanguage } from '@/lib/resident-language';

/* The model runs in the browser through transformers.js. It is loaded from a CDN at runtime
   (kept out of the bundle) and only when someone adds a photo; the browser caches it after that.
   Use the self-contained build: transformers.web.min.js imports onnxruntime by bare package name,
   which only a bundler can resolve, so a browser import of it always fails. */
const TRANSFORMERS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
const MODEL_ID = 'Xenova/clip-vit-base-patch32';

type Classifier = (image: string, labels: string[], options: { hypothesis_template: string }) => Promise<PhotoScore[]>;
type Progress = { status: string; progress?: number };
type TransformersModule = {
    pipeline: (task: 'zero-shot-image-classification', model: string,
        options: { dtype: 'q8'; progress_callback: (info: Progress) => void }) => Promise<Classifier>;
};

let classifierPromise: Promise<Classifier> | null = null;
let progressListener: ((percent: number) => void) | null = null;

function loadClassifier(onProgress: (percent: number) => void): Promise<Classifier> {
    progressListener = onProgress;
    if (!classifierPromise) {
        classifierPromise = (async () => {
            const transformers = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ TRANSFORMERS_URL) as TransformersModule;
            return transformers.pipeline('zero-shot-image-classification', MODEL_ID, {
                dtype: 'q8',
                progress_callback: info => {
                    if (info.status === 'progress_total' && typeof info.progress === 'number') progressListener?.(info.progress);
                },
            });
        })();
        classifierPromise.catch(() => { classifierPromise = null; });
    }
    return classifierPromise;
}

/** Shrinks the photo so it is quick to analyse and small enough to keep with the report. */
function shrinkPhoto(file: File, maxSide = 448): Promise<string> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => {
            const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(image.width * scale);
            canvas.height = Math.round(image.height * scale);
            const context = canvas.getContext('2d');
            URL.revokeObjectURL(url);
            if (!context) return reject(new Error('This browser cannot read the photo.'));
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/jpeg', 0.75));
        };
        image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file could not be opened as a photo.')); };
        image.src = url;
    });
}

type State = {phase: 'ready'} | {phase: 'loading'; progress?: number} | {phase: 'analysing'}
    | {phase: 'done'; decision: AuditDecision; source: DraftSource; score?: number} | {phase: 'failed'; message: string};

interface Props {
    photo: string | null; onPhoto: (photo: string | null) => void;
    onUse: (cue: AuditCue, source: DraftSource) => void;
    onNote: (text: string) => void;
    kindLabel: (kind: HazardKind) => string;
    target: VerificationTarget; area: PilotId; language: ResidentLanguage;
    keep: boolean; onKeep: (keep: boolean) => void;
}

export default function HazardPhotoInput({photo, onPhoto, onUse, onNote, kindLabel, target, area, language, keep, onKeep}: Props) {
    const inputId = useId();
    const inputRef = useRef<HTMLInputElement>(null);
    const run = useRef(0);
    const controller = useRef<AbortController | null>(null);
    const [state, setState] = useState<State>({phase: 'ready'});
    const [consent, setConsent] = useState(false);
    const [token] = useReviewerKey(area);
    const [cloud, setCloud] = useState({photo: false, speech: false});
    const say = (en: string, ms: string) => language === 'ms' ? ms : en;
    const busy = state.phase === 'loading' || state.phase === 'analysing';
    useEffect(() => {
        if (IS_PAGES_PREVIEW || !token) return;
        const probe = new AbortController();
        void fetch(sitePath(`/api/audit-assistance?area=${area}`), {signal: probe.signal, cache: 'no-store', headers: {Authorization: `Bearer ${token}`}})
            .then(response => response.ok ? response.json() : null).then(value => {
                if (!probe.signal.aborted && value) setCloud({photo: value.photo === true, speech: value.speech === true});
            }).catch(() => {});
        return () => probe.abort();
    }, [area, token]);
    useEffect(() => () => { run.current++; controller.current?.abort(); }, []);

    function reset() {
        controller.current?.abort(); setConsent(false); onKeep(false); setState({phase: 'ready'});
        return ++run.current;
    }
    async function choose(file: File | undefined) {
        if (!file) return;
        const id = reset();
        try {
            if (file.size > 15_000_000 || !file.type.startsWith('image/')) throw Error();
            const shrunk = await shrinkPhoto(file);
            if (run.current === id) onPhoto(shrunk);
        } catch { if (run.current === id) setState({phase: 'failed', message: say('Choose an image smaller than 15 MB, or type your observation.', 'Pilih imej di bawah 15 MB atau taip pemerhatian anda.')}); }
    }
    async function analyse(source: DraftSource) {
        if (!photo || busy || (source === 'foundry' && (!consent || !cloud.photo || !token))) return;
        const id = ++run.current;
        const abort = new AbortController();
        controller.current = abort;
        setState({phase: 'loading'});
        try {
            if (source === 'foundry') {
                const blob = await (await fetch(photo, {signal: abort.signal})).blob();
                const response = await fetch(sitePath(`/api/audit-assistance?area=${area}&mode=photo`), {
                    method: 'POST', signal: abort.signal, headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg', 'X-Audit-Consent': 'send-this-file-v1'}, body: blob});
                const result = await response.json();
                if (!response.ok) throw Error();
                const decision = parseAuditDecision(result.decision);
                if (run.current === id) setState({phase: 'done', source, decision});
            } else {
                const classify = await loadClassifier(progress => { if (run.current === id) setState({phase: 'loading', progress}); });
                if (run.current !== id) return;
                setState({phase: 'analysing'});
                const scores = await classify(photo, PHOTO_PROMPTS.map(prompt => prompt.label), { hypothesis_template: HYPOTHESIS_TEMPLATE });
                const reading = readCompletePhotoScores(scores);
                if (run.current === id) setState({phase: 'done', source, decision: auditDeviceReading(reading), score: reading.confidence});
            }
        } catch {
            if (run.current === id) setState({phase: 'failed', message: say('Photo assistance is unavailable. Choose a category and type what you observed.', 'Bantuan foto tidak tersedia. Pilih kategori dan taip pemerhatian anda.')});
        }
    }
    const decision = state.phase === 'done' ? state.decision : undefined;
    const cue = decision?.cue;
    const checks = cue ? suggestedChecks(cue, target) : [];
    const abstentions = {
        clear_view: '', multiple_interpretations: say('Several categories fit this image.', 'Beberapa kategori sepadan dengan imej ini.'),
        poor_view: say('The feature is difficult to see.', 'Ciri ini sukar dilihat.'),
        unrelated_image: say('No clear infrastructure feature was identified.', 'Tiada ciri infrastruktur yang jelas dikenal pasti.'),
        identifying_details: say('This image may show a person or identifying detail. Remove it and use a closer infrastructure-only image.', 'Imej ini mungkin menunjukkan identiti seseorang. Gunakan imej prasarana sahaja.'),
    };
    return <div className="tg-photo tg-stack">
        <p className="tg-label">{residentText(language, 'Photo (optional)')}</p>
        <p className="tg-small">{say('Photograph public infrastructure only. Leave out faces, vehicle plates and private details.', 'Ambil gambar prasarana awam sahaja. Elakkan wajah, nombor plat dan maklumat peribadi.')}</p>
        {photo ? <div className="tg-photo-thumb">
            {/* eslint-disable-next-line @next/next/no-img-element -- local metadata-free thumbnail */}
            <img src={photo} alt={say('Selected infrastructure photo', 'Foto prasarana dipilih')} />
            <button type="button" aria-label={residentText(language, 'Remove photo')} onClick={() => { reset(); onPhoto(null); if (inputRef.current) inputRef.current.value = ''; }}><X size={17} aria-hidden /></button>
        </div> : <button type="button" className="tg-photo-add" onClick={() => inputRef.current?.click()}><Camera size={21} aria-hidden />{residentText(language, 'Add photo')}</button>}
        <input ref={inputRef} id={inputId} type="file" accept="image/*" aria-label={residentText(language, 'Add photo')} hidden onChange={event => void choose(event.target.files?.[0])}/>
        {photo && <>
            <button type="button" className="tg-btn" disabled={busy} onClick={() => analyse('device')}>{say('Suggest checks on this device', 'Cadangkan semakan pada peranti ini')}</button>
            <p className="tg-small">{say('First use downloads a model. The photo stays on this device during this check.', 'Penggunaan pertama memuat turun model. Foto kekal pada peranti semasa semakan ini.')}</p>
            {cloud.photo && token && <details className="tg-details"><summary>{say('Microsoft Foundry photo assistance', 'Bantuan foto Microsoft Foundry')}</summary>
                <label><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}/> {say('I have permission to send this resized infrastructure photo to the configured Microsoft service for analysis.', 'Saya mempunyai kebenaran untuk menghantar foto prasarana ini ke perkhidmatan Microsoft bagi analisis.')}</label>
                <button type="button" disabled={!consent || busy} className="tg-btn" onClick={() => analyse('foundry')}>{say('Send this photo for analysis', 'Hantar foto ini untuk analisis')}</button>
            </details>}
            <label className="tg-small"><input type="checkbox" checked={keep} onChange={e => onKeep(e.target.checked)}/> {say('Keep a photo copy in my device report history until I remove it.', 'Simpan salinan foto dalam sejarah laporan peranti sehingga saya memadamkannya.')}</label>
        </>}
        <div aria-live="polite" role="status">
            {busy && <p className="tg-small"><Loader2 aria-hidden size={15} className="tg-spin"/> {say('Reading photo…', 'Menganalisis foto…')}{state.phase === 'loading' && state.progress !== undefined && ` ${Math.round(state.progress)}%`}</p>}
            {state.phase === 'failed' && <p className="tg-note">{state.message}</p>}
            {decision && !cue && <p className="tg-note">{abstentions[decision.reason]} {say('Choose a category manually.', 'Pilih kategori secara manual.')}</p>}
        </div>
        {cue && state.phase === 'done' && <div className="tg-card tg-stack">
            <strong>{say('Review suggestion', 'Semak cadangan')} · {kindLabel(auditCues[cue].kind)}</strong>
            <p>{cueDescription(cue, language)}</p>
            {state.score !== undefined && <p className="tg-small">{say('Relative model score', 'Skor relatif model')} {state.score.toFixed(2)} · {say('uncalibrated', 'tidak ditentukur')}</p>}
            {checks.length > 0 && <div><strong>{say('Check on site', 'Semak di lokasi')}</strong><ul className="list-disc pl-5">{checks.map(field => <li key={field.key}>{checkLabel(field, language)}</li>)}</ul></div>}
            <button type="button" className="tg-btn" onClick={() => onUse(cue, state.source)}>{say('Use in editable report', 'Guna dalam laporan boleh sunting')}</button>
        </div>}
        {state.phase === 'done' && <details className="tg-details"><summary>{say('Evaluation record', 'Rekod penilaian')}</summary>
            <p className="tg-small">{say('Copy the decision into the prediction file for your independent evaluation. The record contains no photo or location.', 'Salin keputusan ke fail ramalan untuk penilaian bebas. Rekod tiada foto atau lokasi.')}</p>
            <code className="break-all">{JSON.stringify(state.decision)}</code>
        </details>}
        {cloud.speech && token && <AuditVoiceNote area={area} language={language} token={token} onNote={onNote}/>}
    </div>;
}
