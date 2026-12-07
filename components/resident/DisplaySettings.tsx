'use client';

import { residentText, type ResidentLabel } from '@/lib/resident-language';
import { Sheet, SettingSwitch } from './ResidentSheet';
import type { DisplayPreferences } from './useResidentDisplay';

interface Props {
    prefs: DisplayPreferences;
    setPref: <K extends keyof DisplayPreferences>(key: K, value: DisplayPreferences[K]) => void;
    canSpeak: boolean;
    onClose: () => void;
}

/** The same device preferences drive this sheet, onboarding and map labels. */
export default function DisplaySettings({ prefs, setPref, canSpeak, onClose }: Props) {
    const { language } = prefs;
    const t = (label: ResidentLabel) => residentText(language, label);
    return <Sheet title={t('Text and display')} onClose={onClose} language={language}>
        <div className="tg-stack">
            <label className="tg-label">{t('App language')}
                <select className="tg-input" value={language} onChange={event => setPref('language', event.target.value === 'ms' ? 'ms' : 'en')}>
                    <option value="en" lang="en">English</option><option value="ms" lang="ms">Bahasa Melayu</option>
                </select>
            </label>
            <fieldset>
                <legend className="tg-label">{t('Text size')}</legend>
                <div className="grid grid-cols-3 gap-2">
                    {([['normal', 'Normal'], ['large', 'Large'], ['xlarge', 'Extra large']] as const).map(([size, label]) => (
                        <label className="tg-size-choice" key={size}>
                            <input className="sr-only" type="radio" name="resident-text-size" checked={prefs.scale === size}
                                onChange={() => setPref('scale', size)} />
                            <span className="tg-card tg-card-center">{t(label)}</span>
                        </label>
                    ))}
                </div>
            </fieldset>

            <SettingSwitch
                label={t('High contrast')} language={language}
                hint="Black text, white background, thicker borders"
                checked={prefs.highContrast}
                onChange={(v) => setPref('highContrast', v)}
            />
            <SettingSwitch
                label={t('Reduce movement')} language={language}
                hint="The map jumps instead of gliding"
                checked={prefs.reduceMotion}
                onChange={(v) => setPref('reduceMotion', v)}
            />
            <SettingSwitch
                label={t('Vibrate when I tap')} language={language}
                hint="A short buzz to confirm a tap"
                checked={prefs.vibrate}
                onChange={(v) => setPref('vibrate', v)}
            />
            {canSpeak && (
                <SettingSwitch
                    label={t('Spoken directions and updates')} language={language}
                    hint={t('Hear route updates when GPS guidance is enabled.')}
                    checked={prefs.speak}
                    onChange={(v) => setPref('speak', v)}
                />
            )}
            <p className="tg-small" style={{ margin: 0 }}>Your choices are saved on this device.</p>
        </div>
    </Sheet>;
}
