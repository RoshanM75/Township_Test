import { PILOTS } from '@/lib/pilots';
import { weatherUrl, validCityWeatherCell, parseWeather, unavailableWeather } from '@/lib/comfort';
import { requestArea } from '@/lib/server/pilots';
import { apiError } from '@/lib/server/http';
import { RequestError } from '@/lib/server/validation';

export async function GET(request:Request) {
    const now = new Date().toISOString();
    try {
        const area=requestArea(request);
        const cell=new URL(request.url).searchParams.get('cell');
        let position=PILOTS[area].centre;
        if(cell!==null){const parts=cell.split(',').map(Number);if(area!=='kuala-lumpur'||parts.length!==2||!validCityWeatherCell(parts as [number,number]))throw new RequestError('Choose a valid forecast cell.');position=parts as [number,number];}
        const response = await fetch(weatherUrl(position), { next: { revalidate: 300 }, signal: AbortSignal.timeout(5000) });
        if (!response.ok) throw new Error('Weather upstream unavailable');
        return Response.json(parseWeather(await response.json(), now));
    } catch(error) { if(error instanceof RequestError)return apiError(error);return Response.json(unavailableWeather(now)); }
}
