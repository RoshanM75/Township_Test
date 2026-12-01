import {publishedPlaces,placeContribution,queuePlaces,reviewPlace} from '@/lib/server/discovery';
import {requestArea} from '@/lib/server/pilots';
import {requireReviewer} from '@/lib/server/reviewer';
import {json,apiError,readJson} from '@/lib/server/http';
export async function GET(request:Request){
    try{const area=requestArea(request);if(new URL(request.url).searchParams.get('review')==='1'){requireReviewer(request);return json(await queuePlaces(area));}
        return json(await publishedPlaces(area));}catch(e){return apiError(e);}
}
export async function POST(request:Request){try{return json(await placeContribution(requestArea(request),await readJson(request)),201);}catch(e){return apiError(e);}}
export async function PUT(request:Request){try{requireReviewer(request);return json(await placeContribution(requestArea(request),await readJson(request),true),201);}catch(e){return apiError(e);}}
export async function PATCH(request:Request){try{requireReviewer(request);return json(await reviewPlace(requestArea(request),await readJson(request)));}catch(e){return apiError(e);}}
