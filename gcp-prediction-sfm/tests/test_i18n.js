const assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs'), path=require('node:path');
const root=path.join(__dirname,'..'), catalogs={en:require('../locale/en.json'),'pt-BR':require('../locale/pt-BR.json'),fr:{name:'Français',messages:{'Testar conexão':'Tester'}}};
function run(pref,htmlLang){
 const node={nodeValue:' Testar conexão ',parentElement:{closest:()=>null}};
 const options=[],select={value:'',add:o=>options.push(o),addEventListener(){}};
 const document={documentElement:{lang:htmlLang},getElementById:id=>id==='gpl-language-data'?{textContent:JSON.stringify(catalogs)}:select,createTreeWalker(){let first=true;return {nextNode(){if(first){first=false;return node;}return null;}}}};
 const win={},ctx={window:win,document,NodeFilter:{SHOW_TEXT:4},Option:function(label,value){this.label=label;this.value=value;},localStorage:{getItem:()=>pref}};
 vm.runInNewContext(fs.readFileSync(path.join(root,'public/i18n.js'),'utf8'),ctx);
 win.GCPI18n.init({querySelectorAll:()=>[]});return {L:win.GCPI18n,node,options,select};
}
let a=run(null,'en');assert.equal(a.node.nodeValue,' Test connection ');assert.equal(a.L.server('Raiz NodeODX encontrada.'),'NodeODX root found.');
assert.equal(a.L.server('Já existe uma tarefa rápida em andamento: 123'),'A fast task is already running: 123');
let b=run(null,'pt-br');assert.equal(b.node.nodeValue,' Testar conexão ');
let c=run('fr','pt-br');assert.equal(c.node.nodeValue,' Tester ');assert.equal(c.L.t('Atualizar nós'),'Refresh nodes');assert.ok(c.options.some(o=>o.value==='fr'));
console.log('Localization: 7 checks passed');
