import Link from 'next/link';
import { Footprints, ArrowRight, ArrowUpRight, MapPin, Route, TrainFront, Wrench, BookOpen } from 'lucide-react';
import PreviewNotice from '@/components/walking/PreviewNotice';
import { IS_PAGES_PREVIEW } from '@/lib/site';
import NeighbourhoodWalkPreview from '@/components/walking/NeighbourhoodWalkPreview';
import BangsarMap from '@/components/walking/BangsarMap';
import './demonstration/study.css';
import { DEFAULT_PILOT,isPilotAvailable } from '@/lib/pilots';
import { DESTINATIONS } from '@/lib/precinct';
import './home.css';

const areaCards=[
    { id:'kuala-lumpur', title:'Kuala Lumpur city', tag:'Citywide walking map', description:'Explore the municipal walking network, from Kepong and Wangsa Maju to Cheras and Bukit Jalil. Coverage varies by neighbourhood.', Icon:MapPin },
    { id:'pasar-seni', title:'Central Kuala Lumpur', tag:'City neighbourhoods', description:'Pasar Seni, Brickfields, Bangsar, Pudu, Bukit Bintang and the gardens.', Icon:TrainFront },
    { id:'um-campus', title:'Universiti Malaya', tag:'Campus life', description:'Walk between classes, libraries, colleges and everyday campus facilities.', Icon:BookOpen },
    { id:'elmina', title:'Elmina', tag:'Township example', description:'Explore a neighbourhood walking network with the mapped bridges example.', Icon:Route },
] as const;

export default function Home() {
    const plannerHref=`/resident?area=${DEFAULT_PILOT}`;
    const campus = isPilotAvailable('um-campus') ? 'um-campus' : DEFAULT_PILOT;
    const coverageHref=`/verification?area=${campus}#survey`;
    const optimizerHref=`/dashboard?area=${campus}&view=impact`;
    return <div className="tg-home">
        <header className="tg-home-header">
            <div className="tg-home-wrap tg-home-nav">
                <Link href="/" className="tg-wordmark"><span><Footprints size={24} strokeWidth={1.8} aria-hidden/></span>TownshipGo</Link>
                <nav aria-label="Main navigation">
                    <Link href={plannerHref} className="tg-home-nav-primary">Walking planner<ArrowUpRight size={16} aria-hidden/></Link>
                    <Link href={coverageHref}>Field surveys</Link>
                    <Link href={optimizerHref}>Repair optimizer</Link>
                </nav>
            </div>
        </header>
        <main className="tg-home-wrap">
            <div className="tg-home-hero">
                <section className="tg-home-intro">
                    <p className="tg-home-kicker">Pedestrian accessibility · Malaysia</p>
                    <h1>Better paths. More accessible <em>communities.</em></h1>
                    <p className="tg-home-lead">Plan a walk around your needs. For the teams who maintain those paths, see which repairs could put a clinic, bus stop or campus building within reach.</p>
                    <div className="tg-home-entry">
                        <Link href={plannerHref}><span>For residents</span><strong>Plan my walk <ArrowRight size={19} aria-hidden/></strong></Link>
                        <Link href={optimizerHref}><span>For organizations</span><strong>Compare repair packages <ArrowRight size={19} aria-hidden/></strong></Link>
                    </div>
                    <Link className="tg-home-study-link" href="/demonstration">Explore the Bangsar study <ArrowUpRight size={18} aria-hidden/></Link>
                </section>
                <BangsarMap/>
            </div>

            <section id="walking-areas" className="tg-home-section" aria-labelledby="walking-areas-title">
                <div className="tg-home-section-title"><div><p className="tg-home-kicker">Choose a starting area</p><h2 id="walking-areas-title">Your neighbourhood, on foot.</h2></div><p>Explore the mapped pilot areas at your own pace.</p></div>
                <div className="tg-home-areas">
                    {areaCards.map(({id,title,tag,description,Icon})=>{
                        const available=isPilotAvailable(id);
                        return <article key={id} className="tg-home-area" data-area={id}>
                            <div className="tg-home-area-top"><span className="tg-home-area-icon"><Icon size={24} strokeWidth={1.8} aria-hidden/></span><span className="tg-home-area-tag">{available?tag:id==='pasar-seni'?'Central KL pilot · data pending':'Data pending'}</span></div>
                            <h3>{title}</h3><p>{description}</p>
                            {available?<Link href={`/resident?area=${id}`}>Open walking map<ArrowUpRight size={18} aria-hidden/></Link>:<p className="tg-home-muted">This pilot opens when its map data is available.</p>}
                            {id==='elmina'&&available&&<div className="tg-home-example-links">{DESTINATIONS.map(place=><Link key={place.id} href={`/resident?${new URLSearchParams({area:id,destId:place.id})}`}>{place.name}</Link>)}</div>}
                        </article>;
                    })}
                </div>
            </section>

            <NeighbourhoodWalkPreview area={isPilotAvailable('pasar-seni')?'pasar-seni':DEFAULT_PILOT}/>
            <section className="tg-home-section tg-home-operator" aria-labelledby="operators-title">
                <span className="tg-home-area-icon"><Wrench size={26} aria-hidden/></span>
                <div><p className="tg-home-kicker">Campus facilities teams</p><h2 id="operators-title">Which crossing should you check first?</h2><p>Find the unknowns affecting everyday journeys, assign a field check and see the evidence after a repair.</p></div>
                <Link href={coverageHref} className="tg-home-button">Open survey priorities <ArrowUpRight size={18} aria-hidden/></Link>
            </section>
            <PreviewNotice/>
            <footer className="tg-home-footer"><div><Link href="/" className="tg-wordmark"><span><Footprints size={21} aria-hidden/></span>TownshipGo</Link><p>© OpenStreetMap contributors · {IS_PAGES_PREVIEW?'Dated source snapshots':'Local pedestrian network'}.<br/>Estimates support planning; on-site checks still matter.</p></div><div><Link href={coverageHref}>Map sources and path records</Link><Link href={`/dashboard?area=${DEFAULT_PILOT}`}>Maintenance dashboard</Link></div></footer>
        </main>
    </div>;
}
