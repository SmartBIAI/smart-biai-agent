import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';

const input=new Uint8Array(await readFile(process.argv[2]));
const packageUrl=import.meta.resolve('pdfjs-dist/package.json');
const resource=folder=>fileURLToPath(new URL(folder,packageUrl)).replaceAll('\\','/');
const task=getDocument({
  data:input,isEvalSupported:false,useSystemFonts:false,disableFontFace:true,verbosity:VerbosityLevel.ERRORS,
  cMapUrl:resource('./cmaps/'),cMapPacked:true,standardFontDataUrl:resource('./standard_fonts/')
});
try{
  const pdf=await task.promise;
  let text='';
  for(let number=1;number<=Math.min(pdf.numPages,35)&&text.length<16000;number++){
    const page=await pdf.getPage(number);
    const content=await page.getTextContent();
    text+=content.items.map(item=>typeof item.str==='string'?item.str+(item.hasEOL?'\n':' '):'').join('')+'\n';
    page.cleanup();
  }
  process.stdout.write(JSON.stringify({text:text.slice(0,16000),limited:pdf.numPages>35||text.length>=16000}));
}finally{await task.destroy();}
