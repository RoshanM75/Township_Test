import { caseEvidence,recordJourneyCheck } from '@/lib/server/journey-checks';
import { apiError, json, readJson } from '@/lib/server/http';
import { validateReportId } from '@/lib/server/validation';
import { requestArea } from '@/lib/server/pilots';
import { requireReviewer } from '@/lib/server/reviewer';

type Context={params:Promise<{id:string}>};
export async function GET(request: Request, {params}:Context) {
    try {
        const area=requestArea(request);
        await requireReviewer(request,'read',area);
        return json(await caseEvidence(validateReportId((await params).id),area));
    } catch(error){return apiError(error);}
}
export async function POST(request: Request, {params}:Context) {
    try {
        const area=requestArea(request), actor=await requireReviewer(request,'verify',area);
        await recordJourneyCheck(validateReportId((await params).id),area,actor.id,await readJson(request));
        return json({saved:true},201);
    } catch(error){return apiError(error);}
}
