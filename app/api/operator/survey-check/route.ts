import { apiError, json, readJson } from '@/lib/server/http';
import { requestArea } from '@/lib/server/pilots';
import { createReport } from '@/lib/server/repository';
import { requireReviewer } from '@/lib/server/reviewer';
import { RequestError, validateReport } from '@/lib/server/validation';

export async function POST(request:Request) {
    try {
        const area=requestArea(request);
        await requireReviewer(request,'maintain',area);
        const body=await readJson(request);
        const report=validateReport(body);
        const dataset=(body as Record<string,unknown>).dataset;
        if(area!=='um-campus'||report.area_id!==area||report.kind!=='check_requested'||!report.requested_field||
            typeof dataset!=='string'||!dataset||dataset.length>200)throw new RequestError('Select a field in the current UM survey worklist.');
        const result=await createReport(report,{surveyDataset:dataset});
        return json({report:result.report});
    } catch(error) { return apiError(error); }
}
