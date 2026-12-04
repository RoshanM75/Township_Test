import { requireReviewer } from '@/lib/server/reviewer';
import { addAsset } from '@/lib/server/walking-data';
import { apiError, json, readJsonObject } from '@/lib/server/http';
import { validateArea } from '@/lib/server/pilots';

export async function POST(request: Request) {
    try {
        const body=await readJsonObject(request), area=validateArea(body.area_id);
        await requireReviewer(request,'verify',area);
        return json(await addAsset({...body,area_id:area}),201);
    } catch (error) { return apiError(error); }
}
