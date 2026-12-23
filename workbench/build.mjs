// Build a zero-dependency, static offline workbench. Only these public sources may enter it.
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isMain } from '../src/is-main.mjs';
const source = path => new URL(path, import.meta.url);
const load = async path => JSON.parse(await readFile(source('../examples/' + path + '.json'), 'utf8'));
export async function build(out) {
  const packets = [
    { id:'starter', label:'六道入门题 · 四种判定', book:await load('cases'), samples:[
      { label:'混合答案：正确、错误及缺答', data:await load('answers') }] },
    { id:'inflation', label:'美国 CPI · 同一数字的不同口径', book:await load('evidence/cpi-u-basis/cases'), samples:[
      { label:'按资料作答的对照样本', data:await load('evidence/cpi-u-basis/source-gold') },
      { label:'混淆口径的反例', data:await load('evidence/cpi-u-basis/wrong-basis') }] }
  ];
  // Reserve a fresh directory; never overwrite a checked-out repo, previous package or evidence.
  await mkdir(out);
  for (const [from, name] of [
    ...['index.html','style.css','app.mjs','browser-plan.mjs'].map(name=>['./'+name,name]),
    ...['evaluate.mjs','selection-plan.mjs','scored-plan.mjs'].map(name=>['../src/'+name,name])
  ]) await copyFile(source(from),join(out,name));
  await writeFile(join(out,'packets.mjs'),'export default '+JSON.stringify(packets)+';\n',{flag:'wx'});
}
if (isMain(import.meta)) {
  if (process.argv.length!==3) throw Error('usage: node workbench/build.mjs NEW_DIRECTORY');
  await build(process.argv[2]);
}
