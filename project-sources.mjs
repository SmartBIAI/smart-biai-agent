import { execFile } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { readFile } from 'node:fs/promises';
import { get as httpGet } from 'node:http';
import { get as httpsGet } from 'node:https';
import { isIP } from 'node:net';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { parseDocument } from 'htmlparser2';
import ipaddr from 'ipaddr.js';
import yauzl from 'yauzl';

const exec = promisify(execFile);
export const projectDocumentLimit = 12 * 1024 * 1024;
export const projectDocumentTypes = new Set(['.docx','.pdf','.md','.markdown','.txt']);
const maxText = 16000;
const webLimit = 2 * 1024 * 1024;
const blockTags = new Set(['article','main','section','div','header','p','br','h1','h2','h3','h4','li','tr','td','w:p','w:br','w:tab']);
const skipTags = new Set(['script','style','noscript','template','svg','iframe','nav','footer','aside','form','w:del']);
const fail = (status, message) => { throw Object.assign(Error(message), { status }); };

function nodesText(root) {
  const parts=[];
  const stack=[root];
  while(stack.length){
    const node=stack.pop();
    if(node===null){parts.push('\n');continue;}
    if(node.type==='text'){parts.push(node.data);continue;}
    if(skipTags.has(node.name)||Object.hasOwn(node.attribs||{},'hidden')||node.attribs?.['aria-hidden']==='true')continue;
    if(blockTags.has(node.name)){parts.push('\n');stack.push(null);}
    const children=node.children||[];
    for(let i=children.length-1;i>=0;i--)stack.push(children[i]);
  }
  return parts.join('').replace(/\r/g,'').replace(/[^\S\n]+/gu,' ').replace(/ *\n[ \n]*/gu,'\n').trim();
}

function findNode(root, predicate) {
  const stack=[root];
  while(stack.length){
    const item=stack.pop();
    if(predicate(item))return item;
    const children=item.children||[];
    for(let i=children.length-1;i>=0;i--)stack.push(children[i]);
  }
}

function decode(data, charset = 'utf-8', strict = false) {
  const encoding=data[0]===0xff&&data[1]===0xfe?'utf-16le':data[0]===0xfe&&data[1]===0xff?'utf-16be':charset;
  try{return new TextDecoder(encoding,{fatal:strict}).decode(data);}
  catch{if(strict)fail(422,'请用 UTF-8 或带编码标记的 UTF-16 保存文本后重试。');return data.toString('utf8');}
}

function wordText(data) {
  return new Promise((resolve,reject)=>{
    yauzl.fromBuffer(data,{lazyEntries:true},(error,zip)=>{
      if(error){reject(error);return;}
      zip.on('error',reject);
      zip.on('end',()=>reject(Error('DOCX content missing')));
      zip.on('entry',entry=>{
        if(entry.fileName!=='word/document.xml'){zip.readEntry();return;}
        if(entry.uncompressedSize>4*1024*1024){zip.close();reject(Error('DOCX content too large'));return;}
        zip.openReadStream(entry,(streamError,stream)=>{
          if(streamError){zip.close();reject(streamError);return;}
          const chunks=[];
          stream.on('data',chunk=>chunks.push(chunk));
          stream.on('error',readError=>{zip.close();reject(readError);});
          stream.on('end',()=>{
            zip.close();
            try{resolve(nodesText(parseDocument(decode(Buffer.concat(chunks)),{xmlMode:true})));}
            catch(parseError){reject(parseError);}
          });
        });
      });
      if(zip.entryCount>15000){zip.close();reject(Error('Too many DOCX entries'));return;}
      zip.readEntry();
    });
  });
}

export async function readProjectDocument(file) {
  const ext=extname(file.name).toLowerCase();
  if(!projectDocumentTypes.has(ext))fail(415,'请选择 DOCX、PDF、Markdown 或 TXT 文档。');
  if(file.size>projectDocumentLimit)fail(413,'单份项目文档最多 12 MB。');
  let text, limited=false;
  if(ext==='.pdf'){
    try{
      const script=fileURLToPath(new URL('./project-pdf.mjs',import.meta.url));
      const result=await exec(process.execPath,['--max-old-space-size=160',script,file.path],{
        timeout:10000,maxBuffer:128*1024,windowsHide:true,env:{SystemRoot:process.env.SystemRoot||'',PATH:process.env.PATH||''}
      });
      const parsed=JSON.parse(result.stdout.trim());
      text=parsed.text;
      limited=parsed.limited;
    }catch{fail(422,'无法读取 PDF。请检查密码保护、文件完整性或粘贴正文。');}
  }else{
    const data=await readFile(file.path);
    if(ext==='.docx'){
      try{text=await wordText(data);}
      catch{fail(422,'无法读取 Word 文档，请另存为 .docx 或粘贴正文。');}
    }else text=decode(data,'utf-8',true).trim();
  }
  text=text.replace(/[\u0000-\u0008\u000b\u000e-\u001f]/gu,'').trim();
  if(!text)fail(422,ext==='.pdf'?'PDF 没有可提取文字，请换用带文字的 PDF 或粘贴正文。':'文档没有可提取的文字。');
  return {text:text.slice(0,maxText),limited:limited||text.length>maxText};
}

export function projectUrl(value) {
  let url;
  try{url=new URL(value);}
  catch{fail(400,'请输入以 https:// 或 http:// 开头的公开网页链接。');}
  const host=url.hostname.toLowerCase().replace(/\.$/u,'');
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.port||isIP(host)||
    !/^[a-z\d-]+(?:\.[a-z\d-]+)+$/iu.test(host)||/\.(?:local|localhost|internal|home|lan|test|invalid|example|onion|arpa)$/iu.test(host)) {
    fail(400,'请输入无需登录的公开网页链接。');
  }
  url.hash='';
  return url;
}

export function publicProjectAddress(value) {
  if(!ipaddr.isValid(value)||value.includes('%'))return false;
  const address=ipaddr.parse(value);
  if(address.range()!=='unicast')return false;
  return address.kind()==='ipv4'||address.match(ipaddr.parse('2000::'),3);
}

function fetchPage(url, address, signal) {
  return new Promise((resolve,reject)=>{
    const request=(url.protocol==='https:'?httpsGet:httpGet)(url,{
      signal, agent:false, family:address.family, lookup:(_host,_options,done)=>done(null,address.address,address.family),
      headers:{Accept:'text/html, application/xhtml+xml, text/plain;q=0.9', 'User-Agent':'BIAI-Agent/Project-Import', 'Accept-Encoding':'identity'}
    },response=>{
      response.once('error',reject);
      const status=response.statusCode;
      if([301,302,303,307,308].includes(status)&&response.headers.location){
        response.destroy();
        resolve({location:response.headers.location});
        return;
      }
      const type=response.headers['content-type']||'';
      const valid=/^(?:text\/(?:html|plain)|application\/xhtml\+xml)(?:\s*;|$)/iu.test(type);
      if(status<200||status>=300||!valid||Number(response.headers['content-length'])>webLimit){
        response.destroy();
        reject(Object.assign(Error('网页暂时不可读。若要导入 PDF 或 Word，请下载后上传。'),{status:422}));
        return;
      }
      const chunks=[];
      let size=0;
      response.on('data',chunk=>{
        size+=chunk.length;
        if(size<=webLimit)chunks.push(chunk);
        else request.destroy(Object.assign(Error('网页内容过大，请粘贴需要整理的部分。'),{status:413}));
      });
      response.once('end',()=>resolve({body:Buffer.concat(chunks),type}));
    });
    request.once('error',reject);
  });
}

async function publicAddresses(hostname, signal) {
  const {promise,resolve,reject}=Promise.withResolvers();
  const abort=()=>reject(signal.reason);
  if(signal.aborted)abort();
  else signal.addEventListener('abort',abort,{once:true});
  lookup(hostname,{all:true}).then(resolve,reject);
  try {
    const addresses=await promise;
    if(!addresses.length||addresses.some(item=>!publicProjectAddress(item.address)))fail(400,'该链接不指向可读取的公开网页。');
    return addresses;
  } finally{signal.removeEventListener('abort',abort);}
}

export async function readProjectPage(value) {
  let url=projectUrl(value);
  const signal=AbortSignal.timeout(10000);
  for(let hop=0;hop<=3;hop++){
    const addresses=await publicAddresses(url.hostname,signal);
    // Connect to the address that was checked. Recheck each redirect before sending any request.
    const result=await fetchPage(url,addresses.find(item=>item.family===4)||addresses[0],signal);
    if(result.location){url=projectUrl(new URL(result.location,url).href);continue;}
    const charset=result.type.match(/charset\s*=\s*["']?([^;"'\s]+)/iu)?.[1]||'utf-8';
    const html=decode(result.body,charset);
    const tree=/^text\/plain/iu.test(result.type)?null:parseDocument(html);
    const title=tree?nodesText(findNode(tree,node=>node.name==='title')||{children:[]}):'';
    const metadata=tree?findNode(tree,node=>node.name==='meta'&&['description','og:description'].includes(node.attribs?.name||node.attribs?.property))?.attribs?.content:'';
    const main=tree&&(findNode(tree,node=>node.name==='main'||node.attribs?.role==='main')||findNode(tree,node=>node.name==='body')||tree);
    const body=tree?nodesText(main):html.trim();
    const text=[title,metadata,body].filter(Boolean).join('\n').trim();
    if(!body&&(!metadata||String(metadata).length<30))fail(422,'网页未返回可整理的正文，请粘贴页面文字。');
    return {text:text.slice(0,maxText),title:title.slice(0,160),finalUrl:url.href,limited:text.length>maxText};
  }
  fail(422,'网页跳转次数过多，请使用最终的公开地址。');
}
