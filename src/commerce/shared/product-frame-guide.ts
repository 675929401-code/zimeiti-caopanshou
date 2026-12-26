// A small local thumbnail establishes the composition only. If the background
// varies too much to separate it, defer all placement choices to the source.
export type FrameGuide={axis:'vertical'|'horizontal'|'square';placement:string;detail:string};
export const SAMPLE_SIZE=64;
const n=SAMPLE_SIZE;
export function frameGuide(rgba:Uint8ClampedArray,aspect:number):FrameGuide|undefined {
  if(rgba.length!==n*n*4||!Number.isFinite(aspect)||aspect<=0)return;
  const channels=[0,1,2].map(channel=>Array.from({length:n*n},(_,i)=>{
    const alpha=rgba[i*4+3]/255;
    return Math.round(rgba[i*4+channel]*alpha+255*(1-alpha));
  }));
  const border=channels[0].map((_,i)=>i).filter(i=>i<n||i>=n*(n-1)||i%n===0||i%n===n-1);
  const bg=channels.map(c=>border.map(i=>c[i]).sort((a,b)=>a-b)[Math.floor(border.length/2)]);
  const distance=(i:number)=>Math.max(...channels.map((c,j)=>Math.abs(c[i]-bg[j])));
  if(border.filter(i=>distance(i)>24).length>border.length*.09)return;
  const xs:number[]=[],ys:number[]=[];
  for(let i=0;i<n*n;i++)if(distance(i)>48){
    xs.push(i%n);ys.push(Math.floor(i/n));
  }
  if(xs.length<n*n*.04||xs.length>n*n*.8)return;
  const bounds=(list:number[])=>{
    list.sort((a,b)=>a-b);
    return [list[Math.floor(list.length*.025)],list[Math.floor(list.length*.975)]];
  };
  const [left,right]=bounds(xs),[top,bottom]=bounds(ys);
  const width=right-left+1,height=bottom-top+1;
  if(width<4||height<4||xs.length/(width*height)<.27)return;
  const ratio=width*aspect/height;
  const axis=ratio<.8?'vertical':ratio>1.25?'horizontal':'square';
  const x=(left+right+1)/(2*n),y=(top+bottom+1)/(2*n);
  const position=x<.39?'左侧':x>.61?'右侧':y<.39?'上方':y>.61?'下方':'中间';
  const placement='保留原图'+position+'的主体位置，'+(axis==='vertical'?'上下两端不裁切':axis==='horizontal'?'左右两端不裁切':'四角留出余量');
  const detail=axis==='vertical'?'上下两端与纵向边缘':axis==='horizontal'?'左右两端和横向轮廓':'轮廓转折与正面纹理';
  return {axis,placement,detail};
}
