import Link from 'next/link';
import { ArrowRight, ClipboardList } from 'lucide-react';
import BangsarMap from '@/components/walking/BangsarMap';
import demo from '@/data/demonstration/bangsar.json';

export default function BangsarStudy() {
    return <div className="study-layout">
        <BangsarMap/>
        <section className="study-notes" aria-label="Interpreting the study">
            <article><h2>Where the journey breaks</h2><p>The map records a stairway on this connection. The wheelchair profile excludes those steps. The archive contains {demo.verifiedRecords} field observations for this study.</p></article>
            <article><h2>What a surveyor would check</h2><p>Confirm which entrances the stairs connect, whether a public step-free alternative exists, and its measured slope and width. A photograph can help document the steps. A site visit supplies the measurements.</p>
                <Link href={`/resident?area=pasar-seni&auditEdge=${demo.edge}&auditDataset=${demo.dataset}`}><ClipboardList size={17} aria-hidden/> Open the photo audit form</Link>
                <small>Use the form for a genuine observation. No demonstration report is submitted.</small>
            </article>
            <article><h2>Test a proposed improvement</h2><p>Select “With proposed link” to see the result of replacing the stair barrier on the same alignment with an assumed 8% grade. Feasibility, available space, cost and current conditions need an on-site assessment.</p>
                <Link href="/dashboard?area=pasar-seni&demo=bangsar&section=impact">Compare repair packages <ArrowRight size={17} aria-hidden/></Link>
            </article>
            <details><summary>Calculation and evidence</summary><p>Both views use the same archived network, origin, wheelchair pace and 10-minute limit at 12:00 MYT on 25 November 2026. Each destination counts once. The gain is a network estimate. A measured improvement requires a documented repair, a new field check and a matched journey observation.</p><p>Archived graph <code>{demo.dataset}</code></p></details>
        </section>
    </div>;
}
