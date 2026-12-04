import Link from 'next/link';
import { ArrowLeft, Footprints } from 'lucide-react';
import BangsarStudy from './BangsarStudy';
import '../home.css';
import './study.css';

export const metadata = { title: 'Bangsar accessibility study · TownshipGo' };

export default function Demonstration() {
    return <main className="tg-home">
        <div className="tg-home-wrap study-wrap">
            <Link className="tg-wordmark" href="/"><span><Footprints aria-hidden size={22}/></span>TownshipGo</Link>
            <header className="study-heading">
                <p className="tg-home-kicker">Bangsar · Central Kuala Lumpur</p>
                <h1>What could one step-free connection change?</h1>
                <p>Follow a 10-minute wheelchair journey from the mapped Bangsar start. Use the archived walking network to see which destinations a proposed improvement could reconnect.</p>
            </header>
            <BangsarStudy/>
            <Link className="study-return" href="/"><ArrowLeft size={18} aria-hidden/> Back to TownshipGo</Link>
        </div>
    </main>;
}
