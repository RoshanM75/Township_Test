import { createHash, randomBytes } from 'node:crypto';

export const STAFF_ROLES = ['surveyor', 'reviewer', 'maintenance', 'admin'] as const;
export type StaffRole = typeof STAFF_ROLES[number];
export type Permission = 'read' | 'survey' | 'verify' | 'maintain' | 'admin';
const permissions: Record<StaffRole, readonly Permission[]> = {
    surveyor: ['read', 'survey'],
    reviewer: ['read', 'survey', 'verify'],
    maintenance: ['read', 'maintain'],
    admin: ['read', 'survey', 'verify', 'maintain', 'admin'],
};
export function permitted(role: StaffRole, permission: Permission) {
    return permissions[role]?.includes(permission) === true;
}
export function makeStaffSecret() { return randomBytes(32).toString('base64url'); }
export function validStaffSecret(token: string) { return /^[A-Za-z0-9_-]{43}$/.test(token); }
export function staffHash(token: string) { return createHash('sha256').update(token).digest('hex'); }
