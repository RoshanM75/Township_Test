import { apiError, json } from '@/lib/server/http';
import { requestArea } from '@/lib/server/pilots';
import { endSession, openSession, requireReviewer, sessionCookie } from '@/lib/server/reviewer';

export async function GET(request:Request) {
    try { return json({staff:await requireReviewer(request,'read')}); }
    catch(error) { return apiError(error); }
}
export async function POST(request:Request) {
    try {
        const {actor,cookie}=await openSession(request,requestArea(request));
        const response=json({staff:actor}); response.headers.set('Set-Cookie',cookie); return response;
    } catch(error) { return apiError(error); }
}
export async function DELETE(request:Request) {
    try {
        await endSession(request);
        const response=json({signed_out:true});response.headers.set('Set-Cookie',sessionCookie('',0));return response;
    } catch(error) { return apiError(error); }
}
