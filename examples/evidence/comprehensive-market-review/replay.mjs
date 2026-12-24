// Independent #236 market-risk second batch; no first-batch freeze is changed.
import {createReviewControls,familySources,runReviewCli} from '../comprehensive-controls.mjs';
import {isMain} from '../../../src/is-main.mjs';

const familyByTask={
  holdings:{dir:'../fund-holdings-overlap/',ids:{full:'hold-02',partial:'hold-03'}},
  benchmark:{dir:'../fund-benchmark-change/',ids:{full:'bench-02',partial:'bench-03'}}
};
const study=createReviewControls(import.meta.url,{
  sourcesForTask(read,_hash,task,mode){
    const entry=familyByTask[task.id];
    if(!entry)throw Error('UNKNOWN_TASK');
    return familySources(read,task,mode,entry.dir,entry.ids);
  },
  extraPins:(read,hash)=>({holdingsInventorySha256:hash(read(familyByTask.holdings.dir+'inventory.json')),
    benchmarkInventorySha256:hash(read(familyByTask.benchmark.dir+'inventory.json'))}),
  highRisk:id=>['coverage','version','nonexit','comparison','timing','future-claim'].includes(id)
});
export const packet=study.packet,replay=study.replay;
if(isMain(import.meta))runReviewCli(study,process.argv.slice(2));
