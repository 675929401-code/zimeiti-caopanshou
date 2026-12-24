import assert from 'node:assert/strict';
import {memberTranscript} from '../src/commerce/server/member-transcript';
import type {Conversation} from '../src/commerce/server/jobs';
import type {DirectorConversation,DirectorMessage,DirectorBusinessResult} from '../src/commerce/server/director-conversation-schema';

const chat:Conversation={id:'owned',title:'',createdAt:1,updatedAt:2,messages:[]};
const director={id:chat.id,messages:[]} as unknown as DirectorConversation;
function turn(jobId:string,status:DirectorMessage['status'],state:DirectorBusinessResult['state']){
  chat.messages.push({role:'user',id:'u'+jobId,jobId,content:'request'});
  const reply={id:'a'+jobId,jobId,role:'assistant',status,content:'{"raw":true}',outputProtocol:'director-script/v2',
    business:{state,displayText:'display '+jobId,sourceContentHash:'digest'+jobId}} as DirectorMessage;
  director.messages.push(reply);
}
turn('1','completed','ready');
turn('2','completed','needs_input');
turn('3','failed','ready');
turn('4','completed','invalid');
turn('5','completed','ready');
chat.messages.push({id:'existing',role:'assistant',jobId:'5',content:'{"raw":true}'});
turn('6','streaming','ready');
turn('7','unknown','ready');
const inspect=(m:DirectorMessage)=>m.business!;
const original=JSON.stringify(chat);
assert.equal(memberTranscript(chat,()=>undefined,inspect),chat);
assert.equal(memberTranscript(chat,()=>({...director,id:'other'}),inspect),chat);
assert.equal(memberTranscript({...chat,messages:[]},()=>{throw Error('empty chat should skip lookup')},inspect).messages.length,0);
const read=()=>memberTranscript(chat,id=>id===chat.id?director:undefined,inspect);
const view=read();
assert.deepEqual(view.messages.map(m=>m.id),['u1','a1','u2','a2','u3','u4','u5','existing','u6','u7']);
assert.deepEqual(view.messages.filter(m=>m.directorScript).map(m=>m.directorScript),['digest1','digest5']);
assert.equal(view.messages[3].content,'display 2');
assert.equal(JSON.stringify(view).includes('raw'),false);
assert.equal(JSON.stringify(chat),original);
assert.deepEqual(view,read());
console.log('PASS conversation scope, recovered turn order, no duplicate or raw output, no unconfirmed replies, stable read');
