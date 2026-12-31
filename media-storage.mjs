import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { rename, stat, unlink } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { promisify } from 'node:util';

export const mediaTypes = {
  '.jpg': ['image', 'image/jpeg'], '.jpeg': ['image', 'image/jpeg'], '.png': ['image', 'image/png'], '.webp': ['image', 'image/webp'], '.avif': ['image', 'image/avif'],
  '.mp4': ['video', 'video/mp4'], '.mov': ['video', 'video/quicktime'], '.mp3': ['audio', 'audio/mpeg'], '.wav': ['audio', 'audio/wav']
};

const ttlSeconds = 24 * 60 * 60;
const ffmpeg = promisify(execFile);
const avifConversions = new Map();
const ossUploads = new Map();

function invalid(message) { return Object.assign(new Error(message), { status: 422 }); }

export function isAvif(header) {
  if (header.length < 16 || header.toString('latin1', 4, 8) !== 'ftyp') return false;
  const size = header.readUInt32BE(0);
  if (size < 16 || size % 4) return false;
  for (let offset = 8; offset + 4 <= Math.min(size, header.length); offset += offset === 8 ? 8 : 4) {
    if (['avif', 'avis'].includes(header.toString('latin1', offset, offset + 4))) return true;
  }
  return false;
}

export async function avifReference(file, make = false) {
  const path = file.path + '.reference.png';
  if (make && !(await stat(path).catch(() => null))) {
    let pending = avifConversions.get(path);
    if (!pending) {
      pending = (async () => {
        const temporary = path + '.' + randomBytes(8).toString('hex') + '.png';
        try {
          await ffmpeg(process.env.BIAI_FFMPEG || 'ffmpeg', ['-nostdin', '-v', 'error', '-protocol_whitelist', 'file',
            '-threads', '2', '-max_pixels', '33554432', '-f', 'mov', '-i', file.path, '-frames:v', '1',
            '-threads', '2', '-pix_fmt', 'rgba', '-c:v', 'png', temporary], { timeout: 30_000, windowsHide: true });
          await rename(temporary, path);
        } catch (error) {
          await unlink(temporary).catch(() => {});
          throw invalid(error.code === 'ENOENT' ? '使用 AVIF 参考图需要 FFmpeg，也可以上传 PNG。' : '无法把 AVIF 转为参考图，请检查图片或上传 PNG。');
        }
      })().finally(() => avifConversions.delete(path));
      avifConversions.set(path, pending);
    }
    await pending;
  }
  const info = await stat(path).catch(() => null);
  if (!info?.isFile() || !info.size) throw Object.assign(new Error('找不到可用的参考图片。'), { status: 404 });
  return { ...file, path, name: file.name.slice(0, -5) + '.png', size: info.size };
}

export function httpsOrigin(value) {
  if (!value) return '';
  let url;
  try { url = new URL(value.includes('://') ? value : `https://${value}`); }
  catch { throw invalid('请输入有效的公网 HTTPS 域名。'); }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !url.hostname.includes('.') || /^(?:\d+\.|localhost|.*\.local$)/i.test(url.hostname)) throw invalid('请输入公网 HTTPS 域名，无需附加目录或端口。');
  return url.origin;
}

export function normalizeOssRegion(value) {
  const region = value.startsWith('oss-') ? value : `oss-${value}`;
  if (!/^oss-[a-z0-9-]+$/.test(region) || !value) throw invalid('请填写 OSS 地域，例如 cn-hangzhou。');
  return region;
}

export function ossEndpoint(value) {
  if (!value) return '';
  const origin = httpsOrigin(value);
  if (!/^oss-[a-z0-9-]+\.aliyuncs\.com$/.test(new URL(origin).hostname)) throw invalid('请输入阿里云 OSS 地域 Endpoint。');
  return origin;
}

export function storagePrefix(value) {
  const normalized = value.replace(/^\/+|\/+$/g, '');
  if (normalized && !normalized.split('/').every(segment => /^[\w.\p{L}-]+$/u.test(segment) && segment !== '.' && segment !== '..')) {
    throw invalid('OSS 目录请使用普通目录名，例如 biai-agent/references。');
  }
  return normalized || 'biai-agent/references';
}

function mediaPath(file) { return `/media/${file.id}${extname(file.name).toLowerCase()}`; }

function signingKey(directory, create) {
  const path = resolve(directory, '.media-link-key');
  if (create) {
    try { writeFileSync(path, randomBytes(32), { flag: 'wx', mode: 0o600 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  try { return readFileSync(path); } catch (error) { if (!create && error.code === 'ENOENT') return null; throw error; }
}

function signature(key, path, expires) {
  return createHmac('sha256', key).update(`${path}:\n${expires}`).digest('hex');
}

export function signedLocalMedia(file, origin, directory, basePath = '') {
  return signedMediaPath(basePath + mediaPath(file), origin, directory);
}

export function signedMediaPath(path, origin, directory) {
  const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = signature(signingKey(directory, true), path, expires);
  return `${origin}${path}?expires=${expires}&sig=${sig}`;
}

export function verifyLocalMedia(url, directory) {
  const expires = url.searchParams.get('expires') ?? '';
  const sig = url.searchParams.get('sig') ?? '';
  const now = Math.floor(Date.now() / 1000);
  if (!/^\d{10}$/.test(expires) || Number(expires) <= now || Number(expires) > now + ttlSeconds || !/^[a-f0-9]{64}$/.test(sig)) return false;
  const key = signingKey(directory, false);
  return Boolean(key && timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(signature(key, url.pathname, expires), 'hex')));
}

function publicEndpointForbidden(error) {
  return error.code === 'PublicEndpointForbidden' || error.ecCode === '0048-00000401';
}

function ossMediaError(error, stage, filename) {
  let detail;
  if (error.code === 'BIAI_OSS_SIZE_MISMATCH') detail = 'OSS 中的同名素材大小与原文件不同，请重新上传素材再试。';
  else if (publicEndpointForbidden(error)) detail = '此 Bucket 禁止通过默认公网 Endpoint 上传。请填写已绑定到该 Bucket 的 HTTPS 自定义域名。';
  else if (error.code === 'NoSuchBucket') detail = '找不到 OSS Bucket，请核对 Bucket 名称和地域。';
  else if (['PermanentRedirect', 'IncorrectEndpoint', 'AuthorizationHeaderMalformed'].includes(error.code) || error.ecCode === '0003-00001403')
    detail = 'OSS Endpoint 与 Bucket 地域不匹配，请核对连接设置。';
  else if (['InvalidAccessKeyId', 'SignatureDoesNotMatch', 'SecurityTokenExpired', 'InvalidSecurityToken', 'RequestTimeTooSkewed'].includes(error.code))
    detail = 'OSS 签名验证失败，请核对地域、凭证、临时令牌和服务器时间。';
  else if ([401, 403].includes(error.status)) detail = 'OSS 拒绝访问，请检查密钥是否有指定目录的上传和读取权限。';
  else if (error.code === 'FileImmutable') detail = 'OSS 对象受保留策略保护，请检查素材所在目录。';
  else if (error.status === -2 || /Timeout/.test(error.code ?? error.name ?? '')) detail = '连接 OSS 超时，请检查部署服务器到 OSS 的网络。';
  else if (error.status === -1 || ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID'].includes(error.code))
    detail = '连接 OSS 失败，请检查部署服务器上的域名解析、网络和 HTTPS 证书。';
  else detail = stage === '签发下载链接' ? 'OSS 无法签发下载链接，请核对地域和自定义域名。' : 'OSS 未能准备参考素材，请按错误码检查存储设置。';
  const identifiers = [error.code, error.ecCode, error.requestId].filter(value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value) && value !== 'BIAI_OSS_SIZE_MISMATCH');
  return invalid(`${stage}失败（${filename}）。${detail}${identifiers.length ? `（${identifiers.join(' · ')}）` : ''}`);
}

async function ensureOssObject(client, name, file, mime, reuse) {
  const verifySize = existing => {
    if (Number(existing.res.headers['content-length']) !== file.size) throw Object.assign(new Error('OSS object size mismatch'), { code: 'BIAI_OSS_SIZE_MISMATCH' });
  };
  if (reuse) {
    const existing = await client.head(name).catch(error => {
      if (error.status !== 404 || error.code === 'NoSuchBucket') throw error;
      return null;
    });
    if (existing) {
      verifySize(existing);
      return;
    }
  }
  try {
    await client.put(name, file.path, { headers: { 'Content-Type': mime, 'x-oss-forbid-overwrite': 'true' } });
  } catch (error) {
    if (error.code !== 'FileAlreadyExists' && !(error.status === 409 && !error.code)) throw error;
    verifySize(await client.head(name));
  }
}

export async function ossReferenceLinks(config, files, { reuse = false } = {}) {
  const { default: OSS } = await import('ali-oss').catch(() => { throw invalid('请先运行 npm ci 安装 OSS 支持。'); });
  const options = {
    region: normalizeOssRegion(config.region), bucket: config.bucket,
    accessKeyId: config.accessKeyId, accessKeySecret: config.accessKeySecret,
    ...(config.securityToken ? { stsToken: config.securityToken } : {}), secure: true, authorizationV4: true, timeout: 60_000
  };
  const publicClient = new OSS({ ...options, ...(config.customDomain ? { endpoint: config.customDomain, cname: true } : {}) });
  let uploader = config.endpoint || config.customDomain ? new OSS({ ...options, ...(config.endpoint ? { endpoint: config.endpoint } : {}) }) : publicClient;
  const scope = createHash('sha256').update(JSON.stringify([options, config.endpoint, config.customDomain, reuse])).digest('hex');
  const links = [];
  for (const file of files) {
    const ext = extname(file.name).toLowerCase();
    const name = `${config.prefix}/${file.id}${ext}`;
    const [type, mime] = mediaTypes[ext];
    const key = `${scope}/${file.size}/${name}`;
    let upload = ossUploads.get(key);
    if (!upload) {
      upload = ensureOssObject(uploader, name, file, mime, reuse).catch(error => {
        if (!config.customDomain || uploader === publicClient || !publicEndpointForbidden(error)) throw error;
        uploader = publicClient;
        return ensureOssObject(uploader, name, file, mime, reuse);
      }).finally(() => ossUploads.delete(key));
      ossUploads.set(key, upload);
    }
    try {
      await upload;
    } catch (error) { throw ossMediaError(error, '准备 OSS 素材', file.name); }
    const url = await publicClient.signatureUrlV4('GET', ttlSeconds, { headers: {} }, name)
      .catch(error => { throw ossMediaError(error, '签发下载链接', file.name); });
    links.push({ type, url });
  }
  return links;
}
