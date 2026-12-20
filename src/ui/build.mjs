import { build } from 'esbuild'
import { resolve } from 'node:path'
const info = await build({
 entryPoints:['studio.jsx'], bundle:true, minify:true, target:'chrome120', jsx:'automatic',
 alias:{'@':resolve('.')}, define:{'process.env.NODE_ENV':'"production"'},
 legalComments:'inline', outfile:'dist/desk.js', metafile:true
})
console.log('Bundled original components',Object.keys(info.metafile.inputs).filter(s=>s.startsWith('components/')&&info.metafile.outputs['dist/desk.js'].inputs[s]?.bytesInOutput).join(', '))
