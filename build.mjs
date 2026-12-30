import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import path from 'node:path';
const read = file => fs.readFileSync(file,'utf8');
const json = file => JSON.parse(read(file));
const write = (file,obj) => fs.writeFileSync(file,JSON.stringify(obj,null,2)+'\n');
const {version,site}=json('release.json');
assert.match(version,/^\d+\.\d+\.\d+$/);
assert.match(site,/^[0-9a-f]{40}$/);
const cmd=process.argv[2];
const feeds = [['BOTANICA-Windows-Portable.exe','portable.json'],['BOTANICA-Mac.dmg','mac.json']];
function summary(file) {
 const data=fs.readFileSync(file);
 return {version,sha512:createHash('sha512').update(data).digest('base64'),size:data.byteLength};
}
async function web() {
 const {build}=await import('esbuild');
 assert.equal(json('site/version.json').version,version);
 const dir='game/web';
 fs.mkdirSync(dir,{recursive:true});
 for (const name of ['canopy','merchants','icons','version.json','manifest.webmanifest']) {
   fs.cpSync('site/'+name,dir+'/'+name,{recursive:true});
 }
 const source=read('site/index.html');
 const tag=/<script type="module" crossorigin>([\s\S]*?)<\/script>/;
 const code=source.match(tag)[1];
 const out=await build({stdin:{contents:code,sourcefile:'botanica.js',resolveDir:path.resolve('site')},
    bundle:true,platform:'browser',format:'esm',target:'chrome128',charset:'utf8',minify:true,write:false,
    plugins:[{name:'local-assets',setup(plugin){
       plugin.onLoad({filter:/\.js$/}, args=>({contents:read(args.path).replace("new URL('./meadow14.webp',import.meta.url)",()=>JSON.stringify('data:image/webp;base64,'+fs.readFileSync('site/canopy/meadow14.webp').toString('base64'))).replaceAll('import.meta.url',"new URL('./canopy/"+path.basename(args.path)+"', document.baseURI).href"),loader:'js'}));
    }}]});
 const result=out.outputFiles[0].text;
 assert(!result.includes("from './canopy/"));
 assert(!result.toLowerCase().includes('</script'));
 const html=source.replace(tag,()=>'<script type="module">'+result+'</script>');
 fs.writeFileSync(dir+'/index.html',html);
 for (const name of ['greenhouse','field','village','trail','water','characters','terrace','toolshed','museum','tabletop','press','gallery','glass']) assert(fs.existsSync(dir+'/canopy/'+name+'.css'));
 for (const item of ['orchard14','meadow14','house14','glasshouse','items','districts','biomes','island']) assert(fs.statSync(dir+'/canopy/'+item+'.webp').size>15000);
 console.log('Bundled BOTANICA',version,html.length);
}
switch(cmd){
 case 'version':console.log('version='+version+'\nsite='+site);break;
 case 'web':await web();break;
 case 'prepare':{
   const {default:asar}=await import('@electron/asar');
   asar.extractAll('prior.asar','prior');
   for(const dir of ['electron','web/music','web/sfx','build/icon.png']){
     fs.cpSync('prior/'+dir,'game/'+dir,{recursive:true});
   }
   assert(read('game/electron/main.cjs').includes('https://botanica.mathmckay.kr/'));
   assert(read('game/electron/updater.cjs').includes('botanica-download/releases/latest/download'));
   // Carry the startup fix into the existing public 2.11 shell. A hidden migration
   // window can be the last window to close before normal startup finishes.
   const main='game/electron/main.cjs';
   const shell=read(main).replace('let win = null;', 'let win = null;\nlet gameWindowCreated = false;')
     .replace("  win.once('ready-to-show'", "  gameWindowCreated = true;\n  win.once('ready-to-show'")
     .replace('if (!isMac) app.quit();', 'if (!isMac && gameWindowCreated) app.quit();');
   assert(shell.includes('let gameWindowCreated = false;') && shell.includes('gameWindowCreated = true;') && shell.includes('!isMac && gameWindowCreated'));
   fs.writeFileSync(main,shell);
   const pkg=json('config/package.json'), lock=json('config/package-lock.json');
   pkg.version=lock.version=lock.packages[''].version=version;
   write('game/package.json',pkg);
   write('game/package-lock.json',lock);
   await web();
   break;
 }
 case 'manifest':{
   const dir='game/release/';
   let ok=false;
   for(const [f,m] of feeds)if(fs.existsSync(dir+f)){write(dir+m,summary(dir+f));ok=true}
   assert(ok);break;
 }
 case 'check':{
   const dir='files/';
   for(const [f,m] of feeds){
     const actual=summary(dir+f);
     assert.deepEqual(json(dir+m),actual);
     assert(actual.size>70000000);
   }
   const file='BOTANICA-Windows-Setup.exe',actual=summary(dir+file),feed=read(dir+'latest.yml');
   assert(actual.size>70000000);
   for(const str of [file,'version: '+version,actual.sha512,String(actual.size)])assert(feed.includes(str));
   console.log('Validated Windows setup, portable, Mac and updater metadata');
   break;
 }
 default:throw Error('Unknown build stage');
}
