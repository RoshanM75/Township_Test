import type { HazardKind } from './routing.ts';
import type { MaintenanceDefect } from './types.ts';
import type { VerificationTarget } from './walking.ts';
import { observationFields } from './verification-fields.ts';
import { reportTarget, targetKey } from './operator.ts';
import type { PhotoReading } from './photo-hazard.ts';

/** The model can select visible cues only. It cannot supply measurements, access decisions or verification records. */
export const auditCues = {
    uneven_paving: { kind: 'broken_surface', evidence: 'A crack, gap or uneven paving appears in the image.', fields: ['surface_rating', 'crossfall_pct', 'clear_width_m'] },
    kerb_edge: { kind: 'no_ramp', evidence: 'A kerb edge is visible. Check both approaches for a usable ramp.', fields: ['has_kerb_ramp', 'kerb_height_m', 'slope_pct', 'step_free'] },
    steps: { kind: 'no_ramp', evidence: 'Steps are visible. A step-free alternative needs an on-site check.', fields: ['has_steps', 'step_count', 'handrail', 'step_free', 'level_connection_checked'] },
    obstruction: { kind: 'blocked', evidence: 'An object appears to obstruct the walking surface.', fields: ['clear_width_m', 'path_open', 'available'] },
    pooling_water: { kind: 'blocked', evidence: 'Water appears to have collected on the walking surface.', fields: ['path_open', 'surface_rating', 'available'] },
    low_light: { kind: 'light_out', evidence: 'The path looks dark or the light fitting appears damaged. Check operation after dark.', fields: ['lit_ratio'] },
    exposed_path: { kind: 'no_shade', evidence: 'The visible section appears exposed. Check roof coverage along the full segment.', fields: ['covered', 'roof_width_m', 'sheltered'] },
    damaged_crossing: { kind: 'broken_surface', evidence: 'The crossing surface or markings appear damaged.', fields: ['surface_rating', 'crossing_type', 'has_tactile', 'kerb_height_m'] },
    other_visible: { kind: 'check_requested', evidence: 'A pedestrian feature needs a closer look. Describe what you observed.', fields: [] },
} as const satisfies Record<string, {kind: HazardKind; evidence: string; fields: readonly string[]}>;
export type AuditCue = keyof typeof auditCues;

const malayCues: Record<AuditCue, string> = {
    uneven_paving: 'Rekahan, ruang atau permukaan tidak rata kelihatan dalam foto.',
    kerb_edge: 'Bendul kelihatan. Periksa tanjakan di kedua-dua pendekatan.',
    steps: 'Anak tangga kelihatan. Semak pilihan laluan tanpa tangga di lokasi.',
    obstruction: 'Objek kelihatan menghalang laluan pejalan kaki.',
    pooling_water: 'Air kelihatan bertakung di permukaan laluan.',
    low_light: 'Laluan kelihatan gelap atau lampu kelihatan rosak. Semak operasi selepas gelap.',
    exposed_path: 'Bahagian laluan dalam foto kelihatan terdedah. Semak bumbung sepanjang segmen.',
    damaged_crossing: 'Permukaan atau tanda lintasan kelihatan rosak.',
    other_visible: 'Ciri pejalan kaki ini perlu diperiksa. Terangkan pemerhatian anda.',
};
export function cueDescription(cue: AuditCue, language: 'ms' | 'en') {
    return language === 'ms' ? malayCues[cue] : auditCues[cue].evidence;
}
const malayChecks: Record<string, string> = {
    surface_rating: 'Keadaan permukaan laluan', crossfall_pct: 'Ukur kecerunan melintang (%)', clear_width_m: 'Ukur lebar bebas paling sempit (m)',
    has_kerb_ramp: 'Periksa tanjakan bendul', kerb_height_m: 'Ukur ketinggian bendul tertinggi (m)', slope_pct: 'Ukur kecerunan (%)',
    step_free: 'Semak akses tanpa tangga', has_steps: 'Periksa anak tangga', step_count: 'Kira anak tangga', handrail: 'Semak susur tangan',
    level_connection_checked: 'Semak sambungan antara tingkat', path_open: 'Semak sama ada laluan boleh dilalui', available: 'Semak ketersediaan kemudahan',
    lit_ratio: 'Semak liputan cahaya selepas gelap', covered: 'Semak bumbung sepanjang segmen', roof_width_m: 'Ukur lebar liputan bumbung (m)',
    sheltered: 'Semak tempat berteduh', crossing_type: 'Semak jenis lintasan', has_tactile: 'Semak turapan sentuhan',
};
export function checkLabel(field: {key: string; label: string}, language: 'ms' | 'en') {
    return language === 'ms' ? malayChecks[field.key] ?? field.label : field.label;
}
export const auditReasons = ['clear_view', 'multiple_interpretations', 'poor_view', 'unrelated_image', 'identifying_details'] as const;
type AuditReason = typeof auditReasons[number];
export type AuditDecision = { cue: AuditCue | null; reason: AuditReason };
export type DraftSource = 'device' | 'foundry';
// The cloud adapter accepts only this vocabulary. Reviewers can edit a draft,
// and the separate field-verification workflow owns any authoritative map change.
export const decisionSchema = { type: 'object', additionalProperties: false, required: ['cue', 'reason'],
    properties: { cue: { type: ['string', 'null'], enum: [...Object.keys(auditCues), null] }, reason: { type: 'string', enum: auditReasons } } } as const;

export function parseAuditDecision(value: unknown): AuditDecision {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw Error('Invalid audit response.');
    const data = value as Record<string, unknown>;
    if (Object.keys(data).length !== 2 || !Object.hasOwn(data, 'cue') || !Object.hasOwn(data, 'reason')
        || !(data.cue === null || (typeof data.cue === 'string' && Object.hasOwn(auditCues, data.cue)))
        || !auditReasons.includes(data.reason as AuditReason)
        || (data.cue === null && data.reason === 'clear_view')) throw Error('Invalid audit response.');
    // Ambiguous images always abstain, even if a model also proposes a category.
    return {cue: data.reason === 'clear_view' ? data.cue as AuditCue : null, reason: data.reason as AuditReason};
}

export function auditDeviceReading(reading: PhotoReading): AuditDecision {
    if (!reading.kind) return {cue: null, reason: reading.label === 'a selfie or portrait of a person' ? 'identifying_details' : 'unrelated_image'};
    if (!reading.confident) return {cue: null, reason: 'multiple_interpretations'};
    const label = reading.label ?? '';
    if (label.includes('crossing')) return {cue: 'damaged_crossing', reason: 'clear_view'};
    if (label.includes('stairs')) return {cue: 'steps', reason: 'clear_view'};
    if (label.includes('water')) return {cue: 'pooling_water', reason: 'clear_view'};
    const cues: Partial<Record<HazardKind, AuditCue>> = { blocked: 'obstruction', no_ramp: 'kerb_edge', light_out: 'low_light',
        broken_surface: 'uneven_paving', no_shade: 'exposed_path' };
    return {cue: cues[reading.kind] ?? 'other_visible', reason: 'clear_view'};
}

export function suggestedChecks(cue: AuditCue, target: VerificationTarget) {
    const keys: readonly string[] = auditCues[cue].fields;
    return observationFields(target).filter(field => keys.includes(field.key));
}

export function relatedAuditReports(reports: MaintenanceDefect[], edge: number | null, asset: string | null, kind: string | null) {
    const target = reportTarget({edge_id: edge, asset_id: asset});
    if (!target || !kind) return [];
    const key = targetKey(target);
    return reports.filter(report => {
        const other = reportTarget(report);
        return other && targetKey(other) === key && report.kind === kind && report.status !== 'fixed' && !report.dismissed_at;
    }).sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? '') || String(a.id).localeCompare(String(b.id))).slice(0, 5);
}
