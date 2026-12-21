import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
mkdirSync('dist',{recursive:true})
const hash=createHash('sha256')
const worker=readFileSync('sw.js','utf8')
for(const [,file] of worker.matchAll(/'\.\/([^']+)'/g)){
 if(file.endsWith('.js'))execFileSync(process.execPath,['--check',file])
 const buf=readFileSync(file)
 hash.update(buf)
 writeFileSync('dist/'+file,buf)
}
writeFileSync('dist/sw.js',worker.replace('cardyno-1','cardyno-'+hash.update(worker).digest('hex').slice(0,16)))
console.log('Production build complete: dist/')
