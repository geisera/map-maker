"use client";
import {useState} from "react";
import {storefront as c} from "@/content/copy";
export function MapStudy(){
 const [split,setSplit]=useState(45);
 return <figure><div className="study">
 <img src="/showcase/ink.svg" alt={c.example}/>
 <img className="under" src="/showcase/sketch.svg" alt="" style={{clipPath:`inset(0 ${100-split}% 0 0)`}}/>
 <i aria-hidden style={{left:split+"%"}}/>
 <input aria-label={c.compare} type="range" min="0" max="100" value={split} onChange={e=>setSplit(+e.target.value)}/>
 </div><figcaption>{c.caption}</figcaption></figure>
}
