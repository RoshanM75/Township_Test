'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { residentText, type ResidentLanguage } from '@/lib/resident-language';

export function Sheet({ title, onClose, children, language = 'en', variant }: { title: string; onClose: () => void; children: ReactNode; language?: ResidentLanguage;variant?:'sidequest' }) {
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const element = dialog.current;
        element?.showModal();
        return () => element?.close();
    }, []);
    return (
        <dialog ref={dialog} aria-label={title} className={variant==='sidequest'?'tg-dialog tg-quest-dialog':'tg-dialog'} onCancel={event => { event.preventDefault(); onClose(); }}
            onClick={event => { if (event.currentTarget === event.target) onClose(); }}>
            <div className="tg-dialog-panel">
                <div className="tg-sheet-handle" aria-hidden />
                <div className="tg-dialog-heading">
                    <h2 className="tg-h2">{title}</h2>
                    <button type="button" className="tg-close" aria-label={residentText(language, 'Close')} onClick={onClose}><X size={20} aria-hidden /></button>
                </div>
                {children}
            </div>
        </dialog>
    );
}

export function SettingSwitch({ label, hint, checked, onChange, language }: {
    label: string; hint: string; checked: boolean; onChange: (v: boolean) => void; language: ResidentLanguage;
}) {
    return (
        <button type="button" role="switch" aria-checked={checked} className="tg-card" onClick={() => onChange(!checked)}>
            <span style={{ flex: 1 }}>
                <span style={{ display: 'block', fontWeight: 800 }}>{label}</span>
                <span className="tg-small" style={{ display: 'block' }}>{hint}</span>
            </span>
            <span className="tg-state">{residentText(language, checked ? 'On' : 'Off')}</span>
        </button>
    );
}
