import { requireReviewer } from '@/lib/server/reviewer';
import { addVerification } from '@/lib/server/walking-data';
import { apiError, json, readJsonObject } from '@/lib/server/http';
import { validateArea } from '@/lib/server/pilots';

export async function POST(request: Request) {
    try {
        const body=await readJsonObject(request), area=validateArea(body.area_id);
        const actor=await requireReviewer(request,body.status==='verified'?'verify':'survey',area);
        return json(await addVerification({...body,area_id:area,reviewer:actor.display_name},actor.id),201);
    } catch (error) { return apiError(error); }
}
