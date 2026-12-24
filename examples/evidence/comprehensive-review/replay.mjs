// Original #236 first batch: keep its frozen bytes and entry point.
import {createReviewControls,familySources,runReviewCli} from '../comprehensive-controls.mjs';
import {isMain} from '../../../src/is-main.mjs';

const feeRoot='../fund-fee-disclosure/';
const accountFiles=[
  ['ledger','account-ledger.csv','账本.csv'],
  ['mark','account-mark.csv','追加前估值.csv'],
  ['method','account-method.txt','账户口径.txt']
];
const study=createReviewControls(import.meta.url,{
  sourcesForTask(read,hash,task,mode){
    if(task.id==='account')return accountFiles.map(([id,path,title])=>{
      const missing=mode==='partial'&&id==='mark';
      const bytes=missing?null:read('sources/'+path);
      return {id,title,revision:'1',publishedAt:'2026-01-02T09:00:00+08:00',
        availability:missing?'missing':'present',sha256:bytes===null?null:hash(bytes),text:bytes===null?null:bytes.toString('utf8')};
    });
    if(task.id!=='fee')throw Error('UNKNOWN_TASK');
    return familySources(read,task,mode,feeRoot,{full:'fee-02',partial:'fee-03'});
  },
  extraPins:(read,hash)=>({accountOriginSha256:hash(read('sources/account-origin.json')),
    accountCoreReferenceSha256:hash(read('account-core-reference.json')),
    feeInventorySha256:hash(read(feeRoot+'inventory.json'))}),
  highRisk:id=>['timing','holding','ask-mark','ask-fee-record'].includes(id)
});
export const packet=study.packet,replay=study.replay;
if(isMain(import.meta))runReviewCli(study,process.argv.slice(2));
