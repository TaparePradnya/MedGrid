'use client'
import {useEffect,useRef} from 'react'
/** Static network remains in the DOM for reduced-motion and WebGL fallback. */
export default function Scene(){const ref=useRef<HTMLCanvasElement>(null)
useEffect(()=>{const canvas=ref.current;if(!canvas||matchMedia('(prefers-reduced-motion: reduce)').matches)return
 const gl=canvas.getContext('webgl',{alpha:true,antialias:true});if(!gl)return
 const shader=(type:number,source:string)=>{const s=gl.createShader(type)!;gl.shaderSource(s,source);gl.compileShader(s);return s}
 const program=gl.createProgram()!,vs=shader(gl.VERTEX_SHADER,'attribute vec3 pos; uniform float turn; void main(){float c=cos(turn),s=sin(turn); vec3 p=vec3(c*pos.x+s*pos.z,pos.y,-s*pos.x+c*pos.z); gl_Position=vec4(p.x,p.y,p.z*0.2,1.2+p.z*0.22);gl_PointSize=10.0;}'),fs=shader(gl.FRAGMENT_SHADER,'precision mediump float;void main(){gl_FragColor=vec4(0.15,0.88,0.72,0.85);}')
 gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))return
 gl.useProgram(program);const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
 const outer=[[-.76,.57,.4],[.68,.72,-.3],[.9,-.34,.1],[-.75,-.58,-.5]]
 gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(outer.flatMap(p=>[0,0,0,...p])),gl.STATIC_DRAW)
 const pos=gl.getAttribLocation(program,'pos'),turn=gl.getUniformLocation(program,'turn');gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,3,gl.FLOAT,false,0,0)
 let visible=false
 const draw=()=>{if(!visible||document.hidden)return;const dpr=Math.min(devicePixelRatio,1.5);canvas.width=Math.round(canvas.clientWidth*dpr);canvas.height=Math.round(canvas.clientHeight*dpr);gl.viewport(0,0,canvas.width,canvas.height);gl.clear(gl.COLOR_BUFFER_BIT);gl.uniform1f(turn,Math.min(scrollY/500,1.2));gl.drawArrays(gl.LINES,0,8);gl.drawArrays(gl.POINTS,0,8);canvas.parentElement?.classList.add('scene-ready')}
 const observer=new IntersectionObserver(([e])=>{visible=e.isIntersecting;draw()});observer.observe(canvas);window.addEventListener('scroll',draw,{passive:true});window.addEventListener('resize',draw);document.addEventListener('visibilitychange',draw)
 const fallback=()=>canvas.parentElement?.classList.remove('scene-ready');canvas.addEventListener('webglcontextlost',fallback)
 return()=>{observer.disconnect();window.removeEventListener('scroll',draw);window.removeEventListener('resize',draw);document.removeEventListener('visibilitychange',draw);canvas.removeEventListener('webglcontextlost',fallback);fallback();gl.deleteBuffer(buffer);gl.deleteProgram(program);gl.deleteShader(vs);gl.deleteShader(fs)}
},[]);return <canvas ref={ref} className="scene" aria-hidden="true"/>}
