import {storefront as c} from "@/content/copy";
export function StyleGallery(){return <div className="styles">{["ink","nautical","watercolor"].map((slug,i)=><figure key={slug}><img loading="lazy" src={"/showcase/"+slug+".svg"} alt={c.example+" · "+c.names[i]}/><figcaption><strong>{c.names[i]}</strong><p>{c.descriptions[i]}</p></figcaption></figure>)}</div>}
