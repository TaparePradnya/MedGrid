'use client'
import {useState} from 'react'
export default function Twin(){const [d,set]=useState(5);return <section id="twin"><small>DIGITAL TWIN</small><h2>Explore a demand change.</h2><p>Start with 50 units and compare a seven-day projection with a simulated 15-unit receipt.</p><label>Daily demand · {d} units <input type="range" min="1" max="15" value={d} onChange={e=>set(+e.target.value)}/></label><p aria-live="polite">Projected unmet demand · {Math.max(0,d*7-50)} units before transfer / {Math.max(0,d*7-65)} after transfer</p></section>}
