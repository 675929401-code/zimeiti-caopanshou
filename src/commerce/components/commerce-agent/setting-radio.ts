// A parameter is a single choice. Keep arrow navigation within its own group.
export function settingRadio(checked:boolean,focusable=checked){
 return {role:'radio','aria-checked':checked,tabIndex:focusable?0:-1,
  onKeyDown:(event:React.KeyboardEvent<HTMLButtonElement>)=>{
   const items=Array.from(event.currentTarget.closest('[role="radiogroup"]')?.querySelectorAll<HTMLButtonElement>('button[role="radio"]:not(:disabled)')||[]);
   const i=items.indexOf(event.currentTarget);
   if(i<0)return;
   const next=event.key==='Home'?0:event.key==='End'?items.length-1:['ArrowUp','ArrowLeft'].includes(event.key)?(i+items.length-1)%items.length:['ArrowDown','ArrowRight'].includes(event.key)?(i+1)%items.length:-1;
   if(next<0)return;
   event.stopPropagation();event.preventDefault();items[next].focus({preventScroll:true});items[next].click();
  }};
}
