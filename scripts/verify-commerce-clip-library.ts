import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ClipLibrary,clipFolders,clipLibraryUrl,clipVideos} from '../src/commerce/components/commerce-agent/clip-library';
import type {UIAsset} from '../src/commerce/components/commerce-agent/runtime-ui';

const filters=clipFolders({folders:[{id:'one',name:'旧文件夹'}],groups:[
 {id:'one',name:'露营车'},{id:'two',name:'虚拟人作品',kind:'虚拟人'},{id:'private',name:'人脸库',kind:'真人'},
]});
assert.deepEqual(filters.map(f=>f.id),['folder:one','group:one','group:two']);
for(const [scope,key,value] of [
 ['','',''],['agent','source','agent'],['folder:one','folder','one'],['group:one','groupId','one'],['group:x&source=agent','groupId','x&source=agent']
]){
 const url=new URL(clipLibraryUrl(scope,60),'https://example.invalid/');
 assert.equal(url.pathname,'/api/commerce/asset-library');
 const params=Object.fromEntries(url.searchParams.entries());
 assert.deepEqual(params,{collection:'assets',kinds:'video',navigation:'1',limit:'60',offset:'60',...(key?{[key]:value}:{})});
}
assert.throws(()=>clipLibraryUrl('unknown',0));
function item(id:string,type='video/mp4'):UIAsset{
 return {id,name:id,url:'/assets/'+id,type,source:'upload',size:10,createdAt:1};
}
const open=item('current'),same=item('one'),older=item('folder-only'),img=item('cover','image/png');
const recent=[open,same,img],remote=[same,older,older,img];
assert.deepEqual(clipVideos(recent,remote,''),[open,same,older]);
assert.deepEqual(clipVideos(recent,remote,'group:one'),[same,older]);
assert.deepEqual(clipVideos(recent,[],'folder:one'),[]);
assert.deepEqual(clipVideos(recent,[older],'agent'),[older]);
assert.deepEqual(recent,[open,same,img]);
const props:Parameters<typeof ClipLibrary>[0]={assets:recent,locked:false,upload:null,
 children:asset=>createElement('button',{key:asset.id},asset.name)};
const html=renderToStaticMarkup(createElement(ClipLibrary,props));
assert.match(html,/选择剪辑素材库/);
assert.match(html,/所有库/);
assert.match(html,/Agent/);
assert.match(html,/current/);
assert.doesNotMatch(html,/cover/);
console.log('PASS clip library scopes, folder isolation, pagination, older video, deduplication, SSR');
