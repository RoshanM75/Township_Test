import { requireReviewer } from '@/lib/server/reviewer';
import { walkingData } from '@/lib/server/walking-data';
import { apiError, json } from '@/lib/server/http';
import { requestArea } from '@/lib/server/pilots';
export async function GET(request:Request) {
    try {
        const area=requestArea(request), privateEvidence=new URL(request.url).searchParams.get('review')==='1';
        if(privateEvidence) await requireReviewer(request,'read',area);
        return json(await walkingData(area,privateEvidence));
    } catch (error) { return apiError(error); }
}
