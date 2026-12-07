import { apiError, json } from '@/lib/server/http';
import { requestArea } from '@/lib/server/pilots';
import { requireReviewer } from '@/lib/server/reviewer';
import { consumeQuota } from '@/lib/server/rate-limit';
import { RequestError } from '@/lib/server/validation';
import { auditServices, readAuditBytes, requestPhotoAudit, transcribeAuditNote } from '@/lib/server/audit-provider';

export async function GET(request: Request) {
    try {
        await requireReviewer(request, 'survey', requestArea(request));
        const {foundry, speech} = auditServices(process.env);
        return json({photo: Boolean(foundry), speech: Boolean(speech)});
    } catch (error) { return apiError(error); }
}

export async function POST(request: Request) {
    try {
        const actor = await requireReviewer(request, 'survey', requestArea(request));
        await consumeQuota(request, 'cloud-audit', 8, actor.id);
        const params = new URL(request.url).searchParams;
        if (params.get('mode') === 'speech') {
            const bytes = await readAuditBytes(request, 'audio/wav');
            return json({text: await transcribeAuditNote(bytes, params.get('language') ?? '', process.env)});
        }
        if (params.get('mode') !== 'photo') throw new RequestError('Choose photo or voice assistance.');
        return json({decision: await requestPhotoAudit(await readAuditBytes(request, 'image/jpeg'), process.env)});
    } catch (error) { return apiError(error); }
}
