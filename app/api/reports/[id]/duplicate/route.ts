import { linkDuplicate } from '@/lib/server/repository';
import { apiError, json, readJson } from '@/lib/server/http';
import { validateReportId } from '@/lib/server/validation';
import { requestArea } from '@/lib/server/pilots';
import { requireReviewer } from '@/lib/server/reviewer';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const area=requestArea(request), actor=await requireReviewer(request,'verify',area);
        const body=await readJson(request) as {original_id?:unknown}|null;
        return json({ report: await linkDuplicate(validateReportId((await params).id), validateReportId(String(body?.original_id)),area,actor.id) });
    } catch (error) { return apiError(error); }
}
