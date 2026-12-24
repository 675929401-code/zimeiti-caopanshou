import type {DetailReference,DetailRow} from '../server/detail-set-schema';

// The editor numbers the entire project. The provider only receives the selected
// references for this screen, in exactly the order saved on the quote.
export function detailDispatchText(text:string,row:Pick<DetailRow,'index'|'referenced_image_asset_ids'>,refs:readonly Pick<DetailReference,'id'>[]){
  return text.replace(/@图片([0-9]+)/gu,(_,raw:string)=>{
    const item=refs[Number(raw)-1];
    const at=item?row.referenced_image_asset_ids.indexOf(item.id):-1;
    if(at<0)throw Error('第 '+row.index+' 屏提到的 @图片'+raw+' 没有绑定到本屏。请勾选这张图或修改提示词后再生成。');
    return '@图片'+(at+1);
  });
}
