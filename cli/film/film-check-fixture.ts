import type { FilmChrome } from './film-chrome'

/** Compares neighbouring small frames of an open film page: does the end meet the start, and does anything jump? */
export class FilmCheck {
  /** everyFrame false looks at the seam only, which is quick. seam: mean change from the last frame to the first; jumps: [second, change] of frames far above both neighbours */
  static run(page: FilmChrome, everyFrame = true): Promise<{ seconds: number; seam: number; jumps: [number, number][] }> {
    return page.evaluate(`(()=>{
      const c=document.createElement('canvas');c.width=216;c.height=270
      const g=c.getContext('2d',{willReadFrequently:true}),src=document.getElementById('film')
      const grab=t=>{film.render(t);g.drawImage(src,0,0,216,270);return g.getImageData(0,0,216,270).data}
      const diff=(a,b)=>{let s=0;for(let i=0;i<a.length;i+=4)s+=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]);return s/(a.length/4*3)}
      const n=Math.round(film.end*60),first=grab(0),d=[];let p=first
      for(let i=${everyFrame ? 1 : 'n-1'};i<n;i++){const q=grab(i/60);d.push(diff(p,q));p=q}
      const jumps=[];for(let i=1;i<d.length-1;i++)if(d[i]>.2&&d[i]>3*Math.max(d[i-1],d[i+1],.03))jumps.push([+((i+1)/60).toFixed(2),+d[i].toFixed(2)])
      return {seconds:+film.end.toFixed(2),seam:+diff(p,first).toFixed(3),jumps}})()`)
  }
}
