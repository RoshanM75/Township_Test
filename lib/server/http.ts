import 'server-only';
import { RequestError } from './validation.ts';

export async function readJson(request: Request): Promise<unknown> {
    const limit=16384;
    if (Number(request.headers.get('content-length'))>limit) throw new RequestError('The report is too large.',413);
    const reader=request.body?.getReader(), chunks:Uint8Array[]=[];
    let size=0;
    if(reader) {
        try {
            while(true) {
                const {value,done}=await reader.read();
                if(done) break;
                size+=value.byteLength;
                if(size>limit) { await reader.cancel(); throw new RequestError('The report is too large.',413); }
                chunks.push(value);
            }
        } finally { reader.releaseLock(); }
    }
    const text=Buffer.concat(chunks).toString('utf8');
    try {
        return JSON.parse(text);
    } catch {
        throw new RequestError('A valid JSON request body is required.');
    }
}

export async function readJsonObject(request:Request):Promise<Record<string,unknown>> {
    const value=await readJson(request);
    if(!value || Array.isArray(value) || typeof value!=='object') throw new RequestError('Provide a JSON object.');
    return value as Record<string,unknown>;
}

export function apiError(error: unknown) {
    if (error instanceof RequestError) return Response.json({ error: error.message }, { status: error.status, headers: error.status===429 ? {'Retry-After':'900','Cache-Control':'no-store'} : {'Cache-Control':'no-store'} });
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
    console.error('Database operation failed:', code);
    return Response.json({ error: 'The walking service is unavailable. Please try again.' }, { status: 503 });
}

export function json(data: unknown, status = 200) {
    return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}
