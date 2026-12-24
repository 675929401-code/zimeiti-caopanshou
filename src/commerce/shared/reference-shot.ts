export type ShotRevision = { versionId:string; index:number; instruction:string };

// Keep offsets into the original text. Rebuilding the other sections would lose
// customer edits, including whitespace, price terms and time-coded speech.
export function referenceShotRanges(script:string){
  const headings=[...script.matchAll(/^[ \t]{0,3}#{1,6}[ \t]*(\d+(?:\.\d+)?)\s*[-–—~至]\s*(\d+(?:\.\d+)?)\s*秒[^\n]*$/gm)];
  return headings.map((heading,index)=>{
    const start=heading.index!+heading[0].length;
    const section=script.slice(start,headings[index+1]?.index??script.length);
    const header=section.match(/^\r?\n参考[：:][^\n]*\n(?:景别与角度[：:][^\n]*\n)?(?:转场安排[：:][^\n]*\n)?/u);
    const boundary=section.search(/\r?\n声音策略[：:]/u);
    const from=start+(header?.[0].length??0),to=start+boundary;
    const picture=header&&to>from?script.slice(from,to):'';
    return {index,start:Number(heading[1]),end:Number(heading[2]),from,to,picture};
  });
}
