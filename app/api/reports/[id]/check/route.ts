import { reviewReport } from '@/lib/server/repository';
import { apiError, json, readJson } from '@/lib/server/http';
import { validateReportCheck, validateReportId } from '@/lib/server/validation';
import { requestArea } from '@/lib/server/pilots';
import { requireReviewer } from '@/lib/server/reviewer';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const area=requestArea(request), actor=await requireReviewer(request,'verify',area);
        return json({report: await reviewReport(validateReportId((await params).id),area,actor,validateReportCheck(await readJson(request)))});
    } catch (error) { return apiError(error); }
}
