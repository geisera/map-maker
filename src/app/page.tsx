import Link from "next/link";
import { MapStudy } from "@/components/MapStudy";
import { StyleGallery } from "@/components/StyleGallery";
import { storefront as c } from "@/content/copy";
export const metadata={title:c.title,description:c.intro};
export default function Home(){return <main className="atelier shop"><header>{c.brand}</header><section className="hero"><div><h1>{c.title}</h1><p>{c.intro}</p><nav><Link className="cta" href="/create">{c.create}</Link><Link href="/gallery">{c.gallery}</Link></nav></div><MapStudy/></section><section><h2>{c.how}</h2><ol>{c.steps.map(s=><li key={s}>{s}</li>)}</ol></section><section><h2>{c.styles}</h2><StyleGallery/></section><section><h2>{c.faqTitle}</h2>{c.faq.map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}</section><Link className="cta" href="/create">{c.create}</Link><script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify({"@context":"https://schema.org","@type":"FAQPage",mainEntity:c.faq.map(([name,text])=>({"@type":"Question",name,acceptedAnswer:{"@type":"Answer",text}}))})}}/></main>}
