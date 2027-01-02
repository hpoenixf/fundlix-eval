// Build a zero-dependency, static offline workbench. Only these public sources may enter it.
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isMain } from '../src/is-main.mjs';
import { environmentExample } from '../examples/environment-comparison.mjs';
import { passAuditExample } from '../examples/pass-audit.mjs';
const source = path => new URL(path, import.meta.url);
const load = async path => JSON.parse(await readFile(source('../examples/' + path + '.json'), 'utf8'));
export const PUBLIC_ASSETS_FILE='workbench/public-assets.v1.json';

// A declaration is data. Only ordinary files in the two reviewed source
// directories can be copied. Generated entries are produced below or by the seal.
export function publicAssetPlan(rows) {
  const invalid=()=>{throw Error('INVALID_WORKBENCH_ARTIFACT_ALLOWLIST');};
  if(!Array.isArray(rows))invalid();
  const names=new Set(),copies=[];
  for(const entry of rows){
    const match=typeof entry==='string' && /^(workbench|src|generated)\/([a-z0-9][a-z0-9._-]*\.(?:html|css|mjs))$/.exec(entry);
    if(!match || match[2].includes('..') || names.has(match[2]))invalid();
    const [,origin,name]=match;
    names.add(name);
    if(origin==='generated'){
      if(name!=='packets.mjs' && name!=='comparison.html')invalid();
    }else{
      if(origin==='src' && !name.endsWith('.mjs'))invalid();
      copies.push(['../'+entry,name]);
    }
  }
  if(!rows.includes('workbench/index.html') || !rows.includes('generated/packets.mjs')
      || !rows.includes('generated/comparison.html'))invalid();
  return {copies,names:[...names]};
}
const plan=publicAssetPlan(JSON.parse(await readFile(source('../'+PUBLIC_ASSETS_FILE),'utf8')));
export const PUBLIC_ARTIFACT_ASSET_NAMES=Object.freeze(plan.names);
export const PUBLIC_WORKBENCH_ASSET_NAMES=Object.freeze(plan.names.filter(name=>name!=='comparison.html'));
const navigationMarker='<!-- fundlix-operator-navigation -->';
const privateNavigation='<nav class="workbench-nav" aria-label="测评工作台"><a href="../">已登记评测</a><a href="./" aria-current="page">本机离线评分</a></nav>';

// Serve the same public bytes either from the static package or the
// authenticated operator mount. Only the latter has a fixed return link;
// neither mode includes private files or enables browser network calls.
export async function publicWorkbenchAssets({operatorNavigation=false}={}) {
  if(typeof operatorNavigation!=='boolean')throw Error('INVALID_WORKBENCH_NAVIGATION');
  const packets = [
    { id:'starter', label:'六道入门题 · 四种判定', book:await load('cases'), samples:[
      { label:'混合答案：正确、错误及缺答', data:await load('answers') }] },
    { id:'inflation', label:'美国 CPI · 同一数字的不同口径', book:await load('evidence/cpi-u-basis/cases'), samples:[
      { label:'按资料作答的对照样本', data:await load('evidence/cpi-u-basis/source-gold') },
      { label:'混淆口径的反例', data:await load('evidence/cpi-u-basis/wrong-basis') }] }
  ];
  const assets=new Map();
  for(const [from,name] of plan.copies){
    if(!(await lstat(source(from))).isFile())throw Error('WORKBENCH_SOURCE_NOT_REGULAR');
    assets.set(name,await readFile(source(from)));
  }
  assets.set('packets.mjs',Buffer.from('export default '+JSON.stringify(packets)+';\nexport const crossedExample='+JSON.stringify(await environmentExample())+';\nexport const auditExample='+JSON.stringify(await passAuditExample())+';\n'));
  if(operatorNavigation){
    const html=assets.get('index.html').toString('utf8');
    if(html.split(navigationMarker).length!==2)throw Error('INVALID_WORKBENCH_TEMPLATE');
    assets.set('index.html',Buffer.from(html.replace(navigationMarker,privateNavigation)));
  }
  return assets;
}

export async function build(out) {
  const assets=await publicWorkbenchAssets();
  // Reserve a fresh directory; never overwrite a checked-out repo, previous package or evidence.
  await mkdir(out);
  for(const [name,data] of assets) await writeFile(join(out,name),data,{flag:'wx'});
}
if (isMain(import.meta)) {
  if (process.argv.length!==3) throw Error('usage: node workbench/build.mjs NEW_DIRECTORY');
  await build(process.argv[2]);
}
